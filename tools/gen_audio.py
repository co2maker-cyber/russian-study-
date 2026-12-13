#!/usr/bin/env python3
"""사이트가 읽어 주는 문구를 Piper 신경망 음성으로 미리 합성해 audio/{ru,uk}/<hash>.mp3 로 저장한다.

준비:
  python3 -m venv tts && tts/bin/pip install piper-tts
  모델(.onnx + .onnx.json)은 https://huggingface.co/rhasspy/piper-voices 에서 받는다.
    ru/ru_RU/dmitri/medium, uk/uk_UA/mykyta/high (필요하면 --ru / --uk 로 다른 모델 지정)
  ffmpeg 필요.

사용:
  node tools/list_texts.js > texts.json
  tts/bin/python tools/gen_audio.py texts.json --models <모델 폴더>

이미 있는 파일은 건너뛰고(--force 로 다시 생성), 목록에서 빠진 문구의 파일은 지운다.
끝나면 js/audio-manifest.js 를 새로 쓴다.
"""
import argparse
import json
import os
import re
import subprocess
import sys

import numpy as np
from piper import PiperVoice, SynthesisConfig

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ACUTE = "́"
UK_TEXT_VOWELS = set("аеєиіїоуюяАЕЄИІЇОУЮЯ")
# espeak 우크라이나어 음소 가운데 모음
UK_PH_VOWELS = set("aeiouyɛɪɔɑæəɐʊɨʉɵœøɤɯ")
STRESS_MARKS = ("ˈ", "ˌ")
# 약어는 그대로 넣으면 한 단어처럼 뭉개 읽으므로 글자 이름으로 풀어서 합성한다. (+ 는 강세)
ABBR = {
    "ru": {"ПВО": "пэвэо+", "БПЛА": "бэпэла+", "ВСУ": "вээсу+", "БТР": "бэтээ+р", "ДРГ": "дээргэ+", "РЭБ": "рэб"},
    "uk": {"ППО": "пепео+", "БПЛА": "бепела+", "ЗСУ": "зеесу+", "БТР": "бетее+р", "ДРГ": "деерге+", "РЕБ": "реб"},
}


def spoken(lang, text):
    """합성기에 넣을 글: 약어를 읽는 소리대로 바꾼다."""
    return re.sub(r"[А-ЯЁІЇЄҐ]{2,}", lambda m: ABBR[lang].get(m.group(0), m.group(0)).replace("+", ACUTE), text)


def norm_key(text):
    """js/app.js 의 audioKey() 와 똑같아야 한다."""
    return re.sub(r"\s+", " ", text.replace(ACUTE, "").replace("…", "")).strip()


