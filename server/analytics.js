"use strict";
/*
 * Self-hosted usage statistics for the data center's Analytics tab. No third-party trackers, no cookies.
 *
 * - Visitors: a page sends a small beacon (POST /api/t). A visitor is counted once a day by a hash of
 *   IP + browser + a random salt that changes every day; the salt and the day's hashes are deleted the next day,
 *   so a visitor can't be followed from one day to the next. Only daily counts are kept (analytics_daily).
 * - Referrers: only the host name of the referring site (or a ?ref= / utm_source campaign tag) is kept.
 * - Active scholars: one row per signed-in scholar per day they used the site (user_activity), removed with the
 *   account and after 400 days. Demo accounts and admins are never counted.
 * - Everything the dashboard shows is an aggregate; nothing here is exported or shared.
 */
const crypto = require("node:crypto");

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|curl|wget|python|node-fetch|go-http/i;
const DEMO_EMAIL = /@confeine-demo\.invalid$/i;
const PLATFORMS = new Set(["web", "mweb", "app"]);
const GATES = new Set(["website", "calendar", "slides", "people", "link"]);
const PAGES = new Set(["home", "conf", "scholars", "rank", "user", "me", "messages", "login", "register", "submit", "terms", "privacy", "support",
  "friends", "join", "tree", "suggest", "deadlines", "discuss", "topic", "card", "today", "record", "missing"]);

const day = (t) => new Date(t).toISOString().slice(0, 10);
const clip = (s, n) => String(s || "").slice(0, n);

// "https://www.google.com/search?q=…" → "google.com"; a tag such as "um-seminar" stays as it is.
function sourceOf(ref, campaign, ownHost) {
  const tag = clip(campaign, 40).toLowerCase().replace(/[^a-z0-9._-]/g, "");
  if (tag) return "tag:" + tag;
  if (!ref) return "";
  let host;
  try { host = new URL(String(ref)).hostname.toLowerCase(); } catch { return ""; }
  host = host.replace(/^(www|m|l|lm|mobile)\./, "");
  if (!host || (ownHost && (host === ownHost || host.endsWith("." + ownHost)))) return "";
  return clip(host, 80);
}

function createAnalytics({ db, clock = () => Date.now() }) {
  const q = (sql) => db.prepare(sql);
  db.exec(`
CREATE TABLE IF NOT EXISTS analytics_daily (
  day    TEXT NOT NULL,
  metric TEXT NOT NULL,
  key    TEXT NOT NULL DEFAULT '',
  n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric, key)
);
CREATE TABLE IF NOT EXISTS analytics_salt (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS analytics_seen (day TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, h));
CREATE TABLE IF NOT EXISTS user_activity (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS user_activity_day ON user_activity(day);
`);

  function bump(metric, key = "", n = 1, d = day(clock())) {
    q(`INSERT INTO analytics_daily (day, metric, key, n) VALUES (?, ?, ?, ?)
       ON CONFLICT (day, metric, key) DO UPDATE SET n = n + excluded.n`).run(d, metric, clip(key, 80), n);
  }

  // Yesterday's salt and hashes go as soon as a new day starts.
  let saltDay = "", salt = "";
  function todaysSalt(d) {
    if (saltDay === d) return salt;
    const row = q("SELECT salt FROM analytics_salt WHERE day = ?").get(d);
    salt = row ? row.salt : crypto.randomBytes(24).toString("hex");
    if (!row) q("INSERT OR IGNORE INTO analytics_salt (day, salt) VALUES (?, ?)").run(d, salt);
    q("DELETE FROM analytics_salt WHERE day < ?").run(d);
    q("DELETE FROM analytics_seen WHERE day < ?").run(d);
    q("DELETE FROM user_activity WHERE day < ?").run(day(clock() - 400 * 864e5));
    saltDay = d;
    return salt;
  }

  const isBot = (req) => BOT.test(String(req.headers["user-agent"] || "")) || !req.headers["user-agent"];
  // Demo accounts and admins never count. Cached per user for the day.
  const skipCache = new Map();
  function skipUser(user, d) {
    if (!user) return false;
    if (user.is_admin) return true;
    const k = user.id + ":" + d;
    if (!skipCache.has(k)) {
      if (skipCache.size > 20000) skipCache.clear();
      const row = q("SELECT is_demo, email FROM users WHERE id = ?").get(user.id);
      skipCache.set(k, !row || !!row.is_demo || DEMO_EMAIL.test(row.email));
    }
    return skipCache.get(k);
  }

  // A signed-in scholar used the site today (called on every API request, so it writes at most once a day per scholar).
  const activeSeen = new Set();
  function active(user) {
    if (!user) return;
    const d = day(clock()), k = user.id + ":" + d;
    if (activeSeen.has(k)) return;
    if (activeSeen.size > 50000) activeSeen.clear();
    activeSeen.add(k);
    if (skipUser(user, d)) return;
    q("INSERT OR IGNORE INTO user_activity (user_id, day) VALUES (?, ?)").run(user.id, d);
  }

  /* Beacon from a page. b = { e: "view" | "gate" | "gate_go", p: platform, page, ref, src, reason }. */
  function beacon(req, b, { ip, user, ownHost }) {
    if (isBot(req)) return;
    const d = day(clock());
    if (skipUser(user, d)) return;
    const e = String(b.e || "");
    if (e === "view") {
      const plat = PLATFORMS.has(b.p) ? b.p : "web";
      bump("views");
      bump("page", PAGES.has(b.page) ? b.page : "other");
      const h = crypto.createHash("sha256").update(todaysSalt(d) + "|" + ip + "|" + String(req.headers["user-agent"] || "")).digest("hex").slice(0, 32);
      const fresh = q("INSERT OR IGNORE INTO analytics_seen (day, h) VALUES (?, ?)").run(d, h).changes > 0;
      if (fresh) {
        bump("visitors");
        bump("visitors_platform", plat);
        if (!user) bump("guests");
      }
      // The source is sent with the first page of a visit only.
      const src = sourceOf(b.ref, b.src, ownHost);
      if (src) bump("source", src);
    } else if (e === "gate" || e === "gate_go") {
      if (user) return;
      bump(e, GATES.has(b.reason) ? b.reason : "link");
    }
  }

  /* A new account. via = the locked button that led here (if any), src = first-visit source, invite = came by an invitation link. */
  function signup(email, { via, src, invite, app } = {}, ownHost) {
    if (DEMO_EMAIL.test(email)) return;
    bump("signup");
    bump("signup_via", invite ? "invite" : GATES.has(via) ? "gate:" + via : "direct");
    const s = sourceOf(src && /^https?:/.test(src) ? src : "", src && !/^https?:/.test(src) ? src : "", ownHost);
    bump("signup_source", s || "direct");
    bump("signup_platform", app ? "app" : "web");
  }

  function unsubscribed(kinds, how) {
    for (const k of kinds || []) bump("unsub", how + ":" + k);
  }

  return { bump, beacon, active, signup, unsubscribed, isBot, sourceOf };
}

