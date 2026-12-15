"""알파벳 모음 글자(а, э, ы, і …)의 음성을 다시 만든다.
모음 하나만 넣으면 두 합성기 모두 거의 무음이거나 뭉개진 소리를 내므로,
"буква <모음>" / "лі́тера. <모음>" 을 합성한 뒤 쉼 뒤의 모음 부분만 잘라 쓴다.
gen_audio.py 를 --force 로 돌린 뒤에는 이것도 다시 돌릴 것.

  python tools/gen_vowels.py ru э,е,и,о,у,ы,ю,я,а --silero v5_ru.pt
  python tools/gen_vowels.py uk а,е,и,і,о,у,ю,я,є,ї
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
    env = np.convolve(np.abs(a), np.ones(r // 100) / (r // 100), 'same'); loud = env > 0.01
    idx = np.flatnonzero(loud); end = idx[-1]; i = end; gap = 0
    while i > 0:
        if loud[i]: gap = 0
        else:
            gap += 1
            if gap > r * 0.08: break
        i -= 1
    return a[i + gap - int(r * 0.01): end + int(r * 0.06)]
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
    synth = lambda v, c: np.asarray(h.generate(ipa(f'лі́тера. {v}{G.ACUTE}.'), voice=c[0], speed=c[1]), dtype=np.float32).reshape(-1)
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
