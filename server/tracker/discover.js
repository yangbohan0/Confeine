"use strict";
/*
 * Discovery: read pages that list many meetings (a society's meetings
 * calendar, a university's events page) and propose conferences we don't
 * have yet as new series, for an admin to review.
 */
const { fetchPage } = require("./fetcher");
const { readPage, findDates, findCity } = require("./extract");
const registry = require("../registry");

const EVENT_WORDS = /\b(conference|congress|meeting|symposium|summit|convention|assembly|colloquium|workshop|forum|expo|annual meeting|world congress)\b/i;
const NOT_EVENT = /\b(webinar|deadline|registration|register|call for|abstracts?|award|newsletter|journal|issue|press release|job|vacanc|elections?|board|committee meeting|membership|hotel|book by|rates?|reserv|room block|sponsor|exhibit(or|ion)? (booth|space)|tickets?|early[- ]bird|submit|submissions?|due|courses?|pre-?meeting|members'? events|tutorials? and)\b/i;
// "Annual Meeting 2028", "World Congress": too generic to be a new series (the tracker follows known series).
const GENERIC = /^(the )?(annual|general|world|international|joint|spring|fall|autumn|summer|winter)?\s*(annual )?(meeting|congress|conference|symposium|convention|assembly|summit)( of members)?$/i;
const VENUE = /\b(convention|exhibition|conference|congress|events?) (centre|center|hall)\b|\b(hotel|resort|campus|auditorium)\b/i;
// Links on a society's site that lead to its list of meetings.
const CALENDAR_LINK = /\b(events?|meetings?|conferences?|calendar|congress(es)?|symposi(a|um)|upcoming|future (meetings|events)|annual meeting)\b/i;
const DAY = 864e5;
const PROSE = /\b(we|our|you|join|invites?|returns?|look forward|save the date|will (be held|gather|take place)|was held|announce|proud|following|ahead of)\b/i;

const norm = (s) => String(s || "").toLowerCase().replace(/\b(19|20)\d\d\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const words = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2 && !["the", "and", "for", "annual", "international", "conference", "meeting", "congress", "symposium", "society"].includes(w)));
function jaccard(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  for (const w of A) if (B.has(w)) n++;
  return n / (A.size + B.size - n);
}