def fnv1a(text):
    """UTF-16 코드 단위 기준 FNV-1a 32비트. js/app.js 의 fnv1a() 와 똑같아야 한다."""
    h = 0x811C9DC5
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        h ^= data[i] | (data[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def split_words(phonemes):
    """음소 목록을 공백 기준 단어로 나눈다."""
    words, cur = [], []
    for p in phonemes:
        if p == " ":
            if cur:
                words.append(cur)
            cur = []
        else:
            cur.append(p)
    if cur:
        words.append(cur)
    return words


def uk_restress(voice, text, warn):
    """우크라이나어: espeak 가 강세 기호(U+0301)를 이해하지 못하므로,
    기호를 뺀 글을 음소로 바꾼 뒤 표시된 모음에 해당하는 음소 앞으로 강세를 옮긴다.
    단어 수·모음 수가 맞지 않으면 espeak 기본 강세를 그대로 둔다."""
    sentences = voice.phonemize(text.replace(ACUTE, ""))
    text_words = [w for w in text.split() if any(c in UK_TEXT_VOWELS for c in w)]
    ph_words = [w for s in sentences for w in split_words(s) if any(p in UK_PH_VOWELS for p in w)]
    if len(text_words) != len(ph_words):
        if ACUTE in text:
            warn(f"단어 수 불일치, 기본 강세 사용: {text}")
        return sentences
    for tw, pw in zip(text_words, ph_words):
        if ACUTE not in tw:
            continue
        # 강세 표시가 붙은 모음이 몇 번째 모음인지
        target, n = None, -1
        for i, c in enumerate(tw):
            if c in UK_TEXT_VOWELS:
                n += 1
                if i + 1 < len(tw) and tw[i + 1] == ACUTE:
                    target = n
                    break
        vowels = [p for p in pw if p in UK_PH_VOWELS]
        if target is None or n < 0 or len(vowels) != sum(c in UK_TEXT_VOWELS for c in tw):
            warn(f"모음 수 불일치, 기본 강세 사용: {tw} → {''.join(pw)}")
            continue
        new, k = [], -1
        for p in pw:
            if p in STRESS_MARKS:
                continue
            if p in UK_PH_VOWELS:
                k += 1
                if k == target:
                    new.append("ˈ")
            new.append(p)
        pw[:] = new  # split_words 가 만든 목록이라 아래에서 다시 조립한다
    # 단어를 고쳤으니 문장별 음소열을 다시 만든다
    out, it = [], iter(ph_words)
    for s in sentences:
        rebuilt = []
        for w in split_words(s):
            if rebuilt:
                rebuilt.append(" ")
            rebuilt.extend(next(it) if any(p in UK_PH_VOWELS for p in w) else w)
        out.append(rebuilt)
    return out


def synth(voice, lang, text, cfg, warn):
    text = spoken(lang, text)
    sentences = uk_restress(voice, text, warn) if lang == "uk" else voice.phonemize(text)
    gap = np.zeros(int(voice.config.sample_rate * 0.18), dtype=np.float32)
    parts = []
    for ph in sentences:
        if not ph:
            continue
        parts.append(np.asarray(voice.phoneme_ids_to_audio(voice.phonemes_to_ids(ph), cfg), dtype=np.float32).reshape(-1))
        parts.append(gap)
    if not parts:
        return None
    audio = np.concatenate(parts[:-1] + [np.zeros(int(voice.config.sample_rate * 0.08), dtype=np.float32)])
    return audio


def write_mp3(audio, rate, path):
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "-",
         "-c:a", "libmp3lame", "-b:a", "40k", "-map_metadata", "-1", path],
        input=pcm, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("texts")
    ap.add_argument("--models", default=".")
    ap.add_argument("--ru", default="ru_RU-dmitri-medium")
    ap.add_argument("--uk", default="uk_UA-mykyta-high")
    ap.add_argument("--out", default=os.path.join(ROOT, "audio"))
    ap.add_argument("--manifest", default=os.path.join(ROOT, "js", "audio-manifest.js"))
    ap.add_argument("--length-scale", type=float, default=1.1)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="언어별 앞에서 N개만 (시험용)")
    args = ap.parse_args()

    texts = json.load(open(args.texts, encoding="utf-8"))
    cfg = SynthesisConfig(length_scale=args.length_scale)
    warnings = []
    manifest = {}
    for lang in ("ru", "uk"):
        voice = PiperVoice.load(os.path.join(args.models, getattr(args, lang) + ".onnx"))
        outdir = os.path.join(args.out, lang)
        os.makedirs(outdir, exist_ok=True)
        items = texts[lang][: args.limit] if args.limit else texts[lang]
        seen = {}
        made = 0
        for text in items:
            key = norm_key(text)
            h = fnv1a(key)
            if h in seen:
                if seen[h] != text:
                    warnings.append(f"[{lang}] 같은 파일로 겹침: {seen[h]} / {text}")
                continue
            seen[h] = text
            path = os.path.join(outdir, h + ".mp3")
            if os.path.exists(path) and not args.force:
                continue
            audio = synth(voice, lang, text, cfg, lambda m: warnings.append(f"[{lang}] {m}"))
            if audio is None:
                warnings.append(f"[{lang}] 합성 실패: {text}")
                del seen[h]
                continue
            write_mp3(audio, voice.config.sample_rate, path)
            made += 1
        if not args.limit:
            for f in os.listdir(outdir):
                if f.endswith(".mp3") and f[:-4] not in seen:
                    os.remove(os.path.join(outdir, f))
        manifest[lang] = "".join(sorted(seen))
        print(f"{lang}: 문구 {len(seen)}개, 새로 생성 {made}개", file=sys.stderr)

    with open(args.manifest, "w", encoding="utf-8") as f:
        f.write("// tools/gen_audio.py 가 만든 파일 — 직접 고치지 말 것.\n")
        f.write("// 미리 합성해 둔 음성 파일 목록: 언어별로 8자리 해시를 이어 붙인 문자열.\n")
        f.write("window.AUDIO_MANIFEST = " + json.dumps(manifest, indent=1) + ";\n")
    for w in warnings:
        print("경고:", w, file=sys.stderr)


if __name__ == "__main__":
    main()
