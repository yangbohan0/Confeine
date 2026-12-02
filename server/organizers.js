"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const travel = require("./travel.js");
const dns = require("node:dns").promises;
const net = require("node:net");
const { officeKind, officeText } = require("./officedoc.js");
const { fetchPage } = require("./tracker/fetcher.js");
const { readPage } = require("./tracker/extract.js");
const { isPublicIp } = require("./profilefill.js");
/*
 * Conferences sent in by their organizers (and by scholars who notice one is missing).
 *
 *   New listing   An organizer fills in the conference: what it is about, dates and venue, the submission
 *                 timeline (kept apart from the conference dates), links, and optionally the programme.
 *                 It waits in the data center ("Submissions") until an admin approves it; it then becomes a
 *                 series and edition in the registry, with its details, deadlines and programme.
 *   Update        Anyone signed in can propose changes to a listed conference (the form starts from what is
 *                 listed). Changes are reviewed the same way and shown to the admin as a list of differences.
 *   Organizers    When approving, the admin can confirm the sender as an organizer of that conference
 *                 (conf_managers). The conference page then says its details come from the organizers, and
 *                 those organizers find it under "Conferences I organize" to keep it up to date.
 *
 * The contact email is for our review only and never shown on the site.
 *
 * Starting from documents  Instead of filling in the form, an organizer can upload the call for papers, brochure or
 *               programme (PDF, Word, PowerPoint, images or text) and/or give the website. The AI reader (server/ai.js)
 *               turns them into a pre-filled form for the organizer to check; nothing is listed until it is submitted
 *               and reviewed. The documents stay with the submission (private) so that reviewers can compare.
 */

