"use strict";
/*
 * Read a conference web page and find when and where a given year's edition
 * takes place. Pure functions, no network: see fetcher.js for that.
 *
 * Dates are found by scanning the text before every mention of the target
 * year and parsing the run of month names and day numbers that ends there
 * ("July 30 – August 3, 2027", "30 July - 3 August 2027", "30-31 March 2027",
 * "2027-07-30"). Each candidate is scored by what surrounds it: conference
 * words and the series name count for it, deadline and registration words
 * count against it. The city is the best-placed known city name near the
 * winning date.
 */

const { CITIES } = require("./cities");

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const ENTITIES = { amp: "&", nbsp: " ", ndash: "–", mdash: "—", rsquo: "'", lsquo: "'", quot: '"', apos: "'", lt: "<", gt: ">", hellip: "…", middot: "·" };

function decode(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n ? String.fromCodePoint(n) : " "; }
    return ENTITIES[e.toLowerCase()] ?? " ";
  });
}

// Visible text of a page, one block per line, plus its title and links.
function readPage(html, baseUrl) {
  const title = decode(((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "").replace(/\s+/g, " ").trim());
  const metaDesc = decode(((/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']*)/i.exec(html) || [])[1] || ""));
  const links = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try { links.push({ url: new URL(decode(m[1]), baseUrl).toString(), text: decode(m[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() }); } catch { /* bad href */ }
  }
  const text = decode(html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/header|\/footer|\/title)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t ]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  return { title, metaDesc, text, links };
}

/* ---------------------------------------------------------------- dates */

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
function valid(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; }

// Parse a run like "30 July – 3 August" or "July 30 - August 3," into dates for `year`.
function parseRun(run, year) {
  const tokens = [];
  for (const m of run.toLowerCase().matchAll(new RegExp(MONTH_RE + "|\\d{1,2}(?:st|nd|rd|th)?", "g"))) {
    const t = m[0];
    if (/^\d/.test(t)) tokens.push({ day: parseInt(t, 10) });
    else tokens.push({ month: MONTHS[t.slice(0, 4)] || MONTHS[t.slice(0, 3)] });
  }
  if (!tokens.some((t) => t.month) || !tokens.some((t) => t.day)) return null;
  const dayFirst = tokens[0].day !== undefined;
  const dates = [];
  if (dayFirst) {
    // Each day belongs to the next month name: "30 July – 3 August", "30-31 March".
    let pending = [];
    for (const t of tokens) {
      if (t.day !== undefined) pending.push(t.day);
      else { for (const d of pending) dates.push([t.month, d]); pending = []; }
    }
  } else {
    let month = null;
    for (const t of tokens) { if (t.month) month = t.month; else if (month) dates.push([month, t.day]); }
  }
  const ok = dates.filter(([m, d]) => d >= 1 && d <= 31 && valid(year, m, d));
  if (!ok.length) return null;
  // Months that wrap (Dec 30 – Jan 2, 2027) put the earlier dates in the previous year.
  let y = year;
  const out = [];
  for (let i = ok.length - 1; i >= 0; i--) {
    if (i < ok.length - 1 && ok[i][0] > ok[i + 1][0]) y = year - 1;
    out.unshift(iso(y, ok[i][0], ok[i][1]));
  }
  out.sort();
  return { start: out[0], end: out[out.length - 1] };
}

const NEAR_RE_GOOD = /\b(conference|congress|meeting|symposium|summit|convention|assembly|annual|forum|workshop|will (?:be held|take place)|takes place|held in|venue|dates?)\b/i;
const NEAR_RE_BAD = /\b(deadline|due|submission|submit|abstracts?|registration|register|early[- ]bird|notification|camera[- ]ready|call for|proposals?|closes?|opens?|extended|award|nominations?|webinar|hotel|booking|refund|cancell?ation)\b/i;

function dayCount(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1; }

// All date ranges for `year` in the text, with a score each.
// Regexes that find the series' name on a page. Short acronyms ("ESC", "WA")
// must appear as whole words in their own capitals; long names in any case.
function nameMatchers(names) {
  const out = [];
  for (const raw of names || []) {
    const n = String(raw || "").replace(/\b(19|20)\d\d\b/g, "").replace(/\s+/g, " ").trim();
    if (n.length < 2) continue;
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    if (n.length <= 6 && n === n.toUpperCase()) out.push(new RegExp(`(^|[^A-Za-z])${esc}(?=[^A-Za-z]|$)`));
    else if (n.length >= 4) out.push(new RegExp(esc, "i"));
  }
  return out;
}
function monthGap(a, b) { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); }

function findDates(text, year, opts = {}) {
  const matchers = nameMatchers(opts.names);
  const lower = text.toLowerCase();
  const exclude = new Set(opts.exclude || []);
  const expect = opts.expect || null; // { month, days } from earlier editions
  const found = new Map();
  const add = (start, end, index, raw) => {
    if (!start || dayCount(start, end) > 21 || dayCount(start, end) < 1) return;
    if (exclude.has(start + "|" + end)) return; // a known edition of another series on the same site
    const before = lower.slice(Math.max(0, index - 160), index), after = lower.slice(index, index + 120);
    const near = before.slice(-70) + " " + after.slice(0, 50);
    let score = 1;
    if (NEAR_RE_GOOD.test(near)) score += 1.2;
    if (NEAR_RE_BAD.test(near)) score -= 2;
    const around = text.slice(Math.max(0, index - 250), index + 200);
    const named = matchers.some((re) => re.test(around));
    if (named) score += 1.5;
    const days = dayCount(start, end);
    if (days >= 2 && days <= 10) score += 1;
    if (expect) {
      const gap = monthGap(+start.slice(5, 7), expect.month);
      if (gap <= 1) score += 1; else if (gap >= 3) score -= 1.5;
      if (expect.days >= 2 && days === 1) score -= 1.5;
      if (expect.days && days > expect.days * 2 + 2) score -= 1.5;
    }
    if (index < 600) score += 0.8; // headline area
    const key = start + "|" + end;
    const prev = found.get(key);
    if (prev) { prev.count++; prev.score = Math.max(prev.score, score) + 0.4; }
    else found.set(key, { start, end, score, count: 1, index, named, raw: raw.trim().slice(0, 80) });
  };
  const y = String(year);
  // "…Month D – Month D, 2027" / "…D Month – D Month 2027"
  const runRe = new RegExp(`((?:(?:${MONTH_RE}\\.?|\\d{1,2}(?:st|nd|rd|th)?)[\\s,.]*(?:[-–—~]|to|until|and|&|through|thru)?[\\s,.]*){1,6})(?:,|\\s)*${y}\\b`, "gi");
  for (const m of text.matchAll(runRe)) {
    const r = parseRun(m[1], year);
    if (r) add(r.start, r.end, m.index, m[0]);
  }
  // ISO: 2027-07-30 (– 2027-08-03)
  const isoRe = new RegExp(`\\b(${y})-(\\d{2})-(\\d{2})(?:\\s*(?:[-–—~]|to)\\s*(${y})-(\\d{2})-(\\d{2}))?`, "g");
  for (const m of text.matchAll(isoRe)) {
    const s = valid(year, +m[2], +m[3]) ? iso(year, +m[2], +m[3]) : null;
    const e = m[4] && valid(year, +m[5], +m[6]) ? iso(year, +m[5], +m[6]) : s;
    add(s, e, m.index, m[0]);
  }
  // "2027 July 30 - August 3" / "2027年7月30日"
  const cjk = new RegExp(`${y}\\s*年\\s*(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日?(?:\\s*[-–—~至到]\\s*(?:(\\d{1,2})\\s*月\\s*)?(\\d{1,2})\\s*日?)?`, "g");
  for (const m of text.matchAll(cjk)) {
    const sm = +m[1], sd = +m[2], em = m[3] ? +m[3] : sm, ed = m[4] ? +m[4] : sd;
    if (valid(year, sm, sd) && valid(year, em, ed)) add(iso(year, sm, sd), iso(year, em, ed), m.index, m[0]);
  }
  return [...found.values()].sort((a, b) => b.score - a.score || a.index - b.index);
}

/* ---------------------------------------------------------------- place */

// Best known city near the given position (or anywhere on the page).
function findCity(text, index, extraCities) {
  const pool = Object.assign({}, CITIES, extraCities || {});
  const lower = text.toLowerCase();
  let best = null;
  for (const [name, country] of Object.entries(pool)) {
    if (name.length < 4) continue;
    const re = new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "g");
    let m;
    while ((m = re.exec(lower))) {
      const dist = index == null ? 1000 : Math.abs(m.index - index);
      const score = 3000 / (dist + 300) + (m.index < 600 ? 1 : 0);
      if (!best || score > best.score) best = { city: text.substr(m.index + m[1].length, name.length), country, score, index: m.index };
      if (re.lastIndex === m.index) re.lastIndex++;
    }
  }
  return best;
}

const ONLINE_RE = /\b(virtual|online)[- ](conference|event|meeting|congress)\b|\bfully online\b/i;
const HYBRID_RE = /\bhybrid\b|\bin[- ]person and (online|virtual)\b/i;

/*
 * Main entry: what does this page say about `year`?
 * Returns { start, end, city, country, mode, confidence, evidence } or null.
 */
function extractEdition(page, year, opts = {}) {
  const text = [page.title, page.metaDesc, page.text].filter(Boolean).join("\n");
  const dates = findDates(text, year, opts);
  if (!dates.length) return null;
  const top = dates[0];
  const second = dates[1];
  const place = findCity(text, top.index, opts.cities);
  const near = text.slice(Math.max(0, top.index - 200), top.index + 200);
  const mode = ONLINE_RE.test(near) ? "online" : HYBRID_RE.test(text) ? "hybrid" : "in-person";
  // Confidence: a clear winner, conference words, the series name, a city nearby.
  let c = 0.25 + Math.min(0.45, top.score * 0.09);
  if (!second || top.score - second.score >= 1) c += 0.15;
  if (place && Math.abs(place.index - top.index) < 400) c += 0.1;
  if (top.count > 1) c += 0.05;
  // Without the series' name near the date it may be another event on the same site.
  if (opts.names && opts.names.length && !top.named) c -= 0.2;
  return {
    start: top.start, end: top.end,
    city: place ? place.city : null, country: place ? place.country : null, mode,
    confidence: Math.max(0, Math.min(0.99, +c.toFixed(2))),
    evidence: { snippet: text.slice(Math.max(0, top.index - 80), top.index + 120).replace(/\s+/g, " ").trim(), alternatives: dates.slice(1, 4).map((d) => d.start + "→" + d.end) },
  };
}

/*
 * Submission dates written near the words that name them, e.g.
 * "Abstract submission deadline: 15 January 2027", "Call for papers opens 1 Sept 2026".
 * Returns [{ type: "abstract" | "paper" | "submission open", utc, note }]: one per type, the
 * latest one before the conference (an extended deadline is later than the first).
 */
const DEADLINE_WORDS = /(abstracts?|full[- ]papers?|papers?|manuscripts?|submissions?|proposals?|call for (?:papers|abstracts|proposals|submissions))[^.\n]{0,40}?(deadline|due|close[sd]?|closing|open(?:s|ing)?|until|by)\b|(deadline|due date|closing date)s?[^.\n]{0,25}?(abstracts?|papers?|submissions?|proposals?)/i;
const SKIP_WORDS = /\b(registration|register|early[- ]?bird|hotel|accommodation|visa|travel grant|scholarship|award|notification|acceptance|camera[- ]ready|final (?:paper|version)|author registration)\b/i;
const ONE_DATE = new RegExp(`(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\.?,?\\s+((?:19|20)\\d\\d))|(?:(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+((?:19|20)\\d\\d))|(?:((?:19|20)\\d\\d)-(\\d{2})-(\\d{2}))`, "gi");
function monthNum(t) { const k = t.toLowerCase(); return MONTHS[k.slice(0, 4)] || MONTHS[k.slice(0, 3)]; }

function extractDeadlines(page, start) {
  const text = [page.title, page.metaDesc, page.text].filter(Boolean).join("\n");
  const lines = text.split(/\n|(?<=[.;])\s+/);
  const earliest = new Date(Date.parse(start) - 550 * 864e5).toISOString().slice(0, 10);
  const best = {};
  const firstDate = (str, from) => {
    for (const m of str.matchAll(ONE_DATE)) {
      if (m.index < from) continue;
      const day = m[1] ? [+m[3], monthNum(m[2]), +m[1]] : m[4] ? [+m[6], monthNum(m[4]), +m[5]] : [+m[7], +m[8], +m[9]];
      if (valid(day[0], day[1], day[2])) return iso(day[0], day[1], day[2]);
    }
    return null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 300) continue;
    const label = DEADLINE_WORDS.exec(line);
    if (!label || SKIP_WORDS.test(line.slice(0, label.index + label[0].length + 20))) continue;
    const words = label[0].toLowerCase();
    const type = /\bopen/.test(words) ? "submission open" : /abstract/.test(words) ? "abstract" : "paper";
    // The date is on the same line, or in the next table cell when the label stands alone.
    let d = firstDate(line, Math.max(0, label.index - 40));
    if (!d && line.length < 80 && lines[i + 1] && lines[i + 1].length < 60) d = firstDate(lines[i + 1], 0);
    if (!d || d >= start || d < earliest) continue;
    const extended = /\b(extended|new deadline)\b/i.test(line);
    if (!best[type] || d > best[type].day || (extended && !best[type].extended)) best[type] = { day: d, extended };
  }
  // A date-only deadline means the end of that day Anywhere on Earth (UTC-12).
  return Object.entries(best).map(([type, v]) => ({ type, utc: new Date(Date.parse(v.day + "T23:59:59Z") + 12 * 3600e3).toISOString().replace(/\.\d+Z$/, "Z"), note: "" }))
    .sort((a, b) => a.utc.localeCompare(b.utc));
}

// Links on a page that probably lead to the given year's edition.
function editionLinks(page, year, seriesNames) {
  const yy = String(year).slice(2);
  const names = (seriesNames || []).map((n) => n.toLowerCase()).filter(Boolean);
  const out = [];
  for (const l of page.links) {
    const u = l.url.toLowerCase(), t = l.text.toLowerCase();
    if (!/^https?:/.test(u) || /\.(pdf|jpg|png|zip|docx?)(\?|$)/.test(u)) continue;
    let score = 0;
    if (u.includes(String(year)) || t.includes(String(year))) score += 3;
    else if (new RegExp(`[^0-9]${yy}([^0-9]|$)`).test(u.replace(/^https?:\/\/[^/]+/, "")) && names.some((n) => u.includes(n.replace(/[^a-z0-9]/g, "")))) score += 2;
    if (/meeting|congress|conference|annual|summit|symposium|convention|future/.test(u + " " + t)) score += 1;
    if (score >= 3) out.push({ url: l.url, score });
  }
  const seen = new Set();
  return out.sort((a, b) => b.score - a.score).filter((l) => !seen.has(l.url) && seen.add(l.url)).slice(0, 4).map((l) => l.url);
}

// "https://2026.aclweb.org/" → "https://2027.aclweb.org/"; "/ICCCN26/" → "/ICCCN27/".
function nextYearUrls(link, fromYear, toYear) {
  if (!link) return [];
  const out = new Set();
  const a = String(fromYear), b = String(toYear);
  if (link.includes(a)) out.add(link.split(a).join(b));
  const ya = a.slice(2), yb = b.slice(2);
  const re = new RegExp(`([A-Za-z_-])${ya}(?=[/._-]|$)`, "g");
  if (re.test(link)) out.add(link.replace(re, `$1${yb}`));
  out.delete(link);
  return [...out];
}

module.exports = { readPage, parseRun, findDates, findCity, extractEdition, extractDeadlines, editionLinks, nextYearUrls };
