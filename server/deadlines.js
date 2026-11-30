"use strict";
/*
 * Submission deadlines: the CFP calendar, what each scholar follows, reminders and calendar feeds.
 *
 * What a scholar follows:
 *   - conference series they follow (cfp_follows), so next year's edition is followed too;
 *   - conferences they marked "going" or "interested" (unless they switch that off);
 *   - research fields or areas they subscribe to (cfp_fields).
 * Followed conferences get a reminder a chosen number of days before each deadline (default 7 and 1).
 * Only those (followed, going, interested) appear in "my" calendar and the calendar feed.
 * Subscribed fields are broad (a field can hold hundreds of conferences), so they only get a weekly
 * round-up of what closes in the next two weeks.
 * Reminders show on the Messages page, update the badge, go to phones, and are emailed through
 * server/notify.js (kind "deadline"). A private calendar feed (/cal/<token>.ics) carries the
 * same deadlines into Google, Apple or Outlook calendars.
 */
const crypto = require("node:crypto");

const DAY = 864e5;
const LEADS = [30, 14, 7, 3, 1];
const DEFAULT_LEAD = "7,1";
const DIGEST_EVERY = 7 * DAY;
const DIGEST_AHEAD = 14 * DAY;
const CATS = ["open", "abstract", "paper", "notification", "camera", "registration", "proposal", "other"];

// The many deadline names organizers use, sorted into a few kinds.
function category(type) {
  const t = String(type || "").toLowerCase();
  if (/\bopens?\b|opening|submissions? start|call opens/.test(t)) return "open";
  if (/camera|final (paper|version)|publication[- ]ready/.test(t)) return "camera";
  if (/notif|decision|accept/.test(t)) return "notification";
  if (/regist/.test(t)) return "registration";
  if (/abstract/.test(t)) return "abstract";
  if (/proposal|session|workshop|tutorial|symposi|minisymposium|panel/.test(t)) return "proposal";
  if (!t || /paper|submission|full|manuscript/.test(t)) return "paper";
  return "other";
}
const CAT_NAME = {
  open: ["投稿开放", "Submissions open"],
  abstract: ["摘要截止", "Abstract deadline"], paper: ["论文截止", "Paper deadline"], notification: ["录用通知", "Notification"],
  camera: ["终稿截止", "Camera-ready"], registration: ["注册截止", "Registration deadline"], proposal: ["提案截止", "Proposal deadline"],
  other: ["截止", "Deadline"],
};

function parseLead(s) {
  const out = String(s == null ? DEFAULT_LEAD : s).split(",").map(Number).filter((n) => LEADS.includes(n));
  return [...new Set(out)].sort((a, b) => b - a);
}
const daysLeft = (ms, nowMs) => Math.max(0, Math.ceil((ms - nowMs) / DAY));