/* The data center's numbers for the last `days` days (and the same span before it, for comparison). */
function report(db, { days = 30, clock = () => Date.now(), confById, emailColumns, adminEmails = [] }) {
  const q = (sql) => db.prepare(sql);
  const t = clock(), today = day(t);
  const from = day(t - (days - 1) * 864e5), prevFrom = day(t - (2 * days - 1) * 864e5);
  // Real scholars: not demo accounts and not the admins themselves (emails are compared, never returned).
  const admins = [...adminEmails].map((e) => "'" + String(e).toLowerCase().replace(/'/g, "''") + "'").join(",");
  const real = "u.is_demo = 0 AND u.email NOT LIKE '%@confeine-demo.invalid'" + (admins ? ` AND lower(u.email) NOT IN (${admins})` : "");
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(day(t - i * 864e5));

  const sum = (metric, a, b, key) => (key === undefined
    ? q("SELECT COALESCE(SUM(n),0) n FROM analytics_daily WHERE metric = ? AND day >= ? AND day <= ?").get(metric, a, b)
    : q("SELECT COALESCE(SUM(n),0) n FROM analytics_daily WHERE metric = ? AND key = ? AND day >= ? AND day <= ?").get(metric, key, a, b)).n;
  const byKey = (metric, a = from, b = today, limit = 50) =>
    q("SELECT key, SUM(n) n FROM analytics_daily WHERE metric = ? AND day >= ? AND day <= ? GROUP BY key ORDER BY n DESC, key LIMIT ?").all(metric, a, b, limit);
  const series = (metric) => {
    const m = new Map(q("SELECT day, SUM(n) n FROM analytics_daily WHERE metric = ? AND day >= ? GROUP BY day").all(metric, from).map((r) => [r.day, r.n]));
    return dayList.map((d) => m.get(d) || 0);
  };
  const prevEnd = day(t - days * 864e5);

  // Registrations come from the accounts themselves, so they include sign-ups from before statistics began.
  const regByDay = new Map(q(`SELECT substr(u.created_at,1,10) d, COUNT(*) n FROM users u WHERE ${real} AND u.created_at >= ? GROUP BY d`).all(from).map((r) => [r.d, r.n]));
  const totalUsers = q(`SELECT COUNT(*) n FROM users u WHERE ${real}`).get().n;
  const before = q(`SELECT COUNT(*) n FROM users u WHERE ${real} AND u.created_at < ?`).get(from).n;
  const regs = dayList.map((d) => regByDay.get(d) || 0);
  let run = before;
  const cumulative = regs.map((n) => (run += n));
  const newUsers = regs.reduce((a, b) => a + b, 0);
  const newPrev = q(`SELECT COUNT(*) n FROM users u WHERE ${real} AND u.created_at >= ? AND u.created_at < ?`).get(prevFrom, from).n;

  // Active scholars: distinct accounts per day, and over rolling 7 and 30 days ending today.
  const dauMap = new Map(q("SELECT day, COUNT(*) n FROM user_activity WHERE day >= ? GROUP BY day").all(from).map((r) => [r.day, r.n]));
  const distinct = (a, b) => q("SELECT COUNT(DISTINCT user_id) n FROM user_activity WHERE day >= ? AND day <= ?").get(a, b).n;
  const dau = dayList.map((d) => dauMap.get(d) || 0);

  const visitors = sum("visitors", from, today), visitorsPrev = sum("visitors", prevFrom, prevEnd);
  const guests = sum("guests", from, today);
  const signupsTracked = sum("signup", from, today);
  const gate = byKey("gate"), gateGo = byKey("gate_go");
  const via = byKey("signup_via");

  // Most-followed conferences that have not ended yet: real accounts only.
  const att = q(`SELECT a.conf_id id, SUM(a.status = 'going') going, SUM(a.status = 'interested') interested,
                        SUM(a.created_at >= ?) recent
                 FROM attendance a JOIN users u ON u.id = a.user_id WHERE ${real} GROUP BY a.conf_id`).all(from);
  const topConfs = att.map((r) => ({ ...r, c: confById(r.id) }))
    .filter((r) => r.c && (r.c.end || r.c.start) >= today)
    .sort((a, b) => b.going + b.interested - (a.going + a.interested) || b.recent - a.recent)
    .slice(0, 10)
    .map((r) => ({ id: r.id, name: r.c.name, acronym: r.c.acronym || "", start: r.c.start, city: r.c.city || "", country: r.c.country || "",
      going: r.going, interested: r.interested, recent: r.recent }));

  // Submission coaching inquiries (guests may send them too).
  const coach = {
    total: q("SELECT COUNT(*) n FROM coaching_requests").get().n,
    inRange: q("SELECT COUNT(*) n FROM coaching_requests WHERE created_at >= ?").get(from).n,
    prev: q("SELECT COUNT(*) n FROM coaching_requests WHERE created_at >= ? AND created_at < ?").get(prevFrom, from).n,
    byStatus: q("SELECT status, COUNT(*) n FROM coaching_requests GROUP BY status").all(),
    byDay: (() => {
      const m = new Map(q("SELECT substr(created_at,1,10) d, COUNT(*) n FROM coaching_requests WHERE created_at >= ? GROUP BY d").all(from).map((r) => [r.d, r.n]));
      return dayList.map((d) => m.get(d) || 0);
    })(),
    topConfs: q("SELECT conf_id id, COUNT(*) n FROM coaching_requests WHERE created_at >= ? GROUP BY conf_id ORDER BY n DESC LIMIT 5").all(from)
      .map((r) => { const c = confById(r.id); return { id: r.id, n: r.n, name: c ? c.name : r.id, acronym: c ? c.acronym || "" : "" }; }),
  };

  // Email: who still receives each kind, and how many switched one off in the period.
  const cols = Object.entries(emailColumns);
  const on = q(`SELECT ${cols.map(([k, c]) => `SUM(u.${c}) AS "${k}"`).join(", ")} FROM users u WHERE ${real}`).get();
  const unsub = byKey("unsub", from, today, 100);
  const email = cols.map(([k]) => ({
    kind: k, on: on[k] || 0,
    offLink: (unsub.find((r) => r.key === "link:" + k) || { n: 0 }).n,
    offSettings: (unsub.find((r) => r.key === "settings:" + k) || { n: 0 }).n,
  }));
  const fieldSubs = q(`SELECT COUNT(DISTINCT f.user_id) n FROM cfp_fields f JOIN users u ON u.id = f.user_id WHERE ${real}`).get().n;
  const seriesFollows = q(`SELECT COUNT(DISTINCT f.user_id) n FROM cfp_follows f JOIN users u ON u.id = f.user_id WHERE ${real}`).get().n;

  const since = q("SELECT MIN(day) d FROM analytics_daily").get().d;
  return {
    days, from, to: today, dayList, statsSince: since || null,
    users: { total: totalUsers, newUsers, newPrev, regs, cumulative,
      byCountry: q(`SELECT u.country key, COUNT(*) n FROM users u WHERE ${real} AND u.country != '' GROUP BY u.country ORDER BY n DESC LIMIT 8`).all() },
    active: { dau, today: dauMap.get(today) || 0, wau: distinct(day(t - 6 * 864e5), today), mau: distinct(day(t - 29 * 864e5), today),
      inRange: distinct(from, today), prevRange: distinct(prevFrom, prevEnd) },
    traffic: { visitors, visitorsPrev, guests, views: sum("views", from, today), visitorsByDay: series("visitors"),
      platform: byKey("visitors_platform"), pages: byKey("page", from, today, 12), sources: byKey("source", from, today, 12) },
    funnel: { guests, gate, gateGo, gateTotal: gate.reduce((a, r) => a + r.n, 0), gateGoTotal: gateGo.reduce((a, r) => a + r.n, 0),
      signups: newUsers, signupsTracked, via, sources: byKey("signup_source", from, today, 12), platform: byKey("signup_platform") },
    topConfs, coaching: coach, email, fieldSubs, seriesFollows,
  };
}

module.exports = { createAnalytics, report, sourceOf };