function guessAcronym(text) {
  const paren = /\(([A-Z][A-Za-z0-9&-]{1,11})(?:\s*['’]?\d{2,4})?\)/.exec(text);
  if (paren) return paren[1];
  const tagged = /\b([A-Z][A-Z0-9&-]{1,10})\s*['’]?(?:20)?\d{2}\b/.exec(text);
  if (tagged && !/^(AND|THE|FOR|OF)$/.test(tagged[1])) return tagged[1];
  const caps = text.replace(/\(.*?\)/g, "").split(/\s+/).filter((w) => /^[A-Z][a-z]/.test(w) && !/^(The|And|For|Of|On|In|At|To)$/.test(w));
  return caps.length >= 2 ? caps.map((w) => w[0]).join("").slice(0, 8) : "";
}

function cleanName(line, raw) {
  let n = line;
  if (raw) n = n.replace(raw.replace(/\s*\d{4}\s*$/, ""), " ");
  n = n.replace(/https?:\/\/\S+/g, " ").replace(/\b\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/g, " ").replace(/^[\s•·\-–—*>|:!#a-z]{0,3}(?=[A-Z0-9])/, "").replace(/^[\s•·\-–—*>|:!#]+/, "").replace(/[\s•·\-–—|:,]+$/, "").replace(/\s{2,}/g, " ").trim();
  return n.length > 160 ? n.slice(0, 157).replace(/\s\S*$/, "") + "…" : n;
}

/*
 * Conference-like entries on a page: [{ name, acronym, start, end, city, country, link, confidence, snippet }]
 */
function findEvents(page, opts = {}) {
  const lines = page.text.split("\n").map((l) => l.trim()).filter(Boolean);
  const thisYear = new Date().getUTCFullYear();
  const years = [thisYear, thisYear + 1, thisYear + 2];
  const today = new Date().toISOString().slice(0, 10);
  const out = new Map();
  for (let i = 0; i < lines.length; i++) {
    const windowLines = lines.slice(Math.max(0, i - 1), i + 2);
    const win = windowLines.join(" · ").slice(0, 400);
    if (!EVENT_WORDS.test(win) && !/\b[A-Z]{2,}[ -]?['’]?(20)?\d{2}\b/.test(win)) continue;
    for (const y of years) {
      if (!lines[i].includes(String(y))) continue;
      const dates = findDates(lines[i], y, {});
      const d = dates[0];
      if (!d || d.score < 0 || d.end < today) continue;
      const days = (Date.parse(d.end) - Date.parse(d.start)) / DAY + 1;
      if (days > 14) continue;
      // The event's name: this line, or the line above when this one is only a date.
      // The event's name: this line, or the line above when this one only has the date and place.
      const looksLikeName = (n) => n.length >= 8 && !NOT_EVENT.test(n) && (EVENT_WORDS.test(n) || /\b[A-Z]{2,}/.test(n));
      let nameLine = [cleanName(lines[i], d.raw), i > 0 ? cleanName(lines[i - 1]) : ""].find(looksLikeName);
      if (!nameLine) continue;
      const core = nameLine.replace(/\b(19|20)\d\d\b/g, "").replace(/[^A-Za-z ]+/g, " ").replace(/\s+/g, " ").trim();
      if (GENERIC.test(core)) continue;
      // A venue line ("Hong Kong Convention and Exhibition Centre") is not an event name.
      if (VENUE.test(nameLine) && !EVENT_WORDS.test(nameLine.replace(VENUE, " "))) continue;
      const place = findCity(win, null, opts.cities);
      const acronym = guessAcronym(nameLine);
      const link = (page.links.find((l) => l.text && l.text.length >= 4 && (nameLine.includes(l.text) || (acronym && l.text.includes(acronym)))) || {}).url || null;
      let conf = 0.45;
      if (PROSE.test(nameLine) || nameLine.length > 90) conf -= 0.15; // a sentence, not a title: the name needs editing
      if (EVENT_WORDS.test(nameLine)) conf += 0.15;
      if (place) conf += 0.1;
      if (link) conf += 0.1;
      if (acronym && acronym.length >= 3) conf += 0.05;
      const key = d.start + "|" + norm(nameLine).slice(0, 40);
      if (!out.has(key)) out.set(key, { name: nameLine, acronym, start: d.start, end: d.end, city: place && place.city, country: place && place.country,
        link, confidence: +Math.min(0.95, conf).toFixed(2), snippet: win.slice(0, 240) });
    }
  }
  return [...out.values()];
}

// The same meeting often appears several times on a page (a heading, an announcement sentence, a card).
// Entries with the same dates and city are one event; keep the name that reads most like a title.
function titleScore(e) {
  return (PROSE.test(e.name) ? -3 : 0) + (EVENT_WORDS.test(e.name) ? 2 : 0) + (e.acronym && e.acronym.length >= 3 ? 1 : 0) - e.name.length / 60 + (e.link ? 0.5 : 0);
}
function mergeSame(events) {
  const groups = [];
  for (const e of events) {
    const g = groups.find((x) => x[0].start === e.start && x[0].end === e.end &&
      (!x[0].city || !e.city || x[0].city.toLowerCase() === e.city.toLowerCase() || jaccard(x[0].name, e.name) >= 0.3));
    if (g) g.push(e); else groups.push([e]);
  }
  return groups.map((g) => {
    const best = g.slice().sort((a, b) => titleScore(b) - titleScore(a))[0];
    return Object.assign({}, best, { city: best.city || (g.find((x) => x.city) || {}).city || null, country: best.country || (g.find((x) => x.country) || {}).country || null,
      link: best.link || (g.find((x) => x.link) || {}).link || null });
  });
}

// Is this candidate a conference we already have?
function isKnown(db, cand, cache) {
  if (!cache.series) {
    cache.series = db.prepare("SELECT id, acronym, name FROM series").all().map((s) => ({ id: s.id, ac: registry.slug(s.acronym), name: s.name }));
    cache.editions = db.prepare("SELECT start, city, series_id FROM editions").all();
  }
  const ac = registry.slug(cand.acronym);
  for (const s of cache.series) {
    if (ac && ac.length >= 3 && s.ac === ac) return true;
    if (jaccard(cand.name, s.name) >= 0.6) return true;
  }
  return cache.editions.some((e) => e.start === cand.start && (!cand.city || !e.city || e.city.toLowerCase() === String(cand.city).toLowerCase()));
}

function proposeSeries(db, source, cand) {
  const proposal = { acronym: cand.acronym || "", name: cand.name, organizer: source.name || "", field: source.field || "", sub: source.sub || "",
    year: +cand.start.slice(0, 4), start: cand.start, end: cand.end, city: cand.city || null, country: cand.country || null, mode: "in-person",
    link: cand.link || source.url };
  const open = db.prepare("SELECT id, proposal FROM review_items WHERE kind = 'new_series' AND status != 'approved'").all()
    .some((r) => { const p = registry.parseJson(r.proposal, {}); return p.start === proposal.start && (jaccard(p.name, proposal.name) >= 0.6 || (p.end === proposal.end && p.city && p.city === proposal.city)); });
  if (open) return false;
  db.prepare("INSERT INTO review_items (kind, proposal, evidence, confidence) VALUES ('new_series', ?, ?, ?)")
    .run(JSON.stringify(proposal), JSON.stringify({ url: source.url, snippet: cand.snippet }), cand.confidence);
  return true;
}

function calendarLinks(page, baseUrl) {
  let host = "";
  try { host = new URL(baseUrl).hostname.replace(/^www\./, ""); } catch { return []; }
  const seen = new Set([baseUrl.replace(/\/$/, "")]);
  const out = [];
  for (const l of page.links) {
    let u;
    try { u = new URL(l.url); } catch { continue; }
    if (u.hostname.replace(/^www\./, "") !== host || /\.(pdf|jpe?g|png|docx?)$/i.test(u.pathname)) continue;
    const key = (u.origin + u.pathname).replace(/\/$/, "");
    if (seen.has(key)) continue;
    const label = l.text + " " + u.pathname.replace(/[-_/]/g, " ");
    if (!CALENDAR_LINK.test(label) || /\b(past|archive|previous|news|blog|login|member)\b/i.test(label)) continue;
    seen.add(key);
    out.push({ url: u.origin + u.pathname, score: (/calendar|upcoming|future/i.test(label) ? 2 : 1) + (/events?|meetings?/i.test(u.pathname) ? 1 : 0) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.url);
}

async function checkSource(db, source, opts = {}) {
  const r = await fetchPage(source.url, opts.fetch || {});
  const next = new Date(Date.now() + (r.ok ? 7 : 14) * DAY).toISOString().replace(/\.\d+Z$/, "Z");
  if (!r.ok) {
    if (!opts.dryRun) db.prepare("UPDATE sources SET last_checked_at = ?, next_check_at = ?, last_outcome = ? WHERE id = ?").run(registry.now(), next, "fetch_failed:" + r.reason, source.id);
    return { url: source.url, ok: false, reason: r.reason, found: [], proposed: 0 };
  }
  // The page itself, plus up to three of its "events / meetings / calendar" pages.
  const first = readPage(r.html, r.url);
  let events = findEvents(first, opts);
  for (const u of calendarLinks(first, r.url)) {
    const sub = await fetchPage(u, opts.fetch || {});
    if (sub.ok) events = events.concat(findEvents(readPage(sub.html, sub.url), opts).map((e) => Object.assign(e, { link: e.link || sub.url })));
  }
  events = mergeSame(events);
  // News about the series this site belongs to is the tracker's job, not a new series.
  const own = db.prepare("SELECT acronym, name FROM series WHERE website = ?").all(source.url);
  events = events.filter((e) => !own.some((o) => (o.acronym.length >= 3 && new RegExp("(^|[^A-Za-z])" + o.acronym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=[^A-Za-z]|$)").test(e.name)) || jaccard(e.name, o.name) >= 0.4));
  const cache = {};
  const fresh = events.filter((e) => !isKnown(db, e, cache));
  let proposed = 0;
  if (!opts.dryRun) {
    for (const e of fresh) if (proposeSeries(db, source, e)) proposed++;
    db.prepare("UPDATE sources SET last_checked_at = ?, next_check_at = ?, last_outcome = ?, found_total = found_total + ? WHERE id = ?")
      .run(registry.now(), next, `events:${events.length},new:${fresh.length}`, proposed, source.id);
  }
  return { url: source.url, ok: true, events: events.length, found: fresh, proposed };
}

async function runSources(db, opts = {}) {
  const rows = opts.ids ? db.prepare(`SELECT * FROM sources WHERE id IN (${opts.ids.map(() => "?").join(",")})`).all(...opts.ids)
    : db.prepare("SELECT * FROM sources WHERE active = 1 AND (next_check_at IS NULL OR next_check_at <= ?) ORDER BY next_check_at IS NOT NULL, next_check_at LIMIT ?")
      .all(registry.now(), opts.limit || 20);
  const out = [];
  let i = 0;
  async function worker() {
    while (i < rows.length) {
      const s = rows[i++];
      try { out.push(await checkSource(db, s, opts)); } catch (e) { out.push({ url: s.url, ok: false, reason: String(e.message || e), found: [] }); }
      if (opts.onResult) opts.onResult(out[out.length - 1]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency || 6, rows.length) }, worker));
  return out;
}

// First run: start from the websites of the societies we already track.
function seedSources(db) {
  if (db.prepare("SELECT COUNT(*) n FROM sources").get().n) return 0;
  const rows = db.prepare("SELECT website, organizer, field, sub FROM series WHERE website != '' AND origin IN ('curated', 'manual', 'submission') ORDER BY id").all();
  const ins = db.prepare("INSERT OR IGNORE INTO sources (url, name, field, sub) VALUES (?, ?, ?, ?)");
  let n = 0;
  for (const r of rows) n += Number(ins.run(r.website, r.organizer || "", r.field, r.sub || "").changes);
  return n;
}

module.exports = { findEvents, isKnown, checkSource, runSources, seedSources, guessAcronym, jaccard };
