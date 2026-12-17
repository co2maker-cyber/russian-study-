#!/usr/bin/env python3
"""사이트가 읽어 주는 문구를 신경망 음성으로 미리 합성해 audio/{ru,uk}/<hash>.mp3 로 저장한다.

  러시아어    Silero TTS v5 (models.silero.ai/models/tts/ru/v5_ru.pt)
  우크라이나어 HolosTTS (huggingface.co/patriotyk/HolosTTS, 처음 실행할 때 자동으로 받는다)

두 모델 모두 데이터에 적힌 강세(U+0301)를 그대로 따른다.

준비:
  python3 -m venv tts
  tts/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
  tts/bin/pip install numpy scipy holos-tts-onnx git+https://github.com/patriotyk/ipa-uk.git
  curl -O https://models.silero.ai/models/tts/ru/v5_ru.pt
  ffmpeg 필요.

사용:
  node tools/list_texts.js > texts.json
  tts/bin/python tools/gen_audio.py texts.json --silero v5_ru.pt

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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ACUTE = "́"
# 약어는 그대로 넣으면 한 단어처럼 뭉개 읽으므로 글자 이름으로 풀어서 합성한다. (+ 는 강세)
ABBR = {
    "ru": {"ПВО": "пэвэо+", "БПЛА": "бэпэла+", "ВСУ": "вээсу+", "БТР": "бэтээ+р", "ДРГ": "дээргэ+", "РЭБ": "рэб"},
    "uk": {"ППО": "пепео+", "БПЛА": "бепела+", "ЗСУ": "зеесу+", "БТР": "бетее+р", "ДРГ": "деерге+", "РЕБ": "реб"},
}


# 문구 전체가 이것과 같으면 바꿔 읽는다 (모델이 못 읽는 글자 이름 등).
WHOLE = {"ru": {"ё": "йо"}, "uk": {}}


def spoken(lang, text):
    """합성기에 넣을 글: 약어를 읽는 소리대로 바꾼다."""
    text = WHOLE[lang].get(text, text)
    return re.sub(r"[А-ЯЁІЇЄҐ]{2,}", lambda m: ABBR[lang].get(m.group(0), m.group(0)).replace("+", ACUTE), text)


def norm_key(text, stress=False):
    """js/app.js 의 audioKey() 와 똑같아야 한다.
    보통은 강세 표시를 빼고 만들지만, 강세 위치만 다른 문구(о́кна / окна́)는 stress=True로 강세를 남겨 따로 만든다."""
    if not stress:
        text = text.replace(ACUTE, "")
    return re.sub(r"\s+", " ", text.replace("…", "")).strip()


def fnv1a(text):
    """UTF-16 코드 단위 기준 FNV-1a 32비트. js/app.js 의 fnv1a() 와 똑같아야 한다."""
    h = 0x811C9DC5
    data = text.encode("utf-16-le")
    for i in range(0, len(data), 2):
        h ^= data[i] | (data[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


class Silero:
    """러시아어. 강세는 강세 모음 '앞'에 + 를 붙여 넘긴다."""
    rate = 48000

    def __init__(self, path, speaker):
        import torch
        torch.set_num_threads(4)
        self.model = torch.package.PackageImporter(path).load_pickle("tts_models", "model")
        self.model.to("cpu")
        self.speaker = speaker

    def synth(self, text):
        text = re.sub("(.)" + ACUTE, r"+\1", text)
        if text[-1] not in ".?!":
            text += "."
        audio = self.model.apply_tts(text=text, speaker=self.speaker, sample_rate=self.rate, put_accent=True, put_yo=True)
        return audio.numpy().astype(np.float32)


class Holos:
    """우크라이나어. 강세 기호가 붙은 글을 IPA 로 바꿔 넘긴다."""
    rate = 24000

    def __init__(self, voice, speed):
        from holos_onnx import HolosTTS
        from ipa_uk import ipa
        self.model, self.ipa, self.voice, self.speed = HolosTTS(), ipa, voice, speed

    def synth(self, text):
        text = re.sub(r"\s[—–-]\s", ", ", text)
        if text[-1] not in ".?!":
            text += "."
        return np.asarray(self.model.generate(self.ipa(text), voice=self.voice, speed=self.speed), dtype=np.float32).reshape(-1)


def trim(audio, rate, pad=0.06):
    """앞뒤 무음을 잘라 내고 짧은 여백만 남긴다."""
    loud = np.flatnonzero(np.abs(audio) > 0.01)
    if not len(loud):
        return None
    a = max(0, loud[0] - int(rate * 0.02))
    b = min(len(audio), loud[-1] + int(rate * 0.05))
    return np.concatenate([audio[a:b], np.zeros(int(rate * pad), dtype=np.float32)])


def write_mp3(audio, rate, path):
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "-",
         "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k", "-map_metadata", "-1", path],
        input=pcm, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("texts")
    ap.add_argument("--silero", default="v5_ru.pt", help="Silero 러시아어 모델 파일")
    ap.add_argument("--ru-voice", default="kseniya")
    ap.add_argument("--uk-voice", default="Speaker_11")
    ap.add_argument("--uk-speed", type=float, default=0.92)
    ap.add_argument("--out", default=os.path.join(ROOT, "audio"))
    ap.add_argument("--manifest", default=os.path.join(ROOT, "js", "audio-manifest.js"))
    ap.add_argument("--only", choices=["ru", "uk"], help="한 언어만 다시 만들기")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="언어별 앞에서 N개만 (시험용)")
    args = ap.parse_args()

    texts = json.load(open(args.texts, encoding="utf-8"))
    warnings = []
    manifest = {}
    stressed = {}
    old = {}
    if os.path.exists(args.manifest):
        src = open(args.manifest, encoding="utf-8").read()
        old = json.loads(src.split("window.AUDIO_MANIFEST =", 1)[1].split(";\n", 1)[0])
        if "window.AUDIO_STRESSED =" in src:
            stressed = json.loads(src.split("window.AUDIO_STRESSED =", 1)[1].split(";\n", 1)[0])
    for lang in ("ru", "uk"):
        if args.only and lang != args.only:
            manifest[lang] = old.get(lang, "")
            continue
        engine = Silero(args.silero, args.ru_voice) if lang == "ru" else Holos(args.uk_voice, args.uk_speed)
        outdir = os.path.join(args.out, lang)
        os.makedirs(outdir, exist_ok=True)
        items = texts[lang][: args.limit] if args.limit else texts[lang]
        seen = {}
        made = 0
        # 강세 위치만 다른 문구 묶음: 이 문구들은 강세를 남긴 키로 각각 만든다
        groups = {}
        for text in items:
            groups.setdefault(norm_key(text), set()).add(norm_key(text, stress=True))
        stressed[lang] = sorted(k for k, v in groups.items() if len(v) > 1)
        amb = set(stressed[lang])
        for text in items:
            key = norm_key(text, stress=norm_key(text) in amb)
            h = fnv1a(key)
            if h in seen:
                if seen[h] != text:
                    warnings.append(f"[{lang}] 같은 파일로 겹침: {seen[h]} / {text}")
                continue
            seen[h] = text
            path = os.path.join(outdir, h + ".mp3")
            if os.path.exists(path) and not args.force:
                continue
            try:
                audio = trim(engine.synth(spoken(lang, text)), engine.rate)
            except Exception as e:  # 모델이 읽지 못하는 글
                audio = None
                warnings.append(f"[{lang}] {e!r}")
            if audio is None:
                warnings.append(f"[{lang}] 합성 실패: {text}")
                del seen[h]
                continue
            write_mp3(audio, engine.rate, path)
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
        f.write("// 강세 위치만 다른 문구: 이 문구는 강세 표시를 남긴 채 해시를 만든다.\n")
        f.write("window.AUDIO_STRESSED = " + json.dumps(stressed, ensure_ascii=False) + ";\n")
    for w in warnings:
        print("경고:", w, file=sys.stderr)


if __name__ == "__main__":
    main()
