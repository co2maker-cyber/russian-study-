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
  };

  const app = document.getElementById("app");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------- 진도 저장 ----------
  const knownKey = () => `known-${state.lang}`;
  const getKnown = () => new Set(JSON.parse(store.get(knownKey()) || "[]"));
  const setKnown = (set) => store.set(knownKey(), JSON.stringify([...set]));
  const toggleKnown = (id) => { const k = getKnown(); k.has(id) ? k.delete(id) : k.add(id); setKnown(k); };

  // 모든 단어를 {id, cat, ...} 형태로 펼치기
  const allWords = () => CATEGORIES.flatMap((c) => c.words.map((w, i) => ({ ...w, id: `${c.id}:${i}`, cat: c.id })));
  const wordsFor = (cat) => (cat === "all" ? allWords() : allWords().filter((w) => w.cat === cat));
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

  function speak(text) {
    if (!window.speechSynthesis) return toast("이 브라우저는 음성 합성을 지원하지 않습니다.");
    const code = TTS_LANG[state.lang];
    const u = new SpeechSynthesisUtterance(text.replace(/…/g, ""));
    u.lang = code;
    u.rate = 0.85;
    const v = voices.find((v) => v.lang.replace("_", "-").toLowerCase().startsWith(state.lang));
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

  const speakBtn = (text) => `<button class="speak" data-speak="${esc(plain(text))}" aria-label="발음 듣기">🔊</button>`;

  // ---------- 화면 ----------
  const views = {
    home() {
      const known = getKnown();
      const total = allWords().length;
      const pct = Math.round((known.size / total) * 100);
      const menu = [
        ["alphabet", "🔤", "알파벳", "키릴 문자 33자와 발음"],
        ["words", "📖", "단어장", `주제별 단어 ${total}개`],
        ["cards", "🃏", "플래시카드", "뒤집으며 암기하기"],
        ["quiz", "✅", "퀴즈", "4지선다 10문제"],
        ["grammar", "📐", "문법 강의", `기초 문법 ${GRAMMAR.length}강`],
        ["compare", "⚖️", "러↔우 비교", "두 언어의 차이점"],
      ];
      return `
        <h1>${LANG_NAME[state.lang]} 공부를 시작해요</h1>
        <p class="sub">위에서 학습 언어를 바꿀 수 있습니다. 진도는 언어별로 이 브라우저에 저장됩니다.</p>
        <div class="card">
          <b>외운 단어 ${known.size} / ${total}</b> (${pct}%)
          <div class="progress"><div style="width:${pct}%"></div></div>
        </div>
        <h2>학습 메뉴</h2>
        <div class="grid">
          ${menu.map(([v, i, t, d]) => `<button class="card menu-card" data-go="${v}"><div class="icon">${i}</div><b>${t}</b><small>${d}</small></button>`).join("")}
        </div>
        <h2>주제별 진도</h2>
        <div class="grid">
          ${CATEGORIES.map((c) => {
            const n = c.words.filter((_, i) => known.has(`${c.id}:${i}`)).length;
            return `<div class="card"><div>${c.icon} <b>${c.name}</b></div><small class="sub">${n} / ${c.words.length}</small>
              <div class="progress"><div style="width:${(n / c.words.length) * 100}%"></div></div></div>`;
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
        <table>
          <thead><tr><th>뜻</th><th>${LANG_NAME[state.lang]}</th><th>듣기</th><th></th></tr></thead>
          <tbody>
            ${list.map((w) => `
              <tr>
                <td>${esc(w.ko)}</td>
                <td class="word">${fmt(term(w))}<div class="p" style="font-weight:400">${esc(pron(w))}</div></td>
                <td>${speakBtn(term(w))}</td>
                <td><button class="known-btn ${known.has(w.id) ? "on" : ""}" data-known="${w.id}">${known.has(w.id) ? "✓ 외움" : "외움"}</button></td>
              </tr>`).join("")}
          </tbody>
        </table>`;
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
            <div class="face back"><div class="term" style="font-size:1.6rem">${esc(w.ko)}</div><div>${esc(pron(w))}</div></div>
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
          <div class="q-prompt">${it.dir === "toKo" ? fmt(term(it.w)) : esc(it.w.ko)}</div>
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
              return `<tr><td>${esc(w.ko)}</td><td class="${cls}">${fmt(w.ru)}</td><td class="${cls}">${fmt(w.uk)}</td></tr>`;
            }).join("")}
          </tbody>
        </table>`;
    },
  };

  function catChips() {
    const chips = [{ id: "all", name: "전체", icon: "📚" }, ...CATEGORIES];
    return `<div class="chips">${chips.map((c) => `<button class="chip ${state.cat === c.id ? "active" : ""}" data-cat="${c.id}">${c.icon} ${c.name}</button>`).join("")}</div>`;
  }

  function startQuiz() {
    const pool = wordsFor(state.cat);
    const everything = allWords();
    const picks = shuffle(pool).slice(0, Math.min(10, pool.length));
    const items = picks.map((w) => {
      // 오답 보기: 같은 주제에서 우선 뽑고, 부족하면 전체에서
      const sameCat = everything.filter((o) => o.cat === w.cat && o.id !== w.id);
      const rest = everything.filter((o) => o.cat !== w.cat);
      const distractors = [...shuffle(sameCat), ...shuffle(rest)].slice(0, 3);
      return { w, dir: Math.random() < 0.5 ? "toKo" : "fromKo", opts: shuffle([w, ...distractors]), answered: null, ok: false };
    });
    state.quiz = { lang: state.lang, items, i: 0, score: 0 };
  }

  // ---------- 렌더 & 이벤트 ----------
  function render() {
    document.body.dataset.lang = state.lang;
    const sb = document.getElementById("stress-toggle");
    sb.classList.toggle("on", state.stress);
    sb.setAttribute("aria-pressed", state.stress);
    document.documentElement.lang = "ko";
    document.querySelectorAll(".lang-switch button").forEach((b) => b.classList.toggle("active", b.dataset.lang === state.lang));
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === state.view));
    app.innerHTML = views[state.view]();
  }

  function go(view) {
    state.view = view;
    location.hash = view;
    render();
    window.scrollTo(0, 0);
  }

  document.getElementById("stress-toggle").addEventListener("click", () => {
    state.stress = !state.stress;
    store.set("stress", state.stress ? "on" : "off");
    render();
  });

  document.querySelector(".lang-switch").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-lang]");
    if (!b) return;
    state.lang = b.dataset.lang;
    store.set("lang", state.lang);
    state.quiz = null;
    render();
  });

  document.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (b) go(b.dataset.view);
  });

  app.addEventListener("click", (e) => {
    const t = e.target.closest("[data-speak],[data-go],[data-cat],[data-known],[data-card],[data-quiz],[data-opt],[data-lesson],[data-gq],[data-greset],[data-say],#flash");
    if (!t) return;
    const d = t.dataset;

    if (d.speak != null) { e.stopPropagation(); return speak(d.speak); }
    if (d.say) return speak(d.say);
    if (d.go) return go(d.go);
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

    if (d.lesson != null) { state.lesson = Number(d.lesson); render(); return window.scrollTo(0, 0); }
    if (d.gq) {
      const i = d.gq.lastIndexOf(":");
      state.gAns[d.gq.slice(0, i)] = Number(d.gq.slice(i + 1));
      return render();
    }
    if (d.greset) {
      for (const k of Object.keys(state.gAns)) if (k.startsWith(d.greset + ":")) delete state.gAns[k];
      return render();
    }
    if (d.quiz === "start") { startQuiz(); return render(); }
    if (d.quiz === "reset") { state.quiz = null; return render(); }
    if (d.quiz === "next") { state.quiz.i++; return render(); }
    if (d.opt != null) {
      const it = state.quiz.items[state.quiz.i];
      if (it.answered != null) return;
      it.answered = Number(d.opt);
      it.ok = it.opts[it.answered].id === it.w.id;
      if (it.ok) state.quiz.score++;
      render();
      if (it.dir === "fromKo") speak(plain(term(it.w)));
    }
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
