(() => {
  // localStorage가 막힌 환경(샌드박스 등)에서도 동작하도록 감싼다
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const LANG_NAME = { ru: "러시아어", uk: "우크라이나어" };
  const TTS_LANG = { ru: "ru-RU", uk: "uk-UA" };
  const UNIQUE = { ru: ["Ё ё", "Ъ ъ", "Ы ы", "Э э"], uk: ["Ґ ґ", "Є є", "І і", "Ї ї"] };

  const state = {
    lang: store.get("lang") || "ru",
    stress: store.get("stress") !== "off",
    view: "home",
    cat: "all",
    lesson: 0,
    gAns: {},
    cards: null,
    quiz: null,
    fMode: "table", fNoun: "table", fPrep: 0, fNum: 0, fPl: false, fq: null,
  };

  const app = document.getElementById("app");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 단어 그림 (이모지). 뜻을 맞히는 문제에서는 답이 보이지 않도록 쓰지 않는다.
  // 생성한 그림(images/<러시아어 단어 해시>.webp)이 있으면 그림을, 없으면 이모지를 쓴다.
  const IMG = new Set(String(window.WORD_IMG || "").split(" ").filter(Boolean));
  const pic = (w, cls = "wpic") => {
    if (!w) return "";
    const h = w.ru ? fnv1a(audioKey(w.ru)) : "";
    if (h && IMG.has(h)) return window.IMG_BUNDLE ? `<img class="${cls}" data-ih="${h}" alt="">` : `<img class="${cls}" src="images/${h}.webp" alt="" loading="lazy" decoding="async">`;
    return w.e ? `<span class="${cls}" aria-hidden="true">${esc(w.e)}</span>` : "";
  };
  // 그림을 한 파일(images.bin)로 묶어 둔 경우: IMG_BUNDLE[해시] = [시작, 길이]
  let imgBlob = null; const imgUrls = {};
  function fillImgs() {
    if (!window.IMG_BUNDLE || !app.querySelector("img[data-ih]:not([src])")) return;
    if (!imgBlob) imgBlob = fetch("images.bin").then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); });
    imgBlob.then((blob) => app.querySelectorAll("img[data-ih]:not([src])").forEach((el) => {
      const h = el.dataset.ih, e = window.IMG_BUNDLE[h];
      if (e) el.src = imgUrls[h] || (imgUrls[h] = URL.createObjectURL(blob.slice(e[0], e[0] + e[1], "image/webp")));
    })).catch(() => {});
  }
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------- 진도 저장 ----------
  const knownKey = () => `known-${state.lang}`;
  const getKnown = () => new Set(JSON.parse(store.get(knownKey()) || "[]"));
  const setKnown = (set) => store.set(knownKey(), JSON.stringify([...set]));
  const toggleKnown = (id) => { const k = getKnown(); k.has(id) ? k.delete(id) : k.add(id); setKnown(k); };

  // 모든 단어를 {id, cat, ...} 형태로 펼치기
  const allWords = () => CATEGORIES.flatMap((c) => c.words.map((w, i) => ({ ...w, id: `${c.id}:${i}`, cat: c.id })));
  // ---------- 내 단어장 (영상에서 모은 단어) ----------
  // { id, w(단어, 강세 포함 가능), ko(뜻), ex(나온 문장), exKo, vid(유튜브 id), t(초), added }
  const mineKey = (lang = state.lang) => `mywords-${lang}`;
  const getMine = (lang = state.lang) => { try { return JSON.parse(store.get(mineKey(lang)) || "[]"); } catch { return []; } };
  const setMine = (list, lang = state.lang) => store.set(mineKey(lang), JSON.stringify(list));
  const mineNorm = (w) => String(w).toLowerCase().replace(/\u0301/g, "").replace(/ё/g, "е");
  const mine = {
    has: (w) => getMine().some((m) => mineNorm(m.w) === mineNorm(w)),
    add(info) {
      const list = getMine();
      if (list.some((m) => mineNorm(m.w) === mineNorm(info.w))) return;
      list.unshift({ ...info, id: "m:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), added: Date.now() });
      setMine(list);
    },
    remove(w) { setMine(getMine().filter((m) => mineNorm(m.w) !== mineNorm(w))); },
  };
  // ---------- 내 단어장 복습 기록·진도 ----------
  // 단어마다 stats = { n: 복습 횟수, r: 맞힌 횟수, lv: 익힘 단계 0~5, last: 마지막 복습 시각, by: { 퀴즈 종류: [맞음,틀림] } }
  // 맞히면 단계 +1, 틀리면 -2. 단계가 높을수록 다음 복습까지 간격이 길어진다 (간격 반복).
  const REVIEW_DAYS = [0, 1, 2, 4, 7, 14];
  const KIND_NAME = { quiz: "퀴즈", listen: "듣기", speak: "말하기", write: "쓰기", sentence: "문장" };
  const logKey = (lang = state.lang) => `minelog-${lang}`;
  const getLog = (lang = state.lang) => { try { return JSON.parse(store.get(logKey(lang)) || "{}"); } catch { return {}; } };
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function review(id, ok, kind) {
    const list = getMine(), m = list.find((x) => x.id === id);
    if (!m) return;
    const st = m.stats || (m.stats = { n: 0, r: 0, lv: 0, last: 0, by: {} });
    st.n++; if (ok) st.r++;
    st.lv = ok ? Math.min(5, st.lv + 1) : Math.max(0, st.lv - 2);
    st.last = Date.now();
    const b = st.by[kind] || (st.by[kind] = [0, 0]); b[ok ? 0 : 1]++;
    setMine(list);
    const log = getLog(), k = dayKey(), e = log[k] || (log[k] = { n: 0, r: 0 });
    e.n++; if (ok) e.r++;
    const keys = Object.keys(log).sort();
    for (const old of keys.slice(0, Math.max(0, keys.length - 120))) delete log[old]; // 최근 120일만 보관
    store.set(logKey(), JSON.stringify(log));
  }
  const mineStatus = (m) => { const st = m.stats; return !st || !st.n ? "new" : st.lv >= 5 ? "mastered" : st.lv >= 3 ? "familiar" : "learning"; };
  const STATUS_NAME = { mastered: "외움", familiar: "익숙함", learning: "학습 중", new: "새 단어" };
  const isDue = (m) => { const st = m.stats; return !st || !st.n || (Date.now() - st.last) / 864e5 >= REVIEW_DAYS[st.lv]; };
  // 퀴즈에 낼 단어: 복습할 때가 된 단어 → 익힘 단계 낮은 단어 순 (같으면 무작위)
  const reviewRank = (m) => (isDue(m) ? 0 : 10) + (m.stats ? m.stats.lv : 0);
  const pickReview = (n) => shuffle(getMine()).sort((a, b) => reviewRank(a) - reviewRank(b)).slice(0, n);
  function studyStreak() {
    const log = getLog(); let d = new Date(), n = 0;
    if (!log[dayKey(d)]) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터 센다
    while (log[dayKey(d)] && log[dayKey(d)].n) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  const agoText = (t) => { const d = Math.floor((Date.now() - t) / 864e5); return d <= 0 ? "오늘" : d === 1 ? "어제" : `${d}일 전`; };

  // 플래시카드·퀴즈·발음 연습에서 쓰는 단어 모양으로
  const mineWords = () => getMine().map((m) => ({ ko: m.ko || "(뜻을 적어 주세요)", ru: m.w, uk: m.w, ruP: "", ukP: "", id: m.id, cat: "mine", mine: m }));
  const wordsFor = (cat) => (cat === "mine" ? mineWords() : cat === "all" ? allWords() : allWords().filter((w) => w.cat === cat));
  const term = (w) => w[state.lang];

  // ---------- 강세 ----------
  // 데이터에는 강세 모음 뒤에 결합 악센트(U+0301)가 들어 있다. Ё는 항상 강세라 표시하지 않는다.
  const ACUTE = "\u0301";
  const plain = (s) => String(s).replace(/\u0301/g, "");
  function fmt(s) {
    if (!state.stress) return esc(plain(s));
    return esc(s)
      .replace(/([а-яёіїєґ])\u0301/gi, '<span class="stress">$1' + ACUTE + "</span>")
      .replace(/([ёЁ])/g, '<span class="stress">$1</span>');
  }
  const pron = (w) => w[state.lang + "P"];

  // ---------- 음성 ----------
  let voices = [];
  const loadVoices = () => { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; };
  if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

  // 미리 합성해 둔 음성 파일(audio/<언어>/<해시>.mp3)이 있으면 그것을 틀고, 없으면 브라우저 음성 합성을 쓴다.
  // audioKey·fnv1a 는 tools/gen_audio.py 의 norm_key·fnv1a 와 똑같아야 한다.
  const audioKey = (text) => plain(text).replace(/…/g, "").replace(/\s+/g, " ").trim();
  // 강세 위치만 다른 문구(о́кна / окна́)는 강세를 남긴 키로 따로 만들어 두었다 (AUDIO_STRESSED)
  const stressKey = (text) => String(text).replace(/…/g, "").replace(/\s+/g, " ").trim();
  const isStressed = (lang, key) => ((window.AUDIO_STRESSED || {})[lang] || []).includes(key);
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, "0");
  }
  const audioSets = {};
  function hasClip(lang, hash) {
    if (!audioSets[lang]) {
      const m = (window.AUDIO_MANIFEST || {})[lang] || "";
      audioSets[lang] = new Set(m.match(/.{8}/g) || []);
    }
    return audioSets[lang].has(hash);
  }
  // 음성을 언어별 한 파일(audio/<언어>.mp3)로 묶어 둔 경우: AUDIO_BUNDLE[언어][해시] = [시작, 길이]
  const bundles = {};
  const bundleEntry = (lang, hash) => ((window.AUDIO_BUNDLE || {})[lang] || {})[hash];
  function loadBundle(lang) {
    if (!bundles[lang]) bundles[lang] = fetch(`audio/${lang}.mp3`).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); });
    return bundles[lang];
  }
  async function clipUrl(lang, hash) {
    const e = bundleEntry(lang, hash);
    if (!e) return `audio/${lang}/${hash}.mp3`;
    const blob = await loadBundle(lang);
    return URL.createObjectURL(blob.slice(e[0], e[0] + e[1], "audio/mpeg"));
  }
  if (window.AUDIO_BUNDLE) setTimeout(() => loadBundle(state.lang).catch(() => {}), 500);

  let player = null;
  let speakSeq = 0;

  async function speak(text, rate = 0.85) {
    const key = audioKey(text);
    if (!key) return;
    const seq = ++speakSeq;
    if (player) { player.pause(); player = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
    const lang = state.lang;
    const hash = fnv1a(isStressed(lang, key) && hasClip(lang, fnv1a(stressKey(text))) ? stressKey(text) : key);
    if (!hasClip(lang, hash)) return speakTTS(key, rate);
    let failed = false;
    const fallback = () => { if (failed || seq !== speakSeq) return; failed = true; audioSets[lang].delete(hash); speakTTS(key, rate); };
    let url;
    try { url = await clipUrl(lang, hash); } catch { return fallback(); }
    if (seq !== speakSeq) return;
    const a = new Audio(url);
    a.preservesPitch = true;
    a.playbackRate = rate < 0.7 ? 0.7 : 1; // 🐢 느리게 듣기
    a.onerror = fallback;
    player = a;
    const p = a.play();
    if (p && p.catch) p.catch((err) => { if (err && err.name !== "AbortError") fallback(); });
  }

  // 브라우저에 여러 음성이 있으면 신경망 계열(자연스러운 것)을 먼저 고른다.
  const voiceScore = (v) => (/natural|neural|online|premium|enhanced|siri/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  function pickVoice(lang) {
    const list = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang));
    return list.sort((x, y) => voiceScore(y) - voiceScore(x))[0];
  }

  function speakTTS(text, rate) {
    if (!window.speechSynthesis) return toast("이 브라우저는 음성 합성을 지원하지 않습니다.");
    if (!voices.length) loadVoices();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = TTS_LANG[state.lang];
    u.rate = rate;
    const v = pickVoice(state.lang);
    if (v) u.voice = v;
    else toast(`이 기기에 ${LANG_NAME[state.lang]} 음성이 없어 발음이 부정확할 수 있습니다.`);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  let toastTimer;
  function toast(msg) {
    document.querySelector(".toast")?.remove();
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg;
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 2500);
  }

  const speakBtn = (text) => `<button class="speak" data-speak="${esc(text)}" aria-label="발음 듣기">🔊</button>`;
  const slowBtn = (text) => `<button class="speak" data-speak="${esc(text)}" data-rate="0.55" aria-label="느리게 듣기" title="느리게 듣기">🐢</button>`;

  // ---------- 화면 ----------
  const video = window.VideoStudy ? VideoStudy({ state, store, esc, speakBtn, toast, LANG_NAME, allWords, mine, render: () => render() }) : null;
  const ytLink = (m) => `https://www.youtube.com/watch?v=${encodeURIComponent(m.vid)}${m.t != null ? "&t=" + m.t + "s" : ""}`;
  const fmtSec = (t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  const views = {
    mywords() {
      const all = getMine();
      const sort = state.mineSort || "added";
      const list = sort === "due" ? shuffle(all).sort((a, b) => reviewRank(a) - reviewRank(b))
        : sort === "weak" ? [...all].sort((a, b) => (a.stats ? a.stats.r / a.stats.n : -1) - (b.stats ? b.stats.r / b.stats.n : -1))
        : all;
      const withKo = all.filter((m) => m.ko).length;
      return `
        <h1>⭐ 내 단어장 <small class="sub">${LANG_NAME[state.lang]} ${all.length}개</small></h1>
        <p class="sub">영상으로 배우기에서 ☆을 눌러 모은 단어입니다. 뜻은 눌러서 고칠 수 있고, 나온 문장과 영상 위치도 함께 저장됩니다.</p>
        ${all.length ? progressPanel(all) : ""}
        ${list.length ? `
          <div class="row" style="margin-bottom:14px">
            <button class="btn primary" data-mine-go="cards">🃏 플래시카드</button>
            <button class="btn" data-mine-go="quiz" ${withKo >= 4 ? "" : "disabled title=\"뜻이 있는 단어가 4개 이상 필요합니다\""}>✅ 퀴즈</button>
            <button class="btn" data-mine-go="mylisten">🎧 듣기 퀴즈</button>
            <button class="btn" data-mine-go="myspeak">🗣️ 말하기 퀴즈</button>
            <button class="btn" data-mine-go="mywrite">✍️ 쓰기 퀴즈</button>
            <button class="btn" data-mine-go="practice">🎤 발음 연습</button>
            <button class="btn" data-mine-go="sentence" ${mineSentences().length ? "" : "disabled title=\"단어가 나온 문장이 저장된 단어가 없습니다\""}>🧩 문장 만들기</button>
            <button class="btn" data-mine-csv>⬇ 내보내기(CSV)</button>
            <button class="btn" data-mine-clear>모두 지우기</button>
          </div>
          <div class="chips">${[["added", "최근 넣은 순"], ["due", "복습할 순"], ["weak", "많이 틀린 순"]].map(([k, t]) => `<button class="chip ${sort === k ? "active" : ""}" data-mine-sort="${k}">${t}</button>`).join("")}</div>
          <div class="scroll"><table class="mine-table">
            <thead><tr><th>단어</th><th>뜻</th><th>진도</th><th>나온 문장</th><th></th></tr></thead>
            <tbody>${list.map((m) => `
              <tr>
                <td class="word">${fmt(m.w)}</td>
                <td><input class="mine-ko" data-mine-id="${esc(m.id)}" value="${esc(m.ko || "")}" placeholder="뜻 적기"></td>
                <td class="mine-prog">${wordProgress(m)}</td>
                <td>${m.ex ? `<div>${esc(m.ex)}</div>${m.exKo ? `<div class="p">${esc(m.exKo)}</div>` : ""}` : ""}
                  ${m.vid ? `<a class="v-link" href="${esc(ytLink(m))}" target="_blank" rel="noopener">▶ 영상${m.t != null ? " " + fmtSec(m.t) : ""}</a>` : ""}</td>
                <td class="nowrap">${speakBtn(m.w)}<button class="known-btn" data-mine-del="${esc(m.id)}" title="빼기">✕</button></td>
              </tr>`).join("")}</tbody>
          </table></div>` : `
          <div class="card center">
            <p>아직 모은 단어가 없습니다.</p>
            <p class="p">유튜브 영상을 넣고 단어 목록에서 ☆을 눌러 보세요.</p>
            <button class="btn primary" data-go="video">🎬 영상으로 배우기</button>
          </div>`}`;
    },
    // 내 단어장 듣기 퀴즈: 단어를 듣고 뜻·철자 고르기, 영상 장면을 듣고 들린 단어 고르기
    mylisten() {
      const q = state.mlq;
      if (!q || q.lang !== state.lang) {
        const n = getMine().length;
        return `
          <h1>🎧 내 단어장 듣기 퀴즈</h1>
          <p class="sub">내 단어장 단어를 귀로 듣고 맞히는 퀴즈입니다. 단어 소리를 듣고 뜻이나 철자를 고르거나, 그 단어가 나온 <b>영상 장면</b>을 듣고 들린 단어를 고릅니다.</p>
          ${n ? `<button class="btn primary" data-mlq="start">시작 (${Math.min(10, n)}문제)</button>` : `<div class="card center"><p>내 단어장이 비어 있습니다.</p><button class="btn primary" data-go="video">🎬 영상으로 배우기</button></div>`}`;
      }
      if (q.i >= q.items.length) {
        const wrong = q.items.filter((it) => !it.ok);
        return `
          <div class="card center">
            <div class="score">${q.score} / ${q.items.length}</div>
            <p>${q.score === q.items.length ? "완벽해요! 🎉" : q.score >= q.items.length * 0.7 ? "잘했어요! 👏" : "조금 더 들어 봐요 💪"}</p>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-mlq="start">다시 풀기</button>
              <button class="btn" data-go="mywords">⭐ 내 단어장</button>
            </div>
          </div>
          ${wrong.length ? `<h2>틀린 문제</h2><table><tbody>${wrong.map((it) => `<tr><td class="word">${fmt(it.m.w)}</td><td>${esc(it.m.ko || "")}</td><td>${speakBtn(it.m.w)}</td></tr>`).join("")}</tbody></table>` : ""}`;
      }
      const it = q.items[q.i], m = it.m, done = it.answered != null;
      const ask = { scene: "영상 장면을 듣고, 들린 단어를 고르세요", ko: "단어를 듣고 뜻을 고르세요", w: "들은 단어를 고르세요" }[it.type];
      const player = it.type === "scene" ? `
        <div class="mlq-player"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.vid)}?enablejsapi=1&autoplay=1&rel=0&playsinline=1&start=${Math.max(0, m.t - 1)}&end=${m.t + 9}${/^https?:/.test(location.origin) ? "&origin=" + encodeURIComponent(location.origin) : ""}" title="영상 장면" allow="autoplay; encrypted-media" allowfullscreen></iframe></div>
        <div class="center"><button class="btn sm" data-mlq="replay">▶ 장면 다시 듣기</button></div>` : `
        <div class="center mlq-ear">${speakBtn(m.w)}${slowBtn(m.w)}<div class="p">눌러서 다시 듣기</div></div>`;
      return `
        <h1>🎧 듣기 퀴즈 <small class="sub">${q.i + 1} / ${q.items.length} · 점수 ${q.score}</small></h1>
        <div class="progress"><div style="width:${(q.i / q.items.length) * 100}%"></div></div>
        <div class="card" style="margin-top:16px">
          <p class="sub center" style="margin:0 0 12px">${ask}</p>
          ${player}
          <div class="options" style="margin-top:14px">
            ${it.opts.map((o, i) => {
              const cls = done ? (o.id === m.id ? "correct" : i === it.answered ? "wrong" : "") : "";
              return `<button class="option ${cls}" data-mlopt="${i}" ${done ? "disabled" : ""}>${it.type === "ko" ? esc(o.ko) : fmt(o.w)}</button>`;
            }).join("")}
          </div>
          ${done ? `
            <div class="mlq-answer">
              <div><span class="word">${fmt(m.w)}</span> ${speakBtn(m.w)} ${m.ko ? `— ${esc(m.ko)}` : ""}</div>
              ${m.ex ? `<div class="p">영상 문장: ${esc(m.ex)}${m.exKo ? `<br>${esc(m.exKo)}` : ""}</div>` : ""}
            </div>
            <div class="center" style="margin-top:14px"><button class="btn primary" data-mlq="next">${q.i === q.items.length - 1 ? "결과 보기" : "다음 문제 →"}</button></div>` : ""}
        </div>`;
    },
    // 내 단어장 말하기 퀴즈: 뜻 보고 말하기 · 빈칸 문장 말하기 · 듣고 말하기 (음성 인식으로 채점, 70점 이상 통과)
    myspeak() {
      const q = state.msq;
      if (!q || q.lang !== state.lang) {
        const n = getMine().length;
        return `
          <h1>🗣️ 내 단어장 말하기 퀴즈</h1>
          <p class="sub">보거나 들은 것을 보고 ${LANG_NAME[state.lang]}로 <b>직접 말해서</b> 맞히는 퀴즈입니다. 음성 인식으로 채점하고 70점 이상이면 통과입니다. 여러 번 다시 말해도 됩니다.</p>
          <ul class="p" style="line-height:1.8">
            <li>💬 <b>뜻 보고 말하기</b>: 한국어 뜻을 보고 단어를 말합니다.</li>
            <li>🧩 <b>빈칸 문장 말하기</b>: 영상 문장의 빈칸을 채워 문장 전체를 말합니다.</li>
            <li>👂 <b>듣고 말하기</b>: 소리만 듣고 들은 단어를 따라 말합니다.</li>
          </ul>
          ${n ? `<button class="btn primary" data-msq="start">시작 (${Math.min(10, n)}문제)</button>` : `<div class="card center"><p>내 단어장이 비어 있습니다.</p><button class="btn primary" data-go="video">🎬 영상으로 배우기</button></div>`}`;
      }
      if (q.i >= q.items.length) {
        const pass = q.items.filter((it) => it.best >= 70).length;
        return `
          <div class="card center">
            <div class="score">${pass} / ${q.items.length}</div>
            <p>${pass === q.items.length ? "완벽해요! 🎉" : pass >= q.items.length * 0.7 ? "잘했어요! 👏" : "조금 더 말해 봐요 💪"}</p>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-msq="start">다시 풀기</button>
              <button class="btn" data-go="mywords">⭐ 내 단어장</button>
            </div>
          </div>
          <table><thead><tr><th>말할 것</th><th>뜻</th><th>점수</th><th></th></tr></thead><tbody>${q.items.map((it) => `
            <tr><td class="word">${fmt(it.target)}</td><td>${esc(it.m.ko || "")}</td>
              <td>${it.best == null ? "—" : `<b class="${it.best >= 70 ? "good-t" : "bad-t"}">${it.best}점</b>`}${it.revealed && it.best == null ? " (정답 봄)" : ""}</td>
              <td>${speakBtn(it.target)}</td></tr>`).join("")}</tbody></table>`;
      }
      const it = q.items[q.i], m = it.m, key = `msq:${q.n}:${q.i}`;
      // 방금 채점된 결과를 이 문제 점수로 기록 (정답을 본 뒤에는 연습으로만)
      if (recState.key === key && recState.result && recState.result !== it.lastRes) {
        it.lastRes = recState.result;
        if (!it.revealed) it.best = Math.max(it.best ?? 0, recState.result.score);
      }
      const passed = it.best >= 70;
      const ask = {
        recall: `<div class="p center">이 뜻의 ${LANG_NAME[state.lang]} 단어를 말해 보세요</div><div class="q-prompt">${esc(m.ko)}</div>`,
        blank: `<div class="p center">빈칸을 채워 문장 전체를 말해 보세요</div><div class="q-prompt sm">${esc(it.blanked)}</div>
          <div class="center p">빈칸: ${esc(m.ko || "?")}${it.ko ? ` · 문장 뜻: ${esc(it.ko)}` : ""}</div>`,
        listen: `<div class="p center">잘 듣고 들은 단어를 따라 말해 보세요</div>
          <div class="center mlq-ear">${speakBtn(it.target)}${slowBtn(it.target)}<div class="p">눌러서 다시 듣기</div></div>`,
      }[it.type];
      return `
        <h1>🗣️ 말하기 퀴즈 <small class="sub">${q.i + 1} / ${q.items.length} · 통과 ${q.items.filter((x) => x.best >= 70).length}</small></h1>
        <div class="progress"><div style="width:${(q.i / q.items.length) * 100}%"></div></div>
        <div class="card" style="margin-top:16px">
          ${ask}
          ${passed ? `<div class="fb good">통과! (${it.best}점) 🎉</div>` : ""}
          ${it.revealed || passed ? `<div class="mlq-answer center"><span class="word">${fmt(it.target)}</span> ${speakBtn(it.target)}${slowBtn(it.target)}${m.ko && it.type !== "recall" ? ` — ${esc(m.ko)}` : ""}</div>` : ""}
          ${micBlock(key, it.target, { prompt: it.type === "blank" ? "마이크를 누르고 문장 전체를 말하세요" : "마이크를 누르고 말하세요" })}
          <div class="row" style="justify-content:center;margin-top:12px">
            ${!passed && !it.revealed ? `<button class="btn" data-msq="reveal">모르겠어요 (정답 보기)</button>` : ""}
            <button class="btn primary" data-msq="next">${q.i === q.items.length - 1 ? "결과 보기" : passed || it.revealed ? "다음 문제 →" : "건너뛰기 →"}</button>
          </div>
        </div>`;
    },
    // 내 단어장 쓰기 퀴즈: 뜻 보고 쓰기 · 듣고 쓰기 · 빈칸 채우기 (화면 키릴 자판 제공)
    mywrite() {
      const q = state.mwq;
      if (!q || q.lang !== state.lang) {
        const n = getMine().length;
        return `
          <h1>✍️ 내 단어장 쓰기 퀴즈</h1>
          <p class="sub">${LANG_NAME[state.lang]} 단어를 직접 써서 맞히는 퀴즈입니다. 키릴 자판이 없어도 화면 자판으로 쓸 수 있습니다. 강세 표시는 쓰지 않아도 되고, ё는 е로 써도 맞습니다.</p>
          <ul class="p" style="line-height:1.8">
            <li>💬 <b>뜻 보고 쓰기</b>: 한국어 뜻을 보고 단어를 씁니다.</li>
            <li>🎧 <b>듣고 쓰기</b>: 소리를 듣고 받아씁니다.</li>
            <li>🧩 <b>빈칸 채우기</b>: 영상 문장의 빈칸에 들어갈 말을 문장 속 모양 그대로 씁니다.</li>
          </ul>
          ${n ? `<button class="btn primary" data-mwq="start">시작 (${Math.min(10, n)}문제)</button>` : `<div class="card center"><p>내 단어장이 비어 있습니다.</p><button class="btn primary" data-go="video">🎬 영상으로 배우기</button></div>`}`;
      }
      if (q.i >= q.items.length) {
        const ok = q.items.filter((it) => it.ok).length;
        return `
          <div class="card center">
            <div class="score">${ok} / ${q.items.length}</div>
            <p>${ok === q.items.length ? "완벽해요! 🎉" : ok >= q.items.length * 0.7 ? "잘했어요! 👏" : "조금 더 써 봐요 💪"}</p>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-mwq="start">다시 풀기</button>
              <button class="btn" data-go="mywords">⭐ 내 단어장</button>
            </div>
          </div>
          <table><thead><tr><th>정답</th><th>뜻</th><th>내 답</th><th></th></tr></thead><tbody>${q.items.map((it) => `
            <tr><td class="word">${fmt(it.show)}</td><td>${esc(it.m.ko || "")}</td>
              <td>${it.ok ? `<b class="good-t">✓ ${esc(it.given)}</b>` : `<span class="bad-t">${it.given ? esc(it.given) : "—"}</span>`}${it.hints ? ` <small class="p">힌트 ${it.hints}</small>` : ""}</td>
              <td>${speakBtn(it.show)}</td></tr>`).join("")}</tbody></table>`;
      }
      const it = q.items[q.i], m = it.m, done = it.done;
      const ask = {
        recall: `<div class="p center">이 뜻의 ${LANG_NAME[state.lang]} 단어를 쓰세요</div><div class="q-prompt">${esc(m.ko)}</div>`,
        dict: `<div class="p center">잘 듣고 받아쓰세요</div><div class="center mlq-ear">${speakBtn(it.target)}${slowBtn(it.target)}<div class="p">눌러서 다시 듣기</div></div>`,
        blank: `<div class="p center">빈칸에 들어갈 말을 문장 속 모양 그대로 쓰세요</div><div class="q-prompt sm">${esc(it.blanked)}</div>
          <div class="center p">뜻: ${esc(m.ko || "?")}${it.ko ? ` · 문장 뜻: ${esc(it.ko)}` : ""}</div>`,
      }[it.type];
      const hintText = it.hints ? it.answer.slice(0, it.hints) : "";
      const keys = KEYS[state.lang].map((row) => `<div class="kb-row">${[...row].map((c) => `<button class="kb-key" data-kb="${c}">${c}</button>`).join("")}</div>`).join("");
      return `
        <h1>✍️ 쓰기 퀴즈 <small class="sub">${q.i + 1} / ${q.items.length} · 맞힘 ${q.items.filter((x) => x.ok).length}</small></h1>
        <div class="progress"><div style="width:${(q.i / q.items.length) * 100}%"></div></div>
        <div class="card" style="margin-top:16px">
          ${ask}
          <div class="mwq-input-row">
            <input class="mwq-input ${done ? (it.ok ? "ok" : "ng") : ""}" value="${esc(it.typed || "")}" placeholder="${hintText ? esc(hintText) + "…" : "여기에 쓰세요"}" autocomplete="off" autocapitalize="off" spellcheck="false" lang="${state.lang}" ${done ? "disabled" : ""}>
            ${done ? "" : `<button class="btn primary" data-mwq="check">확인</button>`}
          </div>
          ${done ? `
            <div class="fb ${it.ok ? "good" : "bad"}">${it.ok ? "정답입니다! 🎉" : it.half ? "기본형은 맞았어요! 하지만 문장 속에서는 모양이 달라요." : "아쉬워요!"}</div>
            ${it.ok ? "" : `<div class="center mwq-diff">정답: ${it.diff}</div>`}
            <div class="mlq-answer center"><span class="word">${fmt(it.show)}</span> ${speakBtn(it.show)}${slowBtn(it.show)}${m.ko ? ` — ${esc(m.ko)}` : ""}${it.type === "blank" ? `<div class="p">기본형: ${fmt(m.w)}</div>` : ""}</div>
            <div class="center" style="margin-top:14px"><button class="btn primary" data-mwq="next">${q.i === q.items.length - 1 ? "결과 보기" : "다음 문제 →"}</button></div>` : `
            <div class="kb">${keys}<div class="kb-row"><button class="kb-key wide" data-kb="⌫">⌫ 지우기</button><button class="kb-key wide" data-kb=" ">띄어쓰기</button></div></div>
            <div class="row" style="justify-content:center;margin-top:10px">
              <button class="btn sm" data-mwq="hint" ${it.hints >= it.answer.length - 1 ? "disabled" : ""}>💡 한 글자 힌트</button>
              <button class="btn sm" data-mwq="giveup">모르겠어요</button>
            </div>`}
        </div>`;
    },
    video() { return video ? video.view() : "<p>영상 기능을 불러오지 못했습니다.</p>"; },
    home() {
      const known = getKnown();
      const total = allWords().length;
      const pct = Math.round((known.size / total) * 100);
      const menu = [
        ["alphabet", "🔤", "알파벳", "키릴 문자 33자와 발음"],
        ["words", "📖", "단어장", `주제별 단어 ${total}개`],
        ["cards", "🃏", "플래시카드", "뒤집으며 암기하기"],
        ["quiz", "✅", "퀴즈", "4지선다 10문제"],
        ["practice", "🎤", "발음 연습", "말하면 점수와 피드백"],
        ["milquiz", "🪖", "군사 퀴즈", "군사 단어·문장 15문제"],
        ["sentence", "🧩", "문장 만들기", `단어 순서 맞추기 ${SENTENCES.length}문장`],
        ["proverb", "📜", "명언 · 속담", "듣고 따라 말하기"],
        ["grammar", "📐", "문법 강의", `기초 문법 ${GRAMMAR.length}강`],
        ["forms", "🔀", "형태 변화", "격변화표 · 전치사·숫자 뒤 변화"],
        ["compare", "⚖️", "러↔우 비교", "두 언어의 차이점"],
        ["video", "🎬", "영상으로 배우기", "자막 자동 생성 · 번역 · 단어"],
        ["mywords", "⭐", "내 단어장", getMine().length ? `${getMine().length}개 · 오늘 복습 ${getMine().filter(isDue).length}개` : "영상에서 모은 단어"],
      ];
      return `
        <div class="card hero">
          <div>
            <h1>${LANG_NAME[state.lang]} 공부를 시작해요</h1>
            <p class="sub">진도는 언어별로 이 브라우저에 저장됩니다.</p>
          </div>
          <div class="hero-stats">
            <div><b>${known.size}<small> / ${total}</small></b><small>외운 단어</small></div>
            <div><b>⭐ ${FX.xp}</b><small>경험치</small></div>
            <div><b>🔥 ${FX.best}</b><small>최고 연속</small></div>
          </div>
          <div class="progress" title="${pct}%"><div style="width:${pct}%"></div></div>
        </div>
        <h2>학습 메뉴</h2>
        <div class="grid menu-grid">
          ${menu.map(([v, i, t, d]) => `<button class="card menu-card" data-go="${v}"><div class="icon">${i}</div><b>${t}</b><small>${d}</small></button>`).join("")}
        </div>
        <h2>주제별 진도</h2>
        <div class="grid">
          ${CATEGORIES.map((c) => {
            const n = c.words.filter((_, i) => known.has(`${c.id}:${i}`)).length;
            return `<button class="card cat-card menu-card" data-go="words" data-cat="${c.id}"><div>${c.icon} <b style="display:inline">${c.name}</b></div><small class="sub">${n} / ${c.words.length}</small>
              <div class="progress"><div style="width:${(n / c.words.length) * 100}%"></div></div></button>`;
          }).join("")}
        </div>`;
    },

    alphabet() {
      const list = ALPHABET[state.lang];
      const other = state.lang === "ru" ? "우크라이나어" : "러시아어";
      return `
        <h1>${LANG_NAME[state.lang]} 알파벳 (${list.length}자)</h1>
        <p class="sub">테두리가 강조된 글자는 ${other}에는 없는 글자입니다. 글자 카드를 누르면 글자 이름을, 🔊를 누르면 예시 단어를 들려줍니다.</p>
        <div class="grid letters">
          ${list.map((a) => `
            <div class="card letter ${UNIQUE[state.lang].includes(a.l) ? "unique" : ""}" data-say="${esc(a.nc)}" role="button" tabindex="0" title="눌러서 글자 이름 듣기">
              ${speakBtn(a.ex)}
              <div class="big">${esc(a.l)}</div>
              <div class="name">${esc(a.n)}</div>
              <div class="pron">소리 ${esc(a.p)}</div>
              <div class="note">${esc(a.note)}</div>
              <div class="ex">${fmt(a.ex)} · ${esc(a.exKo)}</div>
            </div>`).join("")}
        </div>`;
    },

    words() {
      const known = getKnown();
      const list = wordsFor(state.cat);
      return `
        <h1>단어장</h1>
        <p class="sub">'외움'을 표시하면 진도에 반영됩니다. ${state.stress ? "<span class=\"stress\">강조된 모음</span>에 강세가 있습니다. 한 음절 단어는 표시하지 않습니다." : ""}</p>
        ${catChips()}
        <p class="wcount">${list.length}개 · 외움 ${list.filter((w) => known.has(w.id)).length}개</p>
        <div class="wgrid">
          ${list.map((w) => `
            <div class="wcard ${known.has(w.id) ? "known" : ""}">
              ${pic(w, "wpic wtile")}
              <div class="wbody">
                <div class="wterm">${fmt(term(w))}</div>
                <div class="p">${esc(pron(w))}</div>
                <div class="wko">${esc(w.ko)}</div>
                <div class="wacts">${speakBtn(term(w))}<button class="known-btn ${known.has(w.id) ? "on" : ""}" data-known="${w.id}">${known.has(w.id) ? "✓ 외움" : "외움"}</button></div>
              </div>
            </div>`).join("")}
        </div>`;
    },

    cards() {
      if (!state.cards || state.cards.lang !== state.lang || state.cards.cat !== state.cat) {
        state.cards = { lang: state.lang, cat: state.cat, list: shuffle(wordsFor(state.cat)), i: 0, flipped: false };
      }
      const c = state.cards;
      const w = c.list[c.i];
      const known = getKnown();
      return `
        <h1>플래시카드</h1>
        <p class="sub">카드를 눌러 뒤집어 보세요. 키보드: Space(뒤집기) ←/→(이동)</p>
        ${catChips()}
        <div class="flash-wrap">
          <div class="flash ${c.flipped ? "flipped" : ""}" id="flash">
            <div class="face front"><div class="term">${fmt(term(w))}</div><div class="hint">눌러서 뜻 보기</div></div>
            <div class="face back">${pic(w, "wpic big")}<div class="term" style="font-size:1.6rem">${esc(w.ko)}</div><div>${esc(pron(w))}</div></div>
          </div>
          <div class="row" style="justify-content:space-between;margin-top:14px">
            <button class="btn" data-card="prev" ${c.i === 0 ? "disabled" : ""}>← 이전</button>
            <span>${c.i + 1} / ${c.list.length}</span>
            <button class="btn" data-card="next" ${c.i === c.list.length - 1 ? "disabled" : ""}>다음 →</button>
          </div>
          <div class="row" style="justify-content:center;margin-top:12px">
            ${speakBtn(term(w))}
            <button class="known-btn ${known.has(w.id) ? "on" : ""}" data-known="${w.id}">${known.has(w.id) ? "✓ 외움" : "외움 표시"}</button>
            <button class="btn" data-card="shuffle">🔀 섞기</button>
          </div>
          <div class="row" style="justify-content:center;margin-top:8px">${slowBtn(term(w))}<span class="p">느리게 듣기</span></div>
          ${micBlock(`w:${w.id}`, term(w), { ko: w.n || w.ko, id: w.id, compact: true, prompt: "🎤 눌러서 발음 연습" })}
        </div>`;
    },

    quiz() {
      const q = state.quiz;
      if (!q || q.lang !== state.lang) {
        return `
          <h1>퀴즈</h1>
          <p class="sub">범위를 고르고 시작하세요. 10문제, 4지선다입니다.</p>
          ${catChips()}
          <button class="btn primary" data-quiz="start">퀴즈 시작</button>`;
      }
      if (q.i >= q.items.length) {
        const wrong = q.items.filter((it) => !it.ok);
        return `
          <div class="card center">
            <div class="score">${q.score} / ${q.items.length}</div>
            <p>${q.score === q.items.length ? "완벽해요! 🎉" : q.score >= 7 ? "잘했어요! 👏" : "조금 더 연습해 봐요 💪"}</p>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-quiz="start">다시 풀기</button>
              <button class="btn" data-quiz="reset">범위 바꾸기</button>
            </div>
          </div>
          ${wrong.length ? `<h2>틀린 문제</h2><table><tbody>${wrong.map((it) => `<tr><td class="word">${fmt(term(it.w))}</td><td>${esc(it.w.ko)}</td><td>${speakBtn(term(it.w))}</td></tr>`).join("")}</tbody></table>` : ""}`;
      }
      const it = q.items[q.i];
      return `
        <h1>퀴즈 <small class="sub">${q.i + 1} / ${q.items.length} · 점수 ${q.score}</small></h1>
        <div class="progress"><div style="width:${(q.i / q.items.length) * 100}%"></div></div>
        <div class="card" style="margin-top:16px">
          <p class="sub center" style="margin:0">${it.dir === "toKo" ? "뜻은 무엇일까요?" : `${LANG_NAME[state.lang]}로 무엇일까요?`}</p>
          <div class="q-prompt">${it.dir === "toKo" ? fmt(term(it.w)) : pic(it.w, "wpic big") + esc(it.w.ko)}</div>
          ${it.dir === "toKo" ? `<div class="center" style="margin:-10px 0 16px">${speakBtn(term(it.w))}</div>` : ""}
          <div class="options">
            ${it.opts.map((o, i) => {
              let cls = "";
              if (it.answered != null) {
                if (o.id === it.w.id) cls = "correct";
                else if (i === it.answered) cls = "wrong";
              }
              return `<button class="option ${cls}" data-opt="${i}" ${it.answered != null ? "disabled" : ""}>${it.dir === "toKo" ? esc(o.ko) : fmt(term(o))}</button>`;
            }).join("")}
          </div>
          ${it.answered != null ? `<div class="center" style="margin-top:16px"><button class="btn primary" data-quiz="next">${q.i === q.items.length - 1 ? "결과 보기" : "다음 문제 →"}</button></div>` : ""}
        </div>`;
    },

    practice() {
      const sp = ensurePractice();
      const w = sp.list[sp.i];
      const best = getBest();
      const scores = sp.list.map((x) => best[x.id]).filter((v) => v != null);
      const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
      return `
        <h1>발음 연습</h1>
        <p class="sub">원어민 발음을 듣고 따라 말하면, 음성 인식으로 얼마나 비슷한지 점수와 피드백을 드립니다.</p>
        ${catChips()}
        <div class="card practice">
          <div class="row" style="justify-content:space-between">
            <span class="p">${sp.i + 1} / ${sp.list.length}${avg != null ? ` · 이 주제 평균 ${avg}점` : ""}</span>
            <span class="p">${best[w.id] != null ? `최고 ${best[w.id]}점` : "아직 기록 없음"}</span>
          </div>
          <div class="center">
            <div class="term big">${fmt(term(w))}</div>
            ${pic(w, "wpic big")}<div class="p">${esc(w.ko)} · ${esc(pron(w))}</div>
            <div class="row" style="justify-content:center;margin:10px 0">${speakBtn(term(w))}${slowBtn(term(w))}<span class="p">먼저 들어 보세요</span></div>
          </div>
          ${micBlock(`w:${w.id}`, term(w), { ko: w.n || w.ko, id: w.id })}
          <div class="row" style="justify-content:space-between;margin-top:14px">
            <button class="btn" data-pr="prev" ${sp.i === 0 ? "disabled" : ""}>← 이전</button>
            <button class="btn" data-pr="shuffle">🔀 섞기</button>
            <button class="btn primary" data-pr="next" ${sp.i === sp.list.length - 1 ? "disabled" : ""}>다음 →</button>
          </div>
        </div>
        ${micTips()}`;
    },

    sentence() {
      const st = ensureSentence();
      const s = st.list[st.i];
      const tokens = tokenize(term(s));
      const ko = state.lang === "uk" && s.koUk ? s.koUk : s.ko;
      const done = st.checked === true;
      const ORDER = ["일상", "식당·쇼핑", "여행", "응급", "군사"];
      const nMine = mineSentences().length;
      const tags = ["전체", ...(nMine ? [MINE_TAG] : []), ...[...new Set(SENTENCES.map((x) => x.tag))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))];
      const slot = st.picked.map((ti, pos) => {
        let cls = "";
        if (st.checked === false) cls = st.tiles[ti] === tokens[pos] ? "ok" : "ng";
        if (done) cls = "ok";
        return `<button class="tile in ${cls}" data-unpick="${pos}" ${done ? "disabled" : ""}>${fmt(st.tiles[ti])}</button>`;
      }).join("");
      const pool = st.tiles.map((tk, ti) => st.picked.includes(ti) ? `<span class="tile ghost">${fmt(tk)}</span>` : `<button class="tile" data-pick="${ti}">${fmt(tk)}</button>`).join("");
      return `
        <h1>문장 만들기</h1>
        <p class="sub">한국어 문장을 보고 단어 카드를 순서대로 눌러 ${LANG_NAME[state.lang]} 문장을 완성하세요. 맞히면 소리 내어 말하기 연습도 할 수 있습니다.</p>
        <div class="chips">${tags.map((t) => `<button class="chip ${st.tag === t ? "active" : ""}" data-stag="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        <div class="card sentence">
          <div class="row" style="justify-content:space-between"><span class="p">${st.i + 1} / ${st.list.length} · ${esc(s.tag)}</span><span class="p">맞힌 문장 ${st.solved.size}개</span></div>
          ${s.mine ? `
            <div class="ko-prompt">${ko ? esc(ko) : `영상에서 들은 문장을 맞춰 보세요`}</div>
            <div class="mine-hint">⭐ <b>${fmt(s.mine.w)}</b>${s.mine.ko ? ` — ${esc(s.mine.ko)}` : ""}${!ko ? " 이(가) 들어간 문장" : ""}
              ${s.mine.vid ? `<a class="v-link" href="${esc(ytLink(s.mine))}" target="_blank" rel="noopener">▶ 영상${s.mine.t != null ? " " + fmtSec(s.mine.t) : ""}</a>` : ""}</div>` : `
          <div class="ko-prompt">${esc(ko)}</div>`}
          <div class="slot ${st.checked === false ? "wrong" : ""} ${done ? "right" : ""}">${slot || `<span class="p">아래 단어를 순서대로 눌러 주세요</span>`}</div>
          <div class="pool">${pool}</div>
          ${st.checked === false ? `<p class="fb bad">빨간 단어의 위치가 틀렸어요. 눌러서 빼고 다시 놓아 보세요.</p>` : ""}
          ${st.reveal && !done ? `<p class="fb">정답: <b>${fmt(term(s))}</b></p>` : ""}
          ${done ? `
            <div class="fb good">정답입니다! 🎉</div>
            <div class="center"><div class="term">${fmt(term(s))}</div>
              <div class="row" style="justify-content:center;margin:8px 0">${speakBtn(term(s))}${slowBtn(term(s))}<span class="p">듣고 따라 말해 보세요</span></div></div>
            ${micBlock(`s:${state.lang}:${st.i}:${s.ru}`, term(s), { compact: true, prompt: "문장 전체를 말해 보세요" })}` : `
            <div class="row" style="margin-top:12px">
              <button class="btn primary" data-sent="check" ${st.picked.length !== st.tiles.length ? "disabled" : ""}>정답 확인</button>
              <button class="btn" data-sent="clear">다시 놓기</button>
              <button class="btn" data-sent="hint">💡 힌트</button>
              <button class="btn" data-sent="reveal">정답 보기</button>
            </div>`}
          <div class="row" style="justify-content:space-between;margin-top:14px">
            <button class="btn" data-sent="prev" ${st.i === 0 ? "disabled" : ""}>← 이전</button>
            <button class="btn primary" data-sent="next" ${st.i === st.list.length - 1 ? "disabled" : ""}>다음 문장 →</button>
          </div>
        </div>
        <p class="p" style="margin-top:12px">러시아어·우크라이나어는 어순이 비교적 자유로워 다른 순서도 맞는 경우가 있지만, 여기서는 가장 자연스러운 기본 어순 하나만 정답으로 처리합니다.</p>`;
    },

    proverb() {
      const list = PROVERBS[state.lang];
      return `
        <h1>명언 · 속담</h1>
        <p class="sub">${LANG_NAME[state.lang]}권에서 자주 쓰는 속담과 유명한 말입니다. 듣고 따라 말하며 외워 보세요.</p>
        <div class="prov-list">
          ${list.map((p, i) => `
            <article class="card prov">
              <div class="prov-text">${fmt(p.text)}</div>
              ${p.by ? `<div class="p">— ${fmt(p.by)}</div>` : ""}
              <div class="prov-lit">직역: ${esc(p.lit)}</div>
              <div class="prov-mean">뜻: ${esc(p.mean)}</div>
              <div class="row" style="margin-top:10px">
                ${speakBtn(p.text)}${slowBtn(p.text)}
                <button class="btn sm" data-prov="${i}">${state.provOpen === i ? "닫기" : "🎤 따라 말하기"}</button>
              </div>
              ${state.provOpen === i ? micBlock(`p:${state.lang}:${i}`, p.text, { compact: true, prompt: "문장 전체를 말해 보세요" }) : ""}
            </article>`).join("")}
        </div>`;
    },

    grammar() {
      const L = GRAMMAR[state.lesson];
      const c = L[state.lang];
      const block = (b) => {
        if (b.t === "p") return `<p>${fmt(b.text)}</p>`;
        if (b.t === "tip") return `<div class="tip">💡 ${fmt(b.text)}</div>`;
        if (b.t === "table") return `<div class="scroll"><table class="g-table"><thead><tr>${b.head.map((h) => `<th>${fmt(h)}</th>`).join("")}</tr></thead>
          <tbody>${b.rows.map((r) => `<tr>${r.map((x, i) => `<td class="${/[а-яёіїєґ]/i.test(x) ? "word" : ""}">${fmt(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
        if (b.t === "ex") return `<ul class="ex-list">${b.items.map(([t, k]) => `
          <li>${speakBtn(t)}<div><div class="word">${fmt(t)}</div><div class="p">${esc(k)}</div></div></li>`).join("")}</ul>`;
        return "";
      };
      const checks = c.check.map((q, qi) => {
        const key = `${state.lang}:${L.id}:${qi}`;
        const ans = state.gAns[key];
        return `<div class="g-check">
          <div class="g-q">${qi + 1}. ${fmt(q.q)}</div>
          <div class="row">${q.opts.map((o, oi) => {
            let cls = "";
            if (ans != null) { if (oi === q.a) cls = "correct"; else if (oi === ans) cls = "wrong"; }
            return `<button class="option sm ${cls}" data-gq="${key}:${oi}" ${ans != null ? "disabled" : ""}>${fmt(o)}</button>`;
          }).join("")}</div>
          ${ans != null ? `<div class="p">${ans === q.a ? "정답입니다! ✓" : "다시 한번 확인해 보세요."}</div>` : ""}
        </div>`;
      }).join("");
      const n = GRAMMAR.length;
      return `
        <h1>문법 강의 <small class="sub">${LANG_NAME[state.lang]}</small></h1>
        <p class="sub">처음부터 순서대로 보는 것을 추천합니다. 상단에서 언어를 바꾸면 같은 강의를 다른 언어로 볼 수 있습니다.</p>
        <div class="chips">${GRAMMAR.map((g, i) => `<button class="chip ${i === state.lesson ? "active" : ""}" data-lesson="${i}">${i + 1}. ${esc(g.title)}</button>`).join("")}</div>
        <article class="card lesson">
          <h2>${state.lesson + 1}강. ${esc(L.title)}</h2>
          ${c.blocks.map(block).join("")}
          <h3>확인 문제</h3>
          ${checks}
          <button class="btn" data-greset="${state.lang}:${L.id}">문제 다시 풀기</button>
        </article>
        <div class="row" style="justify-content:space-between;margin-top:14px">
          <button class="btn" data-lesson="${state.lesson - 1}" ${state.lesson === 0 ? "disabled" : ""}>← 이전 강의</button>
          <button class="btn primary" data-lesson="${state.lesson + 1}" ${state.lesson === n - 1 ? "disabled" : ""}>다음 강의 →</button>
        </div>`;
    },

    forms() {
      const lang = state.lang, L = FORMS[lang];
      const mode = state.fMode;
      const modes = [["table", "📋 격변화표"], ["prep", "➡️ 전치사 붙이기"], ["num", "🔢 숫자 붙이기"], ["quiz", "✅ 연습 문제"]];
      const noun = L.nouns.find((n) => n.id === state.fNoun) || L.nouns[0];
      const nounChips = (list) => `<div class="chips">${list.map((n) => `<button class="chip ${n.id === noun.id ? "active" : ""}" data-fn="${n.id}">${pic(n)} ${fmt(n.sg[0])} <small>${esc(n.ko)}</small></button>`).join("")}</div>`;
      const ph = (prev, p, form) => `${prev ? fmt(prev) + " " : ""}<b class="fprep">${fmt(p)}</b> ${fmt(form)}`;
      let body = "";
      if (mode === "table") {
        const gname = { m: "남성", f: "여성", n: "중성" }[noun.g];
        body = `
          ${nounChips(L.nouns)}
          <div class="card">
            <h2>${pic(noun, "wpic big")} ${fmt(noun.sg[0])} <small class="sub">${esc(noun.ko)} · ${gname}${noun.anim ? " · 사람(활동체)" : ""}</small></h2>
            <div class="scroll"><table class="g-table">
              <thead><tr><th>격</th><th>질문</th><th>단수</th><th>복수</th></tr></thead>
              <tbody>${L.cases.map((c, i) => {
                const s = noun.sg[i], p = noun.pl[i];
                return `<tr><td>${c}</td><td class="word">${fmt(L.caseQ[i])}</td>
                  <td class="word">${s ? `${fmt(s)} ${speakBtn(s)}` : "—"}</td>
                  <td class="word">${p ? `${fmt(p)} ${speakBtn(p)}` : "—"}</td></tr>`;
              }).join("")}</tbody>
            </table></div>
            ${noun.anim ? `<div class="tip">💡 사람·동물(활동체)은 대격이 생격과 같은 모양입니다.</div>` : ""}
            ${lang === "uk" && !noun.sg[6] ? `<div class="tip">💡 호격은 주로 사람을 부를 때 씁니다.</div>` : ""}
          </div>`;
      } else if (mode === "prep") {
        const pi = Math.min(state.fPrep, L.preps.length - 1);
        const pr = L.preps[pi];
        const pl = state.fPl;
        const nouns = pr.nouns.map((id) => L.nouns.find((n) => n.id === id));
        const frames = prepFrames(pr);
        const rows = nouns.map((n) => {
          const cells = frames.map((fr) => {
            const r = prepPhrase(lang, pr, n, pl, fr);
            const why = prepWhy(lang, pr, fr, r).replace(L.cases[pr.c], "").replace(/^ · /, "");
            return `<td class="word">${ph(fr, r.p, r.form)} ${speakBtn(r.text)}${why ? `<div class="fwhy">${esc(why)}</div>` : ""}</td>`;
          }).join("");
          return `<tr><td>${pic(n)} ${fmt(n.sg[0])}<div class="p">${esc(n.ko)}</div></td>${cells}</tr>`;
        }).join("");
        const head = pr.eu ? `<th>명사</th><th>문장 처음</th>${pr.f.map((f) => `<th>${fmt(f)} ___</th>`).join("")}` : `<th>명사</th><th>${fmt(pr.p)} + ${L.cases[pr.c]}</th>`;
        body = `
          <div class="chips">${L.preps.map((p, i) => `<button class="chip ${i === pi ? "active" : ""}" data-fp="${i}">${fmt(p.p)} <small>+${L.cases[p.c]} · ${esc(p.ko)}</small></button>`).join("")}</div>
          <div class="card">
            <h2><b class="fprep">${fmt(pr.p)}</b> + ${L.cases[pr.c]} <small class="sub">${esc(pr.ko)}</small></h2>
            <p class="p">${fmt(pr.p)} 뒤에 오는 명사는 <b>${L.cases[pr.c]}</b>(${fmt(L.caseQ[pr.c])})으로 바뀝니다.${pr.eu ? ` 그리고 ${fmt(pr.p)} 자체도 <b>앞에 오는 말의 끝소리</b>와 뒤 단어의 첫소리에 따라 모양이 바뀝니다.` : ""}</p>
            <div class="row"><button class="chip ${!pl ? "active" : ""}" data-fpl="0">단수</button><button class="chip ${pl ? "active" : ""}" data-fpl="1">복수</button></div>
            <div class="scroll"><table class="g-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>
          </div>`;
      } else if (mode === "num") {
        const ni = Math.min(state.fNum, L.nums.length - 1);
        const num = L.nums[ni];
        const kind = numKind(num.n);
        const rows = L.nouns.map((n) => {
          const r = numPhrase(lang, num, n);
          return `<tr><td>${pic(n)} ${fmt(n.sg[0])}<div class="p">${esc(n.ko)}</div></td><td class="word"><b class="fprep">${fmt(typeof num.w === "string" ? num.w : num.w[n.g])}</b> ${fmt(r.form)} ${speakBtn(r.text)}</td></tr>`;
        }).join("");
        body = `
          <div class="chips">${L.nums.map((x, i) => `<button class="chip ${i === ni ? "active" : ""}" data-fnum="${i}">${x.n}</button>`).join("")}</div>
          <div class="card">
            <h2>${num.n} + <b class="fprep">${NUM_KIND_KO[lang][kind]}</b></h2>
            <div class="scroll"><table class="g-table"><thead><tr><th>앞에 오는 숫자</th><th>명사 형태</th></tr></thead><tbody>
              <tr class="${kind === "sg" ? "fhl" : ""}"><td>1, 21, 31 …</td><td>${NUM_KIND_KO[lang].sg}</td></tr>
              <tr class="${kind === "n2" ? "fhl" : ""}"><td>2, 3, 4, 22 …</td><td>${NUM_KIND_KO[lang].n2}</td></tr>
              <tr class="${kind === "gpl" ? "fhl" : ""}"><td>5–20, 25 …, 100 · 11–14는 늘 여기</td><td>${NUM_KIND_KO[lang].gpl}</td></tr>
            </tbody></table></div>
            <div class="scroll"><table class="g-table"><thead><tr><th>명사</th><th>${num.n} + 명사</th></tr></thead><tbody>${rows}</tbody></table></div>
            <div class="tip">💡 1과 2는 명사의 성(남성·여성·중성)에 맞춰 모양이 바뀝니다.</div>
          </div>`;
      } else {
        const q = state.fq;
        if (!q) body = `<div class="card"><p>전치사·숫자·앞에 오는 말에 맞는 형태를 고르는 문제 10개입니다.</p><button class="btn primary" data-fq="start">시작하기</button></div>`;
        else if (q.i >= q.items.length) body = `<div class="card"><h2>${q.score} / ${q.items.length}</h2><p class="p">틀린 문제는 격변화표와 전치사·숫자 화면에서 다시 확인해 보세요.</p><button class="btn primary" data-fq="start">다시 풀기</button></div>`;
        else {
          const it = q.items[q.i];
          body = `<div class="card">
            <div class="p">${q.i + 1} / ${q.items.length} · 맞힘 ${q.score}</div>
            <h2 class="word">${fmt(it.prompt)}</h2>
            <p class="p">${fmt(it.hint)}</p>
            <div class="options">${it.opts.map((o, oi) => {
              let cls = "";
              if (q.picked != null) { if (oi === it.a) cls = "correct"; else if (oi === q.picked) cls = "wrong"; }
              return `<button class="option ${cls}" data-fopt="${oi}" ${q.picked != null ? "disabled" : ""}>${fmt(o)}</button>`;
            }).join("")}</div>
            ${q.picked != null ? `<div class="tip">💡 ${fmt(it.say)} ${speakBtn(it.say)}<br>${esc(it.why)}</div>
              <button class="btn primary" data-fq="next">다음 →</button>` : ""}
          </div>`;
        }
      }
      return `
        <h1>형태 변화 <small class="sub">${LANG_NAME[state.lang]}</small></h1>
        <p class="sub">명사는 앞에 무엇이 오느냐(전치사·숫자)에 따라 끝이 바뀝니다.${lang === "uk" ? " 우크라이나어는 전치사 у/в, з/із/зі도 앞에 오는 말의 끝소리에 따라 바뀝니다." : " 러시아어는 в/во, с/со, о/об처럼 전치사가 뒤 단어의 첫소리에 따라 바뀌기도 합니다."}</p>
        <div class="chips">${modes.map(([m, t]) => `<button class="chip ${m === mode ? "active" : ""}" data-fm="${m}">${t}</button>`).join("")}</div>
        ${body}`;
    },

    milquiz() {
      const q = state.mq;
      const scopes = MIL_SCOPES.map((s) => {
        const best = getMqBest(s.id);
        return `<button class="chip ${state.mqScope === s.id ? "active" : ""}" data-mscope="${s.id}">${s.name}${best != null ? ` <small>· 최고 ${best}</small>` : ""}</button>`;
      }).join("");
      if (!q || q.lang !== state.lang) {
        return `
          <h1>🪖 군사 퀴즈</h1>
          <p class="sub">군사 단어·코드·문장만 모아 ${MQ_N}문제를 냅니다. 단어 뜻, 단어 고르기, 듣기, 문장 해석, 빈칸 채우기가 섞여 나옵니다.</p>
          <div class="chips">${scopes}</div>
          <div class="card">
            <div class="grid mq-types">
              ${Object.entries(MQ_TYPES).map(([, t]) => `<div><b>${t.icon} ${t.name}</b><div class="p">${t.desc}</div></div>`).join("")}
            </div>
          </div>
          <div class="row" style="margin-top:14px"><button class="btn primary" data-mq="start">퀴즈 시작</button>
            <span class="p">범위: ${esc(MIL_SCOPES.find((s) => s.id === state.mqScope).name)}</span></div>`;
      }
      if (q.i >= q.items.length) {
        const wrong = q.items.filter((it) => it.answered !== it.answer);
        const pct = Math.round((q.score / q.items.length) * 100);
        return `
          <div class="card center">
            <div class="p">🪖 군사 퀴즈 · ${esc(MIL_SCOPES.find((s) => s.id === q.scope).name)}</div>
            <div class="score">${q.score} / ${q.items.length}</div>
            <p>${pct === 100 ? "완벽합니다! 🎖️" : pct >= 80 ? "훌륭해요! 👏" : pct >= 50 ? "좋아요, 조금만 더! 💪" : "틀린 문제를 복습해 봐요 📚"}${q.newBest ? " <b>· 최고 기록 갱신!</b>" : ""}</p>
            <div class="row" style="justify-content:center">
              <button class="btn primary" data-mq="start">다시 풀기</button>
              <button class="btn" data-mq="reset">범위 바꾸기</button>
            </div>
          </div>
          ${wrong.length ? `<h2>틀린 문제 복습</h2><div class="card">${wrong.map((it) => `
            <div class="mq-review"><span class="p">${MQ_TYPES[it.type].icon} ${MQ_TYPES[it.type].name}</span>
              <div class="row">${speakBtn(it.say)}<div><b>${fmt(it.say)}</b><div class="p">${esc(it.ko)}</div></div></div></div>`).join("")}</div>` : ""}`;
      }
      const it = q.items[q.i];
      const T = MQ_TYPES[it.type];
      const done = it.answered != null;
      return `
        <h1>🪖 군사 퀴즈 <small class="sub">${q.i + 1} / ${q.items.length} · 점수 ${q.score}</small></h1>
        <div class="progress"><div style="width:${(q.i / q.items.length) * 100}%"></div></div>
        <div class="card" style="margin-top:16px">
          <div class="row" style="justify-content:space-between"><span class="mq-tag">${T.icon} ${T.name}</span><span class="p">${esc(T.ask)}</span></div>
          <div class="q-prompt mq-prompt">${it.prompt}</div>
          ${it.sub ? `<p class="center p" style="margin-top:-8px">${esc(it.sub)}</p>` : ""}
          ${it.type === "listen" || it.type === "word2ko" || it.type === "sent2ko" ? `<div class="row" style="justify-content:center;margin:-6px 0 16px">${speakBtn(it.say)}${slowBtn(it.say)}</div>` : ""}
          <div class="options">
            ${it.opts.map((o, i) => {
              let cls = "";
              if (done) { if (i === it.answer) cls = "correct"; else if (i === it.answered) cls = "wrong"; }
              return `<button class="option ${cls}" data-mopt="${i}" ${done ? "disabled" : ""}>${it.optTerm ? fmt(o) : esc(o)}</button>`;
            }).join("")}
          </div>
          ${done ? `
            <div class="mq-explain">${speakBtn(it.say)}<div><b>${fmt(it.say)}</b><div class="p">${esc(it.ko)}</div></div></div>
            <div class="center" style="margin-top:14px"><button class="btn primary" data-mq="next">${q.i === q.items.length - 1 ? "결과 보기" : "다음 문제 →"}</button></div>` : ""}
        </div>`;
    },

    compare() {
      const list = allWords();
      return `
        <h1>러시아어 ↔ 우크라이나어 비교</h1>
        <p class="sub">두 언어는 같은 키릴 문자를 쓰지만 철자·발음·어휘가 꽤 다릅니다.</p>
        <div class="grid">
          ${DIFFERENCES.map((d) => `<div class="card diff-card"><h3>${esc(d.title)}</h3><p>${fmt(d.body)}</p></div>`).join("")}
        </div>
        <h2>단어 비교표 <small class="sub">(파란색 = 형태가 다른 단어)</small></h2>
        <table class="cmp">
          <thead><tr><th>뜻</th><th>러시아어</th><th>우크라이나어</th></tr></thead>
          <tbody>
            ${list.map((w) => {
              const same = plain(w.ru).toLowerCase() === plain(w.uk).toLowerCase();
              const cls = same ? "same" : "diff";
              return `<tr><td>${pic(w)}${esc(w.ko)}</td><td class="${cls}">${fmt(w.ru)}</td><td class="${cls}">${fmt(w.uk)}</td></tr>`;
            }).join("")}
          </tbody>
        </table>`;
    },
  };

  // ---------- 발음 인식 ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const bestKey = () => `speak-${state.lang}`;
  const getBest = () => { try { return JSON.parse(store.get(bestKey()) || "{}"); } catch { return {}; } };
  const setBest = (id, sc) => { const b = getBest(); if (b[id] == null || sc > b[id]) { b[id] = sc; store.set(bestKey(), JSON.stringify(b)); } };

  function ensurePractice() {
    const sp = state.practice;
    if (!sp || sp.lang !== state.lang || sp.cat !== state.cat) {
      state.practice = { lang: state.lang, cat: state.cat, list: wordsFor(state.cat), i: 0 };
    }
    return state.practice;
  }

  // 비교용 정규화: 강세·문장부호·아포스트로피 제거, ё→е
  const norm = (s) => plain(s).toLowerCase().replace(/ё/g, "е").replace(/['’ʼ`]/g, "")
    .replace(/[^0-9a-zа-яіїєґ\s-]/g, " ").replace(/-/g, " ").replace(/\s+/g, " ").trim();

  // 소리 기준 비교용 키: 인식기가 철자를 다르게 적어도 소리가 같으면 같은 키가 되도록
  // (모음 약화, 어말 무성화, 연음·경음 부호, 같은 소리 겹침 등을 무시)
  const PHON = {
    ru: { а: "a", о: "a", я: "a", ё: "a", е: "i", э: "i", и: "i", ы: "i", й: "i", у: "u", ю: "u",
          б: "p", п: "p", в: "f", ф: "f", г: "k", к: "k", д: "t", т: "t", ж: "s", ш: "s", щ: "s", з: "s", с: "s",
          ь: "", ъ: "", " ": "" },
    uk: { а: "a", я: "a", о: "o", е: "i", є: "i", и: "i", і: "i", ї: "i", й: "i", у: "u", ю: "u",
          б: "p", п: "p", в: "f", ф: "f", г: "h", ґ: "k", к: "k", х: "h", д: "t", т: "t", ж: "s", ш: "s", щ: "s", з: "s", с: "s",
          ь: "", " ": "" },
  };
  // 문자열 → [키 문자열, 키 위치 → 원래 글자 위치]
  function phonKey(s) {
    const map = PHON[state.lang];
    let key = "", idx = [];
    [...s].forEach((ch, i) => {
      const k = ch in map ? map[ch] : ch;
      if (!k || key.endsWith(k)) return; // 무시하거나 같은 소리가 겹치면 건너뜀
      key += k; idx.push(i);
    });
    return [key, idx];
  }

  // 편집 거리 + a의 글자별 일치 여부
  function align(a, b) {
    const m = a.length, n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => { const r = new Array(n + 1).fill(0); r[0] = i; return r; });
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    const ok = new Array(m).fill(false);
    let i = m, j = n;
    while (i > 0 && j > 0) {
      if (a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) { ok[i - 1] = true; i--; j--; }
      else if (d[i][j] === d[i - 1][j - 1] + 1) { i--; j--; }
      else if (d[i][j] === d[i - 1][j] + 1) i--;
      else j--;
    }
    return { dist: d[m][n], ok };
  }

  const HINTS = {
    ru: {
      ы: "Ы: '으' 입모양 그대로 혀를 뒤로 당겨 '의'를 한 소리로", р: "Р: 혀끝을 떨어 굴리는 소리 (르르)", х: "Х: 목 안쪽에서 긁듯이 내는 'ㅎ'",
      щ: "Щ: 길고 부드러운 '시~' (ща = 샤)", ж: "Ж: 혀를 뒤로 당긴 'ㅈ'에 목 울림을 더해", ш: "Ш: 혀를 뒤로 당긴 굵은 '시'", ц: "Ц: 짧고 날카로운 'ㅉ'",
      л: "Л: 혀끝을 윗니 뒤에 대고 굵게 'ㄹ'", в: "В: 윗니를 아랫입술에 대는 v 소리", ф: "Ф: 윗니를 아랫입술에 대는 f 소리",
      о: "О: 강세가 없으면 '아'처럼 약하게", ь: "Ь: 앞 자음을 '이' 입모양으로 부드럽게", е: "Е: 앞 자음과 붙여 '예'처럼", и: "И: 분명한 '이'",
      я: "Я: '야' — 앞 자음을 부드럽게", ю: "Ю: '유'", з: "З: 영어 z처럼 목을 울려서", ч: "Ч: 부드러운 'ㅊ'",
      м: "М: 입술을 확실히 다물었다 떼기", н: "Н: 혀끝을 윗니 뒤에", к: "К: 숨을 세게 내쉬지 않는 'ㄲ'에 가깝게", т: "Т: 숨을 세게 내쉬지 않는 'ㄸ'에 가깝게", п: "П: 숨을 세게 내쉬지 않는 'ㅃ'에 가깝게",
    },
    uk: {
      г: "Г: 목을 울리는 'ㅎ' — 러시아어처럼 'ㄱ'으로 하지 않기", и: "И: '이'보다 입을 조금 벌린 '의'", і: "І: 분명한 '이'", ї: "Ї: '이이'처럼 두 소리",
      є: "Є: '예'", е: "Е: '에' — 러시아어처럼 '예'로 하지 않기", о: "О: 강세가 없어도 또렷한 '오'", в: "В: 음절 끝에서는 '우(w)'에 가깝게",
      р: "Р: 혀끝을 떨어 굴리는 소리", х: "Х: 목 안쪽에서 긁듯이 내는 'ㅎ'", щ: "Щ: '시'+'치' 두 소리", ж: "Ж: 혀를 뒤로 당긴 'ㅈ'에 목 울림",
      ш: "Ш: 혀를 뒤로 당긴 굵은 '시'", ц: "Ц: 짧고 날카로운 'ㅉ'", л: "Л: 혀끝을 윗니 뒤에 대고 'ㄹ'", ч: "Ч: 단단한 'ㅊ'", ь: "Ь: 앞 자음을 부드럽게",
      я: "Я: '야'", ю: "Ю: '유'", з: "З: 영어 z처럼 목을 울려서",
      м: "М: 입술을 확실히 다물었다 떼기", н: "Н: 혀끝을 윗니 뒤에", к: "К: 숨을 세게 내쉬지 않는 'ㄲ'에 가깝게", т: "Т: 숨을 세게 내쉬지 않는 'ㄸ'에 가깝게", п: "П: 숨을 세게 내쉬지 않는 'ㅃ'에 가깝게",
    },
  };

  // 후보 문장 하나 채점: 글자 그대로 비교 + 소리 기준 비교 중 높은 쪽
  function scoreOne(target, tKey, tIdx, heard) {
    const raw = align(target, heard);
    const rawScore = 1 - raw.dist / Math.max(target.length, heard.length, 1);
    const [hKey] = phonKey(heard);
    const ph = align(tKey, hKey);
    const phScore = 1 - ph.dist / Math.max(tKey.length, hKey.length, 1);
    // 소리 기준 결과를 원래 글자 위치로 되돌림 (무시한 글자는 맞음 처리)
    const ok = [...target].map(() => true);
    tIdx.forEach((ti, k) => { ok[ti] = ph.ok[k]; });
    // 같은 소리 묶음에 속한 글자는 대표 글자 결과를 따름
    let last = true;
    [...target].forEach((ch, i) => { if (tIdx.includes(i)) last = ok[i]; else if (PHON[state.lang][ch] !== "" && ch !== " ") ok[i] = last; });
    return phScore >= rawScore ? { score: phScore, ok } : { score: rawScore, ok: raw.ok.map((v, i) => v || target[i] === " ") };
  }

  function evaluate(text, ko, alts) {
    const target = norm(text);
    const [tKey, tIdx] = phonKey(target);
    const tWords = target.split(" ").length;
    let best = { score: -1 };
    for (const raw of alts) {
      const h = norm(raw);
      if (!h) continue;
      // 숫자로 인식된 경우 (예: "5")
      if (ko && /\d/.test(h) && h.split(" ").includes(norm(ko))) { best = { score: 1, ok: [...target].map(() => true), heard: raw }; break; }
      // 인식기가 앞뒤에 다른 말을 붙였을 수 있으므로 연속된 단어 구간도 모두 비교
      const hw = h.split(" ");
      for (let a = 0; a < hw.length; a++) {
        for (let b = a + 1; b <= Math.min(hw.length, a + tWords + 2); b++) {
          const r = scoreOne(target, tKey, tIdx, hw.slice(a, b).join(" "));
          if (r.score > best.score) best = { ...r, heard: raw };
        }
      }
    }
    if (best.score < 0) return null;
    const score = Math.max(0, Math.round(best.score * 100));
    const marks = [...target].map((ch, i) => [ch, ch === " " || best.ok[i]]);
    const hints = [];
    if (score < 100) {
      for (const [ch, ok] of marks) {
        const h = HINTS[state.lang][ch];
        if (!ok && h && !hints.includes(h)) hints.push(h);
        if (hints.length >= 3) break;
      }
    }
    const others = [...new Set(alts.map((a) => a.trim()))].filter((a) => a && a !== best.heard.trim()).slice(0, 3);
    return { score, heard: best.heard, marks, hints, others };
  }

  // ---------- 마이크 UI (발음 연습·플래시카드·문장·명언 공용) ----------
  const micTargets = {};
  const recState = { key: null, phase: "idle", result: null, error: null, live: "" };
  let rec = null, silenceTimer = null, capTimer = null;

  function micTips() {
    return `<details class="mic-tips"><summary>인식이 잘 안 될 때</summary><ul>
      <li>🔴 <b>"지금 말하세요"가 뜬 뒤</b>에 말을 시작하세요. 너무 빨리 말하면 첫 소리가 잘립니다.</li>
      <li>마이크에 가까이, 조용한 곳에서 평소 속도로 또박또박 말하세요. 너무 천천히 끊어 말하면 오히려 인식이 떨어집니다.</li>
      <li>짧은 단어(да, нет 등)는 인식이 어렵습니다. 같은 단어를 두 번 말해도 됩니다.</li>
      <li>점수는 <b>소리 기준</b>으로 매깁니다. 인식기가 철자를 다르게 적어도(예: 모음 약화, 끝소리 무성화) 소리가 같으면 맞게 처리합니다.</li>
      <li>Chrome·Edge(PC, Android) 또는 Safari(iPhone)를 권장합니다. 음성은 브라우저 회사 서버에서 인식됩니다.</li>
    </ul></details>`;
  }

  function resultHTML() {
    const s = recState;
    if (s.error) return `<div class="tip bad">${esc(s.error)}</div>`;
    const r = s.result;
    if (!r) return "";
    const grade = r.score >= 90 ? ["perfect", "완벽해요! 🎉"] : r.score >= 70 ? ["good", "좋아요! 거의 맞았어요 👍"] : r.score >= 40 ? ["mid", "조금만 더! 💪"] : ["low", "다시 해 볼까요? 🔁"];
    return `
      <div class="result ${grade[0]}">
        <div class="row" style="justify-content:space-between">
          <div><div class="score sm">${r.score}점</div><b>${grade[1]}</b></div>
          <div class="right"><div class="p">인식된 말</div><div class="heard">${esc(r.heard)}</div>
            ${r.others.length ? `<div class="p">다른 후보: ${r.others.map(esc).join(" · ")}</div>` : ""}</div>
        </div>
        <div class="p" style="margin-top:12px">글자별 결과 <span class="legend"><span class="ok">맞음</span> <span class="ng">다름·빠짐</span></span></div>
        <div class="diff">${r.marks.map(([ch, ok]) => ch === " " ? " " : `<span class="${ok ? "ok" : "ng"}">${esc(ch)}</span>`).join("")}</div>
        ${r.hints.length ? `<ul class="hints">${r.hints.map((h) => `<li>${fmt(h)}</li>`).join("")}</ul>` : ""}
        ${r.score < 90 ? `<p class="p">💡 ${state.stress ? "빨간색 강세 모음을 더 길고 강하게, " : ""}🐢 느린 발음을 들어 보고 다시 말해 보세요.${r.score < 60 ? " 발음이 맞는데 점수가 낮다면 인식기 문제일 수 있어요. 한 번 더 시도해 보세요." : ""}</p>` : ""}
      </div>`;
  }

  function micBlock(key, text, opt = {}) {
    micTargets[key] = { text, ko: opt.ko, id: opt.id };
    if (!SR) return `<div class="tip">⚠️ 이 브라우저는 음성 인식을 지원하지 않습니다. <b>Chrome</b>, <b>Edge</b>, <b>Safari</b>에서 열어 주세요. (Firefox 미지원)</div>`;
    const mine = recState.key === key;
    const busy = mine && recState.phase !== "idle";
    const status = !mine ? (opt.prompt || "마이크를 누르고 말해 보세요")
      : recState.phase === "starting" ? "마이크 준비 중… 잠시만 기다리세요"
      : recState.phase === "listening" ? "🔴 지금 말하세요!"
      : recState.result ? "다시 말해 보려면 누르세요" : (opt.prompt || "마이크를 누르고 말해 보세요");
    return `
      <div class="micbox ${opt.compact ? "compact" : ""}">
        <div class="center">
          <button class="mic ${busy ? "on" : ""} ${recState.phase === "starting" && mine ? "wait" : ""} ${opt.compact ? "sm" : ""}" data-mic="${busy ? "stop" : "start"}" data-key="${esc(key)}" aria-label="${busy ? "녹음 끝내기" : "녹음 시작"}">${busy ? "⏹" : "🎤"}</button>
          <p class="sub mic-status">${status}</p>
          ${busy ? `<p class="live">${esc(recState.live)}</p>` : ""}
        </div>
        ${mine && !busy ? resultHTML() : ""}
      </div>`;
  }

  function clearTimers() { clearTimeout(silenceTimer); clearTimeout(capTimer); }
  function stopRec() {
    clearTimers();
    if (rec) { const r = rec; rec = null; try { r.abort(); } catch {} }
    recState.phase = "idle";
  }
  function resetRec() { stopRec(); recState.key = null; recState.result = null; recState.error = null; recState.live = ""; }

  const REC_ERRORS = {
    "not-allowed": "마이크 권한이 거부되었습니다. 주소창의 자물쇠 아이콘에서 마이크를 허용해 주세요. (claude.ai 미리보기 안에서는 마이크를 쓸 수 없으니 GitHub Pages 주소에서 이용하세요.)",
    "service-not-allowed": "이 환경에서는 음성 인식을 쓸 수 없습니다. GitHub Pages 주소를 Chrome에서 열어 주세요.",
    "no-speech": "소리가 들리지 않았어요. 🔴 표시가 뜬 뒤 마이크 가까이에서 다시 말해 보세요.",
    "audio-capture": "마이크를 찾을 수 없습니다. 마이크 연결을 확인해 주세요.",
    "network": "음성 인식 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.",
    "aborted": null,
  };

  function startRec(key) {
    const tg = micTargets[key];
    if (!tg) return;
    window.speechSynthesis?.cancel();
    if (player) { player.pause(); player = null; }
    resetRec();
    Object.assign(recState, { key, phase: "starting" });
    render();
    const isPhrase = norm(tg.text).includes(" ");
    const r = new SR();
    rec = r;
    r.lang = TTS_LANG[state.lang];
    r.interimResults = true;      // 중간 결과도 후보로 모아 정확도를 높임
    r.continuous = isPhrase;      // 문장은 중간에 쉬어도 끊기지 않도록
    r.maxAlternatives = 5;
    const cands = [];
    const add = (t) => { t = (t || "").trim(); if (t && !cands.includes(t)) cands.push(t); };
    const setLive = (t) => { recState.live = t; const el = app.querySelector(".micbox .live"); if (el) el.textContent = t; };

    r.onaudiostart = () => {
      if (rec !== r) return;
      recState.phase = "listening"; render();
      capTimer = setTimeout(() => { try { r.stop(); } catch {} }, isPhrase ? 15000 : 7000);
    };
    r.onresult = (e) => {
      let finals = "", interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        for (let k = 0; k < res.length; k++) add(res[k].transcript);
        if (res.isFinal) finals += " " + res[0].transcript; else interim += " " + res[0].transcript;
      }
      add(finals); add((finals + interim));
      setLive((finals + interim).trim());
      // 문장 모드: 말이 끝나고 1.2초 조용하면 자동 종료
      if (isPhrase) { clearTimeout(silenceTimer); silenceTimer = setTimeout(() => { try { r.stop(); } catch {} }, 1200); }
    };
    r.onerror = (e) => { if (rec === r) recState.error = e.error in REC_ERRORS ? REC_ERRORS[e.error] : `음성 인식 오류: ${e.error}`; };
    r.onend = () => {
      if (rec !== r) return;
      rec = null; clearTimers();
      if (cands.length) {
        recState.error = null;
        recState.result = evaluate(tg.text, tg.ko, cands);
        if (recState.result && tg.id) setBest(tg.id, recState.result.score);
      } else if (!recState.error) recState.error = "말소리를 인식하지 못했어요. 🔴 표시가 뜬 뒤 다시 말해 보세요.";
      recState.phase = "idle"; recState.live = "";
      render();
      const sc = recState.result?.score;
      if (sc >= 90) FX.success({ title: "발음 완벽해요! 🎤", el: ".result" });
      else if (sc >= 75) FX.success({ title: "좋은 발음이에요! 👍", xp: 5, small: true, el: ".result" });
    };
    try { r.start(); } catch { rec = null; recState.phase = "idle"; recState.error = "음성 인식을 시작하지 못했습니다."; render(); }
  }

  // ---------- 문장 만들기 ----------
  const tokenize = (s) => s.replace(/[.,!?—«»]/g, " ").split(/\s+/).filter(Boolean);
  function ensureSentence() {
    const st = state.sent;
    if (!st || st.lang !== state.lang) {
      state.sent = { lang: state.lang, tag: st?.tag || "전체", list: SENTENCES, i: 0, solved: st?.solved || new Set() };
      filterSentences(state.sent.tag);
    }
    return state.sent;
  }
  // 내 단어장 단어가 나온 영상 문장으로 퍼즐 만들기
  // 문장이 길면(영상 자막은 길 때가 많음) 그 단어가 들어간 마디만, 그래도 길면 단어 둘레 8낱말만 쓴다.
  const MINE_TAG = "⭐ 내 단어장";
  function mineSentences() {
    const out = [], seen = new Set();
    for (const m of getMine()) {
      if (!m.ex) continue;
      const stem = mineNorm(m.w).replace(/[аяоеьйыиіїуюєь]+$/, "").slice(0, Math.max(3, mineNorm(m.w).length - 2));
      const has = (t) => mineNorm(t).replace(/[^\p{L}']/gu, "").startsWith(stem);
      let text = m.ex.trim(), ko = m.exKo || "", whole = true;
      let toks = tokenize(text);
      if (toks.length > 10) {
        const parts = text.split(/(?<=[.!?;:])\s+|,\s+|\s+[—–-]\s+/).filter((x) => tokenize(x).length >= 3);
        const part = parts.find((x) => tokenize(x).some(has));
        if (part) { text = part; toks = tokenize(text); whole = false; }
        if (toks.length > 10) {
          const k = Math.max(0, toks.findIndex(has));
          const a = Math.max(0, Math.min(k - 3, toks.length - 8));
          toks = toks.slice(a, a + 8); text = toks.join(" "); whole = false;
        }
      }
      if (toks.length < 3 || seen.has(text)) continue;
      seen.add(text);
      out.push({ ru: text, uk: text, ko: whole && ko ? ko : "", tag: MINE_TAG, mine: m });
    }
    return out;
  }

  function filterSentences(tag) {
    const st = state.sent;
    st.tag = tag;
    st.list = tag === MINE_TAG ? mineSentences() : tag === "전체" ? SENTENCES : SENTENCES.filter((x) => x.tag === tag);
    if (!st.list.length) { st.tag = "전체"; st.list = SENTENCES; }
    st.i = 0;
    newPuzzle();
  }
  function newPuzzle() {
    const st = state.sent;
    const tokens = tokenize(term(st.list[st.i]));
    let order = shuffle(tokens);
    for (let k = 0; k < 5 && tokens.length > 1 && order.join(" ") === tokens.join(" "); k++) order = shuffle(tokens);
    Object.assign(st, { tiles: order, picked: [], checked: null, reveal: false, logged: false });
  }

  function catChips() {
    const n = getMine().length;
    const chips = [{ id: "all", name: "전체", icon: "📚" }, ...(n ? [{ id: "mine", name: `내 단어장 ${n}`, icon: "⭐" }] : []), ...CATEGORIES];
    return `<div class="chips cats">${chips.map((c) => `<button class="chip ${state.cat === c.id ? "active" : ""}" data-cat="${c.id}">${c.icon} ${c.name}</button>`).join("")}</div>`;
  }

  // ---------- 군사 퀴즈 ----------
  const MQ_N = 15;
  // id가 "mil"로 시작하는 주제는 모두 군사 퀴즈 범위에 포함
  const MIL_CATS = CATEGORIES.filter((c) => c.id.startsWith("mil")).map((c) => c.id);
  const MIL_SCOPES = [
    { id: "all", name: "📚 전체" },
    ...CATEGORIES.filter((c) => c.id.startsWith("mil")).map((c) => ({ id: c.id, name: `${c.icon} ${c.name}` })),
    { id: "sent", name: "💬 군사 문장" },
  ];
  const MQ_TYPES = {
    word2ko: { icon: "🔤", name: "단어 뜻", ask: "뜻은 무엇일까요?", desc: "단어를 보고 뜻 고르기" },
    ko2word: { icon: "🎯", name: "단어 고르기", ask: "알맞은 단어는?", desc: "뜻을 보고 단어 고르기" },
    listen: { icon: "🎧", name: "듣기", ask: "들은 단어를 고르세요", desc: "발음을 듣고 단어 고르기" },
    sent2ko: { icon: "💬", name: "문장 해석", ask: "알맞은 해석은?", desc: "군사 문장의 뜻 고르기" },
    cloze: { icon: "✏️", name: "빈칸 채우기", ask: "빈칸에 들어갈 단어는?", desc: "문장 속 빠진 단어 고르기" },
  };
  state.mqScope = "all";
  const mqKey = (scope) => `milquiz-best-${state.lang}-${scope}`;
  const getMqBest = (scope) => { const v = store.get(mqKey(scope)); return v == null ? null : Number(v); };
  const sentKo = (s) => (state.lang === "uk" && s.koUk ? s.koUk : s.ko);
  const lowPlain = (s) => plain(s).toLowerCase();

  // 정답과 겹치지 않는 오답 3개
  function distract(pool, answer, key) {
    const seen = new Set([lowPlain(key(answer))]);
    const out = [];
    for (const x of shuffle(pool)) {
      const k = lowPlain(key(x));
      if (seen.has(k)) continue;
      seen.add(k); out.push(x);
      if (out.length === 3) break;
    }
    return out;
  }

  function startMilQuiz() {
    const scope = state.mqScope;
    const allMil = allWords().filter((w) => MIL_CATS.includes(w.cat));
    const words = scope === "sent" ? [] : scope === "all" ? allMil : allMil.filter((w) => w.cat === scope);
    const sents = scope === "all" || scope === "sent" ? SENTENCES.filter((s) => s.tag === "군사") : [];
    const types = [];
    if (words.length) types.push("word2ko", "ko2word", "listen");
    if (sents.length) types.push("sent2ko", "cloze");
    const wq = shuffle(words), sq = shuffle(sents);
    const items = [];
    for (let k = 0; k < MQ_N; k++) {
      const type = types[(Math.random() * types.length) | 0];
      if (type === "sent2ko" || type === "cloze") {
        const s = sq[k % sq.length];
        if (type === "sent2ko") {
          const opts = shuffle([s, ...distract(sents, s, sentKo)]);
          items.push({ type, prompt: fmt(term(s)), say: term(s), ko: sentKo(s), opts: opts.map(sentKo), answer: opts.indexOf(s), optTerm: false });
        } else {
          const toks = tokenize(term(s));
          const cand = toks.map((t, i) => i).filter((i) => plain(toks[i]).length >= 3);
          const bi = cand.length ? cand[(Math.random() * cand.length) | 0] : 0;
          const ans = toks[bi].toLowerCase(); // 대문자로 정답이 드러나지 않도록 모두 소문자
          const pool = sents.filter((x) => x !== s).flatMap((x) => tokenize(term(x))).map((t) => t.toLowerCase()).filter((t) => plain(t).length >= 3);
          const opts = shuffle([ans, ...distract(pool, ans, (t) => t)]);
          const shown = toks.map((t, i) => (i === bi ? `<span class="blank">＿＿＿</span>` : fmt(t))).join(" ");
          items.push({ type, prompt: shown, sub: sentKo(s), say: term(s), ko: sentKo(s), opts, answer: opts.indexOf(ans), optTerm: true });
        }
      } else {
        const w = wq[k % wq.length];
        const pool = words.length >= 4 ? words : allMil;
        if (type === "word2ko") {
          const opts = shuffle([w, ...distract(pool, w, (x) => x.ko)]);
          items.push({ type, prompt: fmt(term(w)), say: term(w), ko: w.ko, opts: opts.map((x) => x.ko), answer: opts.indexOf(w), optTerm: false });
        } else {
          const opts = shuffle([w, ...distract(pool, w, (x) => term(x))]);
          items.push({ type, prompt: type === "listen" ? "🎧" : pic(w, "wpic big") + esc(w.ko), say: term(w), ko: w.ko, opts: opts.map(term), answer: opts.indexOf(w), optTerm: true });
        }
      }
    }
    state.mq = { lang: state.lang, scope, items, i: 0, score: 0 };
  }

  // 듣기 문제는 화면이 바뀌면 자동으로 들려줌
  function mqAutoplay() {
    const q = state.mq;
    const it = q?.items[q.i];
    if (state.view === "milquiz" && it && it.type === "listen" && it.answered == null) setTimeout(() => speak(plain(it.say)), 250);
  }

  function startQuiz() {
    const pool = wordsFor(state.cat).filter((w) => !w.mine || w.mine.ko);
    const everything = state.cat === "mine" ? [...pool, ...allWords()] : allWords();
    const picks = (state.cat === "mine" ? shuffle(pool).sort((a, b) => reviewRank(a.mine) - reviewRank(b.mine)) : shuffle(pool)).slice(0, Math.min(10, pool.length));
    const items = picks.map((w) => {
      // 오답 보기: 같은 주제에서 우선 뽑고, 부족하면 전체에서
      const sameCat = everything.filter((o) => o.cat === w.cat && o.id !== w.id);
      const rest = everything.filter((o) => o.cat !== w.cat);
      const distractors = [...shuffle(sameCat), ...shuffle(rest)].slice(0, 3);
      return { w, dir: Math.random() < 0.5 ? "toKo" : "fromKo", opts: shuffle([w, ...distractors]), answered: null, ok: false };
    });
    state.quiz = { lang: state.lang, items, i: 0, score: 0 };
  }

  // ---------- 내 단어장 진도 표시 ----------
  // 익힘 단계 색: 한 가지 파랑의 밝기 단계 (학습 중 → 익숙함 → 외움), 새 단어는 회색
  function progressPanel(all) {
    const order = ["mastered", "familiar", "learning", "new"];
    const count = Object.fromEntries(order.map((k) => [k, all.filter((m) => mineStatus(m) === k).length]));
    const due = all.filter(isDue).length;
    const log = getLog(), today = log[dayKey()] || { n: 0, r: 0 };
    const tot = Object.values(log).reduce((a, e) => ({ n: a.n + e.n, r: a.r + e.r }), { n: 0, r: 0 });
    const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); const e = log[dayKey(d)] || { n: 0, r: 0 }; return { d, ...e }; });
    const max = Math.max(1, ...days.map((x) => x.n));
    const seg = order.filter((k) => count[k]).map((k) => `<span class="seg st-${k}" style="flex:${count[k]}" title="${STATUS_NAME[k]} ${count[k]}개"></span>`).join("");
    const pct = Math.round((count.mastered / all.length) * 100);
    return `
      <div class="card mine-progress">
        <div class="mp-top">
          <div class="mp-hero"><div class="mp-num">${pct}<small>%</small></div><div class="p">외운 단어 ${count.mastered} / ${all.length}</div></div>
          <div class="mp-stats">
            <div><b>${due}</b><span class="p">오늘 복습할 단어</span></div>
            <div><b>${studyStreak()}일</b><span class="p">🔥 연속 학습</span></div>
            <div><b>${today.n}</b><span class="p">오늘 푼 문제</span></div>
            <div><b>${tot.n ? Math.round((tot.r / tot.n) * 100) + "%" : "—"}</b><span class="p">정답률 (총 ${tot.n}문제)</span></div>
          </div>
        </div>
        <div class="segbar" role="img" aria-label="${order.map((k) => `${STATUS_NAME[k]} ${count[k]}개`).join(", ")}">${seg}</div>
        <div class="mp-legend">${order.map((k) => `<span><i class="sw st-${k}"></i>${STATUS_NAME[k]} ${count[k]}</span>`).join("")}</div>
        <div class="mp-chart-head"><b>최근 14일 복습</b><span class="p">막대에 손가락이나 마우스를 올리면 날짜별 기록이 보입니다</span></div>
        <div class="mp-chart" role="list">
          ${days.map((x, i) => `<div class="mp-col" role="listitem" tabindex="0" data-tip="${x.d.getMonth() + 1}월 ${x.d.getDate()}일 · ${x.n ? `${x.n}문제, ${x.r}개 맞힘` : "복습 안 함"}" aria-label="${x.d.getMonth() + 1}월 ${x.d.getDate()}일 ${x.n}문제 중 ${x.r}개 맞힘">
              ${i === 13 && x.n ? `<span class="mp-cap">${x.n}</span>` : ""}
              <span class="mp-bar ${x.n ? "" : "zero"}" style="height:${x.n ? Math.max(6, (x.n / max) * 100) : 0}%"></span>
              <span class="mp-day ${i === 13 ? "today" : ""}">${i === 13 ? "오늘" : x.d.getDate()}</span></div>`).join("")}
        </div>
        <p class="p" style="margin:10px 0 0">퀴즈를 시작하면 <b>복습할 때가 된 단어</b>와 자주 틀린 단어가 먼저 나옵니다. 맞히면 단계가 오르고 다음 복습까지 간격이 1·2·4·7·14일로 늘어납니다.</p>
      </div>`;
  }
  function wordProgress(m) {
    const st = m.stats, k = mineStatus(m);
    const dots = [...Array(5)].map((_, i) => `<i class="${st && i < st.lv ? "on st-" + k : ""}"></i>`).join("");
    const by = st ? Object.entries(st.by).map(([kk, [r, w]]) => `${KIND_NAME[kk] || kk} ${r}/${r + w}`).join(" · ") : "";
    return `<div class="lv" title="익힘 단계 ${st ? st.lv : 0}/5">${dots}</div>
      <div class="p">${STATUS_NAME[k]}${st && st.n ? ` · ${st.r}/${st.n} 맞힘 · ${agoText(st.last)}` : ""}${isDue(m) && st && st.n ? ` <span class="due-badge">복습</span>` : ""}</div>
      ${by ? `<div class="p mp-by">${esc(by)}</div>` : ""}`;
  }

  // ---------- 내 단어장 듣기 퀴즈 ----------
  function startMineListen() {
    const list = getMine();
    // 보기로 쓸 단어: 내 단어장 먼저, 모자라면 단어장 단어에서
    const site = allWords().map((w) => ({ id: w.id, w: term(w), ko: w.ko }));
    const pick = (m, key) => {
      const pool = [...shuffle(list.filter((x) => x.id !== m.id && x[key] && x[key] !== m[key])), ...shuffle(site.filter((x) => x[key] !== m[key]))];
      const out = [], seen = new Set([mineNorm(m[key])]);
      for (const x of pool) { const k = mineNorm(x[key]); if (!seen.has(k)) { seen.add(k); out.push(x); } if (out.length === 3) break; }
      return shuffle([m, ...out]);
    };
    const items = pickReview(10).map((m) => {
      const canScene = m.vid && m.t != null && m.ex;
      const type = canScene && Math.random() < 0.6 ? "scene" : m.ko && Math.random() < 0.6 ? "ko" : "w";
      return { m, type, opts: pick(m, type === "ko" ? "ko" : "w"), answered: null, ok: false };
    });
    state.mlq = { lang: state.lang, items, i: 0, score: 0 };
  }
  // 단어 문제는 화면이 뜨면 바로 소리를 들려준다 (영상 장면은 자동 재생)
  function mlqAutoplay() {
    const q = state.mlq, it = q && q.items[q.i];
    if (state.view === "mylisten" && it && it.answered == null && it.type !== "scene") setTimeout(() => speak(it.m.w), 300);
  }

  // ---------- 내 단어장 말하기 퀴즈 ----------
  function startMineSpeak() {
    const sents = new Map(mineSentences().filter((x) => tokenize(x.ru).length <= 8).map((x) => [x.mine.id, x]));
    const items = pickReview(10).map((m) => {
      const types = ["listen"];
      if (m.ko) types.push("recall", "recall");
      const sx = sents.get(m.id);
      let blanked = null;
      if (sx) {
        const stem = mineNorm(m.w).replace(/[аяоеьйыиіїуює]+$/, "").slice(0, Math.max(3, mineNorm(m.w).length - 2));
        let hit = false;
        blanked = sx.ru.replace(/[\p{L}'’ʼ]+/gu, (w) => (!hit && mineNorm(w).startsWith(stem) ? ((hit = true), "_____") : w));
        if (hit) types.push("blank", "blank");
      }
      const type = types[Math.floor(Math.random() * types.length)];
      return type === "blank"
        ? { m, type, target: sx.ru, blanked, ko: sx.ko, best: null }
        : { m, type, target: m.w, best: null };
    });
    resetRec();
    state.msq = { lang: state.lang, items, i: 0, n: Date.now() % 100000 };
  }
  function msqAutoplay() {
    const q = state.msq, it = q && q.items[q.i];
    if (state.view === "myspeak" && it && it.type === "listen" && it.best == null) setTimeout(() => speak(it.target), 300);
  }

  // ---------- 내 단어장 쓰기 퀴즈 ----------
  const KEYS = { ru: ["йцукенгшщзхъ", "фывапролджэ", "ячсмитьбюё"], uk: ["йцукенгшщзхї", "фівапролджє", "ячсмитьбюґ'"] };
  const wNorm = (s) => String(s).toLowerCase().replace(/́/g, "").replace(/ё/g, "е").replace(/[’ʼ`]/g, "'").replace(/\s+/g, " ").replace(/[.,!?;:«»"]/g, "").trim();
  // 정답 글자마다 맞게 썼는지 표시 (편집 거리 정렬)
  function spellDiff(answer, given) {
    const a = [...wNorm(answer)], g = [...wNorm(given)];
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(g.length).fill(0)]);
    for (let j = 1; j <= g.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= g.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === g[j - 1] ? 0 : 1));
    const ok = Array(a.length).fill(false);
    for (let i = a.length, j = g.length; i > 0 && j >= 0;) {
      if (j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === g[j - 1] ? 0 : 1)) { ok[i - 1] = a[i - 1] === g[j - 1]; i--; j--; }
      else if (d[i][j] === d[i - 1][j] + 1) { i--; }
      else j--;
    }
    const shown = [...answer.replace(/́/g, "")];
    return shown.map((c, i) => `<span class="${ok[i] ? "dk" : "dx"}">${esc(c)}</span>`).join("");
  }
  const canHear = (w) => hasClip(state.lang, fnv1a(audioKey(w))) || !!pickVoice(state.lang);
  function startMineWrite() {
    const sents = new Map(mineSentences().map((x) => [x.mine.id, x]));
    const items = pickReview(10).map((m) => {
      const types = [];
      if (m.ko) types.push("recall", "recall");
      if (canHear(m.w)) types.push("dict");
      const sx = sents.get(m.id);
      let blanked = null, form = null;
      if (sx) {
        const stem = mineNorm(m.w).replace(/[аяоеьйыиіїуює]+$/, "").slice(0, Math.max(3, mineNorm(m.w).length - 2));
        blanked = sx.ru.replace(/[\p{L}'’ʼ]+/gu, (w) => (!form && mineNorm(w).startsWith(stem) ? ((form = w), "_____") : w));
        if (form) types.push("blank", "blank");
      }
      if (!types.length) types.push("recall");
      const type = types[Math.floor(Math.random() * types.length)];
      if (type === "blank") return { m, type, target: form, show: form, answer: wNorm(form), blanked, ko: sx.ko, hints: 0 };
      return { m, type, target: m.w, show: m.w, answer: wNorm(m.w), hints: 0 };
    });
    state.mwq = { lang: state.lang, items, i: 0 };
  }
  function mwqAutoplay() {
    const q = state.mwq, it = q && q.items[q.i];
    if (state.view !== "mywrite" || !it || it.done) return;
    if (it.type === "dict") setTimeout(() => speak(it.target), 300);
    setTimeout(() => app.querySelector(".mwq-input")?.focus(), 50);
  }
  function mwqCheck(giveup) {
    const it = state.mwq.items[state.mwq.i];
    if (it.done) return;
    const given = wNorm(it.typed || "");
    if (!given && !giveup) return toast("답을 써 주세요.");
    it.given = it.typed || ""; it.done = true;
    it.ok = !giveup && given === it.answer;
    it.half = !it.ok && it.type === "blank" && given === wNorm(it.m.w);
    it.diff = spellDiff(it.show, given);
    review(it.m.id, it.ok, "write");
    render();
    if (it.ok) FX.success({ el: ".mwq-input" }); else FX.fail(plain(it.show), { el: ".mwq-input" });
    speak(it.show);
  }

  // ---------- 렌더 & 이벤트 ----------
  function render() {
    for (const k in micTargets) delete micTargets[k];
    document.body.dataset.lang = state.lang;
    const sb = document.getElementById("stress-toggle");
    sb.classList.toggle("on", state.stress);
    sb.setAttribute("aria-pressed", state.stress);
    document.documentElement.lang = "ko";
    document.querySelectorAll(".lang-switch button").forEach((b) => b.classList.toggle("active", b.dataset.lang === state.lang));
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === state.view));
    const at = document.querySelector(".tabs button.active");
    if (at && at !== render.lastTab) { render.lastTab = at; at.scrollIntoView({ block: "nearest", inline: "center" }); }
    document.querySelectorAll(".chips.cats").forEach((c) => (render.catScroll = c.scrollLeft));
    app.innerHTML = views[state.view]();
    fillImgs();
    const cc = app.querySelector(".chips.cats");
    if (cc) { cc.scrollLeft = render.catScroll || 0; const ac = cc.querySelector(".chip.active"); if (ac && (ac.offsetLeft < cc.scrollLeft || ac.offsetLeft + ac.offsetWidth > cc.scrollLeft + cc.clientWidth)) cc.scrollLeft = ac.offsetLeft - 14; }
    if (state.view === "video" && video) video.mount(app);
    // 화면이 바뀌어 녹음 대상이 사라지면 녹음을 정리
    if (recState.key && !micTargets[recState.key]) { resetRec(); }
  }

  function go(view) {
    state.view = view;
    location.hash = view;
    render();
    mqAutoplay();
    window.scrollTo(0, 0);
  }

  const soundBtn = document.getElementById("sound-toggle");
  const paintSound = () => { soundBtn.classList.toggle("on", FX.sound); soundBtn.innerHTML = (FX.sound ? "🔔" : "🔕") + '<span class="lbl"> 효과음</span>'; soundBtn.setAttribute("aria-pressed", FX.sound); };
  soundBtn.addEventListener("click", () => { FX.toggleSound(); paintSound(); });
  paintSound();
  FX.updateBadge();

  document.getElementById("stress-toggle").addEventListener("click", () => {
    state.stress = !state.stress;
    store.set("stress", state.stress ? "on" : "off");
    render();
  });

  document.querySelector(".lang-switch").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-lang]");
    if (!b) return;
    state.lang = b.dataset.lang;
    resetRec();
    state.provOpen = null;
    store.set("lang", state.lang);
    state.quiz = null;
    state.fq = null;
    render();
  });

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (b) go(b.dataset.view);
  });

  app.addEventListener("click", (e) => {
    const t = e.target.closest("[data-speak],[data-mine-sort],[data-mwq],[data-kb],[data-msq],[data-mlq],[data-mlopt],[data-mine-go],[data-mine-del],[data-mine-clear],[data-mine-csv],[data-go],[data-cat],[data-known],[data-card],[data-quiz],[data-opt],[data-lesson],[data-gq],[data-greset],[data-say],[data-mic],[data-pr],[data-pick],[data-unpick],[data-sent],[data-stag],[data-prov],[data-mq],[data-mopt],[data-mscope],[data-fm],[data-fn],[data-fp],[data-fpl],[data-fnum],[data-fq],[data-fopt],#flash");
    if (!t) return;
    const d = t.dataset;

    if (d.speak != null) { e.stopPropagation(); return speak(d.speak, d.rate ? Number(d.rate) : undefined); }
    if (d.mineSort) { state.mineSort = d.mineSort; return render(); }
    if (d.mineGo === "mywrite") { startMineWrite(); go("mywrite"); return mwqAutoplay(); }
    if (d.mwq === "start") { startMineWrite(); render(); return mwqAutoplay(); }
    if (d.mwq === "check") return mwqCheck(false);
    if (d.mwq === "giveup") return mwqCheck(true);
    if (d.mwq === "hint") {
      const it = state.mwq.items[state.mwq.i];
      it.hints = Math.min(it.answer.length - 1, (it.hints || 0) + 1);
      it.typed = it.answer.slice(0, it.hints);
      render(); return mwqAutoplay();
    }
    if (d.mwq === "next") { state.mwq.i++; render(); window.scrollTo(0, 0); return mwqAutoplay(); }
    if (d.kb != null) {
      const inp = app.querySelector(".mwq-input"), it = state.mwq && state.mwq.items[state.mwq.i];
      if (!inp || !it) return;
      const a = inp.selectionStart ?? inp.value.length, b = inp.selectionEnd ?? a;
      if (d.kb === "⌫") { const s0 = a === b ? Math.max(0, a - 1) : a; inp.value = inp.value.slice(0, s0) + inp.value.slice(b); inp.setSelectionRange(s0, s0); }
      else { inp.value = inp.value.slice(0, a) + d.kb + inp.value.slice(b); inp.setSelectionRange(a + 1, a + 1); }
      it.typed = inp.value; inp.focus();
      return;
    }
    if (d.mineGo === "myspeak") { startMineSpeak(); go("myspeak"); return msqAutoplay(); }
    if (d.msq === "start") { startMineSpeak(); render(); return msqAutoplay(); }
    if (d.msq === "reveal") { state.msq.items[state.msq.i].revealed = true; return render(); }
    if (d.msq === "next") {
      const it = state.msq.items[state.msq.i];
      if (!it.logged && (it.best != null || it.revealed)) { it.logged = true; review(it.m.id, it.best >= 70, "speak"); }
      resetRec(); state.msq.i++; render(); window.scrollTo(0, 0); return msqAutoplay(); }
    if (d.mineGo === "mylisten") { startMineListen(); go("mylisten"); return mlqAutoplay(); }
    if (d.mlq === "start") { startMineListen(); render(); return mlqAutoplay(); }
    if (d.mlq === "next") { state.mlq.i++; render(); window.scrollTo(0, 0); return mlqAutoplay(); }
    if (d.mlq === "replay") {
      const m = state.mlq.items[state.mlq.i].m, f = app.querySelector(".mlq-player iframe");
      f?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "loadVideoById", args: [{ videoId: m.vid, startSeconds: Math.max(0, m.t - 1), endSeconds: m.t + 9 }] }), "*");
      return;
    }
    if (d.mlopt != null) {
      const it = state.mlq.items[state.mlq.i];
      if (it.answered != null) return;
      it.answered = Number(d.mlopt);
      it.ok = it.opts[it.answered].id === it.m.id;
      if (it.ok) state.mlq.score++;
      review(it.m.id, it.ok, "listen");
      render();
      if (it.ok) FX.success({ el: ".option.correct" });
      else FX.fail(it.type === "ko" ? it.m.ko : plain(it.m.w), { el: ".option.wrong" });
      return;
    }
    if (d.mineGo === "sentence") { ensureSentence(); filterSentences(MINE_TAG); return go("sentence"); }
    if (d.mineGo) { state.cat = "mine"; state.cards = null; state.quiz = null; state.practice = null; return go(d.mineGo); }
    if (d.mineDel) { setMine(getMine().filter((m) => m.id !== d.mineDel)); return render(); }
    if (d.mineClear != null) { if (confirm(`${LANG_NAME[state.lang]} 내 단어장을 모두 지울까요?`)) { setMine([]); render(); } return; }
    if (d.mineCsv != null) {
      const q = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
      const rows = [["단어", "뜻", "나온 문장", "문장 뜻", "영상"], ...getMine().map((m) => [m.w.replace(/\u0301/g, ""), m.ko, m.ex, m.exKo, m.vid ? ytLink(m) : ""])];
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" }));
      a.download = `내단어장-${state.lang}.csv`; a.click();
      return;
    }
    if (d.say) return speak(d.say);
    if (d.mic === "start") return startRec(d.key);
    if (d.mic === "stop") { clearTimers(); try { rec?.stop(); } catch {} return; }
    if (d.pr) {
      const sp = state.practice;
      if (d.pr === "next" && sp.i < sp.list.length - 1) sp.i++;
      if (d.pr === "prev" && sp.i > 0) sp.i--;
      if (d.pr === "shuffle") { sp.list = shuffle(sp.list); sp.i = 0; }
      resetRec();
      return render();
    }
    if (d.pick != null || d.unpick != null || d.sent) {
      const st = state.sent;
      const tokens = tokenize(term(st.list[st.i]));
      if (d.pick != null) { st.picked.push(Number(d.pick)); st.checked = null; }
      if (d.unpick != null) { st.picked.splice(Number(d.unpick), 1); st.checked = null; }
      if (d.sent === "clear") { st.picked = []; st.checked = null; }
      if (d.sent === "check") {
        st.checked = st.picked.map((ti) => st.tiles[ti]).join(" ") === tokens.join(" ");
        const cur = st.list[st.i];
        if (cur.mine && !st.logged && !st.reveal) { st.logged = true; review(cur.mine.id, st.checked, "sentence"); }
        if (st.checked) { st.solved.add(`${state.lang}:${st.list[st.i].ru}`); const tx = plain(term(st.list[st.i])); setTimeout(() => speak(tx), 600); }
      }
      if (d.sent === "hint") {
        // 앞에서부터 맞는 부분까지 남기고 다음 단어 하나를 채움
        let k = 0;
        while (k < st.picked.length && st.tiles[st.picked[k]] === tokens[k]) k++;
        st.picked = st.picked.slice(0, k);
        if (k < tokens.length) {
          const ti = st.tiles.findIndex((tk, idx) => tk === tokens[k] && !st.picked.includes(idx));
          if (ti >= 0) st.picked.push(ti);
        }
        st.checked = null;
      }
      if (d.sent === "reveal") {
        st.reveal = true;
        const cur = st.list[st.i];
        if (cur.mine && !st.logged) { st.logged = true; review(cur.mine.id, false, "sentence"); }
      }
      if (d.sent === "next" && st.i < st.list.length - 1) { st.i++; newPuzzle(); }
      if (d.sent === "prev" && st.i > 0) { st.i--; newPuzzle(); }
      render();
      if (d.sent === "check") st.checked ? FX.success({ el: ".slot" }) : FX.fail(null, { el: ".slot", title: "순서가 달라요!" });
      return;
    }
    if (d.stag) { filterSentences(d.stag); return render(); }
    if (d.prov != null) { const i = Number(d.prov); state.provOpen = state.provOpen === i ? null : i; return render(); }
    if (d.go) { if (d.cat) state.cat = d.cat; return go(d.go); }
    if (d.cat) { state.cat = d.cat; if (state.view === "quiz") state.quiz = null; return render(); }
    if (d.known) { toggleKnown(d.known); return render(); }

    if (t.id === "flash") { state.cards.flipped = !state.cards.flipped; return t.classList.toggle("flipped"); }
    if (d.card) {
      const c = state.cards;
      if (d.card === "next" && c.i < c.list.length - 1) c.i++;
      if (d.card === "prev" && c.i > 0) c.i--;
      if (d.card === "shuffle") { c.list = shuffle(c.list); c.i = 0; }
      c.flipped = false;
      return render();
    }

    if (d.fm) { state.fMode = d.fm; return render(); }
    if (d.fn) { state.fNoun = d.fn; return render(); }
    if (d.fp != null) { state.fPrep = Number(d.fp); return render(); }
    if (d.fpl != null) { state.fPl = d.fpl === "1"; return render(); }
    if (d.fnum != null) { state.fNum = Number(d.fnum); return render(); }
    if (d.fq === "start") { state.fq = { items: makeFormsQuiz(state.lang), i: 0, score: 0, picked: null }; return render(); }
    if (d.fq === "next") { state.fq.i++; state.fq.picked = null; return render(); }
    if (d.fopt != null) {
      const q = state.fq, it = q.items[q.i], pick = Number(d.fopt);
      if (q.picked != null) return;
      q.picked = pick;
      if (pick === it.a) q.score++;
      render();
      const sel = `[data-fopt="${pick}"]`;
      pick === it.a ? FX.success({ el: sel }) : FX.fail(plain(it.say), { el: sel });
      return speak(it.say);
    }
    if (d.lesson != null) { state.lesson = Number(d.lesson); render(); return window.scrollTo(0, 0); }
    if (d.gq) {
      const i = d.gq.lastIndexOf(":");
      const key = d.gq.slice(0, i), pick = Number(d.gq.slice(i + 1));
      state.gAns[key] = pick;
      render();
      const [, id, qi] = key.split(":");
      const q = GRAMMAR.find((g) => g.id === id)[state.lang].check[Number(qi)];
      pick === q.a ? FX.success({ el: `[data-gq="${key}:${pick}"]` }) : FX.fail(plain(q.opts[q.a]), { el: `[data-gq="${key}:${pick}"]` });
      return;
    }
    if (d.greset) {
      for (const k of Object.keys(state.gAns)) if (k.startsWith(d.greset + ":")) delete state.gAns[k];
      return render();
    }
    if (d.mscope) { state.mqScope = d.mscope; state.mq = null; return render(); }
    if (d.mq === "start") { startMilQuiz(); render(); window.scrollTo(0, 0); return mqAutoplay(); }
    if (d.mq === "reset") { state.mq = null; return render(); }
    if (d.mq === "next") {
      const q = state.mq;
      q.i++;
      if (q.i >= q.items.length) {
        const best = getMqBest(q.scope);
        if (best == null || q.score > best) { store.set(mqKey(q.scope), q.score); q.newBest = best != null; }
      }
      render();
      if (q.i >= q.items.length && q.score === q.items.length) FX.success({ big: true, title: "군사 퀴즈 만점! 🎖️", xp: 50 });
      return mqAutoplay();
    }
    if (d.mopt != null) {
      const it = state.mq.items[state.mq.i];
      if (it.answered != null) return;
      it.answered = Number(d.mopt);
      const ok = it.answered === it.answer;
      if (ok) state.mq.score++;
      render();
      if (ok) FX.success({ el: ".option.correct" });
      else FX.fail(it.optTerm ? plain(it.opts[it.answer]) : it.opts[it.answer], { el: ".option.wrong" });
      if (it.type !== "word2ko" && it.type !== "sent2ko") setTimeout(() => speak(plain(it.say)), 500);
      return;
    }
    if (d.quiz === "start") { startQuiz(); return render(); }
    if (d.quiz === "reset") { state.quiz = null; return render(); }
    if (d.quiz === "next") {
      const q = state.quiz;
      q.i++;
      render();
      if (q.i >= q.items.length && q.score === q.items.length) FX.success({ big: true, title: "퀴즈 만점! 🏆", xp: 30 });
      return;
    }
    if (d.opt != null) {
      const it = state.quiz.items[state.quiz.i];
      if (it.answered != null) return;
      it.answered = Number(d.opt);
      it.ok = it.opts[it.answered].id === it.w.id;
      if (it.ok) state.quiz.score++;
      if (it.w.mine) review(it.w.mine.id, it.ok, "quiz");
      render();
      if (it.ok) FX.success({ el: ".option.correct" });
      else FX.fail(it.dir === "toKo" ? it.w.ko : plain(term(it.w)), { el: ".option.wrong" });
      if (it.dir === "fromKo") speak(plain(term(it.w)));
    }
  });

  // 쓰기 퀴즈 입력: 다시 그려도 쓴 글이 남도록 저장, Enter로 확인
  app.addEventListener("input", (e) => {
    if (!e.target.classList.contains("mwq-input") || !state.mwq) return;
    state.mwq.items[state.mwq.i].typed = e.target.value;
  });
  app.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("mwq-input")) { e.preventDefault(); mwqCheck(false); }
  });

  // 내 단어장 뜻 고치기
  app.addEventListener("change", (e) => {
    const inp = e.target.closest(".mine-ko");
    if (!inp) return;
    const list = getMine(), m = list.find((x) => x.id === inp.dataset.mineId);
    if (m) { m.ko = inp.value.trim(); setMine(list); toast("뜻을 저장했습니다."); }
  });

  document.addEventListener("keydown", (e) => {
    if (state.view !== "cards" || !state.cards) return;
    const c = state.cards;
    if (e.key === " ") { e.preventDefault(); c.flipped = !c.flipped; document.getElementById("flash")?.classList.toggle("flipped", c.flipped); }
    else if (e.key === "ArrowRight" && c.i < c.list.length - 1) { c.i++; c.flipped = false; render(); }
    else if (e.key === "ArrowLeft" && c.i > 0) { c.i--; c.flipped = false; render(); }
  });

  window.addEventListener("hashchange", () => {
    const v = location.hash.slice(1);
    if (views[v] && v !== state.view) { state.view = v; render(); }
  });

  const initial = location.hash.slice(1);
  if (views[initial]) state.view = initial;
  render();
})();
