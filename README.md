# 키릴 스터디 — 러시아어 · 우크라이나어 학습 사이트

한국어 사용자를 위한 러시아어/우크라이나어 입문 학습 사이트입니다. 빌드 과정 없이 HTML·CSS·JS만으로 동작합니다.

## 기능
- **강세 표시**: 강세 모음을 빨간색과 악센트(а́)로 표시, 상단 버튼으로 켜고 끄기 (설정 저장)
- **언어 전환**: 상단에서 러시아어 ↔ 우크라이나어 전환 (진도는 언어별로 따로 저장)
- **알파벳**: 33자 전체, 한글 발음 근사치, 예시 단어, 상대 언어에 없는 글자 강조
- **단어장**: 20개 주제 293개 단어 (인사, 숫자, 가족, 음식, 장소·시간, 동사, 색깔, 동물, 몸, 날씨·계절, 교통·여행, 형용사, 요일, 식당·쇼핑 표현, 군사, 군사 장비·작전, 군사 코드·은어, 전투 행동·구령, 전장·지형·방향, 군수·군 생활(200/300, ПВО, 무전 용어 등)), '외움' 표시
- **플래시카드**: 뒤집기 카드, 키보드(Space, ←/→) 지원
- **퀴즈**: 4지선다 10문제, 양방향 출제, 틀린 문제 복습
- **발음 연습**: 단어를 말하면 음성 인식(Web Speech API)으로 점수, 글자별 일치 여부, 틀린 글자 발음 팁을 보여 줌. 소리 기준 채점(모음 약화·무성화 등 철자 차이 무시), 중간 인식 결과까지 후보로 사용. 플래시카드·문장·명언에서도 🎤 사용 가능. Chrome·Edge·Safari 지원, 마이크 권한 필요
- **군사 퀴즈**: 군사 단어·코드·문장만 모은 15문제 (단어 뜻, 단어 고르기, 듣기, 문장 해석, 빈칸 채우기 혼합). 범위별 최고 기록, 틀린 문제 복습
- **문장 만들기**: 한국어 문장을 보고 단어 카드 순서를 맞춘 뒤 소리 내어 말하기 (일상·식당·쇼핑·여행·응급·군사 130문장)
- **정답 효과**: 맞히면 색종이·초록 배너·효과음, 연속 정답(🔥)과 XP(⭐) 누적, 틀리면 흔들림과 정답 안내 (퀴즈·문법·문장·발음 공통, 효과음 끄기 가능)
- **명언·속담**: 언어별 속담과 명언, 직역·뜻, 🐢 느린 듣기, 따라 말하기
- **문법 강의**: 명사의 성, 인칭대명사, 동사 현재형, 복수형, 격 변화, 소유 표현, 부정·의문문 7강 (언어별 설명·예문·확인 문제)
- **러↔우 비교**: 발음·철자 차이 설명과 단어 비교표
- **영상으로 배우기**: 유튜브 주소를 넣고 🎙️ 자막 자동 생성을 누르면, 영상 소리를 브라우저 안에서 음성 인식(Whisper)으로 받아써 시간별 자막을 만듦(컴퓨터의 Chrome·Edge, 공유 창에서 '이 탭' + '탭 오디오 공유'). 유튜브 스크립트를 붙여 넣어도 됨. 문장별 한국어 번역, 들어간 단어와 뜻(단어장 단어는 변화형까지, 기본 단어 뜻 내장, 빈도순), 단어장 표현을 정리하고, 시간을 누르면 그 장면으로 이동. 자동 번역은 Chrome의 내장 번역(Translator API), 없으면 구글 번역·파파고 링크
- **내 단어장**: 영상 단어 목록에서 ☆을 누르면 뜻·나온 문장·영상 위치와 함께 저장. 뜻 고치기, CSV 내보내기, 플래시카드·퀴즈·발음 연습의 '⭐ 내 단어장' 분류로 복습, 문장 만들기의 '⭐ 내 단어장'에서 그 단어가 나온 영상 문장 순서 맞추기, 🎧 듣기 퀴즈(단어를 듣고 뜻·철자 고르기, 그 단어가 나온 영상 장면을 듣고 들린 단어 고르기), 🗣️ 말하기 퀴즈(뜻 보고 말하기, 빈칸 영상 문장 말하기, 듣고 따라 말하기를 음성 인식으로 채점, 70점 이상 통과), ✍️ 쓰기 퀴즈(뜻 보고 쓰기, 듣고 쓰기, 빈칸에 문장 속 모양 그대로 쓰기 · 화면 키릴 자판 · 한 글자 힌트 · 틀린 글자 표시)
- 🔊 발음 듣기: 신경망 음성(러시아어 Silero, 우크라이나어 HolosTTS)으로 미리 합성해 둔 MP3를 재생합니다. 강세 표시대로 읽고, 기기·브라우저와 상관없이 같은 소리가 납니다. 파일이 없는 문구만 브라우저 음성 합성(Web Speech API)으로 읽으며, 이때는 기기에 설치된 음성 가운데 자연스러운 것을 먼저 고릅니다.

