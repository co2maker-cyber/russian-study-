"""알파벳 글자 이름 음성을 다시 만든다.
글자 이름(а, э, бе, йот …)만 넣으면 합성기가 무음·뭉개짐·두 번 읽기를 내므로,
"буква <글자>" / "лі́тера. <글자>" 를 합성한 뒤 가장 긴 쉼 뒤만 잘라 쓴다.
쉼 없이 붙어 나오는 경우(우크라이나어 бе, ге, же, зе, йот, ша, ща)는
"лі́тера." 만 따로 합성해 그 길이 근처에서 잘랐다 — 결과를 귀로 확인할 것.
gen_audio.py 를 --force 로 돌린 뒤에는 이것도 다시 돌릴 것.

  python tools/gen_vowels.py ru э,е,и,о,у,ы,ю,я,а --silero v5_ru.pt
  python tools/gen_vowels.py uk а,е,и,і,о,у,ю,я,є,ї,бе,ве,…
"""
import os, sys, re, subprocess, numpy as np, torch
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import gen_audio as G
from faster_whisper import WhisperModel
wm = WhisperModel('small', device='cpu', compute_type='int8')
import os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = ROOT + '/audio/'
def tr(a, r, lang):
    x = np.interp(np.arange(0, len(a), r / 16000), np.arange(len(a)), a).astype('float32')
    return ' '.join(s.text for s in wm.transcribe(x, language=lang, beam_size=3)[0]).strip()
def tail(a, r):
    # 가장 긴 조용한 구간(운반 단어와 글자 사이 쉼) 뒤를 잘라 쓴다
    env = np.convolve(np.abs(a), np.ones(r // 100) / (r // 100), 'same')
    quiet = env < max(0.01, env.max() * 0.04)
    idx = np.flatnonzero(~quiet); end = idx[-1]
    best = (0, 0); run = 0
    for i in range(idx[0], end):
        run = run + 1 if quiet[i] else 0
        if run > best[0]: best = (run, i)
    start = best[1] + 1 - int(r * 0.01)
    return a[start: end + int(r * 0.06)]
def save(seg, r, path, tempo):
    seg = seg / np.abs(seg).max() * 0.85
    seg = np.concatenate([np.zeros(int(r * 0.03), np.float32), seg, np.zeros(int(r * 0.08), np.float32)])
    pcm = (seg * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(r), '-ac', '1', '-i', '-',
                    '-af', f'atempo={tempo}', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', '-map_metadata', '-1', path], input=pcm, check=True)
norm = lambda s: re.sub(r'[^\w ]', '', s.lower().replace('ё', 'е')).split()
OK = {'ы': {'ы', 'вы'}, 'і': {'і', 'ї'}, 'и': {'и', 'і', 'ї'}}
lang = sys.argv[1]; letters = sys.argv[2].split(',')
if lang == 'ru':
    m = torch.package.PackageImporter(sys.argv[sys.argv.index('--silero') + 1]).load_pickle('tts_models', 'model')
    R = 48000; carrier = 'буква'
    cands = [(sp, rt) for sp in ('kseniya', 'xenia', 'baya') for rt in ('slow', 'x-slow')]
    synth = lambda v, c: m.apply_tts(ssml_text=f'<speak>бу́ква<break time="400ms"/><prosody rate="{c[1]}">{v}</prosody></speak>', speaker=c[0], sample_rate=R).numpy()
else:
    from holos_onnx import HolosTTS; from ipa_uk import ipa
    h = HolosTTS(); R = 24000; carrier = 'літера'
    cands = [(sp, s) for sp in ('Speaker_11', 'Speaker_0', 'Speaker_1', 'Speaker_3') for s in (0.85, 0.75)]
    stress = lambda v: v if G.ACUTE in v else re.sub(r'([аеиіоуюяєї])', r'\1' + G.ACUTE, v, count=1)
    synth = lambda v, c: np.asarray(h.generate(ipa(f'лі́тера. {stress(v)}.'), voice=c[0], speed=c[1]), dtype=np.float32).reshape(-1)
for v in letters:
    best = None
    for c in cands:
        a = synth(v, c); t = tr(a, R, lang); w = norm(t)
        ok = len(w) >= 2 and w[0].startswith(carrier[:4]) and (w[-1] == v or w[-1] in OK.get(v, ()))
        seg = tail(a, R); dur = len(seg) / R
        score = (ok, dur > 0.18, c == cands[0])
        print(v, c, t, round(dur, 2), ok, flush=True)
        if not best or score > best[0]: best = (score, c, seg, t)
        if ok and c == cands[0] and dur > 0.18: break
    tempo = 0.8 if len(best[2]) / R < 0.35 else 0.9
    save(best[2], R, OUT + f'{lang}/{G.fnv1a(G.norm_key(v))}.mp3', tempo)
    print('=>', v, best[1], best[3], best[0], flush=True)
