"use strict";
/*
 * A polite web fetcher for official conference sites.
 * - identifies itself (ConfeineBot) and honours robots.txt
 * - at most one request per host every few seconds
 * - small pages only (HTML up to 2 MB), short timeouts
 */
const UA = "Mozilla/5.0 (compatible; ConfeineBot/1.0; +https://confeine.com/bot)";
const MIN_GAP_MS = 5000;
const MAX_BYTES = 2 * 1024 * 1024;

const lastHit = new Map();
const robotsCache = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitTurn(host, gap) {
  const prev = lastHit.get(host) || 0;
  const wait = prev + gap - Date.now();
  lastHit.set(host, Math.max(Date.now(), prev + gap));
  if (wait > 0) await sleep(wait);
}

async function rawGet(url, timeout) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en" },
    redirect: "follow", signal: AbortSignal.timeout(timeout) });
  const type = (r.headers.get("content-type") || "").toLowerCase();
  let body = "";
  if (r.body && (type.includes("html") || type.includes("text") || !type)) {
    const reader = r.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      chunks.push(value);
      if (size > MAX_BYTES) { reader.cancel().catch(() => {}); break; }
    }
    body = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  } else if (r.body) {
    r.body.cancel().catch(() => {});
  }
  return { status: r.status, url: r.url || url, type, body };
}

// Rules for our user agent (or *) from robots.txt: a list of disallowed path prefixes.
async function robots(origin, opts) {
  if (robotsCache.has(origin)) return robotsCache.get(origin);
  let rules = [];
  try {
    await waitTurn(new URL(origin).host, opts.gap);
    const r = await rawGet(origin + "/robots.txt", 8000);
    if (r.status === 200) rules = parseRobots(r.body);
  } catch { /* no robots.txt: allowed */ }
  robotsCache.set(origin, rules);
  return rules;
}
function parseRobots(txt) {
  const groups = [];
  let cur = null;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
    } else if (cur && (k === "disallow" || k === "allow")) cur.rules.push({ allow: k === "allow", path: v });
  }
  const mine = groups.find((g) => g.agents.some((a) => a.includes("confeinebot"))) || groups.find((g) => g.agents.includes("*"));
  return mine ? mine.rules.filter((r) => r.path) : [];
}
function allowed(rules, path) {
  let best = null;
  for (const r of rules) {
    const p = r.path.replace(/\*$/, "");
    if (p.includes("*")) { if (new RegExp("^" + p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")).test(path) && (!best || p.length > best.len)) best = { allow: r.allow, len: p.length }; continue; }
    if (path.startsWith(p) && (!best || p.length > best.len)) best = { allow: r.allow, len: p.length };
  }
  return !best || best.allow;
}

/*
 * Fetch one page. Returns { ok, status, url, html } or { ok:false, reason }.
 * opts.gap overrides the per-host delay (tests use 0).
 */
async function fetchPage(url, opts = {}) {
  const o = { gap: opts.gap ?? MIN_GAP_MS, timeout: opts.timeout ?? 15000 };
  let u;
  try { u = new URL(url); } catch { return { ok: false, reason: "bad_url" }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, reason: "bad_url" };
  if (!opts.ignoreRobots) {
    const rules = await robots(u.origin, o);
    if (!allowed(rules, u.pathname + u.search)) return { ok: false, reason: "robots", status: null };
  }
  await waitTurn(u.host, o.gap);
  try {
    const r = await rawGet(url, o.timeout);
    if (r.status >= 400) return { ok: false, reason: "http_" + r.status, status: r.status, url: r.url };
    if (!/html|text/.test(r.type) && r.type) return { ok: false, reason: "not_html", status: r.status, url: r.url };
    return { ok: true, status: r.status, url: r.url, html: r.body };
  } catch (e) {
    return { ok: false, reason: e.name === "TimeoutError" ? "timeout" : "network", status: null };
  }
}

module.exports = { fetchPage, parseRobots, allowed, UA };
