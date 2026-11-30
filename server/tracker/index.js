"use strict";
/*
 * The Confeine tracker. For each conference series that is due, it reads the
 * series' official pages and:
 *   - confirms the upcoming edition's dates (or flags a change for review)
 *   - looks for the next edition and proposes it for review
 * Then it schedules the next check: soon when something is expected to
 * change, rarely when everything is settled.
 */
const crypto = require("node:crypto");
const { fetchPage } = require("./fetcher");
const { readPage, extractEdition, extractDeadlines, editionLinks, nextYearUrls } = require("./extract");
const registry = require("../registry");
const browser = require("./browser");

const DAY = 864e5;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * DAY).toISOString().replace(/\.\d+Z$/, "Z");

function cityHints(db) {
  const out = {};
  for (const r of db.prepare("SELECT city, country FROM editions WHERE city IS NOT NULL AND country IS NOT NULL").all()) {
    const c = r.city.toLowerCase();
    if (c.length >= 4 && !/\d|university|centre|center|campus|valley/.test(c)) out[c] = r.country;
  }
  return out;
}

async function checkSeries(db, series, opts = {}) {
  const t = today();
  const editions = db.prepare("SELECT * FROM editions WHERE series_id = ? AND status != 'cancelled' ORDER BY start").all(series.id);
  const latest = editions[editions.length - 1];
  const upcoming = editions.find((e) => e.end >= t);
  const step = series.frequency === "biennial" ? 2 : 1;
  const thisYear = +t.slice(0, 4);
  const names = [series.acronym, series.name].filter(Boolean);
  // What earlier editions looked like: usual month and length.
  const ref = upcoming || latest;
  const expectFor = (year) => ref ? { month: +ref.start.slice(5, 7), days: Math.round((Date.parse(ref.end) - Date.parse(ref.start)) / DAY) + 1 } : null;
  // Known editions of other series hosted on the same sites must not be mistaken for this one.
  const hosts = new Set([series.website, ...editions.map((e) => e.link)].filter(Boolean).map((u) => { try { return new URL(u).hostname; } catch { return ""; } }));
  const exclude = db.prepare("SELECT e.start, e.end, e.link FROM editions e WHERE e.series_id != ? AND e.start >= ?").all(series.id, t)
    .filter((e) => { try { return hosts.has(new URL(e.link).hostname); } catch { return false; } }).map((e) => e.start + "|" + e.end);
  const cities = opts.cities || cityHints(db);
  const useBrowser = (opts.browser ?? process.env.TRACKER_BROWSER === "1") && browser.available();

  const targets = [];
  if (upcoming) targets.push({ kind: "verify", year: upcoming.year, edition: upcoming });
  if (latest) {
    const next = latest.year + step;
    if (next <= thisYear + 2 && !editions.some((e) => e.year === next)) targets.push({ kind: "discover", year: next });
  }
  // A series added without any edition (e.g. from a list of society meetings): look for this year's and next year's.
  if (!latest) for (const year of [thisYear, thisYear + 1]) targets.push({ kind: "discover", year, seedless: true });
  if (!targets.length) return { outcome: "nothing_to_check", pages: 0 };

  // Pages to read, most specific first.
  const pages = new Map();
  const log = [];
  async function load(url) {
    if (!url || pages.has(url) || pages.size >= (opts.maxPages || 6)) return pages.get(url) || null;
    const r = await fetchPage(url, opts.fetch || {});
    const entry = r.ok ? { url: r.url, page: readPage(r.html, r.url), hash: crypto.createHash("sha1").update(r.html).digest("hex") } : null;
    pages.set(url, entry);
    log.push({ url, status: r.status || null, ok: r.ok, reason: r.reason || null, hash: entry && entry.hash });
    return entry;
  }
  const results = [];
  for (const target of targets) {
    const urls = [];
    if (target.kind === "verify") urls.push(target.edition.link);
    else if (latest) urls.push(...nextYearUrls(latest.link, latest.year, target.year));
    urls.push(series.website);
    if (target.kind === "discover" && latest) urls.push(latest.link);
    let best = null;
    for (let i = 0; i < urls.length; i++) {
      const p = await load(urls[i]);
      if (!p) continue;
      const xopts = { names, cities, exclude, expect: expectFor(target.year) };
      let found = extractEdition(p.page, target.year, xopts);
      // The page loaded but showed no dates: it may build its content with JavaScript. Render it once.
      if (!found && useBrowser && !p.rendered) {
        p.rendered = true;
        const html = await browser.render(p.url);
        if (html) {
          p.page = readPage(html, p.url);
          log.push({ url: p.url, status: 200, ok: true, reason: "rendered", hash: crypto.createHash("sha1").update(html).digest("hex") });
          found = extractEdition(p.page, target.year, xopts);
        }
      }
      if (found && target.seedless && found.end < t) found = null; // last edition, already over
      if (found && (!best || found.confidence > best.confidence)) best = Object.assign(found, { url: p.url, deadlines: extractDeadlines(p.page, found.start) });
      // Follow links from the series site that point at the target year.
      if (target.kind === "discover" && (i === urls.length - 1 || urls[i] === series.website)) {
        for (const l of editionLinks(p.page, target.year, names)) if (!urls.includes(l)) urls.push(l);
      }
      if (best && best.confidence >= 0.85) break;
    }
    results.push({ target, best });
  }

  // Record what we saw.
  const insCheck = db.prepare("INSERT INTO tracker_checks (series_id, url, http_status, content_hash, outcome, detail) VALUES (?, ?, ?, ?, ?, ?)");
  const outcomes = [];
  const actions = [];
  for (const { target, best } of results) {
    if (target.kind === "verify") {
      const e = target.edition;
      if (!best || best.confidence < 0.45) { outcomes.push("unconfirmed"); continue; }
      // A single day inside the known dates (e.g. "opening day") agrees with them too.
      const inside = best.start === best.end && best.start >= e.start && best.start <= e.end;
      if ((best.start === e.start && best.end === e.end) || inside) {
        outcomes.push("confirmed");
        if (!opts.dryRun) db.prepare("UPDATE editions SET verified_at = ?, verified_source = ? WHERE id = ?").run(registry.now(), best.url, e.id);
        actions.push({ type: "confirmed", edition: e.id, url: best.url });
        // Submission dates on the official page fill an edition that has none (never overwrite).
        if (best.deadlines && best.deadlines.length && registry.parseJson(e.deadlines, []).length === 0) {
          if (!opts.dryRun) db.prepare("UPDATE editions SET deadlines = ? WHERE id = ?").run(JSON.stringify(best.deadlines), e.id);
          actions.push({ type: "deadlines", edition: e.id, deadlines: best.deadlines, url: best.url });
        }
      } else if (best.confidence >= 0.6) {
        outcomes.push("changed");
        actions.push({ type: "changed", edition: e.id, from: [e.start, e.end], to: [best.start, best.end], confidence: best.confidence, url: best.url });
        if (!opts.dryRun) propose(db, "changed_edition", series.id, e.id, best);
      } else outcomes.push("unclear");
    } else {
      if (!best || best.confidence < 0.6) { outcomes.push("next_not_found"); continue; }
      outcomes.push("new_edition");
      actions.push({ type: "new_edition", year: target.year, start: best.start, end: best.end, city: best.city, confidence: best.confidence, url: best.url, deadlines: best.deadlines });
      if (!opts.dryRun) {
        if (opts.autoApply && best.confidence >= opts.autoApply) {
          registry.saveEdition(db, series.id, { start: best.start, end: best.end, city: best.city, country: best.country, mode: best.mode,
            link: best.url, deadlines: best.deadlines || [], verified_source: best.url }, "tracker");
        } else propose(db, "new_edition", series.id, null, best);
      }
    }
  }
  const outcome = outcomes.join(",") || "no_result";
  const anyPage = log.some((l) => l.ok);
  if (!opts.dryRun) {
    for (const l of log) insCheck.run(series.id, l.url, l.status, l.hash, l.ok ? outcome : "fetch_failed:" + l.reason, JSON.stringify({ actions }));
    db.prepare("UPDATE series SET last_checked_at = ?, next_check_at = ?, check_failures = ? WHERE id = ?")
      .run(registry.now(), nextCheck(series, upcoming, outcomes, anyPage), anyPage ? 0 : series.check_failures + 1, series.id);
  }
  return { outcome, actions, pages: log };
}

