# 사용법: WORK=<작업폴더> python tools/gen_letters.py ru|uk [글자,글자...]
#   작업폴더에 letters.json({ru:[nc...],uk:[...]}), glyphs.json({ru:{nc:글자}}), models/v5_ru.pt 필요.
#   pip: faster-whisper, praat-parselmouth, torch, holos_onnx, ipa_uk
# 러시아어 ы, э 는 Silero 가 단독으로 잘 못 읽어 따로 만들었다:
#   ы = slow "Мы." 에서 F1>360, 900<F2<1750 인 안정 구간(약 0.15초)만 잘라 PSOLA 로 0.34초로 늘이고
#       음높이 232→205Hz 로 자연스럽게 내림 (kseniya 는 단독 ы 를 "и"처럼, 단어 속 ы 는 "ыи"로 읽음),
#   э = "Эээ." (MINDUR=0.15 로 и, о 재생성)
# 알파벳 글자 이름을 자연스러운 억양으로 다시 만든다 (느리게 늘리기 없음).
# 후보 여러 개(글자만 한 문장 / 운반 단어 뒤 마지막 자리, 속도·문장부호 변형)를 만들고
#   - 모음 소리: 포먼트(F1, F2)가 목표 모음에 가까운지
#   - 자음 이름: whisper 가 글자(또는 이름)로 알아듣는지
#   - 음절 반복·운반 단어 남음·길이 이상 여부
# 로 고른다. 같은 점수면 '글자만' 후보(억양이 가장 자연스러움)를 고른다.
import sys, re, json, numpy as np, torch
sys.path.insert(0, '/home/user/russian-study-/tools'); import gen_audio as G
import os, parselmouth
from faster_whisper import WhisperModel
wm = WhisperModel('small', device='cpu', compute_type='int8')
S = os.environ.get('WORK', '.') + '/'   # letters.json·glyphs.json·models/ 가 있는 작업 폴더
OUT = '/home/user/russian-study-/audio/'
lang = sys.argv[1]
only = sys.argv[2].split(',') if len(sys.argv) > 2 and sys.argv[2] else None
L = json.load(open(S + 'letters.json'))[lang]
GLYPH = json.load(open(S + 'glyphs.json'))[lang]
env = lambda a, r: np.convolve(np.abs(a), np.ones(r // 100) / (r // 100), 'same')
norm = lambda s: re.sub(r'[^\w ]', '', s.lower().replace('ё', 'е').replace("'", '')).split()
# 여성 목소리 기준 대략적인 모음 중심 (F1, F2)
V = {'a': (850, 1500), 'e': (480, 2300), 'ɛ': (600, 1900), 'i': (330, 2650), 'o': (550, 950),
     'u': (380, 800), 'ɨ': (400, 1600), 'ɪ': (420, 2050)}
if lang == 'ru':
    TGT = {'а': 'a', 'е': 'e', 'ё': 'o', 'и': 'i', 'о': 'o', 'у': 'u', 'ы': 'ɨ', 'э': 'ɛ', 'ю': 'u', 'я': 'a',
           'ка': 'a', 'ха': 'a', 'ша': 'a', 'ща': 'a', 'че': 'e'}
    TGT.update({k: 'ɛ' for k in 'бэ вэ гэ дэ жэ зэ пэ тэ цэ'.split()})
else:
    TGT = {'а': 'a', 'е': 'ɛ', 'є': 'ɛ', 'и': 'ɪ', 'і': 'i', 'ї': 'i', 'о': 'o', 'у': 'u', 'ю': 'u', 'я': 'a',
           'ка': 'a', 'ха': 'a', 'ша': 'a', 'ща': 'a'}
    TGT.update({k: 'ɛ' for k in 'бе ве ге ґе де же зе пе те це че'.split()})
NAME_OK = {'йот': {'йот', 'йод'}, 'и краткое': set()}

def tr(a, r):
    x = np.interp(np.arange(0, len(a), r / 16000), np.arange(len(a)), a).astype('float32')
    x = np.concatenate([np.zeros(3200, np.float32), x, np.zeros(3200, np.float32)])
    return ' '.join(s.text for s in wm.transcribe(x, language=lang, beam_size=5)[0]).strip()

def trim(a, r):
    e = env(a, r); idx = np.flatnonzero(e > max(0.008, e.max() * 0.03))
    return a[max(0, idx[0] - int(r * 0.02)): idx[-1] + int(r * 0.08)]

def bursts(a, r):
    # 소리 덩어리 수 (반복 "бе-бе" 걸러내기)
    e = env(a, r)[:: r // 100]; on = e > e.max() * 0.2; n = 0; gap = 99
    for x in on:
        if x and gap > 5: n += 1
        gap = 0 if x else gap + 1
    return n

def vowel_dist(a, r, tgt):
    snd = parselmouth.Sound(a.astype(np.float64), r)
    e = env(a, r); idx = np.flatnonzero(e > e.max() * 0.3)
    t0, t1 = idx[0] / r, idx[-1] / r
    f = snd.to_formant_burg(maximum_formant=5500)
    ts = np.linspace(t0 + (t1 - t0) * 0.55, t0 + (t1 - t0) * 0.9, 12)   # 끝부분(모음 본체)
    f1 = np.nanmedian([f.get_value_at_time(1, t) for t in ts]); f2 = np.nanmedian([f.get_value_at_time(2, t) for t in ts])
    c1, c2 = V[tgt]
    return abs(f1 - c1) / c1 + abs(f2 - c2) / c2, (round(f1), round(f2))

def save(seg, r, path):
    seg = seg / np.abs(seg).max() * 0.85
    fade = int(r * 0.015); seg = seg.copy(); seg[-fade:] *= np.linspace(1, 0, fade)
    seg = np.concatenate([np.zeros(int(r * 0.12), np.float32), seg, np.zeros(int(r * 0.15), np.float32)])
    G.write_mp3(seg.astype(np.float32), r, path)

if lang == 'ru':
    m = torch.package.PackageImporter(S + 'models/v5_ru.pt').load_pickle('tts_models', 'model'); R = 48000
    IOT = {'е': ['йэ'], 'ё': ['йо'], 'ю': ['йу'], 'я': ['йа']}
    def cands(v):
        for form in [v] + IOT.get(v, []):
            for p in ('.', '!'):
                yield 'alone', f'{form.capitalize()}{p}', lambda form=form, p=p: m.apply_tts(text=form.capitalize() + p, speaker='kseniya', sample_rate=R, put_accent=True, put_yo=True).numpy()
            for rate in ('medium', 'slow'):
                def car(form=form, rate=rate):
                    a = m.apply_tts(ssml_text=f'<speak>бу́ква<break time="500ms"/><prosody rate="{rate}">{form}</prosody>.</speak>', speaker='kseniya', sample_rate=R).numpy()
                    e = env(a, R); quiet = e < max(0.01, e.max() * 0.04); idx = np.flatnonzero(~quiet)
                    best = (0, 0); run = 0
                    for i in range(idx[0], idx[-1]):
                        run = run + 1 if quiet[i] else 0
                        if run > best[0]: best = (run, i)
                    return a[best[1]:]
                yield 'carrier', f'буква {form} {rate}', car
else:
    from holos_onnx import HolosTTS; from ipa_uk import ipa
    h = HolosTTS(); R = 24000
    stress = lambda v: v if G.ACUTE in v else re.sub(r'([аеиіоуюяєї])', r'\1' + G.ACUTE, v, count=1)
    gen = lambda t, sp: np.asarray(h.generate(ipa(t), voice='Speaker_11', speed=sp), dtype=np.float32).reshape(-1)
    def cands(v):
        for sp in (0.92, 0.85, 1.0):
            for p in ('.', '!'):
                yield 'alone', f'{v}{p} {sp}', lambda sp=sp, p=p: gen(stress(v).capitalize() + p, sp)
        for sp in (0.92, 0.85):
            def car(sp=sp):
                c = gen('лі́тера.', sp); Lc = np.flatnonzero(env(c, R) > 0.01)[-1]
                a = gen(f'лі́тера. {stress(v)}.', sp); e = env(a, R)
                lo, hi = max(0, Lc - int(R * 0.12)), min(len(a) - 1, Lc + int(R * 0.2))
                return a[lo + int(np.argmin(e[lo:hi])):]
            yield 'carrier', f'літера {v} {sp}', car

report = []
for v in L:
    if ' ' in v or (only and v not in only): continue
    want = {v, GLYPH[v]} | NAME_OK.get(v, set())
    tgt = TGT.get(v)
    syl = 2 if v in ('йот',) else 1
    best = None
    for kind, label, fn in cands(v):
        torch.manual_seed(0)
        try: seg = trim(fn(), R)
        except Exception as ex: continue
        dur = len(seg) / R; t = tr(seg, R); w = norm(t); n = bursts(seg, R)
        leftover = bool(re.search('бук|ква|літ|тер', t.lower()))
        if leftover or n > syl or not (float(os.environ.get('MINDUR', '0.25')) < dur < 1.0) or (kind == 'carrier' and os.environ.get('NOCAR')):
            print(v, label, 'X', round(dur, 2), n, t, flush=True); continue
        heard = len(w) == 1 and w[0] in want
        if tgt:
            d, f = vowel_dist(seg, R, tgt)
            cost = d + (0 if heard else 0.15) + (0.05 if kind == 'carrier' else 0)
        else:
            f = None; cost = (0 if heard else 1.0) + (0.05 if kind == 'carrier' else 0)
        print(v, label, round(cost, 2), round(dur, 2), f, t, flush=True)
        if not best or cost < best[0]: best = (cost, seg, label, t, f)
    if best:
        save(best[1], R, OUT + f'{lang}/{G.fnv1a(G.norm_key(v))}.mp3')
        print('=>', v, best[2], round(best[0], 2), best[4], best[3], flush=True)
        report.append([v, best[2], round(best[0], 2), best[4], best[3]])
    else:
        print('=> KEEP', v, flush=True)
json.dump(report, open(S + f'letters3_{lang}.json', 'w'), ensure_ascii=False)
