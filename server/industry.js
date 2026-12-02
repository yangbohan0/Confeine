"use strict";
/*
 * Industry collaboration: a bridge between companies and scholars.
 *
 * Organisations
 *   A company applies with its registration details and business licence. The data center verifies it and
 *   records the paid subscription (paid_until) and the monthly number of proposals (quota). An organisation
 *   account is not a scholar: it is left out of scholar lists and cannot message scholars or send friend
 *   requests on its own.
 *
 * Scholars
 *   Nobody is listed by default. A scholar who opts in chooses the kinds of collaboration they welcome
 *   (funding, consulting, licensing, talks, joint research) and may add a note. Only active organisations see
 *   the list, a page at a time, and cannot export it.
 *
 * Proposals
 *   An active organisation sends a scholar a proposal through Confeine. The scholar sees who is asking (the
 *   verified company) and accepts or declines. Accepting opens a direct conversation and shares the scholar's
 *   work email with that organisation; declining shares nothing. Scholars never pay, and we sell no data:
 *   organisations pay for the verified introduction service.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { fileType } = require("./records");

const COLLAB_KINDS = ["funding", "consulting", "licensing", "talk", "joint", "other"];
const DAY = 864e5;

function install(h) {
  const { route, q, json, str, url, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, dataDir, blockedSet, dmRoom, postMessage, isDay, clock } = h;
  const nowMs = () => (clock ? clock() : Date.now());
  const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"));
  const privDir = path.join(dataDir, "private", "orgs");
  fs.mkdirSync(privDir, { recursive: true });
  const requireAdmin = (ctx) => { if (!ctx.user || !ctx.user.is_admin) throw new HttpError(403, "forbidden"); };
  const today = () => new Date(nowMs()).toISOString().slice(0, 10);

  const orgOf = (userId) => q("SELECT * FROM orgs WHERE user_id = ?").get(userId || 0);
  const isActive = (o) => !!o && o.status === "verified" && !!o.paid_until && o.paid_until >= today();
  function monthStart() { const d = new Date(nowMs()); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
  const usedThisMonth = (o) => q("SELECT COUNT(*) n FROM proposals WHERE org_id = ? AND created_at >= ?").get(o.id, monthStart()).n;
  function orgOut(o, full) {
    if (!o) return null;
    const out = { id: o.id, name: o.name, country: o.country, website: o.website, industry: o.industry, about: o.about, status: o.status, verified: o.status === "verified" };
    if (full) Object.assign(out, { reg_no: o.reg_no, contact_name: o.contact_name, contact_role: o.contact_role, has_licence: !!o.licence_file,
      review_note: o.review_note, paid_until: o.paid_until, quota: o.quota, active: isActive(o), used: usedThisMonth(o), created_at: iso(o.created_at) });
    return out;
  }
  function requireActive(ctx) {
    const o = orgOf(ctx.user.id);
    if (!o) throw new HttpError(403, "not_an_organisation");
    if (o.status !== "verified") throw new HttpError(403, "organisation_not_verified");
    if (!isActive(o)) throw new HttpError(402, "subscription_inactive");
    return o;
  }
  // Whether two people may talk directly: an organisation only after the scholar accepted one of its proposals.
  function mayContact(a, b) {
    const oa = orgOf(a), ob = orgOf(b);
    if (!oa && !ob) return true;
    if (h.extraContact && h.extraContact(a, b)) return true; // e.g. an accepted paid consultation (server/consult.js)
    return !!q("SELECT 1 FROM proposals WHERE status = 'accepted' AND ((from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?))").get(a, b, b, a);
  }
  const isOrg = (userId) => !!orgOf(userId);

  /* ---------------- the organisation's application ---------------- */
  route("GET", "/api/org", (req, res, ctx) => ({ org: orgOut(orgOf(ctx.user.id), true), kinds: COLLAB_KINDS }), true);
  route("POST", "/api/org", async (req, res, ctx) => {
    limit(req, "org", 20, 3600e3);
    const b = await json(req);
    const had = orgOf(ctx.user.id);
    if (!had) {
      // A scholar's own account stays a scholar's: an organisation needs an account of its own.
      const used = q("SELECT (SELECT COUNT(*) FROM attendance WHERE user_id = ?) + (SELECT COUNT(*) FROM friends WHERE a = ? OR b = ?) + (SELECT COUNT(*) FROM publications WHERE user_id = ?) n")
        .get(ctx.user.id, ctx.user.id, ctx.user.id, ctx.user.id).n;
      if (used > 0 && !b.confirm_convert) throw new HttpError(409, "account_in_use");
    }
    const f = {
      name: str(b.name, 160, "name"), reg_no: str(b.reg_no, 60, "reg_no"), country: str(b.country, 2, "country").toUpperCase(),
      website: url(b.website, "website"), industry: str(b.industry, 120, "industry"), about: str(b.about, 1500, "about"),
      contact_name: str(b.contact_name, 120, "contact_name"), contact_role: str(b.contact_role, 120, "contact_role"),
    };
    if (f.name.length < 2) throw new HttpError(400, "missing_name");
    if (!f.reg_no) throw new HttpError(400, "missing_reg_no");
    if (!/^[A-Z]{2}$/.test(f.country)) throw new HttpError(400, "invalid_country");
    screen([f.name, f.industry, f.about].join(" "));
    if (had) {
      // Changing the company's identity after verification sends it back for review.
      const reverify = had.status === "verified" && (had.name !== f.name || had.reg_no !== f.reg_no || had.country !== f.country);
      q(`UPDATE orgs SET name = ?, reg_no = ?, country = ?, website = ?, industry = ?, about = ?, contact_name = ?, contact_role = ?,
         status = CASE WHEN status = 'rejected' OR ? THEN 'pending' ELSE status END WHERE id = ?`)
        .run(f.name, f.reg_no, f.country, f.website, f.industry, f.about, f.contact_name, f.contact_role, reverify ? 1 : 0, had.id);
    } else {
      q(`INSERT INTO orgs (user_id, name, reg_no, country, website, industry, about, contact_name, contact_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(ctx.user.id, f.name, f.reg_no, f.country, f.website, f.industry, f.about, f.contact_name, f.contact_role, nowMs());
    }
    return { org: orgOut(orgOf(ctx.user.id), true) };
  }, true);
  route("POST", "/api/org/licence", async (req, res, ctx) => {
    limit(req, "org-licence", 20, 3600e3);
    const o = orgOf(ctx.user.id);
    if (!o) throw new HttpError(404, "not_an_organisation");
    const buf = await readBody(req, 10 * 1024 * 1024);
    const type = fileType(buf);
    if (!type) throw new HttpError(400, "unsupported_file");
    const file = crypto.randomBytes(16).toString("hex") + "." + type.ext;
    fs.writeFileSync(path.join(privDir, file), buf, { mode: 0o600 });
    if (o.licence_file) fs.rm(path.join(privDir, o.licence_file), () => {});
    q("UPDATE orgs SET licence_file = ?, licence_mime = ?, status = CASE WHEN status = 'rejected' THEN 'pending' ELSE status END WHERE id = ?").run(file, type.mime, o.id);
    return { org: orgOut(orgOf(ctx.user.id), true) };
  }, true);

  /* ---------------- scholars who welcome industry collaboration ---------------- */
  function kindsOf(row) { try { return JSON.parse(row.industry_kinds || "[]").filter((k) => COLLAB_KINDS.includes(k)); } catch { return []; } }
  route("GET", "/api/me/industry", (req, res, ctx) => {
    const r = q("SELECT industry_open, industry_kinds, industry_note FROM users WHERE id = ?").get(ctx.user.id);
    return { open: !!r.industry_open, kinds: kindsOf(r), note: r.industry_note, all: COLLAB_KINDS, is_org: isOrg(ctx.user.id) };
  }, true);
  route("PUT", "/api/me/industry", async (req, res, ctx) => {
    if (isOrg(ctx.user.id)) throw new HttpError(403, "organisation_account");
    const b = await json(req);
    const kinds = (Array.isArray(b.kinds) ? b.kinds : []).filter((k) => COLLAB_KINDS.includes(k));
    const note = str(b.note, 500, "note");
    screen(note);
    const open = b.open ? 1 : 0;
    if (open && !kinds.length) throw new HttpError(400, "choose_kinds");
    q("UPDATE users SET industry_open = ?, industry_kinds = ?, industry_note = ? WHERE id = ?").run(open, JSON.stringify([...new Set(kinds)]), note, ctx.user.id);
    return { open: !!open, kinds, note };
  }, true);

  route("GET", "/api/org/experts", (req, res, ctx, m, query) => {
    limit(req, "org-experts", 120, 3600e3);
    const o = requireActive(ctx);
    const where = ["u.industry_open = 1", "u.banned = 0", "u.id NOT IN (SELECT user_id FROM orgs)"], args = [];
    const text = str(query.get("q"), 100, "q");
    if (text) {
      const like = "%" + text.replace(/[%_]/g, "") + "%";
      where.push("(u.name LIKE ? OR u.institution LIKE ? OR u.interests LIKE ? OR u.bio LIKE ? OR u.topics LIKE ? OR u.industry_note LIKE ?)");
      args.push(like, like, like, like, like, like);
    }
    if (query.get("field")) { where.push("u.field = ?"); args.push(str(query.get("field"), 40, "field")); }
    if (query.get("country")) { where.push("u.country = ?"); args.push(str(query.get("country"), 2, "country")); }
    const kind = COLLAB_KINDS.includes(query.get("kind")) ? query.get("kind") : "";
    if (kind) { where.push("u.industry_kinds LIKE ?"); args.push('%"' + kind + '"%'); }
    const page = Math.max(0, Math.min(50, parseInt(query.get("page"), 10) || 0)), per = 20;
    const hidden = blockedSet(ctx.user.id);
    const rows = q(`SELECT ${USER_COLS}, u.industry_kinds, u.industry_note FROM users u WHERE ${where.join(" AND ")} ORDER BY u.citations DESC, u.id DESC LIMIT ? OFFSET ?`)
      .all(...args, per + 1, page * per).filter((r) => !hidden.has(r.id));
    const sent = new Map(q("SELECT to_user, status FROM proposals WHERE org_id = ? ORDER BY id").all(o.id).map((p) => [p.to_user, p.status]));
    return {
      experts: rows.slice(0, per).map((r) => Object.assign(publicUser(r), { contact: undefined, industry: { kinds: kindsOf(r), note: r.industry_note }, proposal: sent.get(r.id) || null })),
      more: rows.length > per, page, quota: o.quota, used: usedThisMonth(o),
    };
  }, true);

  /* ---------------- proposals ---------------- */
  function proposalOut(p, side) {
    const o = q("SELECT * FROM orgs WHERE id = ?").get(p.org_id);
    const out = { id: p.id, kind: p.kind, title: p.title, body: p.body, budget: p.budget, status: p.status, reply: p.reply, created_at: iso(p.created_at), answered_at: iso(p.answered_at),
      org: orgOut(o) };
    const other = q(`SELECT ${USER_COLS}, u.email FROM users u WHERE u.id = ?`).get(side === "org" ? p.to_user : p.from_user);
    if (other) {
      out[side === "org" ? "scholar" : "sender"] = publicUser(other);
      if (p.status === "accepted") out.room = dmRoom(p.from_user, p.to_user);
      if (side === "org" && p.status === "accepted" && other.work_email && other.show_email) out.scholar.contact = { work_email: other.work_email, verified: !!other.work_email_verified };
    }
    return out;
  }
  route("POST", "/api/org/proposals", async (req, res, ctx) => {
    limit(req, "proposal", 60, 3600e3);
    const o = requireActive(ctx);
    const b = await json(req);
    const to = q(`SELECT ${USER_COLS}, u.industry_open, u.industry_kinds FROM users u WHERE u.id = ? AND u.banned = 0`).get(+b.to || 0);
    if (!to || !to.industry_open || isOrg(to.id)) throw new HttpError(404, "expert_not_found");
    if (blockedSet(ctx.user.id).has(to.id)) throw new HttpError(404, "expert_not_found");
    const kind = COLLAB_KINDS.includes(b.kind) ? b.kind : null;
    if (!kind) throw new HttpError(400, "invalid_kind");
    const welcome = kindsOf(to);
    if (welcome.length && !welcome.includes(kind) && kind !== "other") throw new HttpError(400, "kind_not_welcome");
    const title = str(b.title, 160, "title"), body = str(b.body, 3000, "body"), budget = str(b.budget, 120, "budget");
    if (title.length < 4) throw new HttpError(400, "missing_title");
    if (body.length < 40) throw new HttpError(400, "body_too_short");
    screen([title, body, budget].join(" "));
    if (q("SELECT 1 FROM proposals WHERE org_id = ? AND to_user = ? AND status = 'pending'").get(o.id, to.id)) throw new HttpError(409, "proposal_pending");
    // Declined twice: no more proposals to this scholar.
    if (q("SELECT COUNT(*) n FROM proposals WHERE org_id = ? AND to_user = ? AND status = 'declined'").get(o.id, to.id).n >= 2) throw new HttpError(409, "declined_before");
    if (usedThisMonth(o) >= o.quota) throw new HttpError(429, "quota_reached");
    const r = q("INSERT INTO proposals (org_id, from_user, to_user, kind, title, body, budget, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(o.id, ctx.user.id, to.id, kind, title, body, budget, nowMs());
    nudge(to.id, { title: o.name, body: `${o.name} sent you a collaboration proposal: ${title.slice(0, 80)}`, data: { link: "#/collab" } });
    return { proposal: proposalOut(q("SELECT * FROM proposals WHERE id = ?").get(Number(r.lastInsertRowid)), "org") };
  }, true);
  route("GET", "/api/org/proposals", (req, res, ctx) => {
    const o = orgOf(ctx.user.id);
    if (!o) throw new HttpError(403, "not_an_organisation");
    return { proposals: q("SELECT * FROM proposals WHERE org_id = ? ORDER BY id DESC LIMIT 200").all(o.id).map((p) => proposalOut(p, "org")), org: orgOut(o, true) };
  }, true);
  route("POST", "/api/org/proposals/(\\d+)/withdraw", (req, res, ctx, m) => {
    const o = orgOf(ctx.user.id);
    const p = o && q("SELECT * FROM proposals WHERE id = ? AND org_id = ?").get(+m[1], o.id);
    if (!p) throw new HttpError(404, "not_found");
    if (p.status !== "pending") throw new HttpError(409, "already_answered");
    q("UPDATE proposals SET status = 'withdrawn', answered_at = ? WHERE id = ?").run(nowMs(), p.id);
    nudge(p.to_user);
    return { ok: true };
  }, true);

  route("GET", "/api/me/proposals", (req, res, ctx) => {
    const hidden = blockedSet(ctx.user.id);
    const rows = q("SELECT * FROM proposals WHERE to_user = ? AND status != 'withdrawn' ORDER BY status = 'pending' DESC, id DESC LIMIT 200").all(ctx.user.id).filter((p) => !hidden.has(p.from_user));
    q("UPDATE proposals SET seen_at = ? WHERE to_user = ? AND seen_at IS NULL").run(nowMs(), ctx.user.id);
    return { proposals: rows.map((p) => proposalOut(p, "scholar")) };
  }, true);
  route("POST", "/api/me/proposals/(\\d+)/(accept|decline)", async (req, res, ctx, m) => {
    const p = q("SELECT * FROM proposals WHERE id = ? AND to_user = ?").get(+m[1], ctx.user.id);
    if (!p) throw new HttpError(404, "not_found");
    if (p.status !== "pending") throw new HttpError(409, "already_answered");
    const b = await json(req);
    const reply = str(b.reply, 1000, "reply");
    screen(reply);
    const accept = m[2] === "accept";
    q("UPDATE proposals SET status = ?, reply = ?, answered_at = ? WHERE id = ?").run(accept ? "accepted" : "declined", reply, nowMs(), p.id);
    const o = q("SELECT name FROM orgs WHERE id = ?").get(p.org_id);
    let room = null;
    if (accept) {
      room = dmRoom(p.from_user, p.to_user);
      q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run(room, p.from_user);
      q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run(room, p.to_user);
      postMessage(room, ctx.user.id, reply || `I have accepted your proposal “${p.title.slice(0, 120)}”. Let us continue the conversation here.`);
    }
    nudge(p.from_user, { title: "Confeine", body: `${ctx.user.name} ${accept ? "accepted" : "declined"} your proposal “${p.title.slice(0, 80)}”`, data: { link: accept ? "#/messages/" + encodeURIComponent(room) : "#/org" } });
    nudge(ctx.user.id);
    return { status: accept ? "accepted" : "declined", room };
  }, true);

  /* ---------------- data center ---------------- */
  route("GET", "/api/admin/orgs", (req, res, ctx) => {
    requireAdmin(ctx);
    const rows = q(`SELECT o.*, u.email FROM orgs o JOIN users u ON u.id = o.user_id ORDER BY o.status = 'pending' DESC, o.id DESC LIMIT 300`).all();
    return { orgs: rows.map((o) => Object.assign(orgOut(o, true), { email: o.email, user_id: o.user_id,
      proposals: q("SELECT COUNT(*) n FROM proposals WHERE org_id = ?").get(o.id).n,
      accepted: q("SELECT COUNT(*) n FROM proposals WHERE org_id = ? AND status = 'accepted'").get(o.id).n })),
      experts: q("SELECT COUNT(*) n FROM users WHERE industry_open = 1 AND banned = 0").get().n };
  }, true);
  route("POST", "/api/admin/orgs/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const o = q("SELECT * FROM orgs WHERE id = ?").get(+m[1]);
    if (!o) throw new HttpError(404, "not_found");
    const b = await json(req);
    const status = ["pending", "verified", "rejected", "suspended"].includes(b.status) ? b.status : o.status;
    const paid = "paid_until" in b ? (b.paid_until ? (isDay(b.paid_until) ? b.paid_until : (() => { throw new HttpError(400, "invalid_date"); })()) : "") : o.paid_until;
    const quota = "quota" in b ? Math.max(0, Math.min(1000, parseInt(b.quota, 10) || 0)) : o.quota;
    const note = "note" in b ? str(b.note, 500, "note") : o.review_note;
    q("UPDATE orgs SET status = ?, paid_until = ?, quota = ?, review_note = ?, reviewed_at = ? WHERE id = ?").run(status, paid, quota, note, nowMs(), o.id);
    if (status !== o.status) nudge(o.user_id, { title: "Confeine", body: status === "verified" ? `${o.name} has been verified.` : status === "rejected" ? `Your organisation application needs changes.` : `Your organisation account status: ${status}.`, data: { link: "#/org" } });
    return { org: orgOut(q("SELECT * FROM orgs WHERE id = ?").get(o.id), true) };
  }, true);
  route("GET", "/api/admin/orgs/(\\d+)/licence", (req, res, ctx, m) => {
    requireAdmin(ctx);
    const o = q("SELECT * FROM orgs WHERE id = ?").get(+m[1]);
    if (!o || !o.licence_file) throw new HttpError(404, "not_found");
    const buf = fs.readFileSync(path.join(privDir, o.licence_file));
    res.writeHead(200, { "Content-Type": o.licence_mime, "Content-Length": buf.length, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
    res.end(buf);
  }, true);

  const pendingFor = (userId) => q("SELECT COUNT(*) n FROM proposals WHERE to_user = ? AND status = 'pending'").get(userId).n;
  function filesOfUser(userId) { const o = orgOf(userId); return o && o.licence_file ? [path.join(privDir, o.licence_file)] : []; }
  return { mayContact, isOrg, pendingFor, filesOfUser, orgOf, isActive };
}

module.exports = { install, COLLAB_KINDS };
