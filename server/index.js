"use strict";
/*
 * Confeine server: static site + JSON API + live chat (Server-Sent Events).
 * No dependencies beyond Node >= 22.13 (uses the built-in node:sqlite).
 *
 *   PORT=3000 DATA_DIR=./var node server/index.js
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { open } = require("./db");
const sim = require("./similarity");
const defaultMailer = require("./mailer");
const { createAnalytics, report: analyticsReport } = require("./analytics");
const { createFeatures } = require("./features");
const { createNotifier, KINDS: EMAIL_KINDS, COLUMN: EMAIL_COLUMN, KIND_NAME: EMAIL_KIND_NAME } = require("./notify");
const registry = require("./registry");
const tracker = require("./tracker");
const search = require("./search");
const cityphoto = require("./cityphoto");
const discover = require("./tracker/discover");
const moderation = require("./moderation");
const travel = require("./travel");
const { createPusher } = require("./push");
const { createProfileFill, normalizeOrcid } = require("./profilefill");
const onsiteMod = require("./onsite");
const organizersMod = require("./organizers");
const { createSeo } = require("./seo");
const { createDeadlines, LEADS: CFP_LEADS, CATS: CFP_CATS, parseLead, category: dlCategory } = require("./deadlines");
const { registerForum } = require("./forum");
const recordsMod = require("./records");
const feedbackMod = require("./feedback");
const industryMod = require("./industry");
const consultMod = require("./consult");
const { createStripe } = require("./payments");
const { createAi } = require("./ai");

const ROOT = path.join(__dirname, "..");
const SESSION_DAYS = 30;
const COOKIE = "cn_session";
const MAX_JSON = 64 * 1024;
const MAX_IMAGE = 6 * 1024 * 1024;

const PUBLIC_FIELDS = ["id", "name", "institution", "title", "field", "sub", "country", "city", "bio",
  "interests", "scholar_url", "orcid", "openalex_id", "homepage", "avatar", "citations", "h_index", "i10_index", "works",
  "is_demo", "facebook", "instagram", "twitter", "linkedin", "researchgate", "wechat", "metrics_updated", "cohort", "degree"];
// Read with every user row; work_email and show_email never leave the server through publicUser().
const USER_COLS = PUBLIC_FIELDS.concat(["topics", "work_email", "work_email_verified", "show_email", "show_advisors", "show_students"]).map((f) => "u." + f).join(", ");
const SOCIAL_HOSTS = {
  facebook: /(^|\.)(facebook\.com|fb\.com)$/, instagram: /(^|\.)instagram\.com$/, twitter: /(^|\.)(x\.com|twitter\.com)$/,
  linkedin: /(^|\.)linkedin\.com$/, researchgate: /(^|\.)researchgate\.net$/,
};

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  // Slides and papers attached to forum topics.
  ".pdf": "application/pdf", ".ppt": "application/vnd.ms-powerpoint", ".doc": "application/msword",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const TEST_EMAIL = /@(?:[^@]+\.)?(?:example\.(?:com|org|net)|[^@.]+\.(?:test|invalid|example|localhost))$/i;

class HttpError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}

function createApp(opts = {}) {
  const dataDir = opts.dataDir || process.env.DATA_DIR || path.join(ROOT, "var");
  const secureCookie = opts.secureCookie ?? process.env.COOKIE_SECURE === "1";
  const imageProxy = opts.imageProxy ?? process.env.IMAGE_PROXY !== "0";
  // The data center lives at its own address, outside the public site. Choose a private one with ADMIN_PATH.
  const adminPath = "/" + String(opts.adminPath || process.env.ADMIN_PATH || "/admin").replace(/^\/+|\/+$/g, "");
  // The mobile apps load the site from inside the app (capacitor://localhost on iOS, https://localhost on Android)
  // and call this API cross-origin with a bearer token instead of a cookie.
  const appOrigins = new Set((opts.appOrigins || process.env.APP_ORIGINS || "capacitor://localhost,https://localhost,http://localhost").split(",").map((x) => x.trim()).filter(Boolean));
  const pusher = opts.pusher || createPusher();
  const profileFill = opts.profileFill || createProfileFill();
  const ai = opts.ai || createAi();
  const adminEmails = new Set((opts.adminEmails || process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  const blocklist = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "blocklist.json"), "utf8"));
  fs.mkdirSync(path.join(dataDir, "uploads"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "imgcache"), { recursive: true });
  const db = opts.db || open(path.join(dataDir, "confeine.db"));
  registry.ensure(db);
  const mailer = opts.mailer || defaultMailer;
  const sendMail = (m) => mailer.sendMail(m);
  // Email reminders for invitations and confirmations, sent as throttled digests (server/notify.js).
  const notifier = createNotifier({ db, mailer, publicUrl: opts.publicUrl || process.env.PUBLIC_URL, delayMs: opts.emailDelayMs, gapMs: opts.emailGapMs,
    isPending: (item) => deadlines.stillPending(item.ref, item.user_id) });
  if (opts.emailTimer !== false) notifier.start();

  /* ---------------- conference data ----------------
     The built file (data/conferences.json) plus conferences submitted on the
     site and approved by an admin. Rebuilt when either changes. */
  const confPath = path.join(ROOT, "data", "conferences.json");
  let confCache = { key: "", byId: new Map(), images: new Set(), json: "" };
  let registryVersion = 0;
  const touchRegistry = () => { registryVersion++; };
  // Import a new build of data/conferences.json into the registry once.
  function syncBuild() {
    const st = fs.statSync(confPath);
    if (registry.getMeta(db, "build_mtime") === String(st.mtimeMs)) return;
    const counts = registry.importBuild(db, JSON.parse(fs.readFileSync(confPath, "utf8")));
    registry.setMeta(db, "build_mtime", st.mtimeMs);
    discover.seedSources(db); // first run: the societies we track become discovery sources
    registryVersion++;
    if (counts.series || counts.editions) console.log("[registry] imported build:", JSON.stringify(counts));
  }
  function conferences() {
    syncBuild();
    const cacheKey = registryVersion + ":" + cityphoto.stamp();
    if (confCache.key !== cacheKey) {
      const build = JSON.parse(fs.readFileSync(confPath, "utf8"));
      const cutoff = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
      const data = {
        generated: build.generated, fields: build.fields, continents: build.continents, countries: build.countries,
        sources: (build.sources || []).concat([{ id: "community", name: "Submitted by scholars and organizers, reviewed by Confeine", url: null, license: null },
          { id: "tracker", name: "Confeine tracker: checked on official websites", url: null, license: null },
          { id: "inspire", name: "INSPIRE-HEP conferences", url: "https://inspirehep.net/conferences", license: "CC0" }]),
        conferences: registry.listConferences(db, cutoff),
      };
      const byId = new Map(), images = new Set();
      for (const c of data.conferences) {
        // No share image on the official website: show a photo of the host city.
        if (!c.image) { const p = cityphoto.photoFor(c); if (p) { c.image = p.url; c.imageCredit = p.credit; } }
        byId.set(c.id, c); if (c.image) images.add(c.image);
      }
      const meta = { generated: data.generated, fields: data.fields, continents: data.continents, countries: data.countries, sources: data.sources };
      confCache = { key: cacheKey, byId, images, json: JSON.stringify(data), meta, index: search.buildIndex(data.conferences, meta) };
    }
    return confCache;
  }
  // A date-only deadline means the end of that day Anywhere on Earth (UTC-12).
  function aoe(day) { return new Date(Date.parse(day + "T23:59:59Z") + 12 * 3600e3).toISOString().replace(/\.\d+Z$/, "Z"); }
  function isBlocked(link, organizer, name) {
    let host = "";
    try { host = new URL(link).hostname.toLowerCase(); } catch { /* invalid link is rejected elsewhere */ }
    if (blocklist.domains.some((d) => host === d || host.endsWith("." + d))) return true;
    const text = ((organizer || "") + " " + (name || "")).toLowerCase();
    return blocklist.organizers.some((o) => text.includes(o));
  }
  // Submission deadlines: what each scholar follows, reminders and calendar feeds (server/deadlines.js).
  const deadlines = createDeadlines({ db, conferences, nudge: (userId, note) => nudge(userId, note) });
  if (opts.deadlineTimer ?? opts.emailTimer !== false) deadlines.start();
  // Self-hosted, aggregate usage statistics for the data center (server/analytics.js).
  const analytics = createAnalytics({ db, clock: opts.clock });
  // Site switches (enterprise features, off by default) and monthly-active-scholar milestones (server/features.js).
  const features = createFeatures({ db, clock: opts.clock, adminEmails, sendMail: (m) => mailer.sendMail(m),
    mailConfigured: () => (mailer.configured ? mailer.configured() : false), publicUrl: opts.publicUrl || process.env.PUBLIC_URL,
    defaults: { enterprise: opts.enterprise ?? process.env.ENTERPRISE_FEATURES === "1" } });
  if (opts.featuresTimer !== false) {
    setTimeout(() => features.check().catch((e) => console.error("[milestones]", e)), 60e3).unref();
    setInterval(() => features.check().catch((e) => console.error("[milestones]", e)), 3600e3).unref();
  }
  function conf(id) {
    const c = conferences().byId.get(id);
    if (!c) throw new HttpError(404, "conference_not_found");
    return c;
  }

  /* ---------------- helpers ---------------- */
  const q = (sql) => db.prepare(sql);
  const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
  // A real calendar day as YYYY-MM-DD (Date.parse alone lets 2027-02-30 through).
  const isDay = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !isNaN(Date.parse(x)) && new Date(x + "T00:00:00Z").toISOString().slice(0, 10) === x;

  function str(v, max, name) {
    if (v == null) return "";
    if (typeof v !== "string" && typeof v !== "number") throw new HttpError(400, "invalid_" + name);
    const s = String(v).trim();
    if (s.length > max) throw new HttpError(400, "too_long_" + name);
    return s;
  }
  function url(v, name, pattern) {
    const s = str(v, 500, name);
    if (!s) return "";
    let u;
    try { u = new URL(s); } catch { throw new HttpError(400, "invalid_" + name); }
    if (!/^https?:$/.test(u.protocol) || (pattern && !pattern.test(u.hostname))) throw new HttpError(400, "invalid_" + name);
    return u.toString();
  }

  function hashPassword(pw) {
    const salt = crypto.randomBytes(16);
    const key = crypto.scryptSync(pw, salt, 32);
    return "scrypt$" + salt.toString("hex") + "$" + key.toString("hex");
  }
  function checkPassword(pw, stored) {
    const [, salt, key] = stored.split("$");
    const got = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 32);
    return crypto.timingSafeEqual(got, Buffer.from(key, "hex"));
  }

  function publicUser(row) {
    if (!row) return null;
    const out = {};
    for (const f of PUBLIC_FIELDS) out[f] = row[f];
    out.is_demo = !!row.is_demo;
    out.topics = sim.parseTopics(row.topics).slice(0, 8).map((t) => (typeof t === "string" ? t : t.name));
    // Verified institution: only the domain of a confirmed work email is public.
    out.work_domain = row.work_email_verified && row.work_email ? row.work_email.split("@")[1] : "";
    out.metrics_verified = !!row.openalex_id;
    return out;
  }
  // Refuse text with clear abuse, hate or scam wording.
  function screen(...texts) { for (const t of texts) if (moderation.flagged(t)) throw new HttpError(400, "inappropriate"); }
  // People this user has blocked, and people who blocked this user.
  function blockedSet(userId) {
    if (!userId) return new Set();
    return new Set(q("SELECT blocked_id id FROM blocks WHERE user_id = ? UNION SELECT user_id id FROM blocks WHERE blocked_id = ?").all(userId, userId).map((r) => r.id));
  }
  // Signed-in viewers see a scholar's work email when the scholar allows it.
  function contactFor(row, viewer) {
    if (!viewer || !row.show_email || !row.work_email) return null;
    // Organisation accounts see a scholar's email only after the scholar accepts their proposal (server/industry.js).
    if (viewer.id && viewer.id !== row.id && !industry.mayContact(viewer.id, row.id)) return null;
    return { work_email: row.work_email, verified: !!row.work_email_verified };
  }
  const termsCache = new Map();
  function termsOf(userId) {
    const row = q("SELECT topics, interests, field, sub FROM users WHERE id = ?").get(userId);
    if (!row) return null;
    const pubs = q("SELECT title FROM publications WHERE user_id = ? ORDER BY citations DESC LIMIT 60").all(userId);
    return sim.profileTerms(row, pubs);
  }
  function similarity(viewer, otherId) {
    if (!viewer || viewer.id === otherId) return null;
    const key = viewer.id;
    let mine = termsCache.get(key);
    if (!mine || mine.at < Date.now() - 5000) { mine = { at: Date.now(), t: termsOf(viewer.id) }; termsCache.set(key, mine); }
    const other = termsOf(otherId);
    if (!mine.t || !other || !sim.hasSignal(mine.t) || !sim.hasSignal(other)) return null;
    return sim.compare(mine.t, other);
  }
  function userById(id) { return publicUser(q(`SELECT ${USER_COLS} FROM users u WHERE id = ?`).get(id)); }

  function cookies(req) {
    const out = {};
    (req.headers.cookie || "").split(";").forEach((p) => {
      const i = p.indexOf("=");
      if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
    });
    return out;
  }
  // The session token comes from the cookie (website) or "Authorization: Bearer" (apps).
  // EventSource can't send headers, so the live stream also accepts ?access_token=.
  function sessionToken(req, url) {
    const auth = String(req.headers.authorization || "");
    if (/^Bearer\s+\S+$/i.test(auth)) return auth.split(/\s+/)[1];
    if (url && url.pathname === "/api/stream" && url.searchParams.get("access_token")) return url.searchParams.get("access_token");
    return cookies(req)[COOKIE] || null;
  }
  function sessionUser(req, url) {
    const tok = sessionToken(req, url);
    if (!tok) return null;
    const row = q(`SELECT ${USER_COLS}, u.email FROM sessions s JOIN users u ON u.id = s.user_id
                   WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned = 0`).get(sha(tok), Date.now());
    if (!row) return null;
    const u = publicUser(row);
    u.email = row.email;
    u.work_email = row.work_email;
    u.work_email_verified = !!row.work_email_verified;
    u.show_email = !!row.show_email;
    u.show_advisors = !!row.show_advisors;
    u.show_students = !!row.show_students;
    u.is_admin = adminEmails.has(String(row.email).toLowerCase());
    return u;
  }
  function selfUser(id) { return sessionUserById(id); }
  function sessionUserById(id) {
    const row = q(`SELECT ${USER_COLS}, u.email FROM users u WHERE u.id = ?`).get(id);
    const u = publicUser(row);
    Object.assign(u, { email: row.email, work_email: row.work_email, work_email_verified: !!row.work_email_verified, show_email: !!row.show_email,
      show_advisors: !!row.show_advisors, show_students: !!row.show_students, is_admin: adminEmails.has(String(row.email).toLowerCase()) });
    return withEmailPrefs(u);
  }
  // Which email reminders I get (only shown to myself), and whether the server can send email at all.
  function withEmailPrefs(u) {
    const prefs = q(`SELECT ${Object.values(EMAIL_COLUMN).join(", ")}, onboarding, lang FROM users WHERE id = ?`).get(u.id);
    u.lang = prefs.lang || "";
    u.onboarding = !!prefs.onboarding; // the welcome steps after sign-up are not finished yet
    u.email_prefs = Object.fromEntries(EMAIL_KINDS.map((k) => [k, !!prefs[EMAIL_COLUMN[k]]]));
    u.email_enabled = notifier.enabled();
    return u;
  }
  const isApp = (req) => req.headers["x-confeine-client"] === "app";
  // Website: an HttpOnly cookie. Apps: the same token returned in the response, kept by the app.
  function startSession(req, res, userId) {
    const tok = crypto.randomBytes(32).toString("base64url");
    q("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .run(sha(tok), userId, Date.now() + (isApp(req) ? 180 : SESSION_DAYS) * 864e5);
    if (isApp(req)) return tok;
    res.setHeader("Set-Cookie", `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` +
      (secureCookie ? "; Secure" : ""));
    return null;
  }

  const buckets = new Map();
  const limitFactor = opts.limitFactor || 1; // tests raise this
  // Behind a reverse proxy (Caddy, Nginx) the visitor's address comes in X-Forwarded-For.
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === "1";
  function clientIp(req) {
    if (trustProxy && req.headers["x-forwarded-for"]) return String(req.headers["x-forwarded-for"]).split(",")[0].trim();
    return req.socket.remoteAddress || "?";
  }
  function limit(req, key, max, windowMs) {
    const ip = clientIp(req);
    const k = key + "|" + ip;
    const t = Date.now();
    let b = buckets.get(k);
    if (!b || b.reset < t) { b = { n: 0, reset: t + windowMs }; buckets.set(k, b); }
    if (++b.n > max * limitFactor) {
      const err = new HttpError(429, "too_many_requests");
      err.extra = { retry_after: Math.max(1, Math.ceil((b.reset - t) / 1000)) }; // seconds, so the page can say when to try again
      throw err;
    }
    if (buckets.size > 50000) for (const [kk, v] of buckets) if (v.reset < t) buckets.delete(kk);
  }

  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      // Too big: stop keeping it but read on, so the client gets the 413 answer instead of a dropped
      // connection ("Images must not exceed 6 MB" rather than a network error). Far too big: hang up.
      if (+req.headers["content-length"] > max * 4) { reject(new HttpError(413, "too_large")); return; }
      req.on("data", (c) => {
        size += c.length;
        if (size > max * 4) { reject(new HttpError(413, "too_large")); req.destroy(); return; }
        if (size <= max) chunks.push(c);
      });
      req.on("end", () => (size > max ? reject(new HttpError(413, "too_large")) : resolve(Buffer.concat(chunks))));
      req.on("error", reject);
    });
  }
  async function json(req) {
    const buf = await readBody(req, MAX_JSON);
    if (!buf.length) return {};
    try { return JSON.parse(buf.toString("utf8")); } catch { throw new HttpError(400, "invalid_json"); }
  }

  function imageExt(buf) {
    if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return ".png";
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
    if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return ".webp";
    if (buf.length > 6 && buf.toString("ascii", 0, 4) === "GIF8") return ".gif";
    return null;
  }
  async function saveUpload(req) {
    const buf = await readBody(req, MAX_IMAGE);
    const ext = imageExt(buf);
    if (!ext) throw new HttpError(400, "not_an_image");
    const name = crypto.randomBytes(12).toString("hex") + ext;
    fs.writeFileSync(path.join(dataDir, "uploads", name), buf);
    return "/uploads/" + name;
  }

  /* ---------------- rooms & live updates ---------------- */
  function dmRoom(a, b) { return "dm:" + Math.min(a, b) + ":" + Math.max(a, b); }
  function parseRoom(room) {
    let m;
    if ((m = /^conf:(.+)$/.exec(room))) return { kind: "conf", confId: m[1] };
    if ((m = /^group:(\d+)$/.exec(room))) return { kind: "group", groupId: +m[1] };
    if ((m = /^dm:(\d+):(\d+)$/.exec(room))) return { kind: "dm", a: +m[1], b: +m[2] };
    throw new HttpError(404, "room_not_found");
  }
  function isMember(room, userId) { return !!q("SELECT 1 FROM room_members WHERE room = ? AND user_id = ?").get(room, userId); }
  function join(room, userId) { q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run(room, userId); }

  // Who may read and write a room.
  function access(room, user) {
    const r = parseRoom(room);
    if (r.kind === "conf") { conf(r.confId); return { read: true, write: !!user }; }
    if (!user) return { read: false, write: false };
    if (r.kind === "group") {
      if (!q("SELECT 1 FROM groups WHERE id = ?").get(r.groupId)) throw new HttpError(404, "room_not_found");
      const m = isMember(room, user.id);
      return { read: m, write: m };
    }
    const m = user.id === r.a || user.id === r.b;
    if (m && r.a === r.b) return { read: false, write: false };
    const otherId = r.a === user.id ? r.b : r.a;
    if (m && !q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(otherId)) throw new HttpError(404, "room_not_found");
    return { read: m, write: m && !blockedSet(user.id).has(otherId) && industry.mayContact(user.id, otherId) };
  }
  function roomTitle(room, user) {
    const r = parseRoom(room);
    if (r.kind === "conf") {
      const c = conferences().byId.get(r.confId);
      return { title: c ? c.acronym + " " + c.year : room, confId: r.confId, image: c && c.image };
    }
    if (r.kind === "group") {
      const g = q("SELECT id, title, conf_id FROM groups WHERE id = ?").get(r.groupId);
      const c = g && conferences().byId.get(g.conf_id);
      return { title: g ? g.title : room, confId: g && g.conf_id, sub: c ? c.acronym + " " + c.year : "" };
    }
    const other = userById(r.a === user.id ? r.b : r.a);
    return { title: other ? other.name : "?", user: other, similarity: other ? similarity(user, other.id) : null };
  }

  const streams = new Map(); // userId or "anon" -> Set<{res, rooms:Set}>
  function push(room, event, payload) {
    const r = parseRoom(room);
    let targets;
    if (r.kind === "dm") targets = [r.a, r.b];
    else targets = q("SELECT user_id FROM room_members WHERE room = ?").all(room).map((x) => x.user_id);
    const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    const sent = new Set();
    for (const id of targets) for (const s of streams.get(id) || []) { s.res.write(data); sent.add(s); }
    if (r.kind === "conf") {
      for (const set of streams.values()) for (const s of set) if (!sent.has(s) && s.rooms.has(room)) s.res.write(data);
    }
  }

  function messageOut(m) {
    return { id: m.id, room: m.room, body: m.body, created_at: m.created_at, user: userById(m.user_id) };
  }

  /* ---------------- tracker schedule ---------------- */
  const trackerState = { running: false, lastRun: null };
  async function runTracker(limit) {
    if (trackerState.running) return;
    trackerState.running = true;
    try {
      const results = await tracker.runDue(db, { limit });
      trackerState.lastRun = { at: now(), checked: results.length };
      if (results.length) { touchRegistry(); console.log(`[tracker] checked ${results.length} series`); }
    } catch (e) { console.error("[tracker]", e); } finally { trackerState.running = false; }
  }
  // On by default in production, off in development and tests unless TRACKER=1.
  const trackerOn = opts.tracker ?? (process.env.TRACKER ? process.env.TRACKER === "1" : process.env.NODE_ENV === "production");
  const discoverState = { running: false, lastRun: null };
  async function runDiscovery(limit) {
    if (discoverState.running) return;
    discoverState.running = true;
    try {
      const r = await discover.runSources(db, { limit });
      discoverState.lastRun = { at: now(), sources: r.length, proposed: r.reduce((n, x) => n + (x.proposed || 0), 0) };
    } catch (e) { console.error("[discover]", e); } finally { discoverState.running = false; }
  }
  if (trackerOn) {
    setTimeout(() => runTracker(40), 60e3).unref();
    setInterval(() => runTracker(40), 3600e3).unref();
    setTimeout(() => runDiscovery(25), 5 * 60e3).unref();
    setInterval(() => runDiscovery(25), 6 * 3600e3).unref();
  }

  /* ---------------- routes ---------------- */
  const routes = [];
  const route = (method, pattern, handler, auth) => routes.push({ method, re: new RegExp("^" + pattern + "$"), handler, auth });

  // contact: the public support address on the About, Help, Terms and Privacy pages. CONTACT_EMAIL overrides it;
  // CONTACT_EMAIL=off hides it (only the feedback form is shown).
  const contactRaw = String(opts.contactEmail != null ? opts.contactEmail : process.env.CONTACT_EMAIL || "support@confeine.com").trim();
  const contactEmail = /^(off|none|0)$/i.test(contactRaw) ? "" : contactRaw;
  route("GET", "/api/config", () => ({ imageProxy, features: features.flags(), contact: contactEmail }));

  route("POST", "/api/register", async (req, res) => {
    // A whole lab or campus often signs up from one shared address, so this is generous per address.
    limit(req, "register", 30, 3600e3);
    const b = await json(req);
    const email = str(b.email, 200, "email").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "invalid_email");
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 8 || password.length > 200) throw new HttpError(400, "weak_password");
    const name = str(b.name, 80, "name");
    if (!name) throw new HttpError(400, "missing_name");
    if (b.accept_terms !== true) throw new HttpError(400, "terms_required");
    screen(name);
    if (q("SELECT 1 FROM users WHERE email = ?").get(email)) throw new HttpError(409, "email_taken");
    // Filled in from ORCID or a profile page at sign-up (and reviewed by the person): saved as typed.
    const extra = {
      orcid: b.orcid ? normalizeOrcid(b.orcid) : "", title: str(b.title, 60, "title"), interests: str(b.interests, 200, "interests"),
      bio: str(b.bio, 600, "bio"), homepage: url(b.homepage, "homepage"),
    };
    if (b.orcid && !extra.orcid) throw new HttpError(400, "invalid_orcid");
    screen(extra.title, extra.interests, extra.bio);
    const mine = cohortDegree(b); // my own cohort as a student
    const r = q("INSERT INTO users (email, pass_hash, name, institution, field, sub, country, terms_accepted_at, cohort, degree) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(email, hashPassword(password), name, str(b.institution, 120, "institution"), str(b.field, 20, "field"),
        str(b.sub, 20, "sub"), str(b.country, 2, "country").toUpperCase(), now(), mine.cohort, mine.degree);
    const newId = Number(r.lastInsertRowid);
    q("UPDATE users SET onboarding = 1 WHERE id = ?").run(newId); // the welcome steps come next (#/welcome)
    // Addresses reserved for testing (RFC 2606/6761) can never be real scholars: keep them out of counts, analytics and emails.
    if (TEST_EMAIL.test(email)) q("UPDATE users SET is_demo = 1 WHERE id = ?").run(newId);
    if (b.lang === "en" || b.lang === "zh") q("UPDATE users SET lang = ? WHERE id = ?").run(b.lang, newId);
    deadlines.seedField(newId, str(b.field, 20, "field"), str(b.sub, 20, "sub")); // new conferences in my field, by default
    q("UPDATE users SET orcid = ?, title = ?, interests = ?, bio = ?, homepage = ? WHERE id = ?")
      .run(extra.orcid, extra.title, extra.interests, extra.bio, extra.homepage, newId);
    // Optional: who my advisor is and which cohort I was. It goes into my tree as a not-yet-confirmed
    // placeholder, and drives the "people you may know" suggestions right after sign-up.
    const adv = b.advisor && typeof b.advisor === "object" ? b.advisor : null;
    if (adv && str(adv.name, 80, "name")) {
      const an = str(adv.name, 80, "name"), ai = str(adv.institution, 120, "institution");
      screen(an, ai);
      const given = cohortDegree(adv);
      q("INSERT INTO placeholders (created_by, role, name, institution, cohort, degree) VALUES (?, 'advisor', ?, ?, ?, ?)")
        .run(newId, an, ai, given.cohort || mine.cohort, given.degree || mine.degree);
    }
    try { analytics.signup(email, { via: b.via, src: b.src, invite: !!b.invite, app: isApp(req) }, ownHost(req)); analytics.active({ id: newId, is_admin: adminEmails.has(email) }); } catch (e) { console.error("[analytics]", e); }
    const token = startSession(req, res, newId);
    // Signed up from an invitation link: say yes to it straight away.
    let joined = null;
    if (b.invite) { try { joined = acceptLink(linkInvite(String(b.invite)), selfUser(newId), "going"); } catch { joined = null; } }
    return Object.assign({ user: selfUser(newId), joined }, token ? { token } : {});
  });

  route("POST", "/api/login", async (req, res) => {
    limit(req, "login", 20, 900e3);
    const b = await json(req);
    const row = q("SELECT id, pass_hash, email, banned FROM users WHERE email = ?").get(str(b.email, 200, "email").toLowerCase());
    if (!row || typeof b.password !== "string" || !checkPassword(b.password, row.pass_hash)) throw new HttpError(401, "wrong_credentials");
    if (row.banned) throw new HttpError(403, "account_suspended");
    const token = startSession(req, res, row.id);
    return Object.assign({ user: selfUser(row.id) }, token ? { token } : {});
  });

  // Forgot password: email a one-hour link. The answer never says whether the address has an account.
  route("POST", "/api/password/forgot", async (req) => {
    limit(req, "pwforgot", 5, 3600e3);
    const b = await json(req);
    const email = str(b.email, 200, "email").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "invalid_email");
    if (!(mailer.configured ? mailer.configured() : false)) return { ok: true, mail: false };
    const u = q("SELECT id, name, email, lang, is_demo, banned FROM users WHERE email = ?").get(email);
    if (u && !u.is_demo && !u.banned) {
      const tok = crypto.randomBytes(24).toString("base64url");
      q("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?").run(u.id, Date.now());
      q("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha(tok), u.id, Date.now() + 3600e3);
      const origin = process.env.PUBLIC_URL || opts.publicUrl || `http://${req.headers.host}`;
      const link = `${origin}/#/reset?token=${tok}`;
      const en = `Dear ${u.name},\n\nWe received a request to reset the password for your Confeine account. To choose a new password, open this link within one hour:\n${link}\n\nIf you did not make this request, you can ignore this email. Your password will not change.\n`;
      const zh = `${u.name}，您好：\n\n我们收到了重置您 Confeine 账号密码的请求。请在一小时内打开以下链接设置新密码：\n${link}\n\n如果这不是您本人的操作，请忽略本邮件，您的密码不会改变。\n`;
      sendMail({ to: u.email, subject: u.lang === "zh" ? "Confeine：重置密码 / Reset your password" : "Confeine: reset your password",
        text: u.lang === "zh" ? zh + "\n—\n\n" + en : en }).catch((e) => console.error("[mail] reset", e.message));
    }
    return { ok: true, mail: true };
  });

  route("POST", "/api/password/reset", async (req, res) => {
    limit(req, "pwreset", 20, 3600e3);
    const b = await json(req);
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 8 || password.length > 200) throw new HttpError(400, "weak_password");
    const row = q("SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?").get(sha(String(b.token || "")), Date.now());
    if (!row) throw new HttpError(400, "invalid_token");
    const u = q("SELECT id, banned FROM users WHERE id = ?").get(row.user_id);
    if (!u || u.banned) throw new HttpError(400, "invalid_token");
    q("UPDATE users SET pass_hash = ? WHERE id = ?").run(hashPassword(password), u.id);
    q("DELETE FROM password_resets WHERE user_id = ?").run(u.id);
    q("DELETE FROM sessions WHERE user_id = ?").run(u.id); // signed out everywhere else
    const token = startSession(req, res, u.id);
    return Object.assign({ user: selfUser(u.id) }, token ? { token } : {});
  });

  // Change password while signed in: needs the current one; other devices are signed out.
  route("PUT", "/api/me/password", async (req, res, ctx) => {
    limit(req, "pwchange", 10, 3600e3);
    const b = await json(req);
    const row = q("SELECT pass_hash FROM users WHERE id = ?").get(ctx.user.id);
    if (typeof b.current !== "string" || !checkPassword(b.current, row.pass_hash)) throw new HttpError(401, "wrong_credentials");
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 8 || password.length > 200) throw new HttpError(400, "weak_password");
    q("UPDATE users SET pass_hash = ? WHERE id = ?").run(hashPassword(password), ctx.user.id);
    const tok = sessionToken(req);
    q("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(ctx.user.id, tok ? sha(tok) : "");
    q("DELETE FROM password_resets WHERE user_id = ?").run(ctx.user.id);
    return { ok: true };
  }, true);

  // The language the site is shown in, so emails can be written in it.
  route("PUT", "/api/me/lang", async (req, res, ctx) => {
    const b = await json(req);
    if (b.lang !== "en" && b.lang !== "zh") throw new HttpError(400, "invalid_lang");
    q("UPDATE users SET lang = ? WHERE id = ?").run(b.lang, ctx.user.id);
    return { ok: true };
  }, true);

  route("POST", "/api/logout", (req, res) => {
    const tok = sessionToken(req);
    if (tok) q("DELETE FROM sessions WHERE token_hash = ?").run(sha(tok));
    res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return { ok: true };
  });

  route("GET", "/api/me", (req, res, ctx) => {
    if (!ctx.user) return { user: null };
    const unread = q(`SELECT COUNT(*) n FROM room_members rm JOIN messages m ON m.room = rm.room
                      WHERE rm.user_id = ? AND m.id > rm.last_read AND m.user_id != ? AND rm.room NOT LIKE 'conf:%'`).get(ctx.user.id, ctx.user.id).n;
    const going = q("SELECT conf_id, status FROM attendance WHERE user_id = ?").all(ctx.user.id);
    const blocked = q(`SELECT ${USER_COLS} FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?`).all(ctx.user.id).map(publicUser);
    return { user: withEmailPrefs({ ...ctx.user }), unread, pending: pendingCounts(ctx.user.id), attendance: Object.fromEntries(going.map((g) => [g.conf_id, g.status])), blocked };
  });

  route("PUT", "/api/me", async (req, res, ctx) => {
    const b = await json(req);
    // Only the fields present in the request are changed.
    const clean = {
      name: (v) => { const s = str(v, 80, "name"); if (!s) throw new HttpError(400, "missing_name"); return s; },
      institution: (v) => str(v, 120, "institution"), title: (v) => str(v, 60, "title"),
      field: (v) => str(v, 20, "field"), sub: (v) => str(v, 20, "sub"),
      country: (v) => str(v, 2, "country").toUpperCase(), city: (v) => str(v, 60, "city"),
      bio: (v) => str(v, 600, "bio"), interests: (v) => str(v, 200, "interests"),
      scholar_url: (v) => url(v, "scholar_url", /(^|\.)scholar\.google\.[a-z.]+$/),
      homepage: (v) => url(v, "homepage"),
      facebook: (v) => url(v, "facebook", SOCIAL_HOSTS.facebook), instagram: (v) => url(v, "instagram", SOCIAL_HOSTS.instagram),
      twitter: (v) => url(v, "twitter", SOCIAL_HOSTS.twitter), linkedin: (v) => url(v, "linkedin", SOCIAL_HOSTS.linkedin),
      researchgate: (v) => url(v, "researchgate", SOCIAL_HOSTS.researchgate), wechat: (v) => str(v, 40, "wechat"),
      show_email: (v) => (v ? 1 : 0),
      show_advisors: (v) => (v ? 1 : 0), show_students: (v) => (v ? 1 : 0),
      cohort: (v) => cohortDegree({ cohort: v }).cohort, degree: (v) => cohortDegree({ degree: v }).degree,
      work_email: (v) => {
        const e = str(v, 200, "work_email").toLowerCase();
        if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new HttpError(400, "invalid_work_email");
        return e;
      },
      orcid: (v) => {
        const s = str(v, 60, "orcid").replace(/^https?:\/\/orcid\.org\//, "");
        if (s && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(s)) throw new HttpError(400, "invalid_orcid");
        return s;
      },
    };
    const sets = [], args = [];
    for (const k of Object.keys(clean)) if (k in b) { sets.push(k + " = ?"); args.push(clean[k](b[k])); }
    // email_prefs: { invite, friend, relation, photo, meet } → on/off for each kind of email reminder.
    if (b.email_prefs && typeof b.email_prefs === "object") {
      const was = q(`SELECT ${Object.values(EMAIL_COLUMN).join(", ")} FROM users WHERE id = ?`).get(ctx.user.id);
      const off = [];
      for (const k of EMAIL_KINDS) if (k in b.email_prefs) {
        sets.push(EMAIL_COLUMN[k] + " = ?"); args.push(b.email_prefs[k] ? 1 : 0);
        if (was[EMAIL_COLUMN[k]] && !b.email_prefs[k]) off.push(k);
      }
      if (off.length && !ctx.user.is_demo) analytics.unsubscribed(off, "settings");
    }
    if ("work_email" in b && clean.work_email(b.work_email) !== ctx.user.work_email) sets.push("work_email_verified = 0");
    screen(b.name, b.bio, b.interests, b.title, b.institution);
    if (sets.length) q(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...args, ctx.user.id);
    return { user: selfUser(ctx.user.id) };
  }, true);

  route("POST", "/api/me/avatar", async (req, res, ctx) => {
    limit(req, "upload", 30, 3600e3);
    const file = await saveUpload(req);
    q("UPDATE users SET avatar = ? WHERE id = ?").run(file, ctx.user.id);
    return { avatar: file };
  }, true);

  /* ---------------- safety: block, report, delete account ---------------- */
  route("POST", "/api/blocks/(\\d+)", (req, res, ctx, m) => {
    const id = +m[1];
    if (id === ctx.user.id || !q("SELECT 1 FROM users WHERE id = ?").get(id)) throw new HttpError(400, "invalid_user");
    q("INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)").run(ctx.user.id, id);
    // Blocking ends any friendship or request between the two, and the relation on it (advisor/student and so on).
    const [fa, fb] = id < ctx.user.id ? [id, ctx.user.id] : [ctx.user.id, id];
    if (q("DELETE FROM friends WHERE a = ? AND b = ?").run(fa, fb).changes) { nudge(ctx.user.id); nudge(id); }
    return { blocked: true };
  }, true);
  route("DELETE", "/api/blocks/(\\d+)", (req, res, ctx, m) => {
    q("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").run(ctx.user.id, +m[1]);
    return { blocked: false };
  }, true);

  const REPORT_REASONS = ["spam", "harassment", "hate", "sexual", "violence", "impersonation", "fake", "other"];
  route("POST", "/api/reports", async (req, res, ctx) => {
    limit(req, "report", 30, 3600e3);
    const b = await json(req);
    const kind = String(b.kind || "");
    const target = str(b.target, 40, "target");
    const reason = REPORT_REASONS.includes(b.reason) ? b.reason : "other";
    let snapshot;
    if (kind === "user") { const u = userById(+target); if (!u) throw new HttpError(404, "not_found"); snapshot = { name: u.name, institution: u.institution, bio: u.bio, user_id: u.id }; }
    else if (kind === "message") { const x = q("SELECT * FROM messages WHERE id = ?").get(+target); if (!x || !access(x.room, ctx.user).read) throw new HttpError(404, "not_found"); snapshot = { body: x.body, room: x.room, user_id: x.user_id }; }
    else if (kind === "photo") { const x = q("SELECT * FROM photos WHERE id = ?").get(+target); if (!x) throw new HttpError(404, "not_found"); snapshot = { file: x.file, caption: x.caption, conf_id: x.conf_id, user_id: x.user_id }; }
    else if (kind === "group") { const x = q("SELECT * FROM groups WHERE id = ?").get(+target); if (!x) throw new HttpError(404, "not_found"); snapshot = { title: x.title, note: x.note, conf_id: x.conf_id, user_id: x.owner_id }; }
    else if (kind === "topic" || kind === "post") snapshot = forum.reportSnapshot(kind, target, ctx.user);
    else throw new HttpError(400, "invalid_kind");
    q("INSERT INTO reports (reporter_id, kind, target, reason, details, snapshot) VALUES (?, ?, ?, ?, ?, ?)")
      .run(ctx.user.id, kind, target, reason, str(b.details, 500, "details"), JSON.stringify(snapshot));
    return { ok: true };
  }, true);

  // Delete the account and everything the person added. Needs the password again.
  route("DELETE", "/api/me", async (req, res, ctx) => {
    limit(req, "delete", 5, 3600e3);
    const b = await json(req);
    const row = q("SELECT pass_hash, avatar FROM users WHERE id = ?").get(ctx.user.id);
    if (typeof b.password !== "string" || !checkPassword(b.password, row.pass_hash)) throw new HttpError(401, "wrong_credentials");
    const files = [row.avatar].concat(q("SELECT file FROM photos WHERE user_id = ?").all(ctx.user.id).map((p) => p.file), forum.filesOfUser(ctx.user.id)).filter((f) => f && f.startsWith("/uploads/"));
    const privateFiles = records.filesOfUser(ctx.user.id).concat(industry.filesOfUser(ctx.user.id)); // absolute paths outside /uploads
    db.exec("BEGIN");
    try {
      for (const g of q("SELECT id FROM groups WHERE owner_id = ?").all(ctx.user.id)) {
        q("DELETE FROM room_members WHERE room = ?").run("group:" + g.id);
        q("DELETE FROM messages WHERE room = ?").run("group:" + g.id);
      }
      const dm = "dm:%";
      for (const r of q("SELECT room FROM room_members WHERE user_id = ? AND room LIKE ?").all(ctx.user.id, dm)) {
        q("DELETE FROM messages WHERE room = ?").run(r.room);
        q("DELETE FROM room_members WHERE room = ?").run(r.room);
      }
      q("DELETE FROM users WHERE id = ?").run(ctx.user.id); // cascades to sessions, publications, attendance, groups, messages, photos, blocks
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    for (const f of files) fs.rm(path.join(dataDir, f), () => {});
    for (const f of privateFiles) fs.rm(f, () => {});
    invalidateStats();
    res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return { deleted: true };
  }, true);

  route("GET", "/api/admin/reports", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const status = query.get("status") === "resolved" ? "resolved" : "open";
    return { reports: q("SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 200").all(status).map((r) => Object.assign(r, {
      snapshot: registry.parseJson(r.snapshot, {}), reporter: r.reporter_id ? userById(r.reporter_id) : null,
      author: (() => { const sid = registry.parseJson(r.snapshot, {}).user_id; return sid ? userById(sid) : null; })(),
    })) };
  }, true);
  route("POST", "/api/admin/reports/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    const r = q("SELECT * FROM reports WHERE id = ?").get(+m[1]);
    if (!r) throw new HttpError(404, "not_found");
    const snap = registry.parseJson(r.snapshot, {});
    const done = [];
    if (b.remove) {
      if (r.kind === "message") q("DELETE FROM messages WHERE id = ?").run(+r.target);
      if (r.kind === "photo") { const p = q("SELECT file FROM photos WHERE id = ?").get(+r.target); q("DELETE FROM photos WHERE id = ?").run(+r.target); if (p) fs.rm(path.join(dataDir, p.file), () => {}); }
      if (r.kind === "topic" || r.kind === "post") forum.adminRemove(r.kind, r.target);
      if (r.kind === "group") { q("DELETE FROM room_members WHERE room = ?").run("group:" + r.target); q("DELETE FROM messages WHERE room = ?").run("group:" + r.target); q("DELETE FROM groups WHERE id = ?").run(+r.target); }
      done.push("removed");
    }
    if (b.ban && snap.user_id) {
      if (adminEmails.has(String((q("SELECT email FROM users WHERE id = ?").get(snap.user_id) || {}).email).toLowerCase())) throw new HttpError(400, "cannot_ban_admin");
      q("UPDATE users SET banned = 1 WHERE id = ?").run(snap.user_id);
      q("DELETE FROM sessions WHERE user_id = ?").run(snap.user_id);
      done.push("banned");
    }
    q("UPDATE reports SET status = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?").run(done.join(",") || "dismissed", now(), r.id);
    invalidateStats();
    return { ok: true, done };
  }, true);

  route("POST", "/api/me/verify-email", async (req, res, ctx) => {
    limit(req, "verify", 5, 3600e3);
    if (!ctx.user.work_email) throw new HttpError(400, "missing_work_email");
    const tok = crypto.randomBytes(24).toString("base64url");
    q("DELETE FROM email_tokens WHERE user_id = ?").run(ctx.user.id);
    q("INSERT INTO email_tokens (token_hash, user_id, email, expires_at) VALUES (?, ?, ?, ?)")
      .run(sha(tok), ctx.user.id, ctx.user.work_email, Date.now() + 2 * 864e5);
    const origin = process.env.PUBLIC_URL || `http://${req.headers.host}`;
    const link = `${origin}/api/verify-email?token=${tok}`;
    const sent = await sendMail({
      to: ctx.user.work_email,
      subject: "Confeine: confirm your work email / 确认您的工作邮箱",
      text: ((en, zh) => (q("SELECT lang FROM users WHERE id = ?").get(ctx.user.id).lang === "zh" ? zh + "\n" + en : en + "\n" + zh))(
        `Dear ${ctx.user.name},\n\nPlease confirm your work email address within 48 hours:\n${link}\n`,
        `${ctx.user.name}，您好：\n\n请点击以下链接确认您的工作邮箱（48 小时内有效）：\n${link}\n`),
    });
    if (sent) return { sent: true };
    // Local development without a mail service: hand the link back so it can be opened directly.
    if (process.env.NODE_ENV !== "production") return { sent: false, devLink: link };
    throw new HttpError(503, "mail_not_configured");
  }, true);

  // Unsubscribe link in every reminder email. Opening it only shows a button (link scanners open links too);
  // pressing it, or a mail app's one-click unsubscribe (POST), switches the emails off.
  // Every kind the digests carry (deadlines, new conferences and meetings too), so a per-kind link never unsubscribes from everything.
  const UNSUB_KIND = Object.assign({}, EMAIL_KIND_NAME, { all: ["所有提醒", "all reminders"] });
  function unsubPage(res, status, body) {
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confeine</title>
<style>:root{color-scheme:light dark}body{font:16px/1.6 system-ui,sans-serif;max-width:460px;margin:12vh auto;padding:0 16px;background:Canvas;color:CanvasText}
button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#e2563b;color:#fff;cursor:pointer}a{color:#e2563b}small{opacity:.7}</style></head><body>${body}</body></html>`);
  }
  function unsubParams(query) {
    const k = String(query.get("k") || "all");
    return { u: query.get("u") || "", t: query.get("t") || "", k: UNSUB_KIND[k] ? k : "all" };
  }
  route("GET", "/api/email/unsubscribe", (req, res, ctx, m, query) => {
    const { u, t, k } = unsubParams(query), [zh, en] = UNSUB_KIND[k];
    const action = "/api/email/unsubscribe?" + new URLSearchParams({ u, t, k });
    unsubPage(res, 200, `<h1>Unsubscribe</h1><p>Stop Confeine emails about ${escHtml(en)}?<br><small>不再向您发送 Confeine 的${escHtml(zh)}邮件？</small></p>
<form method="post" action="${escHtml(action)}"><button type="submit">Unsubscribe / 退订</button></form><p><small>You can turn them back on in <a href="/#/me">settings</a>. 以后可以在个人设置里重新打开。</small></p>`);
    return undefined;
  });
  route("POST", "/api/email/unsubscribe", (req, res, ctx, m, query) => {
    const { u, t, k } = unsubParams(query), [zh, en] = UNSUB_KIND[k];
    const ok = notifier.unsubscribe(u, t, k);
    if (ok) analytics.unsubscribed(ok, "link");
    if (!ok) { unsubPage(res, 400, `<h1>Invalid link</h1><p>This link is not valid. Please manage email reminders in <a href="/#/me">settings</a>.<br><small>链接无效，请在个人设置里管理邮件提醒。</small></p>`); return undefined; }
    unsubPage(res, 200, `<h1>Unsubscribed</h1><p>You will no longer receive emails about ${escHtml(en)}.<br><small>您将不再收到${escHtml(zh)}邮件。</small></p><p><small><a href="/#/me">Email settings / 邮件设置</a></small></p>`);
    return undefined;
  });

  route("GET", "/api/verify-email", (req, res, ctx, m, query) => {
    const row = q("SELECT * FROM email_tokens WHERE token_hash = ? AND expires_at > ?").get(sha(query.get("token") || ""), Date.now());
    let ok = false;
    if (row) {
      const u = q("SELECT work_email FROM users WHERE id = ?").get(row.user_id);
      if (u && u.work_email === row.email) { q("UPDATE users SET work_email_verified = 1 WHERE id = ?").run(row.user_id); ok = true; }
      q("DELETE FROM email_tokens WHERE token_hash = ?").run(row.token_hash);
    }
    res.writeHead(302, { Location: "/#/me?verified=" + (ok ? "1" : "0") });
    res.end();
    return undefined;
  });

  route("POST", "/api/me/publications", async (req, res, ctx) => {
    const b = await json(req);
    const title = str(b.title, 300, "title");
    if (!title) throw new HttpError(400, "missing_title");
    const year = b.year ? parseInt(b.year, 10) : null;
    if (year != null && (isNaN(year) || year < 1900 || year > 2100)) throw new HttpError(400, "invalid_year");
    const r = q("INSERT INTO publications (user_id, title, venue, year, url) VALUES (?, ?, ?, ?, ?)")
      .run(ctx.user.id, title, str(b.venue, 200, "venue"), year, url(b.url, "url"));
    return { id: Number(r.lastInsertRowid) };
  }, true);

  route("DELETE", "/api/me/publications/(\\d+)", (req, res, ctx, m) => {
    q("DELETE FROM publications WHERE id = ? AND user_id = ?").run(+m[1], ctx.user.id);
    return { ok: true };
  }, true);

  // OpenAlex (open scholarly data, CC0) stands in for Google Scholar, which has no API.
  async function openalex(pathAndQuery) {
    const r = await fetch("https://api.openalex.org" + pathAndQuery, {
      headers: { "User-Agent": "Confeine/1.0" }, signal: AbortSignal.timeout(12000),
    });
    if (r.status === 404) throw new HttpError(404, "openalex_not_found");
    if (!r.ok) throw new HttpError(502, "openalex_unavailable");
    return r.json();
  }
  const shortId = (id) => String(id || "").replace("https://openalex.org/", "");

  route("GET", "/api/openalex/authors", async (req, res, ctx, m, query) => {
    limit(req, "openalex", 60, 3600e3);
    const name = str(query.get("q"), 100, "q");
    if (!name) return { results: [] };
    const j = await openalex("/authors?per-page=8&search=" + encodeURIComponent(name));
    return {
      results: j.results.map((a) => ({
        id: shortId(a.id), name: a.display_name, orcid: (a.orcid || "").replace("https://orcid.org/", ""),
        institution: (a.last_known_institutions && a.last_known_institutions[0] || {}).display_name || "",
        works: a.works_count, citations: a.cited_by_count, h_index: (a.summary_stats || {}).h_index || 0,
        topics: (a.topics || []).slice(0, 3).map((t) => t.display_name),
      })),
    };
  }, true);

  route("POST", "/api/me/openalex", async (req, res, ctx) => {
    limit(req, "openalex", 60, 3600e3);
    const b = await json(req);
    let key = str(b.id, 60, "id");
    const orcid = str(b.orcid, 40, "orcid");
    if (!key && orcid) key = "orcid:" + orcid;
    if (!/^(A\d+|orcid:\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/.test(key)) throw new HttpError(400, "invalid_id");
    const a = await openalex("/authors/" + key);
    const works = await openalex("/works?per-page=20&sort=cited_by_count:desc&filter=author.id:" + shortId(a.id));
    db.exec("BEGIN");
    try {
      q("DELETE FROM publications WHERE user_id = ? AND source = 'openalex'").run(ctx.user.id);
      const ins = q("INSERT INTO publications (user_id, title, venue, year, url, citations, source) VALUES (?, ?, ?, ?, ?, ?, 'openalex')");
      for (const w of works.results) {
        if (!w.title) continue;
        const venue = ((w.primary_location || {}).source || {}).display_name || "";
        ins.run(ctx.user.id, w.title.slice(0, 300), venue.slice(0, 200), w.publication_year || null,
          w.doi || (w.primary_location || {}).landing_page_url || "", w.cited_by_count || 0);
      }
      const total = (a.topics || []).reduce((n, t) => n + (t.count || 0), 0) || 1;
      const topics = (a.topics || []).slice(0, 12).map((t) => ({ name: t.display_name, share: +(t.count / total).toFixed(3) }));
      q(`UPDATE users SET openalex_id = ?, citations = ?, h_index = ?, i10_index = ?, works = ?, topics = ?, metrics_updated = ?,
           orcid = CASE WHEN orcid = '' THEN ? ELSE orcid END WHERE id = ?`)
        .run(shortId(a.id), a.cited_by_count || 0, (a.summary_stats || {}).h_index || 0, (a.summary_stats || {}).i10_index || 0,
          a.works_count || 0, JSON.stringify(topics), now(), (a.orcid || "").replace("https://orcid.org/", ""), ctx.user.id);
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    return { user: selfUser(ctx.user.id), imported: works.results.length };
  }, true);

  // Sign-up and settings: suggest profile details from an ORCID iD and/or a university profile page.
  // Nothing is saved; the form shows what was found and the person edits it before saving.
  route("POST", "/api/profile/lookup", async (req) => {
    limit(req, "profile-lookup", 20, 3600e3);
    const b = await json(req);
    const orcid = str(b.orcid, 60, "orcid"), page = str(b.url, 500, "url");
    if (!orcid && !page) throw new HttpError(400, "missing_orcid");
    if (orcid && !normalizeOrcid(orcid)) throw new HttpError(400, "invalid_orcid");
    if (page) url(page, "url");
    const r = await profileFill.lookup({ orcid, url: page });
    const f = r.found;
    if (f.field && !FIELD_SUBS[f.field]) { delete f.field; delete f.sub; }
    if (f.field && f.sub && !FIELD_SUBS[f.field].has(f.sub)) f.sub = "";
    if (f.cohort) f.cohort = cohortDegree({ cohort: f.cohort }).cohort;
    if (!r.sources.length) throw new HttpError(r.notes.includes("orcid_not_found") ? 404 : 502, r.notes.includes("orcid_not_found") ? "orcid_not_found" : "lookup_unavailable");
    return r;
  });

  route("GET", "/api/users", (req, res, ctx, m, query) => {
    const where = [], args = [];
    const text = str(query.get("q"), 100, "q");
    if (text) {
      where.push("(u.name LIKE ? OR u.institution LIKE ? OR u.interests LIKE ? OR u.bio LIKE ?)");
      const like = "%" + text.replace(/[%_]/g, "") + "%";
      args.push(like, like, like, like);
    }
    if (query.get("field")) { where.push("u.field = ?"); args.push(query.get("field")); }
    if (query.get("country")) { where.push("u.country = ?"); args.push(query.get("country")); }
    // Who follows a conference is for members, as on the conference page.
    if (query.get("conf")) {
      if (!ctx.user) throw new HttpError(401, "login_required");
      where.push("u.id IN (SELECT user_id FROM attendance WHERE conf_id = ?)"); args.push(query.get("conf"));
    }
    where.push("u.banned = 0");
    where.push("u.id NOT IN (SELECT user_id FROM orgs)"); // organisation accounts are not scholars
    const hiddenUsers = blockedSet(ctx.user && ctx.user.id);
    const rows = q(`SELECT ${USER_COLS} FROM users u WHERE ${where.join(" AND ")}
                    ORDER BY u.citations DESC, u.id DESC LIMIT 200`).all(...args).filter((r) => !hiddenUsers.has(r.id));
    const going = q("SELECT conf_id FROM attendance WHERE user_id = ? AND status = 'going'");
    let users = rows.map((r) => Object.assign(publicUser(r), {
      going: going.all(r.id).map((g) => confCard(g.conf_id)).filter(Boolean), similarity: similarity(ctx.user, r.id),
    }));
    if (query.get("sort") === "similar" && ctx.user) {
      users = users.filter((u) => u.id !== ctx.user.id && u.similarity && u.similarity.score > 0)
        .sort((a, b) => b.similarity.score - a.similarity.score);
    }
    return { users: users.slice(0, 120) };
  });

  /* ---------- academic family tree: confirmed advisors and students ---------- */
  // A scholar's confirmed advisors and students as `viewer` may see them. Each scholar chooses whether
  // others see their advisors and their students; they always see their own. Blocked people are left out.
  // With asPublic, the owner sees their tree as everyone else does (for share images that leave the site).
  function lineageOf(userId, viewer, asPublic) {
    const owner = q("SELECT show_advisors, show_students, cohort, degree FROM users WHERE id = ?").get(userId);
    const self = !asPublic && !!viewer && viewer.id === userId;
    const hidden = { advisors: !self && !owner.show_advisors, students: !self && !owner.show_students };
    const block = blockedSet(viewer && viewer.id);
    const rows = q(`SELECT f.advisor, f.cohort AS rel_cohort, f.degree AS rel_degree, ${USER_COLS} FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
                    WHERE (f.a = ? OR f.b = ?) AND f.status = 'accepted' AND f.relation = 'advisor' AND f.relation_ok = 1 AND u.banned = 0
                    ORDER BY u.citations DESC, u.name`).all(userId, userId, userId).filter((r) => !block.has(r.id));
    const ph = q("SELECT * FROM placeholders WHERE created_by = ? ORDER BY id").all(userId).map((p) => placeholderOut(p, asPublic ? null : viewer));
    // cohort/degree: when the student started under that advisor, and for which degree.
    // Unless the link itself says otherwise, it's the student's own cohort from their profile.
    const card = (r) => {
      const student = r.advisor === userId ? r : owner;
      return Object.assign(publicUser(r), r.rel_cohort || r.rel_degree ? { cohort: r.rel_cohort, degree: r.rel_degree } : { cohort: student.cohort, degree: student.degree });
    };
    const byCohort = (x, y) => (y.cohort || 0) - (x.cohort || 0);
    return {
      advisors: hidden.advisors ? [] : rows.filter((r) => r.advisor === r.id).map(card).concat(ph.filter((p) => p.role === "advisor")),
      students: hidden.students ? [] : rows.filter((r) => r.advisor === userId).map(card).concat(ph.filter((p) => p.role === "student")).sort(byCohort),
      hidden,
    };
  }
  // A not-yet-registered advisor or student as shown in a tree. Whether it's being claimed is only
  // shown to the creator and to whoever claimed it.
  function placeholderOut(p, viewer) {
    const out = { placeholder: true, pid: p.id, role: p.role, name: p.name, institution: p.institution, created_by: p.created_by, cohort: p.cohort, degree: p.degree };
    if (viewer && p.claimed_by && (viewer.id === p.created_by || viewer.id === p.claimed_by)) {
      out.claim = { by_me: viewer.id === p.claimed_by, user: userById(p.claimed_by) };
    }
    return out;
  }
  // The people around me in the tree: my advisors, my students, and my advisors' other students (同门).
  function circleOf(viewer) {
    const mine = lineageOf(viewer.id, viewer);
    const real = (l) => l.filter((x) => !x.placeholder);
    const advisors = real(mine.advisors), students = real(mine.students);
    const seen = new Set([viewer.id]), siblings = [];
    for (const a of advisors) for (const s of real(lineageOf(a.id, viewer).students)) if (!seen.has(s.id)) { seen.add(s.id); siblings.push(s); }
    return { advisors, students, siblings };
  }
  // One level of the tree: the scholar, their advisors above and their students below, with how many
  // each of those has in turn, so the page can show where it goes deeper.
  route("GET", "/api/lineage/(\\d+)", (req, res, ctx, m, query) => {
    const u = q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(+m[1]) ? userById(+m[1]) : null;
    if (!u || blockedSet(ctx.user && ctx.user.id).has(u.id)) throw new HttpError(404, "user_not_found");
    // ?share=1: what a share image may show, i.e. exactly what the public sees (the owner's own
    // "hide my advisors/students" choice applies to them too), minus anyone the requester has blocked.
    const pub = query.get("share") === "1";
    const l = lineageOf(u.id, ctx.user, pub);
    const withCounts = (x) => { const k = lineageOf(x.id, ctx.user, pub); return Object.assign(x, { advisor_count: k.advisors.length, student_count: k.students.length }); };
    const real = (list) => list.filter((x) => !x.placeholder);
    // 同门: the other students of this scholar's advisors (each advisor's own privacy choice applies).
    const seen = new Set([u.id]), siblings = [];
    for (const a of real(l.advisors)) for (const x of real(lineageOf(a.id, ctx.user, pub).students)) if (!seen.has(x.id)) { seen.add(x.id); siblings.push(x); }
    const counts = (x) => x.placeholder ? x : withCounts(x);
    return { user: u, advisors: l.advisors.map(counts), students: l.students.map(counts), siblings: siblings.slice(0, 60).map(withCounts), hidden: l.hidden };
  });
  // My circle, for the conference page and invitations: advisors, students and 同门 (registered people only).
  route("GET", "/api/me/circle", (req, res, ctx) => circleOf(ctx.user), true);

  // Conferences my 师门 and friends are going to or interested in, so I can decide to come along.
  // Everyone here already lists the conference publicly on its page; this only gathers them for me.
  // My advisors/students/同门 come from circleOf (privacy choices and blocks apply); friends are confirmed
  // friendships. Each person carries their closest role to me (advisor > student > 同门 > friend) and the
  // travel group they're in, if any, so I can join the same one.
  route("GET", "/api/me/circle/conferences", (req, res, ctx) => {
    const me = ctx.user;
    const block = blockedSet(me.id);
    const c = circleOf(me);
    const people = new Map(); // user id -> { user, role, relation }
    const add = (u, role, relation) => { if (u && u.id !== me.id && !block.has(u.id) && !people.has(u.id)) people.set(u.id, { user: u, role, relation: relation || "" }); };
    c.advisors.forEach((u) => add(u, "advisor"));
    c.students.forEach((u) => add(u, "student"));
    c.siblings.forEach((u) => add(u, "sibling"));
    for (const r of q(`SELECT f.relation, f.relation_ok, ${USER_COLS} FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
                       WHERE (f.a = ? OR f.b = ?) AND f.status = 'accepted' AND u.banned = 0`).all(me.id, me.id, me.id)) {
      add(publicUser(r), "friend", r.relation_ok && r.relation !== "advisor" ? r.relation : "");
    }
    const out = { people: {}, conferences: [] };
    for (const [id, p] of people) out.people[id] = { role: p.role, relation: p.relation };
    if (!people.size) return out;
    const ids = [...people.keys()];
    const marks = ids.map(() => "?").join(",");
    const rows = q(`SELECT user_id, conf_id, status FROM attendance WHERE user_id IN (${marks}) ORDER BY created_at DESC`).all(...ids);
    const groups = new Map(); // "conf|user" -> group
    const myRooms = new Set(q("SELECT room FROM room_members WHERE user_id = ?").all(me.id).map((r) => r.room));
    for (const g of q(`SELECT g.id, g.conf_id, g.title, g.capacity, rm.user_id, (SELECT COUNT(*) FROM room_members x WHERE x.room = rm.room) members
                       FROM room_members rm JOIN groups g ON rm.room = 'group:' || g.id WHERE rm.user_id IN (${marks})`).all(...ids)) {
      groups.set(g.conf_id + "|" + g.user_id, { id: g.id, title: g.title, members: g.members, capacity: g.capacity, joined: myRooms.has("group:" + g.id) });
    }
    const mine = new Map(q("SELECT conf_id, status FROM attendance WHERE user_id = ?").all(me.id).map((r) => [r.conf_id, r.status]));
    const today = new Date().toISOString().slice(0, 10);
    const byConf = new Map();
    for (const r of rows) {
      const card = confCard(r.conf_id);
      if (!card || (card.end || card.start) < today) continue; // only what's still ahead
      if (!byConf.has(r.conf_id)) byConf.set(r.conf_id, { conf: card, people: [], status: mine.get(r.conf_id) || null });
      const p = people.get(r.user_id);
      byConf.get(r.conf_id).people.push(Object.assign({}, p.user, { role: p.role, relation: p.relation, status: r.status, group: groups.get(r.conf_id + "|" + r.user_id) || null }));
    }
    const RANK = { advisor: 0, student: 1, sibling: 2, friend: 3 };
    const weight = (x) => x.people.reduce((n, p) => n + (p.role === "advisor" ? 4 : p.role === "friend" ? 1 : 2) * (p.status === "going" ? 2 : 1), 0);
    for (const x of byConf.values()) {
      x.people.sort((a, b) => RANK[a.role] - RANK[b.role] || (a.status === "going" ? 0 : 1) - (b.status === "going" ? 0 : 1));
      x.weight = weight(x);
    }
    // Soonest first among the ones that matter most to me: weight in coarse steps, then date.
    out.conferences = [...byConf.values()].sort((a, b) => Math.min(b.weight, 8) - Math.min(a.weight, 8) || a.conf.start.localeCompare(b.conf.start));
    return out;
  }, true);

  // "People you may know", mainly right after sign-up: my advisor if they're already here, whoever put me
  // in their tree by name, and my advisor's other students (同门), same cohort first. Nothing here is
  // public: it only points people to each other, and any link still needs both sides to confirm.
  /* ---------- welcome steps after sign-up (#/welcome) ----------
     1. research fields (the cfp_fields subscriptions, PUT /api/me/cfp), 2. a few conferences to follow
     (POST /api/conferences/:id/attend), 3. colleagues. Every step can be skipped. */
  function parseFieldList(text) {
    const out = [];
    for (const part of String(text || "").split(",").slice(0, 20)) {
      const [field, sub] = part.split(":");
      if (FIELD_SUBS[field] && (!sub || FIELD_SUBS[field].has(sub))) out.push({ field, sub: sub || "" });
    }
    return out;
  }
  // Conferences to suggest: for the fields given, or else the fields I subscribe to (or my own field).
  route("GET", "/api/me/recommended", (req, res, ctx, m, query) => {
    const me = q("SELECT field, sub, country FROM users WHERE id = ?").get(ctx.user.id);
    let fields = parseFieldList(query.get("fields"));
    if (!fields.length) fields = q("SELECT field, sub FROM cfp_fields WHERE user_id = ?").all(ctx.user.id);
    if (!fields.length && me.field) fields = [{ field: me.field, sub: me.sub || "" }];
    const c = conferences();
    const loc = c.meta.countries[query.get("loc")] ? query.get("loc") : me.country;
    const items = search.recommend(c.index, { stats: computeStats(), countries: c.meta.countries }, { fields, loc, limit: parseInt(query.get("limit"), 10) || 12 });
    return { items, fields };
  }, true);
  // Scholars to connect with: in my fields first, then people following the conferences I follow.
  route("GET", "/api/me/colleagues", (req, res, ctx) => {
    const me = ctx.user, block = blockedSet(me.id);
    const linked = new Set(q("SELECT CASE WHEN a = ? THEN b ELSE a END o FROM friends WHERE a = ? OR b = ?").all(me.id, me.id, me.id).map((r) => r.o));
    const fields = q("SELECT DISTINCT field FROM cfp_fields WHERE user_id = ?").all(me.id).map((r) => r.field);
    const mine = q("SELECT field FROM users WHERE id = ?").get(me.id).field;
    if (mine && !fields.includes(mine)) fields.push(mine);
    const seen = new Set(), people = [];
    const add = (row, why, conf) => {
      if (!row || row.id === me.id || block.has(row.id) || linked.has(row.id) || seen.has(row.id)) return;
      seen.add(row.id); people.push({ user: publicUser(row), why, conf: conf ? confCard(conf) : null });
    };
    // Shared conferences first: the most concrete reason to meet.
    for (const r of q(`SELECT a.user_id, MIN(a.conf_id) conf, COUNT(*) n FROM attendance a JOIN attendance b ON b.conf_id = a.conf_id AND b.user_id = ?
                       WHERE a.user_id != ? GROUP BY a.user_id ORDER BY n DESC LIMIT 40`).all(me.id, me.id)) {
      add(q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ? AND u.banned = 0`).get(r.user_id), "conference", r.conf);
    }
    if (fields.length) {
      for (const row of q(`SELECT ${USER_COLS} FROM users u WHERE u.banned = 0 AND u.field IN (${fields.map(() => "?").join(",")})
                           ORDER BY (u.country = ?) DESC, u.citations DESC, u.id DESC LIMIT 60`).all(...fields, me.country || "")) add(row, "field");
    }
    return { people: people.slice(0, 12) };
  }, true);
  // Finished or skipped: the welcome steps are not offered again.
  route("POST", "/api/me/onboarding", (req, res, ctx) => {
    q("UPDATE users SET onboarding = 0 WHERE id = ?").run(ctx.user.id);
    return { onboarding: false };
  }, true);

  route("GET", "/api/me/suggestions", (req, res, ctx) => {
    const me = ctx.user;
    const block = blockedSet(me.id);
    const linked = new Set(q("SELECT CASE WHEN a = ? THEN b ELSE a END o FROM friends WHERE a = ? OR b = ?").all(me.id, me.id, me.id).map((r) => r.o));
    const skip = (id) => id === me.id || block.has(id) || linked.has(id);
    const sameInst = (x, y) => { const a = nameKey(x), b = nameKey(y); return !a || !b || a.includes(b) || b.includes(a); };
    const people = q("SELECT id, name, institution FROM users WHERE banned = 0").all();
    const myPh = q("SELECT * FROM placeholders WHERE created_by = ? AND role = 'advisor' AND claimed_by IS NULL").all(me.id);
    const myCohort = new Map(); // advisor name key -> my cohort under them
    const advisors = [];
    for (const p of myPh) {
      myCohort.set(nameKey(p.name), p.cohort || me.cohort);
      for (const u of people) {
        if (!skip(u.id) && nameKey(u.name) === nameKey(p.name) && sameInst(u.institution, p.institution)) {
          advisors.push({ user: userById(u.id), pid: p.id, name: p.name, cohort: p.cohort || me.cohort, degree: p.degree || me.degree });
        }
      }
    }
    const named = [];
    for (const p of q("SELECT * FROM placeholders WHERE created_by != ? AND claimed_by IS NULL").all(me.id)) {
      if (!block.has(p.created_by) && nameKey(p.name) === nameKey(me.name) && sameInst(p.institution, me.institution)) {
        named.push(Object.assign(placeholderOut(p, me), { by: userById(p.created_by) }));
      }
    }
    // If my advisor already added me by name, claiming that is the one step needed; don't offer both.
    const namedBy = new Set(named.filter((p) => p.role === "student").map((p) => p.created_by));
    for (let i = advisors.length - 1; i >= 0; i--) if (namedBy.has(advisors[i].user.id)) advisors.splice(i, 1);
    // 同门: students of my confirmed advisors (their own privacy choice applies), plus people who
    // named the same advisor when they signed up (if they let others see their advisors).
    const seen = new Set(), classmates = [];
    const addMate = (u, cohort, degree, via, mine) => {
      if (skip(u.id) || seen.has(u.id)) return;
      seen.add(u.id);
      classmates.push({ user: u, cohort, degree, via, same_cohort: !!cohort && cohort === mine });
    };
    const confirmed = lineageOf(me.id, me).advisors.filter((a) => !a.placeholder);
    for (const a of confirmed) {
      myCohort.set(nameKey(a.name), a.cohort);
      for (const st of lineageOf(a.id, me).students) if (!st.placeholder) addMate(st, st.cohort, st.degree, a.name, a.cohort);
    }
    const keys = [...myCohort.keys()].filter(Boolean);
    if (keys.length) {
      const insts = new Map(myPh.map((p) => [nameKey(p.name), p.institution]).concat(confirmed.map((a) => [nameKey(a.name), a.institution])));
      for (const p of q(`SELECT p.id, p.name, p.institution, p.created_by, COALESCE(p.cohort, u.cohort) AS cohort,
                                CASE WHEN p.degree != '' THEN p.degree ELSE u.degree END AS degree FROM placeholders p JOIN users u ON u.id = p.created_by
                         WHERE p.role = 'advisor' AND p.created_by != ? AND u.banned = 0 AND u.show_advisors = 1`).all(me.id)) {
        const k = nameKey(p.name);
        if (myCohort.has(k) && sameInst(p.institution, insts.get(k))) addMate(userById(p.created_by), p.cohort, p.degree, p.name, myCohort.get(k));
      }
    }
    classmates.sort((x, y) => (y.same_cohort - x.same_cohort) || ((y.cohort || 0) - (x.cohort || 0)));
    return { advisors: advisors.slice(0, 10), named: named.slice(0, 10), classmates: classmates.slice(0, 60), has_advisor: myPh.length + confirmed.length > 0 };
  }, true);

  // Add an advisor or student who isn't on Confeine yet.
  route("POST", "/api/placeholders", async (req, res, ctx) => {
    limit(req, "placeholder", 30, 3600e3);
    const b = await json(req);
    const name = str(b.name, 80, "name"), institution = str(b.institution, 120, "institution");
    if (!name) throw new HttpError(400, "missing_name");
    if (!["advisor", "student"].includes(b.role)) throw new HttpError(400, "invalid_relation");
    screen(name, institution);
    if (q("SELECT COUNT(*) n FROM placeholders WHERE created_by = ?").get(ctx.user.id).n >= 30) throw new HttpError(409, "too_many_placeholders");
    const { cohort, degree } = cohortDegree(b);
    const r = q("INSERT INTO placeholders (created_by, role, name, institution, cohort, degree) VALUES (?, ?, ?, ?, ?, ?)").run(ctx.user.id, b.role, name, institution, cohort, degree);
    return placeholderOut(q("SELECT * FROM placeholders WHERE id = ?").get(Number(r.lastInsertRowid)), ctx.user);
  }, true);
  function placeholderRow(id) {
    const p = q("SELECT * FROM placeholders WHERE id = ?").get(+id);
    if (!p) throw new HttpError(404, "not_found");
    return p;
  }
  route("DELETE", "/api/placeholders/(\\d+)", (req, res, ctx, m) => {
    const p = placeholderRow(m[1]);
    if (p.created_by !== ctx.user.id) throw new HttpError(403, "not_yours");
    q("DELETE FROM placeholders WHERE id = ?").run(p.id);
    if (p.claimed_by) nudge(ctx.user.id);
    return { ok: true };
  }, true);
  // "This is me": ask the person who added the placeholder to confirm.
  route("POST", "/api/placeholders/(\\d+)/claim", (req, res, ctx, m) => {
    limit(req, "claim", 20, 3600e3);
    const p = placeholderRow(m[1]);
    if (p.created_by === ctx.user.id) throw new HttpError(400, "invalid_user");
    if (blockedSet(ctx.user.id).has(p.created_by)) throw new HttpError(403, "blocked");
    if (p.claimed_by && p.claimed_by !== ctx.user.id) throw new HttpError(409, "already_claimed");
    q("UPDATE placeholders SET claimed_by = ? WHERE id = ?").run(ctx.user.id, p.id);
    nudge(p.created_by, { title: ctx.user.name, body: "says they are " + p.name + " in your academic lineage", data: { link: "#/friends" },
      email: { kind: "relation", actor: ctx.user.id, ref: "claim:" + p.id, link: "#/friends",
        zh: `${ctx.user.name} 表示其为您学术谱系中的“${p.name}”，请确认`, en: `${ctx.user.name} says they are ${p.name} in your academic lineage` } });
    return placeholderOut(q("SELECT * FROM placeholders WHERE id = ?").get(p.id), ctx.user);
  }, true);
  // The creator turns down a claim, or the claimer withdraws it.
  route("DELETE", "/api/placeholders/(\\d+)/claim", (req, res, ctx, m) => {
    const p = placeholderRow(m[1]);
    if (!p.claimed_by || ![p.created_by, p.claimed_by].includes(ctx.user.id)) throw new HttpError(404, "nothing_to_confirm");
    q("UPDATE placeholders SET claimed_by = NULL WHERE id = ?").run(p.id);
    nudge(p.created_by);
    return { ok: true };
  }, true);
  // The creator confirms: the placeholder becomes a real, confirmed advisor/student link between the two.
  route("POST", "/api/placeholders/(\\d+)/claim/approve", (req, res, ctx, m) => {
    const p = placeholderRow(m[1]);
    if (p.created_by !== ctx.user.id) throw new HttpError(403, "not_yours");
    if (!p.claimed_by) throw new HttpError(404, "nothing_to_confirm");
    const other = otherUser(p.claimed_by, ctx.user);
    const advisor = p.role === "advisor" ? other.id : ctx.user.id;
    const [a, bb] = pair(ctx.user.id, other.id);
    q(`INSERT INTO friends (a, b, requested_by, status, relation, advisor, relation_by, relation_ok, cohort, degree) VALUES (?, ?, ?, 'accepted', 'advisor', ?, ?, 1, ?, ?)
       ON CONFLICT(a, b) DO UPDATE SET status = 'accepted', relation = 'advisor', advisor = excluded.advisor, relation_by = excluded.relation_by, relation_ok = 1,
         cohort = excluded.cohort, degree = excluded.degree`)
      .run(a, bb, ctx.user.id, advisor, ctx.user.id, p.cohort, p.degree);
    q("DELETE FROM placeholders WHERE id = ?").run(p.id);
    dropPlaceholdersFor(friendRow(ctx.user.id, other.id));
    nudge(ctx.user.id);
    nudge(other.id, { title: ctx.user.name, body: "confirmed you in their academic lineage", data: { link: "#/tree/" + ctx.user.id } });
    return { ok: true, user: userById(other.id) };
  }, true);

  route("GET", "/api/users/(\\d+)", (req, res, ctx, m) => {
    const row = q(`SELECT ${USER_COLS} FROM users u WHERE id = ? AND banned = 0`).get(+m[1]);
    const u = publicUser(row);
    if (!u) throw new HttpError(404, "user_not_found");
    // Someone who blocked me isn't findable anywhere else on the site; their profile goes too.
    if (ctx.user && q("SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?").get(u.id, ctx.user.id)) throw new HttpError(404, "user_not_found");
    u.contact = contactFor(row, ctx.user);
    u.similarity = similarity(ctx.user, u.id);
    const rank = u.openalex_id ? q("SELECT COUNT(*) n FROM users WHERE openalex_id != '' AND citations > ?").get(u.citations).n + 1 : null;
    const fieldRank = u.openalex_id && u.field ? q("SELECT COUNT(*) n FROM users WHERE openalex_id != '' AND field = ? AND citations > ?").get(u.field, u.citations).n + 1 : null;
    u.rank = { overall: rank, field: fieldRank };
    const pubs = q("SELECT id, title, venue, year, url, citations, source FROM publications WHERE user_id = ? ORDER BY citations DESC, year DESC").all(u.id);
    const att = q("SELECT conf_id, status FROM attendance WHERE user_id = ?").all(u.id);
    // Conference photos this scholar appears in (approved tags only).
    const theirPhotos = q(`SELECT p.* FROM photo_tags t JOIN photos p ON p.id = t.photo_id
                           WHERE t.user_id = ? AND t.status = 'approved' ORDER BY p.id DESC LIMIT 24`).all(u.id);
    let together = null;
    if (ctx.user && ctx.user.id !== u.id) {
      // Conferences you both went to (or are both going to), and photos with both of you in them.
      const both = q(`SELECT p.* FROM photos p WHERE p.id IN (SELECT photo_id FROM photo_tags WHERE user_id = ? AND status = 'approved')
                        AND p.id IN (SELECT photo_id FROM photo_tags WHERE user_id = ? AND status = 'approved') ORDER BY p.id DESC LIMIT 24`).all(ctx.user.id, u.id);
      const ids = new Set(q(`SELECT a1.conf_id FROM attendance a1 JOIN attendance a2 ON a2.conf_id = a1.conf_id
                             WHERE a1.user_id = ? AND a2.user_id = ? AND a1.status = 'going' AND a2.status = 'going'`).all(ctx.user.id, u.id).map((r) => r.conf_id));
      for (const p of both) if (p.conf_id) ids.add(p.conf_id);
      together = { conferences: [...ids].map(confCard).filter(Boolean).sort((a, b) => b.start.localeCompare(a.start)), photos: both.map((p) => photoOut(p, ctx.user)) };
    }
    // Confirmed advisors and students (each scholar can hide either list from others); so is the number of friends.
    const relations = lineageOf(u.id, ctx.user);
    const friendCount = q("SELECT COUNT(*) n FROM friends WHERE (a = ? OR b = ?) AND status = 'accepted'").get(u.id, u.id).n;
    const friendship = ctx.user && ctx.user.id !== u.id ? friendView(friendRow(ctx.user.id, u.id), ctx.user.id) : null;
    return { user: u, publications: pubs, attendance: att.map((a) => Object.assign(a, { conf: confCard(a.conf_id) })),
      photos: theirPhotos.map((p) => photoOut(p, ctx.user)), together, friendship, relations, friend_count: friendCount };
  });


  /* ---------------- friends ---------------- */
  const DEGREES = new Set(["", "bachelor", "master", "phd", "postdoc"]);
  // Cohort = the year a student started with their advisor; degree = bachelor | master | phd | postdoc.
  function cohortDegree(b) {
    const y = Number(b.cohort), max = new Date().getUTCFullYear() + 1;
    const cohort = Number.isInteger(y) && y >= 1950 && y <= max ? y : null;
    const degree = DEGREES.has(b.degree) ? b.degree : "";
    return { cohort, degree };
  }
  // Names typed by hand: compare without case, spaces, punctuation or titles ("Prof. Lee Wei" = "lee wei").
  function nameKey(s) {
    return String(s || "").toLowerCase().replace(/\b(prof|professor|dr|assoc|associate|asst|assistant)\b\.?/g, "")
      .replace(/(副教授|教授|博士|老师|导师)/g, "").replace(/[\s.,'’\-·()（）]/g, "");
  }
  // Once an advisor/student link is confirmed, the by-name stand-ins either side kept for the other go away.
  function dropPlaceholdersFor(row) {
    const studentId = row.advisor === row.a ? row.b : row.a, advisorId = row.advisor;
    const names = q("SELECT id, name FROM users WHERE id IN (?, ?)").all(studentId, advisorId);
    const nm = (id) => nameKey((names.find((n) => n.id === id) || {}).name);
    for (const p of q("SELECT id, name, role, created_by FROM placeholders WHERE created_by IN (?, ?) AND claimed_by IS NULL").all(studentId, advisorId)) {
      const target = p.created_by === studentId && p.role === "advisor" ? advisorId : p.created_by === advisorId && p.role === "student" ? studentId : 0;
      if (target && nameKey(p.name) === nm(target)) q("DELETE FROM placeholders WHERE id = ?").run(p.id);
    }
  }
  const RELATIONS = new Set(["colleague", "friend", "partner", "coauthor", "classmate", "advisor"]);
  // How a proposed relation reads to the person asked to confirm it (advisor = "you are my advisor").
  const RELATION_ZH = { colleague: "同事", friend: "朋友", partner: "伴侣", coauthor: "合作者", classmate: "同学", advisor: "您是其导师", student: "您是其学生" };
  const RELATION_EN = { colleague: "colleagues", friend: "friends", partner: "partners", coauthor: "co-authors", classmate: "classmates", advisor: "you are their advisor", student: "you are their student" };
  const pair = (x, y) => (x < y ? [x, y] : [y, x]);
  // The cohort of an advisor/student link: what the link says, else the student's own from their profile.
  function relCohort(row) {
    const f = q("SELECT cohort, degree FROM friends WHERE a = ? AND b = ?").get(row.a, row.b) || {};
    if (f.cohort || f.degree) return { cohort: f.cohort, degree: f.degree };
    const s = q("SELECT cohort, degree FROM users WHERE id = ?").get(row.advisor === row.a ? row.b : row.a) || {};
    return { cohort: s.cohort ?? null, degree: s.degree || "" };
  }
  function friendRow(x, y) { const [a, b] = pair(x, y); return q("SELECT * FROM friends WHERE a = ? AND b = ?").get(a, b); }
  // How a friendship looks to `me`: the relation as seen from my side ("advisor" = they are my advisor).
  function friendView(row, me) {
    if (!row) return { status: "none" };
    const other = row.a === me ? row.b : row.a;
    const status = row.status === "accepted" ? "friends" : row.requested_by === me ? "outgoing" : "incoming";
    let relation = row.relation;
    if (relation === "advisor") relation = row.advisor === other ? "advisor" : "student";
    const extra = row.relation === "advisor" ? relCohort(row) : {};
    return Object.assign({ status, relation, relation_ok: !!row.relation_ok, relation_by_me: row.relation_by === me, since: row.created_at }, extra);
  }
  // Counts that drive the badge: photo tags, friend requests and invitations waiting for an answer.
  function pendingCounts(userId) {
    return {
      tags: pendingTagCount(userId),
      friends: q("SELECT COUNT(*) n FROM friends WHERE (a = ? OR b = ?) AND status = 'pending' AND requested_by != ?").get(userId, userId, userId).n
        + q("SELECT COUNT(*) n FROM friends WHERE (a = ? OR b = ?) AND status = 'accepted' AND relation != '' AND relation_ok = 0 AND relation_by != ?").get(userId, userId, userId).n
        + q("SELECT COUNT(*) n FROM placeholders WHERE created_by = ? AND claimed_by IS NOT NULL").get(userId).n,
      // Invitations from people on either side of a block are hidden from the list, so they don't count either.
      deadlines: deadlines.unseen(userId),
      invites: (() => { const hidden = blockedSet(userId); return q("SELECT from_user FROM invites WHERE to_user = ? AND status = 'pending'").all(userId).filter((r) => !hidden.has(r.from_user)).length; })(),
      meetings: onsite.pendingMeetings(userId),
      // Unread replies, mentions, answers and speaker invitations in conference forums.
      forum: forum.unreadCount(userId),
      // Collaboration proposals from verified organisations, waiting for my answer.
      collab: features.enterprise() ? industry.pendingFor(userId) : 0,
      // Paid consultations waiting for me: requests to answer or start, payments to make, completions to confirm.
      consult: consult && features.enterprise() ? consult.pendingFor(userId) : 0,
    };
  }
  // Tell someone's open pages (badge) and phones about something new for them.
  function nudge(userId, note) {
    const data = `event: pending\ndata: ${JSON.stringify(pendingCounts(userId))}\n\n`;
    for (const st of streams.get(userId) || []) st.res.write(data);
    if (!note) return;
    if (note.email) notifier.enqueue(userId, note.email);
    const devices = q("SELECT token, platform FROM devices WHERE user_id = ?").all(userId);
    if (devices.length) pusher.send(devices, note).then((bad) => { for (const t of bad) q("DELETE FROM devices WHERE token = ?").run(t); }).catch(() => {});
  }
  function otherUser(id, me) {
    const row = q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ? AND u.banned = 0`).get(+id || 0);
    if (!row) throw new HttpError(404, "user_not_found");
    if (row.id === me.id) throw new HttpError(400, "cannot_befriend_yourself");
    if (blockedSet(me.id).has(row.id)) throw new HttpError(403, "blocked");
    return row;
  }
  function makeFriends(x, y, requestedBy) {
    const [a, b] = pair(x, y);
    q(`INSERT INTO friends (a, b, requested_by, status) VALUES (?, ?, ?, 'accepted')
       ON CONFLICT(a, b) DO UPDATE SET status = 'accepted'`).run(a, b, requestedBy);
  }

  route("GET", "/api/friends", (req, res, ctx) => {
    const me = ctx.user.id;
    const rows = q(`SELECT f.a, f.b, f.requested_by, f.status, f.relation, f.advisor, f.relation_by, f.relation_ok, f.created_at, ${USER_COLS} FROM friends f JOIN users u ON u.id = CASE WHEN f.a = ? THEN f.b ELSE f.a END
                    WHERE (f.a = ? OR f.b = ?) AND u.banned = 0 ORDER BY f.created_at DESC`).all(me, me, me);
    const out = { friends: [], incoming: [], outgoing: [], claims: [] };
    // Someone says they are an advisor or student I added by name: waiting for me to confirm.
    for (const p of q("SELECT * FROM placeholders WHERE created_by = ? AND claimed_by IS NOT NULL").all(me)) {
      const o = placeholderOut(p, ctx.user);
      if (o.claim && o.claim.user && !blockedSet(me).has(o.claim.user.id)) out.claims.push(o);
    }
    for (const r of rows) {
      const v = friendView(r, me);
      const item = Object.assign({ user: publicUser(r) }, v);
      (v.status === "friends" ? out.friends : v.status === "incoming" ? out.incoming : out.outgoing).push(item);
    }
    return out;
  }, true);

  // Send a friend request (accepts theirs if they already asked). Optional relation proposal.
  route("POST", "/api/friends/(\\d+)", async (req, res, ctx, m) => {
    limit(req, "friend", 60, 3600e3);
    const other = otherUser(m[1], ctx.user);
    if (!industry.mayContact(ctx.user.id, other.id)) throw new HttpError(403, "organisation_contact");
    const b = await json(req);
    const row = friendRow(ctx.user.id, other.id);
    if (row && row.status === "accepted") return friendView(row, ctx.user.id);
    if (row && row.requested_by !== ctx.user.id) {
      q("UPDATE friends SET status = 'accepted' WHERE a = ? AND b = ?").run(row.a, row.b);
      nudge(other.id, { title: ctx.user.name, body: "accepted your friend request on Confeine", data: { link: "#/u/" + ctx.user.id } });
    } else if (!row) {
      const [a, bb] = pair(ctx.user.id, other.id);
      q("INSERT INTO friends (a, b, requested_by, status) VALUES (?, ?, ?, 'pending')").run(a, bb, ctx.user.id);
      nudge(other.id, { title: ctx.user.name, body: "wants to be your friend on Confeine", data: { link: "#/friends" },
        email: { kind: "friend", actor: ctx.user.id, ref: "friend:" + ctx.user.id, link: "#/friends",
          zh: `${ctx.user.name} 请求添加您为好友`, en: `${ctx.user.name} sent you a friend request` } });
    }
    if (b.relation) setRelation(ctx.user, other.id, str(b.relation, 20, "relation"), b);
    return friendView(friendRow(ctx.user.id, other.id), ctx.user.id);
  }, true);

  // Remove a friend, cancel my request or decline theirs.
  route("DELETE", "/api/friends/(\\d+)", (req, res, ctx, m) => {
    const [a, b] = pair(ctx.user.id, +m[1]);
    q("DELETE FROM friends WHERE a = ? AND b = ?").run(a, b);
    return { status: "none" };
  }, true);

  // Propose how we know each other. relation: colleague | friend | partner | coauthor | classmate | advisor (they are my advisor) | student (they are my student) | "" (none).
  // For advisor/student, `extra` may give the student's cohort (year they started) and degree; the other side confirms those too.
  function setRelation(me, otherId, relation, extra) {
    const row = friendRow(me.id, otherId);
    if (!row) throw new HttpError(404, "not_friends");
    if (!relation) { q("UPDATE friends SET relation = '', advisor = NULL, relation_by = NULL, relation_ok = 0, cohort = NULL, degree = '' WHERE a = ? AND b = ?").run(row.a, row.b); return; }
    const kind = relation === "student" ? "advisor" : relation;
    if (!RELATIONS.has(kind)) throw new HttpError(400, "invalid_relation");
    const advisor = relation === "advisor" ? otherId : relation === "student" ? me.id : null;
    const { cohort, degree } = kind === "advisor" ? cohortDegree(extra || {}) : { cohort: null, degree: "" };
    q("UPDATE friends SET relation = ?, advisor = ?, relation_by = ?, relation_ok = 0, cohort = ?, degree = ? WHERE a = ? AND b = ?").run(kind, advisor, me.id, cohort, degree, row.a, row.b);
    if (row.status === "accepted") nudge(otherId, { title: me.name, body: "asked you to confirm your relationship", data: { link: "#/friends" },
      email: { kind: "relation", actor: me.id, ref: "relation:" + me.id, link: "#/friends",
        zh: `${me.name} 请您确认双方的关系（${RELATION_ZH[relation] || relation}）`, en: `${me.name} asked you to confirm your relationship (${RELATION_EN[relation] || relation})` } });
  }
  route("PUT", "/api/friends/(\\d+)/relation", async (req, res, ctx, m) => {
    const other = otherUser(m[1], ctx.user);
    const b = await json(req);
    setRelation(ctx.user, other.id, str(b.relation, 20, "relation"), b);
    return friendView(friendRow(ctx.user.id, other.id), ctx.user.id);
  }, true);
  route("POST", "/api/friends/(\\d+)/relation/confirm", (req, res, ctx, m) => {
    otherUser(m[1], ctx.user); // not with someone blocked
    const row = friendRow(ctx.user.id, +m[1]);
    if (!row || row.status !== "accepted" || !row.relation || row.relation_by === ctx.user.id) throw new HttpError(404, "nothing_to_confirm");
    q("UPDATE friends SET relation_ok = 1 WHERE a = ? AND b = ?").run(row.a, row.b);
    if (row.relation === "advisor") dropPlaceholdersFor(row);
    return friendView(friendRow(ctx.user.id, +m[1]), ctx.user.id);
  }, true);

  // A photo of the two of us, not tied to a conference (or tied to one with ?conf=).
  route("POST", "/api/friends/(\\d+)/photos", async (req, res, ctx, m, query) => {
    limit(req, "upload", 30, 3600e3);
    const other = otherUser(m[1], ctx.user);
    const row = friendRow(ctx.user.id, other.id);
    if (!row || row.status !== "accepted") throw new HttpError(403, "not_friends");
    const confId = str(query.get("conf"), 80, "conf");
    if (confId) conf(confId);
    const caption = str(query.get("caption"), 140, "caption");
    screen(caption);
    const file = await saveUpload(req);
    const id = Number(q("INSERT INTO photos (conf_id, user_id, file, caption) VALUES (?, ?, ?, ?)").run(confId || "", ctx.user.id, file, caption).lastInsertRowid);
    q("INSERT INTO photo_tags (photo_id, user_id, tagged_by, status) VALUES (?, ?, ?, 'approved')").run(id, ctx.user.id, ctx.user.id);
    q("INSERT INTO photo_tags (photo_id, user_id, tagged_by, status) VALUES (?, ?, ?, 'pending')").run(id, other.id, ctx.user.id);
    nudge(other.id, { title: ctx.user.name, body: "shared a photo of you two", data: { link: "#/messages" },
      email: { kind: "photo", actor: ctx.user.id, ref: "tag:" + id, link: "#/messages",
        zh: `${ctx.user.name} 分享了与您的合影，请确认是否显示`, en: `${ctx.user.name} shared a photo of you together. Please confirm whether to show it.` } });
    return { id, file };
  }, true);

  /* ---------------- conference invitations ---------------- */
  function inviteOut(inv, viewer) {
    const from = q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ?`).get(inv.from_user);
    const g = inv.group_id && q("SELECT * FROM groups WHERE id = ?").get(inv.group_id);
    return { id: inv.id, conf_id: inv.conf_id, conf: confCard(inv.conf_id), from: publicUser(from), status: inv.status, created_at: inv.created_at,
      group: g ? { id: g.id, title: g.title, members: q("SELECT COUNT(*) n FROM room_members WHERE room = ?").get("group:" + g.id).n, capacity: g.capacity } : null };
  }
  // The travel group invitees join: the one I'm in for this conference, or a new one.
  function inviteGroup(user, confId, b) {
    if (b.group === "none") return null;
    const mine = q(`SELECT g.id FROM groups g JOIN room_members rm ON rm.room = 'group:' || g.id AND rm.user_id = ?
                    WHERE g.conf_id = ? ORDER BY g.id LIMIT 1`).get(user.id, confId);
    if (mine) return mine.id;
    if (b.group !== "new") return null;
    const title = str(b.group_title, 80, "group_title") || user.name + " +";
    screen(title);
    const gid = Number(q("INSERT INTO groups (conf_id, owner_id, title, capacity) VALUES (?, ?, ?, ?)").run(confId, user.id, title, 12).lastInsertRowid);
    join("group:" + gid, user.id);
    q("INSERT INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'going') ON CONFLICT(user_id, conf_id) DO UPDATE SET status = 'going'").run(user.id, confId);
    join("conf:" + confId, user.id);
    return gid;
  }
  // Saying yes: mark the conference, join its discussion and the inviter's group.
  function acceptInvite(inv, user, status) {
    const st = status === "interested" ? "interested" : "going";
    q(`INSERT INTO attendance (user_id, conf_id, status) VALUES (?, ?, ?)
       ON CONFLICT(user_id, conf_id) DO UPDATE SET status = CASE WHEN attendance.status = 'going' THEN 'going' ELSE excluded.status END`).run(user.id, inv.conf_id, st);
    join("conf:" + inv.conf_id, user.id);
    let room = null;
    const g = inv.group_id && q("SELECT * FROM groups WHERE id = ?").get(inv.group_id);
    if (g && st === "going") {
      room = "group:" + g.id;
      if (!isMember(room, user.id) && q("SELECT COUNT(*) n FROM room_members WHERE room = ?").get(room).n < g.capacity) {
        join(room, user.id);
        postMessage(room, user.id, "👋 " + user.name + " joined", true);
      } else if (!isMember(room, user.id)) room = null;
    }
    invalidateStats();
    return { status: st, room };
  }

  // Invite scholars on the site (by id: from search or from my friends).
  route("POST", "/api/conferences/([^/]+)/invites", async (req, res, ctx, m) => {
    limit(req, "invite", 100, 3600e3);
    const id = decodeURIComponent(m[1]);
    const c = conf(id);
    const b = await json(req);
    const ids = [...new Set((Array.isArray(b.user_ids) ? b.user_ids : []).map(Number).filter(Boolean))].slice(0, 50);
    if (!ids.length) throw new HttpError(400, "nobody_to_invite");
    const groupId = inviteGroup(ctx.user, id, b);
    const hidden = blockedSet(ctx.user.id);
    let sent = 0;
    for (const uid of ids) {
      if (uid === ctx.user.id || hidden.has(uid) || !q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(uid)) continue;
      if (q("SELECT 1 FROM invites WHERE conf_id = ? AND from_user = ? AND to_user = ? AND status = 'pending'").get(id, ctx.user.id, uid)) continue;
      q("INSERT INTO invites (conf_id, from_user, to_user, group_id) VALUES (?, ?, ?, ?)").run(id, ctx.user.id, uid, groupId);
      const invId = Number(q("SELECT last_insert_rowid() id").get().id);
      nudge(uid, { title: ctx.user.name, body: `invites you to ${c.acronym} ${c.year}`, data: { link: "#/messages" },
        email: { kind: "invite", actor: ctx.user.id, ref: "invite:" + invId, link: "#/messages",
          zh: `${ctx.user.name} 邀请您参加 ${c.acronym} ${c.year}`, en: `${ctx.user.name} invites you to ${c.acronym} ${c.year}` } });
      sent++;
    }
    return { sent, group_id: groupId };
  }, true);

  // A link for people who aren't on Confeine yet (or anyone): opening it, signing up and saying yes
  // marks the conference, joins my group and makes us friends.
  route("POST", "/api/conferences/([^/]+)/invite-link", async (req, res, ctx, m) => {
    limit(req, "invite", 100, 3600e3);
    const id = decodeURIComponent(m[1]);
    conf(id);
    const b = await json(req);
    const groupId = inviteGroup(ctx.user, id, b);
    let inv = q("SELECT * FROM invites WHERE conf_id = ? AND from_user = ? AND token IS NOT NULL AND group_id IS ?").get(id, ctx.user.id, groupId);
    if (!inv) {
      const token = crypto.randomBytes(9).toString("base64url");
      q("INSERT INTO invites (conf_id, from_user, token, group_id) VALUES (?, ?, ?, ?)").run(id, ctx.user.id, token, groupId);
      inv = q("SELECT * FROM invites WHERE token = ?").get(token);
    }
    return { token: inv.token, group_id: groupId };
  }, true);

  route("GET", "/api/invites", (req, res, ctx) => {
    const rows = q("SELECT * FROM invites WHERE to_user = ? AND status = 'pending' ORDER BY id DESC LIMIT 50").all(ctx.user.id);
    const hidden = blockedSet(ctx.user.id);
    return { invites: rows.filter((r) => !hidden.has(r.from_user) && confCard(r.conf_id)).map((r) => inviteOut(r, ctx.user)) };
  }, true);
  route("POST", "/api/invites/(\\d+)/(accept|decline)", async (req, res, ctx, m) => {
    const inv = q("SELECT * FROM invites WHERE id = ? AND to_user = ?").get(+m[1], ctx.user.id);
    if (!inv) throw new HttpError(404, "invite_not_found");
    if (inv.status !== "pending") throw new HttpError(409, "invite_answered");
    if (m[2] === "decline") { q("UPDATE invites SET status = 'declined' WHERE id = ?").run(inv.id); return { ok: true }; }
    checkInviter(inv, ctx.user);
    const out = acceptInvite(inv, ctx.user, (await json(req)).status);
    q("UPDATE invites SET status = 'accepted' WHERE id = ?").run(inv.id);
    nudge(inv.from_user, { title: ctx.user.name, body: "accepted your invitation", data: { link: "#/c/" + inv.conf_id } });
    return out;
  }, true);

  // The page behind an invitation link (public, so people can see it before signing up).
  function linkInvite(token) {
    const inv = /^[A-Za-z0-9_-]{8,40}$/.test(token || "") && q("SELECT * FROM invites WHERE token = ?").get(token);
    if (!inv || !confCard(inv.conf_id)) throw new HttpError(404, "invite_not_found");
    // A suspended inviter's links stop working.
    if (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(inv.from_user)) throw new HttpError(404, "invite_not_found");
    return inv;
  }
  // Saying yes needs the inviter to still be around and neither of you to have blocked the other.
  function checkInviter(inv, user) {
    if (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(inv.from_user)) throw new HttpError(404, "invite_not_found");
    if (blockedSet(user.id).has(inv.from_user)) throw new HttpError(403, "blocked");
  }
  route("GET", "/api/join/([^/]+)", (req, res, ctx, m) => ({ invite: inviteOut(linkInvite(m[1]), ctx.user) }));
  function acceptLink(inv, user, status) {
    checkInviter(inv, user);
    const out = acceptInvite(inv, user, status);
    if (inv.from_user !== user.id) {
      if (!blockedSet(user.id).has(inv.from_user)) makeFriends(user.id, inv.from_user, inv.from_user);
      q("UPDATE invites SET uses = uses + 1 WHERE id = ?").run(inv.id);
      nudge(inv.from_user, { title: user.name, body: "joined from your invitation", data: { link: "#/u/" + user.id } });
    }
    return out;
  }
  route("POST", "/api/join/([^/]+)", async (req, res, ctx, m) => acceptLink(linkInvite(m[1]), ctx.user, (await json(req)).status), true);

  /* ---------------- at the conference: programme, meetings, business cards (server/onsite.js) ---------------- */
  // A live event (schedule change, reminder, card exchange) for someone's open pages.
  function sendEvent(userId, event, payload) {
    const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const st of streams.get(userId) || []) st.res.write(data);
  }
  const onsite = onsiteMod.install({ route, q, db, json, str, conf, confCard, HttpError, limit, screen, blockedSet, publicUser, USER_COLS, nudge, sendEvent,
    makeFriends, friendRow, friendView, contactFor, registry, clock: opts.clock, confById: (id) => conferences().byId.get(id) });
  if (opts.onsiteTimer !== false) setInterval(() => { try { onsite.tick(); } catch (e) { console.error("[onsite]", e); } }, 60e3).unref();

  const FIELD_SUBS = (() => {
    const data = JSON.parse(fs.readFileSync(confPath, "utf8"));
    return Object.fromEntries(data.fields.map((f) => [f.id, new Set(f.subs.map((s) => s.id))]));
  })();
  /* ---------------- conference submissions: new listings and updates from organizers (server/organizers.js) ---------------- */
  const organizers = organizersMod.install({ route, q, db, json, str, url, conf, conferences, confCard, HttpError, limit, registry, touchRegistry, isBlocked, isDay, aoe, now,
    saveUpload, userById, nudge, sendMail, adminEmails, screen, requireAdmin: (ctx) => requireAdmin(ctx), publicUrl: opts.publicUrl || process.env.PUBLIC_URL,
    onsite: Object.assign({ validTz: onsiteMod.validTz }, onsite), readBody, dataDir, ai, fetchSite: opts.fetchSite });
  if (opts.programmesDir !== false) organizers.seedProgrammes(opts.programmesDir || path.join(ROOT, "data", "programmes"));
  /* ---------------- submission coaching inquiries ----------------
     "Planning to submit here?" on a conference page: a scholar (or a signed-out visitor) asks for help with a
     manuscript or a talk. Saved for the data center, and emailed to the admins (COACHING_EMAIL, else ADMIN_EMAILS). */
  const COACH_STAGES = ["idea", "drafting", "draft_ready", "revising", "accepted"];
  const COACH_SERVICES = ["review", "language", "fit", "presentation", "other"];
  const COACH_STATUS = ["new", "contacted", "closed"];
  const coachInbox = () => (opts.coachingEmail || process.env.COACHING_EMAIL || [...adminEmails].join(",")).split(",").map((e) => e.trim()).filter(Boolean);
  route("POST", "/api/conferences/([^/]+)/coaching", async (req, res, ctx, m) => {
    limit(req, "coaching", 5, 3600e3);
    const id = decodeURIComponent(m[1]);
    const c = conf(id);
    const b = await json(req);
    if (b.website) return { ok: true }; // a form field people never see: only bots fill it in
    const name = str(b.name, 80, "name"), email = str(b.email, 200, "email").toLowerCase();
    if (!name) throw new HttpError(400, "missing_name");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "invalid_email");
    if (!b.consent) throw new HttpError(400, "missing_consent");
    const institution = str(b.institution, 120, "institution"), message = str(b.message, 2000, "message");
    const stage = COACH_STAGES.includes(b.stage) ? b.stage : "";
    const services = (Array.isArray(b.services) ? b.services : []).filter((x) => COACH_SERVICES.includes(x));
    if (!services.length && !message) throw new HttpError(400, "missing_message");
    screen(name, institution, message);
    const lang = b.lang === "zh" ? "zh" : "en";
    const r = q(`INSERT INTO coaching_requests (user_id, conf_id, name, email, institution, stage, services, message, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(ctx.user ? ctx.user.id : null, id, name, email, institution, stage, JSON.stringify(services), message, lang);
    const to = coachInbox();
    for (const addr of to) Promise.resolve().then(() => sendMail({
      to: addr, headers: { "Reply-To": email },
      subject: `Confeine: coaching request for ${c.acronym} ${c.year} from ${name}`,
      text: `${name} <${email}>${institution ? " · " + institution : ""}${ctx.user ? " · user #" + ctx.user.id : " · not signed in"}\n` +
        `Conference: ${c.acronym} ${c.year} (${c.name})\nStage: ${stage || "-"}\nWants: ${services.join(", ") || "-"}\n\n${message}\n\n` +
        `Reply to this email to answer. The request is also in the data center under "Coaching".\n`,
    })).catch((e) => console.error("[coaching mail]", e.message));
    return { ok: true, id: Number(r.lastInsertRowid) };
  });
  /* ---------------- feedback and problem reports from anyone (server/feedback.js) ---------------- */
  const feedback = feedbackMod.install({ route, q, db, str, HttpError, limit, screen, readBody, dataDir, sendMail, adminEmails, userById,
    requireAdmin: (ctx) => requireAdmin(ctx), publicUrl: opts.publicUrl || process.env.PUBLIC_URL, inbox: opts.feedbackEmail });
  route("GET", "/api/admin/coaching", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const status = COACH_STATUS.includes(query.get("status")) ? query.get("status") : null;
    const rows = status ? q("SELECT * FROM coaching_requests WHERE status = ? ORDER BY id DESC LIMIT 300").all(status)
      : q("SELECT * FROM coaching_requests ORDER BY id DESC LIMIT 300").all();
    return { requests: rows.map((r) => {
      const c = conferences().byId.get(r.conf_id);
      return Object.assign(r, { services: registry.parseJson(r.services, []), conf: c ? { id: c.id, acronym: c.acronym, year: c.year, name: c.name, deadlines: c.deadlines || [] } : { id: r.conf_id } });
    }) };
  }, true);
  route("POST", "/api/admin/coaching/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    const r = q("SELECT id FROM coaching_requests WHERE id = ?").get(+m[1]);
    if (!r) throw new HttpError(404, "not_found");
    if (b.status != null && !COACH_STATUS.includes(b.status)) throw new HttpError(400, "invalid_status");
    q("UPDATE coaching_requests SET status = COALESCE(?, status), admin_note = COALESCE(?, admin_note), updated_at = ? WHERE id = ?")
      .run(b.status || null, b.note == null ? null : str(b.note, 1000, "note"), now(), r.id);
    return { ok: true };
  }, true);

  /* ---------------- admin: registry, tracker, review ---------------- */
  route("GET", "/api/admin/overview", (req, res, ctx) => {
    requireAdmin(ctx);
    const one = (sql, ...a) => q(sql).get(...a);
    return {
      series: one("SELECT COUNT(*) n FROM series").n,
      tracked: one("SELECT COUNT(*) n FROM series WHERE tracking = 1").n,
      editions: one("SELECT COUNT(*) n FROM editions WHERE status != 'cancelled'").n,
      upcoming: one("SELECT COUNT(*) n FROM editions WHERE end >= ? AND status != 'cancelled'", new Date().toISOString().slice(0, 10)).n,
      verified30: one("SELECT COUNT(*) n FROM editions WHERE verified_at >= ?", new Date(Date.now() - 30 * 864e5).toISOString()).n,
      reviews: one("SELECT COUNT(*) n FROM review_items WHERE status = 'pending'").n,
      submissions: one("SELECT COUNT(*) n FROM submissions WHERE status = 'pending'").n,
      checks24h: one("SELECT COUNT(*) n FROM tracker_checks WHERE fetched_at >= ?", new Date(Date.now() - 864e5).toISOString()).n,
      byField: q("SELECT s.field, COUNT(DISTINCT s.id) series, COUNT(e.id) editions FROM series s LEFT JOIN editions e ON e.series_id = s.id AND e.end >= ? GROUP BY s.field")
        .all(new Date().toISOString().slice(0, 10)),
      trackerRunning: trackerState.running, trackerLastRun: trackerState.lastRun,
      sources: one("SELECT COUNT(*) n FROM sources WHERE active = 1").n, discoverLastRun: discoverState.lastRun,
      reports: one("SELECT COUNT(*) n FROM reports WHERE status = 'open'").n,
      coaching: one("SELECT COUNT(*) n FROM coaching_requests WHERE status = 'new'").n,
      feedback: feedback.newCount(),
      claims: one("SELECT COUNT(*) n FROM talk_claims WHERE status = 'pending'").n + one("SELECT COUNT(*) n FROM programme_contribs WHERE status = 'pending'").n,
      orgs: one("SELECT COUNT(*) n FROM orgs WHERE status = 'pending'").n,
    };
  }, true);

  // Usage statistics: aggregates only, demo accounts and admins excluded (server/analytics.js).
  route("GET", "/api/admin/analytics", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const days = [7, 30, 90, 365].includes(+query.get("days")) ? +query.get("days") : 30;
    return Object.assign(analyticsReport(db, { days, clock: opts.clock, confById: (id) => conferences().byId.get(id), emailColumns: EMAIL_COLUMN, adminEmails }),
      { milestones: features.status() });
  }, true);
  // The enterprise switch and the milestone thresholds (data center, Analytics tab).
  route("POST", "/api/admin/features", async (req, res, ctx) => {
    requireAdmin(ctx);
    const b = await json(req);
    if (typeof b.enterprise === "boolean") features.setEnterprise(b.enterprise);
    if (b.milestones !== undefined && !features.setMilestones(b.milestones)) throw new HttpError(400, "bad_milestones");
    await features.check();
    return features.status();
  }, true);

  route("GET", "/api/admin/review", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const status = ["pending", "approved", "rejected"].includes(query.get("status")) ? query.get("status") : "pending";
    // Where the findings came from: the tracker, discovery, or a bulk import (evidence.source).
    const srcOf = "COALESCE(json_extract(r.evidence, '$.source'), CASE WHEN r.kind = 'new_series' THEN 'discovery' ELSE 'tracker' END)";
    const source = str(query.get("source"), 40, "source");
    const rows = q(`SELECT r.*, s.key, s.acronym, s.name, s.field, s.sub FROM review_items r LEFT JOIN series s ON s.id = r.series_id
                    WHERE r.status = ? ${source ? `AND ${srcOf} = ?` : ""} ORDER BY r.confidence DESC, r.id DESC LIMIT 300`).all(...[status, source].filter(Boolean));
    const sources = q(`SELECT ${srcOf} source, COUNT(*) n FROM review_items r WHERE r.status = ? GROUP BY 1 ORDER BY 2 DESC`).all(status);
    return { sources, items: rows.map((r) => ({
      id: r.id, kind: r.kind, status: r.status, confidence: r.confidence, created_at: r.created_at, note: r.note,
      series: { id: r.series_id, key: r.key, acronym: r.acronym, name: r.name, field: r.field, sub: r.sub },
      proposal: registry.parseJson(r.proposal, {}), evidence: registry.parseJson(r.evidence, {}),
      current: r.edition_id ? q("SELECT id, start, end, city, country, link FROM editions WHERE id = ?").get(r.edition_id) : null,
    })) };
  }, true);

  // Approve or reject one finding. Imported proposals keep their deadlines and say where they came from.
  function decideReview(item, b, user) {
    if (item.status !== "pending") throw new HttpError(409, "already_reviewed");
    const ev = registry.parseJson(item.evidence, {});
    const imported = ev.source && ev.sourceId ? "import:" + ev.source : null;
    // Dates from an open dataset count as verified only once the tracker finds them on the official website.
    const verified = imported && !ev.official ? null : ev.url || null;
    if (b.action === "approve" && item.kind === "new_series") {
      const p = Object.assign(registry.parseJson(item.proposal, {}), cleanEdition(b.edits || {}, true), cleanSeries(pick(b.edits || {}, ["acronym", "name", "organizer", "field", "sub"])));
      if (!p.acronym || !p.name || !FIELD_SUBS[p.field]) throw new HttpError(400, "missing_name");
      if (isBlocked(p.link, p.organizer, p.name)) throw new HttpError(400, "blocked_organizer");
      let website = "";
      try { website = new URL(p.link).origin + "/"; } catch { /* no link */ }
      // A record page on the dataset's own site is not the conference website.
      if (/inspirehep\.net/.test(website)) website = "";
      const sid = registry.createSeries(db, { acronym: p.acronym, name: registry.seriesName(p.name), organizer: p.organizer, website, field: p.field, sub: p.sub, origin: imported || "discovered" });
      registry.saveEdition(db, sid, { start: p.start, end: p.end, city: p.city, country: p.country, mode: p.mode, link: p.link, deadlines: p.deadlines || [],
        verified_source: verified === null && imported ? null : verified || p.link }, imported || "discovered");
      q("UPDATE review_items SET series_id = ? WHERE id = ?").run(sid, item.id);
      touchRegistry();
    } else if (b.action === "approve") {
      const p = Object.assign(registry.parseJson(item.proposal, {}), cleanEdition(b.edits || {}, true));
      registry.saveEdition(db, item.series_id, { id: item.edition_id || undefined, start: p.start, end: p.end, city: p.city, country: p.country,
        mode: p.mode, link: p.link, deadlines: p.deadlines, verified_source: verified === null && imported ? null : verified || p.link }, b.edits ? "admin" : imported || "tracker");
      touchRegistry();
    } else if (b.action !== "reject") throw new HttpError(400, "invalid_action");
    q("UPDATE review_items SET status = ?, note = ?, reviewer_id = ?, reviewed_at = ? WHERE id = ?")
      .run(b.action === "approve" ? "approved" : "rejected", str(b.note, 300, "note"), user.id, now(), item.id);
  }

  route("POST", "/api/admin/review/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    const item = q("SELECT * FROM review_items WHERE id = ?").get(+m[1]);
    if (!item) throw new HttpError(404, "not_found");
    decideReview(item, b, ctx.user);
    return { ok: true };
  }, true);

  // Approve or reject many findings at once (e.g. every import from one source that looks right).
  route("POST", "/api/admin/review/bulk", async (req, res, ctx) => {
    requireAdmin(ctx);
    const b = await json(req);
    if (!["approve", "reject"].includes(b.action)) throw new HttpError(400, "invalid_action");
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter(Number.isInteger))].slice(0, 500) : [];
    const out = { done: 0, failed: [] };
    for (const id of ids) {
      const item = q("SELECT * FROM review_items WHERE id = ?").get(id);
      if (!item || item.status !== "pending") continue;
      // Proposals without a usable acronym need a person to name them.
      if (b.action === "approve" && item.kind === "new_series" && !/^[A-Za-z]/.test(registry.parseJson(item.proposal, {}).acronym || "")) { out.failed.push({ id, error: "missing_name" }); continue; }
      try { decideReview(item, { action: b.action }, ctx.user); out.done++; }
      catch (e) { out.failed.push({ id, error: e.code || e.message }); }
    }
    return out;
  }, true);

  function pick(o, keys) { const out = {}; for (const k of keys) if (k in o) out[k] = o[k]; return out; }
  function cleanEdition(b, partial) {
    const out = {};
    if ("start" in b || !partial) { out.start = str(b.start, 10, "start"); if (!isDay(out.start)) throw new HttpError(400, "invalid_dates"); }
    if ("end" in b || !partial) { out.end = str(b.end || b.start, 10, "end"); if (!isDay(out.end) || (out.start && out.end < out.start)) throw new HttpError(400, "invalid_dates"); }
    if ("city" in b) out.city = str(b.city, 80, "city") || null;
    if ("country" in b) out.country = str(b.country, 2, "country").toUpperCase() || null;
    if ("mode" in b) out.mode = ["in-person", "hybrid", "online"].includes(b.mode) ? b.mode : "in-person";
    if ("link" in b) out.link = url(b.link, "link") || null;
    if ("deadline" in b) out.deadlines = b.deadline ? [{ type: "paper", utc: aoe(str(b.deadline, 10, "deadline")), note: "" }] : [];
    // No website: what the facts were checked against (a page, poster or PDF link in "source"), and how to reach the organizers.
    if ("source" in b) out.verified_source = url(b.source, "source") || null;
    if ("notice" in b) out.notice = registry.cleanNotice(b.notice);
    return out;
  }

  route("GET", "/api/admin/series", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const where = [], args = [new Date().toISOString().slice(0, 10)];
    const text = str(query.get("q"), 100, "q");
    if (text) { where.push("(s.acronym LIKE ? OR s.name LIKE ? OR s.organizer LIKE ?)"); const l = "%" + text + "%"; args.push(l, l, l); }
    if (query.get("field")) { where.push("s.field = ?"); args.push(query.get("field")); }
    const rows = q(`SELECT s.*, (SELECT COUNT(*) FROM editions e WHERE e.series_id = s.id) editions,
                      (SELECT MIN(start) FROM editions e WHERE e.series_id = s.id AND e.end >= ? AND e.status != 'cancelled') next_start
                    FROM series s ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY s.field, s.acronym LIMIT 500`).all(...args);
    return { series: rows.map((r) => Object.assign(r, { tags: registry.parseJson(r.tags, []), rank: registry.parseJson(r.rank, {}) })) };
  }, true);

  route("GET", "/api/admin/series/(\\d+)", (req, res, ctx, m) => {
    requireAdmin(ctx);
    const s = q("SELECT * FROM series WHERE id = ?").get(+m[1]);
    if (!s) throw new HttpError(404, "not_found");
    return {
      series: Object.assign(s, { tags: registry.parseJson(s.tags, []) }),
      editions: q("SELECT * FROM editions WHERE series_id = ? ORDER BY start DESC").all(s.id).map((e) => Object.assign(e, { deadlines: registry.parseJson(e.deadlines, []) })),
      checks: q("SELECT url, fetched_at, http_status, outcome FROM tracker_checks WHERE series_id = ? ORDER BY id DESC LIMIT 20").all(s.id),
    };
  }, true);

  function cleanSeries(b) {
    const out = {};
    if ("acronym" in b) { out.acronym = str(b.acronym, 30, "acronym"); if (!out.acronym) throw new HttpError(400, "missing_name"); }
    if ("name" in b) { out.name = str(b.name, 200, "name"); if (!out.name) throw new HttpError(400, "missing_name"); }
    if ("organizer" in b) out.organizer = str(b.organizer, 160, "organizer");
    if ("website" in b) out.website = url(b.website, "website");
    if ("field" in b) { out.field = str(b.field, 10, "field"); if (!FIELD_SUBS[out.field]) throw new HttpError(400, "invalid_field"); }
    if ("sub" in b) out.sub = str(b.sub, 10, "sub");
    if ("tags" in b) out.tags = (Array.isArray(b.tags) ? b.tags : String(b.tags || "").split(",")).map((t) => str(t, 40, "tags")).filter(Boolean).slice(0, 12);
    if ("frequency" in b) out.frequency = ["annual", "biennial", "irregular"].includes(b.frequency) ? b.frequency : "annual";
    if ("tier" in b) out.tier = ["flagship", "major", "regional"].includes(b.tier) ? b.tier : "major";
    if ("tracking" in b) out.tracking = b.tracking ? 1 : 0;
    if (out.website && isBlocked(out.website, out.organizer, out.name)) throw new HttpError(400, "blocked_organizer");
    return out;
  }

  route("POST", "/api/admin/series", async (req, res, ctx) => {
    requireAdmin(ctx);
    const b = await json(req);
    const s = cleanSeries(Object.assign({ acronym: "", name: "", field: "" }, b));
    const id = registry.createSeries(db, Object.assign(s, { origin: "manual" }));
    if (b.edition) { const e = cleanEdition(b.edition); registry.saveEdition(db, id, Object.assign(e, { verified_source: e.verified_source || e.link || null }), "admin"); }
    touchRegistry();
    return { id };
  }, true);

  route("PUT", "/api/admin/series/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const s = cleanSeries(await json(req));
    const sets = Object.keys(s).map((k) => k + " = ?");
    if (!sets.length) return { ok: true };
    q(`UPDATE series SET ${sets.join(", ")}, locked = 1, updated_at = ? WHERE id = ?`)
      .run(...Object.values(s).map((v) => (Array.isArray(v) ? JSON.stringify(v) : v)), now(), +m[1]);
    touchRegistry();
    return { ok: true };
  }, true);

  route("POST", "/api/admin/series/(\\d+)/editions", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    if (!q("SELECT 1 FROM series WHERE id = ?").get(+m[1])) throw new HttpError(404, "not_found");
    const e = cleanEdition(b);
    if (b.id) e.id = str(b.id, 60, "id");
    if (b.status) e.status = ["confirmed", "tentative", "cancelled"].includes(b.status) ? b.status : "confirmed";
    const id = registry.saveEdition(db, +m[1], Object.assign(e, { verified_source: e.verified_source || e.link || null }), "admin");
    touchRegistry();
    return { id };
  }, true);

  route("POST", "/api/admin/series/(\\d+)/check", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const s = q("SELECT * FROM series WHERE id = ?").get(+m[1]);
    if (!s) throw new HttpError(404, "not_found");
    const r = await tracker.checkSeries(db, s, {});
    touchRegistry();
    return { outcome: r.outcome, actions: r.actions || [], pages: r.pages || [] };
  }, true);

  route("GET", "/api/admin/sources", (req, res, ctx) => {
    requireAdmin(ctx);
    return { sources: q("SELECT * FROM sources ORDER BY found_total DESC, id").all(), running: discoverState.running, lastRun: discoverState.lastRun };
  }, true);
  route("POST", "/api/admin/sources", async (req, res, ctx) => {
    requireAdmin(ctx);
    const b = await json(req);
    const u = url(b.url, "url");
    if (!u) throw new HttpError(400, "missing_link");
    const f = str(b.field, 10, "field");
    if (f && !FIELD_SUBS[f]) throw new HttpError(400, "invalid_field");
    const r = q("INSERT OR IGNORE INTO sources (url, name, field, sub) VALUES (?, ?, ?, ?)").run(u, str(b.name, 160, "name"), f, str(b.sub, 10, "sub"));
    if (!r.changes) throw new HttpError(409, "already_listed");
    return { id: Number(r.lastInsertRowid) };
  }, true);
  route("PUT", "/api/admin/sources/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    if ("active" in b) q("UPDATE sources SET active = ? WHERE id = ?").run(b.active ? 1 : 0, +m[1]);
    return { ok: true };
  }, true);
  route("POST", "/api/admin/sources/(\\d+)/check", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const src = q("SELECT * FROM sources WHERE id = ?").get(+m[1]);
    if (!src) throw new HttpError(404, "not_found");
    const r = await discover.checkSource(db, src, {});
    return { ok: r.ok, reason: r.reason || null, events: r.events || 0, found: (r.found || []).map((f) => ({ name: f.name, start: f.start, end: f.end, city: f.city })), proposed: r.proposed || 0 };
  }, true);
  route("POST", "/api/admin/discover/run", async (req, res, ctx) => {
    requireAdmin(ctx);
    runDiscovery(25);
    return { started: true };
  }, true);

  route("POST", "/api/admin/tracker/run", async (req, res, ctx) => {
    requireAdmin(ctx);
    runTracker(40);
    return { started: !trackerState.running || true };
  }, true);

  function requireAdmin(ctx) { if (!ctx.user || !ctx.user.is_admin) throw new HttpError(403, "forbidden"); }

  // Ranked only by metrics imported from OpenAlex, so nobody can type in their own numbers.
  route("GET", "/api/leaderboard", (req, res, ctx, m, query) => {
    const metric = { citations: "citations", h_index: "h_index", i10_index: "i10_index", works: "works" }[query.get("metric")] || "citations";
    const where = ["u.openalex_id != ''", "u.banned = 0"], args = [];
    if (query.get("field")) { where.push("u.field = ?"); args.push(query.get("field")); }
    if (query.get("sub")) { where.push("u.sub = ?"); args.push(query.get("sub")); }
    if (query.get("country")) { where.push("u.country = ?"); args.push(query.get("country")); }
    const rows = q(`SELECT ${USER_COLS} FROM users u WHERE ${where.join(" AND ")} ORDER BY u.${metric} DESC, u.citations DESC LIMIT 100`).all(...args);
    const going = q("SELECT conf_id FROM attendance WHERE user_id = ? AND status = 'going' ORDER BY created_at DESC");
    return { metric, users: rows.map((r, i) => Object.assign(publicUser(r), { rank: i + 1, going: going.all(r.id).map((g) => confCard(g.conf_id)).filter(Boolean) })) };
  });

  // Social numbers per conference (followers, groups, photos, prestige, heat), cached for a few seconds.
  let statsCache = { at: 0, data: null };
  function computeStats() {
    if (statsCache.data && Date.now() - statsCache.at < 5000) return statsCache.data;
    const out = {};
    const bump = (id, k, n) => { (out[id] = out[id] || { going: 0, interested: 0, groups: 0, photos: 0 })[k] = n; };
    for (const r of q("SELECT conf_id, status, COUNT(*) n FROM attendance GROUP BY conf_id, status").all()) bump(r.conf_id, r.status, r.n);
    for (const r of q("SELECT conf_id, COUNT(*) n FROM groups GROUP BY conf_id").all()) bump(r.conf_id, "groups", r.n);
    for (const r of q("SELECT conf_id, COUNT(*) n FROM photos GROUP BY conf_id").all()) bump(r.conf_id, "photos", r.n);
    for (const r of q("SELECT conf_id, file FROM photos p WHERE id = (SELECT MIN(id) FROM photos WHERE conf_id = p.conf_id)").all()) out[r.conf_id].cover = r.file;
    // Prestige of who is going: combined citations and the most-cited attendee.
    for (const r of q(`SELECT a.conf_id, SUM(u.citations) impact FROM attendance a JOIN users u ON u.id = a.user_id
                       WHERE a.status = 'going' AND u.openalex_id != '' GROUP BY a.conf_id`).all()) out[r.conf_id].impact = r.impact;
    for (const r of q(`SELECT a.conf_id, u.id, u.name, u.avatar, u.citations, u.h_index, u.institution FROM attendance a JOIN users u ON u.id = a.user_id
                       WHERE a.status = 'going' AND u.openalex_id != ''
                       AND u.citations = (SELECT MAX(u2.citations) FROM attendance a2 JOIN users u2 ON u2.id = a2.user_id
                                          WHERE a2.conf_id = a.conf_id AND a2.status = 'going' AND u2.openalex_id != '')
                       GROUP BY a.conf_id`).all()) {
      out[r.conf_id].top = { id: r.id, name: r.name, avatar: r.avatar, citations: r.citations, h_index: r.h_index, institution: r.institution };
    }
    // Heat: who is following a conference, newer interest weighing more (half-life of two weeks).
    const nowMs = Date.now();
    const decay = (iso) => Math.pow(0.5, Math.max(0, nowMs - Date.parse(iso)) / (14 * 864e5));
    for (const r of q("SELECT conf_id, status, created_at FROM attendance").all()) {
      const o = out[r.conf_id] || (out[r.conf_id] = { going: 0, interested: 0, groups: 0, photos: 0 });
      o.hot = (o.hot || 0) + (r.status === "going" ? 3 : 1) * (0.4 + 0.6 * decay(r.created_at));
      if (nowMs - Date.parse(r.created_at) < 7 * 864e5) o.week = (o.week || 0) + 1;
    }
    for (const r of q("SELECT conf_id, created_at FROM groups").all()) {
      const o = out[r.conf_id];
      if (o) o.hot = (o.hot || 0) + 2 * (0.4 + 0.6 * decay(r.created_at));
    }
    for (const o of Object.values(out)) if (o.hot) o.hot = +o.hot.toFixed(2);
    statsCache = { at: Date.now(), data: out };
    return out;
  }
  const invalidateStats = () => { statsCache.at = 0; };

  // The public "scholars have joined" figure: demo and test accounts are not counted.
  const scholarCount = () => q("SELECT COUNT(*) n FROM users WHERE is_demo = 0").get().n;
  route("GET", "/api/stats", () => ({ conferences: computeStats(), scholars: scholarCount() }));

  /* ---------------- public conference reads (one page at a time) ---------------- */
  const ANON_PAGES = 5;
  route("GET", "/api/meta", (req, res, ctx, m, query) => {
    limit(req, "meta", 120, 60e3);
    const c = conferences();
    const loc = str(query.get("loc"), 2, "loc").toUpperCase();
    return Object.assign({}, c.meta, {
      highlights: search.highlights(c.index, { stats: computeStats(), countries: c.meta.countries }, c.meta.countries[loc] ? loc : ""),
      scholars: scholarCount(), anonPages: ANON_PAGES, pageSize: search.PAGE_SIZE,
    });
  });
  route("GET", "/api/search", (req, res, ctx, m, query) => {
    limit(req, "search", 90, 60e3);
    limit(req, "search-day", 4000, 864e5);
    const c = conferences();
    return search.search(c.index, Object.fromEntries(query), { stats: computeStats(), countries: c.meta.countries, signedIn: !!ctx.user, anonPageLimit: ANON_PAGES });
  });
  route("GET", "/api/conf/([^/]+)", (req, res, ctx, m) => {
    limit(req, "conf", 120, 60e3);
    const id = decodeURIComponent(m[1]);
    const c = conferences().index.find((x) => x.id === id);
    if (!c) throw new HttpError(404, "conference_not_found");
    return search.publicConf(c, computeStats());
  });
  // A short card of a conference for lists on profiles, leaderboards and scholar cards.
  function confCard(id) {
    const c = conferences().byId.get(id);
    if (!c) return null;
    return { id: c.id, acronym: c.acronym, name: c.name, year: c.year, start: c.start, end: c.end, city: c.city, country: c.country,
      mode: c.mode, image: c.image, field: c.field, sub: c.sub };
  }
  route("GET", "/api/admin/export", (req, res, ctx) => {
    requireAdmin(ctx);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="confeine-conferences.json"', "Cache-Control": "no-store" });
    res.end(conferences().json);
  }, true);

  route("GET", "/api/conferences/([^/]+)", (req, res, ctx, m) => {
    const id = decodeURIComponent(m[1]);
    conf(id);
    const people = q(`SELECT ${USER_COLS}, a.status FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.conf_id = ?
                      ORDER BY u.citations DESC, a.created_at`).all(id)
      .map((p) => Object.assign(p, { _sim: similarity(ctx.user, p.id) }));
    const groups = q("SELECT * FROM groups WHERE conf_id = ? ORDER BY depart_date, id").all(id).map((g) => {
      const members = q(`SELECT ${USER_COLS} FROM room_members rm JOIN users u ON u.id = rm.user_id WHERE rm.room = ? ORDER BY rm.joined_at`)
        .all("group:" + g.id).map(publicUser);
      // Signed-out visitors see how full a group is, not who is in it.
      return { id: g.id, title: g.title, from_city: g.from_city, depart_date: g.depart_date, capacity: g.capacity,
        note: g.note, owner_id: ctx.user ? g.owner_id : null, members: ctx.user ? members : [], member_count: members.length,
        joined: !!ctx.user && members.some((x) => x.id === ctx.user.id) };
    });
    // p.id is selected under another name: the user columns include u.id.
    const photos = q(`SELECT p.id AS photo_id, p.file, p.caption, p.created_at, ${USER_COLS} FROM photos p JOIN users u ON u.id = p.user_id
                      WHERE p.conf_id = ? ORDER BY p.id DESC`).all(id)
      .map((p) => ({ id: p.photo_id, file: p.file, caption: p.caption, created_at: p.created_at, user: publicUser(p) }));
    const tags = photoTags(photos.map((p) => p.id), ctx.user);
    for (const p of photos) p.tags = tags[p.id] || [];
    const mine = ctx.user && q("SELECT status FROM attendance WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id);
    const going = people.filter((p) => p.status === "going"), interested = people.filter((p) => p.status === "interested");
    // Who's going is for members: signed-out visitors get the counts only.
    const details = organizers.publicDetails(id, ctx.user);
    if (!ctx.user) return { going: [], interested: [], counts: { going: going.length, interested: interested.length }, guest: true, groups, photos, status: null, details };
    return { details,
      going: going.map((p) => Object.assign(publicUser(p), { similarity: p._sim })),
      interested: interested.map((p) => Object.assign(publicUser(p), { similarity: p._sim })),
      counts: { going: going.length, interested: interested.length }, groups, photos, status: mine ? mine.status : null,
    };
  });

  route("POST", "/api/conferences/([^/]+)/attend", async (req, res, ctx, m) => {
    const id = decodeURIComponent(m[1]);
    conf(id);
    const b = await json(req);
    if (b.status === "going" || b.status === "interested") {
      q("INSERT INTO attendance (user_id, conf_id, status) VALUES (?, ?, ?) ON CONFLICT(user_id, conf_id) DO UPDATE SET status = excluded.status")
        .run(ctx.user.id, id, b.status);
      join("conf:" + id, ctx.user.id);
    } else {
      q("DELETE FROM attendance WHERE user_id = ? AND conf_id = ?").run(ctx.user.id, id);
      q("DELETE FROM room_shares WHERE user_id = ? AND conf_id = ?").run(ctx.user.id, id); // the room-share listing goes with it
    }
    invalidateStats();
    return { status: b.status === "going" || b.status === "interested" ? b.status : null };
  }, true);

  /* ---------------- trip planner: visa, budget, lodging, room sharing ----------------
     Estimates only (server/travel.js). Signed-out visitors get the defaults; a scholar's edits are saved per conference. */
  function tripContext(ctx, id, query) {
    const c = conf(id);
    const row = ctx.user && q("SELECT plan FROM trip_plans WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id);
    const plan = row ? JSON.parse(row.plan) : {};
    // A passport chosen for one trip is the best guess for the next.
    const last = ctx.user && !plan.passport && q("SELECT plan FROM trip_plans WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1").get(ctx.user.id);
    const lastPlan = last ? JSON.parse(last.plan) : {};
    const u = ctx.user || {};
    const pick = (...xs) => xs.find((x) => typeof x === "string" && x) || "";
    const passport = pick(query.passport, plan.passport, lastPlan.passport, travel.passports.includes(u.country) ? u.country : "");
    const homeCountry = pick(query.home_country, plan.home_country, lastPlan.home_country, travel.hasCountry(u.country) ? u.country : "");
    const homeCity = query.home_city !== undefined ? String(query.home_city).slice(0, 80) : plan.home_city !== undefined ? plan.home_city : (lastPlan.home_city ?? u.city ?? "");
    const countries = conferences().meta.countries;
    const home = { city: homeCity, country: homeCountry, title: u.title, countryName: homeCountry && countries[homeCountry] ? countries[homeCountry].en : "" };
    const student = query.student !== undefined ? query.student === "1" : plan.student;
    const fee = query.fee === "" ? undefined : query.fee !== undefined ? +query.fee : plan.fee; // "" = choose again automatically
    return { c, plan, passport, home, student, fee, countries };
  }
  route("GET", "/api/conferences/([^/]+)/trip", (req, res, ctx, m, query) => {
    const id = decodeURIComponent(m[1]);
    const t = tripContext(ctx, id, Object.fromEntries(query));
    const c = t.c;
    const hostName = t.countries[c.country] ? t.countries[c.country].en : "";
    return {
      conf: { id: c.id, start: c.start, end: c.end, city: c.city, country: c.country, placeText: c.placeText, mode: c.mode, link: c.link || null,
        reg_link: organizers.publicDetails(c.id).reg_link || null },
      passport: t.passport, home: { city: t.home.city, country: t.home.country },
      visa: travel.visa(c, t.passport, hostName),
      budget: travel.budget(c, t.home, { student: t.student, fees: organizers.feesFor(c.id), fee: t.fee }),
      links: travel.links(c, t.home),
      currency: t.plan.currency || travel.currencyFor(t.home.country || (ctx.user && ctx.user.country)),
      rates: travel.rates, ratesUpdated: travel.ratesUpdated,
      plan: t.plan, saved: !!ctx.user,
      passports: travel.passports,
    };
  });
  route("PUT", "/api/conferences/([^/]+)/trip", async (req, res, ctx, m) => {
    const id = decodeURIComponent(m[1]);
    conf(id);
    const plan = travel.cleanPlan(await json(req));
    q(`INSERT INTO trip_plans (user_id, conf_id, plan, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, conf_id) DO UPDATE SET plan = excluded.plan, updated_at = excluded.updated_at`).run(ctx.user.id, id, JSON.stringify(plan), now());
    return { plan };
  }, true);

  // Two listings fit when their nights overlap and, if either asked for same-gender roommates, both gave the same gender.
  function roomFits(a, b) {
    if ((a.same_gender || b.same_gender) && !(a.gender && a.gender === b.gender)) return false;
    return a.check_in < b.check_out && b.check_in < a.check_out;
  }
  function nightsOverlap(a, b) {
    const s = Math.max(Date.parse(a.check_in), Date.parse(b.check_in)), e = Math.min(Date.parse(a.check_out), Date.parse(b.check_out));
    return Math.max(0, Math.round((e - s) / 864e5));
  }
  route("GET", "/api/conferences/([^/]+)/roomshare", (req, res, ctx, m) => {
    const id = decodeURIComponent(m[1]);
    const c = conf(id);
    const attending = !!q("SELECT 1 FROM attendance WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id);
    const mine = q("SELECT * FROM room_shares WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id) || null;
    const hidden = blockedSet(ctx.user.id);
    // Only listings from scholars still following the conference, and never across a block.
    const rows = q(`SELECT r.*, ${USER_COLS} FROM room_shares r JOIN users u ON u.id = r.user_id
                    JOIN attendance a ON a.user_id = r.user_id AND a.conf_id = r.conf_id
                    WHERE r.conf_id = ? AND r.user_id != ? AND u.banned = 0 ORDER BY r.created_at`).all(id, ctx.user.id)
      .filter((r) => !hidden.has(r.user_id));
    const s = travel.stay(c);
    const me = mine || { check_in: s.checkIn, check_out: s.checkOut, gender: "", same_gender: 0 };
    const fits = rows.filter((r) => roomFits(me, r));
    if (!attending) return { attending, mine: null, count: fits.length, matches: [], stay: s };
    return {
      attending, stay: s,
      mine: mine && { check_in: mine.check_in, check_out: mine.check_out, gender: mine.gender, same_gender: !!mine.same_gender, budget_usd: mine.budget_usd, note: mine.note },
      count: fits.length,
      matches: fits.map((r) => ({ user: publicUser(r), check_in: r.check_in, check_out: r.check_out, nights: nightsOverlap(me, r),
        same_gender: !!r.same_gender, budget_usd: r.budget_usd, note: r.note }))
        .sort((a, b) => b.nights - a.nights),
    };
  }, true);
  route("PUT", "/api/conferences/([^/]+)/roomshare", async (req, res, ctx, m) => {
    limit(req, "roomshare", 30, 3600e3);
    const id = decodeURIComponent(m[1]);
    const c = conf(id);
    if (!q("SELECT 1 FROM attendance WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id)) throw new HttpError(403, "attend_first");
    const b = await json(req);
    const lo = new Date(Date.parse(c.start) - 14 * 864e5).toISOString().slice(0, 10);
    const hi = new Date(Date.parse(c.end || c.start) + 14 * 864e5).toISOString().slice(0, 10);
    if (!isDay(b.check_in) || !isDay(b.check_out) || b.check_in >= b.check_out || b.check_in < lo || b.check_out > hi) throw new HttpError(400, "invalid_dates");
    const gender = ["woman", "man", "nonbinary"].includes(b.gender) ? b.gender : "";
    const same = b.same_gender ? 1 : 0;
    if (same && !gender) throw new HttpError(400, "gender_needed");
    const note = String(b.note || "").trim().slice(0, 300);
    screen(note);
    const budgetUsd = Number.isFinite(+b.budget_usd) && +b.budget_usd > 0 ? Math.min(Math.round(+b.budget_usd), 5000) : null;
    q(`INSERT INTO room_shares (user_id, conf_id, check_in, check_out, gender, same_gender, budget_usd, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(conf_id, user_id) DO UPDATE SET check_in = excluded.check_in, check_out = excluded.check_out, gender = excluded.gender,
       same_gender = excluded.same_gender, budget_usd = excluded.budget_usd, note = excluded.note`).run(ctx.user.id, id, b.check_in, b.check_out, gender, same, budgetUsd, note);
    return { ok: true };
  }, true);
  route("DELETE", "/api/conferences/([^/]+)/roomshare", (req, res, ctx, m) => {
    q("DELETE FROM room_shares WHERE user_id = ? AND conf_id = ?").run(ctx.user.id, decodeURIComponent(m[1]));
    return { ok: true };
  }, true);

  route("POST", "/api/conferences/([^/]+)/groups", async (req, res, ctx, m) => {
    limit(req, "group", 20, 3600e3);
    const id = decodeURIComponent(m[1]);
    conf(id);
    const b = await json(req);
    const title = str(b.title, 80, "title");
    if (!title) throw new HttpError(400, "missing_title");
    screen(title, b.note, b.from_city);
    const depart = str(b.depart_date, 10, "depart_date");
    if (depart && !isDay(depart)) throw new HttpError(400, "invalid_depart_date");
    const capacity = Math.min(50, Math.max(2, parseInt(b.capacity, 10) || 6));
    const r = q("INSERT INTO groups (conf_id, owner_id, title, from_city, depart_date, capacity, note) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, ctx.user.id, title, str(b.from_city, 60, "from_city"), depart, capacity, str(b.note, 400, "note"));
    const gid = Number(r.lastInsertRowid);
    join("group:" + gid, ctx.user.id);
    q("INSERT OR IGNORE INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'going')").run(ctx.user.id, id);
    join("conf:" + id, ctx.user.id);
    return { id: gid, room: "group:" + gid };
  }, true);

  route("POST", "/api/groups/(\\d+)/(join|leave)", (req, res, ctx, m) => {
    const g = q("SELECT * FROM groups WHERE id = ?").get(+m[1]);
    if (!g) throw new HttpError(404, "group_not_found");
    const room = "group:" + g.id;
    if (m[2] === "join") {
      const n = q("SELECT COUNT(*) n FROM room_members WHERE room = ?").get(room).n;
      if (!isMember(room, ctx.user.id)) {
        if (n >= g.capacity) throw new HttpError(409, "group_full");
        join(room, ctx.user.id);
        q("INSERT OR IGNORE INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'going')").run(ctx.user.id, g.conf_id);
        join("conf:" + g.conf_id, ctx.user.id);
        postMessage(room, ctx.user.id, "👋 " + ctx.user.name + " joined", true);
      }
      return { room };
    }
    if (g.owner_id === ctx.user.id) {
      const next = q("SELECT user_id FROM room_members WHERE room = ? AND user_id != ? ORDER BY joined_at LIMIT 1").get(room, ctx.user.id);
      if (!next) { q("DELETE FROM groups WHERE id = ?").run(g.id); q("DELETE FROM room_members WHERE room = ?").run(room); q("DELETE FROM messages WHERE room = ?").run(room); return { deleted: true }; }
      q("UPDATE groups SET owner_id = ? WHERE id = ?").run(next.user_id, g.id);
    }
    q("DELETE FROM room_members WHERE room = ? AND user_id = ?").run(room, ctx.user.id);
    return { left: true };
  }, true);

  route("POST", "/api/conferences/([^/]+)/photos", async (req, res, ctx, m, query) => {
    limit(req, "upload", 30, 3600e3);
    const id = decodeURIComponent(m[1]);
    conf(id);
    const caption = str(query.get("caption"), 140, "caption");
    screen(caption);
    const file = await saveUpload(req);
    const r = q("INSERT INTO photos (conf_id, user_id, file, caption) VALUES (?, ?, ?, ?)").run(id, ctx.user.id, file, caption);
    return { id: Number(r.lastInsertRowid), file };
  }, true);

  route("DELETE", "/api/photos/(\\d+)", (req, res, ctx, m) => {
    const p = q("SELECT * FROM photos WHERE id = ? AND user_id = ?").get(+m[1], ctx.user.id);
    if (!p) throw new HttpError(404, "photo_not_found");
    q("DELETE FROM photos WHERE id = ?").run(p.id);
    fs.rm(path.join(dataDir, p.file), () => {});
    return { ok: true };
  }, true);

  /* ---------- people in photos ---------- */
  // Tags of these photos as seen by the viewer: approved ones for everyone; a pending one
  // only for the person tagged and the person who tagged them. Blocked people are left out.
  function photoTags(photoIds, viewer) {
    if (!photoIds.length) return {};
    const rows = q(`SELECT t.photo_id, t.status, t.tagged_by, ${USER_COLS} FROM photo_tags t JOIN users u ON u.id = t.user_id
                    WHERE t.photo_id IN (${photoIds.map(() => "?").join(",")}) AND u.banned = 0 ORDER BY t.created_at`).all(...photoIds);
    const hidden = blockedSet(viewer && viewer.id);
    const out = {};
    for (const r of rows) {
      if (hidden.has(r.id)) continue;
      if (r.status !== "approved" && !(viewer && (viewer.id === r.id || viewer.id === r.tagged_by))) continue;
      (out[r.photo_id] = out[r.photo_id] || []).push({ user: publicUser(r), status: r.status, by_me: !!viewer && viewer.id === r.tagged_by });
    }
    return out;
  }
  function photoOut(p, viewer) {
    return { id: p.id, conf_id: p.conf_id, conf: confCard(p.conf_id), file: p.file, caption: p.caption, created_at: p.created_at,
      user: p.uploader ? publicUser(p.uploader) : undefined, tags: photoTags([p.id], viewer)[p.id] || [] };
  }

  route("POST", "/api/photos/(\\d+)/tags", async (req, res, ctx, m) => {
    limit(req, "tag", 60, 3600e3);
    const photo = q("SELECT * FROM photos WHERE id = ?").get(+m[1]);
    if (!photo) throw new HttpError(404, "photo_not_found");
    const b = await json(req);
    const who = q("SELECT id FROM users WHERE id = ? AND banned = 0").get(+b.user_id || 0);
    if (!who) throw new HttpError(404, "user_not_found");
    if (blockedSet(ctx.user.id).has(who.id)) throw new HttpError(403, "blocked");
    const self = who.id === ctx.user.id;
    // Others can be tagged only if they follow this conference, so strangers can't be tagged anywhere.
    if (!self && !q("SELECT 1 FROM attendance WHERE user_id = ? AND conf_id = ?").get(who.id, photo.conf_id)) throw new HttpError(403, "not_following_conference");
    if (q("SELECT COUNT(*) n FROM photo_tags WHERE photo_id = ?").get(photo.id).n >= 40) throw new HttpError(409, "too_many_tags");
    const had = q("SELECT status FROM photo_tags WHERE photo_id = ? AND user_id = ?").get(photo.id, who.id);
    if (!had) q("INSERT INTO photo_tags (photo_id, user_id, tagged_by, status) VALUES (?, ?, ?, ?)").run(photo.id, who.id, ctx.user.id, self ? "approved" : "pending");
    else if (self && had.status === "pending") q("UPDATE photo_tags SET status = 'approved' WHERE photo_id = ? AND user_id = ?").run(photo.id, who.id);
    if (!self && !had) nudge(who.id, { title: ctx.user.name, body: "tagged you in a conference photo", data: { link: "#/messages" },
      email: { kind: "photo", actor: ctx.user.id, ref: "tag:" + photo.id, link: "#/messages",
        zh: `${ctx.user.name} 在一张会议照片中标记了您，请确认`, en: `${ctx.user.name} tagged you in a conference photo` } });
    return { tags: photoTags([photo.id], ctx.user)[photo.id] || [] };
  }, true);

  route("POST", "/api/photos/(\\d+)/tags/(\\d+)/approve", (req, res, ctx, m) => {
    if (+m[2] !== ctx.user.id) throw new HttpError(403, "not_yours");
    const r = q("UPDATE photo_tags SET status = 'approved' WHERE photo_id = ? AND user_id = ?").run(+m[1], ctx.user.id);
    if (!r.changes) throw new HttpError(404, "tag_not_found");
    return { ok: true };
  }, true);

  // The person tagged, whoever tagged them, or the photo's uploader can remove a tag.
  route("DELETE", "/api/photos/(\\d+)/tags/(\\d+)", (req, res, ctx, m) => {
    const t = q("SELECT t.*, p.user_id owner FROM photo_tags t JOIN photos p ON p.id = t.photo_id WHERE t.photo_id = ? AND t.user_id = ?").get(+m[1], +m[2]);
    if (!t) throw new HttpError(404, "tag_not_found");
    if (![t.user_id, t.tagged_by, t.owner].includes(ctx.user.id)) throw new HttpError(403, "not_yours");
    q("DELETE FROM photo_tags WHERE photo_id = ? AND user_id = ?").run(t.photo_id, t.user_id);
    return { ok: true };
  }, true);

  function pendingTagCount(userId) {
    return q("SELECT COUNT(*) n FROM photo_tags WHERE user_id = ? AND status = 'pending'").get(userId).n;
  }
  // Photos others tagged me in, waiting for my yes or no.
  route("GET", "/api/me/tags", (req, res, ctx) => {
    const rows = q(`SELECT p.*, t.tagged_by FROM photo_tags t JOIN photos p ON p.id = t.photo_id
                    WHERE t.user_id = ? AND t.status = 'pending' ORDER BY t.created_at DESC LIMIT 50`).all(ctx.user.id);
    const hidden = blockedSet(ctx.user.id);
    return { pending: rows.filter((r) => !hidden.has(r.tagged_by)).map((r) => Object.assign(photoOut(r, ctx.user),
      { tagged_by: publicUser(q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ?`).get(r.tagged_by)) })) };
  }, true);

  route("GET", "/api/photos", (req, res, ctx, m, query) => {
    const rows = q(`SELECT p.id AS photo_id, p.conf_id, p.file, p.caption, p.created_at, ${USER_COLS} FROM photos p JOIN users u ON u.id = p.user_id
                    ORDER BY p.id DESC LIMIT ?`).all(Math.min(60, parseInt(query.get("limit"), 10) || 24));
    return { photos: rows.map((p) => ({ id: p.photo_id, conf_id: p.conf_id, conf: confCard(p.conf_id), file: p.file, caption: p.caption, created_at: p.created_at, user: publicUser(p) })) };
  });

  /* ---------- conference forum (server/forum.js) ---------- */
  const forum = registerForum({ route, q, HttpError, str, url, screen, limit, json, readBody, conf, confCard, userById, publicUser, USER_COLS, blockedSet, nudge, dataDir });

  /* ---------- my conference record: my talks, programme from the printed copy, documents, notes (server/records.js) ---------- */
  const records = recordsMod.install({ route, q, db, json, str, url, conf, confCard, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, dataDir,
    ai, onsite, blockedSet, isDay, clock: opts.clock, openalexWork: opts.openalexWork });
  if (opts.recordsTimer !== false) setInterval(() => { try { records.tick(); } catch (e) { console.error("[records]", e); } }, 3600e3).unref();
  /* ---------- industry collaboration: verified, paying organisations and scholars who opt in (server/industry.js) ---------- */
  // Organisation accounts and paid consultations answer only while the enterprise switch is on; the data center's
  // own routes (/api/admin/...) and the payment webhook keep working so the switch can be flipped back without loss.
  const gatedRoute = (method, pattern, handler, auth) => route(method, pattern, (...a) => {
    if (!features.enterprise() && !pattern.startsWith("/api/admin/") && pattern !== "/api/pay/stripe/webhook") throw new HttpError(404, "not_found");
    return handler(...a);
  }, auth);
  const industry = industryMod.install({ route: gatedRoute, q, json, str, url, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, dataDir, blockedSet,
    dmRoom, postMessage, isDay, clock: opts.clock, extraContact: (a, b) => (consult ? consult.hasBooking(a, b) : false) });
  /* ---------- paid expert consultations with payment protection (server/consult.js, server/payments.js) ---------- */
  let consult = null;
  consult = consultMod.install({ route: gatedRoute, q, json, str, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, blockedSet, dmRoom, postMessage,
    sendMail, siteBase: (req) => siteBase(req), publicUrl: opts.publicUrl || process.env.PUBLIC_URL, payments: opts.payments || createStripe(), clock: opts.clock,
    isOrg: (id) => industry.isOrg(id), config: opts.consultConfig });
  if (opts.consultTimer !== false) setInterval(() => { consult.tick().catch((e) => console.error("[consult]", e)); }, 3600e3).unref();

  function postMessage(room, userId, body, system) {
    const r = q("INSERT INTO messages (room, user_id, body) VALUES (?, ?, ?)").run(room, userId, body);
    const msg = messageOut(q("SELECT * FROM messages WHERE id = ?").get(Number(r.lastInsertRowid)));
    if (system) msg.system = true;
    push(room, "message", msg);
    if (!system) notifyPhones(room, msg);
    return msg;
  }
  // Phone notifications for direct and group messages (not conference discussions, which are public and busy).
  function notifyPhones(room, msg) {
    const kind = room.split(":")[0];
    if (kind !== "dm" && kind !== "group") return;
    const recipients = q("SELECT user_id FROM room_members WHERE room = ? AND user_id != ?").all(room, msg.user.id).map((x) => x.user_id)
      .filter((id) => !blockedSet(id).has(msg.user.id));
    if (!recipients.length) return;
    const devices = q(`SELECT token, platform FROM devices WHERE user_id IN (${recipients.map(() => "?").join(",")})`).all(...recipients);
    if (!devices.length) return;
    const title = kind === "dm" ? msg.user.name : (roomTitle(room, { id: 0 }).title || "Confeine") + " · " + msg.user.name;
    pusher.send(devices, { title, body: msg.body.length > 140 ? msg.body.slice(0, 137) + "…" : msg.body, data: { room } })
      .then((invalid) => { for (const t of invalid) q("DELETE FROM devices WHERE token = ?").run(t); })
      .catch(() => {});
  }

  route("POST", "/api/devices", async (req, res, ctx) => {
    const b = await json(req);
    const token = str(b.token, 300, "token");
    if (!token || !["ios", "android"].includes(b.platform)) throw new HttpError(400, "invalid_device");
    q(`INSERT INTO devices (token, user_id, platform) VALUES (?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, last_seen = strftime('%Y-%m-%dT%H:%M:%SZ','now')`)
      .run(token, ctx.user.id, b.platform);
    return { ok: true };
  }, true);
  route("DELETE", "/api/devices", async (req, res, ctx) => {
    const b = await json(req);
    q("DELETE FROM devices WHERE token = ? AND user_id = ?").run(str(b.token, 300, "token"), ctx.user.id);
    return { ok: true };
  }, true);

  route("GET", "/api/rooms/([^/]+)/messages", (req, res, ctx, m, query) => {
    const room = decodeURIComponent(m[1]);
    if (!access(room, ctx.user).read) throw new HttpError(403, "forbidden");
    const before = parseInt(query.get("before"), 10) || 2 ** 53;
    const hidden = blockedSet(ctx.user && ctx.user.id);
    const rows = q("SELECT * FROM messages WHERE room = ? AND id < ? ORDER BY id DESC LIMIT 50").all(room, before).reverse().filter((x) => !hidden.has(x.user_id));
    if (ctx.user && rows.length && isMember(room, ctx.user.id)) {
      q("UPDATE room_members SET last_read = MAX(last_read, ?) WHERE room = ? AND user_id = ?").run(rows[rows.length - 1].id, room, ctx.user.id);
    }
    return { room, info: roomTitle(room, ctx.user), messages: rows.map(messageOut), member: !!ctx.user && isMember(room, ctx.user.id),
      canWrite: access(room, ctx.user).write };
  });

  route("POST", "/api/rooms/([^/]+)/messages", async (req, res, ctx, m) => {
    limit(req, "message", 120, 60e3);
    const room = decodeURIComponent(m[1]);
    if (!access(room, ctx.user).write) throw new HttpError(403, "forbidden");
    const b = await json(req);
    const body = str(b.body, 2000, "body");
    if (!body) throw new HttpError(400, "empty_message");
    screen(body);
    const r = parseRoom(room);
    if (r.kind === "dm") { join(room, r.a); join(room, r.b); } else join(room, ctx.user.id);
    const msg = postMessage(room, ctx.user.id, body);
    q("UPDATE room_members SET last_read = ? WHERE room = ? AND user_id = ?").run(msg.id, room, ctx.user.id);
    return { message: msg };
  }, true);

  route("POST", "/api/rooms/([^/]+)/read", (req, res, ctx, m) => {
    const room = decodeURIComponent(m[1]);
    const last = q("SELECT MAX(id) id FROM messages WHERE room = ?").get(room).id || 0;
    q("UPDATE room_members SET last_read = ? WHERE room = ? AND user_id = ?").run(last, room, ctx.user.id);
    return { ok: true };
  }, true);

  route("POST", "/api/dm/(\\d+)", (req, res, ctx, m) => {
    const other = +m[1];
    if (other === ctx.user.id || !userById(other)) throw new HttpError(400, "invalid_user");
    if (!industry.mayContact(ctx.user.id, other)) throw new HttpError(403, "organisation_contact");
    return { room: dmRoom(ctx.user.id, other) };
  }, true);

  route("GET", "/api/inbox", (req, res, ctx) => {
    const rows = q(`SELECT rm.room, rm.last_read,
                      (SELECT MAX(id) FROM messages WHERE room = rm.room) last_id,
                      (SELECT COUNT(*) FROM messages WHERE room = rm.room AND id > rm.last_read AND user_id != ?) unread
                    FROM room_members rm WHERE rm.user_id = ?`).all(ctx.user.id, ctx.user.id);
    const items = rows.map((r) => {
      const last = r.last_id ? messageOut(q("SELECT * FROM messages WHERE id = ?").get(r.last_id)) : null;
      return Object.assign({ room: r.room, unread: r.room.startsWith("conf:") ? 0 : r.unread, last }, roomTitle(r.room, ctx.user));
    }).filter((x) => x.last || !x.room.startsWith("conf:"));
    items.sort((a, b) => (b.last ? b.last.id : 0) - (a.last ? a.last.id : 0));
    return { rooms: items };
  }, true);

  route("GET", "/api/stream", (req, res, ctx, m, query) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 3000\n\n");
    const rooms = new Set((query.get("rooms") || "").split(",").filter((r) => /^conf:[^,]+$/.test(r)).slice(0, 5));
    const key = ctx.user ? ctx.user.id : "anon";
    const s = { res, rooms };
    if (!streams.has(key)) streams.set(key, new Set());
    streams.get(key).add(s);
    const beat = setInterval(() => res.write(": ping\n\n"), 25000);
    req.on("close", () => { clearInterval(beat); const set = streams.get(key); set.delete(s); if (!set.size) streams.delete(key); });
    return undefined; // keep the response open
  });

  /* ---------------- submission deadlines (CFP calendar) ---------------- */
  // The site's own address, for calendar links that leave the site (PUBLIC_URL in production).
  function ownHost(req) { return String(req.headers.host || "").split(":")[0].toLowerCase().replace(/^www\./, ""); }
  // Page beacon for the visitor statistics: no cookie, no identifiers stored (see server/analytics.js).
  route("POST", "/api/t", async (req, res, ctx) => {
    limit(req, "beacon", 600, 3600e3);
    const b = await json(req);
    if (b && typeof b === "object") analytics.beacon(req, b, { ip: clientIp(req), user: ctx.user, ownHost: ownHost(req) });
    return { ok: true };
  });

  function siteBase(req) {
    if (opts.publicUrl || process.env.PUBLIC_URL) return String(opts.publicUrl || process.env.PUBLIC_URL).replace(/\/+$/, "");
    const proto = trustProxy && req.headers["x-forwarded-proto"] === "https" ? "https" : secureCookie ? "https" : "http";
    return proto + "://" + String(req.headers.host || "localhost").replace(/[^A-Za-z0-9.:[\]-]/g, "");
  }
  // Real addresses for search engines and link previews: /conferences/<id>, listings, sitemap.xml (server/seo.js).
  const seo = createSeo({ root: ROOT, conferences, base: siteBase, now: opts.clock ? () => opts.clock() : undefined,
    details: (id) => organizers.publicDetails(id, null) });
  function calendarLinks(req, userId) {
    const feed = siteBase(req) + "/cal/" + deadlines.calToken(userId) + ".ics";
    const webcal = feed.replace(/^https?:/, "webcal:");
    const name = encodeURIComponent("Confeine deadlines");
    return { feed, webcal, google: "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal),
      outlook: "https://outlook.live.com/calendar/0/addfromweb?url=" + encodeURIComponent(feed) + "&name=" + name,
      office: "https://outlook.office.com/calendar/0/addfromweb?url=" + encodeURIComponent(feed) + "&name=" + name };
  }
  function cfpOut(req, userId) {
    const it = deadlines.interests(userId);
    const byId = conferences().byId, nextOf = new Map();
    // Each followed series is shown by its next edition (or its latest one if none is announced yet).
    const t = today();
    const better = (c, cur) => {
      if (!cur) return true;
      if ((c.end >= t) !== (cur.end >= t)) return c.end >= t;
      return c.end >= t ? c.start < cur.start : c.start > cur.start;
    };
    for (const c of byId.values()) if (it.series.has(c.series) && better(c, nextOf.get(c.series))) nextOf.set(c.series, c);
    const series = q("SELECT series, created_at FROM cfp_follows WHERE user_id = ? ORDER BY created_at DESC").all(userId)
      .map((r) => ({ series: r.series, conf: nextOf.get(r.series) || null })).filter((r) => r.conf);
    return { fields: it.fields, series, lead: it.settings.lead, leads: CFP_LEADS, attending: it.settings.attending, email: it.settings.email,
      email_enabled: notifier.enabled(), calendar: calendarLinks(req, userId) };
  }
  const today = () => new Date().toISOString().slice(0, 10);

  // The calendar list. scope=mine needs sign-in; from/to are days (YYYY-MM-DD), default from now on.
  route("GET", "/api/deadlines", (req, res, ctx, m, query) => {
    const scope = query.get("scope") === "mine" ? "mine" : "all";
    if (scope === "mine" && !ctx.user) throw new HttpError(401, "login_required");
    const day = (k) => { const v = query.get(k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v + "T00:00:00Z") : null; };
    const from = day("from") ?? Date.now(), to = day("to") ?? from + 400 * 864e5;
    if (to - from > 400 * 864e5) throw new HttpError(400, "range_too_long");
    const field = str(query.get("field"), 20, "field"), sub = str(query.get("sub"), 20, "sub");
    const cat = CFP_CATS.includes(query.get("cat")) ? query.get("cat") : "";
    const lim = Math.min(500, Math.max(1, parseInt(query.get("limit"), 10) || 300));
    const r = deadlines.list(ctx.user && ctx.user.id, { scope, from, to, field, sub, cat, q: str(query.get("q"), 100, "q"), limit: lim });
    const byId = conferences().byId, confsOut = {};
    for (const it of r.items) if (!confsOut[it.conf_id]) confsOut[it.conf_id] = byId.get(it.conf_id);
    return { items: r.items, conferences: confsOut, total: r.total };
  });

  route("GET", "/api/me/cfp", (req, res, ctx) => cfpOut(req, ctx.user.id), true);
  // Change what I follow: fields [{field, sub}], lead [days], attending, email.
  route("PUT", "/api/me/cfp", async (req, res, ctx) => {
    const b = await json(req), uid = ctx.user.id;
    if (Array.isArray(b.fields)) {
      const seen = new Set(), rows = [];
      for (const f of b.fields.slice(0, 20)) {
        const field = str(f && f.field, 20, "field"), sub = str(f && f.sub, 20, "sub");
        if (!FIELD_SUBS[field] || (sub && !FIELD_SUBS[field].has(sub)) || seen.has(field + ":" + sub)) continue;
        seen.add(field + ":" + sub); rows.push([field, sub]);
      }
      db.exec("BEGIN");
      try {
        q("DELETE FROM cfp_fields WHERE user_id = ?").run(uid);
        for (const [field, sub] of rows) q("INSERT INTO cfp_fields (user_id, field, sub) VALUES (?, ?, ?)").run(uid, field, sub);
        db.exec("COMMIT");
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    }
    if (Array.isArray(b.lead)) q("UPDATE users SET cfp_lead = ? WHERE id = ?").run(parseLead(b.lead.join(",")).join(","), uid);
    if ("attending" in b) q("UPDATE users SET cfp_attending = ? WHERE id = ?").run(b.attending ? 1 : 0, uid);
    if ("email" in b) q("UPDATE users SET email_deadline = ? WHERE id = ?").run(b.email ? 1 : 0, uid);
    return cfpOut(req, uid);
  }, true);
  route("POST", "/api/me/cfp/follow/([^/]+)", (req, res, ctx, m) => {
    const key = decodeURIComponent(m[1]);
    if (![...conferences().byId.values()].some((c) => c.series === key)) throw new HttpError(404, "conference_not_found");
    q("INSERT OR IGNORE INTO cfp_follows (user_id, series) VALUES (?, ?)").run(ctx.user.id, key);
    deadlines.run(); // a deadline that is already close gets its reminder now
    return { following: true };
  }, true);
  route("DELETE", "/api/me/cfp/follow/([^/]+)", (req, res, ctx, m) => {
    q("DELETE FROM cfp_follows WHERE user_id = ? AND series = ?").run(ctx.user.id, decodeURIComponent(m[1]));
    return { following: false };
  }, true);
  // A new private calendar link; the old one stops working.
  route("POST", "/api/me/cfp/calendar/reset", (req, res, ctx) => { deadlines.calToken(ctx.user.id, true); return cfpOut(req, ctx.user.id); }, true);
  route("GET", "/api/me/alerts", (req, res, ctx) => {
    const list = deadlines.alerts(ctx.user.id), byId = conferences().byId, confsOut = {};
    for (const a of list) for (const id of a.kind !== "deadline" ? a.items.map((x) => x.conf_id) : [a.conf_id]) confsOut[id] = byId.get(id);
    return { alerts: list, conferences: confsOut };
  }, true);
  route("POST", "/api/me/alerts/seen", (req, res, ctx) => { if (deadlines.markSeen(ctx.user.id)) nudge(ctx.user.id); return { ok: true }; }, true);

  // Admin: all deadlines of one edition, by kind (abstract, paper, notification, camera-ready, registration, …).
  route("PUT", "/api/admin/editions/([^/]+)/deadlines", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    const ed = q("SELECT id FROM editions WHERE id = ?").get(decodeURIComponent(m[1]));
    if (!ed) throw new HttpError(404, "not_found");
    if (!Array.isArray(b.deadlines) || b.deadlines.length > 20) throw new HttpError(400, "invalid_deadlines");
    const out = b.deadlines.map((d) => {
      const type = str(d && d.type, 60, "type") || "paper", note = str(d && d.note, 200, "note"), day = str(d && d.day, 10, "day"), utc = str(d && d.utc, 25, "utc");
      let iso;
      if (day) {
        if (!isDay(day)) throw new HttpError(400, "invalid_deadline");
        iso = dlCategory(type) === "open" ? day + "T12:00:00Z" : aoe(day); // opening: from 00:00 AoE; deadlines: until 23:59 AoE
      }
      else if (utc && !isNaN(Date.parse(utc))) iso = new Date(utc).toISOString().replace(/\.\d+Z$/, "Z");
      else throw new HttpError(400, "invalid_deadline");
      return { type, utc: iso, note };
    }).sort((x, y) => x.utc.localeCompare(y.utc));
    q("UPDATE editions SET deadlines = ?, locked = 1, updated_at = ? WHERE id = ?").run(JSON.stringify(out), now(), ed.id);
    touchRegistry();
    return { deadlines: out };
  }, true);

  /* ---------------- static files & image proxy ---------------- */
  function sendFile(res, file, cache) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return; }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Content-Length": st.size, "Cache-Control": cache });
      fs.createReadStream(file).pipe(res);
    });
  }

  /* Download an image once into the cache. Requests for the same image share one
     download; requests to the same site go one after another, and a "too many
     requests" answer is retried after a pause (Wikimedia limits bursts). */
  const imgInflight = new Map(), hostQueue = new Map();
  function fetchImage(target, key) {
    if (imgInflight.has(target)) return imgInflight.get(target);
    const host = new URL(target).host;
    const prev = hostQueue.get(host) || Promise.resolve();
    const job = prev.catch(() => {}).then(async () => {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(target, { headers: { "User-Agent": "ConfeineBot/1.0 (https://confeine.com; support@confeine.com)" }, signal: AbortSignal.timeout(15000) });
        if ((r.status === 429 || r.status === 503) && attempt < 2) {
          await new Promise((ok) => setTimeout(ok, Math.min(5, Number(r.headers.get("retry-after")) || 2) * 1000));
          continue;
        }
        const type = (r.headers.get("content-type") || "").split(";")[0].trim();
        if (!r.ok || !/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) throw new Error("bad image");
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > 8 * 1024 * 1024) throw new Error("too big");
        fs.mkdirSync(path.dirname(key), { recursive: true });
        fs.writeFileSync(key, buf);
        fs.writeFileSync(key + ".type", type);
        return { buf, type };
      }
    });
    const done = job.finally(() => { imgInflight.delete(target); if (hostQueue.get(host) === tail) hostQueue.delete(host); });
    const tail = done.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, 150)));
    hostQueue.set(host, tail);
    imgInflight.set(target, done);
    return done;
  }

  async function imageProxyHandler(res, target) {
    if (!imageProxy || !conferences().images.has(target)) { res.writeHead(404); res.end(); return; }
    const key = path.join(dataDir, "imgcache", sha(target));
    if (fs.existsSync(key) && fs.existsSync(key + ".type")) {
      res.writeHead(200, { "Content-Type": fs.readFileSync(key + ".type", "utf8"), "Cache-Control": "public, max-age=604800" });
      fs.createReadStream(key).pipe(res);
      return;
    }
    try {
      const { buf, type } = await fetchImage(target, key);
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "public, max-age=604800" });
      res.end(buf);
    } catch {
      res.writeHead(404, { "Cache-Control": "public, max-age=3600" });
      res.end();
    }
  }

  function serveStatic(req, res, pathname) {
    // Home, conference pages, listings, sitemap.xml and robots.txt for search engines and link previews (server/seo.js).
    if (seo.handle(req, res, pathname)) return undefined;
    if (pathname === "/favicon.ico") { res.writeHead(301, { Location: "/assets/icon.svg", "Cache-Control": "public, max-age=86400" }); res.end(); return undefined; }
    // Plain addresses for app-store listings: privacy policy, terms and support.
    const SHORT = { "/privacy": "/#/privacy", "/terms": "/#/terms", "/support": "/#/support" };
    // Invitation links: confeine.com/j/<token> opens the invitation page.
    const jm = /^\/j\/([A-Za-z0-9_-]{8,40})$/.exec(pathname);
    if (jm) { res.writeHead(302, { Location: "/#/join/" + jm[1] }); res.end(); return; }
    // Family-tree links from share images: confeine.com/t/<id> opens that scholar's tree.
    const tm = /^\/t\/(\d{1,9})$/.exec(pathname);
    if (tm) { res.writeHead(302, { Location: "/#/tree/" + tm[1] }); res.end(); return; }
    // Business cards: confeine.com/k/<token> (the QR code on a card) opens the card.
    const km = /^\/k\/([A-Za-z0-9_.-]{8,60})$/.exec(pathname);
    if (km) { res.writeHead(302, { Location: "/#/card/" + km[1] }); res.end(); return; }
    if (SHORT[pathname.replace(/\/$/, "")]) { res.writeHead(302, { Location: SHORT[pathname.replace(/\/$/, "")] }); res.end(); return; }
    if (pathname === adminPath || pathname === adminPath + "/") {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      return sendFile(res, path.join(ROOT, "admin.html"), "no-store");
    }
    // The full database is never served to the public; admins can export it from the data center.
    let base, rel;
    if (pathname.startsWith("/assets/")) { base = path.join(ROOT, "assets"); rel = pathname.slice(8); }
    else if (pathname.startsWith("/uploads/")) { base = path.join(dataDir, "uploads"); rel = pathname.slice(9); }
    else { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return; }
    const file = path.join(base, path.normalize("/" + decodeURIComponent(rel)));
    if (!file.startsWith(base + path.sep)) { res.writeHead(400); res.end(); return; }
    // Forum files are served as downloads (PDFs and images may open in the browser), never as pages of this site.
    // (Chrome won't show a PDF under a sandbox policy, and its PDF viewer can't run this site's scripts anyway.)
    if (pathname.startsWith("/uploads/files/") && !file.endsWith(".pdf")) {
      res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
      if (!/\.(png|jpg|webp)$/.test(file)) res.setHeader("Content-Disposition", "attachment");
    }
    sendFile(res, file, pathname.startsWith("/uploads/") ? "public, max-age=31536000, immutable" : seo.assetCache(new URL(req.url, "http://x").search));
  }

  /* ---------------- request handler ---------------- */
  async function handle(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: blob: https: http:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self'");
    const u = new URL(req.url, "http://x");
    const origin = req.headers.origin;
    // Uploaded photos too, so the app can draw avatars onto a share image without tainting the canvas.
    if (origin && appOrigins.has(origin) && (u.pathname.startsWith("/api/") || u.pathname.startsWith("/uploads/"))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Max-Age": "600",
          "Access-Control-Allow-Headers": "content-type, authorization, x-confeine, x-confeine-client" });
        res.end();
        return;
      }
    }
    try {
      if (u.pathname === "/img") return await imageProxyHandler(res, u.searchParams.get("u") || "");
      // Private calendar feed: /cal/<token>.ics, read by Google, Apple and Outlook calendars.
      const cm = /^\/cal\/([A-Za-z0-9_-]{20,40})\.ics$/.exec(u.pathname);
      if (cm && (req.method === "GET" || req.method === "HEAD")) {
        limit(req, "cal", 120, 3600e3);
        const who = deadlines.userByToken(cm[1]);
        if (!who) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return; }
        const body = deadlines.ics(who.id, siteBase(req));
        res.writeHead(200, { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900", "Content-Disposition": 'inline; filename="confeine-deadlines.ics"' });
        res.end(req.method === "HEAD" ? undefined : body);
        return;
      }
      // Short link to an expert's booking page, for email signatures: /x/<slug>.
      const xm = /^\/x\/([a-z0-9-]{3,40})\/?$/.exec(u.pathname);
      if (xm && (req.method === "GET" || req.method === "HEAD")) { res.writeHead(302, { Location: features.enterprise() ? "/#/expert/" + xm[1] : "/", "Cache-Control": "no-cache" }); res.end(); return; }
      if (!u.pathname.startsWith("/api/")) {
        if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method_not_allowed");
        return serveStatic(req, res, u.pathname);
      }
      // Mutating requests must carry this header; browsers refuse to add it cross-site without CORS.
      // The unsubscribe link is the exception: mail apps post to it directly (RFC 8058) and its secret token protects it.
      if (req.method !== "GET" && req.headers["x-confeine"] !== "1" && u.pathname !== "/api/email/unsubscribe" && u.pathname !== "/api/pay/stripe/webhook") throw new HttpError(403, "missing_header");
      const r = routes.find((x) => x.method === req.method && x.re.test(u.pathname));
      if (!r) throw new HttpError(404, "not_found");
      const ctx = { user: sessionUser(req, u) };
      if (ctx.user) { try { analytics.active(ctx.user); } catch (e) { console.error("[analytics]", e); } }
      if (r.auth && !ctx.user) throw new HttpError(401, "login_required");
      const out = await r.handler(req, res, ctx, r.re.exec(u.pathname), u.searchParams);
      if (out === undefined) return;
      const body = JSON.stringify(out);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(body);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(Object.assign({ error: e instanceof HttpError ? e.code : "server_error" }, e instanceof HttpError ? e.extra : null)));
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  return { server, db, features, organizers, hashPassword, dmRoom, postMessage, join, flushEmails: (t) => notifier.flush(t), runDeadlines: (t) => deadlines.run(t), onsiteTick: (t) => onsite.tick(t), recordsTick: (t) => records.tick(t), consultTick: (t) => consult.tick(t), liveCardToken: (id, t) => onsite.liveToken(id, t) };
}

module.exports = { createApp };

if (require.main === module) {
  const port = parseInt(process.env.PORT, 10) || 3000;
  const { server } = createApp();
  server.listen(port, () => console.log(`Confeine running at http://localhost:${port}`));
}
