"use strict";
/*
 * Bulk import of conferences from open datasets.
 *
 * Every adapter turns its source into "candidates" in one shape:
 *
 *   { source, sourceId, license, acronym, name, organizer, field, sub,
 *     start, end, city, country, mode, link, deadlines: [{type, utc, note}],
 *     confidence, evidence: { url, snippet } }
 *
 * Nothing is published directly. A candidate that belongs to a series we
 * already have becomes a "new_edition" review item; anything else becomes a
 * "new_series" review item. An admin approves them in the data center (one
 * by one or in bulk per source). Candidates we already have, that are
 * already waiting for review, that have ended, or whose organizer is on the
 * predatory blocklist are skipped and counted.
 */
const fs = require("node:fs");
const path = require("node:path");
const registry = require("../registry");
const { jaccard } = require("../tracker/discover");

const ROOT = path.join(__dirname, "..", "..");
const blocklist = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "blocklist.json"), "utf8"));
const build = () => JSON.parse(fs.readFileSync(path.join(ROOT, "data", "conferences.json"), "utf8"));

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);

function isBlocked(link, organizer, name) {
  let host = "";
  try { host = new URL(link).hostname.toLowerCase(); } catch { /* no link */ }
  if (blocklist.domains.some((d) => host === d || host.endsWith("." + d))) return true;
  const text = `${organizer || ""} ${name || ""}`.toLowerCase();
  return blocklist.organizers.some((o) => text.includes(o));
}

// Fields and countries the site knows; anything else is dropped or cleared.
let known = null;
function vocab() {
  if (!known) {
    const b = build();
    known = { subs: Object.fromEntries(b.fields.map((f) => [f.id, new Set(f.subs.map((s) => s.id))])), countries: new Set(Object.keys(b.countries)) };
  }
  return known;
}

// A candidate with everything the review queue and the site need, or a reason it can't be used.
function clean(c) {
  const v = vocab();
  if (!c.name || !String(c.name).trim()) return { skip: "invalid" };
  if (!v.subs[c.field]) return { skip: "invalid" };
  if (!DAY_RE.test(c.start || "")) return { skip: "invalid" };
  const end = DAY_RE.test(c.end || "") ? c.end : c.start;
  if (end < c.start || (Date.parse(end) - Date.parse(c.start)) / 864e5 > 30) return { skip: "invalid" };
  if (end < today()) return { skip: "past" };
  if (isBlocked(c.link, c.organizer, c.name)) return { skip: "blocked" };
  let link = null;
  try { const u = new URL(c.link); if (/^https?:$/.test(u.protocol) && u.hostname.includes(".")) link = u.href; } catch { /* none */ }
  const country = c.country && v.countries.has(String(c.country).toUpperCase()) ? String(c.country).toUpperCase() : null;
  const deadlines = (c.deadlines || []).filter((d) => d && /^\d{4}-\d{2}-\d{2}T/.test(d.utc || "") && d.utc.slice(0, 10) <= c.start)
    .map((d) => ({ type: d.type || "paper", utc: d.utc, note: d.note || "" })).sort((a, b) => a.utc.localeCompare(b.utc));
  return {
    cand: {
      source: c.source, sourceId: c.sourceId || null, license: c.license || null,
      acronym: String(c.acronym || "").trim().slice(0, 40), name: registry.seriesName(String(c.name).trim()).slice(0, 200),
      organizer: c.organizer ? String(c.organizer).slice(0, 160) : "", field: c.field, sub: c.sub && v.subs[c.field].has(c.sub) ? c.sub : "",
      year: +c.start.slice(0, 4), start: c.start, end, city: c.city ? String(c.city).slice(0, 80) : null, country,
      mode: ["in-person", "hybrid", "online"].includes(c.mode) ? c.mode : "in-person", link, deadlines,
      confidence: Math.max(0, Math.min(0.99, +(c.confidence || 0.5).toFixed(2))),
      evidence: Object.assign({ url: link }, c.evidence || {}),
    },
  };
}

