#!/usr/bin/env node
/*
 * Demo data: ~38 fictional scholars who use every part of Confeine, so the site can be tried out and shown.
 *
 *   node --no-warnings scripts/demo_data.js add      [--data-dir DIR] [--live]   add (or refresh) the demo data
 *   node --no-warnings scripts/demo_data.js remove   [--data-dir DIR]            delete every trace of it
 *   node --no-warnings scripts/demo_data.js status   [--data-dir DIR]
 * On the server: sudo bash /opt/confeine/deploy/demo-data.sh add|remove|status
 *
 * Every demo account has an @confeine-demo.invalid address (which can't receive mail), is_demo = 1 (a
 * "Demo account" badge on the profile, and never emailed), and the password demo12345. The main account to
 * log in with is aina@confeine-demo.invalid: a lecturer in Kuala Lumpur whose friends, lineage, messages,
 * schedule, trips, cards and discussions are all filled in.
 *
 * The data hangs off the real conferences in the registry, chosen relative to today: one happening now (or
 * next), one soon, several upcoming and several past ones. It also writes a sample programme for 4 of them
 * (only where no programme exists) and remembers which, so "remove" deletes exactly what "add" made.
 * "add" first removes earlier demo data, so dates stay fresh; run it again any time.
 * A database with real (non-demo) accounts needs --live, so this is never run on the live site by accident.
 */
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { open } = require("../server/db");
const registry = require("../server/registry");
const { zonedToUtc, COUNTRY_TZ } = require("../server/onsite");
const { PEOPLE, PLACEHOLDERS, FRIENDS, REQUESTS } = require("./demo/people");
const C = require("./demo/content");

const DOMAIN = "confeine-demo.invalid";
const PASSWORD = "demo12345";
const ROOT = path.join(__dirname, "..");

const args = process.argv.slice(2);
const cmd = args.find((a) => !a.startsWith("--")) || "status";
const flag = (n) => args.includes("--" + n);
const opt = (n) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : null; };
const dataDir = opt("data-dir") || process.env.DATA_DIR || path.join(ROOT, "var");

if (!["add", "remove", "status"].includes(cmd)) { console.error("Usage: demo_data.js add|remove|status [--data-dir DIR] [--live]"); process.exit(2); }
fs.mkdirSync(path.join(dataDir, "uploads"), { recursive: true });
const db = open(path.join(dataDir, "confeine.db"));
db.exec("PRAGMA busy_timeout = 10000");
db.exec("PRAGMA foreign_keys = ON");
registry.ensure(db);
// The deadline tables are created by their module; make sure they exist even if the server never ran here.
require("../server/deadlines").createDeadlines({ db, conferences: () => ({ byId: new Map() }), nudge() {}, log: { log() {}, error() {} } });
const q = (sql) => db.prepare(sql);

const demoIds = () => q(`SELECT id FROM users WHERE is_demo = 1 AND (email LIKE '%@${DOMAIN}' OR email LIKE 'demo%@example.org')`).all().map((r) => r.id);
const meta = (k) => { try { return JSON.parse(registry.getMeta(db, k) || "null"); } catch { return null; } };

