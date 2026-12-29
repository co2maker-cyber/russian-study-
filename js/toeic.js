// 토익 학습: 단어장, 단어 퀴즈, Part 5(빈칸), Part 2(듣고 답하기). 영어 발음은 브라우저 음성을 쓴다.
window.ToeicStudy = function (ctx) {
  const { store, esc, toast, render } = ctx;
  const D = window.TOEIC_DATA;
  const all = D.vocab.flatMap((g) => g.w.map(([w, ko, ex, exKo]) => ({ w, ko, ex, exKo, t: g.t })));
  const st = { mode: "words", theme: 0, hide: false, q: null };
  const MODES = [["words", "📚 단어"], ["quiz", "✅ 단어 퀴즈"], ["part5", "✏️ Part 5 빈칸"], ["part2", "🎧 Part 2 듣기"]];
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const known = () => new Set(JSON.parse(store.get("toeic-known") || "[]"));

  function say(text) {
    if (!window.speechSynthesis) return toast("이 브라우저는 음성 읽기를 지원하지 않습니다.");
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 0.9;
    const v = speechSynthesis.getVoices().find((x) => /^en[-_]US/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  const speaker = (text) => `<button class="speak" data-tc="say" data-t="${esc(text)}" aria-label="발음 듣기">🔊</button>`;

  // 문제 10개: { q, opts[], a, why, say }
  function makeQuiz(mode) {
    let items;
    if (mode === "quiz") {
      items = shuffle(all.filter((x) => st.theme < 0 || x.t === D.vocab[st.theme].t)).slice(0, 10).map((x) => {
        const opts = shuffle([x, ...shuffle(all.filter((y) => y.ko !== x.ko)).slice(0, 3)]);
        return { q: x.w, say: x.w, opts: opts.map((o) => o.ko), a: opts.indexOf(x), why: `${x.ex} — ${x.exKo}` };
      });
    } else {
      items = shuffle(D[mode]).slice(0, 10).map((r) => {
        const right = r[1];
        const opts = shuffle(r.slice(1, mode === "part5" ? 5 : 4));
        return { q: r[0], say: mode === "part2" ? r[0] : r[0].replace("___", right), opts, a: opts.indexOf(right), why: r[mode === "part5" ? 5 : 4] };
      });
    }
    return { mode, items, i: 0, score: 0, picked: null };
  }

  function quizView() {
    const s = st.q;
    if (!s || s.mode !== st.mode) {
      const intro = st.mode === "quiz" ? "영어 단어를 보고 뜻을 고르세요." : st.mode === "part5" ? "빈칸에 알맞은 말을 고르세요." : "질문과 보기를 듣고 가장 알맞은 대답을 고르세요. 글은 답을 고른 뒤에 보입니다.";
      return `<div class="card center"><p>${intro}</p><button class="btn primary" data-tc="start">시작</button></div>`;
    }
    if (s.i >= s.items.length) {
      return `<div class="card center"><div class="score">${s.score} / ${s.items.length}</div><button class="btn primary" data-tc="start">다시 풀기</button></div>`;
    }
    const it = s.items[s.i];
    const done = s.picked != null;
    const listen = s.mode === "part2";
    const L = "ABCD";
    return `
      <p class="p center">${s.i + 1} / ${s.items.length} · 맞힌 수 ${s.score}</p>
      <div class="card">
        ${listen ? `<div class="center"><button class="btn primary" data-tc="play">🔊 듣기</button></div>${done ? `<div class="q-prompt sm">${esc(it.q)}</div>` : ""}`
          : `<div class="q-prompt ${s.mode === "part5" ? "sm" : ""}">${esc(it.q)} ${s.mode === "quiz" ? speaker(it.say) : ""}</div>`}
        <div class="options">
          ${it.opts.map((o, k) => `<button class="option ${done && k === it.a ? "correct" : done && k === s.picked ? "wrong" : ""}" data-tc="opt" data-k="${k}">${listen ? (done ? `${L[k]}. ${esc(o)}` : L[k]) : esc(o)}</button>`).join("")}
        </div>
        ${done ? `<div class="mq-explain">${speaker(it.say)}<div>${esc(it.why)}</div></div><div class="center" style="margin-top:12px"><button class="btn primary" data-tc="next">${s.i + 1 < s.items.length ? "다음 →" : "결과 보기"}</button></div>` : ""}
      </div>`;
  }

  function wordsView() {
    const k = known();
    const list = all.filter((x) => st.theme < 0 || x.t === D.vocab[st.theme].t);
    return `
      <p class="wcount">${list.length}개 · 외움 ${list.filter((x) => k.has(x.w)).length}개
        <button class="known-btn ${st.hide ? "on" : ""}" data-tc="hide">뜻 가리기</button></p>
      <div class="wgrid">
        ${list.map((x) => `
          <div class="wcard ${k.has(x.w) ? "known" : ""}"><div class="wbody">
            <div class="wterm">${esc(x.w)}</div>
            <div class="wko">${st.hide && !k.has(x.w) ? "••••" : esc(x.ko)}</div>
            <div class="p">${esc(x.ex)}</div>
            ${st.hide && !k.has(x.w) ? "" : `<div class="p">${esc(x.exKo)}</div>`}
            <div class="wacts">${speaker(x.w)}<button class="btn sm" data-tc="say" data-t="${esc(x.ex)}">예문 듣기</button><button class="known-btn ${k.has(x.w) ? "on" : ""}" data-tc="known" data-w="${esc(x.w)}">${k.has(x.w) ? "✓ 외움" : "외움"}</button></div>
          </div></div>`).join("")}
      </div>`;
  }

  function view() {
    const themes = st.mode === "words" || st.mode === "quiz";
    return `
      <h1>토익 학습</h1>
      <p class="sub">문제와 예문은 직접 만든 연습용이며 실제 시험 문제가 아닙니다. TOEIC은 ETS의 등록상표이고, 이 사이트는 ETS와 관계가 없습니다.</p>
      <div class="chips">${MODES.map(([m, t]) => `<button class="chip ${m === st.mode ? "active" : ""}" data-tc="mode" data-m="${m}">${t}</button>`).join("")}</div>
      ${themes ? `<div class="chips cats">${[["전체", -1], ...D.vocab.map((g, i) => [g.t, i])].map(([t, i]) => `<button class="chip ${i === st.theme ? "active" : ""}" data-tc="theme" data-i="${i}">${esc(t)}</button>`).join("")}</div>` : ""}
      ${st.mode === "words" ? wordsView() : quizView()}`;
  }

  const playItem = () => {
    const it = st.q && st.q.items[st.q.i];
    if (it && st.q.mode === "part2") say(`${it.q} ... ${it.opts.map((o, i) => `${"ABC"[i]}. ${o}`).join(" ... ")}`);
  };

  function click(d) {
    const s = st.q;
    if (d.tc === "say") return say(d.t);
    if (d.tc === "play") return playItem();
    if (d.tc === "mode") { st.mode = d.m; st.q = null; }
    else if (d.tc === "theme") { st.theme = Number(d.i); st.q = null; }
    else if (d.tc === "hide") st.hide = !st.hide;
    else if (d.tc === "known") { const k = known(); k.has(d.w) ? k.delete(d.w) : k.add(d.w); store.set("toeic-known", JSON.stringify([...k])); }
    else if (d.tc === "start") { st.q = makeQuiz(st.mode); render(); return playItem(); }
    else if (d.tc === "next" && s) { s.i++; s.picked = null; render(); return playItem(); }
    else if (d.tc === "opt" && s && s.picked == null) {
      const it = s.items[s.i];
      s.picked = Number(d.k);
      render();
      if (s.picked === it.a) { s.score++; window.FX && FX.success({}); }
      else window.FX && FX.fail(s.mode === "part2" ? "ABC"[it.a] : it.opts[it.a]);
      return;
    }
    render();
  }

  return { view, click };
};