const slug = registry.slug;
// Acronyms too short or too common to identify a series on their own.
const WEAK_ACRONYM = /^(.{0,2}|ic\w{0,2}|conf|workshop|school|meeting|symposium|congress)$/;

function loadState(db) {
  const series = db.prepare("SELECT id, acronym, name, field, website FROM series").all().map((s) => ({ ...s, ac: slug(s.acronym) }));
  const editions = db.prepare("SELECT id, series_id, year, start, end FROM editions WHERE status != 'cancelled'").all();
  const bySeries = new Map();
  for (const e of editions) { if (!bySeries.has(e.series_id)) bySeries.set(e.series_id, []); bySeries.get(e.series_id).push(e); }
  const pending = db.prepare("SELECT kind, series_id, proposal, evidence FROM review_items WHERE status = 'pending'").all()
    .map((r) => ({ kind: r.kind, series_id: r.series_id, p: registry.parseJson(r.proposal, {}), ev: registry.parseJson(r.evidence, {}) }));
  const rejected = new Set(db.prepare("SELECT evidence FROM review_items WHERE status = 'rejected'").all()
    .map((r) => registry.parseJson(r.evidence, {}).sourceId).filter(Boolean));
  return { series, bySeries, pending, rejected };
}

// The series a candidate belongs to, if we have it.
function matchSeries(state, c) {
  const ac = slug(c.acronym);
  let best = null, bestScore = 0;
  for (const s of state.series) {
    const sim = jaccard(c.name, s.name);
    let score = 0;
    if (ac && ac === s.ac && !WEAK_ACRONYM.test(ac)) score = s.field === c.field || sim >= 0.3 ? 1 : 0;
    if (sim >= 0.7) score = Math.max(score, sim);
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best;
}

function samePending(state, c, seriesId) {
  return state.pending.some((r) => {
    if (c.sourceId && r.ev.sourceId === c.sourceId) return true;
    if (seriesId) return r.series_id === seriesId && r.p.year === c.year;
    return r.kind === "new_series" && Math.abs(Date.parse(r.p.start) - Date.parse(c.start)) <= 864e5 &&
      ((slug(r.p.acronym) && slug(r.p.acronym) === slug(c.acronym)) || jaccard(r.p.name, c.name) >= 0.6);
  });
}

/*
 * Put candidates in the review queue. Returns counts and, per candidate,
 * what happened (for --dry-run reports).
 */
function importCandidates(db, candidates, opts = {}) {
  registry.ensure(db);
  const state = loadState(db);
  const counts = { candidates: candidates.length, new_series: 0, new_edition: 0, existing: 0, pending: 0, rejected_before: 0, past: 0, blocked: 0, invalid: 0 };
  const byField = {};
  const results = [];
  const ins = db.prepare("INSERT INTO review_items (kind, series_id, proposal, evidence, confidence) VALUES (?, ?, ?, ?, ?)");
  const run = () => {
    for (const raw of candidates) {
      const { cand: c, skip } = clean(raw);
      if (skip) { counts[skip]++; results.push({ outcome: skip, name: raw.name }); continue; }
      if (c.sourceId && state.rejected.has(c.sourceId)) { counts.rejected_before++; results.push({ outcome: "rejected_before", name: c.name }); continue; }
      const s = matchSeries(state, c);
      if (s) {
        const eds = state.bySeries.get(s.id) || [];
        // Same year, or overlapping dates (a meeting that moved into the next year).
        if (eds.some((e) => e.year === c.year || (e.start <= c.end && e.end >= c.start))) { counts.existing++; results.push({ outcome: "existing", name: c.name, series: s.acronym }); continue; }
      }
      if (samePending(state, c, s && s.id)) { counts.pending++; results.push({ outcome: "pending", name: c.name }); continue; }
      const kind = s ? "new_edition" : "new_series";
      const proposal = { acronym: c.acronym, name: c.name, organizer: c.organizer, field: c.field, sub: c.sub, year: c.year, start: c.start, end: c.end,
        city: c.city, country: c.country, mode: c.mode, link: c.link, deadlines: c.deadlines, source: c.source };
      const evidence = Object.assign({}, c.evidence, { source: c.source, sourceId: c.sourceId, license: c.license, importedAt: registry.now() });
      if (!opts.dryRun) ins.run(kind, s ? s.id : null, JSON.stringify(proposal), JSON.stringify(evidence), c.confidence);
      state.pending.push({ kind, series_id: s ? s.id : null, p: proposal, ev: evidence });
      counts[kind]++;
      const f = (byField[c.field] = byField[c.field] || { new_series: 0, new_edition: 0, with_deadlines: 0 });
      f[kind]++;
      if (c.deadlines.length) f.with_deadlines++;
      results.push({ outcome: kind, name: c.name, acronym: c.acronym, start: c.start, city: c.city, country: c.country, field: c.field, sub: c.sub, confidence: c.confidence, series: s && s.acronym });
    }
  };
  if (opts.dryRun) run();
  else {
    db.exec("BEGIN");
    try { run(); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return { counts, byField, results };
}

/*
 * Conference series without dates (a learned society's flagship meeting):
 * added to the registry for the tracker to follow. They are not shown on the
 * site until the tracker finds an edition and an admin approves it.
 */
function importSeries(db, list, opts = {}) {
  registry.ensure(db);
  const state = loadState(db);
  const hosts = new Set(state.series.map((s) => { try { return new URL(s.website).hostname.replace(/^www\./, "") + new URL(s.website).pathname.replace(/\/$/, ""); } catch { return ""; } }).filter(Boolean));
  const v = vocab();
  const counts = { listed: list.length, added: 0, existing: 0, blocked: 0, invalid: 0 };
  const byField = {};
  const results = [];
  for (const x of list) {
    let site = null;
    try { const u = new URL(x.website); if (/^https?:$/.test(u.protocol)) site = u; } catch { /* invalid */ }
    if (!x.acronym || !x.name || !site || !v.subs[x.field]) { counts.invalid++; results.push({ outcome: "invalid", acronym: x.acronym }); continue; }
    if (isBlocked(site.href, x.organizer, x.name)) { counts.blocked++; results.push({ outcome: "blocked", acronym: x.acronym }); continue; }
    const hostKey = site.hostname.replace(/^www\./, "") + site.pathname.replace(/\/$/, "");
    if (matchSeries(state, { acronym: x.acronym, name: x.name, field: x.field }) || hosts.has(hostKey)) {
      counts.existing++; results.push({ outcome: "existing", acronym: x.acronym }); continue;
    }
    if (!opts.dryRun) {
      const id = registry.createSeries(db, { acronym: x.acronym, name: x.name, organizer: x.organizer || "", website: site.href, field: x.field,
        sub: x.sub && v.subs[x.field].has(x.sub) ? x.sub : "", tags: [], frequency: ["annual", "biennial", "irregular"].includes(x.frequency) ? x.frequency : "annual",
        tier: "major", origin: "import:" + (opts.source || "series") });
      // Due for the tracker now, but unlocked: a later build or admin edit may still fill it in.
      db.prepare("UPDATE series SET locked = 0, next_check_at = ? WHERE id = ?").run(registry.now(), id);
    }
    state.series.push({ id: -1, acronym: x.acronym, name: x.name, field: x.field, website: site.href, ac: slug(x.acronym) });
    hosts.add(hostKey);
    counts.added++;
    byField[x.field] = (byField[x.field] || 0) + 1;
    results.push({ outcome: "added", acronym: x.acronym, field: x.field });
  }
  return { counts, byField, results };
}

module.exports = { importCandidates, importSeries, clean, matchSeries, isBlocked };