## 실행
`index.html`을 브라우저로 열면 됩니다. 또는:

```bash
python3 -m http.server 8000   # http://localhost:8000
```

### GitHub Pages 배포
`.github/workflows/pages.yml`이 푸시할 때마다 자동으로 배포합니다. 처음 한 번만 설정하세요:
1. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택
2. 비공개 저장소는 유료 플랜에서만 Pages를 쓸 수 있으니, 무료 플랜이면 **Settings → General → Danger Zone → Change visibility**로 공개 전환
3. **Actions** 탭에서 "GitHub Pages 배포"를 다시 실행(Re-run)

주소: https://co2maker-cyber.github.io/russian-study-/

## 구조
```
index.html      페이지 뼈대
css/style.css   스타일 (다크 모드 지원)
js/data.js      알파벳·단어·비교 데이터  ← 단어 추가는 여기서
js/grammar.js   문법 강의 데이터 (강세는 모음 뒤에 ` 로 표기)
js/sentences.js 문장 만들기·명언 데이터 (강세 표기 동일)
js/app.js       화면 렌더링과 학습 로직
js/video.js     영상으로 배우기 (자막 분석·번역·내 단어장 저장)
js/listen.js    자막 자동 생성 (탭 소리 → 브라우저 음성 인식)
js/audio-manifest.js  음성 파일 목록 (자동 생성)
audio/ru, audio/uk    미리 합성한 음성 (문구 해시.mp3)
tools/          음성 생성 스크립트
```

단어를 추가하려면 `js/data.js`의 `CATEGORIES`에 `{ ko, ru, ruP, uk, ukP }` 형식으로 넣으면 됩니다.
강세는 강세 모음 바로 뒤에 결합 악센트 `\u0301`을 넣어 표시합니다 (예: `"молоко\u0301"` → молоко́). 한 음절 단어와 Ё는 표시하지 않습니다.

## 음성 파일 다시 만들기
단어·문장을 추가하거나 고쳤으면 음성도 다시 만들어야 합니다 (없는 문구는 브라우저 음성으로 읽습니다).

```bash
python3 -m venv tts
tts/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
tts/bin/pip install numpy scipy holos-tts-onnx git+https://github.com/patriotyk/ipa-uk.git
curl -O https://models.silero.ai/models/tts/ru/v5_ru.pt
node tools/list_texts.js > texts.json
tts/bin/python tools/gen_audio.py texts.json --silero v5_ru.pt
```

새 문구만 합성하고, 빠진 문구의 파일은 지우며, `js/audio-manifest.js`를 갱신합니다. ffmpeg가 필요합니다.
한 언어만 다시 만들려면 `--only ru` 또는 `--only uk`, 전부 새로 만들려면 `--force`를 붙입니다.
약어(БПЛА, ЗСУ 등)를 읽는 방법은 `tools/gen_audio.py`의 `ABBR`에 적습니다.

## 음성 출처
`audio/`의 음성은 다음 모델로 합성했습니다. 둘 다 데이터에 표시된 강세대로 읽습니다.
- 러시아어: [Silero TTS](https://github.com/snakers4/silero-models) v5, 화자 `kseniya` — CC BY-NC-SA 4.0 (비상업적 이용만 허용)
- 우크라이나어: [HolosTTS](https://huggingface.co/patriotyk/HolosTTS), 화자 `Speaker_11` — MIT
- 자막 자동 생성: [Whisper](https://huggingface.co/onnx-community/whisper-base) (Apache 2.0)를 [Transformers.js](https://github.com/huggingface/transformers.js)로 브라우저에서 실행. 모델은 처음 사용할 때 사용자의 브라우저가 Hugging Face에서 내려받음
