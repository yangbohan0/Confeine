"use strict";
/*
 * Conference search on the server. The browser asks for one page of results
 * at a time, with counts for the filters, instead of downloading the whole
 * database. Filtering mirrors what the site offers: text, country, field,
 * status, ranking, open for papers, month; sorting by date, popularity,
 * distance, deadline or attendee prestige.
 */

const PAGE_SIZE = 24;
const DAY = 864e5;

function today() { return new Date().toISOString().slice(0, 10); }
function dayDiff(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / DAY); }

// Searchable text and the fields every query needs, computed once per registry version.
function buildIndex(confs, meta) {
  const fieldNames = {}, subNames = {};
  for (const f of meta.fields) {
    fieldNames[f.id] = f.zh + " " + f.en;
    for (const s of f.subs) subNames[f.id + ":" + s.id] = s.zh + " " + s.en;
  }
  return confs.map((c) => {
    const country = c.country && meta.countries[c.country];
    return Object.assign({}, c, {
      _hay: [c.acronym, c.name, c.organizer, c.city, c.placeText, c.year, country && country.zh, country && country.en,
        fieldNames[c.field], subNames[c.field + ":" + c.sub], (c.tags || []).join(" ")].filter(Boolean).join(" ").toLowerCase(),
      _month: c.start.slice(0, 7),
      _deadlines: (c.deadlines || []).map((d) => Date.parse(d.utc)).filter((n) => !isNaN(n)).sort((a, b) => a - b),
    });
  });
}

function statusOf(c, t) { return c.end < t ? "past" : c.start > t ? "upcoming" : "live"; }
function nextDeadline(c, nowMs) { return c._deadlines.find((d) => d >= nowMs) || null; }

