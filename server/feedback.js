"use strict";
/*
 * Feedback from scholars and visitors: "Send feedback" on the About page, in the footer and in the Me menus.
 *
 * - Anyone may write (signed in or not); a reply address is optional for guests and taken from the account otherwise.
 * - The page, the browser and the screen size are attached automatically so that problems can be reproduced.
 * - An optional screenshot (PNG/JPEG/WebP, downscaled in the browser) is kept privately under DATA_DIR/private/feedback
 *   and shown only in the data center ("Feedback" tab).
 * - Each message is emailed to FEEDBACK_EMAIL (else ADMIN_EMAILS) when mail is configured, with Reply-To set to the sender.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const KINDS = ["problem", "suggestion", "question", "other"];
const STATUS = ["new", "read", "closed"];
const MAX_SHOT = 4 * 1024 * 1024; // after base64 decoding
const MAX_BODY = 6 * 1024 * 1024; // the JSON request with the base64 screenshot

const SCHEMA = `
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  message TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  screen TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'en',
  shot TEXT NOT NULL DEFAULT '',
  shot_mime TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  admin_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS feedback_status ON feedback(status, id);
`;

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
function imageExt(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return ".png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return ".webp";
  return null;
}

function install({ route, q, db, str, HttpError, limit, screen, readBody, dataDir, sendMail, adminEmails, requireAdmin, userById, publicUrl, inbox }) {
  db.exec(SCHEMA);
  const dir = path.join(dataDir, "private", "feedback");
  fs.mkdirSync(dir, { recursive: true });
  const recipients = () => String(inbox || process.env.FEEDBACK_EMAIL || [...adminEmails].join(",")).split(",").map((e) => e.trim()).filter(Boolean);

  route("POST", "/api/feedback", async (req, res, ctx) => {
    limit(req, "feedback", 8, 3600e3);
    const raw = await readBody(req, MAX_BODY);
    let b;
    try { b = raw.length ? JSON.parse(raw.toString("utf8")) : {}; } catch { throw new HttpError(400, "invalid_json"); }
    if (b.website) return { ok: true }; // hidden field: only bots fill it in
    const message = str(b.message, 4000, "message");
    if (message.length < 3) throw new HttpError(400, "missing_feedback");
    const kind = KINDS.includes(b.kind) ? b.kind : "other";
    const user = ctx.user || null;
    let email = str(b.email, 200, "email").toLowerCase();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "invalid_email");
    if (!email && user) email = String(user.email || "").toLowerCase();
    const name = user ? String(user.name || "") : str(b.name, 80, "name");
    screen(message, name);
    const page = /^#\//.test(String(b.page || "")) ? str(b.page, 500, "page") : "", agent = str(b.agent, 400, "agent"), scr = str(b.screen, 40, "screen");
    const lang = b.lang === "zh" ? "zh" : "en";

    let shot = "", mime = "";
    if (b.screenshot) {
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(b.screenshot));
      if (!m) throw new HttpError(400, "not_an_image");
      const buf = Buffer.from(m[2], "base64");
      if (buf.length > MAX_SHOT) throw new HttpError(413, "too_large");
      const ext = imageExt(buf);
      if (!ext) throw new HttpError(400, "not_an_image");
      shot = crypto.randomBytes(12).toString("hex") + ext; mime = MIME[ext];
      fs.writeFileSync(path.join(dir, shot), buf, { mode: 0o600 });
    }

    const r = q(`INSERT INTO feedback (user_id, kind, message, email, name, page, agent, screen, lang, shot, shot_mime) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(user ? user.id : null, kind, message, email, name, page, agent, scr, lang, shot, mime);
    const id = Number(r.lastInsertRowid);

    const base = String(publicUrl || "").replace(/\/+$/, "");
    const label = { problem: "Problem report", suggestion: "Suggestion", question: "Question", other: "Feedback" }[kind];
    for (const to of recipients()) Promise.resolve().then(() => sendMail({
      to, headers: email ? { "Reply-To": email } : undefined,
      subject: `Confeine ${label.toLowerCase()} #${id}${name ? " from " + name : ""}`,
      text: `${label} #${id}\nFrom: ${name || "(not signed in)"}${email ? " <" + email + ">" : ""}${user ? " · user #" + user.id : ""}\n` +
        `Page: ${page || "-"}\nBrowser: ${agent || "-"}\nScreen: ${scr || "-"} · Language: ${lang}${shot ? "\nScreenshot attached in the data center." : ""}\n\n${message}\n\n` +
        (email ? "Reply to this email to answer. " : "No reply address was given. ") + `The message is also in the data center under "Feedback".${base ? "\n" + base : ""}\n`,
    })).catch((e) => console.error("[feedback mail]", e.message));
    return { ok: true, id };
  });

  route("GET", "/api/admin/feedback", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const status = STATUS.includes(query.get("status")) ? query.get("status") : null;
    const rows = status ? q("SELECT * FROM feedback WHERE status = ? ORDER BY id DESC LIMIT 300").all(status)
      : q("SELECT * FROM feedback ORDER BY id DESC LIMIT 300").all();
    const counts = Object.fromEntries(q("SELECT status, COUNT(*) n FROM feedback GROUP BY status").all().map((r) => [r.status, r.n]));
    return { counts, items: rows.map((r) => ({
      id: r.id, kind: r.kind, message: r.message, email: r.email, name: r.name, page: r.page, agent: r.agent, screen: r.screen, lang: r.lang,
      status: r.status, admin_note: r.admin_note, created_at: r.created_at, updated_at: r.updated_at, screenshot: !!r.shot,
      user: r.user_id ? userById(r.user_id) : null,
    })) };
  }, true);

  route("GET", "/api/admin/feedback/(\\d+)/screenshot", (req, res, ctx, m) => {
    requireAdmin(ctx);
    const r = q("SELECT shot, shot_mime FROM feedback WHERE id = ?").get(+m[1]);
    if (!r || !r.shot) throw new HttpError(404, "not_found");
    let buf;
    try { buf = fs.readFileSync(path.join(dir, r.shot)); } catch { throw new HttpError(404, "file_not_found"); }
    res.writeHead(200, { "Content-Type": r.shot_mime, "Content-Length": buf.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    res.end(buf);
  }, true);

  route("POST", "/api/admin/feedback/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const raw = await readBody(req, 64 * 1024);
    let b;
    try { b = raw.length ? JSON.parse(raw.toString("utf8")) : {}; } catch { throw new HttpError(400, "invalid_json"); }
    const r = q("SELECT id FROM feedback WHERE id = ?").get(+m[1]);
    if (!r) throw new HttpError(404, "not_found");
    if (b.status != null && !STATUS.includes(b.status)) throw new HttpError(400, "invalid_status");
    q("UPDATE feedback SET status = COALESCE(?, status), admin_note = COALESCE(?, admin_note), updated_at = datetime('now') WHERE id = ?")
      .run(b.status || null, b.note == null ? null : str(b.note, 1000, "note"), r.id);
    return { ok: true };
  }, true);

  const newCount = () => q("SELECT COUNT(*) n FROM feedback WHERE status = 'new'").get().n;
  return { newCount, KINDS };
}

module.exports = { install, KINDS };
