"use strict";
/*
 * Research similarity between two scholars.
 *
 * Each scholar becomes a weighted bag of terms built from:
 *   - research topics imported from OpenAlex (strongest signal)
 *   - research interests they typed in
 *   - their field and sub-field
 *   - words from their publication titles
 * Two bags are compared with cosine similarity. Phrases (whole topics and
 * interests) are kept as terms so "computer vision" matches as one idea.
 */

const STOP = new Set(("a an the of for and or in on to with by from at as is are be via using use based towards toward " +
  "new novel approach approaches method methods study studies analysis framework model models system systems " +
  "paper research results data its their our we this that these those into over under between within without " +
  "how what why when which can do does not more less than vs versus case review survey part").split(" "));

function stem(w) {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

function tokens(text) {
  const out = [];
  const s = String(text || "").toLowerCase();
  for (const m of s.matchAll(/[a-z][a-z0-9-]{2,}/g)) {
    const w = stem(m[0]);
    if (!STOP.has(w) && !STOP.has(m[0])) out.push(w);
  }
  // Chinese: overlapping two-character pieces.
  for (const m of s.matchAll(/[一-鿿]+/g)) {
    const run = m[0];
    if (run.length === 1) out.push(run);
    for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}

function phrases(text) {
  return String(text || "").split(/[,，;；、\n|/]+/).map((x) => x.trim()).filter((x) => x.length >= 2 && x.length <= 60);
}

function parseTopics(raw) {
  try { const t = JSON.parse(raw || "[]"); return Array.isArray(t) ? t : []; } catch { return []; }
}

// Returns { weights: Map<term, number>, labels: Map<term, string> }
function profileTerms(user, pubs) {
  const weights = new Map(), labels = new Map();
  const add = (key, w, label) => {
    weights.set(key, (weights.get(key) || 0) + w);
    if (label && !labels.has(key)) labels.set(key, label);
  };
  for (const t of parseTopics(user.topics)) {
    const name = typeof t === "string" ? t : t.name;
    if (!name) continue;
    const strength = typeof t === "object" && t.share ? Math.max(0.4, Math.min(1, t.share * 4)) : 1;
    add("p:" + name.toLowerCase(), 4 * strength, name);
    for (const w of tokens(name)) add(w, 1 * strength);
  }
  for (const p of phrases(user.interests)) {
    add("p:" + p.toLowerCase(), 4, p);
    for (const w of tokens(p)) add(w, 1.2);
  }
  if (user.field) add("f:" + user.field, 1);
  if (user.sub) add("s:" + user.field + ":" + user.sub, 2.5);
  const titleWords = new Map();
  for (const pub of pubs || []) for (const w of tokens(pub.title)) titleWords.set(w, (titleWords.get(w) || 0) + 1);
  for (const [w, n] of titleWords) add(w, Math.min(2, 0.35 * n));
  return { weights, labels };
}

function compare(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (const v of a.weights.values()) na += v * v;
  for (const v of b.weights.values()) nb += v * v;
  if (!na || !nb) return { score: null, shared: [] };
  const shared = [];
  for (const [k, va] of a.weights) {
    const vb = b.weights.get(k);
    if (!vb) continue;
    dot += va * vb;
    if (k.startsWith("p:")) shared.push({ label: a.labels.get(k) || b.labels.get(k) || k.slice(2), w: va * vb });
  }
  const cos = dot / Math.sqrt(na * nb);
  shared.sort((x, y) => y.w - x.w);
  // Show as a percentage; the square root spreads typical cosine values (0.05–0.4) over a readable range.
  return { score: Math.round(100 * Math.sqrt(Math.min(1, cos))), shared: shared.slice(0, 5).map((s) => s.label) };
}

// True when a profile has enough to compare.
function hasSignal(t) { return t.weights.size >= 2; }

module.exports = { profileTerms, compare, hasSignal, parseTopics };
