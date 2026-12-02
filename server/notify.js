"use strict";
/*
 * Email reminders for things that wait on someone: a conference invitation, a friend request,
 * a relation to confirm (including "this is me" claims in a family tree), a photo tag, and in the
 * conference forum: a mention, a reply to my post, a speaker's answer or an invitation to be a talk's speaker.
 *
 * Nothing is sent at once. Reminders go into email_queue and a timer sends them in one digest:
 *   - a reminder waits EMAIL_DELAY_MINUTES (default 15) so people who are on the site handle it there;
 *   - each person gets at most one email every EMAIL_GAP_HOURS (default 6), the rest wait for the next one;
 *   - before sending, every reminder is checked again: if it was answered, withdrawn, or the two
 *     people blocked each other, it is dropped (and if nothing is left, no email goes out).
 * Each kind can be switched off in settings or with the unsubscribe link in every email.
 * Deadline reminders (server/deadlines.js) ride the same digests; their refs are checked by `isPending`.
 */
const crypto = require("node:crypto");

const KINDS = ["invite", "friend", "relation", "photo", "deadline", "newconf", "forum", "meet"];
const COLUMN = { invite: "email_invite", friend: "email_friend", relation: "email_relation", photo: "email_photo", deadline: "email_deadline", newconf: "email_newconf", forum: "email_forum", meet: "email_meet" };
const KIND_NAME = {
  invite: ["参会邀请", "conference invitations"], friend: ["好友请求", "friend requests"],
  relation: ["关系确认", "relationship confirmations"], photo: ["照片标记", "photo tags"],
  deadline: ["投稿截止提醒", "deadline reminders"], newconf: ["订阅方向的新会议", "new conferences in your fields"],
  forum: ["论坛回复和提及", "forum replies and mentions"],
  meet: ["会场约见", "meeting requests at conferences"],
};
const MAX_ITEMS = 10;

