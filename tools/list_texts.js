// 사이트가 읽어 주는 모든 문구를 JSON으로 출력 (tools/gen_audio.py가 사용)
// 사용: node tools/list_texts.js > texts.json
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "js");
const src = ["data.js", "grammar.js", "sentences.js"].map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("\n");
const g = {};
new Function("g", src.replace(/^const (\w+) =/gm, "g.$1 =").replace(/\bACC\(/g, "g.ACC(").replace(/\b(GRAMMAR_RAW|SENTENCES_RAW|PROVERBS_RAW)\b/g, "g.$1"))(g);

const out = { ru: new Set(), uk: new Set() };
for (const lang of ["ru", "uk"]) {
  const add = (t) => { t = String(t).replace(/…/g, "").replace(/\s+/g, " ").trim(); if (t) out[lang].add(t); };
  for (const c of g.CATEGORIES) for (const w of c.words) add(w[lang]);
  for (const a of g.ALPHABET[lang]) { add(a.ex); add(a.nc); }
  for (const s of g.SENTENCES) add(s[lang]);
  for (const p of g.PROVERBS[lang]) add(p.text);
  for (const l of g.GRAMMAR) for (const b of l[lang].blocks) if (b.t === "ex") for (const [t] of b.items) add(t);
}
process.stdout.write(JSON.stringify({ ru: [...out.ru], uk: [...out.uk] }));
