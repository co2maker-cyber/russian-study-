// 형태 변화 데이터: 명사 격변화표 + 앞에 오는 말(전치사·숫자·앞 단어)에 따른 변화
// 강세는 모음 뒤에 ` 로 적고, 파일 끝에서 결합 악센트(U+0301)로 바꾼다.
// sg/pl: 격 순서대로 (ru: 주·생·여·대·조·전치 / uk: 주·생·여·대·조·처소·호격)
// n2: 숫자 2·3·4 뒤에 오는 형태 (ru는 단수 생격, uk는 주격 복수지만 강세가 다를 수 있음)
// preps: c = 격 번호, nouns = 어울리는 명사 id, eu = 앞뒤 소리에 따라 모양이 바뀌는 전치사(uk 'uv' у/в, 'z' з/із/зі)
// f = 앞에 오는 말 [자음으로 끝남, 모음으로 끝남] (uk의 у/в, з/із/зі 연습용)

const FORMS_RAW = {
  ru: {
    cases: ["주격", "생격", "여격", "대격", "조격", "전치격"],
    caseQ: ["кто? что?", "кого`? чего`?", "кому`? чему`?", "кого`? что?", "кем? чем?", "о ком? о чём?"],
    nouns: [
      { id: "table", ko: "책상, 식탁", e: "🪑", g: "m",
        sg: ["стол", "стола`", "столу`", "стол", "столо`м", "столе`"],
        pl: ["столы`", "столо`в", "стола`м", "столы`", "стола`ми", "стола`х"] },
      { id: "brother", ko: "형제", e: "👦", g: "m", anim: true,
        sg: ["брат", "бра`та", "бра`ту", "бра`та", "бра`том", "бра`те"],
        pl: ["бра`тья", "бра`тьев", "бра`тьям", "бра`тьев", "бра`тьями", "бра`тьях"] },
      { id: "museum", ko: "박물관", e: "🏛️", g: "m",
        sg: ["музе`й", "музе`я", "музе`ю", "музе`й", "музе`ем", "музе`е"],
        pl: ["музе`и", "музе`ев", "музе`ям", "музе`и", "музе`ями", "музе`ях"] },
      { id: "city", ko: "도시", e: "🏙️", g: "m",
        sg: ["го`род", "го`рода", "го`роду", "го`род", "го`родом", "го`роде"],
        pl: ["города`", "городо`в", "города`м", "города`", "города`ми", "города`х"] },
      { id: "money", ko: "루블 (돈)", e: "💵", g: "m",
        sg: ["рубль", "рубля`", "рублю`", "рубль", "рублём", "рубле`"],
        pl: ["рубли`", "рубле`й", "рубля`м", "рубли`", "рубля`ми", "рубля`х"] },
      { id: "school", ko: "학교", e: "🏫", g: "f",
        sg: ["шко`ла", "шко`лы", "шко`ле", "шко`лу", "шко`лой", "шко`ле"],
        pl: ["шко`лы", "шко`л", "шко`лам", "шко`лы", "шко`лами", "шко`лах"] },
      { id: "mom", ko: "엄마", e: "👩", g: "f", anim: true,
        sg: ["ма`ма", "ма`мы", "ма`ме", "ма`му", "ма`мой", "ма`ме"],
        pl: ["ма`мы", "мам", "ма`мам", "мам", "ма`мами", "ма`мах"] },
      { id: "week", ko: "주 (일주일)", e: "📆", g: "f",
        sg: ["неде`ля", "неде`ли", "неде`ле", "неде`лю", "неде`лей", "неде`ле"],
        pl: ["неде`ли", "неде`ль", "неде`лям", "неде`ли", "неде`лями", "неде`лях"] },
      { id: "night", ko: "밤", e: "🌃", g: "f",
        sg: ["ночь", "но`чи", "но`чи", "ночь", "но`чью", "но`чи"],
        pl: ["но`чи", "ноче`й", "ноча`м", "но`чи", "ноча`ми", "ноча`х"] },
      { id: "window", ko: "창문", e: "🪟", g: "n",
        sg: ["окно`", "окна`", "окну`", "окно`", "окно`м", "окне`"],
        pl: ["о`кна", "о`кон", "о`кнам", "о`кна", "о`кнами", "о`кнах"] },
      { id: "sea", ko: "바다", e: "🌊", g: "n",
        sg: ["мо`ре", "мо`ря", "мо`рю", "мо`ре", "мо`рем", "мо`ре"],
        pl: ["моря`", "море`й", "моря`м", "моря`", "моря`ми", "моря`х"] },
    ],
    preps: [
      { p: "в", c: 5, ko: "~안에(서)", nouns: ["school", "museum", "city", "table", "window", "sea"] },
      { p: "в", c: 3, ko: "~(안)으로 (방향)", nouns: ["school", "museum", "city", "sea"] },
      { p: "на", c: 5, ko: "~위에(서)", nouns: ["table", "window", "sea"] },
      { p: "на", c: 3, ko: "~위로, ~동안(예정)", nouns: ["table", "sea", "week"] },
      { p: "из", c: 1, ko: "~(안)에서 나와", nouns: ["school", "museum", "city", "window", "sea"] },
      { p: "с", c: 1, ko: "~위에서 (내려)", nouns: ["table", "window"] },
      { p: "у", c: 1, ko: "~곁에, ~에게 (있다)", nouns: ["brother", "mom", "window", "sea"] },
      { p: "без", c: 1, ko: "~없이", nouns: ["brother", "mom", "money"] },
      { p: "для", c: 1, ko: "~을 위해", nouns: ["brother", "mom", "school"] },
      { p: "к", c: 2, ko: "~에게로, ~쪽으로", nouns: ["brother", "mom", "table", "window", "sea"] },
      { p: "по", c: 2, ko: "~곳곳을, ~을 따라", nouns: ["city", "museum", "sea"] },
      { p: "с", c: 4, ko: "~와 함께", nouns: ["brother", "mom"] },
      { p: "за", c: 4, ko: "~뒤에, ~너머에", nouns: ["table", "window", "city"] },
      { p: "под", c: 4, ko: "~아래에", nouns: ["table", "window"] },
      { p: "о", c: 5, ko: "~에 대해", nouns: ["brother", "mom", "school", "city", "window", "sea", "museum"] },
      { p: "че`рез", c: 3, ko: "~후에, ~을 건너", nouns: ["week", "sea", "city"] },
    ],
    nums: [
      { n: 1, w: { m: "оди`н", f: "одна`", n: "одно`" } },
      { n: 2, w: { m: "два", f: "две", n: "два" } },
      { n: 3, w: "три" },
      { n: 4, w: "четы`ре" },
      { n: 5, w: "пять" },
      { n: 10, w: "де`сять" },
      { n: 11, w: "оди`ннадцать" },
      { n: 21, w: { m: "два`дцать оди`н", f: "два`дцать одна`", n: "два`дцать одно`" } },
      { n: 22, w: { m: "два`дцать два", f: "два`дцать две", n: "два`дцать два" } },
      { n: 100, w: "сто" },
    ],
  },
  uk: {
    cases: ["주격", "생격", "여격", "대격", "조격", "처소격", "호격"],
    caseQ: ["хто? що?", "кого`? чого`?", "кому`? чому`?", "кого`? що?", "ким? чим?", "на/у кому`? чому`?", "(부를 때)"],
    nouns: [
      { id: "table", ko: "책상, 식탁", e: "🪑", g: "m", n2: "столи`",
        sg: ["стіл", "стола`", "столу`", "стіл", "столо`м", "столі`", ""],
        pl: ["столи`", "столі`в", "стола`м", "столи`", "стола`ми", "стола`х"] },
      { id: "brother", ko: "형제", e: "👦", g: "m", anim: true, n2: "бра`ти",
        sg: ["брат", "бра`та", "бра`тові", "бра`та", "бра`том", "бра`тові", "бра`те"],
        pl: ["брати`", "браті`в", "брата`м", "браті`в", "брата`ми", "брата`х"] },
      { id: "museum", ko: "박물관", e: "🏛️", g: "m", n2: "музе`ї",
        sg: ["музе`й", "музе`ю", "музе`ю", "музе`й", "музе`єм", "музе`ї", ""],
        pl: ["музе`ї", "музе`їв", "музе`ям", "музе`ї", "музе`ями", "музе`ях"] },
      { id: "week", ko: "주 (일주일)", e: "📆", g: "m", n2: "ти`жні",
        sg: ["ти`ждень", "ти`жня", "ти`жню", "ти`ждень", "ти`жнем", "ти`жні", ""],
        pl: ["ти`жні", "ти`жнів", "ти`жням", "ти`жні", "ти`жнями", "ти`жнях"] },
      { id: "school", ko: "학교", e: "🏫", g: "f", n2: "шко`ли",
        sg: ["шко`ла", "шко`ли", "шко`лі", "шко`лу", "шко`лою", "шко`лі", "шко`ло"],
        pl: ["шко`ли", "шкіл", "шко`лам", "шко`ли", "шко`лами", "шко`лах"] },
      { id: "mom", ko: "엄마", e: "👩", g: "f", anim: true, n2: "ма`ми",
        sg: ["ма`ма", "ма`ми", "ма`мі", "ма`му", "ма`мою", "ма`мі", "ма`мо"],
        pl: ["ма`ми", "мам", "ма`мам", "мам", "ма`мами", "ма`мах"] },
      { id: "night", ko: "밤", e: "🌃", g: "f", n2: "но`чі",
        sg: ["ніч", "но`чі", "но`чі", "ніч", "ні`ччю", "но`чі", ""],
        pl: ["но`чі", "ноче`й", "ноча`м", "но`чі", "ноча`ми", "ноча`х"] },
      { id: "money", ko: "흐리우냐 (돈)", e: "💵", g: "f", n2: "гри`вні",
        sg: ["гри`вня", "гри`вні", "гри`вні", "гри`вню", "гри`внею", "гри`вні", ""],
        pl: ["гри`вні", "гри`вень", "гри`вням", "гри`вні", "гри`внями", "гри`внях"] },
      { id: "window", ko: "창문", e: "🪟", g: "n", n2: "вікна`",
        sg: ["вікно`", "вікна`", "вікну`", "вікно`", "вікно`м", "вікні`", ""],
        pl: ["ві`кна", "ві`кон", "ві`кнам", "ві`кна", "ві`кнами", "ві`кнах"] },
      { id: "sea", ko: "바다", e: "🌊", g: "n", n2: "мо`ря",
        sg: ["мо`ре", "мо`ря", "мо`рю", "мо`ре", "мо`рем", "мо`рі", ""],
        pl: ["моря`", "морі`в", "моря`м", "моря`", "моря`ми", "моря`х"] },
      { id: "city", ko: "도시", e: "🏙️", g: "n", n2: "мі`ста",
        sg: ["мі`сто", "мі`ста", "мі`сту", "мі`сто", "мі`стом", "мі`сті", ""],
        pl: ["міста`", "мі`ст", "міста`м", "міста`", "міста`ми", "міста`х"] },
    ],
    preps: [
      { p: "у/в", eu: "uv", c: 5, ko: "~안에(서)", nouns: ["school", "museum", "city", "table", "window", "sea"], f: ["Я був", "Вона` була`"] },
      { p: "у/в", eu: "uv", c: 3, ko: "~(안)으로 (방향)", nouns: ["school", "museum", "city", "sea"], f: ["Я пішо`в", "Вона` пішла`"] },
      { p: "на", c: 5, ko: "~위에(서)", nouns: ["table", "window", "sea"] },
      { p: "на", c: 3, ko: "~위로, ~동안(예정)", nouns: ["table", "sea", "week"] },
      { p: "з", eu: "z", c: 1, ko: "~에서 (나와)", nouns: ["school", "museum", "city", "table", "window", "sea"], f: ["Я прийшо`в", "Вона` прийшла`"] },
      { p: "у/в", eu: "uv", c: 1, ko: "~의 집에, ~에게 (있다)", nouns: ["brother", "mom"], f: ["Я був", "Вона` була`"] },
      { p: "до", c: 1, ko: "~에게로, ~까지", nouns: ["brother", "mom", "school", "museum", "city", "sea", "window"] },
      { p: "без", c: 1, ko: "~없이", nouns: ["brother", "mom", "money"] },
      { p: "для", c: 1, ko: "~을 위해", nouns: ["brother", "mom", "school"] },
      { p: "з", eu: "z", c: 4, ko: "~와 함께", nouns: ["brother", "mom"], f: ["Я гуля`в", "Вона` гуля`ла"] },
      { p: "за", c: 4, ko: "~뒤에, ~너머에", nouns: ["table", "window", "city"] },
      { p: "під", c: 4, ko: "~아래에", nouns: ["table", "window"] },
      { p: "про", c: 3, ko: "~에 대해", nouns: ["brother", "mom", "school", "city", "window", "sea", "museum"] },
      { p: "че`рез", c: 3, ko: "~후에, ~을 건너", nouns: ["week", "sea", "city"] },
    ],
    nums: [
      { n: 1, w: { m: "оди`н", f: "одна`", n: "одне`" } },
      { n: 2, w: { m: "два", f: "дві", n: "два" } },
      { n: 3, w: "три" },
      { n: 4, w: "чоти`ри" },
      { n: 5, w: "п'ять" },
      { n: 10, w: "де`сять" },
      { n: 11, w: "одина`дцять" },
      { n: 21, w: { m: "два`дцять оди`н", f: "два`дцять одна`", n: "два`дцять одне`" } },
      { n: 22, w: { m: "два`дцять два", f: "два`дцять дві", n: "два`дцять два" } },
      { n: 100, w: "сто" },
    ],
  },
};