function createDeadlines({ db, conferences, nudge, enqueueEmail, log = console }) {
  const q = (sql) => db.prepare(sql);
  db.exec(`
CREATE TABLE IF NOT EXISTS cfp_follows (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (user_id, series)
);
CREATE TABLE IF NOT EXISTS cfp_fields (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field   TEXT NOT NULL,
  sub     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, field, sub)
);
-- One row per reminder shown to a scholar. kind 'deadline': a followed conference's deadline is
-- 'lead' days away. kind 'digest': the weekly round-up for subscribed fields (items in JSON).
CREATE TABLE IF NOT EXISTS cfp_alerts (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  conf_id    TEXT NOT NULL DEFAULT '',
  dtype      TEXT NOT NULL DEFAULT '',
  utc        TEXT NOT NULL DEFAULT '',
  lead       INTEGER NOT NULL DEFAULT 0,
  items      TEXT NOT NULL DEFAULT '[]',
  seen       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, kind, conf_id, dtype, utc, lead)
);
CREATE INDEX IF NOT EXISTS cfp_alerts_user ON cfp_alerts(user_id, seen);`);

  /* ---------------- all deadlines, flattened ---------------- */
  let flat = { key: null, list: [] };
  function allDeadlines() {
    const cache = conferences();
    if (flat.key !== cache) {
      const list = [];
      for (const c of cache.byId.values()) {
        for (const d of c.deadlines || []) {
          const ms = Date.parse(d.utc);
          if (isNaN(ms)) continue;
          list.push({ c, type: d.type || "paper", cat: category(d.type), utc: d.utc, ms, note: d.note || "" });
        }
      }
      list.sort((a, b) => a.ms - b.ms || a.c.acronym.localeCompare(b.c.acronym));
      flat = { key: cache, list };
    }
    return flat.list;
  }

  /* ---------------- what a scholar follows ---------------- */
  function settings(userId) {
    const u = q("SELECT cfp_lead, cfp_attending, email_deadline FROM users WHERE id = ?").get(userId);
    return { lead: parseLead(u.cfp_lead), attending: !!u.cfp_attending, email: !!u.email_deadline };
  }
  function interests(userId) {
    const s = settings(userId);
    return {
      settings: s,
      series: new Set(q("SELECT series FROM cfp_follows WHERE user_id = ?").all(userId).map((r) => r.series)),
      attending: s.attending ? new Set(q("SELECT conf_id FROM attendance WHERE user_id = ?").all(userId).map((r) => r.conf_id)) : new Set(),
      fields: q("SELECT field, sub FROM cfp_fields WHERE user_id = ? ORDER BY field, sub").all(userId),
    };
  }
  // Why this deadline is on my list: "follow", "attend", "field", or null.
  function reason(c, it) {
    if (it.series.has(c.series)) return "follow";
    if (it.attending.has(c.id)) return "attend";
    if (it.fields.some((f) => f.field === c.field && (!f.sub || f.sub === c.sub))) return "field";
    return null;
  }

  // Deadlines for the calendar page. p: { scope: "mine"|"all", from, to (ms), field, sub, cat, q, limit }
  function list(userId, p) {
    const it = userId ? interests(userId) : null;
    const text = String(p.q || "").trim().toLowerCase();
    const out = [];
    let total = 0;
    for (const d of allDeadlines()) {
      if (d.ms < p.from || d.ms >= p.to) continue;
      const c = d.c;
      if (p.field && c.field !== p.field) continue;
      if (p.sub && c.sub !== p.sub) continue;
      if (p.cat && d.cat !== p.cat) continue;
      if (text && !(c.acronym + " " + c.name + " " + (c.city || "")).toLowerCase().includes(text)) continue;
      const why = it ? reason(c, it) : null;
      // "Mine" (and my calendar feed) holds only conferences I chose: followed, going or interested.
      // Subscribed fields only feed the weekly round-up.
      if (p.scope === "mine" && (!why || why === "field")) continue;
      total++;
      if (out.length < p.limit) out.push({ conf_id: c.id, type: d.type, cat: d.cat, utc: d.utc, note: d.note, why, followed: !!(it && it.series.has(c.series)) });
    }
    return { items: out, total };
  }

  /* ---------------- reminders ---------------- */
  const insertAlert = q(`INSERT OR IGNORE INTO cfp_alerts (user_id, kind, conf_id, dtype, utc, lead, items, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  // The first submission deadline still ahead (abstract or paper), for "submissions are open, due …".
  function nextSubmission(c, nowMs) {
    const d = (c.deadlines || []).map((x) => ({ cat: category(x.type), ms: Date.parse(x.utc) }))
      .filter((x) => (x.cat === "abstract" || x.cat === "paper") && x.ms > nowMs).sort((a, b) => a.ms - b.ms)[0];
    return d || null;
  }
  const dayEn = (ms) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const dayZh = (ms) => { const x = new Date(ms); return `${x.getUTCFullYear()}年${x.getUTCMonth() + 1}月${x.getUTCDate()}日`; };
  // "conference: 1–4 Dec 2026", so a reminder never reads as the conference date.
  const confWhen = (c) => ({ zh: `会议 ${dayZh(Date.parse(c.start))}–${dayZh(Date.parse(c.end))}`, en: `conference ${dayEn(Date.parse(c.start))} – ${dayEn(Date.parse(c.end))}` });
  function alertText(c, d, days, nowMs) {
    const [zh, en] = CAT_NAME[d.cat], cw = confWhen(c);
    if (d.cat === "open") {
      const due = nextSubmission(c, nowMs);
      return { zh: `${c.acronym} ${c.year} 已开放投稿${due ? `，截止 ${dayZh(due.ms)}` : ""}（${cw.zh}）`,
        en: `${c.acronym} ${c.year}: submissions are open${due ? `, due ${dayEn(due.ms)}` : ""} (${cw.en})` };
    }
    const when = days <= 1 ? ["明天截止", "closes within a day"] : [`还剩 ${days} 天`, `closes in ${days} days`];
    return { zh: `${c.acronym} ${c.year} ${zh}${when[0]}，${dayZh(d.ms)}（${cw.zh}）`, en: `${c.acronym} ${c.year}: ${en.toLowerCase()} ${when[1]}, ${dayEn(d.ms)} (${cw.en})` };
  }

  // Create the reminders that are due now. Safe to run often: each reminder is made once.
  function run(nowMs = Date.now()) {
    const users = q(`SELECT id FROM users WHERE banned = 0 AND (
                       id IN (SELECT user_id FROM cfp_follows) OR id IN (SELECT user_id FROM cfp_fields)
                       OR (cfp_attending = 1 AND id IN (SELECT user_id FROM attendance)))`).all().map((r) => r.id);
    const fresh = newConferences(nowMs);
    if (!users.length) return { alerts: 0, digests: 0, newconf: fresh };
    const all = allDeadlines();
    const upcoming = all.filter((d) => d.ms > nowMs && d.ms - nowMs <= 31 * DAY && d.cat !== "open");
    // Submissions opening: one reminder on the day they open (up to three days late if the server was down).
    const opened = all.filter((d) => d.cat === "open" && d.ms <= nowMs && nowMs - d.ms < 3 * DAY);
    let alerts = 0, digests = 0;
    for (const uid of users) {
      const it = interests(uid);
      const made = [];
      for (const d of upcoming) {
        const why = reason(d.c, it);
        if (why !== "follow" && why !== "attend") continue;
        // Only the nearest reminder day already reached: following late doesn't bring a pile of old reminders.
        const crossed = it.settings.lead.filter((L) => d.ms - nowMs <= L * DAY);
        if (!crossed.length) continue;
        const lead = Math.min(...crossed);
        const r = insertAlert.run(uid, "deadline", d.c.id, d.type, d.utc, lead, "[]", nowMs);
        if (r.changes) made.push({ id: Number(r.lastInsertRowid), d });
      }
      for (const d of opened) {
        const why = reason(d.c, it);
        if (why !== "follow" && why !== "attend") continue;
        const r = insertAlert.run(uid, "deadline", d.c.id, d.type, d.utc, 0, "[]", nowMs);
        if (r.changes) made.push({ id: Number(r.lastInsertRowid), d });
      }
      for (const { id, d } of made) {
        const text = alertText(d.c, d, daysLeft(d.ms, nowMs), nowMs);
        nudge(uid, { title: "Confeine", body: text.en, zh: text.zh, channel: "reminders", data: { link: "#/c/" + d.c.id },
          email: it.settings.email ? { kind: "deadline", actor: uid, ref: "deadline:" + id, zh: text.zh, en: text.en, link: "#/c/" + encodeURIComponent(d.c.id) } : null });
        alerts++;
      }
      if (it.fields.length && digestDue(uid, nowMs)) {
        const soon = upcoming.filter((d) => d.ms - nowMs <= DIGEST_AHEAD && reason(d.c, it) === "field");
        q("UPDATE users SET cfp_digest_at = ? WHERE id = ?").run(nowMs, uid);
        if (!soon.length) continue;
        const items = soon.slice(0, 30).map((d) => ({ conf_id: d.c.id, cat: d.cat, utc: d.utc }));
        const r = insertAlert.run(uid, "digest", "", "", new Date(nowMs).toISOString().slice(0, 10), soon.length, JSON.stringify(items), nowMs);
        if (!r.changes) continue;
        const names = [...new Set(soon.map((d) => d.c.acronym))].slice(0, 6).join(", ") + (soon.length > 6 ? " …" : "");
        const zh = `您订阅的方向未来两周有 ${soon.length} 个投稿截止：${names}`;
        const en = `${soon.length} deadline${soon.length > 1 ? "s" : ""} in your fields in the next two weeks: ${names}`;
        nudge(uid, { title: "Confeine", body: en, zh, channel: "reminders", data: { link: "#/deadlines" },
          email: it.settings.email ? { kind: "deadline", actor: uid, ref: "digest:" + r.lastInsertRowid, zh, en, link: "#/deadlines" } : null });
        digests++;
      }
    }
    // Old reminders are no longer useful.
    q("DELETE FROM cfp_alerts WHERE created_at < ?").run(nowMs - 90 * DAY);
    return { alerts, digests, newconf: fresh };
  }

  /* ---------------- new conferences in my fields ---------------- */
  const meta = (k) => { const r = q("SELECT value FROM meta WHERE key = ?").get(k); return r ? r.value : null; };
  const setMeta = (k, v) => q("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(k, String(v));
  const isoSec = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  // Once a day: conferences added to the registry since the last run (new series, or next year's edition
  // of a known one) go to everyone subscribed to their field, by email and on the Messages page.
  function newConferences(nowMs) {
    const since = meta("newconf_since");
    // First start (or the clock went back): start counting from now, so nothing old counts as new.
    if (!since || Date.parse(since) > nowMs) { setMeta("newconf_since", isoSec(nowMs)); return 0; }
    if (nowMs - Date.parse(since) < 20 * 3600e3) return 0;
    const until = isoSec(nowMs);
    const ids = q("SELECT id FROM editions WHERE created_at > ? AND created_at <= ? AND status != 'cancelled'").all(since, until).map((r) => r.id);
    setMeta("newconf_since", until);
    const today = until.slice(0, 10), byId = conferences().byId;
    const confs = ids.map((id) => byId.get(id)).filter((c) => c && c.end >= today);
    if (!confs.length) return 0;
    let sent = 0;
    const subs = q("SELECT f.user_id, f.field, f.sub FROM cfp_fields f JOIN users u ON u.id = f.user_id WHERE u.banned = 0").all();
    const byUser = new Map();
    for (const s of subs) { if (!byUser.has(s.user_id)) byUser.set(s.user_id, []); byUser.get(s.user_id).push(s); }
    for (const [uid, fields] of byUser) {
      const mine = confs.filter((c) => fields.some((f) => f.field === c.field && (!f.sub || f.sub === c.sub)));
      if (!mine.length) continue;
      const items = mine.slice(0, 30).map((c) => ({ conf_id: c.id }));
      const r = insertAlert.run(uid, "newconf", "", "", until, mine.length, JSON.stringify(items), nowMs);
      if (!r.changes) continue;
      const names = mine.slice(0, 5).map((c) => `${c.acronym} ${c.year}`).join(", ") + (mine.length > 5 ? " …" : "");
      const one = mine.length === 1 ? mine[0] : null;
      const zh = one ? `您订阅的方向有新会议：${names}（${confWhen(one).zh}）` : `您订阅的方向新增 ${mine.length} 个会议：${names}`;
      const en = one ? `New conference in your field: ${names} (${confWhen(one).en})` : `${mine.length} new conferences in your fields: ${names}`;
      const want = q("SELECT email_newconf FROM users WHERE id = ?").get(uid).email_newconf;
      nudge(uid, { title: "Confeine", body: en, zh, channel: "reminders", data: { link: one ? "#/c/" + one.id : "#/deadlines?scope=all" },
        email: want ? { kind: "newconf", actor: uid, ref: "newconf:" + r.lastInsertRowid, zh, en, link: one ? "#/c/" + encodeURIComponent(one.id) : "#/" } : null });
      sent++;
    }
    return sent;
  }
  // Scholars who said which field they work in get that field by default (they can remove it).
  function seedField(userId, field, sub) {
    if (field) q("INSERT OR IGNORE INTO cfp_fields (user_id, field, sub) VALUES (?, ?, ?)").run(userId, field, sub || "");
  }
  if (!meta("cfp_fields_seeded")) {
    q(`INSERT OR IGNORE INTO cfp_fields (user_id, field, sub) SELECT id, field, sub FROM users
       WHERE field != '' AND is_demo = 0 AND id NOT IN (SELECT user_id FROM cfp_fields)`).run();
    setMeta("cfp_fields_seeded", 1);
  }
  function digestDue(uid, nowMs) {
    const last = q("SELECT cfp_digest_at FROM users WHERE id = ?").get(uid).cfp_digest_at || 0;
    return nowMs - last >= DIGEST_EVERY - 3600e3; // an hour of slack so the weekly run doesn't drift
  }

  // Is an emailed reminder still worth sending? (called by server/notify.js before each digest)
  function stillPending(ref, userId, nowMs = Date.now()) {
    const [type, id] = ref.split(":");
    const a = q("SELECT * FROM cfp_alerts WHERE id = ? AND user_id = ?").get(+id || 0, userId);
    if (!a) return false;
    if (type === "digest" || type === "newconf") return nowMs - a.created_at < 2 * DAY;
    const c = conferences().byId.get(a.conf_id);
    if (!c) return false;
    if (category(a.dtype) === "open") { if (nowMs - Date.parse(a.utc) > 3 * DAY) return false; }
    else if (Date.parse(a.utc) <= nowMs) return false;
    return !!reason(c, interests(userId));
  }

  function unseen(userId) { return q("SELECT COUNT(*) n FROM cfp_alerts WHERE user_id = ? AND seen = 0").get(userId).n; }
  function alerts(userId, nowMs = Date.now()) {
    const byId = conferences().byId;
    return q("SELECT * FROM cfp_alerts WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 30").all(userId).map((a) => {
      if (a.kind === "newconf") {
        const items = JSON.parse(a.items).filter((x) => byId.has(x.conf_id));
        return { id: a.id, kind: "newconf", seen: !!a.seen, created_at: new Date(a.created_at).toISOString(), total: a.lead, items };
      }
      if (a.kind === "digest") {
        const items = JSON.parse(a.items).filter((x) => byId.has(x.conf_id) && Date.parse(x.utc) > nowMs - DAY);
        return { id: a.id, kind: "digest", seen: !!a.seen, created_at: new Date(a.created_at).toISOString(), total: a.lead, items };
      }
      if (!byId.has(a.conf_id)) return null;
      return { id: a.id, kind: "deadline", seen: !!a.seen, created_at: new Date(a.created_at).toISOString(), conf_id: a.conf_id, type: a.dtype, cat: category(a.dtype), utc: a.utc, lead: a.lead };
    }).filter(Boolean);
  }
  function markSeen(userId) { return q("UPDATE cfp_alerts SET seen = 1 WHERE user_id = ? AND seen = 0").run(userId).changes; }

  /* ---------------- calendar feed (ICS) ---------------- */
  function calToken(userId, reset) {
    let t = q("SELECT cal_token FROM users WHERE id = ?").get(userId).cal_token;
    if (!t || reset) { t = crypto.randomBytes(18).toString("base64url"); q("UPDATE users SET cal_token = ? WHERE id = ?").run(t, userId); }
    return t;
  }
  function userByToken(token) {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token || "")) return null;
    return q("SELECT id, name FROM users WHERE cal_token = ? AND banned = 0").get(token) || null;
  }
  const esc = (s) => String(s || "").replace(/[\\;,]/g, (x) => "\\" + x).replace(/\r?\n/g, "\\n");
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const dayStamp = (day) => day.replace(/-/g, "");
  // Lines longer than 75 octets are folded (RFC 5545 §3.1).
  function fold(line) {
    const out = [];
    let cur = "", size = 0;
    for (const ch of line) {
      const n = Buffer.byteLength(ch);
      if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0; }
      cur += ch; size += n;
    }
    out.push(cur);
    return out.join("\r\n ");
  }
  function ics(userId, base, nowMs = Date.now()) {
    const it = interests(userId);
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Confeine//Deadlines//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "X-WR-CALNAME:Confeine deadlines", "X-WR-CALDESC:Submission deadlines for the conferences and fields you follow on Confeine",
      "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
    const now = stamp(nowMs);
    const confs = new Map();
    for (const d of allDeadlines()) {
      if (d.ms < nowMs - 60 * DAY) continue;
      const why = reason(d.c, it);
      if (!why || why === "field") continue;
      const c = d.c, [, en] = CAT_NAME[d.cat];
      const label = d.cat === "other" || (d.cat !== "paper" && d.type.toLowerCase() !== d.cat) ? d.type : en;
      if (why !== "field") confs.set(c.id, c);
      lines.push("BEGIN:VEVENT", "UID:" + crypto.createHash("sha1").update(c.id + "|" + d.type + "|" + d.utc).digest("hex").slice(0, 20) + "@confeine.com",
        "DTSTAMP:" + now, "DTSTART:" + stamp(d.ms - 3600e3), "DTEND:" + stamp(d.ms),
        "SUMMARY:" + esc(`${c.acronym} ${c.year} · ${label.charAt(0).toUpperCase() + label.slice(1)}`),
        "DESCRIPTION:" + esc([c.name, (d.note ? d.note + "\n" : "") + "Deadline: " + d.utc.replace("T", " ").replace("Z", " UTC"),
          c.placeText ? "Conference: " + c.start + " to " + c.end + ", " + c.placeText : "", c.link || "", base + "/#/c/" + encodeURIComponent(c.id)].filter(Boolean).join("\n")),
        "URL:" + base + "/#/c/" + encodeURIComponent(c.id), "CATEGORIES:Deadline", "TRANSP:TRANSPARENT");
      if (why !== "field" && d.cat !== "open") for (const L of it.settings.lead) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + esc(`${c.acronym} ${c.year} ${en.toLowerCase()} in ${L} day${L > 1 ? "s" : ""}`), "TRIGGER:-P" + L + "D", "END:VALARM");
      lines.push("END:VEVENT");
    }
    // The conferences themselves, as all-day events, for the ones I follow or attend.
    for (const c of confs.values()) {
      if (c.end < new Date(nowMs - 60 * DAY).toISOString().slice(0, 10)) continue;
      const end = new Date(Date.parse(c.end + "T00:00:00Z") + DAY).toISOString().slice(0, 10);
      lines.push("BEGIN:VEVENT", "UID:conf-" + c.id + "@confeine.com", "DTSTAMP:" + now, "DTSTART;VALUE=DATE:" + dayStamp(c.start), "DTEND;VALUE=DATE:" + dayStamp(end),
        "SUMMARY:" + esc(`${c.acronym} ${c.year}${c.city ? " · " + c.city : ""}`), "DESCRIPTION:" + esc([c.name, c.link || "", base + "/#/c/" + encodeURIComponent(c.id)].filter(Boolean).join("\n")),
        "LOCATION:" + esc(c.placeText || ""), "URL:" + base + "/#/c/" + encodeURIComponent(c.id), "TRANSP:TRANSPARENT", "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  function start(everyMs = 3600e3) {
    const tick = () => { try { const r = run(); if (r.alerts || r.digests) log.log("[deadlines] reminders:", JSON.stringify(r)); } catch (e) { log.error("[deadlines]", e); } };
    setTimeout(tick, 2 * 60e3).unref();
    return setInterval(tick, everyMs).unref();
  }

  return { list, interests, settings, run, start, seedField, stillPending, alerts, unseen, markSeen, calToken, userByToken, ics, allDeadlines };
}

module.exports = { createDeadlines, category, parseLead, LEADS, CATS, CAT_NAME, DEFAULT_LEAD };