function makeMatcher(p, ctx) {
  const words = (p.q || "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const [field, sub] = (p.field || "").split(":");
  const [rankKey, rankVal] = (p.rank || "").split(":");
  return function matches(c, skip) {
    const st = statusOf(c, ctx.today);
    if (skip !== "status") {
      if (p.status === "active" && st === "past") return false;
      if (p.status === "live" && st !== "live") return false;
      if (p.status === "upcoming" && st !== "upcoming") return false;
      if (p.status === "week" && !(st === "live" || (st === "upcoming" && dayDiff(ctx.today, c.start) <= 7))) return false;
      if (p.status === "popular" && !((ctx.stats[c.id] || {}).going)) return false;
    }
    if (skip !== "country" && p.country && (p.country === "_none" ? c.country : c.country !== p.country)) return false;
    if (skip !== "field" && field && (c.field !== field || (sub && c.sub !== sub))) return false;
    if (skip !== "rank" && rankKey && (!c.rank || c.rank[rankKey] !== rankVal)) return false;
    if (skip !== "open" && p.open && !nextDeadline(c, ctx.nowMs)) return false;
    if (skip !== "month" && p.month && c._month !== p.month) return false;
    for (const w of words) if (!c._hay.includes(w)) return false;
    return true;
  };
}

function count(list, key) {
  const out = {};
  for (const c of list) for (const k of [].concat(key(c))) if (k != null) out[k] = (out[k] || 0) + 1;
  return out;
}

function distanceRank(c, here, countries) {
  if (!here || !c.country) return 3;
  if (c.country === here) return 0;
  const a = countries[c.country], b = countries[here];
  return a && b && a.continent === b.continent ? 1 : 2;
}

// Public shape of one conference, with its social numbers.
function publicConf(c, stats) {
  const out = {};
  for (const k of Object.keys(c)) if (k[0] !== "_") out[k] = c[k];
  out.stats = stats[c.id] || null;
  return out;
}

/*
 * search(index, params, ctx) → { total, page, pages, items, facets, locked }
 * ctx: { stats, countries, signedIn, anonPageLimit }
 */
function search(index, params, ctx) {
  const p = {
    q: String(params.q || "").slice(0, 100), country: params.country || "", field: params.field || "", rank: params.rank || "",
    status: params.status || "active", open: params.open === "1" || params.open === true, month: params.month || "",
    sort: params.sort || "date", loc: params.loc || "",
  };
  const c2 = Object.assign({ today: today(), nowMs: Date.now() }, ctx);
  const m = makeMatcher(p, c2);
  const list = index.filter((c) => m(c));
  const facets = {
    country: count(index.filter((c) => m(c, "country")), (c) => c.country || "_none"),
    field: count(index.filter((c) => m(c, "field")), (c) => [c.field, c.sub ? c.field + ":" + c.sub : null]),
    rank: count(index.filter((c) => m(c, "rank")), (c) => Object.keys(c.rank || {}).map((k) => k + ":" + c.rank[k])),
    month: count(index.filter((c) => m(c, "month")), (c) => c._month),
  };
  const st = c2.stats;
  const byDate = (a, b) => a.start.localeCompare(b.start) || a.acronym.localeCompare(b.acronym);
  if (p.sort === "deadline") list.sort((a, b) => (nextDeadline(a, c2.nowMs) || Infinity) - (nextDeadline(b, c2.nowMs) || Infinity) || byDate(a, b));
  else if (p.sort === "hot") list.sort((a, b) => ((st[b.id] || {}).hot || 0) - ((st[a.id] || {}).hot || 0) || byDate(a, b));
  else if (p.sort === "popular") list.sort((a, b) => ((st[b.id] || {}).impact || 0) - ((st[a.id] || {}).impact || 0) || ((st[b.id] || {}).going || 0) - ((st[a.id] || {}).going || 0) || byDate(a, b));
  else if (p.sort === "nearby") list.sort((a, b) => distanceRank(a, p.loc, c2.countries) - distanceRank(b, p.loc, c2.countries) || byDate(a, b));
  else list.sort(byDate);

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  let page = Math.max(1, Math.min(pages, parseInt(params.page, 10) || 1));
  // Signed-out visitors can browse the first pages of any search; more needs an account.
  const locked = !c2.signedIn && page > c2.anonPageLimit;
  if (locked) page = c2.anonPageLimit;
  const items = locked ? [] : list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((c) => publicConf(c, st));
  return { total: list.length, page, pages, items, facets, locked, pageSize: PAGE_SIZE };
}

// Numbers and highlights for the home page header and strips.
function highlights(index, ctx, loc) {
  const t = today(), nowMs = Date.now();
  const active = index.filter((c) => c.end >= t);
  const st = ctx.stats;
  const hot = active.filter((c) => (st[c.id] || {}).hot).sort((a, b) => st[b.id].hot - st[a.id].hot).slice(0, 8);
  let near = [];
  if (loc) {
    near = active.filter((c) => c.country === loc).slice(0, 8);
    if (near.length < 4) near = near.concat(active.filter((c) => distanceRank(c, loc, ctx.countries) === 1).slice(0, 8 - near.length));
  }
  const ranked = (c) => (c.rank && (c.rank.ccf === "A" || c.rank.core === "A*") ? 1 : 0);
  // Official conference images first; host-city photos fill in.
  const official = (c) => (c.imageCredit ? 0 : 1);
  const postcards = active.filter((c) => c.image).sort((a, b) => official(b) - official(a) || ((st[b.id] || {}).impact || 0) - ((st[a.id] || {}).impact || 0) || ranked(b) - ranked(a) || a.start.localeCompare(b.start)).slice(0, 4);
  return {
    live: active.filter((c) => c.start <= t).length,
    next30: active.filter((c) => { const d = dayDiff(t, c.start); return d >= 0 && d <= 30; }).length,
    deadlines30: index.filter((c) => { const n = nextDeadline(c, nowMs); return n && n - nowMs <= 30 * DAY; }).length,
    countries: new Set(active.map((c) => c.country).filter(Boolean)).size,
    upcoming: active.length,
    hot: hot.map((c) => publicConf(c, st)), near: near.map((c) => publicConf(c, st)), postcards: postcards.map((c) => publicConf(c, st)),
  };
}

module.exports = { buildIndex, search, highlights, publicConf, PAGE_SIZE };
