"use strict";
/*
 * A scholar's own record of a conference.
 *
 * My talks
 *   A scholar claims a talk in the programme ("This is my talk"). The claim is confirmed at once when the
 *   scholar's name appears among the talk's speakers and the account is verified (work email or OpenAlex);
 *   otherwise the data center confirms it. A confirmed talk appears on the scholar's profile, makes them the
 *   speaker of the talk's discussion thread (slides, questions) and lets them edit its abstract and paper link.
 *
 * Programme from the printed copy
 *   When a conference has no programme yet, an attendee can photograph the printed programme (or upload the
 *   PDF). Claude reads it into rows, the attendee checks and corrects them, and the rows become the conference
 *   programme, marked as transcribed by an attendee until the data center accepts it (or reverts it).
 *
 * Documents (reimbursement and archive)
 *   Registration confirmations, invoices, receipts, certificates of attendance, itineraries and acceptance
 *   letters, kept per conference. Stored outside the public uploads folder and served only to their owner.
 *   Claude can read the kind, amount, currency and date; the scholar can correct them. Export: one ZIP with the
 *   files and a summary table.
 *
 * Notes
 *   Private notes on the conference or a talk, literature leads (a DOI or a title, completed from OpenAlex)
 *   and collaboration ideas (optionally about a scholar, who is never told), with an optional follow-up date
 *   that sends a reminder on the day.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { zip } = require("./zip");

const KINDS = ["registration", "invoice", "receipt", "certificate", "itinerary", "acceptance", "other"];
const NOTE_KINDS = ["note", "reference", "idea"];
const MAX_DOC = 12 * 1024 * 1024;
const MAX_PROGRAMME = 20 * 1024 * 1024;
const DAY = 864e5;

function fileType(buf) {
  if (buf.length > 5 && buf.toString("ascii", 0, 5) === "%PDF-") return { ext: "pdf", mime: "application/pdf" };
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return { ext: "png", mime: "image/png" };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}
// Lower-case words without accents, for matching a name against a speakers line.
function words(s) {
  return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function nameMatches(name, speakers) {
  const n = words(name), sp = " " + words(speakers) + " ";
  if (!n) return false;
  if (!/\s/.test(n)) return /[㐀-鿿]/.test(n) && sp.includes(n); // a Chinese name written without spaces
  if (sp.includes(" " + n + " ")) return true;
  const parts = n.split(" ").filter((p) => p.length >= 2);
  return parts.length >= 2 && parts.every((p) => sp.includes(" " + p + " "));
}
const cleanAmount = (v) => {
  const s = String(v == null ? "" : v).replace(/[,\s]/g, "");
  return /^\d{1,9}(\.\d{1,2})?$/.test(s) ? s : "";
};
const cleanCurrency = (v) => (/^[A-Za-z]{3}$/.test(String(v || "").trim()) ? String(v).trim().toUpperCase() : "");

function install(h) {
  const { route, q, db, json, str, url, conf, confCard, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, dataDir,
    ai, onsite, blockedSet, isDay, clock } = h;
  const nowMs = () => (clock ? clock() : Date.now());
  const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"));
  const privDir = path.join(dataDir, "private", "records");
  fs.mkdirSync(privDir, { recursive: true });
  const requireAdmin = (ctx) => { if (!ctx.user || !ctx.user.is_admin) throw new HttpError(403, "forbidden"); };
  const aiError = (e) => {
    if (e instanceof HttpError) return e;
    const code = e && e.code;
    console.error("[ai]", e && e.message);
    return new HttpError(code === "ai_unavailable" ? 503 : code === "ai_busy" ? 429 : 502, code || "ai_failed");
  };

  /* ================================================================ my talks */
  function talkRow(id) {
    const t = q("SELECT * FROM talks WHERE id = ?").get(+id || 0);
    if (!t) throw new HttpError(404, "talk_not_found");
    return t;
  }
  function verified(userId) {
    const u = q("SELECT work_email_verified, openalex_id FROM users WHERE id = ?").get(userId);
    return !!u && (!!u.work_email_verified || !!u.openalex_id);
  }
  // The talk's discussion thread, with the confirmed speaker set on it (unless someone else already confirmed).
  function linkTopic(t, userId) {
    if (!q("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'forum_topics'").get()) return null;
    let topic = q("SELECT id, speaker_id, speaker_ok FROM forum_topics WHERE talk_id = ?").get(t.id);
    if (!topic) {
      const clip = (v, n) => String(v || "").trim().slice(0, n);
      const r = q(`INSERT INTO forum_topics (conf_id, user_id, kind, title, body, session, talk_date, speaker_name, paper_url, talk_id, speaker_id, speaker_ok, last_at)
                   VALUES (?, ?, 'talk', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
        .run(t.conf_id, userId, clip(t.title, 160) || "Talk", clip(t.abstract, 5000), clip(t.session, 120), new Date(+t.starts_at).toISOString().slice(0, 10),
          clip(t.speakers, 120), /^https?:\/\//.test(t.link || "") ? clip(t.link, 500) : "", t.id, userId, nowMs());
      q("INSERT OR IGNORE INTO forum_follows (topic_id, user_id) VALUES (?, ?)").run(Number(r.lastInsertRowid), userId);
      return Number(r.lastInsertRowid);
    }
    if (!topic.speaker_ok || !topic.speaker_id) q("UPDATE forum_topics SET speaker_id = ?, speaker_ok = 1 WHERE id = ?").run(userId, topic.id);
    q("INSERT OR IGNORE INTO forum_follows (topic_id, user_id) VALUES (?, ?)").run(topic.id, userId);
    return topic.id;
  }
  function confirmClaim(t, userId) {
    q("UPDATE talk_claims SET status = 'confirmed', reviewed_at = ? WHERE talk_id = ? AND user_id = ?").run(nowMs(), t.id, userId);
    // Saying it's my talk means I'm going and want it in my schedule.
    q("INSERT INTO attendance (user_id, conf_id, status) VALUES (?, ?, 'going') ON CONFLICT(user_id, conf_id) DO UPDATE SET status = 'going'").run(userId, t.conf_id);
    q("INSERT OR IGNORE INTO talk_saves (user_id, talk_id, seen_at, created_at) VALUES (?, ?, ?, ?)").run(userId, t.id, nowMs(), nowMs());
    q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run("conf:" + t.conf_id, userId);
    return linkTopic(t, userId);
  }
  function talkInfo(t) {
    const c = confCard(t.conf_id);
    const topic = q("SELECT id FROM forum_topics WHERE talk_id = ?").get(t.id);
    return { id: t.id, conf_id: t.conf_id, conf: c, title: t.title, kind: t.kind, session: t.session, speakers: t.speakers, abstract: t.abstract,
      room: t.room, link: t.link, start: iso(t.starts_at), end: iso(t.ends_at), status: t.status, topic_id: topic ? topic.id : null,
      tz: onsite.tzOf(conf(t.conf_id)) };
  }

  route("POST", "/api/talks/(\\d+)/claim", (req, res, ctx, m) => {
    limit(req, "claim", 30, 3600e3);
    const t = talkRow(m[1]);
    if (t.kind === "break" || t.kind === "social") throw new HttpError(400, "not_a_talk");
    const had = q("SELECT status FROM talk_claims WHERE talk_id = ? AND user_id = ?").get(t.id, ctx.user.id);
    if (had && had.status === "confirmed") return { status: "confirmed" };
    if (had && had.status === "rejected") throw new HttpError(409, "claim_rejected");
    if (!had && q("SELECT COUNT(*) n FROM talk_claims WHERE user_id = ? AND status = 'pending'").get(ctx.user.id).n >= 20) throw new HttpError(429, "too_many_claims");
    q("INSERT OR IGNORE INTO talk_claims (talk_id, user_id, status, created_at) VALUES (?, ?, 'pending', ?)").run(t.id, ctx.user.id, nowMs());
    if (nameMatches(ctx.user.name, t.speakers) && verified(ctx.user.id)) {
      const topic = confirmClaim(t, ctx.user.id);
      return { status: "confirmed", topic_id: topic };
    }
    return { status: "pending" };
  }, true);
  route("DELETE", "/api/talks/(\\d+)/claim", (req, res, ctx, m) => {
    const t = talkRow(m[1]);
    const had = q("SELECT status FROM talk_claims WHERE talk_id = ? AND user_id = ?").get(t.id, ctx.user.id);
    if (!had || had.status === "rejected") return { status: null };
    q("DELETE FROM talk_claims WHERE talk_id = ? AND user_id = ?").run(t.id, ctx.user.id);
    if (had.status === "confirmed") q("UPDATE forum_topics SET speaker_id = NULL, speaker_ok = 0 WHERE talk_id = ? AND speaker_id = ?").run(t.id, ctx.user.id);
    return { status: null };
  }, true);
  // The confirmed speaker can complete the abstract and the paper link; title, time and room stay with the organizers.
  route("PUT", "/api/talks/(\\d+)/mine", async (req, res, ctx, m) => {
    const t = talkRow(m[1]);
    if (!q("SELECT 1 FROM talk_claims WHERE talk_id = ? AND user_id = ? AND status = 'confirmed'").get(t.id, ctx.user.id)) throw new HttpError(403, "not_your_talk");
    const b = await json(req);
    const abstract = "abstract" in b ? str(b.abstract, 4000, "abstract") : t.abstract;
    const link = "link" in b ? url(b.link, "link") : t.link;
    screen(abstract);
    q("UPDATE talks SET abstract = ?, link = ?, updated_at = ? WHERE id = ?").run(abstract, link, iso(nowMs()), t.id);
    q("UPDATE forum_topics SET body = CASE WHEN body = '' THEN ? ELSE body END, paper_url = ? WHERE talk_id = ?").run(abstract.slice(0, 5000), link, t.id);
    return { talk: talkInfo(talkRow(t.id)) };
  }, true);

  // A scholar's confirmed talks, newest first, for the profile.
  route("GET", "/api/users/(\\d+)/talks", (req, res, ctx, m) => {
    const uid = +m[1];
    if (ctx.user && blockedSet(ctx.user.id).has(uid)) return { talks: [] };
    const rows = q(`SELECT t.* FROM talk_claims c JOIN talks t ON t.id = c.talk_id JOIN users u ON u.id = c.user_id
                    WHERE c.user_id = ? AND c.status = 'confirmed' AND u.banned = 0 ORDER BY t.starts_at DESC LIMIT 100`).all(uid);
    return { talks: rows.map(talkInfo).filter((t) => t.conf) };
  });

  // What the schedule needs beyond the programme: confirmed speakers on Confeine, my claims, and whether the
  // printed programme can be read in (no programme yet and AI configured).
  route("GET", "/api/conferences/([^/]+)/extras", (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    const hidden = blockedSet(ctx.user && ctx.user.id);
    const speakers = {};
    for (const r of q(`SELECT c.talk_id, ${USER_COLS} FROM talk_claims c JOIN talks t ON t.id = c.talk_id JOIN users u ON u.id = c.user_id
                       WHERE t.conf_id = ? AND c.status = 'confirmed' AND u.banned = 0`).all(c.id)) {
      if (hidden.has(r.id)) continue;
      const pu = publicUser(r);
      (speakers[r.talk_id] = speakers[r.talk_id] || []).push({ id: pu.id, name: pu.name, avatar: pu.avatar });
    }
    const mine = ctx.user ? Object.fromEntries(q("SELECT c.talk_id, c.status FROM talk_claims c JOIN talks t ON t.id = c.talk_id WHERE t.conf_id = ? AND c.user_id = ?")
      .all(c.id, ctx.user.id).map((r) => [r.talk_id, r.status])) : {};
    const p = q("SELECT source FROM programme WHERE conf_id = ?").get(c.id);
    const empty = !q("SELECT 1 FROM talks WHERE conf_id = ? LIMIT 1").get(c.id);
    return { speakers, mine, source: (p && p.source) || "", can_import: empty && ai.enabled() };
  });

  /* ================================================================ programme from the printed copy */
  // Read a photo or PDF of the printed programme into rows for the attendee to check. Nothing is saved yet.
  route("POST", "/api/conferences/([^/]+)/programme/read", async (req, res, ctx, m) => {
    limit(req, "ai-programme", 12, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    if (q("SELECT 1 FROM talks WHERE conf_id = ? LIMIT 1").get(c.id)) throw new HttpError(409, "programme_exists");
    if (!ai.enabled()) throw new HttpError(503, "ai_unavailable");
    const buf = await readBody(req, MAX_PROGRAMME);
    const type = fileType(buf);
    if (!type) throw new HttpError(400, "unsupported_file");
    let out;
    try { out = await ai.readProgramme(buf, type.mime, { name: c.name, acronym: c.acronym, year: c.year, start: c.start, end: c.end }); }
    catch (e) { throw aiError(e); }
    const tz = onsite.tzOf(c);
    const rows = [];
    for (const r of Array.isArray(out && out.rows) ? out.rows.slice(0, 1500) : []) {
      const date = String(r.date || "").trim(), start = String(r.start || "").trim(), end = String(r.end || "").trim();
      if (!isDay(date) || !/^\d{1,2}:\d{2}$/.test(start) || !String(r.title || "").trim()) continue;
      const pad = (x) => x.padStart(5, "0");
      rows.push({ start: date + "T" + pad(start), end: /^\d{1,2}:\d{2}$/.test(end) ? date + "T" + pad(end) : "", title: String(r.title).trim().slice(0, 300),
        speakers: String(r.speakers || "").trim().slice(0, 400), room: String(r.room || "").trim().slice(0, 120), session: String(r.session || "").trim().slice(0, 200),
        kind: String(r.kind || "talk") });
    }
    rows.sort((a, b) => a.start.localeCompare(b.start));
    // A missing end time runs to the next item in the same room that day, else 30 minutes.
    rows.forEach((r, i) => {
      if (r.end && r.end > r.start) return;
      const next = rows.slice(i + 1).find((x) => x.start > r.start && x.start.slice(0, 10) === r.start.slice(0, 10) && (!r.room || !x.room || x.room === r.room));
      if (next) r.end = next.start;
      else { const [d, hm] = r.start.split("T"); const [hh, mm] = hm.split(":").map(Number); const t = hh * 60 + mm + 30; r.end = d + "T" + String(Math.min(23, Math.floor(t / 60))).padStart(2, "0") + ":" + (t >= 24 * 60 ? "59" : String(t % 60).padStart(2, "0")); }
    });
    if (!rows.length) throw new HttpError(422, "nothing_read");
    // tz_known: false when the country has several zones and none was set, so the attendee chooses it before publishing.
    return { tz, tz_known: tz !== "UTC" || c.mode === "online", start: c.start, end: c.end || c.start, rows };
  }, true);
  // Publish the checked rows as the conference programme (only while it has none).
  route("POST", "/api/conferences/([^/]+)/programme/contribute", async (req, res, ctx, m) => {
    limit(req, "programme-contribute", 6, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    if (q("SELECT 1 FROM talks WHERE conf_id = ? LIMIT 1").get(c.id)) throw new HttpError(409, "programme_exists");
    const b = await json(req);
    if (!Array.isArray(b.rows) || !b.rows.length) throw new HttpError(400, "no_talks");
    for (const r of b.rows) screen([r && r.title, r && r.speakers, r && r.session, r && r.room].filter(Boolean).join(" "));
    // Guard against a programme from another event: every item must fall within the conference days (a day either side for
    // pre-conference workshops and excursions).
    const lo = new Date(Date.parse(c.start + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);
    const hi = new Date(Date.parse((c.end || c.start) + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
    b.rows.forEach((r, i) => {
      const day = String((r && r.start) || "").slice(0, 10);
      if (day && (day < lo || day > hi)) { const e = new HttpError(400, "programme_outside_dates"); e.extra = { row: i + 1 }; throw e; }
    });
    const done = onsite.applyProgramme(c, b.rows, b.tz);
    q(`INSERT INTO programme (conf_id, tz, updated_at, source, source_user) VALUES (?, '', ?, 'attendee', ?)
       ON CONFLICT(conf_id) DO UPDATE SET source = 'attendee', source_user = excluded.source_user`).run(c.id, iso(nowMs()), ctx.user.id);
    q("INSERT INTO programme_contribs (conf_id, user_id, rows, created_at) VALUES (?, ?, ?, ?)").run(c.id, ctx.user.id, done.added, nowMs());
    return done;
  }, true);
  route("GET", "/api/admin/programme-contribs", (req, res, ctx) => {
    requireAdmin(ctx);
    return { items: q(`SELECT p.*, u.name AS user_name FROM programme_contribs p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.status = 'pending' DESC, p.id DESC LIMIT 100`).all()
      .map((r) => ({ id: r.id, conf: confCard(r.conf_id), conf_id: r.conf_id, rows: r.rows, status: r.status, user: r.user_id ? { id: r.user_id, name: r.user_name } : null, created_at: iso(r.created_at) })) };
  }, true);
  route("POST", "/api/admin/programme-contribs/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const p = q("SELECT * FROM programme_contribs WHERE id = ?").get(+m[1]);
    if (!p) throw new HttpError(404, "not_found");
    const b = await json(req);
    if (b.action === "accept") {
      q("UPDATE programme_contribs SET status = 'accepted' WHERE id = ?").run(p.id);
      q("UPDATE programme SET source = '' WHERE conf_id = ?").run(p.conf_id);
    } else if (b.action === "revert") {
      q("UPDATE programme_contribs SET status = 'reverted' WHERE id = ?").run(p.id);
      q("DELETE FROM talks WHERE conf_id = ?").run(p.conf_id);
      q("UPDATE programme SET source = '', source_user = NULL WHERE conf_id = ?").run(p.conf_id);
    } else throw new HttpError(400, "invalid_action");
    return { ok: true };
  }, true);

  /* ================================================================ documents */
  function fileOut(r) {
    return { id: r.id, conf_id: r.conf_id, kind: r.kind, title: r.title, issuer: r.issuer, date: r.doc_date, amount: r.amount, currency: r.currency, note: r.note,
      name: r.name, mime: r.mime, size: r.size, read_by_ai: !!r.read_by_ai, sensitive: !!r.sensitive, created_at: iso(r.created_at),
      url: "/api/records/files/" + r.id + "/file" };
  }
  function myFile(id, user) {
    const r = q("SELECT * FROM record_files WHERE id = ? AND user_id = ?").get(+id || 0, user.id);
    if (!r) throw new HttpError(404, "file_not_found");
    return r;
  }
  function totals(files) {
    const out = {};
    for (const f of files) if (f.amount && f.currency && ["invoice", "receipt", "registration", "itinerary"].includes(f.kind)) {
      out[f.currency] = Math.round(((out[f.currency] || 0) + Number(f.amount)) * 100) / 100;
    }
    return out;
  }
  route("POST", "/api/records/([^/]+)/files", async (req, res, ctx, m, query) => {
    limit(req, "record-upload", 60, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    if (q("SELECT COUNT(*) n FROM record_files WHERE user_id = ?").get(ctx.user.id).n >= 500) throw new HttpError(409, "too_many_files");
    const name = str(query.get("name"), 160, "name").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "document";
    const kind = KINDS.includes(query.get("kind")) ? query.get("kind") : "other";
    const buf = await readBody(req, MAX_DOC);
    const type = fileType(buf);
    if (!type) throw new HttpError(400, "unsupported_file");
    const file = crypto.randomBytes(16).toString("hex") + "." + type.ext;
    fs.writeFileSync(path.join(privDir, file), buf, { mode: 0o600 });
    const r = q(`INSERT INTO record_files (user_id, conf_id, kind, name, file, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(ctx.user.id, c.id, kind, name, file, type.mime, buf.length, nowMs());
    const id = Number(r.lastInsertRowid);
    let aiNote = null;
    if (ai.enabled() && query.get("read") !== "0") {
      try {
        const x = await ai.readReceipt(buf, type.mime);
        q(`UPDATE record_files SET kind = ?, title = ?, issuer = ?, doc_date = ?, amount = ?, currency = ?, sensitive = ?, read_by_ai = 1 WHERE id = ?`)
          .run(KINDS.includes(x.kind) ? x.kind : kind, String(x.title || "").slice(0, 160), String(x.issuer || "").slice(0, 160), isDay(x.date) ? x.date : "",
            cleanAmount(x.amount), cleanCurrency(x.currency), x.sensitive ? 1 : 0, id);
      } catch (e) { aiNote = aiError(e).code; }
    }
    return { file: fileOut(q("SELECT * FROM record_files WHERE id = ?").get(id)), ai_error: aiNote };
  }, true);
  route("PUT", "/api/records/files/(\\d+)", async (req, res, ctx, m) => {
    const r = myFile(m[1], ctx.user);
    const b = await json(req);
    const next = {
      kind: "kind" in b ? (KINDS.includes(b.kind) ? b.kind : r.kind) : r.kind,
      title: "title" in b ? str(b.title, 160, "title") : r.title,
      issuer: "issuer" in b ? str(b.issuer, 160, "issuer") : r.issuer,
      doc_date: "date" in b ? (b.date ? (isDay(b.date) ? b.date : (() => { throw new HttpError(400, "invalid_date"); })()) : "") : r.doc_date,
      amount: "amount" in b ? (b.amount === "" || b.amount == null ? "" : cleanAmount(b.amount) || (() => { throw new HttpError(400, "invalid_amount"); })()) : r.amount,
      currency: "currency" in b ? (b.currency ? cleanCurrency(b.currency) || (() => { throw new HttpError(400, "invalid_currency"); })() : "") : r.currency,
      note: "note" in b ? str(b.note, 500, "note") : r.note,
    };
    q("UPDATE record_files SET kind = ?, title = ?, issuer = ?, doc_date = ?, amount = ?, currency = ?, note = ? WHERE id = ?")
      .run(next.kind, next.title, next.issuer, next.doc_date, next.amount, next.currency, next.note, r.id);
    return { file: fileOut(q("SELECT * FROM record_files WHERE id = ?").get(r.id)) };
  }, true);
  route("DELETE", "/api/records/files/(\\d+)", (req, res, ctx, m) => {
    const r = myFile(m[1], ctx.user);
    q("DELETE FROM record_files WHERE id = ?").run(r.id);
    fs.rm(path.join(privDir, r.file), () => {});
    return { ok: true };
  }, true);
  route("GET", "/api/records/files/(\\d+)/file", (req, res, ctx, m, query) => {
    const r = myFile(m[1], ctx.user);
    let buf;
    try { buf = fs.readFileSync(path.join(privDir, r.file)); } catch { throw new HttpError(404, "file_not_found"); }
    const disp = query.get("download") ? "attachment" : "inline";
    res.writeHead(200, { "Content-Type": r.mime, "Content-Length": buf.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${disp}; filename*=UTF-8''${encodeURIComponent(r.name)}` });
    res.end(buf);
  }, true);

  /* ================================================================ notes */
  const DOI = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
  async function lookupRef(text) {
    const doi = (DOI.exec(text) || [])[1];
    try {
      const w = h.openalexWork ? await h.openalexWork(doi ? { doi } : { search: text })
        : await (async () => {
          const u = doi ? "https://api.openalex.org/works/doi:" + encodeURIComponent(doi.replace(/[.,;]+$/, ""))
            : "https://api.openalex.org/works?per-page=1&search=" + encodeURIComponent(text);
          const r = await fetch(u, { headers: { "User-Agent": "Confeine/1.0" }, signal: AbortSignal.timeout(10000) });
          if (!r.ok) return null;
          const j = await r.json();
          return doi ? j : (j.results || [])[0] || null;
        })();
      if (!w || !w.title) return null;
      const authors = (w.authorships || []).slice(0, 3).map((a) => a.author && a.author.display_name).filter(Boolean);
      const venue = w.primary_location && w.primary_location.source ? w.primary_location.source.display_name : "";
      return { title: String(w.title).slice(0, 300), authors: authors.join(", ") + ((w.authorships || []).length > 3 ? " et al." : ""), venue: venue || "",
        year: w.publication_year || null, url: w.doi || (w.primary_location && w.primary_location.landing_page_url) || "" };
    } catch { return null; }
  }
  function noteOut(n, hidden) {
    let ref = null;
    try { ref = n.ref ? JSON.parse(n.ref) : null; } catch { ref = null; }
    const person = n.person_id && !hidden.has(n.person_id) ? q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ? AND u.banned = 0`).get(n.person_id) : null;
    const talk = n.talk_id ? q("SELECT id, title FROM talks WHERE id = ?").get(n.talk_id) : null;
    return { id: n.id, conf_id: n.conf_id, kind: n.kind, body: n.body, ref, person: person ? publicUser(person) : null, talk: talk || null,
      follow_up: n.follow_up, done: !!n.done, created_at: iso(n.created_at), updated_at: iso(n.updated_at) };
  }
  async function noteFields(b, n, userId, confId) {
    const out = {};
    if (!n || "body" in b) out.body = str(b.body, 4000, "body");
    if ("talk_id" in b) {
      out.talk_id = b.talk_id ? +b.talk_id : null;
      if (out.talk_id && !q("SELECT 1 FROM talks WHERE id = ? AND conf_id = ?").get(out.talk_id, confId)) throw new HttpError(400, "invalid_talk");
    }
    if ("person_id" in b) {
      out.person_id = b.person_id ? +b.person_id : null;
      if (out.person_id && (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(out.person_id) || blockedSet(userId).has(out.person_id))) throw new HttpError(400, "invalid_person");
    }
    if ("follow_up" in b) {
      out.follow_up = b.follow_up ? String(b.follow_up) : "";
      if (out.follow_up && !isDay(out.follow_up)) throw new HttpError(400, "invalid_date");
      out.reminded = 0;
    }
    if ("done" in b) out.done = b.done ? 1 : 0;
    if ("ref" in b) {
      const text = str(b.ref, 500, "ref");
      out.ref = text ? JSON.stringify((await lookupRef(text)) || { title: text }) : "";
    }
    return out;
  }
  route("POST", "/api/records/([^/]+)/notes", async (req, res, ctx, m) => {
    limit(req, "note", 200, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    const b = await json(req);
    const kind = NOTE_KINDS.includes(b.kind) ? b.kind : "note";
    const f = await noteFields(b, null, ctx.user.id, c.id);
    if (!f.body && !f.ref) throw new HttpError(400, "empty_note");
    if (q("SELECT COUNT(*) n FROM conf_notes WHERE user_id = ?").get(ctx.user.id).n >= 5000) throw new HttpError(409, "too_many_notes");
    const t = nowMs();
    const r = q(`INSERT INTO conf_notes (user_id, conf_id, talk_id, kind, body, ref, person_id, follow_up, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(ctx.user.id, c.id, f.talk_id || null, kind, f.body || "", f.ref || "", f.person_id || null, f.follow_up || "", t, t);
    return { note: noteOut(q("SELECT * FROM conf_notes WHERE id = ?").get(Number(r.lastInsertRowid)), blockedSet(ctx.user.id)) };
  }, true);
  route("PUT", "/api/records/notes/(\\d+)", async (req, res, ctx, m) => {
    const n = q("SELECT * FROM conf_notes WHERE id = ? AND user_id = ?").get(+m[1], ctx.user.id);
    if (!n) throw new HttpError(404, "note_not_found");
    const f = await noteFields(await json(req), n, ctx.user.id, n.conf_id);
    const keys = Object.keys(f);
    if (keys.length) q(`UPDATE conf_notes SET ${keys.map((k) => k + " = ?").join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => f[k]), nowMs(), n.id);
    return { note: noteOut(q("SELECT * FROM conf_notes WHERE id = ?").get(n.id), blockedSet(ctx.user.id)) };
  }, true);
  route("DELETE", "/api/records/notes/(\\d+)", (req, res, ctx, m) => {
    q("DELETE FROM conf_notes WHERE id = ? AND user_id = ?").run(+m[1], ctx.user.id);
    return { ok: true };
  }, true);

  /* ================================================================ one conference, and the overview */
  function recordOf(userId, confId) {
    const hidden = blockedSet(userId);
    const files = q("SELECT * FROM record_files WHERE user_id = ? AND conf_id = ? ORDER BY doc_date = '', doc_date, id").all(userId, confId).map(fileOut);
    const notes = q("SELECT * FROM conf_notes WHERE user_id = ? AND conf_id = ? ORDER BY id DESC").all(userId, confId).map((n) => noteOut(n, hidden));
    const talks = q(`SELECT t.*, c.status AS claim FROM talk_claims c JOIN talks t ON t.id = c.talk_id WHERE c.user_id = ? AND t.conf_id = ? ORDER BY t.starts_at`)
      .all(userId, confId).map((t) => Object.assign(talkInfo(t), { claim: t.claim }));
    return { files, notes, talks, totals: totals(files) };
  }
  route("GET", "/api/records/([^/]+)", (req, res, ctx, m) => {
    const c = conf(decodeURIComponent(m[1]));
    const att = q("SELECT status FROM attendance WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, c.id);
    return Object.assign(recordOf(ctx.user.id, c.id), { conf: confCard(c.id), attendance: att ? att.status : null, ai: ai.enabled() });
  }, true);
  // Every conference I go to or keep anything about, newest first.
  route("GET", "/api/records", (req, res, ctx) => {
    const ids = new Set(q("SELECT conf_id FROM attendance WHERE user_id = ? AND status = 'going'").all(ctx.user.id).map((r) => r.conf_id));
    for (const r of q("SELECT DISTINCT conf_id FROM record_files WHERE user_id = ? UNION SELECT DISTINCT conf_id FROM conf_notes WHERE user_id = ?").all(ctx.user.id, ctx.user.id)) ids.add(r.conf_id);
    const out = [];
    for (const id of ids) {
      const card = confCard(id);
      if (!card) continue;
      out.push({ conf: card,
        files: q("SELECT COUNT(*) n FROM record_files WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id).n,
        notes: q("SELECT COUNT(*) n FROM conf_notes WHERE user_id = ? AND conf_id = ?").get(ctx.user.id, id).n,
        talks: q("SELECT COUNT(*) n FROM talk_claims c JOIN talks t ON t.id = c.talk_id WHERE c.user_id = ? AND t.conf_id = ? AND c.status = 'confirmed'").get(ctx.user.id, id).n,
        follow_ups: q("SELECT COUNT(*) n FROM conf_notes WHERE user_id = ? AND conf_id = ? AND follow_up != '' AND done = 0").get(ctx.user.id, id).n });
    }
    out.sort((a, b) => String(b.conf.start || "").localeCompare(String(a.conf.start || "")));
    return { conferences: out };
  }, true);

  // ZIP for a reimbursement claim: the documents (numbered by date) and summary.csv. Notes stay out of it.
  route("GET", "/api/records/([^/]+)/export", (req, res, ctx, m) => {
    limit(req, "record-export", 30, 3600e3);
    const c = conf(decodeURIComponent(m[1]));
    const rows = q("SELECT * FROM record_files WHERE user_id = ? AND conf_id = ? ORDER BY doc_date = '', doc_date, id").all(ctx.user.id, c.id);
    if (!rows.length) throw new HttpError(404, "no_documents");
    const label = (c.acronym + "-" + c.year).replace(/[^\p{L}\p{N}-]+/gu, "_");
    const entries = [];
    const csvCell = (v) => { const s = String(v == null ? "" : v); return /^[=+\-@]/.test(s) ? "'" + s : s; };
    const csv = [["No.", "Type", "Description", "Issuer", "Date", "Amount", "Currency", "File", "Note"]];
    rows.forEach((r, i) => {
      let data;
      try { data = fs.readFileSync(path.join(privDir, r.file)); } catch { return; }
      const no = String(i + 1).padStart(2, "0");
      const base = r.name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, "_").slice(0, 60) || "document";
      const fname = `${no}-${r.kind}-${base}.${r.file.split(".").pop()}`;
      entries.push({ name: label + "/" + fname, data });
      csv.push([no, r.kind, r.title, r.issuer, r.doc_date, r.amount, r.currency, fname, r.note].map(csvCell));
    });
    const sums = totals(rows);
    for (const [cur, sum] of Object.entries(sums)) csv.push(["", "total", "", "", "", sum.toFixed(2), cur, "", ""]);
    const text = "﻿" + csv.map((r) => r.map((v) => (/[",\n]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(",")).join("\r\n") + "\r\n";
    entries.unshift({ name: label + "/summary.csv", data: Buffer.from(text, "utf8") });
    const out = zip(entries);
    res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": out.length, "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${label}-documents.zip"` });
    res.end(out);
  }, true);

  /* ================================================================ data center: talk claims */
  route("GET", "/api/admin/claims", (req, res, ctx) => {
    requireAdmin(ctx);
    const rows = q(`SELECT c.*, ${USER_COLS} FROM talk_claims c JOIN users u ON u.id = c.user_id WHERE c.status = 'pending' ORDER BY c.created_at LIMIT 200`).all();
    return { claims: rows.map((r) => ({ talk: talkInfo(talkRow(r.talk_id)), user: publicUser(r), name_match: nameMatches(r.name, talkRow(r.talk_id).speakers), created_at: iso(r.created_at) })) };
  }, true);
  route("POST", "/api/admin/claims/(\\d+)/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const t = talkRow(m[1]), userId = +m[2];
    const c = q("SELECT * FROM talk_claims WHERE talk_id = ? AND user_id = ?").get(t.id, userId);
    if (!c) throw new HttpError(404, "not_found");
    const b = await json(req);
    const cc = confCard(t.conf_id), where = cc ? cc.acronym + " " + cc.year : "";
    if (b.approve) {
      const topic = confirmClaim(t, userId);
      nudge(userId, { title: "Confeine", body: `Your talk “${t.title.slice(0, 80)}” at ${where} is confirmed and now appears on your profile.`, data: { link: topic ? "#/topic/" + topic : "#/u/" + userId } });
    } else {
      q("UPDATE talk_claims SET status = 'rejected', reviewed_at = ? WHERE talk_id = ? AND user_id = ?").run(nowMs(), t.id, userId);
    }
    return { ok: true };
  }, true);

  /* ================================================================ follow-up reminders */
  function tick(t = nowMs()) {
    const today = new Date(t).toISOString().slice(0, 10);
    const due = q("SELECT * FROM conf_notes WHERE follow_up != '' AND follow_up <= ? AND reminded = 0 AND done = 0 LIMIT 500").all(today);
    for (const n of due) {
      q("UPDATE conf_notes SET reminded = 1 WHERE id = ?").run(n.id);
      const c = confCard(n.conf_id);
      const what = (n.body || "").slice(0, 80) || "a note";
      nudge(n.user_id, { title: "Follow-up reminder", body: `${c ? c.acronym + " " + c.year + ": " : ""}${what}`, data: { link: "#/c/" + encodeURIComponent(n.conf_id) + "?tab=record" } });
    }
    return due.length;
  }
  // Files on disk that go with an account, for account deletion.
  function filesOfUser(userId) {
    return q("SELECT file FROM record_files WHERE user_id = ?").all(userId).map((r) => path.join(privDir, r.file));
  }
  const pendingClaims = () => q("SELECT COUNT(*) n FROM talk_claims WHERE status = 'pending'").get().n;
  return { tick, filesOfUser, pendingClaims, nameMatches };
}

module.exports = { install, nameMatches, fileType };
