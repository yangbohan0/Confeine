#!/usr/bin/env node
/* Interface translations.
   The code writes every string as L("中文", "English") (or CN.Lp(n, "中文 {n}", "{n} thing", "{n} things")).
   Other languages live in assets/i18n/<code>.json as { "strings": { "<English>": "<translation>" } }.

   node scripts/i18n.js extract   write data/i18n/source.json: every English string with its Chinese and the files it is in
   node scripts/i18n.js check     coverage per language, missing strings, {placeholders} that do not match
   node scripts/i18n.js missing de  print the strings German still lacks (JSON, for a translator)
   node scripts/i18n.js prune     drop strings the code no longer uses from every catalogue

   Admin pages stay in Chinese/English; the enterprise and paid-consultation pages are hidden and not
   translated yet (they fall back to English), and Terms/Privacy are shown in English with a note. */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ASSETS = path.join(ROOT, "assets");
const OUT_DIR = path.join(ASSETS, "i18n");
const SKIP = /^(admin|consult|industry|legal|qrcode)/;
const CJK = /[㐀-鿿豈-﫿　-〿＀-￯]/;

const S = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`;
const PAIR = new RegExp(`(${S})\\s*,\\s*(${S})(?!\\s*:)`, "g"); // not an object key: { zh: "中文", "zh-Hant": … }
const PLURAL = new RegExp(`\\bLp\\([^,()]*(?:\\([^()]*\\))?[^,()]*,\\s*(${S})\\s*,\\s*(${S})\\s*,\\s*(${S})\\s*\\)`, "g");
const lit = (s) => JSON.parse(s[0] === "'" ? '"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"' : s);

function sourceFiles() {
  return fs.readdirSync(ASSETS).filter((f) => f.endsWith(".js") && !SKIP.test(f)).sort();
}

function extract() {
  const map = new Map();
  const add = (en, zh, file) => {
    if (!/[A-Za-z]/.test(en) || CJK.test(en)) return;
    const e = map.get(en) || { zh, files: new Set() };
    e.files.add(file);
    map.set(en, e);
  };
  for (const f of sourceFiles()) {
    // Comments mention examples such as L("中文", "English"); drop whole-line comments and /* … */ blocks.
    const src = fs.readFileSync(path.join(ASSETS, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    let m;
    PAIR.lastIndex = 0;
    while ((m = PAIR.exec(src))) {
      const a = lit(m[1]), b = lit(m[2]);
      if (CJK.test(a)) add(b, a, f);
      PAIR.lastIndex = m.index + m[1].length; // pairs can overlap: L("a", "b"), "c"
    }
    PLURAL.lastIndex = 0;
    while ((m = PLURAL.exec(src))) { add(lit(m[2]), lit(m[1]), f); add(lit(m[3]), lit(m[1]), f); }
  }
  // Data shown in the interface: research fields and continents (countries come from the browser, Intl.DisplayNames).
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "conferences.json"), "utf8"));
  for (const fl of data.fields || []) { add(fl.en, fl.zh, "data:fields"); for (const s of fl.subs || []) add(s.en, s.zh, "data:fields"); }
  for (const c of Object.values(data.continents || {})) add(c.en, c.zh, "data:continents");
  return map;
}

const holes = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(" ");

function catalogues() {
  if (!fs.existsSync(OUT_DIR)) return [];
  return fs.readdirSync(OUT_DIR).filter((f) => f.endsWith(".json")).map((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(OUT_DIR, f), "utf8"));
    return { code: f.replace(/\.json$/, ""), file: path.join(OUT_DIR, f), json: j, strings: j.strings || {} };
  });
}

function check(map) {
  const problems = [];
  for (const c of catalogues()) {
    let have = 0;
    for (const en of map.keys()) if (c.strings[en]) have++;
    for (const [en, t] of Object.entries(c.strings)) {
      if (holes(en) !== holes(t)) problems.push(`${c.code}: placeholders differ in ${JSON.stringify(en)} → ${JSON.stringify(t)}`);
    }
    const unused = Object.keys(c.strings).filter((en) => !map.has(en)).length;
    console.log(`${c.code.padEnd(8)} ${have}/${map.size} (${Math.round((have / map.size) * 100)}%)${unused ? `, ${unused} unused` : ""}`);
  }
  return problems;
}

module.exports = { extract, catalogues, holes };

if (require.main === module) {
  const cmd = process.argv[2] || "check";
  const map = extract();
  if (cmd === "extract") {
    const out = {};
    for (const [en, e] of [...map].sort((a, b) => a[0].localeCompare(b[0]))) out[en] = { zh: e.zh, files: [...e.files] };
    fs.mkdirSync(path.join(ROOT, "data", "i18n"), { recursive: true });
    fs.writeFileSync(path.join(ROOT, "data", "i18n", "source.json"), JSON.stringify(out, null, 1) + "\n");
    console.log(`${map.size} strings → data/i18n/source.json`);
  } else if (cmd === "missing") {
    const c = catalogues().find((x) => x.code === process.argv[3]);
    const out = {};
    for (const [en, e] of map) if (!c || !c.strings[en]) out[en] = e.zh;
    console.log(JSON.stringify(out, null, 1));
  } else if (cmd === "prune") {
    for (const c of catalogues()) {
      for (const en of Object.keys(c.strings)) if (!map.has(en)) delete c.strings[en];
      fs.writeFileSync(c.file, JSON.stringify(c.json, null, 1) + "\n");
    }
  } else {
    console.log(`${map.size} interface strings`);
    const p = check(map);
    p.forEach((x) => console.log("  " + x));
    if (p.length) process.exitCode = 1;
  }
}
