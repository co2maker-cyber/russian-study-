// 영상으로 배우기: 유튜브 영상 + 자막(스크립트)을 넣으면 문장별 번역, 들어간 단어와 뜻을 보여 준다.
// 자막은 영상 소리를 브라우저에서 받아써 자동으로 만들거나(listen.js), 유튜브 스크립트를 붙여 넣는다.
// 번역은 브라우저 내장 번역(Translator API, Chrome 데스크톱 138 이상)을 쓰고, 없으면 번역 사이트 링크를 준다.
window.VideoStudy = function (ctx) {
  const { state, store, esc, speakBtn, toast, LANG_NAME, allWords } = ctx;
  const AutoCaption = window.AutoCaption || { supported: () => false, active: () => false, stop() {}, start: () => Promise.reject(new Error("없음")) };
  const ACUTE = /́/g;

  // ---------- 글 다듬기 ----------
  const norm = (s) => String(s).toLowerCase().replace(ACUTE, "").replace(/ё/g, "е").replace(/[’ʼ`]/g, "'");
  const words = (s) => (norm(s).match(/[\p{L}']+/gu) || []).map((w) => w.replace(/^'+|'+$/g, "")).filter(Boolean);
  const fmtTime = (t) => { t = Math.floor(t); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };

  // ---------- 유튜브 주소 ----------
  function videoId(url) {
    url = String(url || "").trim();
    if (/^[\w-]{11}$/.test(url)) return url;
    const m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
  }
  const startTime = (url) => { const m = String(url).match(/[?&#]t=(\d+)/); return m ? Number(m[1]) : 0; };

  // ---------- 자막 읽기 ----------
  // 지원: 유튜브 '스크립트 표시'에서 복사한 글(시간 줄 + 문장), SRT, VTT, 시간 없는 글
  const TS = /^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:[.,]\d+)?\]?$/;
  const toSec = (ts) => ts.split(":").map(Number).reduce((a, b) => a * 60 + b, 0);
  const NOISE = /^(\d+\s*(시간|분|초|hours?|minutes?|seconds?)[\s,]*)+$/i; // 스크립트 복사 시 끼는 '5초' 같은 읽기용 줄
  function parseTranscript(raw) {
    raw = String(raw || "").replace(/\r/g, "").trim();
    if (!raw) return [];
    const out = [];
    const push = (t, text) => {
      text = text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (!text || /^\[[^\]]*\]$/.test(text) || /^\([^)]*\)$/.test(text)) return; // [음악] 같은 줄
      out.push({ t, text });
    };
    if (raw.includes("-->")) { // SRT / VTT
      for (const block of raw.split(/\n\s*\n/)) {
        const lines = block.split("\n");
        const k = lines.findIndex((l) => l.includes("-->"));
        if (k < 0) continue;
        const m = lines[k].match(/(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d+)/);
        const t = m ? (Number((m[1] || "0:").slice(0, -1)) * 3600 + Number(m[2]) * 60 + Number(m[3])) : null;
        push(t, lines.slice(k + 1).join(" "));
      }
      // VTT 자동 자막은 같은 글이 겹쳐 나오므로 바로 앞과 같은 줄은 뺀다
      return out.filter((l, i) => i === 0 || l.text !== out[i - 1].text);
    }
    const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.some((l) => TS.test(l) || /^\d{1,2}:\d{2}\s+\S/.test(l))) {
      let t = null, buf = [];
      const flush = () => { if (buf.length) push(t, buf.join(" ")); buf = []; };
      for (const l of lines) {
        const own = l.match(TS);
        const lead = !own && l.match(/^((?:\d{1,2}:)?\d{1,2}:\d{2})\s+(.+)$/);
        if (own) { flush(); t = toSec(own[1]); }
        else if (lead) { flush(); t = toSec(lead[1]); buf.push(lead[2]); }
        else if (!NOISE.test(l)) buf.push(l);
      }
      flush();
      return out;
    }
    // 시간이 없으면 문장 단위로 나눈다
    for (const s of lines.join(" ").split(/(?<=[.!?…])\s+/)) push(null, s);
    return out;
  }

  // ---------- 자주 쓰는 짧은 단어 (대명사·전치사·접속사 등) ----------
  // 단어장에는 없지만 자막에 아주 자주 나오는 말. 변화형도 그대로 적었다.
  const BASIC = {
    ru: "я=나|меня=나를, 나의|мне=나에게|мной=나로|мы=우리|нас=우리를|нам=우리에게|ты=너|тебя=너를|тебе=너에게|вы=당신, 너희|вас=당신을|вам=당신에게|он=그|его=그를, 그의|ему=그에게|она=그녀|её=그녀를, 그녀의|ее=그녀를, 그녀의|ей=그녀에게|оно=그것|они=그들|их=그들을, 그들의|им=그들에게|это=이것, 이것은|этот=이|эта=이|эти=이것들|тот=그, 저|то=그것|что=무엇, ~라는 것|кто=누구|где=어디|когда=언제|почему=왜|как=어떻게, ~처럼|какой=어떤|сколько=얼마나|и=그리고|а=그런데, 그리고|но=하지만|или=또는|если=만약|потому=그래서|чтобы=~하기 위해|тоже=~도|также=또한|уже=이미|ещё=아직, 더|еще=아직, 더|очень=매우|не=~않다|нет=아니요, 없다|да=네|вот=여기|там=거기|здесь=여기|тут=여기|так=그렇게|только=오직, ~만|всё=모두, 전부|все=모두|весь=전체의|себя=자신|свой=자기의|мой=나의|моя=나의|моё=나의|мои=나의|твой=너의|наш=우리의|ваш=당신의|в=~안에, ~에|во=~안에|на=~위에, ~에|с=~와 함께, ~에서|со=~와 함께|к=~쪽으로|ко=~쪽으로|по=~을 따라, ~로|за=~뒤에, ~을 위해|из=~에서|от=~로부터|до=~까지|у=~옆에, ~에게|о=~에 대해|об=~에 대해|для=~을 위해|без=~없이|про=~에 대해|при=~때, ~옆에|под=~아래|над=~위에|через=~을 지나|между=~사이에|бы=~할 텐데|же=바로, 그런데|ли=~인지|ну=음, 자|вообще=대체로|сейчас=지금|потом=나중에|теперь=이제|всегда=항상|никогда=절대|можно=~해도 된다|нужно=~해야 한다|надо=~해야 한다|есть=있다, 먹다|был=~였다|была=~였다|было=~였다|были=~였다|будет=~일 것이다|быть=~이다, 있다",
    uk: "я=나|мене=나를, 나의|мені=나에게|ми=우리|нас=우리를|нам=우리에게|ти=너|тебе=너를, 너에게|ви=당신, 너희|вас=당신을|вам=당신에게|він=그|його=그를, 그의|йому=그에게|вона=그녀|її=그녀를, 그녀의|їй=그녀에게|воно=그것|вони=그들|їх=그들을|їм=그들에게|це=이것, 이것은|цей=이|ця=이|ці=이것들|той=그, 저|те=그것|що=무엇, ~라는 것|хто=누구|де=어디|коли=언제|чому=왜|як=어떻게, ~처럼|який=어떤|скільки=얼마나|і=그리고|й=그리고|та=그리고|а=그런데, 그리고|але=하지만|або=또는|якщо=만약|тому=그래서|щоб=~하기 위해|теж=~도|також=또한|вже=이미|ще=아직, 더|дуже=매우|не=~않다|ні=아니요|немає=없다|так=네, 그렇게|ось=여기|там=거기|тут=여기|тільки=오직, ~만|лише=오직|все=모두, 전부|всі=모두|весь=전체의|себе=자신|свій=자기의|мій=나의|моя=나의|моє=나의|мої=나의|твій=너의|наш=우리의|ваш=당신의|в=~안에, ~에|у=~안에, ~에게|на=~위에, ~에|з=~와 함께, ~에서|із=~에서|зі=~와 함께|до=~쪽으로, ~까지|по=~을 따라|за=~뒤에, ~을 위해|від=~로부터|о=~시에|об=~에|про=~에 대해|для=~을 위해|без=~없이|під=~아래|над=~위에|через=~을 지나|між=~사이에|б=~할 텐데|би=~할 텐데|ж=바로|же=바로|чи=~인지|ну=음, 자|зараз=지금|потім=나중에|тепер=이제|завжди=항상|ніколи=절대|можна=~해도 된다|треба=~해야 한다|потрібно=~해야 한다|є=있다|був=~였다|була=~였다|було=~였다|були=~였다|буде=~일 것이다|бути=~이다, 있다",
  };
  const basic = {};
  const basicFor = (lang) => basic[lang] || (basic[lang] = new Map(BASIC[lang].split("|").map((x) => x.split("="))));

  // ---------- 사이트 단어장으로 뜻 찾기 ----------
  const ENDINGS = {
    ru: ["ться", "тись", "ешь", "ать", "ять", "еть", "ить", "ыть", "уть", "ть", "ый", "ий", "ой", "ая", "яя", "ое", "ее", "ые", "ие", "а", "я", "о", "е", "ь", "й", "ы", "и", "у", "ю"],
    uk: ["тися", "ати", "яти", "іти", "ити", "ути", "ти", "ий", "ій", "а", "я", "о", "е", "є", "ь", "й", "и", "і", "у", "ю"],
  };
  const INFL = /^[аяоеьйыиіїуюємхтшвлсгк']{0,4}$/; // 어미로 볼 수 있는 글자들
  const dicts = {};
  function dict(lang) {
    if (dicts[lang]) return dicts[lang];
    const single = [], phrases = [];
    for (const w of allWords()) {
      const forms = String(w[lang]).split(/\s*[/,]\s*/).filter(Boolean);
      for (const f of forms) {
        const ws = words(f);
        if (!ws.length) continue;
        const e = { form: f.trim(), ko: w.ko, id: w.id };
        if (ws.length > 1) { phrases.push({ ...e, key: ws.join(" ") }); continue; }
        const n = ws[0];
        let stem = n;
        for (const end of ENDINGS[lang]) if (n.length - end.length >= 4 && n.endsWith(end)) { stem = n.slice(0, -end.length); break; }
        single.push({ ...e, n, stem });
      }
    }
    const exact = new Map(), byPrefix = new Map();
    for (const e of single) {
      if (!exact.has(e.n)) exact.set(e.n, e);
      const p = e.stem.slice(0, 3);
      if (!byPrefix.has(p)) byPrefix.set(p, []);
      byPrefix.get(p).push(e);
    }
    return (dicts[lang] = { exact, byPrefix, phrases });
  }
  // 단어 하나 → { entry, exact } 또는 null
  function lookup(lang, w) {
    const d = dict(lang);
    if (d.exact.has(w)) return { entry: d.exact.get(w), exact: true };
    if (w.length < 4) return null;
    let best = null;
    for (const e of d.byPrefix.get(w.slice(0, 3)) || []) {
      if (e.stem.length >= 4 && w.startsWith(e.stem) && INFL.test(w.slice(e.stem.length)) && (!best || e.stem.length > best.stem.length)) best = e;
    }
    return best ? { entry: best, exact: false } : null;
  }

  // ---------- 분석 결과 ----------
  // S: 지금 보고 있는 분석 { lang, url, id, start, lines, words, phrases, tr{문장→뜻}, wtr{단어→뜻}, filter, tab }
  let S = null;
  const toRaw = (lines) => lines.map((l) => (l.t != null ? fmtTime(l.t) + "\n" : "") + l.text).join("\n");

  function build(url, lines, lang, keep) {
    const counts = new Map(), firstLine = new Map();
    lines.forEach((l, i) => { for (const w of words(l.text)) { counts.set(w, (counts.get(w) || 0) + 1); if (!firstLine.has(w)) firstLine.set(w, i); } });
    const groups = new Map();
    for (const [w, n] of counts) {
      const hit = lookup(lang, w);
      const key = hit ? "d:" + hit.entry.id + ":" + hit.entry.form : "w:" + w;
      if (!groups.has(key)) groups.set(key, { key, hit, forms: [], n: 0, line: firstLine.get(w) });
      const g = groups.get(key);
      g.forms.push(w); g.n += n; g.line = Math.min(g.line, firstLine.get(w));
      if (hit && hit.exact) g.hit = hit;
    }
    const all = " " + norm(lines.map((l) => l.text).join(" ")).replace(/[^\p{L}' ]+/gu, " ").replace(/\s+/g, " ") + " ";
    const phrases = dict(lang).phrases.filter((p) => all.includes(" " + p.key + " "));
    const wordList = [...groups.values()].sort((a, b) => b.n - a.n || a.forms[0].localeCompare(b.forms[0]));
    S = { lang, url, id: videoId(url), start: startTime(url), lines, words: wordList, phrases,
      tr: keep ? keep.tr : {}, wtr: keep ? keep.wtr : {}, filter: keep ? keep.filter : "all", tab: keep ? keep.tab : "lines" };
    store.set("video-last", JSON.stringify({ url, raw: toRaw(lines), lang }));
    return S;
  }
  const analyze = (url, raw, lang) => build(url, parseTranscript(raw), lang, S && S.lang === lang ? S : null);

  function markLine(lang, text) {
    return text.split(/([\p{L}'’ʼ]+)/u).map((part, i) => {
      if (i % 2 === 0) return esc(part);
      const hit = lookup(lang, norm(part).replace(/^'+|'+$/g, ""));
      return hit ? `<span class="vw-known" title="${esc(hit.entry.form.replace(ACUTE, "") + " — " + hit.entry.ko)}">${esc(part)}</span>` : esc(part);
    }).join("");
  }
  function guessLang(text) {
    const uk = (text.match(/[іїєґ]/gi) || []).length, ru = (text.match(/[ыэъё]/gi) || []).length;
    if (uk > ru * 2 && uk >= 3) return "uk";
    if (ru > uk * 2 && ru >= 3) return "ru";
    return null;
  }

  // 단어 묶음 → 내 단어장에 넣을 정보
  function wordInfo(g) {
    const head = g.hit ? g.hit.entry.form : g.forms[0];
    const ko = g.hit ? g.hit.entry.ko : basicFor(S.lang).get(g.forms[0]) || S.wtr[g.key] || "";
    const l = S.lines[g.line] || {};
    return { w: head, ko, ex: l.text || "", exKo: S.tr[l.text] || "", vid: S.id || "", t: l.t != null ? Math.floor(l.t) : null };
  }

  // ---------- 번역 ----------
  const gtUrl = (lang, text) => `https://translate.google.com/?sl=${lang}&tl=ko&op=translate&text=${encodeURIComponent(text)}`;
  const papagoUrl = (text) => `https://papago.naver.com/?sk=ru&tk=ko&st=${encodeURIComponent(text)}`;
  const hasTranslator = () => typeof self.Translator !== "undefined";
  let translator = null, translatorLang = null, busy = false, noTranslator = false;
  const R = () => document.querySelector(".v-root") || document.createElement("div"); // 다시 그려져도 지금 화면을 찾는다
  const say = (m) => { const st = R().querySelector(".v-status"); if (st) st.textContent = m; };

  async function getTranslator(lang) {
    if (translator && translatorLang === lang) return translator;
    if (!hasTranslator() || noTranslator) return null;
    try {
      const opts = { sourceLanguage: lang, targetLanguage: "ko" };
      const av = await Promise.race([self.Translator.availability(opts), new Promise((r) => setTimeout(() => r("timeout"), 8000))]);
      if (av === "unavailable" || av === "timeout") { noTranslator = true; return null; }
      translator = await self.Translator.create({ ...opts, monitor(m) { m.addEventListener("downloadprogress", (e) => say(`번역 모델 내려받는 중 ${Math.round(e.loaded * 100)}%`)); } });
      translatorLang = lang;
      return translator;
    } catch (e) {
      console.warn("번역기를 만들 수 없음", e);
      return null;
    }
  }

  // 번역이 안 된 문장·단어를 차례로 번역한다 (도중에 문장이 늘어나도 계속)
  async function translateAll(quiet) {
    if (!S || busy) return;
    const cur = S;
    busy = true;
    if (!quiet) say("번역 준비 중…");
    const tr = await getTranslator(cur.lang);
    if (!tr) {
      busy = false;
      R().querySelectorAll(".v-tr.pending").forEach((el) => el.classList.remove("pending"));
      if (!quiet || !hasTranslator()) say("이 브라우저에는 내장 번역 기능이 없어 자동 번역을 할 수 없습니다. 문장 옆 '번역 ↗' 링크로 확인하세요. (Chrome 데스크톱 최신 버전에서 자동 번역됩니다)");
      return;
    }
    try {
      for (;;) {
        if (S !== cur && S.lang !== cur.lang) break;
        const s = S;
        const line = s.lines.find((l) => s.tr[l.text] == null);
        if (line) {
          s.tr[line.text] = await tr.translate(line.text);
          R().querySelectorAll(".v-tr").forEach((el) => { if (el.dataset.text === line.text) { el.textContent = s.tr[line.text]; el.classList.remove("pending"); } });
          if (!AutoCaption.active()) say(`문장 번역 중 ${s.lines.filter((l) => s.tr[l.text] != null).length}/${s.lines.length}`);
          continue;
        }
        const g = s.words.slice(0, 300).find((g) => !g.hit && !basicFor(s.lang).has(g.forms[0]) && s.wtr[g.key] == null);
        if (g) {
          s.wtr[g.key] = await tr.translate(g.forms[0]);
          const el = R().querySelector(`[data-vwtr="${CSS.escape(g.key)}"]`);
          if (el) el.textContent = s.wtr[g.key];
          continue;
        }
        break;
      }
      if (!AutoCaption.active() && S) say(`번역 완료 · 문장 ${S.lines.length}개, 단어 ${S.words.length}개 (기계 번역이라 어색할 수 있습니다)`);
    } catch (e) {
      say("번역 중 오류가 났습니다: " + (e && e.message ? e.message : e));
    } finally {
      busy = false;
    }
  }

  // ---------- 플레이어 (유튜브 iframe에 메시지로 명령) ----------
  let iframe = null, pTime = 0, pAt = 0, pPlaying = false;
  const cmd = (func, args = []) => iframe && iframe.contentWindow && iframe.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  function seek(t) { cmd("seekTo", [t, true]); cmd("playVideo"); }
  const playerTime = () => (pPlaying ? pTime + (performance.now() - pAt) / 1000 : pTime);
  let activeLine = -1;
  window.addEventListener("message", (e) => {
    if (!iframe || e.source !== iframe.contentWindow) return;
    let d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    const info = d && d.info;
    if (!info) return;
    if (typeof info.playerState === "number") pPlaying = info.playerState === 1;
    if (typeof info.currentTime !== "number") return;
    pTime = info.currentTime; pAt = performance.now();
    if (!S) return;
    let k = -1;
    for (let i = 0; i < S.lines.length; i++) if (S.lines[i].t != null && S.lines[i].t <= pTime + 0.3) k = i;
    if (k === activeLine) return;
    document.querySelector(".v-line.active")?.classList.remove("active");
    activeLine = k;
    const el = document.querySelector(`.v-line[data-i="${k}"]`);
    if (el) {
      el.classList.add("active");
      const box = el.closest(".v-lines");
      if (box && document.querySelector(".v-follow")?.checked) box.scrollTo({ top: el.offsetTop - box.offsetTop - box.clientHeight / 3, behavior: "smooth" });
    }
  });

  // ---------- 자막 자동 생성 ----------
  let autoOn = false;
  function autoStart(root, url) {
    const id = videoId(url);
    if (!id) return toast("먼저 유튜브 주소를 넣어 주세요.");
    if (!AutoCaption.supported()) return toast("자막 자동 생성은 컴퓨터의 Chrome·Edge에서만 됩니다.");
    if (!S || S.id !== id || S.lang !== state.lang) { build(url, [], state.lang, null); ctx.render(); }
    const model = (R().querySelector(".v-model") || {}).value || "fast";
    // 화면을 다시 그린 직후에도 같은 클릭 안이라 공유 창을 띄울 수 있다
    AutoCaption.start({
      lang: state.lang, model, getTime: playerTime, onStatus: say,
      onLines(lines) {
        if (!S) return;
        build(S.url, [...S.lines, ...lines].sort((a, b) => (a.t ?? 0) - (b.t ?? 0)), S.lang, S);
        const raw = R().querySelector(".v-raw"); if (raw) raw.value = toRaw(S.lines);
        refreshPanel();
        translateAll(true);
      },
      onEnd(reason) {
        autoOn = false;
        refreshPanel();
        say(`자막 자동 생성을 마쳤습니다 (${reason}). 문장 ${S ? S.lines.length : 0}개 · 받아쓴 글은 위 칸에 저장되어 고칠 수 있습니다.`);
        if (S && S.lines.length) translateAll(true);
      },
    }).then(() => { autoOn = true; refreshPanel(); say("영상을 재생하세요. 들리는 대로 받아씁니다…"); cmd("playVideo"); })
      .catch((e) => {
        autoOn = false;
        if (e && e.message === "NOAUDIO") toast("소리가 공유되지 않았습니다. 공유 창에서 '이 탭'을 고르고 '탭 오디오도 공유'를 켜 주세요.");
        else if (e && e.name === "NotAllowedError") toast("공유를 취소했습니다.");
        else toast("자막 자동 생성을 시작하지 못했습니다: " + (e && e.message ? e.message : e));
      });
  }

  // ---------- 화면 ----------
  const SAMPLE = { ru: "0:00\nПривет! Меня зовут Анна.\n0:04\nСегодня я расскажу, как я учу русский язык.\n0:09\nКаждый день я читаю книгу и пью кофе.\n0:14\nСпасибо, что смотрите!", uk: "0:00\nПривіт! Мене звати Анна.\n0:04\nСьогодні я розповім, як я вчу українську мову.\n0:09\nКожного дня я читаю книгу і п'ю каву.\n0:14\nДякую, що дивитеся!" };

  function inputCard(last) {
    const can = AutoCaption.supported();
    return `
      <div class="card v-input">
        <label class="v-label">① 유튜브 주소</label>
        <input class="v-url" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" value="${esc(last.url || "")}">
        <label class="v-label">② 자막 가져오기</label>
        <div class="v-auto">
          <div class="row">
            <button class="btn primary" data-vid="auto" ${can ? "" : "disabled"}>🎙️ 자막 자동 생성</button>
            <select class="v-model" title="음성 인식 모델"><option value="fast">빠르게 (모델 약 80MB)</option><option value="good">정확하게 (모델 약 250MB, 느림)</option></select>
          </div>
          <p class="p">${can
            ? `영상 소리를 듣고 이 컴퓨터 안에서 받아씁니다(소리는 밖으로 보내지 않음). 누르면 뜨는 공유 창에서 <b>이 탭</b>을 고르고 <b>탭 오디오도 공유</b>를 켜세요. 영상이 재생되는 동안 자막이 생기므로, 영상 길이만큼 걸립니다.`
            : `자막 자동 생성은 컴퓨터의 Chrome·Edge에서만 됩니다. 휴대폰에서는 아래처럼 자막을 붙여 넣어 주세요.`}</p>
        </div>
        <details class="v-help" ${last.raw ? "" : can ? "" : "open"}><summary>또는 유튜브 자막 붙여넣기</summary>
          <textarea class="v-raw" rows="6" placeholder="유튜브 영상 아래 '…더보기' → '스크립트 표시'를 누르고, 나온 스크립트를 전부 드래그해 복사한 뒤 붙여 넣으세요. .srt / .vtt 자막 파일 내용이나 시간 없는 글도 됩니다.">${esc(last.raw || "")}</textarea>
          <ol>
            <li>유튜브에서 영상을 열고 설명란의 <b>…더보기</b>를 누릅니다.</li>
            <li>맨 아래 <b>스크립트 표시</b>를 누르면 시간과 자막이 나옵니다. 언어가 ${LANG_NAME[state.lang]}인지 확인하세요.</li>
            <li>첫 줄부터 끝까지 드래그해 복사하고 위 칸에 붙여 넣은 뒤 <b>분석하기</b>를 누릅니다.</li>
          </ol>
          <div class="row">
            <button class="btn" data-vid="go">분석하기</button>
            <button class="btn" data-vid="sample">예시 넣기</button>
          </div>
        </details>
        ${last.raw ? `<div class="row"><button class="btn sm" data-vid="clear">처음부터 다시</button></div>` : ""}
      </div>`;
  }

  function panelHtml() {
    const s = S, L = s.lang;
    const known = s.words.filter((g) => g.hit).length;
    const saved = s.words.filter((g) => ctx.mine.has(wordInfo(g).w)).length;
    const tabs = [["lines", `문장 ${s.lines.length}`], ["words", `단어 ${s.words.length}`], ["phrases", `표현 ${s.phrases.length}`]];
    const lineHtml = (l, i) => `
      <div class="v-line" data-i="${i}">
        ${l.t != null ? `<button class="v-time" data-vid="seek" data-t="${l.t}" title="이 장면부터 재생">▶ ${fmtTime(l.t)}</button>` : `<span class="v-time none">${i + 1}</span>`}
        <div class="v-body">
          <div class="v-text">${markLine(L, l.text)}</div>
          <div class="v-tr ${s.tr[l.text] == null && !noTranslator ? "pending" : ""}" data-text="${esc(l.text)}">${s.tr[l.text] != null ? esc(s.tr[l.text]) : ""}</div>
        </div>
        <div class="v-act">${speakBtn(l.text)}<a class="v-link" href="${esc(gtUrl(L, l.text))}" target="_blank" rel="noopener">번역 ↗</a></div>
      </div>`;
    const rows = s.words.filter((g) => s.filter === "all" || (s.filter === "known" ? g.hit : !g.hit)).map((g) => {
      const info = wordInfo(g);
      const b0 = !g.hit && basicFor(L).get(g.forms[0]);
      const mean = g.hit ? esc(g.hit.entry.ko) : b0 ? esc(b0) : `<span data-vwtr="${esc(g.key)}">${esc(s.wtr[g.key] || "")}</span>`;
      const other = g.forms.filter((f) => norm(f) !== norm(info.w));
      const on = ctx.mine.has(info.w);
      return `<tr class="${g.hit ? "vw-in" : ""}">
        <td><button class="v-star ${on ? "on" : ""}" data-vid="save" data-key="${esc(g.key)}" title="${on ? "내 단어장에서 빼기" : "내 단어장에 넣기"}">${on ? "★" : "☆"}</button></td>
        <td class="word">${esc(info.w)}${g.hit && !g.hit.exact ? ` <small class="p" title="자막에는 변화형으로 나옴">변화형</small>` : ""}${other.length ? `<div class="p">자막: ${esc(other.slice(0, 5).join(", "))}${other.length > 5 ? " …" : ""}</div>` : ""}</td>
        <td>${mean}${g.hit ? ` <span class="vw-badge">단어장</span>` : ""}</td>
        <td class="center">${g.n}</td>
        <td>${speakBtn(info.w)}<a class="v-link" href="${esc(gtUrl(L, g.forms[0]))}" target="_blank" rel="noopener" title="번역 사이트에서 보기">↗</a></td>
      </tr>`;
    }).join("");
    return `
      <div class="v-panel">
        <div class="row v-tools">
          ${autoOn ? `<button class="btn sm v-stop" data-vid="stop">⏹ 자동 생성 멈추기</button>` : ""}
          <button class="btn primary sm" data-vid="translate">🌐 ${hasTranslator() ? "자동 번역" : "번역"}</button>
          ${s.lines.length ? `<a class="btn sm" href="${esc(gtUrl(L, s.lines.map((l) => l.text).join("\n").slice(0, 4500)))}" target="_blank" rel="noopener">전체 번역 ↗</a>` : ""}
          ${L === "ru" && s.lines.length ? `<a class="btn sm" href="${esc(papagoUrl(s.lines.map((l) => l.text).join("\n").slice(0, 3000)))}" target="_blank" rel="noopener">파파고 ↗</a>` : ""}
        </div>
        <p class="p v-status">${autoOn ? "받아쓰는 중… 영상을 계속 재생하세요" : !hasTranslator() ? "이 브라우저는 자동 번역을 지원하지 않습니다. 문장 옆 '번역 ↗'으로 구글 번역에서 볼 수 있습니다. (Chrome 데스크톱 최신 버전에서는 자동 번역됩니다)" : ""}</p>
        ${s.lines.length ? `<p class="p">단어장에 있는 단어 ${known}개는 <span class="vw-known">밑줄</span>로 표시 · 내 단어장에 넣은 단어 ${saved}개</p>` : ""}
        <div class="chips">${tabs.map(([k, t]) => `<button class="chip ${s.tab === k ? "active" : ""}" data-vid="tab" data-k="${k}">${t}</button>`).join("")}</div>
        ${s.tab === "lines" ? (s.lines.length ? `<div class="v-lines">${s.lines.map(lineHtml).join("")}</div>` : `<p class="p">${autoOn ? "영상을 재생하면 20초 정도마다 자막이 여기에 생깁니다." : "아직 자막이 없습니다."}</p>`) : ""}
        ${s.tab === "words" ? `
          <div class="row" style="justify-content:space-between">
            <div class="chips">${[["all", "전체"], ["known", "단어장에 있는 단어"], ["new", "새 단어"]].map(([k, t]) => `<button class="chip ${s.filter === k ? "active" : ""}" data-vid="filter" data-k="${k}">${t}</button>`).join("")}</div>
            <div class="row"><button class="btn sm" data-vid="saveall">☆ 보이는 단어 모두 넣기</button><button class="btn sm" data-go="mywords">⭐ 내 단어장 보기</button></div>
          </div>
          <p class="p">☆을 누르면 뜻·나온 문장·영상 위치와 함께 <b>내 단어장</b>에 저장됩니다. 대명사·전치사 같은 기본 단어는 뜻이 바로 나오고, 새 단어 뜻은 자동 번역으로 채워집니다(비어 있으면 내 단어장에서 직접 적을 수 있음).</p>
          <div class="scroll"><table><thead><tr><th></th><th>단어</th><th>뜻</th><th>횟수</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="p">해당하는 단어가 없습니다.</td></tr>`}</tbody></table></div>` : ""}
        ${s.tab === "phrases" ? (s.phrases.length ? `<ul class="ex-list">${s.phrases.map((p) => `<li>${speakBtn(p.form)}<div><div class="word">${esc(p.form)}</div><div class="p">${esc(p.ko)}</div></div></li>`).join("")}</ul>` : `<p class="p">단어장에 있는 표현(인사말 등)이 이 자막에는 없습니다.</p>`) : ""}
      </div>`;
  }

  function resultHtml() {
    const s = S;
    const guess = guessLang(s.lines.map((l) => l.text).join(" "));
    const timed = s.lines.some((l) => l.t != null) || autoOn;
    return `
      ${guess && guess !== s.lang && !autoOn ? `<div class="tip">이 자막은 ${LANG_NAME[guess]}로 보입니다. <button class="btn sm" data-vid="relang" data-l="${guess}">${LANG_NAME[guess]}로 다시 분석</button></div>` : ""}
      <div class="v-grid ${s.id ? "" : "noplayer"}">
        ${s.id ? `<div class="v-player"><iframe src="https://www.youtube-nocookie.com/embed/${s.id}?enablejsapi=1&rel=0&playsinline=1${s.start ? "&start=" + s.start : ""}${/^https?:/.test(location.origin) ? "&origin=" + encodeURIComponent(location.origin) : ""}" title="유튜브 영상" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>
          ${timed ? `<label class="p v-followlab"><input type="checkbox" class="v-follow" checked> 재생 중인 문장 따라가기</label>` : ""}</div>` : ""}
        ${panelHtml()}
      </div>`;
  }

  // 영상은 그대로 두고 오른쪽 내용만 다시 그린다 (영상이 처음으로 돌아가지 않게)
  function refreshPanel() {
    const p = R().querySelector(".v-panel");
    if (!p || !S) return ctx.render();
    const box = p.querySelector(".v-lines"), top = box ? box.scrollTop : 0;
    p.outerHTML = panelHtml();
    const nb = R().querySelector(".v-lines"); if (nb) nb.scrollTop = top;
    activeLine = -1;
  }

  function view() {
    let last = {};
    try { last = JSON.parse(store.get("video-last") || "{}"); } catch {}
    if (!S && last.raw && last.lang === state.lang) analyze(last.url || "", last.raw, state.lang);
    if (S && S.lang !== state.lang && !autoOn) S = null;
    return `
      <h1>영상으로 배우기</h1>
      <p class="sub">유튜브 영상을 넣으면 ${LANG_NAME[state.lang]} 자막을 만들고, 문장마다 한국어 번역과 들어간 단어·뜻을 정리합니다. 마음에 드는 단어는 ☆로 <b>내 단어장</b>에 모아 플래시카드·퀴즈로 복습하세요.</p>
      <div class="v-root">
        ${inputCard(S ? { url: S.url, raw: S.lines.length ? toRaw(S.lines) : last.raw } : last)}
        ${S ? (S.lines.length || autoOn || S.id ? resultHtml() : `<div class="tip">자막에서 문장을 찾지 못했습니다. 스크립트를 복사해 붙여 넣었는지 확인해 주세요.</div>`) : ""}
      </div>`;
  }

  function mount(app) {
    const root = app.querySelector(".v-root");
    if (!root) return;
    iframe = root.querySelector(".v-player iframe");
    activeLine = -1;
    if (iframe) iframe.addEventListener("load", () => {
      // 재생 시간·상태를 계속 알려 달라고 요청
      iframe.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*");
    });
    root.addEventListener("click", (e) => {
      const w = e.target.closest(".vw-known[title]");
      if (w) toast(w.title); // 휴대폰에서는 말풍선이 안 뜨므로
      const b = e.target.closest("[data-vid]");
      if (!b) return;
      const a = b.dataset.vid;
      const url = () => root.querySelector(".v-url").value.trim();
      if (a === "auto") return autoStart(root, url());
      if (a === "stop") return AutoCaption.stop("멈춤");
      if (a === "go" || a === "sample" || a === "relang") {
        if (autoOn) return toast("자막 자동 생성 중에는 먼저 멈춰 주세요.");
        if (a === "sample") root.querySelector(".v-raw").value = SAMPLE[state.lang];
        if (a === "relang") { state.lang = b.dataset.l; store.set("lang", state.lang); }
        const raw = root.querySelector(".v-raw").value;
        if (!raw.trim()) return toast("자막(스크립트)을 붙여 넣어 주세요.");
        if (url() && !videoId(url())) toast("유튜브 주소를 알아보지 못했습니다. 자막만 분석합니다.");
        const sameVideo = S && S.id === videoId(url()) && S.lang === state.lang;
        analyze(url(), raw, state.lang);
        if (sameVideo && R().querySelector(".v-panel")) refreshPanel(); else ctx.render();
        if (hasTranslator()) translateAll();
        return;
      }
      if (a === "clear") { if (autoOn) AutoCaption.stop("멈춤"); S = null; store.set("video-last", "{}"); return ctx.render(); }
      if (a === "seek") return seek(Number(b.dataset.t));
      if (a === "translate") return translateAll();
      if (a === "tab") { S.tab = b.dataset.k; return refreshPanel(); }
      if (a === "filter") { S.filter = b.dataset.k; return refreshPanel(); }
      if (a === "save") {
        const g = S.words.find((x) => x.key === b.dataset.key);
        if (!g) return;
        const info = wordInfo(g);
        if (ctx.mine.has(info.w)) { ctx.mine.remove(info.w); toast(`내 단어장에서 뺐습니다: ${info.w.replace(ACUTE, "")}`); }
        else { ctx.mine.add(info); toast(`내 단어장에 넣었습니다: ${info.w.replace(ACUTE, "")}${info.ko ? " — " + info.ko : ""}`); }
        return refreshPanel();
      }
      if (a === "saveall") {
        const list = S.words.filter((g) => S.filter === "all" || (S.filter === "known" ? g.hit : !g.hit)).map(wordInfo).filter((i) => !ctx.mine.has(i.w));
        list.forEach((i) => ctx.mine.add(i));
        toast(list.length ? `${list.length}개 단어를 내 단어장에 넣었습니다.` : "이미 모두 들어 있습니다.");
        return refreshPanel();
      }
    });
  }

  return { view, mount, parseTranscript, videoId, lookup: (lang, w) => lookup(lang, norm(w)) };
};
