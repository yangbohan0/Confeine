"use strict";
/*
 * At the conference: the programme and "my schedule", meeting up with people who are there,
 * and digital business cards.
 *
 * Programme
 *   Talks are entered by admins in the data center (one conference at a time, pasted or edited row by
 *   row). Times are stored in UTC and shown in the conference's own time zone (programme.tz).
 *   Scholars save talks to build their schedule. A reminder goes out before each saved talk (and each
 *   accepted meeting), and everyone who saved a talk is told when it moves room, changes time or is
 *   cancelled (phone push, live update on open pages, and a highlight on the talk until they look).
 *
 * Meet
 *   From a few days before a conference until the day after, people who are going can say "I'm here",
 *   to everyone at the conference or only to friends, and whether they are open to meeting. Others can
 *   ask them for a coffee or a meeting at a time and place; they accept or decline. Blocking hides
 *   people from each other everywhere here, and an answered or cancelled request can't be reopened.
 *
 * Business card
 *   Each scholar's card shows their public profile. In person, the card's QR code holds a short-lived
 *   signed link (it changes every few minutes, so a photo of it soon stops working): scanning it and
 *   tapping "Exchange" saves each other's cards and makes the two of you friends, since you are
 *   standing together. A permanent link (for slides, a badge or an email signature) only lets
 *   people save the card and send a friend request, which waits for the owner as usual.
 */
const crypto = require("node:crypto");

const DAY = 864e5;
const KINDS = new Set(["talk", "keynote", "panel", "poster", "workshop", "tutorial", "break", "social", "session"]);
const LIVE_MINUTES = 10; // how long a scanned QR code works
const OPEN_BEFORE = 3 * DAY, OPEN_AFTER = 1 * DAY; // "I'm here" and meetings: from 3 days before until the day after
const REMIND_CHOICES = new Set([0, 5, 10, 15, 30, 60]);

// Countries that keep one time zone; others (US, Canada, Australia, Brazil…) are chosen in the data center.
const COUNTRY_TZ = {
  MY: "Asia/Kuala_Lumpur", SG: "Asia/Singapore", CN: "Asia/Shanghai", HK: "Asia/Hong_Kong", MO: "Asia/Macau", TW: "Asia/Taipei",
  JP: "Asia/Tokyo", KR: "Asia/Seoul", IN: "Asia/Kolkata", TH: "Asia/Bangkok", VN: "Asia/Ho_Chi_Minh", PH: "Asia/Manila",
  AE: "Asia/Dubai", QA: "Asia/Qatar", SA: "Asia/Riyadh", IL: "Asia/Jerusalem", TR: "Europe/Istanbul", PK: "Asia/Karachi",
  BD: "Asia/Dhaka", LK: "Asia/Colombo", NP: "Asia/Kathmandu", GB: "Europe/London", IE: "Europe/Dublin", FR: "Europe/Paris",
  DE: "Europe/Berlin", IT: "Europe/Rome", ES: "Europe/Madrid", PT: "Europe/Lisbon", NL: "Europe/Amsterdam", BE: "Europe/Brussels",
  LU: "Europe/Luxembourg", CH: "Europe/Zurich", AT: "Europe/Vienna", PL: "Europe/Warsaw", CZ: "Europe/Prague", SK: "Europe/Bratislava",
  HU: "Europe/Budapest", SI: "Europe/Ljubljana", HR: "Europe/Zagreb", RS: "Europe/Belgrade", RO: "Europe/Bucharest", BG: "Europe/Sofia",
  GR: "Europe/Athens", CY: "Asia/Nicosia", MT: "Europe/Malta", SE: "Europe/Stockholm", NO: "Europe/Oslo", DK: "Europe/Copenhagen",
  FI: "Europe/Helsinki", EE: "Europe/Tallinn", LV: "Europe/Riga", LT: "Europe/Vilnius", IS: "Atlantic/Reykjavik", UA: "Europe/Kyiv",
  EG: "Africa/Cairo", MA: "Africa/Casablanca", ZA: "Africa/Johannesburg", KE: "Africa/Nairobi", NG: "Africa/Lagos", TZ: "Africa/Dar_es_Salaam",
  RW: "Africa/Kigali", GH: "Africa/Accra", NZ: "Pacific/Auckland", AR: "America/Argentina/Buenos_Aires", CL: "America/Santiago",
  CO: "America/Bogota", PE: "America/Lima", UY: "America/Montevideo", CR: "America/Costa_Rica", PA: "America/Panama", PR: "America/Puerto_Rico",
};

function validTz(tz) {
  if (!tz || typeof tz !== "string" || tz.length > 60) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}
// How far a time zone is ahead of UTC at a given moment, in ms.
function tzOffset(tz, ms) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
// "2026-12-02T09:30" in a time zone -> UTC ms (NaN if not a date and time).
function zonedToUtc(wall, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})$/.exec(String(wall || "").trim());
  if (!m) return NaN;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = guess - tzOffset(tz, guess);
  const again = guess - tzOffset(tz, t);
  if (again !== t) t = again;
  return t;
}
function utcToWall(ms, tz) {
  const d = new Date(ms + tzOffset(tz, ms));
  return d.toISOString().slice(0, 16);
}
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"));

