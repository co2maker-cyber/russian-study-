# HANDOFF — 키릴 스터디 (러·우 학습 사이트) (2026-12-14)

## 목표
- 한국어 화자용 러시아어·우크라이나어 학습 정적 사이트 지속 개선 (사용자 요청 단위로 기능·단어 추가)

## 현황
✓ 신경망 음성: ru Silero v5(kseniya), uk HolosTTS(Speaker_11) MP3 사전 생성 → audio/{ru,uk}/<FNV-1a hash>.mp3, js/audio-manifest.js. speak()가 MP3 우선, 없으면 speechSynthesis
✓ 영상으로 배우기(js/video.js): 유튜브 주소 + 자막 자동 생성(js/listen.js, 탭 오디오 → 브라우저 Whisper) 또는 스크립트 붙여넣기 → 문장 번역(Chrome Translator API, 없으면 구글/파파고 링크)·단어(변화형 매칭, 기본 단어 뜻 내장)·표현
✓ 내 단어장(⭐, localStorage `mywords-<lang>`): ☆ 저장(뜻·예문·영상 위치), 뜻 수정, CSV, 플래시카드/4지선다/문장 만들기/🎧듣기/🗣️말하기/✍️쓰기 퀴즈
✓ 복습 기록·진도: 단어 stats{n,r,lv 0~5,last,by}, 맞힘 +1 틀림 -2, 간격 1·2·4·7·14일, pickReview로 복습 대상 우선 출제, 진도판(외운 %, 연속 학습일, 14일 막대), 로그 `minelog-<lang>`
✓ 단어 추가: 색깔 25, 동물 42, 음식 55 → 전체 387개, 음성 생성·점검·재합성 완료
✓ 한글 표기: 러 Щ=샤, Ы=의 (ы 단어 ruP 'ㅡ+이'→'ㅢ', щенок 셰녹). 우 Щ는 시차/시치 유지
✓ 마지막 커밋 06c3799 "음식 단어 음성 다시 합성" — 작업 브랜치·main push, Pages 반영 확인, 아티팩트 재게시 완료. 미커밋 변경 없음

## 결정사항
- 유튜브 자막 파일 직접 가져오기 안 함 — YouTube 접근 제한 우회 필요(자동 모드 거부됨). 대신 탭 오디오 받아쓰기
- ru Silero(CC BY-NC-SA, 비상업) 사용 중 — 사용자에게 고지함. 상업 용도면 교체 필요
- 짧은 단어 흐리면 다른 목소리 허용(uk Speaker_0/1/3, ru xenia/aidar) — 명료도 우선
- 아티팩트: 파일 512개 제한 → 음성을 audio/ru.mp3·uk.mp3 묶음 + AUDIO_BUNDLE 오프셋(app.js clipUrl)
- 탭/필터 변경은 refreshPanel(.v-panel만 다시 그림) — 전체 render는 iframe 재로드

## 이슈/주의
- 사용자 응답 한국어. 커밋 끝: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` + `Claude-Session: https://claude.ai/code/session_01Y4YTP2gJQLFcxG9kTh8m7P`. 커밋·코드에 모델명 금지
- push: `git push -u origin claude/happy-shannon-8vnog1` + `git push origin HEAD:main` (사용자가 main 요청). main 배포는 github-pages 환경 보호 규칙으로 실패(정상, 사이트는 작업 브랜치에서 배포)
- PR 생성 금지(요청 시만). 라이브 주소 끝 하이픈 필수: https://co2maker-cyber.github.io/russian-study-/
- HF 익명 다운로드 429 가능 → 모델 로컬 캐시 사용, `HF_HUB_OFFLINE=1`
- 임시 폴더 바뀔 수 있음. 현재 /tmp/claude-0/s/289089969499/scratchpad (venv tts2, models/v5_ru.pt, art/ 묶음, check_cat.py, fix_short.py). 사라지면 재설치: `python3 -m venv tts2`, `pip install torch --index-url https://download.pytorch.org/whl/cpu`, `pip install numpy scipy holos-tts-onnx faster-whisper soundfile git+https://github.com/patriotyk/ipa-uk.git`, `curl -O https://models.silero.ai/models/tts/ru/v5_ru.pt`
- 브라우저 시험 스크립트는 /tmp/claude-0/s/146072586168/scratchpad (a1.js 전체 듣기, a2.js 문법·군사, ml/msp/mw/ms/q/rv.js 퀴즈들) — 로컬 서버 `python3 -m http.server 8765` 필요
- 실제 청취·마이크·탭 공유 창은 시험 불가(가짜 스트림/가짜 음성 인식으로만). 강세·한글 발음 원어민 검수 권장(고지함)

## 다음 할 일
1. 사용자 다음 요청 대기 (최근 흐름: 분류별 단어 추가 요청)
2. 단어 추가 절차: js/data.js 해당 분류 anchor 뒤 삽입(ko, ru, ruP, uk, ukP; 강세 U+0301, ы→의 표기) → 중복·강세 점검 → `node tools/list_texts.js > $S/texts.json` → `HF_HUB_OFFLINE=1 $S/tts2/bin/python tools/gen_audio.py $S/texts.json --silero $S/models/v5_ru.pt` → `check_cat.py <cat> <다음 cat id> <기존 개수>` → `regen.py verify_<cat>.json 0.8`(tools/regen_bad.py 복사본) → `fix_short.py 0.8` → README 단어 수 갱신 → 커밋·push(두 브랜치) → 아티팩트 묶음 재생성 후 publish
3. 아티팩트 묶음: audio/{ru,uk}/*.mp3 이어붙여 $S/art/audio/{ru,uk}.mp3 + $S/art/audio-manifest.js(AUDIO_MANIFEST + AUDIO_BUNDLE) → publish_files(data.js, audio-manifest.js, ru.mp3, uk.mp3)

## 참조
- 저장소: /home/user/russian-study- (co2maker-cyber/russian-study-), 브랜치 claude/happy-shannon-8vnog1 (= 기본 브랜치)
- 파일: index.html, css/style.css, js/app.js(전체 로직·내 단어장·퀴즈·진도), js/data.js(ALPHABET, CATEGORIES 387단어, DIFFERENCES), js/grammar.js, js/sentences.js, js/video.js, js/listen.js, js/audio-manifest.js(자동 생성), tools/list_texts.js, tools/gen_audio.py(Silero·Holos, ABBR 약어, WHOLE, --only, --force), tools/regen_bad.py, .github/workflows/pages.yml(cp index.html css js audio)
- 아티팩트: slug 08c79b38-097d-4062-9bf1-6b5cafc9cd85, base_version 1797217837-a193, https://claude.ai/artifact/25t6uMGMTiETxchrNuwmnL
- 라이브: https://co2maker-cyber.github.io/russian-study-/