function nextCheck(series, upcoming, outcomes, anyPage) {
  if (!anyPage) return addDays(Math.min(60, 3 * 2 ** series.check_failures));
  if (outcomes.includes("changed") || outcomes.includes("new_edition")) return addDays(7);
  if (upcoming) {
    const daysAway = (Date.parse(upcoming.start) - Date.now()) / DAY;
    if (daysAway < 60) return addDays(7);
    if (outcomes.includes("next_not_found")) return addDays(14);
    return addDays(30);
  }
  return addDays(14);
}

// One open proposal per edition/year; a newer finding replaces an older one.
function propose(db, kind, seriesId, editionId, best) {
  const proposal = { year: +best.start.slice(0, 4), start: best.start, end: best.end, city: best.city, country: best.country, mode: best.mode, link: best.url };
  if (best.deadlines && best.deadlines.length) proposal.deadlines = best.deadlines;
  const open = db.prepare("SELECT id, proposal FROM review_items WHERE status = 'pending' AND series_id = ? AND kind = ? AND COALESCE(edition_id,'') = ?")
    .all(seriesId, kind, editionId || "").find((r) => JSON.parse(r.proposal).year === proposal.year);
  const evidence = JSON.stringify(Object.assign({ url: best.url }, best.evidence));
  if (open) db.prepare("UPDATE review_items SET proposal = ?, evidence = ?, confidence = ?, created_at = ? WHERE id = ?")
    .run(JSON.stringify(proposal), evidence, best.confidence, registry.now(), open.id);
  else db.prepare("INSERT INTO review_items (kind, series_id, edition_id, proposal, evidence, confidence) VALUES (?, ?, ?, ?, ?, ?)")
    .run(kind, seriesId, editionId, JSON.stringify(proposal), evidence, best.confidence);
}

/*
 * Check every series that is due, several sites at a time.
 * opts: { limit, concurrency, dryRun, autoApply, keys, fetch }
 */
async function runDue(db, opts = {}) {
  const rows = opts.keys && opts.keys.length
    ? db.prepare(`SELECT * FROM series WHERE key IN (${opts.keys.map(() => "?").join(",")})`).all(...opts.keys)
    : db.prepare("SELECT * FROM series WHERE tracking = 1 AND (next_check_at IS NULL OR next_check_at <= ?) ORDER BY next_check_at IS NOT NULL, next_check_at LIMIT ?")
      .all(registry.now(), opts.limit || 30);
  const cities = cityHints(db);
  const results = [];
  let i = 0;
  async function worker() {
    while (i < rows.length) {
      const s = rows[i++];
      try { results.push(Object.assign({ series: s.key }, await checkSeries(db, s, Object.assign({ cities }, opts)))); }
      catch (e) { results.push({ series: s.key, outcome: "error", error: String(e && e.message || e) }); }
      if (opts.onResult) opts.onResult(results[results.length - 1]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency || 6, rows.length) }, worker));
  return results;
}

module.exports = { checkSeries, runDue, nextCheck };