/* ------------------------------------------------------------------ remove */
function remove() {
  const ids = demoIds();
  const progs = meta("demo_programmes") || [];
  const inList = (xs) => xs.map(() => "?").join(",") || "NULL";
  db.exec("BEGIN");
  try {
    if (ids.length) {
      q(`DELETE FROM reports WHERE reporter_id IN (${inList(ids)}) OR CAST(json_extract(snapshot, '$.user_id') AS INTEGER) IN (${inList(ids)})`).run(...ids, ...ids);
      q(`DELETE FROM users WHERE id IN (${inList(ids)})`).run(...ids); // everything else they made goes with them (ON DELETE CASCADE)
    }
    if (progs.length) {
      q(`DELETE FROM talks WHERE conf_id IN (${inList(progs)})`).run(...progs);
      q(`DELETE FROM programme WHERE conf_id IN (${inList(progs)})`).run(...progs);
    }
    // Loose ends that don't point at a user: chat rooms of deleted groups, forum threads of deleted talks.
    q("DELETE FROM messages WHERE room LIKE 'group:%' AND CAST(substr(room, 7) AS INTEGER) NOT IN (SELECT id FROM groups)").run();
    q("DELETE FROM room_members WHERE room LIKE 'group:%' AND CAST(substr(room, 7) AS INTEGER) NOT IN (SELECT id FROM groups)").run();
    q("UPDATE forum_topics SET talk_id = NULL WHERE talk_id IS NOT NULL AND talk_id NOT IN (SELECT id FROM talks)").run();
    q("DELETE FROM invites WHERE group_id IS NOT NULL AND group_id NOT IN (SELECT id FROM groups) AND to_user IS NULL").run();
    q("DELETE FROM meta WHERE key = 'demo_programmes'").run();
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  fs.rmSync(path.join(dataDir, "uploads", "demo"), { recursive: true, force: true });
  const filesDir = path.join(dataDir, "uploads", "files");
  if (fs.existsSync(filesDir)) for (const f of fs.readdirSync(filesDir)) if (f.startsWith("demo-")) fs.rmSync(path.join(filesDir, f), { force: true });
  return { users: ids.length, programmes: progs.length };
}

/* ------------------------------------------------------------------ status */
function status() {
  const ids = demoIds();
  const real = q("SELECT COUNT(*) n FROM users WHERE is_demo = 0").get().n;
  console.log(`Demo accounts: ${ids.length}. Real accounts: ${real}. Demo programmes: ${(meta("demo_programmes") || []).length}.` +
    (ids.length ? `\nLog in as aina@${DOMAIN} / ${PASSWORD}` : ""));
}

/* ------------------------------------------------------------------ add */
let seed = 20261130;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const NOW = Date.now();
const DAY = 864e5, MIN = 60e3;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const ago = (minutes) => iso(NOW - minutes * MIN);
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => dayOf(Date.parse(d + "T00:00:00Z") + n * DAY);
function hash(pw) {
  const salt = crypto.randomBytes(16);
  return "scrypt$" + salt.toString("hex") + "$" + crypto.scryptSync(pw, salt, 32).toString("hex");
}

function conferenceList() {
  // A fresh database has an empty registry until the server first starts: import the build the same way.
  if (!q("SELECT 1 FROM editions LIMIT 1").get()) registry.importBuild(db, JSON.parse(fs.readFileSync(path.join(ROOT, "data", "conferences.json"), "utf8")));
  return registry.listConferences(db, dayOf(NOW - 365 * DAY));
}

// Pick the conferences the story happens at, relative to today.
function chooseConferences(all) {
  const t = (d) => Date.parse(d + "T00:00:00Z");
  const score = (c, prefer) => {
    let s = 0;
    const i = prefer.indexOf(c.acronym); if (i >= 0) s += 1000 - i * 50;
    if (c.field === "cs") s += 20; if (c.image) s += 5; if (c.rank && (c.rank.ccf === "A" || c.rank.core === "A*")) s += 10;
    if (["MY", "SG"].includes(c.country)) s += 8; if (c.mode !== "online") s += 3;
    return s;
  };
  const best = (list, prefer, n, used) => list.filter((c) => !used.has(c.id)).sort((a, b) => score(b, prefer) - score(a, prefer) || a.start.localeCompare(b.start)).slice(0, n);
  const used = new Set(), take = (xs) => { xs.forEach((c) => used.add(c.id)); return xs; };
  const inPerson = all.filter((c) => c.mode !== "online" && c.country);
  // "Live": the window for "I'm here" is open (3 days before until the day after).
  let [live] = take(best(inPerson.filter((c) => NOW >= t(c.start) - 3 * DAY && NOW <= t(c.end) + DAY), ["SIGGRAPH ASIA", "NeurIPS"], 1, used));
  const soonList = inPerson.filter((c) => t(c.start) > NOW && t(c.start) <= NOW + 30 * DAY);
  if (!live) [live] = take(best(soonList, ["NeurIPS"], 1, used));
  const [soon] = take(best(soonList, ["NeurIPS", "SIGGRAPH ASIA", "AGU26"], 1, used));
  const up = take(best(inPerson.filter((c) => t(c.start) > NOW + 30 * DAY && t(c.start) <= NOW + 330 * DAY && c.field === "cs"),
    ["AAAI", "ICLR", "CHI", "CVPR", "ICML", "ACL", "WWW", "ICRA", "ICSE", "IJCAI", "KDD", "MICCAI"], 6, used)).sort((a, b) => a.start.localeCompare(b.start));
  const past = take(best(inPerson.filter((c) => t(c.end) < NOW - DAY && t(c.end) >= NOW - 240 * DAY && c.field === "cs"),
    ["ECCV", "MICCAI", "EMNLP", "ACM MM", "CIKM", "ICML", "ACL", "IJCAI", "SC", "ISMB"], 5, used)).sort((a, b) => b.start.localeCompare(a.start));
  const other = {};
  for (const f of ["med", "earth", "econ"]) {
    const [c] = best(inPerson.filter((c) => c.field === f && t(c.start) > NOW), [], 1, used);
    if (c) { used.add(c.id); other[f] = c; }
  }
  // Prefer the ECCV/MICCAI-style story order for the past ones: first = the big vision meeting, second = medical imaging.
  const p0 = past.find((c) => c.acronym === "ECCV") || past[0], p1 = past.find((c) => c.acronym === "MICCAI" && c !== p0) || past.find((c) => c !== p0);
  const pastOrdered = [p0, p1].concat(past.filter((c) => c !== p0 && c !== p1)).filter(Boolean);
  return { live, soon, up, past: pastOrdered, other };
}

function add() {
  const real = q("SELECT COUNT(*) n FROM users WHERE is_demo = 0").get().n;
  if (real > 0 && !flag("live")) {
    console.error(`This database has ${real} real account(s). Demo scholars would show up next to them (attendee lists, rankings, chats).\n` +
      "If that is what you want, run again with --live. Remove it later with: demo_data.js remove");
    process.exit(1);
  }
  const removed = remove();
  const all = conferenceList();
  const K = chooseConferences(all);
  const L = K.live, S = K.soon || K.up[0], U = K.up, P = K.past;
  if (!L || U.length < 3 || P.length < 2) throw new Error("Not enough conferences around today's date to build the demo.");
  const PW = hash(PASSWORD);

  db.exec("BEGIN");
  try {
    /* ---------- scholars ---------- */
    const id = {};
    const insUser = q(`INSERT INTO users (email, pass_hash, name, institution, title, field, sub, country, city, bio, interests, openalex_id,
      citations, h_index, i10_index, works, topics, is_demo, work_email, work_email_verified, metrics_updated, terms_accepted_at, cohort, degree,
      homepage, linkedin, created_at, cfp_lead) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insPub = q("INSERT INTO publications (user_id, title, venue, year, citations, source) VALUES (?, ?, ?, ?, ?, 'manual')");
    const VENUES = ["Medical Image Analysis", "IEEE Transactions on Medical Imaging", "CVPR", "ICCV", "NeurIPS", "ECCV", "MICCAI", "AAAI", "ACM TOG", "CHI", "KDD", "TPAMI", "The Lancet Haematology", "Nature Climate Change", "Journal of Development Economics"];
    PEOPLE.forEach((p, i) => {
      const local = p.key + "@" + DOMAIN;
      const topics = JSON.stringify(p.topics.map((t, k) => ({ name: t, share: +(0.55 / (k + 1)).toFixed(2) })));
      const created = ago(60 * 24 * (40 + i * 3));
      const r = insUser.run(local, PW, p.name, p.inst, p.title, p.field, p.sub, p.country, p.city,
        p.bio || `${p.title} at ${p.inst}. Working on ${p.topics.slice(0, 2).join(" and ").toLowerCase()}.`,
        p.topics.join(", ").toLowerCase(), p.cit, p.h, p.i10, p.works, topics, local, dayOf(NOW - 3 * DAY), created,
        p.cohort || null, p.degree || "", "", p.key === "aina" || p.key === "okafor" ? "https://www.linkedin.com/" : "", created, "14,7,1");
      id[p.key] = Number(r.lastInsertRowid);
      const n = 3 + (i % 4);
      for (let k = 0; k < n; k++) {
        const a = p.topics[k % p.topics.length], b = p.topics[(k + 1) % p.topics.length];
        const title = [`${a} under real-world distribution shift`, `Rethinking ${a.toLowerCase()} with ${b.toLowerCase()}`,
          `A benchmark for ${a.toLowerCase()} in low-resource settings`, `Scalable ${b.toLowerCase()} for ${a.toLowerCase()}`,
          `What ${a.toLowerCase()} can learn from ${b.toLowerCase()}`, `Towards trustworthy ${a.toLowerCase()}`][k % 6];
        insPub.run(id[p.key], title.charAt(0).toUpperCase() + title.slice(1), VENUES[(i + k) % VENUES.length], 2026 - k, Math.round(p.cit / (8 + k * 9)));
      }
    });
    // One account that posts spam, so the data center's report queue has something real to look at.
    id.spam = Number(insUser.run("conference.deals@" + DOMAIN, PW, "Global Fast-Track Publishing", "", "", "cs", "", "GB", "London",
      "", "", 0, 0, 0, 0, "[]", "", "", ago(60 * 24 * 2), null, "", "", "", ago(60 * 24 * 2), "7,1").lastInsertRowid);
    q("UPDATE users SET show_advisors = 1, show_students = 1, remind_minutes = 10").run();
    const me = id.aina;
    const who = (k) => id[k];

    /* ---------- friends, lineage, placeholders ---------- */
    const pair = (x, y) => (x < y ? [x, y] : [y, x]);
    const insFriend = q(`INSERT INTO friends (a, b, requested_by, status, relation, advisor, relation_by, relation_ok, cohort, degree, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(a, b) DO NOTHING`);
    PEOPLE.filter((p) => p.adv).forEach((p, i) => {
      const [a, b] = pair(id[p.key], id[p.adv]);
      insFriend.run(a, b, id[p.key], "accepted", "advisor", id[p.adv], id[p.key], 1, p.cohort || null, p.degree || "", ago(60 * 24 * (30 + i)));
    });
    FRIENDS.forEach(([x, y, rel, ok = true, by], i) => {
      const [a, b] = pair(id[x], id[y]);
      const kind = rel === "student" ? "advisor" : rel;
      const advisor = rel === "student" ? id[x] : null;
      const student = rel === "student" ? PEOPLE.find((p) => p.key === y) : null;
      insFriend.run(a, b, id[by || x], "accepted", kind, advisor, kind ? id[by || x] : null, kind && ok ? 1 : 0,
        student ? student.cohort : null, student ? student.degree : "", ago(60 * 24 * (5 + i)));
    });
    REQUESTS.forEach(([x, y], i) => { const [a, b] = pair(id[x], id[y]); insFriend.run(a, b, id[x], "pending", "", null, null, 0, null, "", ago(60 * (3 + i * 7))); });
    for (const ph of PLACEHOLDERS) {
      q("INSERT INTO placeholders (created_by, role, name, institution, claimed_by, cohort, degree, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id[ph.by], ph.role, ph.name, ph.institution, ph.claimBy ? id[ph.claimBy] : null, ph.cohort, ph.degree, ago(60 * 24 * 20));
    }
    q("INSERT INTO blocks (user_id, blocked_id) VALUES (?, ?)").run(me, id.spam);

    /* ---------- attendance ---------- */
    const att = q(`INSERT INTO attendance (user_id, conf_id, status, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id, conf_id) DO UPDATE SET status = excluded.status`);
    const join = q("INSERT OR IGNORE INTO room_members (room, user_id, joined_at) VALUES (?, ?, ?)");
    const going = (k, c, st = "going") => { if (!c) return; att.run(id[k], c.id, st, ago(60 * 24 * (10 + Math.floor(rnd() * 60)))); if (st === "going") join.run("conf:" + c.id, id[k], ago(60 * 24 * 7)); };
    const PLAN = [
      [L, "aina okafor xiaoyu mateo haziq weiling khadijah arjun priya junhao minjun lukas chiamaka dewi james meiling rafael tanaka youssef ananya qihang grace minh hans", "claire sofia emre haruto"],
      [S, "james priya minjun minh ananya claire olivia lukas okafor qihang thabo", "aina xiaoyu chiamaka emre"],
      [U[0], "aina haziq weiling junhao lukas chiamaka claire rafael olivia oluwaseun minh youssef ananya okafor", "xiaoyu sofia priya thabo james"],
      [U[1], "aina sofia ananya james claire lukas qihang emre", "minjun haruto weiling"],
      [U[2], "sofia ingrid dewi meiling okafor", "aina grace"],
      [U[3], "okafor xiaoyu mateo minjun lukas chiamaka youssef meiling rafael", "aina haziq khadijah junhao"],
      [U[4], "tanaka haruto thabo xiaoyu", "aina"],
      [U[5], "yizhou emre qihang", "priya"],
      [P[0], "aina okafor mateo lukas chiamaka haziq ingrid minjun rafael grace minh sebastian claire james emre meiling youssef dewi tanaka", ""],
      [P[1], "aina weiling chiamaka qihang xiaoyu haziq khadijah grace okafor", ""],
      [P[2], "aina oluwaseun ananya xiaoyu lukas", ""],
      [P[3], "tanaka haruto thabo priya", ""],
      [P[4], "yizhou emre sofia", ""],
      [K.other.med, "amara", ""], [K.other.earth, "elena", ""], [K.other.econ, "farhan", "aina"],
    ];
    for (const [c, g, i] of PLAN) { if (!c) continue; g.split(" ").filter(Boolean).forEach((k) => going(k, c)); i.split(" ").filter(Boolean).forEach((k) => going(k, c, "interested")); }

    /* ---------- chat: conference rooms, travel groups, direct messages ---------- */
    const insMsg = q("INSERT INTO messages (room, user_id, body, created_at) VALUES (?, ?, ?, ?)");
    const say = (room, k, body, minAgo) => Number(insMsg.run(room, id[k], body, ago(minAgo)).lastInsertRowid);
    const readAll = (room) => { const m = q("SELECT MAX(id) m FROM messages WHERE room = ?").get(room).m || 0; q("UPDATE room_members SET last_read = ? WHERE room = ?").run(m, room); };
    const chat = (c, lines) => { if (!c) return; const room = "conf:" + c.id; lines.forEach(([k, t, m]) => { join.run(room, id[k], ago(m + 5)); say(room, k, t, m); }); readAll(room); };
    chat(L, C.LIVE_CHAT); chat(S, C.SOON_CHAT); chat(U[0], C.UP_CHAT);
    if (S) { join.run("conf:" + S.id, id.spam, ago(80)); const sid = say("conf:" + S.id, "spam", "Publish your paper in 7 days!! Scopus-indexed journal, guaranteed acceptance, 50% discount for attendees. WhatsApp us now.", 70);
      q("INSERT INTO reports (reporter_id, kind, target, reason, details, snapshot, created_at) VALUES (?, 'message', ?, 'spam', ?, ?, ?)")
        .run(id.priya, String(sid), "Predatory publisher advertising in the conference chat.", JSON.stringify({ body: "Publish your paper in 7 days!! …", room: "conf:" + S.id, user_id: id.spam }), ago(60));
      q("INSERT INTO reports (reporter_id, kind, target, reason, details, snapshot, created_at) VALUES (?, 'user', ?, 'spam', ?, ?, ?)")
        .run(id.james, String(id.spam), "Same message in several conferences.", JSON.stringify({ name: "Global Fast-Track Publishing", institution: "", bio: "", user_id: id.spam }), ago(50)); }

    const groups = {};
    const mkGroup = (key, c, owner, title, from, depart, cap, note, members) => {
      if (!c) return;
      const g = Number(q("INSERT INTO groups (conf_id, owner_id, title, from_city, depart_date, capacity, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(c.id, id[owner], title, from, depart, cap, note, ago(60 * 24 * 12)).lastInsertRowid);
      const room = "group:" + g;
      [owner].concat(members).forEach((k) => { join.run(room, id[k], ago(60 * 24 * 11)); going(k, c); });
      (C.GROUP_CHAT[key] || []).forEach(([k, t, m]) => say(room, k, t, m));
      readAll(room);
      groups[key] = g;
    };
    mkGroup("kl", U[0], "aina", "Kuala Lumpur → " + (U[0].city || "the venue") + ", via Doha", "Kuala Lumpur", addDays(U[0].start, -2), 6,
      "Same flight where we can, shared Uber from the airport, practice talks together the night before.", ["haziq", "weiling", "junhao"]);
    mkGroup("eu", U[0], "lukas", "Europe crew: Sunday arrivals", "London", addDays(U[0].start, -1), 8, "Mostly flying from LHR and CDG. Dinner on day 1!", ["chiamaka", "claire", "rafael"]);
    mkGroup("live", L, "haziq", "Poster hall crew 🇲🇾", "Kuala Lumpur", L.start, 10, "Local students presenting posters: we set up together and cover each other's boards.", ["khadijah", "arjun", "dewi"]);
    mkGroup("syd", S, "james", "Asia-Pacific arrivals: airport pick-ups", "Sydney", addDays(S.start, -1), 5, "I'm local and can drive 4 people from the airport.", ["priya", "minjun", "minh"]);
    mkGroup("sfo", U[1], "sofia", "Shared house hunt near the venue", U[1].city || "", addDays(U[1].start, -1), 5, "Looking for a 4–5 bedroom place within 20 minutes' walk.", ["ananya"]);
    mkGroup("past", P[0], "ingrid", "Day trip after the conference", P[0].city || "", P[0].end, 12, "Ferry + old town walk on the last afternoon.", ["aina", "mateo", "lukas", "minjun"]);
    // Aina's latest message in her own group is unread by Wei Ling only; Aina has read everything.

    for (const [other, lines, unread] of C.DMS) {
      const room = "dm:" + Math.min(me, id[other]) + ":" + Math.max(me, id[other]);
      join.run(room, me, ago(lines[0][2] + 1)); join.run(room, id[other], ago(lines[0][2] + 1));
      const msgIds = lines.map(([mine, t, m]) => say(room, mine ? "aina" : other, t, m));
      readAll(room);
      if (unread) q("UPDATE room_members SET last_read = ? WHERE room = ? AND user_id = ?").run(msgIds[msgIds.length - unread - 1] || 0, room, me);
    }
    // A few conversations between others, so their inboxes aren't empty either.
    [["okafor", "lukas", "Lukas, can you send me the rebuttal draft by tonight?", "Sending in an hour!"], ["priya", "junhao", "Lunch at the food court?", "Yes, 12:15 at the entrance."],
     ["xiaoyu", "qihang", "启航，下周组会你来汇报联邦学习的新结果。", "好的老师，我准备一下。"], ["sofia", "ingrid", "Draft of our CHI paper is in the shared folder 📄", "Reading it on the plane!"]]
      .forEach(([a, b, x, y], i) => { const room = "dm:" + Math.min(id[a], id[b]) + ":" + Math.max(id[a], id[b]); join.run(room, id[a], ago(900)); join.run(room, id[b], ago(900)); say(room, a, x, 800 - i * 50); say(room, b, y, 780 - i * 50); readAll(room); });

    /* ---------- invitations ---------- */
    const insInv = q("INSERT INTO invites (conf_id, from_user, to_user, token, group_id, status, uses, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    if (U[3]) insInv.run(U[3].id, id.okafor, me, null, null, "pending", 0, ago(300));
    insInv.run(S.id, id.priya, me, null, groups.syd || null, "pending", 0, ago(800));
    insInv.run(U[0].id, me, id.haziq, null, groups.kl || null, "accepted", 0, ago(60 * 24 * 10));
    insInv.run(U[0].id, me, id.weiling, null, groups.kl || null, "accepted", 0, ago(60 * 24 * 10));
    insInv.run(U[0].id, me, id.khadijah, null, groups.kl || null, "declined", 0, ago(60 * 24 * 9));
    insInv.run(U[0].id, me, null, "demo-" + crypto.randomBytes(9).toString("hex"), groups.kl || null, "pending", 2, ago(60 * 24 * 8));
    insInv.run(L.id, id.haziq, id.arjun, null, groups.live || null, "accepted", 0, ago(60 * 24 * 6));
    if (U[1]) insInv.run(U[1].id, id.sofia, id.ananya, null, groups.sfo || null, "pending", 0, ago(400));

    /* ---------- photos ---------- */
    const photoDir = path.join(dataDir, "uploads", "demo");
    fs.mkdirSync(photoDir, { recursive: true });
    const insPhoto = q("INSERT INTO photos (conf_id, user_id, file, caption, created_at) VALUES (?, ?, ?, ?, ?)");
    const insTag = q("INSERT OR IGNORE INTO photo_tags (photo_id, user_id, tagged_by, status, created_at) VALUES (?, ?, ?, ?, ?)");
    const photo = (c, by, img, caption, minAgo, tags) => {
      const name = img + "-" + crypto.randomBytes(4).toString("hex") + ".jpg";
      fs.copyFileSync(path.join(__dirname, "demo", "photos", img + ".jpg"), path.join(photoDir, name));
      const pid = Number(insPhoto.run(c ? c.id : "", id[by], "/uploads/demo/" + name, caption, ago(minAgo)).lastInsertRowid);
      insTag.run(pid, id[by], id[by], "approved", ago(minAgo));
      for (const t of tags) { const pending = t.endsWith("?"); const k = t.replace("?", ""); insTag.run(pid, id[k], id[by], pending ? "pending" : "approved", ago(minAgo - 1)); }
    };
    const pastMin = (c, d = 0) => Math.max(60, Math.round((NOW - Date.parse(c.end + "T12:00:00Z")) / MIN) - d * 60 * 24);
    photo(P[0], "ingrid", "group-photo", "Everyone on the steps after the closing session. What a week!", pastMin(P[0]), ["aina", "okafor", "mateo", "lukas", "minjun", "meiling"]);
    photo(P[0], "haziq", "poster-session", "Our poster drew a crowd 🙌 Thanks to everyone who stopped by.", pastMin(P[0], 2), ["aina", "grace"]);
    photo(P[0], "mateo", "coffee-break", "Best part of any conference: the coffee break conversations.", pastMin(P[0], 1), ["aina", "rafael", "sebastian"]);
    photo(P[0], "minjun", "panel-discussion", "Panel on the future of peer review. Strong opinions all around.", pastMin(P[0], 1), ["claire", "okafor"]);
    photo(P[0], "ingrid", "beach-excursion", "The day trip. Nobody talked about papers for six whole hours.", pastMin(P[0], -1), ["aina", "mateo", "lukas", "minjun"]);
    photo(P[1], "chiamaka", "lecture-hall", "Wei Ling's first oral! Full room.", pastMin(P[1], 1), ["weiling", "aina", "xiaoyu"]);
    photo(P[1], "okafor", "lab-dinner", "Joint lab dinner, Northbridge × Seri Kembangan.", pastMin(P[1]), ["aina?", "chiamaka", "haziq", "khadijah", "weiling"]);
    photo(P[1], "qihang", "whiteboard", "联邦学习白板讨论，收获很大。Whiteboard session on federated segmentation.", pastMin(P[1], 1), ["xiaoyu", "weiling"]);
    photo(L, "haziq", "registration-desk", "Badges collected! See you all tomorrow morning.", 200, ["khadijah", "arjun"]);
    photo(L, "mateo", "city-dusk", "First evening in town. The view from the rooftop bar is unreal.", 90, ["aina?", "priya", "james"]);
    photo(L, "arjun", "workshop-room", "Hands-on tutorial on the pre-conference day.", 140, ["haziq", "dewi"]);
    photo(null, "xiaoyu", "keynote-hall", "With Aina after her invited talk in Wuhan. 很高兴见到你！", 60 * 24 * 50, ["aina"]);

    /* ---------- programmes (only where none exists yet) ---------- */
    const programmes = [];
    const talkIdByTitle = {};
    const speakerOf = (title) => {
      const map = { 0: "aina", 1: "okafor", 2: "mateo", 3: "rafael", 4: "khadijah", 5: "weiling", 6: "lukas", 7: "meiling", 8: "tanaka", 9: "chiamaka",
        10: "sebastian", 11: "minjun", 13: "grace", 14: "minh", 15: "oluwaseun", 16: "qihang", 17: "ingrid", 19: "thabo", 20: "ananya", 21: "sofia", 23: "james", 24: "haziq", 30: "youssef", 31: "dewi" };
      const i = C.TALKS.indexOf(title), k = map[i];
      if (k) { const p = PEOPLE.find((x) => x.key === k); return p.name + " (" + p.inst.replace(/^.* (?=[A-Z][a-z]+ University$)/, "") + ")"; }
      return C.EXTRA_SPEAKERS[(i * 7) % C.EXTRA_SPEAKERS.length] + ", " + C.EXTRA_SPEAKERS[(i * 3 + 5) % C.EXTRA_SPEAKERS.length];
    };
    function makeProgramme(c, tz, offset, full) {
      if (!c || q("SELECT 1 FROM talks WHERE conf_id = ?").get(c.id)) return null;
      q("INSERT INTO programme (conf_id, tz, updated_at) VALUES (?, ?, ?) ON CONFLICT(conf_id) DO UPDATE SET tz = excluded.tz").run(c.id, tz, ago(60 * 24 * 5));
      programmes.push(c.id);
      const ins = q("INSERT INTO talks (conf_id, kind, title, session, speakers, abstract, room, link, starts_at, ends_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)");
      const rooms = ["Plenary Hall", "Hall 403", "Room 405", "Room 406", "Exhibition Hall B"];
      const days = Math.min(4, Math.round((Date.parse(c.end) - Date.parse(c.start)) / DAY) + 1);
      let ti = offset, si = offset % C.SESSIONS.length;
      const at = (d, hm) => zonedToUtc(addDays(c.start, d) + "T" + hm, tz);
      const put = (d, kind, title, session, speakers, room, from, to) => {
        const r = ins.run(c.id, kind, title, session, speakers, kind === "talk" || kind === "keynote" ? C.ABSTRACT(title) : "", room, at(d, from), at(d, to), ago(60 * 24 * 5));
        const tid = Number(r.lastInsertRowid);
        talkIdByTitle[c.id + "|" + title] = tid;
        return tid;
      };
      const slots = (d, start) => {
        const [h, m] = start.split(":").map(Number);
        for (let r = 1; r <= 3; r++) {
          const session = C.SESSIONS[si++ % C.SESSIONS.length];
          for (let k = 0; k < 4; k++) {
            const from = h * 60 + m + k * 25, title = C.TALKS[ti++ % C.TALKS.length];
            const hm = (x) => String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
            put(d, "talk", title, session, speakerOf(title), rooms[r], hm(from), hm(from + 25));
          }
        }
      };
      for (let d = 0; d < days; d++) {
        if (d === 0) put(d, "break", "Registration & welcome coffee", "", "", "Level 2 Foyer", "08:00", "09:00");
        const kn = C.KEYNOTES[d % C.KEYNOTES.length];
        put(d, "keynote", kn[0], "Keynote", kn[1], rooms[0], "09:00", "10:00");
        put(d, "break", "Coffee break", "", "", "Level 2 Foyer", "10:00", "10:30");
        slots(d, "10:30");
        put(d, "break", "Lunch", "", "", "Exhibition Hall A", "12:10", "13:30");
        if (full) slots(d, "13:30");
        put(d, "poster", "Poster session " + (d + 1), "Posters", "All poster presenters of day " + (d + 1), rooms[4], "15:10", "16:30");
        if (d === 0) put(d, "panel", "Panel: The Future of Peer Review", "Panel", "Claire Dubois-Lefèvre, Nurul Aina binti Ahmad Faizal, Emre Yıldırım, Hannah Whitfield (chair)", rooms[0], "16:30", "17:30");
        if (d === 1) put(d, "tutorial", "Tutorial: Building Label-Efficient Pipelines in a Weekend", "Tutorial", "Muhammad Haziq bin Rosli, Tan Wei Ling", rooms[1], "16:30", "18:00");
        if (d === 1) put(d, "workshop", "Workshop: AI for Health in the Global South", "Workshop", "Grace Wanjiru Kamau, Dewi Lestari Wulandari", rooms[2], "16:30", "18:00");
        if (d === 0) put(d, "social", "Welcome reception", "", "", "Plenary Foyer", "18:30", "20:30");
        if (d === 2 || (days < 3 && d === days - 1)) put(d, "social", "Conference dinner", "", "", "Riverside Ballroom", "19:00", "22:00");
        if (d === days - 1 && days > 1) put(d, "session", "Closing & best paper awards", "", "", rooms[0], "17:30", "18:00");
      }
      return true;
    }
    const tzOf = (c, fallback) => COUNTRY_TZ[c.country] || fallback;
    const tzFix = (c) => (c && /sydney/i.test(c.city || "") ? "Australia/Sydney" : c && /montr|toronto/i.test(c.city || "") ? "America/Toronto"
      : c && /san francisco|seattle|san diego|los angeles/i.test(c.city || "") ? "America/Los_Angeles" : c && c.country === "US" ? "America/New_York" : null);
    makeProgramme(L, tzFix(L) || tzOf(L, "UTC"), 3, true);
    if (S) makeProgramme(S, tzFix(S) || tzOf(S, "UTC"), 20, true);
    makeProgramme(U[0], tzFix(U[0]) || tzOf(U[0], "UTC"), 10, false);
    makeProgramme(P[0], tzFix(P[0]) || tzOf(P[0], "UTC"), 0, true);
    q("INSERT INTO meta (key, value) VALUES ('demo_programmes', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(programmes));

    // My schedule at the live conference: saved talks, with a room change, a new time and a cancellation since I last looked.
    const liveTalks = q("SELECT * FROM talks WHERE conf_id = ? ORDER BY starts_at").all(L.id);
    if (liveTalks.length) {
      const save = q("INSERT OR IGNORE INTO talk_saves (user_id, talk_id, seen_at, created_at) VALUES (?, ?, ?, ?)");
      const mine = liveTalks.filter((t) => t.kind === "keynote" || t.kind === "panel" || t.kind === "social" || t.kind === "tutorial" || /Medical Imaging|Neural Rendering/.test(t.session)).slice(0, 14);
      mine.forEach((t) => save.run(me, t.id, NOW - 6 * 3600e3, NOW - 3 * DAY));
      for (const p of PEOPLE) for (const t of liveTalks) if (t.kind !== "break" && rnd() < 0.12) save.run(id[p.key], t.id, NOW, NOW - 2 * DAY);
      const changeable = mine.filter((t) => t.kind === "talk");
      const log = q("INSERT INTO talk_changes (talk_id, what, before, after, at) VALUES (?, ?, ?, ?, ?)");
      if (changeable[0]) { q("UPDATE talks SET room = 'Room 409' WHERE id = ?").run(changeable[0].id); log.run(changeable[0].id, "room", changeable[0].room, "Room 409", NOW - 2 * 3600e3); }
      if (changeable[2]) { const t = changeable[2]; q("UPDATE talks SET starts_at = ?, ends_at = ? WHERE id = ?").run(t.starts_at + DAY, t.ends_at + DAY, t.id);
        log.run(t.id, "time", iso(t.starts_at), iso(t.starts_at + DAY), NOW - 90 * MIN); }
      if (changeable[4]) { q("UPDATE talks SET status = 'cancelled' WHERE id = ?").run(changeable[4].id); log.run(changeable[4].id, "status", "scheduled", "cancelled", NOW - 40 * MIN); }
    }

    /* ---------- at the conference: who's here, meetups, business cards ---------- */
    const pres = q(`INSERT INTO presence (user_id, conf_id, visible, note, open_to_meet, since) VALUES (?, ?, ?, ?, ?, ?)`);
    [["aina", "Around Hall 403 most of the day. Happy to talk medical imaging or visiting positions.", "everyone", 1],
     ["okafor", "Keynote on day 1. Free most afternoons.", "everyone", 1], ["mateo", "Neural Rendering session, day 2. Coffee anytime ☕", "everyone", 1],
     ["xiaoyu", "Recruiting postdocs in multimodal learning. 欢迎来聊！", "everyone", 1], ["priya", "Ask me about edge FL.", "everyone", 1],
     ["haziq", "Poster #B-17 on day 2.", "everyone", 1], ["weiling", "", "friends", 1], ["minjun", "Looking for collaborators on embodied AI.", "everyone", 1],
     ["lukas", "First time in Asia! Recommendations welcome.", "everyone", 1], ["chiamaka", "", "everyone", 1], ["james", "Here until Saturday.", "everyone", 0],
     ["meiling", "Organising the graphics BoF on day 3.", "everyone", 1], ["dewi", "Poster next to Haziq's 🙂", "everyone", 1], ["tanaka", "", "friends", 0],
     ["junhao", "Hiring ML engineers in Singapore.", "everyone", 1], ["grace", "Workshop on AI for Health, day 2.", "everyone", 1]]
      .forEach(([k, note, vis, open], i) => pres.run(id[k], L.id, vis, note, open, NOW - (i * 37 + 20) * MIN));
    const liveDay = (d, hm) => zonedToUtc(addDays(L.start, d) + "T" + hm, tzFix(L) || tzOf(L, "UTC"));
    const meetAt = (d, hm) => Math.max(liveDay(d, hm), NOW + 3 * 3600e3);
    const insMeet = q(`INSERT INTO meetings (conf_id, from_user, to_user, starts_at, minutes, place, note, reply, status, created_at, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insMeet.run(L.id, id.mateo, me, meetAt(1, "15:30"), 30, "Level 2 café", "Would love to hear about your segmentation work, and maybe a joint workshop proposal?", "", "pending", ago(60), null);
    insMeet.run(L.id, me, id.tanaka, meetAt(1, "10:30"), 30, "Poster hall entrance", "Could we talk about graph-based retrieval for radiology reports?", "Yes, see you there!", "accepted", ago(600), ago(500));
    insMeet.run(L.id, me, id.okafor, meetAt(1, "12:15"), 60, "Lunch, Exhibition Hall A", "Lunch with Haziq to discuss his thesis plan.", "Perfect.", "accepted", ago(1200), ago(1100));
    insMeet.run(L.id, me, id.claire, meetAt(2, "11:00"), 30, "Plenary foyer", "Would you be open to a short chat about the peer review panel?", "", "pending", ago(240), null);
    insMeet.run(L.id, id.junhao, me, meetAt(0, "17:45"), 20, "Registration desk", "Quick hello before the reception?", "", "pending", ago(25), null);
    insMeet.run(L.id, id.minjun, me, meetAt(2, "16:00"), 30, "Room 405", "Catch up on our co-authored paper", "So sorry, I'll be at the workshop then. Another time?", "declined", ago(2000), ago(1900));
    insMeet.run(L.id, id.lukas, id.priya, meetAt(1, "14:00"), 30, "Coffee corner", "Edge FL questions", "", "pending", ago(100), null);
    insMeet.run(L.id, id.xiaoyu, id.okafor, meetAt(1, "09:30"), 30, "Speaker room", "", "", "accepted", ago(700), ago(650));
    const card = q("INSERT OR IGNORE INTO card_contacts (owner_id, contact_id, conf_id, via, note, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    const both = (a, b, c, note, m) => { card.run(id[a], id[b], c ? c.id : "", "scan", note || "", ago(m)); card.run(id[b], id[a], c ? c.id : "", "scan", "", ago(m)); };
    both("aina", "mateo", L, "Joint workshop idea: heritage + medical 3D", 100);
    both("aina", "priya", L, "", 300);
    both("aina", "minjun", P[0], "Robot ultrasound? Follow up in Jan", pastMin(P[0], 2));
    both("aina", "xiaoyu", P[1], "", pastMin(P[1], 1));
    both("aina", "grace", P[0], "Pilot in Nairobi clinics", pastMin(P[0], 1));
    both("lukas", "rafael", P[0], "", pastMin(P[0], 2));
    card.run(me, id.ingrid, "", "link", "From her email signature", ago(60 * 24 * 15));
    card.run(me, id.junhao, L.id, "link", "", ago(800));
    card.run(id.dewi, me, L.id, "link", "", ago(400));
    card.run(id.james, me, L.id, "link", "", ago(350));

    /* ---------- trip prep: plans and room sharing ---------- */
    const plan = q(`INSERT INTO trip_plans (user_id, conf_id, plan, updated_at) VALUES (?, ?, ?, ?)`);
    plan.run(me, U[0].id, JSON.stringify({ passport: "MY", home_city: "Kuala Lumpur", home_country: "MY", currency: "MYR", share_room: true, student: false,
      checks: { register: true, letter: true, visa: true, flight: true } }), ago(60 * 24 * 3));
    if (U[1]) plan.run(me, U[1].id, JSON.stringify({ passport: "MY", home_city: "Kuala Lumpur", home_country: "MY", currency: "MYR", checks: { register: true } }), ago(60 * 24 * 2));
    plan.run(id.haziq, U[0].id, JSON.stringify({ passport: "MY", home_city: "Kuala Lumpur", home_country: "MY", student: true, share_room: true, checks: { register: true, letter: true } }), ago(60 * 24));
    plan.run(id.oluwaseun, U[0].id, JSON.stringify({ passport: "NG", home_city: "Lagos", home_country: "NG", checks: { register: true, letter: true } }), ago(60 * 24 * 4));
    const share = q(`INSERT INTO room_shares (user_id, conf_id, check_in, check_out, gender, same_gender, budget_usd, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const ci = addDays(U[0].start, -1), co = addDays(U[0].end, 1);
    [["aina", ci, co, "woman", 1, 120, "Prefer somewhere within walking distance of the venue. Quiet, early riser, non-smoker."],
     ["weiling", ci, co, "woman", 1, 90, "PhD student budget 🙏 Happy to share a twin room."],
     ["oluwaseun", addDays(ci, 1), co, "woman", 1, 110, "Arriving a day later. Tidy and friendly!"],
     ["chiamaka", ci, addDays(co, -1), "woman", 0, 100, "Any hotel near the metro is fine."],
     ["lukas", ci, co, "man", 0, 95, "Night owl, but I promise to be quiet."],
     ["minh", ci, co, "man", 1, 70, "Student, looking for the cheapest option."],
     ["rafael", addDays(ci, -1), co, "man", 0, 120, ""],
     ["youssef", ci, co, "", 0, null, "Flexible on dates."]].forEach(([k, a, b, g, same, usd, note], i) => share.run(id[k], U[0].id, a, b, g, same, usd, note, ago(60 * (50 + i * 30))));
    if (U[1]) [["sofia", "woman", 0, 95, "Organising a shared house, see the travel group!"], ["ananya", "woman", 1, 90, ""], ["james", "man", 0, 100, ""]]
      .forEach(([k, g, same, usd, note], i) => share.run(id[k], U[1].id, addDays(U[1].start, -1), addDays(U[1].end, 1), g, same, usd, note, ago(60 * (200 + i * 40))));

    /* ---------- submission deadlines ---------- */
    const series = (c) => c && c.series;
    const follows = q("INSERT OR IGNORE INTO cfp_follows (user_id, series, created_at) VALUES (?, ?, ?)");
    const withFuture = all.filter((c) => (c.deadlines || []).some((d) => Date.parse(d.utc) > NOW) && c.field === "cs");
    const byAcr = (a) => withFuture.find((c) => c.acronym === a);
    const myFollows = [P[0], P[1], U[3], byAcr("ICML"), byAcr("IJCAI"), byAcr("ACL"), byAcr("MICCAI"), byAcr("ICCV"), byAcr("ISMB")].map(series).filter(Boolean);
    new Set(myFollows).forEach((s) => follows.run(me, s, ago(60 * 24 * 7)));
    for (const p of PEOPLE) if (p.key !== "aina") withFuture.filter((c) => c.sub === p.sub).slice(0, 3).forEach((c) => follows.run(id[p.key], c.series, ago(60 * 24 * 4)));
    q("INSERT OR IGNORE INTO cfp_fields (user_id, field, sub) VALUES (?, 'cs', 'AI'), (?, 'cs', 'MX')").run(me, me);
    q("INSERT OR IGNORE INTO cfp_fields (user_id, field, sub) VALUES (?, 'cs', 'CG')").run(id.mateo);

    /* ---------- Discuss: threads, replies, votes, slides, notifications ---------- */
    const insTopic = q(`INSERT INTO forum_topics (conf_id, user_id, kind, title, body, session, talk_date, speaker_id, speaker_ok, speaker_name, paper_url, talk_id, created_at, last_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`);
    const insPost = q("INSERT INTO forum_posts (topic_id, user_id, parent_id, body, mentions, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    const vote = q("INSERT OR IGNORE INTO forum_votes (kind, target, user_id) VALUES (?, ?, ?)");
    const followT = q("INSERT OR IGNORE INTO forum_follows (topic_id, user_id) VALUES (?, ?)");
    const note = q("INSERT INTO forum_notes (user_id, actor_id, topic_id, post_id, kind, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    const filesDir = path.join(dataDir, "uploads", "files");
    fs.mkdirSync(filesDir, { recursive: true });
    const voters = PEOPLE.map((p) => id[p.key]);
    let topicsMade = 0;
    const thread = (c, t, baseMin) => {
      if (!c) return;
      let talkId = null, title = t.title, session = t.session || "", speakerName = "", talkDate = "";
      if (t.kind === "keynote") {
        const k = q("SELECT * FROM talks WHERE conf_id = ? AND kind = 'keynote' ORDER BY starts_at LIMIT 1").get(c.id);
        if (!k) return;
        talkId = k.id; title = k.title; session = "Keynote"; speakerName = k.speakers; talkDate = dayOf(k.starts_at);
      } else if (t.kind === "talk") {
        talkId = talkIdByTitle[c.id + "|" + t.title] || null;
        const sp = PEOPLE.find((p) => p.key === t.speaker);
        speakerName = sp ? sp.name : "";
        const tk = talkId && q("SELECT starts_at FROM talks WHERE id = ?").get(talkId);
        talkDate = tk ? dayOf(tk.starts_at) : c.start;
      }
      const created = ago(baseMin);
      const tid = Number(insTopic.run(c.id, id[t.by], t.kind === "general" ? "general" : "talk", title, t.body || "", session, talkDate,
        t.speaker ? id[t.speaker] : null, t.ok ? 1 : 0, speakerName, talkId, created, NOW - baseMin * MIN).lastInsertRowid);
      topicsMade++;
      followT.run(tid, id[t.by]); if (t.speaker) followT.run(tid, id[t.speaker]);
      for (let v = 0; v < (t.votes || 0); v++) vote.run("topic", tid, voters[(tid * 3 + v * 5) % voters.length]);
      if (t.file) {
        const name = "demo-" + t.file[0] + "-" + crypto.randomBytes(4).toString("hex") + ".pdf";
        fs.copyFileSync(path.join(__dirname, "demo", "files", t.file[0] + ".pdf"), path.join(filesDir, name));
        q("INSERT INTO forum_files (topic_id, user_id, kind, name, file, size, created_at) VALUES (?, ?, 'slides', ?, ?, ?, ?)")
          .run(tid, id[t.speaker || t.by], t.file[1] + ".pdf", "/uploads/files/" + name, fs.statSync(path.join(filesDir, name)).size, created);
      }
      if (t.speaker && !t.ok && t.speaker === "aina") note.run(me, id[t.by], tid, null, "speaker", NOW - (baseMin - 1) * MIN, null);
      let m = baseMin;
      for (const [k, body, replies] of t.posts || []) {
        m = Math.max(2, m - 7 - Math.floor(rnd() * 40));
        const pid = Number(insPost.run(tid, id[k], null, body, "[]", ago(m)).lastInsertRowid);
        followT.run(tid, id[k]);
        for (let v = 0; v < 1 + Math.floor(rnd() * 6); v++) vote.run("post", pid, voters[(pid * 7 + v * 3) % voters.length]);
        for (const [rk, rbody, , mentions] of replies) {
          m = Math.max(1, m - 5 - Math.floor(rnd() * 30));
          const ments = (mentions || []).map((x) => id[x]);
          const rid = Number(insPost.run(tid, id[rk], pid, rbody, JSON.stringify(ments), ago(m)).lastInsertRowid);
          followT.run(tid, id[rk]);
          for (let v = 0; v < Math.floor(rnd() * 5); v++) vote.run("post", rid, voters[(rid * 5 + v * 11) % voters.length]);
          // What lands in Aina's Messages: replies to her, mentions of her, speakers answering her.
          if (ments.includes(me)) note.run(me, id[rk], tid, rid, "mention", NOW - m * MIN, null);
          else if (k === "aina" && rk !== "aina") note.run(me, id[rk], tid, rid, t.speaker === rk ? "answer" : "reply", NOW - m * MIN, m > 3000 ? NOW - (m - 60) * MIN : null);
        }
      }
      q("UPDATE forum_topics SET last_at = ? WHERE id = ?").run(NOW - m * MIN, tid);
    };
    C.FORUM.past.forEach((t, i) => thread(P[0], t, pastMin(P[0], -1) - i * 300));
    C.FORUM.past2.forEach((t, i) => thread(P[1], t, pastMin(P[1], -1) - i * 200));
    C.FORUM.live.forEach((t, i) => thread(L, t, 700 - i * 120));
    C.FORUM.up.forEach((t, i) => thread(U[0], t, 6000 - i * 1500));
    C.FORUM.soon.forEach((t, i) => thread(S, t, 2500 - i * 100));
    // Activity in a thread Aina follows.
    const live1 = q("SELECT id FROM forum_topics WHERE conf_id = ? AND user_id = ? ORDER BY id LIMIT 1").get(L.id, id.priya);
    if (live1) { followT.run(live1.id, me); note.run(me, id.james, live1.id, null, "activity", NOW - 35 * MIN, null); }

    /* ---------- data center: conferences waiting for review ---------- */
    const sub = q("INSERT INTO submissions (user_id, status, data, created_at) VALUES (?, 'pending', ?, ?)");
    const d1 = addDays(dayOf(NOW), 200), d2 = addDays(dayOf(NOW), 260);
    sub.run(me, JSON.stringify({ acronym: "ASMIA", name: "ASEAN Symposium on Medical Imaging and AI (demo submission)", organizer: "ASEAN Medical Imaging Network",
      field: "cs", sub: "MX", start: d1, end: addDays(d1, 2), city: "Penang", country: "MY", mode: "hybrid", link: "https://example.org/asmia", deadline: addDays(d1, -120),
      note: "Demo data: a fictional conference to show the review queue." }), ago(600));
    sub.run(id.grace, JSON.stringify({ acronym: "AfHealthAI", name: "African Workshop on AI for Health (demo submission)", organizer: "",
      field: "cs", sub: "MX", start: d2, end: addDays(d2, 1), city: "Nairobi", country: "KE", mode: "in-person", link: "https://example.org/afhealthai", deadline: "",
      note: "Demo data: a fictional conference to show the review queue." }), ago(300));

    db.exec("COMMIT");
    return { removed, users: PEOPLE.length + 1, topics: topicsMade, programmes, L, S, U, P, other: K.other };
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}

if (cmd === "status") status();
else if (cmd === "remove") { const r = remove(); console.log(`Removed ${r.users} demo accounts and ${r.programmes} demo programmes.`); }
else {
  const r = add();
  const name = (c) => (c ? `${c.acronym} ${c.year} (${c.id}, ${c.start})` : "-");
  console.log(`Demo data ready in ${dataDir}` + (r.removed.users ? ` (replaced ${r.removed.users} earlier demo accounts)` : "") + ".\n" +
    `  ${r.users} demo accounts, ${r.topics} discussion threads, sample programmes for ${r.programmes.length} conferences.\n` +
    `  Happening now: ${name(r.L)}\n  Soon: ${name(r.S)}\n  Upcoming: ${r.U.map(name).join(", ")}\n  Past: ${r.P.map(name).join(", ")}\n` +
    `  Log in as aina@${DOMAIN} (or any other demo scholar, e.g. okafor@, xiaoyu@, haziq@) with password ${PASSWORD}.\n` +
    `  Remove it all with: node --no-warnings scripts/demo_data.js remove`);
}
