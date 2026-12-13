"""verify_*.json 에서 전사 일치도가 낮은 클립을 골라, 같은 음색으로 여러 변형을 합성해 보고
가장 잘 알아듣는 것으로 바꾼다. 지금 클립보다 나을 때만 바꾼다."""
import sys, json, re, difflib, subprocess
import numpy as np, torch
sys.path.insert(0, '/home/user/russian-study-/tools')
import gen_audio as G
from faster_whisper import WhisperModel

S = '/tmp/claude-0/s/289089969499/scratchpad/'
ROOT = '/home/user/russian-study-/'
TH = float(sys.argv[2]) if len(sys.argv) > 2 else 0.75
rows = json.load(open(S + sys.argv[1]))
wm = WhisperModel('small', device='cpu', compute_type='int8')

NUM = {"ru": {"200": "двести", "300": "триста"}, "uk": {"200": "двісті", "300": "триста"}}
def norm(lang, s):
    for k, v in NUM[lang].items():
        s = s.replace(k, v)
    return re.sub(r'[^\w ]', '', s.replace(G.ACUTE, '').lower().replace('ё', 'е')).strip()

def score(lang, ref, audio, rate):
    a = np.interp(np.arange(0, len(audio), rate / 16000), np.arange(len(audio)), audio).astype('float32')
    segs, _ = wm.transcribe(a, language=lang, beam_size=3)
    h = ' '.join(s.text for s in segs).strip()
    return difflib.SequenceMatcher(None, norm(lang, ref), norm(lang, h)).ratio(), h

def load_mp3(path):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', '24000', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype='float32'), 24000

engines = {}
def engine(lang):
    if lang not in engines:
        engines[lang] = G.Silero(S + 'models/v5_ru.pt', 'kseniya') if lang == 'ru' else G.Holos('Speaker_11', 0.92)
    return engines[lang]

bad = [r for r in rows if r[1] < TH]
print('불량 후보', len(bad), file=sys.stderr)
log = []
for lang, _, _, text, _ in bad:
    path = f'{ROOT}audio/{lang}/{G.fnv1a(G.norm_key(text))}.mp3'
    ref = G.spoken(lang, text)
    cur, cur_h = score(lang, ref, *load_mp3(path))
    eng = engine(lang)
    base = ref.rstrip('.!?')
    variants = [ref, base + '.', base + '!', base + '...']
    best = (cur, None, cur_h, 'current')
    for i, v in enumerate(dict.fromkeys(variants)):
        for rep in range(2):  # 같은 글도 합성할 때마다 조금씩 달라진다
            torch.manual_seed(1000 + i * 10 + rep)
            if lang == 'uk':
                eng.speed = 0.92 if rep == 0 else 0.85
            try:
                a = G.trim(eng.synth(v), eng.rate)
            except Exception:
                continue
            if a is None:
                continue
            sc, h = score(lang, ref, a, eng.rate)
            if sc > best[0] + 0.02:
                best = (sc, a, h, f'{v!r} rep{rep}')
            if best[0] >= 0.95:
                break
        if best[0] >= 0.95:
            break
    if lang == 'uk':
        eng.speed = 0.92
    if best[1] is not None:
        G.write_mp3(best[1], eng.rate, path)
    log.append((lang, text, round(cur, 2), cur_h, round(best[0], 2), best[2], best[3]))
    print(log[-1], file=sys.stderr, flush=True)
json.dump(log, open(S + 'regen_log.json', 'w'), ensure_ascii=False, indent=0)
print('바뀐 클립', sum(1 for l in log if l[6] != 'current'), '/', len(log))