const FORMS = JSON.parse(JSON.stringify(FORMS_RAW).replace(/`/g, "́"));

// ---------- 규칙 ----------
const F_VOW = /^[аеєиіїоуюяыэё]/i;
const F_CONS = "бвгґджзйклмнпрстфхцчшщ";
const fPlain = (s) => String(s).replace(/\u0301/g, "").toLowerCase();

// 숫자에 따라 명사가 어떤 모양이 되는지: "sg"(단수 주격) · "n2"(2·3·4 형태) · "gpl"(복수 생격)
function numKind(n) {
  const t = n % 100, d = n % 10;
  if (t >= 11 && t <= 14) return "gpl";
  if (d === 1) return "sg";
  if (d >= 2 && d <= 4) return "n2";
  return "gpl";
}
const NUM_KIND_KO = {
  ru: { sg: "단수 주격", n2: "단수 생격", gpl: "복수 생격" },
  uk: { sg: "단수 주격", n2: "주격 복수 (2·3·4 형태)", gpl: "복수 생격" },
};
function numPhrase(lang, num, noun) {
  const kind = numKind(num.n);
  const w = typeof num.w === "string" ? num.w : num.w[noun.g];
  const form = kind === "sg" ? noun.sg[0] : kind === "n2" ? (noun.n2 || noun.sg[1]) : noun.pl[1];
  return { text: `${w} ${form}`, kind, form };
}

// 러시아어: 뒤 단어의 첫소리에 따라 в→во, с→со, к→ко, о→об
function ruPrep(p, word) {
  const w = fPlain(word);
  const cc = new RegExp(`^[${F_CONS}]`);
  const cl = (a) => new RegExp(`^[${a}][${F_CONS}]`).test(w);
  if (p === "в" && (cl("вф") || /^мно/.test(w))) return "во";
  if (p === "с" && (cl("сзшж") || /^щ/.test(w) || /^мно/.test(w))) return "со";
  if (p === "к" && (/^мн[ео]/.test(w) || /^вс[её]/.test(w))) return "ко";
  if (p === "о" && (F_VOW.test(w) && !cc.test(w))) return "об";
  return p;
}

// 우크라이나어: 앞 단어의 끝소리와 뒤 단어의 첫소리에 따라 у/в, з/із/зі
function ukPrep(eu, prev, word) {
  const w = fPlain(word);
  const pv = prev == null ? null : fPlain(prev).replace(/[^а-яєіїґ']+$/i, "");
  const prevVowel = pv != null && /[аеєиіїоуюя]$/.test(pv);
  const nextVowel = /^[аеєиіїоуюя]/.test(w);
  if (eu === "uv") {
    if (/^(в|ф|льв|св|тв|хв)/.test(w)) return "у";
    if (pv == null) return nextVowel ? "в" : "у";
    if (prevVowel) return "в";
    return nextVowel ? "в" : "у";
  }
  if (eu === "z") {
    if (new RegExp(`^[зсцчшщ][${F_CONS}]`).test(w)) return "зі";
    if (/^[зсцчшщ]/.test(w)) return "із";
    if (pv != null && !prevVowel && !nextVowel) return "із";
    return "з";
  }
  return eu;
}

// 전치사 + 명사 한 덩어리 만들기. prev: (우크라이나어) 앞에 오는 말, null이면 문장 처음
function prepPhrase(lang, prep, noun, plural, prev) {
  const form = (plural ? noun.pl : noun.sg)[prep.c];
  let p = prep.p;
  if (lang === "ru") p = ruPrep(p, form);
  else if (prep.eu) p = ukPrep(prep.eu, prev, form);
  const core = `${p} ${form}`;
  const text = prev ? `${prev} ${core}` : prep.eu ? core.charAt(0).toUpperCase() + core.slice(1) : core;
  return { text, p, form };
}

// 앞말 목록: null(문장 처음) + 전치사의 f
const prepFrames = (prep) => (prep.eu ? [null, ...prep.f] : [undefined]);

// 이 화면이 읽어 주는 모든 문구 (tools/list_texts.js가 음성 합성 목록에 넣는다)
function formsTexts(lang) {
  const L = FORMS[lang], out = [];
  for (const n of L.nouns) out.push(...n.sg, ...n.pl);
  for (const pr of L.preps) for (const id of pr.nouns) {
    const n = L.nouns.find((x) => x.id === id);
    for (const pl of [false, true]) for (const fr of prepFrames(pr)) out.push(prepPhrase(lang, pr, n, pl, fr).text);
  }
  for (const num of L.nums) for (const n of L.nouns) out.push(numPhrase(lang, num, n).text);
  return out.filter(Boolean);
}

// 왜 이 모양이 되었는지 한 줄 설명
function prepWhy(lang, prep, prev, r) {
  const L = FORMS[lang];
  const caseTxt = `${L.cases[prep.c]}`;
  const w = fPlain(r.form);
  if (lang === "ru") {
    if (r.p !== prep.p) return `${caseTxt} · 뒤 단어가 ${w.slice(0, 2)}…로 시작해 ${prep.p} → ${r.p}`;
    return caseTxt;
  }
  if (!prep.eu) return caseTxt;
  const pv = prev == null ? null : fPlain(prev);
  const prevVowel = pv != null && /[аеєиіїоуюя]$/.test(pv);
  let why;
  if (prep.eu === "uv") {
    if (/^(в|ф|льв|св|тв|хв)/.test(w)) why = `뒤 단어가 ${w.slice(0, 1)}로 시작해서 у`;
    else if (pv == null) why = "문장 처음 + 자음 앞이라 у";
    else why = prevVowel ? "앞말이 모음으로 끝나서 в" : "앞말이 자음으로 끝나서 у";
  } else {
    if (r.p === "зі") why = `뒤 단어가 ${w.slice(0, 2)}…(자음 둘)로 시작해서 зі`;
    else if (r.p === "із") why = "자음과 자음 사이라서 із";
    else why = pv == null ? "문장 처음이라 з" : "앞말이 모음으로 끝나서 з";
  }
  return `${caseTxt} · ${why}`;
}

// 연습 문제 10개
function makeFormsQuiz(lang) {
  const L = FORMS[lang];
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const mix = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const uniq = (correct, cands) => {
    const seen = new Set([fPlain(correct)]), out = [];
    for (const c of mix(cands)) { const k = fPlain(c); if (c && !seen.has(k)) { seen.add(k); out.push(c); } }
    const opts = mix([correct, ...out.slice(0, 3)]);
    return { opts, a: opts.indexOf(correct) };
  };
  const items = [];
  const used = new Set();
  let guard = 0;
  while (items.length < 10 && guard++ < 200) {
    if (Math.random() < 0.3) {
      const num = rnd(L.nums), n = rnd(L.nouns);
      const r = numPhrase(lang, num, n);
      if (used.has(r.text)) continue;
      used.add(r.text);
      const w = typeof num.w === "string" ? num.w : num.w[n.g];
      const { opts, a } = uniq(r.form, [n.sg[0], n.sg[1], n.n2 || n.sg[1], n.pl[0], n.pl[1]]);
      items.push({ prompt: `${w} + ${n.sg[0]}`, hint: `숫자 ${num.n} 뒤에 오는 형태는? (${n.ko})`, opts, a, say: r.text, why: `${num.n} 뒤에는 ${NUM_KIND_KO[lang][r.kind]}` });
    } else {
      const pr = rnd(L.preps), nid = rnd(pr.nouns), n = L.nouns.find((x) => x.id === nid);
      const pl = Math.random() < 0.25;
      const fr = rnd(prepFrames(pr));
      const r = prepPhrase(lang, pr, n, pl, fr);
      if (used.has(r.text)) continue;
      used.add(r.text);
      const forms = (pl ? n.pl : n.sg).filter(Boolean);
      const cands = forms.map((f) => `${r.p} ${f}`);
      if (pr.eu) for (const alt of pr.eu === "uv" ? ["у", "в"] : ["з", "із", "зі"]) if (alt !== r.p) cands.push(`${alt} ${r.form}`, `${alt} ${r.form}`);
      if (lang === "ru" && r.p !== pr.p) cands.push(`${pr.p} ${r.form}`, `${pr.p} ${r.form}`);
      const { opts, a } = uniq(`${r.p} ${r.form}`, cands);
      const base = `${pr.p} + ${n.sg[0]}${pl ? " (복수)" : ""}`;
      items.push({ prompt: pr.eu ? `${fr || "(문장 처음)"} ___` : base, hint: pr.eu ? `${base} — ${pr.ko}` : `${pr.ko} — 알맞은 형태는?`, opts, a, say: r.text, why: prepWhy(lang, pr, fr, r) });
    }
  }
  return items;
}