function createNotifier({ db, mailer, publicUrl, delayMs, gapMs, isPending, log = console }) {
  const q = (sql) => db.prepare(sql);
  const base = String(publicUrl || "http://localhost:3000").replace(/\/+$/, "");
  const delay = delayMs ?? (parseFloat(process.env.EMAIL_DELAY_MINUTES) >= 0 ? parseFloat(process.env.EMAIL_DELAY_MINUTES) : 15) * 60e3;
  const gap = gapMs ?? (parseFloat(process.env.EMAIL_GAP_HOURS) >= 0 ? parseFloat(process.env.EMAIL_GAP_HOURS) : 6) * 3600e3;
  const enabled = () => mailer.configured();

  // note: { kind, actor, ref: "invite:12" | "friend:5" | "relation:5" | "claim:9" | "tag:33" | "fnote:7", zh, en, link }
  function enqueue(userId, note) {
    if (!enabled() || !note || !KINDS.includes(note.kind)) return;
    const u = q(`SELECT ${COLUMN[note.kind]} AS want, is_demo, banned FROM users WHERE id = ?`).get(userId);
    if (!u || !u.want || u.is_demo || u.banned) return;
    if (q("SELECT 1 FROM email_queue WHERE user_id = ? AND ref = ? AND sent_at IS NULL").get(userId, note.ref)) return;
    q("INSERT INTO email_queue (user_id, kind, actor_id, ref, zh, en, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(userId, note.kind, note.actor, note.ref, note.zh, note.en, note.link || "#/messages", Date.now());
  }

  // Is this reminder still waiting on the person?
  function stillPending(item) {
    const [type, rawId] = item.ref.split(":"), id = +rawId, me = item.user_id, other = item.actor_id;
    if (type === "deadline" || type === "digest" || type === "newconf") return isPending ? !!isPending(item) : false;
    if (q("SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?)").get(me, other, other, me)) return false;
    if (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(other)) return false;
    const [a, b] = me < other ? [me, other] : [other, me];
    switch (type) {
      case "invite": return !!q("SELECT 1 FROM invites WHERE id = ? AND to_user = ? AND status = 'pending'").get(id, me);
      case "friend": return !!q("SELECT 1 FROM friends WHERE a = ? AND b = ? AND status = 'pending' AND requested_by = ?").get(a, b, other);
      case "relation": return !!q("SELECT 1 FROM friends WHERE a = ? AND b = ? AND status = 'accepted' AND relation != '' AND relation_ok = 0 AND relation_by = ?").get(a, b, other);
      case "claim": return !!q("SELECT 1 FROM placeholders WHERE id = ? AND created_by = ? AND claimed_by = ?").get(id, me, other);
      case "meet": return !!q("SELECT 1 FROM meetings WHERE id = ? AND to_user = ? AND from_user = ? AND status = 'pending'").get(id, me, other);
      case "tag": return !!q("SELECT 1 FROM photo_tags WHERE photo_id = ? AND user_id = ? AND status = 'pending'").get(id, me);
      case "fnote": return !!q("SELECT 1 FROM forum_notes WHERE id = ? AND user_id = ? AND read_at IS NULL").get(id, me);
      default: return false;
    }
  }

  function tokenFor(userId) {
    let t = q("SELECT email_token FROM users WHERE id = ?").get(userId).email_token;
    if (!t) { t = crypto.randomBytes(18).toString("base64url"); q("UPDATE users SET email_token = ? WHERE id = ?").run(t, userId); }
    return t;
  }
  const unsubUrl = (userId, kind) => `${base}/api/email/unsubscribe?u=${userId}&t=${tokenFor(userId)}&k=${kind}`;

  // English by default; people who use the site in Chinese get Chinese first with the English underneath.
  function compose(user, items) {
    const kinds = [...new Set(items.map((i) => i.kind))];
    const shown = items.slice(0, MAX_ITEMS), more = items.length - shown.length;
    const zh = user.lang === "zh";
    const onlyDeadlines = kinds.every((k) => k === "deadline");
    const subjectEn = items.length === 1 ? items[0].en : onlyDeadlines ? `${items.length} deadline reminders` : `You have ${items.length} pending notifications`;
    const subjectZh = items.length === 1 ? items[0].zh : onlyDeadlines ? `${items.length} 个投稿截止提醒` : `您有 ${items.length} 条待处理的提醒`;
    const subject = zh ? `Confeine：${subjectZh} / ${subjectEn}` : `Confeine: ${subjectEn}`;
    const link = (i) => `${base}/${i.link.replace(/^\/+/, "")}`;
    const where = onlyDeadlines ? `${base}/#/deadlines` : `${base}/#/messages`;
    const intro = kinds.every((k) => k === "deadline" || k === "newconf") ? ["会议和投稿提醒：", "Conference and deadline reminders:"]
      : kinds.includes("deadline") || kinds.includes("newconf") ? ["以下事项需要您留意：", "The following items need your attention:"]
      : ["以下事项待您处理：", "The following items are waiting for you:"];
    const enPart = [`Dear ${user.name},`, "", intro[1], "", shown.map((i) => `• ${i.en}\n  ${link(i)}`).join("\n\n"),
      more > 0 ? `\n… and ${more} more` : null, "", `Open Confeine: ${where}`];
    const zhPart = [`${user.name}，您好：`, "", intro[0], "", shown.map((i) => `• ${i.zh}\n  ${i.en}\n  ${link(i)}`).join("\n\n"),
      more > 0 ? `\n……还有 ${more} 条 / and ${more} more` : null, "", `打开 Confeine 处理：${where}`];
    const foot = zh ? [
      "不想收到这类邮件？/ Do not want these emails?",
      ...kinds.map((k) => `${KIND_NAME[k][0]} / ${KIND_NAME[k][1]}: ${unsubUrl(user.id, k)}`),
      `全部退订 / Unsubscribe from all: ${unsubUrl(user.id, "all")}`,
      `邮件设置 / Email settings: ${base}/#/me`,
    ] : [
      "To stop these emails:",
      ...kinds.map((k) => `${KIND_NAME[k][1].replace(/^./, (c) => c.toUpperCase())}: ${unsubUrl(user.id, k)}`),
      `All reminders: ${unsubUrl(user.id, "all")}`,
      `Email settings: ${base}/#/me`,
    ];
    const text = (zh ? zhPart : enPart).concat(["", "—"], foot).filter((x) => x !== null).join("\n");
    const one = kinds.length === 1 ? kinds[0] : "all";
    return { to: user.email, subject, text, headers: {
      "List-Unsubscribe": `<${unsubUrl(user.id, one)}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click", "Auto-Submitted": "auto-generated",
    } };
  }

  let running = false;
  async function flush(nowMs = Date.now()) {
    if (running || !enabled()) return { sent: 0 };
    running = true;
    let sent = 0;
    try {
      const due = q(`SELECT user_id FROM email_queue WHERE sent_at IS NULL GROUP BY user_id HAVING MIN(created_at) <= ?`).all(nowMs - delay);
      for (const { user_id } of due) {
        const user = q(`SELECT id, name, email, lang, last_email_at, is_demo, banned, ${Object.values(COLUMN).join(", ")} FROM users WHERE id = ?`).get(user_id);
        if (!user) continue;
        if (user.last_email_at > nowMs - gap) continue; // emailed recently: these wait for the next digest
        const items = q("SELECT * FROM email_queue WHERE user_id = ? AND sent_at IS NULL ORDER BY id").all(user_id);
        const keep = user.is_demo || user.banned ? [] : items.filter((i) => user[COLUMN[i.kind]] && stillPending(i));
        const mark = q("UPDATE email_queue SET sent_at = ? WHERE id = ?");
        if (!keep.length) { for (const i of items) mark.run(nowMs, i.id); continue; }
        try {
          await mailer.sendMail(compose(user, keep));
        } catch (e) { log.error("[notify] mail to user " + user_id + " failed:", e.message); continue; } // retried on the next run
        for (const i of items) mark.run(nowMs, i.id);
        q("UPDATE users SET last_email_at = ? WHERE id = ?").run(nowMs, user_id);
        sent++;
      }
      q("DELETE FROM email_queue WHERE sent_at IS NOT NULL AND sent_at < ?").run(nowMs - 30 * 864e5);
    } finally { running = false; }
    return { sent };
  }

  function start(everyMs = 5 * 60e3) {
    if (!enabled()) return null;
    return setInterval(() => flush().catch((e) => log.error("[notify]", e)), everyMs).unref();
  }

  // Unsubscribe link: u = user id, t = that user's email token, k = a kind or "all".
  function unsubscribe(userId, token, kind) {
    const u = q("SELECT id, email_token FROM users WHERE id = ?").get(+userId || 0);
    if (!u || !u.email_token || !token || !crypto.timingSafeEqual(Buffer.from(sha(u.email_token)), Buffer.from(sha(String(token))))) return null;
    const cols = kind === "all" ? Object.values(COLUMN) : COLUMN[kind] ? [COLUMN[kind]] : null;
    if (!cols) return null;
    q(`UPDATE users SET ${cols.map((c) => c + " = 0").join(", ")} WHERE id = ?`).run(u.id);
    q(`DELETE FROM email_queue WHERE user_id = ? AND sent_at IS NULL${kind === "all" ? "" : " AND kind = ?"}`).run(...(kind === "all" ? [u.id] : [u.id, kind]));
    return kind === "all" ? KINDS : [kind];
  }
  const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

  return { enqueue, flush, start, unsubscribe, compose, stillPending, enabled };
}

module.exports = { createNotifier, KINDS, COLUMN, KIND_NAME };