const DL_TYPES = ["submission-open", "abstract", "paper", "notification", "camera-ready", "registration"];
const ROLES = ["chair", "committee", "secretariat", "society", "other"];
const MODES = ["in-person", "hybrid", "online"];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conf_details (
  conf_id       TEXT PRIMARY KEY,
  about         TEXT NOT NULL DEFAULT '',
  venue         TEXT NOT NULL DEFAULT '',
  cfp_link      TEXT NOT NULL DEFAULT '',
  reg_link      TEXT NOT NULL DEFAULT '',
  fees          TEXT NOT NULL DEFAULT '',
  contact_name  TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  updated_by    INTEGER,
  updated_at    TEXT
);
CREATE TABLE IF NOT EXISTS conf_managers (
  conf_id    TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT '',
  granted_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (conf_id, user_id)
);
CREATE INDEX IF NOT EXISTS conf_managers_user ON conf_managers(user_id);
CREATE TABLE IF NOT EXISTS submission_docs (
  id            INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_id INTEGER,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL,
  mime          TEXT NOT NULL,
  file          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS submission_docs_sub ON submission_docs(submission_id);
`;
const MAX_DOC = 20 * 1024 * 1024;   // one uploaded document
const MAX_DOCS = 8;                 // documents read together
const MAX_TEXT = 200000;            // characters of text sent from Office files, web pages and pasted text
// Sniff what was uploaded: PDF, an image the reader accepts, Word or PowerPoint, or plain text.
function docType(buf, name) {
  if (buf.length > 5 && buf.toString("ascii", 0, 5) === "%PDF-") return { kind: "pdf", mime: "application/pdf", ext: "pdf" };
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return { kind: "image", mime: "image/png", ext: "png" };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  const office = officeKind(buf);
  if (office) return { kind: office, mime: office === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/vnd.openxmlformats-officedocument.presentationml.presentation", ext: office };
  if (/\.(txt|csv|tsv|md|text)$/i.test(name || "") && !buf.subarray(0, 4096).includes(0)) return { kind: "text", mime: "text/plain; charset=utf-8", ext: "txt" };
  return null;
}

function install(h) {
  const { route, q, db, json, str, url, conf, conferences, confCard, HttpError, limit, registry, touchRegistry, isBlocked, isDay, aoe, now,
    saveUpload, userById, nudge, sendMail, adminEmails, onsite, screen, requireAdmin, publicUrl, readBody, dataDir, ai } = h;
  const docDir = path.join(dataDir, "private", "submissions");
  fs.mkdirSync(docDir, { recursive: true });
  db.exec(SCHEMA);
  for (const [col, def] of [["kind", "TEXT NOT NULL DEFAULT 'new'"], ["conf_id", "TEXT"]]) {
    if (!q("PRAGMA table_info(submissions)").all().some((c) => c.name === col)) db.exec(`ALTER TABLE submissions ADD COLUMN ${col} ${def}`);
  }
  if (!q("PRAGMA table_info(conf_details)").all().some((c) => c.name === "fees")) db.exec("ALTER TABLE conf_details ADD COLUMN fees TEXT NOT NULL DEFAULT ''");
  // Published registration rates (travel.cleanFees shape), or null.
  const feesOf = (det) => { try { return det && det.fees ? travel.cleanFees(JSON.parse(det.fees)) : null; } catch { return null; } };
  const base = String(publicUrl || "").replace(/\/+$/, "");

  const fieldSubs = () => Object.fromEntries(conferences().meta.fields.map((f) => [f.id, new Set(f.subs.map((s) => s.id))]));
  const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const host = (x) => { try { const u = new URL(x); return (u.hostname + u.pathname).replace(/\/+$/, "").toLowerCase(); } catch { return ""; } };
  const dayOf = (utc) => new Date(Date.parse(utc) - 12 * 3600e3).toISOString().slice(0, 10); // deadlines are stored as end of day AoE
  // "+08:00", "-05:30", "AoE" (= -12:00) or "" -> a normalised offset; null when it is not one.
  function cleanOffset(v) {
    const t = String(v == null ? "" : v).trim().replace(/^UTC|^GMT/i, "").replace("−", "-");
    if (!t) return "";
    if (/^aoe$/i.test(t)) return "-12:00";
    const m = /^([+-])(\d{1,2})(?::?(\d{2}))?$/.exec(t);
    if (!m || +m[2] > 14 || (m[3] && !["00", "30", "45"].includes(m[3]))) return null;
    const o = m[1] + m[2].padStart(2, "0") + ":" + (m[3] || "00");
    return o === "-12:00" ? "" : o; // AoE is the default
  }
  // A timeline entry to the stored moment. Day only: the end of that day (Anywhere on Earth unless a zone is given).
  function deadlineUtc(v, tz) {
    const day = v.slice(0, 10), time = v.slice(11, 16);
    if (!time && !tz) return aoe(day);
    return new Date(Date.parse(day + "T" + (time || "23:59") + ":" + (time ? "00" : "59") + (tz || "-12:00"))).toISOString().replace(/\.\d+Z$/, "Z");
  }
  // The stored deadlines back into the form: plain days when they are all end-of-day AoE, otherwise exact times in UTC.
  function timelineOf(list) {
    const ours = list.filter((x) => DL_TYPES.includes(x.type));
    const exact = ours.some((x) => !/T11:59:59Z$/.test(x.utc));
    const deadlines = {};
    for (const x of ours) if (!deadlines[x.type]) deadlines[x.type] = exact ? x.utc.slice(0, 10) + " " + x.utc.slice(11, 16) : dayOf(x.utc);
    return { deadlines, dl_tz: exact ? "+00:00" : "" };
  }

  function isManager(userId, confId) { return !!(userId && q("SELECT 1 FROM conf_managers WHERE conf_id = ? AND user_id = ?").get(confId, userId)); }

  /* ---------------- cleaning what was sent ---------------- */
  // editOf: the listed conference this proposes changes to (its acronym and field stay as listed).
  function clean(b, editOf) {
    const d = {
      acronym: str(b.acronym, 30, "acronym").replace(/\s*(19|20)\d\d$/, ""), name: str(b.name, 200, "name"),
      organizer: str(b.organizer, 160, "organizer"), field: str(b.field, 10, "field"), sub: str(b.sub, 10, "sub"),
      start: str(b.start, 10, "start"), end: str(b.end || b.start, 10, "end"), city: str(b.city, 80, "city"),
      country: str(b.country, 2, "country").toUpperCase(), mode: MODES.includes(b.mode) ? b.mode : "in-person",
      venue: str(b.venue, 160, "venue"), about: str(b.about, 3000, "about").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n"),
      link: url(b.link, "link"), cfp_link: url(b.cfp_link, "cfp_link"), reg_link: url(b.reg_link, "reg_link"),
      role: ROLES.includes(b.role) ? b.role : "", contact_name: str(b.contact_name, 120, "contact_name"),
      contact_email: str(b.contact_email, 200, "contact_email").toLowerCase(), note: str(b.note, 1000, "note"), deadlines: {},
      fees: travel.cleanFees(b.fees),
    };
    if (editOf) Object.assign(d, { acronym: editOf.acronym, field: editOf.field, sub: editOf.sub || "" });
    if (!d.acronym || !d.name) throw new HttpError(400, "missing_name");
    // The website is how reviewers check a listing; without one, the organizer's own documents serve instead.
    if (!d.link && !editOf && !(Array.isArray(b.docs) && b.docs.length)) throw new HttpError(400, "missing_link");
    const subs = fieldSubs();
    if (!subs[d.field]) throw new HttpError(400, "invalid_field");
    if (d.sub && !subs[d.field].has(d.sub)) d.sub = "";
    if (!isDay(d.start) || !isDay(d.end) || d.end < d.start) throw new HttpError(400, "invalid_dates");
    const today = new Date().toISOString().slice(0, 10), latest = new Date(Date.now() + 3 * 365 * 864e5).toISOString().slice(0, 10);
    if (d.end < today || d.start > latest) throw new HttpError(400, "invalid_dates");
    if (d.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.contact_email)) throw new HttpError(400, "invalid_contact_email");
    if (d.role && !d.contact_email) throw new HttpError(400, "missing_contact_email");
    // The submission timeline. An older form sent a single paper deadline.
    const dl = Object.assign({}, b.deadline ? { paper: b.deadline } : {}, b.deadlines && typeof b.deadlines === "object" ? b.deadlines : {});
    // Each deadline is a day, or a day and a time ("2027-01-20 17:00"), read in one zone for the whole timeline
    // (dl_tz: a UTC offset; empty means Anywhere on Earth).
    d.dl_tz = cleanOffset(b.dl_tz);
    if (b.dl_tz && d.dl_tz === null) throw new HttpError(400, "invalid_deadline");
    for (const type of DL_TYPES) {
      const v = str(dl[type], 16, "deadline").replace("T", " ");
      if (!v) continue;
      const day = v.slice(0, 10), time = v.slice(11);
      if (!isDay(day) || day > d.end || (v.length > 10 && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) throw new HttpError(400, "invalid_deadline");
      d.deadlines[type] = v;
    }
    if (!d.dl_tz) d.dl_tz = "";
    const firstDue = d.deadlines.abstract || d.deadlines.paper;
    if (d.deadlines["submission-open"] && firstDue && d.deadlines["submission-open"].slice(0, 10) > firstDue.slice(0, 10)) throw new HttpError(400, "invalid_deadline_order");
    if (isBlocked(d.link, d.organizer, d.name)) throw new HttpError(400, "blocked_organizer");
    screen(d.name, d.organizer, d.about, d.venue, d.note);
    // The programme, in the conference's local time. null = leave the listed programme as it is.
    if (Array.isArray(b.talks) && b.talks.length) {
      const tz = onsite.validTz(b.tz) ? b.tz : "";
      const guess = tz || onsite.defaultTz({ country: d.country });
      if (!guess) throw new HttpError(400, "missing_tz");
      onsite.checkTalks(b.talks, guess);
      d.tz = guess;
      d.talks = b.talks.map((t) => ({ start: t.start, end: t.end || "", room: str(t.room, 120, "room"), kind: str(t.kind, 20, "kind"),
        session: str(t.session, 200, "session"), title: str(t.title, 300, "title"), speakers: str(t.speakers, 400, "speakers") }));
    } else if (Array.isArray(b.talks)) {
      d.talks = []; // an empty list clears the programme
    }
    return d;
  }
  function alreadyListed(d) {
    for (const c of conferences().byId.values()) {
      if ((c.link && host(c.link) === host(d.link) && c.year === +d.start.slice(0, 4)) || (norm(c.acronym) === norm(d.acronym) && c.start === d.start)) return c;
    }
    return null;
  }

  /* ---------------- what is listed now, in the form's shape ---------------- */
  function listed(c, userId) {
    const det = q("SELECT * FROM conf_details WHERE conf_id = ?").get(c.id) || {};
    const mgr = userId && q("SELECT role FROM conf_managers WHERE conf_id = ? AND user_id = ?").get(c.id, userId);
    const { deadlines, dl_tz } = timelineOf(c.deadlines || []);
    const prog = onsite.programmeRows(c);
    return {
      acronym: c.acronym, name: c.name, organizer: c.organizer || "", field: c.field, sub: c.sub || "", start: c.start, end: c.end || c.start,
      city: c.city || "", country: c.country || "", mode: MODES.includes(c.mode) ? c.mode : "in-person", venue: det.venue || "", about: det.about || "",
      link: c.link || "", cfp_link: det.cfp_link || "", reg_link: det.reg_link || "", fees: feesOf(det), deadlines, dl_tz, tz: prog.tz_set ? prog.tz : (onsite.defaultTz(c) || ""), talks: prog.rows,
      image: c.image && !c.imageCredit ? c.image : null,
      ...(mgr ? { role: mgr.role, contact_name: det.contact_name || "", contact_email: det.contact_email || "" } : {}),
    };
  }

  /* ---------------- publishing ---------------- */
  function deadlineList(d, keep) {
    const out = (keep || []).filter((x) => !DL_TYPES.includes(x.type));
    for (const type of DL_TYPES) if (d.deadlines && d.deadlines[type]) out.push({ type, utc: deadlineUtc(d.deadlines[type], d.dl_tz || ""), note: "" });
    return out;
  }
  function saveDetails(confId, d, userId) {
    q(`INSERT INTO conf_details (conf_id, about, venue, cfp_link, reg_link, fees, contact_name, contact_email, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(conf_id) DO UPDATE SET about = excluded.about, venue = excluded.venue, cfp_link = excluded.cfp_link, reg_link = excluded.reg_link, fees = excluded.fees,
       contact_name = CASE WHEN excluded.contact_email != '' THEN excluded.contact_name ELSE contact_name END,
       contact_email = CASE WHEN excluded.contact_email != '' THEN excluded.contact_email ELSE contact_email END,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(confId, d.about || "", d.venue || "", d.cfp_link || "", d.reg_link || "", d.fees ? JSON.stringify(d.fees) : "", d.contact_name || "", d.contact_email || "", userId, now());
  }
  // An approved new listing becomes a series (or a new edition of a known one); an approved update changes the listed edition.
  function publish(row, d) {
    let confId;
    if (row.kind === "edit") {
      const c = conf(row.conf_id);
      const e = q("SELECT * FROM editions WHERE id = ?").get(c.id);
      if (!e) throw new HttpError(404, "conference_not_found");
      q("UPDATE series SET name = ?, organizer = ?, locked = 1, updated_at = ? WHERE id = ?").run(d.name, d.organizer, now(), e.series_id);
      registry.saveEdition(db, e.series_id, { id: c.id, start: d.start, end: d.end, city: d.city, country: d.country, mode: d.mode, link: d.link,
        image: d.image || null, deadlines: deadlineList(d, registry.parseJson(e.deadlines, [])), status: e.status === "cancelled" ? "confirmed" : e.status }, e.origin);
      confId = c.id;
    } else {
      const key = registry.slug(d.acronym) + "-" + d.field;
      const existing = q("SELECT id FROM series WHERE key = ?").get(key);
      const seriesId = existing ? existing.id : registry.createSeries(db, { key, acronym: d.acronym, name: d.name, organizer: d.organizer,
        website: d.link, field: d.field, sub: d.sub, origin: "submission" });
      // Without a website the listing rests on the organizers' own documents, which reviewers checked.
      confId = registry.saveEdition(db, seriesId, { id: "sub" + row.id, start: d.start, end: d.end, city: d.city, country: d.country, mode: d.mode,
        link: d.link, image: d.image, deadlines: deadlineList(d), notice: d.link ? undefined : { kind: "organizer", contact: d.reg_link || "" } }, "submission");
    }
    touchRegistry();
    saveDetails(confId, d, row.user_id);
    if (Array.isArray(d.talks)) onsite.applyProgramme(conf(confId), d.talks, d.tz);
    return confId;
  }

  /* ---------------- output ---------------- */
  function out(r, forAdmin) {
    const d = JSON.parse(r.data);
    const confId = r.kind === "edit" ? r.conf_id : r.status === "approved" ? "sub" + r.id : null;
    const o = { id: r.id, kind: r.kind || "new", status: r.status, data: d, review_note: r.review_note, created_at: r.created_at, reviewed_at: r.reviewed_at,
      conf_id: confId, conf: confId ? confCard(confId) : null, talks: Array.isArray(d.talks) ? d.talks.length : null, docs: docsOf(r.id) };
    if (!forAdmin) {
      delete o.data.talks; // the count is enough for lists
      return o;
    }
    o.user = r.user_id ? userById(r.user_id) : null;
    o.manager = r.kind === "edit" && isManager(r.user_id, r.conf_id);
    if (r.kind === "edit" && r.status === "pending") {
      const c = conferences().byId.get(r.conf_id);
      if (c) o.changes = diff(listed(c), d);
    } else if (r.kind !== "edit" && r.status === "pending") {
      const dup = alreadyListed(d);
      if (dup) o.duplicate = confCard(dup.id);
    }
    return o;
  }
  // What an update changes, field by field, for the reviewer.
  function diff(a, b) {
    const changes = [];
    for (const k of ["name", "organizer", "start", "end", "city", "country", "mode", "venue", "link", "cfp_link", "reg_link", "about"]) {
      if ((a[k] || "") !== (b[k] || "")) changes.push({ field: k, from: a[k] || "", to: b[k] || "" });
    }
    for (const t of DL_TYPES) {
      const x = (a.deadlines || {})[t] || "", y = (b.deadlines || {})[t] || "";
      if (x !== y) changes.push({ field: "deadline:" + t, from: x, to: y });
    }
    if ((a.dl_tz || "") !== (b.dl_tz || "")) changes.push({ field: "deadline:zone", from: a.dl_tz || "AoE", to: b.dl_tz || "AoE" });
    if (Array.isArray(b.talks)) {
      const key = (t) => String(t.title || "").toLowerCase().trim();
      const sig = (t) => [t.start, t.end || "", t.room || "", t.kind || "", t.session || "", t.speakers || ""].join("|");
      const before = new Map(a.talks.map((t) => [key(t), sig(t)]));
      const after = new Map(b.talks.map((t) => [key(t), sig(t)]));
      const added = [...after.keys()].filter((k) => !before.has(k)).length, removed = [...before.keys()].filter((k) => !after.has(k)).length;
      const changed = [...after.keys()].filter((k) => before.has(k) && before.get(k) !== after.get(k)).length;
      if (added || removed || changed) changes.push({ field: "programme", from: String(a.talks.length), to: String(b.talks.length), added, removed, changed });
    }
    if (b.image) changes.push({ field: "image", from: a.image || "", to: b.image });
    const feeText = (f) => (f ? f.items.map((x) => x.label + ": " + f.currency + " " + x.amount + (x.tags.length ? " [" + x.tags.join(", ") + "]" : "")).join("\n") : "");
    if (feeText(a.fees) !== feeText(b.fees)) changes.push({ field: "fees", from: feeText(a.fees), to: feeText(b.fees) });
    return changes;
  }

  function tellAdmins(row, d, user) {
    const subject = row.kind === "edit" ? `Confeine: update proposed for ${d.acronym} ${d.start.slice(0, 4)}` : `Confeine: new conference submitted, ${d.acronym} ${d.start.slice(0, 4)}`;
    const text = `${user.name} (user #${user.id})${d.role ? ", " + d.role + " of the conference" : ""}${d.contact_email ? " <" + d.contact_email + ">" : ""}\n` +
      `${d.name}\n${d.start} to ${d.end} · ${[d.city, d.country].filter(Boolean).join(", ") || d.mode}\n${d.link}\n\n` +
      `Please review it in the data center under "Submissions".\n`;
    for (const to of adminEmails) Promise.resolve().then(() => sendMail({ to, subject, text, headers: d.contact_email ? { "Reply-To": d.contact_email } : {} }))
      .catch((e) => console.error("[submission mail]", e.message));
  }
  function tellSubmitter(row, d, approved, note, confId) {
    const label = d.acronym + " " + d.start.slice(0, 4);
    const link = confId ? "#/c/" + encodeURIComponent(confId) : "#/submit";
    const what = row.kind === "edit" ? ["更新", "update"] : ["提交", "submission"];
    nudge(row.user_id, { title: approved ? label + " is now live" : label + ": not approved",
      body: approved ? (row.kind === "edit" ? "Your changes have been published." : "Your conference is now listed on Confeine.") : (note || "Please see the reviewer's note."), data: { link } });
    const u = q("SELECT email, is_demo FROM users WHERE id = ?").get(row.user_id);
    if (!u || u.is_demo) return;
    const zh = approved ? `您对 ${label} 的${what[0]}已审核通过，现已在 Confeine 上线。` : `您对 ${label} 的${what[0]}未能通过审核。`;
    const en = approved ? `Your ${what[1]} for ${label} has been approved and is now live on Confeine.` : `Your ${what[1]} for ${label} could not be approved.`;
    const text = `${zh}\n${note ? "审核意见：" + note + "\n" : ""}\n${en}\n${note ? "Reviewer's note: " + note + "\n" : ""}\n${base ? base + "/" + link : ""}\n\nConfeine\n`;
    Promise.resolve().then(() => sendMail({ to: u.email, subject: approved ? `Confeine: ${label} is now live` : `Confeine: about your ${what[1]} for ${label}`, text }))
      .catch((e) => console.error("[submission mail]", e.message));
  }

  /* ---------------- routes: organizers ---------------- */
  // A new listing, or (with conf_id) proposed changes to a listed conference. One open proposal per person and conference.
  route("POST", "/api/submissions", async (req, res, ctx) => {
    limit(req, "submit", 20, 3600e3);
    const b = await json(req);
    const target = b.conf_id ? conf(str(b.conf_id, 80, "conf_id")) : null;
    const d = clean(b, target);
    let row, again = false;
    if (target) {
      row = q("SELECT * FROM submissions WHERE kind = 'edit' AND conf_id = ? AND user_id = ? AND status = 'pending'").get(target.id, ctx.user.id);
      const img = row ? JSON.parse(row.data).image : null;
      if (img) d.image = img;
      if (row) q("UPDATE submissions SET data = ?, created_at = ? WHERE id = ?").run(JSON.stringify(d), now(), row.id);
      else row = { id: Number(q("INSERT INTO submissions (user_id, status, data, kind, conf_id) VALUES (?, 'pending', ?, 'edit', ?)").run(ctx.user.id, JSON.stringify(d), target.id).lastInsertRowid) };
    } else {
      const dup = alreadyListed(d);
      if (dup) { const e = new HttpError(409, "already_listed"); e.extra = { conf_id: dup.id }; throw e; }
      if (d.link && q("SELECT 1 FROM submissions WHERE status = 'pending' AND kind = 'new' AND json_extract(data, '$.link') = ? AND user_id != ?").get(d.link, ctx.user.id)) {
        throw new HttpError(409, "already_submitted");
      }
      // Sending the same conference twice (a double click, or coming back later) updates the waiting submission instead of queueing a copy.
      const mine = d.link ? q("SELECT id, data FROM submissions WHERE status = 'pending' AND kind = 'new' AND user_id = ? AND json_extract(data, '$.link') = ?").get(ctx.user.id, d.link) : null;
      if (mine) {
        const img = JSON.parse(mine.data).image;
        if (img && !d.image) d.image = img;
        q("UPDATE submissions SET data = ?, created_at = ? WHERE id = ?").run(JSON.stringify(d), now(), mine.id);
        row = { id: mine.id }; again = true;
      } else row = { id: Number(q("INSERT INTO submissions (user_id, status, data, kind) VALUES (?, 'pending', ?, 'new')").run(ctx.user.id, JSON.stringify(d)).lastInsertRowid) };
    }
    attachDocs(row.id, ctx.user.id, b.docs);
    row = q("SELECT * FROM submissions WHERE id = ?").get(row.id);
    if (ctx.user.is_admin) return review(row, { action: "approve", grant: !!d.role }, ctx.user);
    if (!again) tellAdmins(row, d, ctx.user);
    return out(row);
  }, true);

  // Change my own submission while it waits for review.
  route("PUT", "/api/submissions/(\\d+)", async (req, res, ctx, m) => {
    const row = q("SELECT * FROM submissions WHERE id = ? AND user_id = ?").get(+m[1], ctx.user.id);
    if (!row) throw new HttpError(404, "not_found");
    if (row.status !== "pending") throw new HttpError(409, "already_reviewed");
    const b = await json(req);
    if (!Array.isArray(b.docs) && docsOf(row.id).length) b.docs = docsOf(row.id).map((x) => x.id); // the documents already attached still count
    const d = clean(b, row.kind === "edit" ? conf(row.conf_id) : null);
    attachDocs(row.id, ctx.user.id, b.docs);
    const img = JSON.parse(row.data).image;
    if (img) d.image = img;
    q("UPDATE submissions SET data = ? WHERE id = ?").run(JSON.stringify(d), row.id);
    return out(q("SELECT * FROM submissions WHERE id = ?").get(row.id));
  }, true);
  route("DELETE", "/api/submissions/(\\d+)", (req, res, ctx, m) => {
    const r = q("DELETE FROM submissions WHERE id = ? AND user_id = ? AND status = 'pending'").run(+m[1], ctx.user.id);
    if (!r.changes) throw new HttpError(404, "not_found");
    return { ok: true };
  }, true);

  route("POST", "/api/submissions/(\\d+)/poster", async (req, res, ctx, m) => {
    limit(req, "upload", 30, 3600e3);
    const row = q("SELECT * FROM submissions WHERE id = ?").get(+m[1]);
    if (!row || (row.user_id !== ctx.user.id && !ctx.user.is_admin)) throw new HttpError(404, "not_found");
    if (row.status !== "pending" && !ctx.user.is_admin) throw new HttpError(409, "already_reviewed");
    const file = await saveUpload(req);
    const d = JSON.parse(row.data);
    d.image = file;
    q("UPDATE submissions SET data = ? WHERE id = ?").run(JSON.stringify(d), row.id);
    const confId = row.kind === "edit" ? row.conf_id : "sub" + row.id;
    if (row.status === "approved") { q("UPDATE editions SET image = ? WHERE id = ?").run(file, confId); touchRegistry(); }
    return { image: file };
  }, true);

  // My submissions and the conferences I organize.
  route("GET", "/api/submissions/mine", (req, res, ctx) => ({
    ai: !!(ai && ai.enabled()),
    submissions: q("SELECT * FROM submissions WHERE user_id = ? ORDER BY id DESC LIMIT 100").all(ctx.user.id).map((r) => out(r)),
    managed: q("SELECT conf_id, role FROM conf_managers WHERE user_id = ? ORDER BY created_at DESC").all(ctx.user.id)
      .map((r) => Object.assign({ role: r.role }, confCard(r.conf_id) || { id: r.conf_id, missing: true })).filter((c) => !c.missing),
  }), true);
  // One submission in full (to keep editing it), or a listed conference in the form's shape (to propose changes).
  route("GET", "/api/submissions/(\\d+)", (req, res, ctx, m) => {
    const row = q("SELECT * FROM submissions WHERE id = ? AND user_id = ?").get(+m[1], ctx.user.id);
    if (!row) throw new HttpError(404, "not_found");
    return Object.assign(out(row), { data: JSON.parse(row.data) });
  }, true);
  route("GET", "/api/submissions/listed/([^/]+)", (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    const pending = q("SELECT id FROM submissions WHERE kind = 'edit' AND conf_id = ? AND user_id = ? AND status = 'pending'").get(c.id, ctx.user.id);
    return { conf: confCard(c.id), data: pending ? JSON.parse(q("SELECT data FROM submissions WHERE id = ?").get(pending.id).data) : listed(c, ctx.user.id),
      listed: listed(c), pending_id: pending ? pending.id : null, manager: isManager(ctx.user.id, c.id) };
  }, true);

  /* ---------------- starting from documents ---------------- */
  function docsOf(submissionId) {
    return q("SELECT id, name, kind, size FROM submission_docs WHERE submission_id = ? ORDER BY id").all(submissionId);
  }
  // Documents uploaded while preparing the draft go with the submission (only the sender's own, not yet attached elsewhere).
  function attachDocs(submissionId, userId, ids) {
    if (!Array.isArray(ids)) return;
    for (const id of ids.slice(0, MAX_DOCS * 2)) {
      q("UPDATE submission_docs SET submission_id = ? WHERE id = ? AND user_id = ? AND (submission_id IS NULL OR submission_id = ?)").run(submissionId, +id || 0, userId, submissionId);
    }
  }
  // Uploaded documents that never went with a submission are removed after a day.
  function dropStaleDocs() {
    const cutoff = new Date(Date.now() - 864e5).toISOString().replace(/\.\d+Z$/, "Z");
    for (const r of q("SELECT id, file FROM submission_docs WHERE submission_id IS NULL AND created_at < ?").all(cutoff)) {
      try { fs.unlinkSync(path.join(docDir, r.file)); } catch { /* already gone */ }
      q("DELETE FROM submission_docs WHERE id = ?").run(r.id);
    }
  }

  // Upload one document (raw body; ?name= gives the file name). Kept privately until it goes with a submission.
  route("POST", "/api/submissions/docs", async (req, res, ctx, m, query) => {
    limit(req, "submission-doc", 60, 3600e3);
    const buf = await readBody(req, MAX_DOC);
    const name = str(query.get("name") || "document", 160, "name").replace(/[\\/\u0000-\u001f]/g, " ").trim() || "document";
    const type = docType(buf, name);
    if (!type) throw new HttpError(400, "unsupported_document");
    if (type.kind === "image" && buf.length > 5 * 1024 * 1024) throw new HttpError(413, "document_too_large");
    dropStaleDocs();
    const file = crypto.randomBytes(16).toString("hex") + "." + type.ext;
    fs.writeFileSync(path.join(docDir, file), buf);
    const id = Number(q("INSERT INTO submission_docs (user_id, name, kind, mime, file, size) VALUES (?, ?, ?, ?, ?, ?)").run(ctx.user.id, name, type.kind, type.mime, file, buf.length).lastInsertRowid);
    return { id, name, kind: type.kind, size: buf.length };
  }, true);

  // A document, for its sender and for reviewers.
  route("GET", "/api/submission-docs/(\\d+)", (req, res, ctx, m) => {
    const r = q("SELECT * FROM submission_docs WHERE id = ?").get(+m[1]);
    if (!r || (r.user_id !== ctx.user.id && !ctx.user.is_admin)) throw new HttpError(404, "not_found");
    const buf = fs.readFileSync(path.join(docDir, r.file));
    res.writeHead(200, { "Content-Type": r.mime, "Content-Length": buf.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": (r.kind === "pdf" || r.kind === "image" ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(r.name) });
    res.end(buf);
    return undefined;
  }, true);

  // The official website: the page given, plus up to three pages it links to on the same site that usually hold
  // the call for papers, important dates, fees or venue. Public addresses only; robots.txt is respected.
  async function readSite(link) {
    let u;
    try { u = new URL(link); } catch { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!h.fetchSite) {
      const host = u.hostname.replace(/^\[|\]$/g, "");
      const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
      if (!addrs.length || !addrs.every((a) => isPublicIp(a.address))) return null;
    }
    const get = h.fetchSite || ((x) => fetchPage(x, { gap: 1200, timeout: 12000 }));
    const first = await get(u.toString());
    if (!first || !first.ok) return null;
    const page = readPage(first.html, first.url || u.toString());
    const pages = [{ url: first.url || u.toString(), page }];
    const want = /call|cfp|paper|submission|important|dates?|deadline|registration|register|fee|venue|programme|program|schedule|keynote|speaker|about|topic/i;
    const seen = new Set([pages[0].url.replace(/#.*$/, "")]);
    const more = [];
    for (const l of page.links) {
      let lu; try { lu = new URL(l.url); } catch { continue; }
      const key = lu.toString().replace(/#.*$/, "");
      if (lu.host !== u.host || seen.has(key) || !want.test(l.text + " " + lu.pathname) || /\.(pdf|jpe?g|png|zip|docx?)$/i.test(lu.pathname)) continue;
      seen.add(key);
      more.push(key);
      if (more.length >= 3) break;
    }
    for (const x of more) {
      const r = await get(x).catch(() => null);
      if (r && r.ok) pages.push({ url: r.url || x, page: readPage(r.html, r.url || x) });
    }
    const text = pages.map((p) => "Page: " + p.url + "\nTitle: " + p.page.title + "\n\n" + p.page.text.slice(0, 40000) +
      "\n\nLinks on this page:\n" + p.page.links.filter((l) => l.text).slice(0, 80).map((l) => l.text.slice(0, 80) + " -> " + l.url).join("\n")).join("\n\n----\n\n");
    return { name: "Official website (" + u.host + ")", text: text.slice(0, MAX_TEXT), pages: pages.length };
  }

  // What the AI reader returned, in the form's shape. Fields that do not pass the form's own checks are left empty.
  function draftOf(x) {
    const s = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
    const day = (v) => (isDay(s(v, 10)) ? s(v, 10) : "");
    const link = (v) => { const t = s(v, 500); return /^https?:\/\/[^\s]+$/i.test(t) ? t : ""; };
    const subs = fieldSubs();
    const field = subs[x.field] ? x.field : "";
    const d = {
      acronym: s(x.acronym, 30).replace(/\s*(19|20)\d\d$/, ""), name: s(x.name, 200), organizer: s(x.organizer, 160), field, sub: field && subs[field].has(x.sub) ? x.sub : "",
      start: day(x.start), end: day(x.end), city: s(x.city, 80), country: /^[A-Za-z]{2}$/.test(s(x.country, 2)) ? s(x.country, 2).toUpperCase() : "",
      mode: MODES.includes(x.mode) ? x.mode : "in-person", venue: s(x.venue, 160), about: s(x.about, 3000).replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n"),
      link: link(x.link), cfp_link: link(x.cfp_link), reg_link: link(x.reg_link), deadlines: {}, fees: null, tz: onsite.validTz(x.timezone) ? x.timezone : "", talks: [],
    };
    if (d.end && d.start && d.end < d.start) d.end = "";
    const unsureExtra = [];
    const map = { submission_open: "submission-open", abstract: "abstract", paper: "paper", notification: "notification", camera_ready: "camera-ready", registration: "registration" };
    for (const [k, t] of Object.entries(map)) {
      const raw = s((x.deadlines || {})[k], 16).replace("T", " "), v = day(raw);
      if (!v || (d.end && v > d.end)) continue;
      d.deadlines[t] = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? raw : v;
    }
    // Times and zones as the documents give them; a time with no zone stated is left for the organizer to check.
    const off = cleanOffset(x.deadline_utc_offset);
    d.dl_tz = off || "";
    if (!off && Object.values(d.deadlines).some((v) => v.length > 10)) unsureExtra.push("deadlines");
    if (x.fees && Array.isArray(x.fees.items) && x.fees.items.length) {
      d.fees = travel.cleanFees({ currency: s(x.fees.currency, 3).toUpperCase(), items: x.fees.items.map((i) => ({ label: s(i.label, 120),
        amount: +String(i.amount).replace(/[^\d.]/g, "") || 0, tags: i.applies_to ? [i.applies_to] : [] })).filter((i) => i.label && i.amount > 0) });
    }
    for (const r of Array.isArray(x.talks) ? x.talks.slice(0, 1500) : []) {
      const date = day(r.date), st = s(r.start, 5), en = s(r.end, 5), pad = (t) => t.padStart(5, "0");
      if (!date || !/^\d{1,2}:\d{2}$/.test(st) || !s(r.title, 300)) continue;
      d.talks.push({ start: date + "T" + pad(st), end: /^\d{1,2}:\d{2}$/.test(en) && pad(en) > pad(st) ? date + "T" + pad(en) : "", room: s(r.room, 120), kind: s(r.kind, 20) || "talk",
        session: s(r.session, 200), title: s(r.title, 300), speakers: s(r.speakers, 400) });
    }
    d.talks.sort((a, b) => a.start.localeCompare(b.start));
    const known = ["acronym", "name", "organizer", "field", "start", "end", "city", "country", "venue", "mode", "deadlines", "link", "cfp_link", "reg_link", "fees", "talks"];
    const unsure = (Array.isArray(x.unsure) ? x.unsure : []).map(String).filter((k) => known.includes(k)).concat(unsureExtra);
    return { draft: d, unsure: [...new Set(unsure)], summary: s(x.summary, 400) };
  }

  // Read the uploaded documents, the website and any pasted text into a draft. Nothing is saved as a submission here.
  route("POST", "/api/submissions/draft", async (req, res, ctx) => {
    if (!ai || !ai.enabled()) throw new HttpError(503, "ai_unavailable");
    limit(req, "submission-draft", 10, 3600e3);
    const b = await json(req);
    const ids = (Array.isArray(b.docs) ? b.docs : []).slice(0, MAX_DOCS).map((x) => +x || 0);
    const rows = ids.map((id) => q("SELECT * FROM submission_docs WHERE id = ? AND user_id = ?").get(id, ctx.user.id)).filter(Boolean);
    const link = url(b.link, "link"), pasted = str(b.text, 20000, "text");
    if (!rows.length && !link && !pasted.trim()) throw new HttpError(400, "nothing_to_read");
    const docs = [], sources = [];
    let textLeft = MAX_TEXT, bytes = 0;
    for (const r of rows) {
      const buf = fs.readFileSync(path.join(docDir, r.file));
      if (r.kind === "docx" || r.kind === "pptx" || r.kind === "text") {
        let text = "";
        try { text = r.kind === "text" ? buf.toString("utf8") : officeText(buf); } catch { text = ""; }
        if (!text.trim()) { sources.push({ name: r.name, ok: false, reason: "unreadable" }); continue; }
        text = text.slice(0, textLeft); textLeft -= text.length;
        docs.push({ kind: "text", name: r.name, text });
      } else {
        if (bytes + buf.length > 24 * 1024 * 1024) { sources.push({ name: r.name, ok: false, reason: "too_much" }); continue; }
        bytes += buf.length;
        docs.push({ kind: r.kind, name: r.name, buf, mime: r.mime });
      }
      sources.push({ name: r.name, ok: true });
    }
    if (link) {
      const site = await readSite(link).catch(() => null);
      if (site) { docs.push({ kind: "text", name: site.name, text: ("Address given by the organizer: " + link + "\n\n" + site.text).slice(0, Math.max(2000, textLeft)) }); sources.push({ name: link, ok: true, pages: site.pages }); }
      else sources.push({ name: link, ok: false, reason: "site_unreachable" });
    }
    if (pasted.trim()) { docs.push({ kind: "text", name: "Text provided by the organizer", text: pasted }); sources.push({ name: "pasted", ok: true }); }
    if (!docs.length) throw new HttpError(422, "nothing_readable");
    const fields = conferences().meta.fields.map((f) => ({ id: f.id, en: f.en, subs: f.subs.map((x) => ({ id: x.id, en: x.en })) }));
    let x;
    try { x = await ai.readConference(docs, { today: new Date().toISOString().slice(0, 10), fields }); }
    catch (e) {
      console.error("[submission draft]", e && e.message);
      const code = (e && e.code) || "ai_failed";
      throw new HttpError(code === "ai_unavailable" ? 503 : code === "ai_busy" ? 429 : 502, code);
    }
    const out = draftOf(x || {});
    if (link && !out.draft.link) out.draft.link = link;
    const listedAlready = out.draft.acronym && out.draft.start ? alreadyListed(out.draft) : null;
    return Object.assign(out, { sources, docs: rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind })), already_listed: listedAlready ? confCard(listedAlready.id) : null });
  }, true);

  /* ---------------- the conference page ---------------- */
  function publicDetails(confId, user) {
    const det = q("SELECT about, venue, cfp_link, reg_link, fees FROM conf_details WHERE conf_id = ?").get(confId) || {};
    const organizers = q("SELECT COUNT(*) n FROM conf_managers WHERE conf_id = ?").get(confId).n;
    return { about: det.about || "", venue: det.venue || "", cfp_link: det.cfp_link || "", reg_link: det.reg_link || "", fees: feesOf(det),
      by_organizers: organizers > 0, can_update: !!user && (user.is_admin || isManager(user.id, confId)) };
  }

  /* ---------------- routes: data center ---------------- */
  function review(row, b, admin) {
    if (!["approve", "reject"].includes(b.action)) throw new HttpError(400, "invalid_action");
    const d = JSON.parse(row.data), note = str(b.note, 300, "note");
    let confId = null;
    if (b.action === "approve") {
      db.exec("SAVEPOINT approve");
      try {
        confId = publish(row, d);
        if (b.grant && d.role) {
          q("INSERT INTO conf_managers (conf_id, user_id, role, granted_by) VALUES (?, ?, ?, ?) ON CONFLICT(conf_id, user_id) DO UPDATE SET role = excluded.role")
            .run(confId, row.user_id, d.role, admin.id);
        }
        q("UPDATE submissions SET status = 'approved', review_note = ?, reviewer_id = ?, reviewed_at = ? WHERE id = ?").run(note, admin.id, now(), row.id);
        db.exec("RELEASE approve");
      } catch (e) { db.exec("ROLLBACK TO approve"); db.exec("RELEASE approve"); throw e; }
    } else {
      q("UPDATE submissions SET status = 'rejected', review_note = ?, reviewer_id = ?, reviewed_at = ? WHERE id = ?").run(note, admin.id, now(), row.id);
      // Taking back an approved new listing hides it again.
      if (row.kind !== "edit" && row.status === "approved") { q("UPDATE editions SET status = 'cancelled' WHERE id = ?").run("sub" + row.id); touchRegistry(); }
    }
    if (row.user_id !== admin.id) tellSubmitter(row, d, b.action === "approve", note, confId || (row.kind === "edit" ? row.conf_id : null));
    return out(q("SELECT * FROM submissions WHERE id = ?").get(row.id), true);
  }

  route("GET", "/api/admin/submissions", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const status = ["pending", "approved", "rejected"].includes(query.get("status")) ? query.get("status") : "pending";
    return {
      submissions: q(`SELECT * FROM submissions WHERE status = ? ORDER BY ${status === "pending" ? "id" : "reviewed_at DESC, id DESC"} LIMIT 200`).all(status).map((r) => out(r, true)),
      counts: Object.fromEntries(q("SELECT status, COUNT(*) n FROM submissions GROUP BY status").all().map((r) => [r.status, r.n])),
    };
  }, true);
  route("POST", "/api/admin/submissions/(\\d+)/review", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const row = q("SELECT * FROM submissions WHERE id = ?").get(+m[1]);
    if (!row) throw new HttpError(404, "not_found");
    return review(row, await json(req), ctx.user);
  }, true);
  route("GET", "/api/admin/organizers", (req, res, ctx) => {
    requireAdmin(ctx);
    return { organizers: q("SELECT m.*, d.contact_email FROM conf_managers m LEFT JOIN conf_details d ON d.conf_id = m.conf_id ORDER BY m.created_at DESC LIMIT 500").all()
      .map((r) => ({ conf: confCard(r.conf_id) || { id: r.conf_id }, user: userById(r.user_id), role: r.role, contact_email: r.contact_email || "", created_at: r.created_at })) };
  }, true);
  route("DELETE", "/api/admin/organizers/([^/]+)/(\\d+)", (req, res, ctx, m) => {
    requireAdmin(ctx);
    q("DELETE FROM conf_managers WHERE conf_id = ? AND user_id = ?").run(decodeURIComponent(m[1]), +m[2]);
    return { ok: true };
  }, true);

  /* ---------------- programmes shipped with the code (data/programmes/*.json) ----------------
     For conferences whose programme book we entered ourselves: { conf_id, tz, venue, about, talks: [rows in local time] }.
     Each file is applied once per version (by content hash), through the same path as an approved organizer update,
     so saved talks keep their saves and get change notices. Details an organizer or admin has edited since are left alone. */
  function seedProgrammes(dir) {
    db.exec("CREATE TABLE IF NOT EXISTS programme_seeds (file TEXT PRIMARY KEY, hash TEXT NOT NULL, applied_at TEXT NOT NULL)");
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); } catch { return []; }
    const done = [];
    for (const f of files) {
      try {
        const text = fs.readFileSync(path.join(dir, f), "utf8");
        const hash = crypto.createHash("sha256").update(text).digest("hex");
        const seen = q("SELECT hash FROM programme_seeds WHERE file = ?").get(f);
        if (seen && seen.hash === hash) continue;
        const d = JSON.parse(text), c = conferences().byId.get(d.conf_id);
        if (!c) continue; // not listed (yet): try again on the next start
        const det = q("SELECT updated_by FROM conf_details WHERE conf_id = ?").get(c.id);
        if (!det || det.updated_by == null) {
          const keep = det ? q("SELECT * FROM conf_details WHERE conf_id = ?").get(c.id) : {};
          saveDetails(c.id, { about: str(d.about, 3000, "about"), venue: str(d.venue, 160, "venue"), cfp_link: url(d.cfp_link, "cfp_link") || keep.cfp_link || "",
            reg_link: url(d.reg_link, "reg_link") || keep.reg_link || "", fees: travel.cleanFees(d.fees) || feesOf(keep) }, null);
        }
        if (Array.isArray(d.talks)) onsite.applyProgramme(c, d.talks, d.tz);
        q("INSERT INTO programme_seeds (file, hash, applied_at) VALUES (?, ?, ?) ON CONFLICT(file) DO UPDATE SET hash = excluded.hash, applied_at = excluded.applied_at").run(f, hash, now());
        done.push(c.id);
      } catch (e) { console.error("[programmes] " + f + ":", e.message || e); }
    }
    return done;
  }

  return { publicDetails, feesFor: (confId) => feesOf(q("SELECT fees FROM conf_details WHERE conf_id = ?").get(confId)), seedProgrammes, pendingCount: () => q("SELECT COUNT(*) n FROM submissions WHERE status = 'pending'").get().n };
}

module.exports = { install, DL_TYPES, ROLES };
