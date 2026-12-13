# HANDOFF — 키릴 스터디 (러시아어·우크라이나어 학습 사이트) (2026-12-13)

## 목표
- 한국어 화자용 러·우 학습 정적 사이트 지속 개선
- 현재 작업: "읽어주는 발음을 진짜 사람처럼" → 신경망 TTS(Piper) 음성 파일 사전 생성 + 브라우저 음성 자동 선별

## 현황
✓ 사이트 전체 배포 완료: 알파벳, 단어장(20개 주제 293단어), 플래시카드, 발음 연습(음성 인식), 퀴즈, 군사 퀴즈, 문장 만들기(130문장), 문법 7강, 명언·속담, 러↔우 비교, 강세 표시, 듀오링고식 효과(FX)
✓ 마지막 커밋 "군사 문장 36개 추가 (군사 83개, 전체 130개)" push·Pages 배포 성공
✓ TTS 조사: piper-tts 1.9.1 설치, 모델 4종 다운로드, 라이선스 확인, 강세 처리 방법 확정
△ tools/list_texts.js 작성(미커밋) — 실행 시 `g.g.GRAMMAR_RAW` TypeError. 원인: `const X =` → `g.X =` 치환 후 `\b(GRAMMAR_RAW|...)\b` 치환이 한 번 더 적용됨 → 두 번째 치환에서 `g.` 앞선 것 제외 필요(예: `(?<!g\.)`)
✗ 음성 생성 스크립트, app.js `speak()` 수정, 워크플로 수정 — 미착수

## 결정사항
- Piper 사전 생성 MP3 채택 — 브라우저 TTS는 기기별 품질 편차, Chrome에 우크라이나어 음성 없음
- ru 음성: dmitri 또는 denis(CC0). ruslan 제외(CC BY-NC-SA), irina 제외(라이선스 Unknown)
- uk 음성: tetiana 또는 mykyta(Apache 2.0)
- ru: 강세(U+0301) 포함 텍스트 그대로 입력 — espeak가 강세 반영 확인(за́мок→zˈɑmʌk, замо́к→zamˈok)
- uk: PLAIN 텍스트 음소화 후 단어별 ˈ/ˌ 제거 → 강세 표시 모음에 해당하는 n번째 모음 음소 앞에 ˈ 삽입 — espeak 'uk'는 U+0301 무시·단어 깨짐(Дя́кую→djakˈuju 오류). 모음/단어 수 불일치 시 기본값 유지, 단음절 그대로
- 품질 검증: faster-whisper 전사 비교 — 직접 청취 불가

## 이슈/주의
- 사용자 응답은 한국어
- 브랜치 `claude/happy-shannon-8vnog1`만 사용(= 기본 브랜치), PR 생성 금지(요청 시만)
- 커밋 메시지 끝: `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` + `Claude-Session: https://claude.ai/code/session_01Y4YTP2gJQLFcxG9kTh8m7P`. 모델명 커밋·코드 기재 금지
- 스크래치패드(/tmp/claude-0/s/289089969499/scratchpad/: venv `tts/`, `models/`, 테스트 t*.js)는 새 세션에서 사라질 수 있음 → 재설치 필요: `python3 -m venv tts`(-q 불가), `pip install piper-tts faster-whisper`, 모델은 HuggingFace `rhasspy/piper-voices`
- Playwright 음성 인식 목: `window.SpeechRecognition`, `webkitSpeechRecognition` 둘 다 목 처리 필요
- 실제 마이크·실제 청취 테스트 불가. 단어·강세·한글 발음 표기는 원어민 검수 권장(사용자 고지함)
- Pages 설정 API 403(프록시). `gh api` REST만 가능
- 아티팩트 내부에선 마이크 불가

## 다음 할 일
1. tools/list_texts.js 치환 버그 수정 → `node tools/list_texts.js > texts.json` (ru/uk 문구 목록: 단어, 알파벳 ex·nc, 문장, 속담, 문법 ex)
2. tools/gen_audio.py 작성: Piper 합성(length_scale≈1.1) → ffmpeg libmp3lame 모노 ~48kbps → `audio/{ru,uk}/<hash>.mp3`. hash = `speak()`에 전달되는 텍스트 기준 FNV-1a, Python·JS 동일 구현. 매니페스트 `js/audio-manifest.js` 생성
3. faster-whisper 전사로 언어별 음성 선택, 불량 클립 표시
4. js/app.js `speak(text, rate)` 수정: 매니페스트에 있으면 MP3 재생(느리게 버튼은 `playbackRate`≈0.7), 없으면 `speechSynthesis` 폴백 + 음성 순위 선택(이름에 Natural/Neural/Online/Premium/Enhanced/Google 우선). index.html에 audio-manifest.js 스크립트 추가
5. .github/workflows/pages.yml `cp -r`에 `audio` 추가, README 갱신(음성 라이선스 크레딧)
6. 회귀 테스트(기본 흐름, 문법, 발음 채점, 문장 풀이, FX, 군사 퀴즈) → 커밋 → `git push -u origin claude/happy-shannon-8vnog1` → 라이브 사이트 확인
7. 아티팩트 재게시(오디오 생략 가능 → 브라우저 TTS 폴백)

## 참조
- 파일: /home/user/russian-study-/index.html, css/style.css, js/fx.js, js/data.js(ALPHABET, CATEGORIES, DIFFERENCES), js/grammar.js(GRAMMAR), js/sentences.js(SENTENCES, PROVERBS), js/app.js(전체 로직, `speak`, `speakBtn`, `slowBtn`, `micBlock`, `evaluate`), .github/workflows/pages.yml
- 데이터 강세: 모음 뒤 U+0301. grammar.js·sentences.js 원본은 백틱 표기 → 로드 시 변환(`ACC`). `plain(s)` 제거, `fmt(s)` 표시
- Piper API: `PiperVoice.load`, `.phonemize(text)`, `.phonemes_to_ids`, `.phoneme_ids_to_audio(ids, syn_config)`, `SynthesisConfig(length_scale, noise_scale, noise_w_scale, ...)`
- 라이브: https://co2maker-cyber.github.io/russian-study-/
- 저장소: co2maker-cyber/russian-study-
- 아티팩트: slug `08c79b38-097d-4062-9bf1-6b5cafc9cd85`, https://claude.ai/artifact/25t6uMGMTiETxchrNuwmnL, base_version `1797082221-ba6e`, `mcp__claude-artifacts__publish_files` patch 모드
- 이전 대화 전문: /root/.claude/projects/-home-user-russian-study-/0e03f515-287b-57b6-bd73-22b965a08c5b.jsonl