function install(h) {
  const { route, q, json, str, conf, confCard, HttpError, limit, screen, blockedSet, publicUser, USER_COLS, nudge, sendEvent,
    makeFriends, friendRow, friendView, contactFor, registry, db, clock } = h;
  const nowMs = () => (clock ? clock() : Date.now());

  /* ---------------- shared ---------------- */
  function defaultTz(c) { return COUNTRY_TZ[c.country] || ""; }
  function programmeRow(confId) { return q("SELECT * FROM programme WHERE conf_id = ?").get(confId); }
  function tzOf(c) { const p = programmeRow(c.id); return (p && p.tz) || defaultTz(c) || "UTC"; }
  // The days a conference runs, as UTC ms bounds in its own time zone.
  function confWindow(c) {
    const tz = tzOf(c);
    const from = zonedToUtc(c.start + "T00:00", tz), to = zonedToUtc((c.end || c.start) + "T23:59", tz) + 60e3;
    return { tz, from, to, openFrom: from - OPEN_BEFORE, openTo: to + OPEN_AFTER };
  }
  function isOpen(c) { const w = confWindow(c), t = nowMs(); return t >= w.openFrom && t <= w.openTo; }
  function going(userId, confId) { const r = q("SELECT status FROM attendance WHERE user_id = ? AND conf_id = ?").get(userId, confId); return r && r.status; }
  function markGoing(userId, confId) {
    q("INSERT INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'going') ON CONFLICT(user_id, conf_id) DO UPDATE SET status = 'going'").run(userId, confId);
    q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run("conf:" + confId, userId);
  }
  function areFriends(x, y) { const r = friendRow(x, y); return !!r && r.status === "accepted"; }
  function userRow(id) { return q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ? AND u.banned = 0`).get(id); }
  function label(c) { return c.acronym + " " + c.year; }

  /* ---------------- programme ---------------- */
  function cleanTalk(b, tz, partial) {
    const out = {};
    if (!partial || "title" in b) { out.title = str(b.title, 300, "title"); if (!out.title) throw new HttpError(400, "missing_title"); }
    if (!partial || "kind" in b) { out.kind = KINDS.has(String(b.kind || "").toLowerCase()) ? String(b.kind).toLowerCase() : "talk"; }
    for (const [k, max] of [["session", 200], ["speakers", 400], ["abstract", 4000], ["room", 120], ["link", 500]]) if (!partial || k in b) out[k] = str(b[k], max, k);
    if (out.link && !/^https?:\/\//i.test(out.link)) throw new HttpError(400, "invalid_link");
    const time = (v, name) => {
      if (typeof v === "number") return v;
      if (/Z$|[+-]\d{2}:\d{2}$/.test(String(v || ""))) { const t = Date.parse(v); if (!isNaN(t)) return t; }
      const t = zonedToUtc(v, tz);
      if (isNaN(t)) throw new HttpError(400, "invalid_" + name);
      return t;
    };
    if (!partial || "start" in b) out.starts_at = time(b.start, "start");
    if (!partial || "end" in b) out.ends_at = b.end ? time(b.end, "end") : (out.starts_at != null ? out.starts_at + 30 * 60e3 : undefined);
    if (out.ends_at === undefined) delete out.ends_at;
    if ("status" in b) { if (!["scheduled", "cancelled"].includes(b.status)) throw new HttpError(400, "invalid_status"); out.status = b.status; }
    return out;
  }
  function savedSet(userId, confId) {
    if (!userId) return new Set();
    return new Set(q("SELECT s.talk_id FROM talk_saves s JOIN talks t ON t.id = s.talk_id WHERE s.user_id = ? AND t.conf_id = ?").all(userId, confId).map((r) => r.talk_id));
  }
  // What changed since it was first published: the latest room, time and status change.
  function changesFor(talkIds) {
    const out = {};
    if (!talkIds.length) return out;
    const rows = q(`SELECT * FROM talk_changes WHERE talk_id IN (${talkIds.map(() => "?").join(",")}) ORDER BY id`).all(...talkIds);
    for (const r of rows) {
      const o = out[r.talk_id] || (out[r.talk_id] = {});
      o[r.what] = { from: r.before, at: iso(r.at) };
      o.last_at = r.at;
      if (r.what === "status" && r.after === "scheduled") delete o.status;
    }
    return out;
  }
  // The forum's topic for each talk, when the forum is installed (forum_topics.talk_id).
  function topicsFor(confId) {
    const cols = q("PRAGMA table_info(forum_topics)").all().map((x) => x.name);
    if (!cols.includes("talk_id")) return {};
    return Object.fromEntries(q("SELECT talk_id, MIN(id) id FROM forum_topics WHERE conf_id = ? AND talk_id IS NOT NULL GROUP BY talk_id").all(confId).map((r) => [r.talk_id, r.id]));
  }
  function talkOut(t, extra) {
    return Object.assign({ id: t.id, conf_id: t.conf_id, kind: t.kind, title: t.title, session: t.session, speakers: t.speakers, abstract: t.abstract,
      room: t.room, link: t.link, start: iso(t.starts_at), end: iso(t.ends_at), status: t.status }, extra || {});
  }

  route("GET", "/api/conferences/([^/]+)/programme", (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    const p = programmeRow(c.id);
    const talks = q("SELECT * FROM talks WHERE conf_id = ? ORDER BY starts_at, room, id").all(c.id);
    const saved = savedSet(ctx.user && ctx.user.id, c.id);
    const changes = changesFor(talks.map((t) => t.id));
    const topics = topicsFor(c.id);
    const counts = Object.fromEntries(q("SELECT s.talk_id id, COUNT(*) n FROM talk_saves s JOIN talks t ON t.id = s.talk_id WHERE t.conf_id = ? GROUP BY s.talk_id").all(c.id).map((r) => [r.id, r.n]));
    return {
      conf_id: c.id, tz: tzOf(c), updated_at: p ? p.updated_at : null, forum: !!q("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forum_topics'").get(),
      rooms: [...new Set(talks.map((t) => t.room).filter(Boolean))].sort(),
      talks: talks.map((t) => talkOut(t, { saved: saved.has(t.id), saves: counts[t.id] || 0, topic_id: topics[t.id] || null, changed: changes[t.id] ? Object.assign({}, changes[t.id], { last_at: iso(changes[t.id].last_at) }) : null })),
    };
  });

  route("POST", "/api/talks/(\\d+)/save", (req, res, ctx, m) => {
    const t = q("SELECT * FROM talks WHERE id = ?").get(+m[1]);
    if (!t) throw new HttpError(404, "talk_not_found");
    q("INSERT OR IGNORE INTO talk_saves (user_id, talk_id, seen_at, created_at) VALUES (?, ?, ?, ?)").run(ctx.user.id, t.id, nowMs(), nowMs());
    // Saving a talk means you're going (or at least interested).
    q("INSERT OR IGNORE INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'interested')").run(ctx.user.id, t.conf_id);
    q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run("conf:" + t.conf_id, ctx.user.id);
    return { saved: true };
  }, true);
  route("DELETE", "/api/talks/(\\d+)/save", (req, res, ctx, m) => {
    q("DELETE FROM talk_saves WHERE user_id = ? AND talk_id = ?").run(ctx.user.id, +m[1]);
    return { saved: false };
  }, true);

  function remindMinutes(userId) { const r = q("SELECT remind_minutes FROM users WHERE id = ?").get(userId); return r ? r.remind_minutes : 10; }

  function meetingOut(mt, me) {
    const otherId = mt.from_user === me ? mt.to_user : mt.from_user;
    return { id: mt.id, conf_id: mt.conf_id, start: iso(mt.starts_at), end: iso(mt.starts_at + mt.minutes * 60e3), minutes: mt.minutes, place: mt.place, note: mt.note,
      status: mt.status, mine: mt.from_user === me, with: publicUser(userRow(otherId)), created_at: mt.created_at, reply: mt.reply || "" };
  }
  function meetingsOf(userId, confId) {
    const hidden = blockedSet(userId);
    const rows = q(`SELECT * FROM meetings WHERE (from_user = ? OR to_user = ?)${confId ? " AND conf_id = ?" : ""} ORDER BY starts_at`).all(...(confId ? [userId, userId, confId] : [userId, userId]));
    return rows.filter((r) => !hidden.has(r.from_user === userId ? r.to_user : r.from_user)).map((r) => meetingOut(r, userId)).filter((x) => x.with);
  }

  // My schedule: saved talks and accepted meetings, in time order, for one conference or all upcoming ones.
  route("GET", "/api/me/schedule", (req, res, ctx, m, query) => {
    const confId = str(query.get("conf"), 80, "conf");
    if (confId) conf(confId);
    const since = nowMs() - (confId ? 30 * DAY : DAY);
    const talks = q(`SELECT t.*, s.seen_at FROM talk_saves s JOIN talks t ON t.id = s.talk_id WHERE s.user_id = ?${confId ? " AND t.conf_id = ?" : " AND t.ends_at > ?"} ORDER BY t.starts_at`)
      .all(ctx.user.id, confId || since);
    const changes = changesFor(talks.map((t) => t.id));
    const items = talks.map((t) => {
      const ch = changes[t.id];
      return { type: "talk", talk: talkOut(t, { saved: true, changed: ch ? Object.assign({}, ch, { last_at: iso(ch.last_at) }) : null, unseen: !!ch && ch.last_at > (t.seen_at || 0) }), start: iso(t.starts_at), end: iso(t.ends_at) };
    });
    for (const mt of meetingsOf(ctx.user.id, confId)) {
      if (mt.status !== "accepted" && !(mt.status === "pending")) continue;
      if (!confId && Date.parse(mt.end) < since) continue;
      items.push({ type: "meeting", meeting: mt, start: mt.start, end: mt.end });
    }
    items.sort((a, b) => a.start.localeCompare(b.start));
    const confs = [...new Set(items.map((i) => (i.talk ? i.talk.conf_id : i.meeting.conf_id)))];
    return { items, remind_minutes: remindMinutes(ctx.user.id), unseen: items.filter((i) => i.talk && i.talk.unseen).length,
      tz: confId ? tzOf(conf(confId)) : null, conferences: confs.map(confCard).filter(Boolean).map((cc) => Object.assign(cc, { tz: tzOf(conf(cc.id)) })) };
  }, true);
  // I've looked at the changes: stop highlighting them.
  route("POST", "/api/me/schedule/seen", async (req, res, ctx) => {
    const b = await json(req);
    const confId = str(b.conf, 80, "conf");
    q(`UPDATE talk_saves SET seen_at = ? WHERE user_id = ?${confId ? " AND talk_id IN (SELECT id FROM talks WHERE conf_id = ?)" : ""}`).run(...(confId ? [nowMs(), ctx.user.id, confId] : [nowMs(), ctx.user.id]));
    return { ok: true };
  }, true);
  route("PUT", "/api/me/schedule/settings", async (req, res, ctx) => {
    const b = await json(req);
    const n = parseInt(b.remind_minutes, 10);
    if (!REMIND_CHOICES.has(n)) throw new HttpError(400, "invalid_remind_minutes");
    q("UPDATE users SET remind_minutes = ? WHERE id = ?").run(n, ctx.user.id);
    return { remind_minutes: n };
  }, true);

  /* ---------------- programme editing (data center) ---------------- */
  function requireAdmin(ctx) { if (!ctx.user || !ctx.user.is_admin) throw new HttpError(403, "forbidden"); }
  function touch(confId, tz) {
    q(`INSERT INTO programme (conf_id, tz, updated_at) VALUES (?, ?, ?) ON CONFLICT(conf_id) DO UPDATE SET updated_at = excluded.updated_at${tz ? ", tz = excluded.tz" : ""}`)
      .run(confId, tz || "", iso(nowMs()));
  }
  route("GET", "/api/admin/programme/([^/]+)", (req, res, ctx, m) => {
    requireAdmin(ctx);
    const c = conf(decodeURIComponent(m[1]));
    const p = programmeRow(c.id);
    const tz = tzOf(c);
    const talks = q("SELECT * FROM talks WHERE conf_id = ? ORDER BY starts_at, room, id").all(c.id).map((t) => talkOut(t, {
      start_local: utcToWall(t.starts_at, tz), end_local: utcToWall(t.ends_at, tz),
      saves: q("SELECT COUNT(*) n FROM talk_saves WHERE talk_id = ?").get(t.id).n }));
    return { conf: confCard(c.id), tz, tz_set: !!(p && p.tz), tz_guess: defaultTz(c), talks };
  }, true);
  route("PUT", "/api/admin/programme/([^/]+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const c = conf(decodeURIComponent(m[1]));
    const b = await json(req);
    if (!validTz(b.tz)) throw new HttpError(400, "invalid_tz");
    touch(c.id, b.tz);
    return { tz: b.tz };
  }, true);
  // Add talks: { talks: [{ title, start: "2026-12-02T09:30" (conference time) | ISO, end, room, kind, session, speakers, abstract, link }], replace }
  route("POST", "/api/admin/programme/([^/]+)/talks", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const c = conf(decodeURIComponent(m[1]));
    const b = await json(req);
    const tz = validTz(b.tz) ? b.tz : tzOf(c);
    const list = (Array.isArray(b.talks) ? b.talks : []).slice(0, 2000).map((t) => cleanTalk(t, tz));
    if (!list.length) throw new HttpError(400, "no_talks");
    for (const t of list) if (!(t.ends_at > t.starts_at)) throw new HttpError(400, "invalid_end");
    db.exec("BEGIN");
    try {
      if (b.replace) {
        // Saved talks keep their saves when the same title comes back; the rest are removed with their saves.
        q("DELETE FROM talks WHERE conf_id = ?").run(c.id);
      }
      const ins = q("INSERT INTO talks (conf_id, kind, title, session, speakers, abstract, room, link, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const t of list) ins.run(c.id, t.kind, t.title, t.session, t.speakers, t.abstract, t.room, t.link, t.starts_at, t.ends_at);
      touch(c.id, validTz(b.tz) ? b.tz : "");
      db.exec("COMMIT");
    } catch (e) { db.exec("ROLLBACK"); throw e; }
    return { added: list.length };
  }, true);

  // Edit one talk. Moving it, changing its time or cancelling it tells everyone who saved it.
  route("PUT", "/api/admin/talks/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const t = q("SELECT * FROM talks WHERE id = ?").get(+m[1]);
    if (!t) throw new HttpError(404, "talk_not_found");
    const c = conf(t.conf_id);
    return updateTalk(c, t, cleanTalk(await json(req), tzOf(c), true));
  }, true);
  function updateTalk(c, t, patch) {
    // A new start without a new end keeps the talk's length.
    if (patch.starts_at != null && !("ends_at" in patch)) patch.ends_at = patch.starts_at + (t.ends_at - t.starts_at);
    const next = Object.assign({}, t, patch);
    if (!(next.ends_at > next.starts_at)) throw new HttpError(400, "invalid_end");
    q(`UPDATE talks SET kind = ?, title = ?, session = ?, speakers = ?, abstract = ?, room = ?, link = ?, starts_at = ?, ends_at = ?, status = ?, updated_at = ? WHERE id = ?`)
      .run(next.kind, next.title, next.session, next.speakers, next.abstract, next.room, next.link, next.starts_at, next.ends_at, next.status, iso(nowMs()), t.id);
    touch(c.id);
    const changed = [];
    const log = q("INSERT INTO talk_changes (talk_id, what, before, after, at) VALUES (?, ?, ?, ?, ?)");
    if (next.room !== t.room) { log.run(t.id, "room", t.room, next.room, nowMs()); changed.push("room"); }
    if (next.starts_at !== t.starts_at) { log.run(t.id, "time", iso(t.starts_at), iso(next.starts_at), nowMs()); changed.push("time"); }
    if (next.status !== t.status) { log.run(t.id, "status", t.status, next.status, nowMs()); changed.push(next.status === "cancelled" ? "cancelled" : "restored"); }
    if (changed.includes("time")) q("UPDATE talk_saves SET reminded = 0 WHERE talk_id = ?").run(t.id);
    if (changed.length) tellSavers(c, t, next, changed);
    return { talk: talkOut(next), notified: changed.length ? q("SELECT COUNT(*) n FROM talk_saves WHERE talk_id = ?").get(t.id).n : 0 };
  }

  /* ---------------- programmes sent in by organizers (server/organizers.js) ----------------
     Rows use the conference's local time ("2027-03-02T09:30"). Applying a programme to a conference that
     already has one keeps every talk whose title comes back (with its saves), so a new time or room reaches
     the people who saved it; a talk left out is cancelled if anyone saved it, otherwise removed. */
  const titleKey = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function checkTalks(rows, tz) {
    if (!Array.isArray(rows)) throw new HttpError(400, "invalid_programme");
    if (rows.length > 1500) throw new HttpError(400, "too_many_talks");
    return rows.map((r, i) => {
      try {
        const t = cleanTalk(r || {}, tz);
        if (!(t.ends_at > t.starts_at)) throw new HttpError(400, "invalid_end");
        return t;
      } catch (e) {
        if (e instanceof HttpError) { e.extra = { row: i + 1 }; e.code = "invalid_programme_row"; }
        throw e;
      }
    });
  }
  function applyProgramme(c, rows, tz) {
    const list = checkTalks(rows, validTz(tz) ? tz : tzOf(c));
    if (validTz(tz)) touch(c.id, tz);
    const old = q("SELECT * FROM talks WHERE conf_id = ? ORDER BY starts_at, id").all(c.id);
    const byTitle = new Map();
    for (const t of old) { const k = titleKey(t.title); if (!byTitle.has(k)) byTitle.set(k, []); byTitle.get(k).push(t); }
    const ins = q("INSERT INTO talks (conf_id, kind, title, session, speakers, abstract, room, link, starts_at, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const kept = new Set();
    let added = 0, updated = 0, removed = 0;
    db.exec("SAVEPOINT programme");
    try {
      for (const t of list) {
        const same = (byTitle.get(titleKey(t.title)) || []).shift();
        if (same) {
          kept.add(same.id);
          const patch = Object.assign({}, t, { status: "scheduled" });
          if (["kind", "title", "session", "speakers", "abstract", "room", "link", "starts_at", "ends_at", "status"].some((k) => patch[k] !== same[k])) { updateTalk(c, same, patch); updated++; }
        } else {
          ins.run(c.id, t.kind, t.title, t.session, t.speakers, t.abstract, t.room, t.link, t.starts_at, t.ends_at);
          added++;
        }
      }
      for (const t of old) {
        if (kept.has(t.id)) continue;
        const saves = q("SELECT COUNT(*) n FROM talk_saves WHERE talk_id = ?").get(t.id).n;
        if (saves) { if (t.status !== "cancelled") updateTalk(c, t, { status: "cancelled" }); }
        else q("DELETE FROM talks WHERE id = ?").run(t.id);
        removed++;
      }
      touch(c.id);
      db.exec("RELEASE programme");
    } catch (e) { db.exec("ROLLBACK TO programme"); db.exec("RELEASE programme"); throw e; }
    return { added, updated, removed };
  }
  // The programme as rows in local time, for the organizer's form.
  function programmeRows(c) {
    const tz = tzOf(c);
    return { tz, tz_set: !!(programmeRow(c.id) || {}).tz, rows: q("SELECT * FROM talks WHERE conf_id = ? AND status = 'scheduled' ORDER BY starts_at, room, id").all(c.id).map((t) => ({
      start: utcToWall(t.starts_at, tz), end: utcToWall(t.ends_at, tz), room: t.room, kind: t.kind, session: t.session, title: t.title, speakers: t.speakers })) };
  }
  route("DELETE", "/api/admin/talks/(\\d+)", (req, res, ctx, m) => {
    requireAdmin(ctx);
    const t = q("SELECT * FROM talks WHERE id = ?").get(+m[1]);
    if (!t) throw new HttpError(404, "talk_not_found");
    q("DELETE FROM talks WHERE id = ?").run(t.id);
    touch(t.conf_id);
    return { ok: true };
  }, true);

  function fmtTime(ms, tz) {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  }
  function tellSavers(c, before, after, changed) {
    const tz = tzOf(c);
    const short = after.title.length > 60 ? after.title.slice(0, 57) + "…" : after.title;
    const parts = [];
    if (changed.includes("cancelled")) parts.push("Cancelled");
    if (changed.includes("restored")) parts.push("Back on the programme");
    if (changed.includes("room")) parts.push("Now in " + (after.room || "a new room"));
    if (changed.includes("time")) parts.push("New time " + fmtTime(after.starts_at, tz));
    const body = parts.join(" · ") + ": " + short;
    const payload = { conf_id: c.id, talk: talkOut(after), changed };
    for (const { user_id } of q("SELECT user_id FROM talk_saves WHERE talk_id = ?").all(before.id)) {
      sendEvent(user_id, "schedule", payload);
      nudge(user_id, { title: label(c) + " · programme change", titleZh: label(c) + " · 日程变更", body, channel: "reminders", data: { link: "#/c/" + c.id + "?tab=schedule&view=mine" } });
    }
  }

  /* ---------------- reminders ---------------- */
  // Runs every minute: talks and meetings starting within each person's reminder time.
  function tick(t = nowMs()) {
    let sent = 0;
    const talks = q(`SELECT s.user_id, s.talk_id, t.*, u.remind_minutes FROM talk_saves s JOIN talks t ON t.id = s.talk_id JOIN users u ON u.id = s.user_id
                     WHERE s.reminded = 0 AND t.status = 'scheduled' AND u.remind_minutes > 0 AND u.banned = 0 AND t.starts_at > ? AND t.starts_at - u.remind_minutes * 60000 <= ?`).all(t, t);
    for (const r of talks) {
      q("UPDATE talk_saves SET reminded = 1 WHERE user_id = ? AND talk_id = ?").run(r.user_id, r.talk_id);
      const c = h.confById(r.conf_id); if (!c) continue;
      const mins = Math.max(1, Math.round((r.starts_at - t) / 60e3));
      const body = `${r.title.length > 70 ? r.title.slice(0, 67) + "…" : r.title}${r.room ? " · " + r.room : ""}`;
      sendEvent(r.user_id, "remind", { type: "talk", conf_id: r.conf_id, id: r.talk_id, title: r.title, room: r.room, start: iso(r.starts_at), minutes: mins });
      nudge(r.user_id, { title: `In ${mins} min · ${label(c)}`, titleZh: `${mins} 分钟后开始 · ${label(c)}`, body, channel: "reminders", data: { link: "#/c/" + r.conf_id + "?tab=schedule&view=mine" } });
      sent++;
    }
    const meets = q(`SELECT * FROM meetings WHERE status = 'accepted' AND starts_at > ? AND starts_at <= ? + 60 * 60000 AND (reminded_from = 0 OR reminded_to = 0)`).all(t, t);
    for (const mt of meets) {
      for (const [who, col] of [[mt.from_user, "reminded_from"], [mt.to_user, "reminded_to"]]) {
        if (mt[col]) continue;
        const u = q("SELECT remind_minutes, banned FROM users WHERE id = ?").get(who);
        if (!u || u.banned || !u.remind_minutes || mt.starts_at - u.remind_minutes * 60e3 > t) continue;
        q(`UPDATE meetings SET ${col} = 1 WHERE id = ?`).run(mt.id);
        const other = userRow(who === mt.from_user ? mt.to_user : mt.from_user);
        if (!other || blockedSet(who).has(other.id)) continue;
        const mins = Math.max(1, Math.round((mt.starts_at - t) / 60e3));
        sendEvent(who, "remind", { type: "meeting", conf_id: mt.conf_id, id: mt.id, with: other.name, place: mt.place, start: iso(mt.starts_at), minutes: mins });
        nudge(who, { title: `Meeting in ${mins} min`, titleZh: `${mins} 分钟后约见`, body: `${other.name}${mt.place ? " · " + mt.place : ""}`, channel: "reminders", data: { link: "#/c/" + mt.conf_id + "?tab=people" } });
        sent++;
      }
    }
    return { sent };
  }

  /* ---------------- here now & meetings ---------------- */
  function presenceRow(userId, confId) { return q("SELECT * FROM presence WHERE user_id = ? AND conf_id = ?").get(userId, confId); }
  function presenceOut(p) { return p ? { visible: p.visible, note: p.note, open: !!p.open_to_meet, since: iso(p.since) } : null; }
  // Can `viewer` see that `p` is here?
  function canSee(p, viewerId, hidden) {
    if (p.user_id === viewerId) return true;
    if (hidden.has(p.user_id)) return false;
    return p.visible === "everyone" || areFriends(p.user_id, viewerId);
  }
  function hereList(c, viewer) {
    if (!isOpen(c)) return [];
    const hidden = blockedSet(viewer.id);
    const rows = q(`SELECT p.*, ${USER_COLS} FROM presence p JOIN users u ON u.id = p.user_id WHERE p.conf_id = ? AND u.banned = 0 ORDER BY p.since DESC`).all(c.id);
    return rows.filter((p) => p.user_id !== viewer.id && canSee(p, viewer.id, hidden)).map((p) => ({
      user: publicUser(p), note: p.note, open: !!p.open_to_meet, since: iso(p.since), friends: areFriends(p.user_id, viewer.id),
    }));
  }
  route("GET", "/api/conferences/([^/]+)/here", (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    const w = confWindow(c);
    const open = isOpen(c);
    const me = presenceRow(ctx.user.id, c.id);
    return { open, opens_at: iso(w.openFrom), closes_at: iso(w.openTo), tz: w.tz, start: iso(w.from), end: iso(w.to),
      going: going(ctx.user.id, c.id) || null, me: open ? presenceOut(me) : null, people: hereList(c, ctx.user), meetings: meetingsOf(ctx.user.id, c.id) };
  }, true);
  // "I'm here": visible = everyone | friends, note (e.g. "Ask me about graph learning"), open = open to meeting.
  route("PUT", "/api/conferences/([^/]+)/presence", async (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    if (!isOpen(c)) throw new HttpError(409, "not_during_conference");
    const b = await json(req);
    const visible = b.visible === "friends" ? "friends" : "everyone";
    const note = str(b.note, 140, "note");
    screen(note);
    const open = b.open === false ? 0 : 1;
    markGoing(ctx.user.id, c.id);
    q(`INSERT INTO presence (user_id, conf_id, visible, note, open_to_meet, since) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, conf_id) DO UPDATE SET visible = excluded.visible, note = excluded.note, open_to_meet = excluded.open_to_meet`).run(ctx.user.id, c.id, visible, note, open, nowMs());
    return { me: presenceOut(presenceRow(ctx.user.id, c.id)) };
  }, true);
  route("DELETE", "/api/conferences/([^/]+)/presence", (req, res, ctx, m) => {
    q("DELETE FROM presence WHERE user_id = ? AND conf_id = ?").run(ctx.user.id, decodeURIComponent(m[1]));
    return { me: null };
  }, true);

  // Ask someone who is here (and open to meeting) for a coffee or a meeting.
  route("POST", "/api/conferences/([^/]+)/meetings", async (req, res, ctx, m) => {
    limit(req, "meeting", 30, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    if (!isOpen(c)) throw new HttpError(409, "not_during_conference");
    const b = await json(req);
    const to = parseInt(b.to, 10);
    if (!to || to === ctx.user.id) throw new HttpError(400, "invalid_user");
    if (blockedSet(ctx.user.id).has(to) || !userRow(to)) throw new HttpError(404, "user_not_found");
    const p = presenceRow(to, c.id);
    if (!p || !canSee(p, ctx.user.id, new Set())) throw new HttpError(404, "not_here");
    if (!p.open_to_meet) throw new HttpError(409, "not_open_to_meet");
    const start = Date.parse(b.start);
    const w = confWindow(c);
    if (isNaN(start) || start < nowMs() - 5 * 60e3 || start < w.openFrom || start > w.openTo) throw new HttpError(400, "invalid_start");
    const minutes = [15, 30, 45, 60, 90].includes(+b.minutes) ? +b.minutes : 30;
    const place = str(b.place, 120, "place"), note = str(b.note, 400, "note");
    screen(place, note);
    if (q("SELECT 1 FROM meetings WHERE conf_id = ? AND from_user = ? AND to_user = ? AND status = 'pending'").get(c.id, ctx.user.id, to)) throw new HttpError(409, "already_asked");
    if (q("SELECT COUNT(*) n FROM meetings WHERE conf_id = ? AND from_user = ? AND to_user = ? AND status = 'declined'").get(c.id, ctx.user.id, to).n >= 2) throw new HttpError(409, "already_asked");
    markGoing(ctx.user.id, c.id);
    const id = Number(q("INSERT INTO meetings (conf_id, from_user, to_user, starts_at, minutes, place, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(c.id, ctx.user.id, to, start, minutes, place, note, iso(nowMs())).lastInsertRowid);
    nudge(to, { title: ctx.user.name, body: `would like to meet at ${label(c)}, ${fmtTime(start, w.tz)}${place ? " · " + place : ""}`, zh: `希望在 ${label(c)} 与您约见，${fmtTime(start, w.tz)}${place ? " · " + place : ""}`, data: { link: "#/c/" + c.id + "?tab=people" },
      email: { kind: "meet", actor: ctx.user.id, ref: "meet:" + id, link: "#/c/" + c.id + "?tab=people",
        zh: `${ctx.user.name} 想在 ${label(c)} 与您会面`, en: `${ctx.user.name} would like to meet you at ${label(c)}` } });
    return { meeting: meetingOut(q("SELECT * FROM meetings WHERE id = ?").get(id), ctx.user.id) };
  }, true);

  route("POST", "/api/meetings/(\\d+)/(accept|decline|cancel)", async (req, res, ctx, m) => {
    const mt = q("SELECT * FROM meetings WHERE id = ? AND (from_user = ? OR to_user = ?)").get(+m[1], ctx.user.id, ctx.user.id);
    if (!mt) throw new HttpError(404, "meeting_not_found");
    const other = mt.from_user === ctx.user.id ? mt.to_user : mt.from_user;
    if (blockedSet(ctx.user.id).has(other)) throw new HttpError(403, "blocked");
    const b = await json(req);
    const reply = str(b.reply, 200, "reply");
    screen(reply);
    const act = m[2];
    const c = h.confById(mt.conf_id);
    if (act === "cancel") {
      if (!["pending", "accepted"].includes(mt.status)) throw new HttpError(409, "meeting_answered");
      q("UPDATE meetings SET status = 'cancelled', answered_at = ? WHERE id = ?").run(iso(nowMs()), mt.id);
      if (mt.status === "accepted" || mt.to_user === ctx.user.id) nudge(other, { title: ctx.user.name, body: "cancelled your meeting" + (c ? " at " + label(c) : ""), zh: "取消了" + (c ? " " + label(c) + " 的" : "") + "约见", data: { link: "#/c/" + mt.conf_id + "?tab=people" } });
      else nudge(other);
    } else {
      if (mt.to_user !== ctx.user.id) throw new HttpError(403, "not_yours");
      if (mt.status !== "pending") throw new HttpError(409, "meeting_answered");
      q("UPDATE meetings SET status = ?, reply = ?, answered_at = ? WHERE id = ?").run(act === "accept" ? "accepted" : "declined", reply, iso(nowMs()), mt.id);
      if (act === "accept") nudge(other, { title: ctx.user.name, body: "accepted your meeting" + (c ? " at " + label(c) : ""), zh: "接受了" + (c ? " " + label(c) + " 的" : "") + "约见", data: { link: "#/c/" + mt.conf_id + "?tab=people" } });
      nudge(ctx.user.id);
    }
    return { meeting: meetingOut(q("SELECT * FROM meetings WHERE id = ?").get(mt.id), ctx.user.id) };
  }, true);
  // Meeting requests waiting for my answer (all conferences), for the Messages page.
  route("GET", "/api/meetings", (req, res, ctx) => {
    const hidden = blockedSet(ctx.user.id);
    const rows = q("SELECT * FROM meetings WHERE to_user = ? AND status = 'pending' AND starts_at > ? ORDER BY starts_at").all(ctx.user.id, nowMs() - 60 * 60e3);
    return { incoming: rows.filter((r) => !hidden.has(r.from_user)).map((r) => Object.assign(meetingOut(r, ctx.user.id), { conf: confCard(r.conf_id), tz: h.confById(r.conf_id) ? tzOf(h.confById(r.conf_id)) : "UTC" })).filter((x) => x.with && x.conf) };
  }, true);
  function pendingMeetings(userId) {
    const hidden = blockedSet(userId);
    return q("SELECT from_user FROM meetings WHERE to_user = ? AND status = 'pending' AND starts_at > ?").all(userId, nowMs() - 60 * 60e3).filter((r) => !hidden.has(r.from_user)).length;
  }

  /* ---------------- business cards ---------------- */
  function secret() {
    let s = registry.getMeta(db, "card_secret");
    if (!s) { s = crypto.randomBytes(32).toString("hex"); registry.setMeta(db, "card_secret", s); }
    return s;
  }
  const sign = (s) => crypto.createHmac("sha256", secret()).update(s).digest("base64url").slice(0, 16);
  function liveToken(userId, t = nowMs()) {
    // Windows of LIVE_MINUTES: a code shown now keeps working until the end of the next window.
    const exp = (Math.floor(t / (LIVE_MINUTES * 60e3)) + 2) * LIVE_MINUTES * 60e3;
    const body = userId.toString(36) + "." + Math.floor(exp / 1000).toString(36);
    return { token: body + "." + sign(body), expires: exp };
  }
  function linkToken(userId) {
    let t = q("SELECT card_token FROM users WHERE id = ?").get(userId).card_token;
    if (!t) { t = crypto.randomBytes(9).toString("base64url"); q("UPDATE users SET card_token = ? WHERE id = ?").run(t, userId); }
    return t;
  }
  // Which card a token opens, and whether it's the in-person (live) kind.
  function readToken(token) {
    const s = String(token || "");
    const live = /^([0-9a-z]{1,9})\.([0-9a-z]{1,9})\.([A-Za-z0-9_-]{16})$/.exec(s);
    if (live) {
      const body = live[1] + "." + live[2];
      const good = crypto.timingSafeEqual(Buffer.from(sign(body)), Buffer.from(live[3]));
      if (!good) throw new HttpError(404, "card_not_found");
      if (parseInt(live[2], 36) * 1000 < nowMs()) throw new HttpError(410, "card_expired");
      const row = userRow(parseInt(live[1], 36));
      if (!row) throw new HttpError(404, "card_not_found");
      return { row, live: true };
    }
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(s)) throw new HttpError(404, "card_not_found");
    const u = q("SELECT id FROM users WHERE card_token = ? AND banned = 0").get(s);
    if (!u) throw new HttpError(404, "card_not_found");
    return { row: userRow(u.id), live: false };
  }
  function cardOut(row, viewer) {
    const u = publicUser(row);
    return { id: u.id, name: u.name, title: u.title, institution: u.institution, field: u.field, sub: u.sub, country: u.country, city: u.city,
      avatar: u.avatar, orcid: u.orcid, homepage: u.homepage, scholar_url: u.scholar_url, linkedin: u.linkedin, researchgate: u.researchgate,
      twitter: u.twitter, topics: u.topics.slice(0, 4), h_index: u.h_index, citations: u.citations, metrics_verified: u.metrics_verified,
      work_domain: u.work_domain, contact: contactFor(row, viewer || { id: 0 }), is_demo: u.is_demo };
  }
  // A conference both of us are at right now, to remember where we met.
  function sharedLiveConf(x, y) {
    const rows = q("SELECT a1.conf_id FROM attendance a1 JOIN attendance a2 ON a2.conf_id = a1.conf_id WHERE a1.user_id = ? AND a2.user_id = ?").all(x, y);
    for (const r of rows) { const c = h.confById(r.conf_id); if (c && isOpen(c)) return c.id; }
    return "";
  }
  function saveCard(owner, contact, via, confId) {
    q(`INSERT INTO card_contacts (owner_id, contact_id, conf_id, via, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(owner_id, contact_id) DO UPDATE SET conf_id = CASE WHEN card_contacts.conf_id = '' THEN excluded.conf_id ELSE card_contacts.conf_id END`)
      .run(owner, contact, confId || "", via, iso(nowMs()));
  }

  route("GET", "/api/me/card", (req, res, ctx) => {
    const row = userRow(ctx.user.id);
    const live = liveToken(ctx.user.id);
    return { card: cardOut(row, ctx.user), live_token: live.token, live_expires: iso(live.expires), refresh_in: LIVE_MINUTES * 60, link_token: linkToken(ctx.user.id) };
  }, true);
  // A new permanent link; the old one stops working.
  route("POST", "/api/me/card/link", (req, res, ctx) => {
    q("UPDATE users SET card_token = ? WHERE id = ?").run(crypto.randomBytes(9).toString("base64url"), ctx.user.id);
    return { link_token: linkToken(ctx.user.id) };
  }, true);
  route("GET", "/api/cards/([^/]+)", (req, res, ctx, m) => {
    limit(req, "card", 120, 60e3);
    const { row, live } = readToken(decodeURIComponent(m[1]));
    const mine = !!ctx.user && ctx.user.id === row.id;
    if (ctx.user && !mine && blockedSet(ctx.user.id).has(row.id)) throw new HttpError(404, "card_not_found");
    const saved = ctx.user && !mine ? !!q("SELECT 1 FROM card_contacts WHERE owner_id = ? AND contact_id = ?").get(ctx.user.id, row.id) : false;
    return { card: cardOut(row, ctx.user), live, mine, saved, friendship: ctx.user && !mine ? friendView(friendRow(ctx.user.id, row.id), ctx.user.id) : null };
  });
  // Scanning a live code and tapping Exchange: both cards saved, and we become friends.
  // A permanent link: their card is saved to my collection, and a friend request goes to them if I ask.
  route("POST", "/api/cards/([^/]+)/exchange", async (req, res, ctx, m) => {
    limit(req, "card-exchange", 60, 3600e3);
    const { row, live } = readToken(decodeURIComponent(m[1]));
    if (row.id === ctx.user.id) throw new HttpError(400, "own_card");
    if (blockedSet(ctx.user.id).has(row.id)) throw new HttpError(404, "card_not_found");
    const b = await json(req);
    const confId = sharedLiveConf(ctx.user.id, row.id);
    saveCard(ctx.user.id, row.id, live ? "scan" : "link", confId);
    let friends = areFriends(ctx.user.id, row.id);
    if (live) {
      saveCard(row.id, ctx.user.id, "scan", confId);
      if (!friends) { makeFriends(ctx.user.id, row.id, row.id); friends = true; }
      sendEvent(row.id, "card", { from: cardOut(userRow(ctx.user.id), { id: row.id }) });
      nudge(row.id, { title: ctx.user.name, body: "exchanged cards with you on Confeine", zh: "与您交换了电子名片", data: { link: "#/card" } });
    } else if (b.friend && !friendRow(ctx.user.id, row.id)) {
      const [a, bb] = ctx.user.id < row.id ? [ctx.user.id, row.id] : [row.id, ctx.user.id];
      q("INSERT INTO friends (a, b, requested_by, status) VALUES (?, ?, ?, 'pending')").run(a, bb, ctx.user.id);
      nudge(row.id, { title: ctx.user.name, body: "wants to be your friend on Confeine", zh: "请求添加您为好友", data: { link: "#/friends" },
        email: { kind: "friend", actor: ctx.user.id, ref: "friend:" + ctx.user.id, link: "#/friends", zh: `${ctx.user.name} 请求添加您为好友`, en: `${ctx.user.name} sent you a friend request` } });
    }
    return { saved: true, live, friendship: friendView(friendRow(ctx.user.id, row.id), ctx.user.id), conf: confId ? confCard(confId) : null };
  }, true);
  route("GET", "/api/me/cards", (req, res, ctx) => {
    const hidden = blockedSet(ctx.user.id);
    const rows = q(`SELECT k.conf_id AS met_at, k.via, k.note AS card_note, k.created_at AS saved_at, ${USER_COLS} FROM card_contacts k JOIN users u ON u.id = k.contact_id
                    WHERE k.owner_id = ? AND u.banned = 0 ORDER BY k.created_at DESC`).all(ctx.user.id);
    return { cards: rows.filter((r) => !hidden.has(r.id)).map((r) => ({ card: cardOut(r, ctx.user), conf: r.met_at ? confCard(r.met_at) : null, via: r.via, note: r.card_note, saved_at: r.saved_at })) };
  }, true);
  route("PUT", "/api/me/cards/(\\d+)", async (req, res, ctx, m) => {
    const b = await json(req);
    const note = str(b.note, 300, "note");
    const r = q("UPDATE card_contacts SET note = ? WHERE owner_id = ? AND contact_id = ?").run(note, ctx.user.id, +m[1]);
    if (!r.changes) throw new HttpError(404, "card_not_found");
    return { note };
  }, true);
  route("DELETE", "/api/me/cards/(\\d+)", (req, res, ctx, m) => {
    q("DELETE FROM card_contacts WHERE owner_id = ? AND contact_id = ?").run(ctx.user.id, +m[1]);
    return { ok: true };
  }, true);

  return { tick, pendingMeetings, liveToken, tzOf, defaultTz, checkTalks, applyProgramme, programmeRows };
}

module.exports = { install, zonedToUtc, utcToWall, tzOffset, validTz, COUNTRY_TZ };
