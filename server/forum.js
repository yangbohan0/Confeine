"use strict";
/*
 * Conference forum: each conference has topics for its talks and sessions (speaker, slides, paper)
 * and general topics. Under a topic, people post questions and comments, reply one level deep,
 * upvote and @mention each other. The speaker named on a talk counts only once they confirm it.
 *
 * What's new for someone (a reply, a mention, the speaker's answer, an invitation to be the
 * speaker) goes to forum_notes: it shows in Messages and on the badge, and the direct ones also go
 * to phones and the email digest. Plain activity in a followed topic is merged into one note per topic.
 *
 * Blocking hides the other person's topics and posts both ways, and stops mentions and notes between them.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const MAX_FILE = 30 * 1024 * 1024;
const FILE_TYPES = { pdf: "pdf", pptx: "zip", docx: "zip", ppt: "ole", doc: "ole", png: "img", jpg: "img", jpeg: "img", webp: "img" };
const FILE_KINDS = ["slides", "paper", "poster", "other"];
const NOTE_RANK = { activity: 0, reply: 1, answer: 2, mention: 3 };

function registerForum(d) {
  const { route, q, HttpError, str, url, screen, limit, json, readBody, conf, confCard, userById, publicUser, USER_COLS, blockedSet, nudge, dataDir } = d;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  const nowIso = () => iso(Date.now());
  const filesDir = path.join(dataDir, "uploads", "files");
  fs.mkdirSync(filesDir, { recursive: true });

  function topicRow(id) {
    const t = q("SELECT t.* FROM forum_topics t JOIN users u ON u.id = t.user_id WHERE t.id = ? AND u.banned = 0").get(+id || 0);
    if (!t) throw new HttpError(404, "topic_not_found");
    return t;
  }
  // A topic the viewer may see: its author isn't on the other side of a block.
  function visibleTopic(id, viewer) {
    const t = topicRow(id);
    if (viewer && blockedSet(viewer.id).has(t.user_id)) throw new HttpError(404, "topic_not_found");
    return t;
  }
  const isSpeaker = (t, user) => !!user && t.speaker_id === user.id && !!t.speaker_ok;
  const canManage = (t, user) => !!user && (t.user_id === user.id || isSpeaker(t, user) || user.is_admin);

  function speakerOut(t, viewer) {
    if (!t.speaker_id) return null;
    if (viewer && blockedSet(viewer.id).has(t.speaker_id)) return null;
    const u = q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ? AND u.banned = 0`).get(t.speaker_id);
    if (!u) return null;
    // Until the speaker confirms, only they and the topic's author know about the invitation.
    if (!t.speaker_ok && !(viewer && (viewer.id === t.user_id || viewer.id === t.speaker_id))) return null;
    return { user: publicUser(u), confirmed: !!t.speaker_ok };
  }
  function topicOut(t, viewer, full) {
    const hidden = blockedSet(viewer && viewer.id);
    const replies = q(`SELECT p.user_id FROM forum_posts p JOIN users u ON u.id = p.user_id WHERE p.topic_id = ? AND p.deleted = 0 AND u.banned = 0`).all(t.id)
      .filter((p) => !hidden.has(p.user_id)).length;
    const votes = q("SELECT COUNT(*) n FROM forum_votes WHERE kind = 'topic' AND target = ?").get(t.id).n;
    const out = {
      id: t.id, conf_id: t.conf_id, kind: t.kind, talk_id: t.talk_id || null, title: t.title, session: t.session, talk_date: t.talk_date,
      speaker: speakerOut(t, viewer), speaker_name: t.speaker_name, paper_url: t.paper_url,
      author: userById(t.user_id), created_at: t.created_at, edited_at: t.edited_at, last_at: iso(t.last_at),
      replies, votes, voted: !!viewer && !!q("SELECT 1 FROM forum_votes WHERE kind = 'topic' AND target = ? AND user_id = ?").get(t.id, viewer.id),
      files: q("SELECT COUNT(*) n FROM forum_files WHERE topic_id = ?").get(t.id).n,
      mine: !!viewer && viewer.id === t.user_id, can_manage: canManage(t, viewer),
    };
    if (full) out.body = t.body;
    else out.excerpt = t.body.length > 200 ? t.body.slice(0, 197) + "…" : t.body;
    return out;
  }

  /* ---------- notes: what's new for someone ---------- */
  function note(userId, kind, actor, t, postId) {
    if (userId === actor.id) return;
    if (blockedSet(userId).has(actor.id)) return;
    if (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(userId)) return;
    const at = Date.now();
    if (kind === "activity") {
      const had = q("SELECT id FROM forum_notes WHERE user_id = ? AND topic_id = ? AND kind = 'activity' AND read_at IS NULL").get(userId, t.id);
      if (had) { q("UPDATE forum_notes SET n = n + 1, actor_id = ?, post_id = ?, created_at = ? WHERE id = ?").run(actor.id, postId, at, had.id); nudge(userId); return; }
    }
    const r = q("INSERT INTO forum_notes (user_id, actor_id, topic_id, post_id, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(userId, actor.id, t.id, postId || null, kind, at);
    if (kind === "activity") { nudge(userId); return; }
    const c = confCard(t.conf_id), where = c ? c.acronym + " " + c.year : "";
    const title = t.title.length > 60 ? t.title.slice(0, 57) + "…" : t.title;
    const text = {
      mention: [`${actor.name} 在「${title}」中提及了您`, `${actor.name} mentioned you in “${title}”`],
      reply: [`${actor.name} 回复了您在「${title}」中的帖子`, `${actor.name} replied to you in “${title}”`],
      answer: [`报告人 ${actor.name} 回答了您在「${title}」中的提问`, `The speaker, ${actor.name}, answered your question in “${title}”`],
      speaker: [`${actor.name} 将您列为 ${where} 报告「${title}」的报告人，请确认`, `${actor.name} listed you as the speaker of “${title}” at ${where}. Please confirm.`],
      question: [`${actor.name} 在您的报告「${title}」下提出了问题`, `${actor.name} asked a question on your talk “${title}”`],
    }[kind === "reply" && !postId ? "question" : kind];
    const link = "#/topic/" + t.id;
    nudge(userId, { title: actor.name, body: text[1], zh: text[0], data: { link },
      email: { kind: "forum", actor: actor.id, ref: "fnote:" + Number(r.lastInsertRowid), link, zh: text[0], en: text[1] } });
  }
  // Notes of one person, newest first, without people on either side of a block.
  function notesOf(userId, max) {
    const hidden = blockedSet(userId);
    return q(`SELECT n.*, t.title, t.conf_id FROM forum_notes n JOIN forum_topics t ON t.id = n.topic_id JOIN users a ON a.id = n.actor_id
              WHERE n.user_id = ? AND a.banned = 0 ORDER BY n.read_at IS NOT NULL, n.created_at DESC LIMIT ?`).all(userId, max)
      .filter((n) => !hidden.has(n.actor_id));
  }
  function unreadCount(userId) {
    const hidden = blockedSet(userId);
    return q(`SELECT n.actor_id FROM forum_notes n JOIN users a ON a.id = n.actor_id WHERE n.user_id = ? AND n.read_at IS NULL AND a.banned = 0`).all(userId)
      .filter((n) => !hidden.has(n.actor_id)).length;
  }
  function markRead(userId, where, args) {
    const r = q(`UPDATE forum_notes SET read_at = ? WHERE user_id = ? AND read_at IS NULL${where}`).run(Date.now(), userId, ...args);
    if (r.changes) nudge(userId);
  }
  const follow = (topicId, userId) => q("INSERT OR IGNORE INTO forum_follows (topic_id, user_id) VALUES (?, ?)").run(topicId, userId);

  /* ---------- topics ---------- */
  function topicFields(b, t) {
    const out = {};
    if (!t || "title" in b) {
      out.title = str(b.title, 160, "title");
      if (out.title.length < 3) throw new HttpError(400, "missing_title");
    }
    if (!t || "body" in b) out.body = str(b.body, 5000, "body");
    const kind = t ? t.kind : b.kind;
    if (kind === "talk") {
      if (!t || "session" in b) out.session = str(b.session, 120, "session");
      if (!t || "speaker_name" in b) out.speaker_name = str(b.speaker_name, 120, "speaker_name");
      if (!t || "paper_url" in b) out.paper_url = url(b.paper_url, "paper_url");
      if (!t || "talk_date" in b) {
        out.talk_date = str(b.talk_date, 10, "talk_date");
        if (out.talk_date && !(/^\d{4}-\d{2}-\d{2}$/.test(out.talk_date) && new Date(out.talk_date + "T00:00:00Z").toISOString().slice(0, 10) === out.talk_date)) throw new HttpError(400, "invalid_talk_date");
      }
    }
    screen(out.title, out.body, out.session, out.speaker_name);
    return out;
  }
  // The speaker named by the topic's author: themselves (counts at once) or someone on Confeine (waits for them).
  function pickSpeaker(b, me) {
    if (b.speaker_me) return { id: me.id, ok: 1 };
    const id = +b.speaker_id || 0;
    if (!id) return { id: null, ok: 0 };
    if (id === me.id) return { id: me.id, ok: 1 };
    if (!q("SELECT 1 FROM users WHERE id = ? AND banned = 0").get(id)) throw new HttpError(404, "user_not_found");
    if (blockedSet(me.id).has(id)) throw new HttpError(403, "blocked");
    return { id, ok: 0 };
  }

  route("GET", "/api/conferences/([^/]+)/forum", (req, res, ctx, m, query) => {
    const id = decodeURIComponent(m[1]);
    conf(id);
    const hidden = blockedSet(ctx.user && ctx.user.id);
    const rows = q(`SELECT t.* FROM forum_topics t JOIN users u ON u.id = t.user_id WHERE t.conf_id = ? AND u.banned = 0`).all(id).filter((t) => !hidden.has(t.user_id));
    const counts = { talk: rows.filter((t) => t.kind === "talk").length, general: rows.filter((t) => t.kind === "general").length };
    const kind = query.get("kind") === "general" ? "general" : query.get("kind") === "talk" ? "talk" : null;
    const needle = String(query.get("q") || "").trim().toLowerCase().slice(0, 80);
    let topics = rows.filter((t) => (!kind || t.kind === kind) &&
      (!needle || [t.title, t.session, t.speaker_name, t.body].some((s) => s.toLowerCase().includes(needle)))).map((t) => topicOut(t, ctx.user));
    const sort = query.get("sort");
    if (sort === "top") topics.sort((a, b) => b.votes - a.votes || b.replies - a.replies || b.id - a.id);
    else if (sort === "new") topics.sort((a, b) => b.id - a.id);
    else if (sort === "program") topics.sort((a, b) => (a.talk_date || "9").localeCompare(b.talk_date || "9") || a.session.localeCompare(b.session) || a.id - b.id);
    else topics.sort((a, b) => b.last_at.localeCompare(a.last_at) || b.id - a.id);
    return { topics: topics.slice(0, 200), counts };
  });

  route("POST", "/api/conferences/([^/]+)/forum", async (req, res, ctx, m) => {
    limit(req, "topic", 20, 3600e3);
    const id = decodeURIComponent(m[1]);
    conf(id);
    const b = await json(req);
    if (b.kind !== "talk" && b.kind !== "general") throw new HttpError(400, "invalid_kind");
    const f = topicFields(b);
    const sp = b.kind === "talk" ? pickSpeaker(b, ctx.user) : { id: null, ok: 0 };
    const r = q(`INSERT INTO forum_topics (conf_id, user_id, kind, title, body, session, talk_date, speaker_id, speaker_ok, speaker_name, paper_url, last_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, ctx.user.id, b.kind, f.title, f.body, f.session || "", f.talk_date || "", sp.id, sp.ok, f.speaker_name || "", f.paper_url || "", Date.now());
    const t = topicRow(Number(r.lastInsertRowid));
    follow(t.id, ctx.user.id);
    if (sp.id && !sp.ok) note(sp.id, "speaker", ctx.user, t);
    return { topic: topicOut(t, ctx.user, true) };
  }, true);

  // The discussion of a talk in the conference programme: opened by the first person who wants to discuss it.
  route("POST", "/api/talks/(\\d+)/topic", (req, res, ctx, m) => {
    if (!q("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'talks'").get()) throw new HttpError(404, "talk_not_found");
    const talk = q("SELECT * FROM talks WHERE id = ?").get(+m[1]);
    if (!talk) throw new HttpError(404, "talk_not_found");
    const had = q("SELECT id FROM forum_topics WHERE talk_id = ?").get(talk.id);
    if (had) return { id: had.id };
    limit(req, "topic", 20, 3600e3);
    conf(talk.conf_id);
    const clip = (v, n) => String(v || "").trim().slice(0, n);
    const title = clip(talk.title, 160) || "Talk";
    const day = talk.starts_at ? new Date(+talk.starts_at).toISOString().slice(0, 10) : "";
    const r = q(`INSERT INTO forum_topics (conf_id, user_id, kind, title, body, session, talk_date, speaker_name, paper_url, talk_id, last_at)
                 VALUES (?, ?, 'talk', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(talk.conf_id, ctx.user.id, title, clip(talk.abstract, 5000), clip(talk.session, 120), day, clip(talk.speakers, 120),
        /^https?:\/\//.test(talk.link || "") ? clip(talk.link, 500) : "", talk.id, Date.now());
    follow(Number(r.lastInsertRowid), ctx.user.id);
    return { id: Number(r.lastInsertRowid) };
  }, true);

  route("GET", "/api/forum/topics/(\\d+)", (req, res, ctx, m, query) => {
    const t = visibleTopic(m[1], ctx.user);
    const viewer = ctx.user, hidden = blockedSet(viewer && viewer.id);
    const rows = q(`SELECT p.*, u.banned FROM forum_posts p JOIN users u ON u.id = p.user_id WHERE p.topic_id = ? ORDER BY p.id`).all(t.id)
      .filter((p) => !p.banned && !hidden.has(p.user_id));
    const ids = rows.map((p) => p.id);
    const votes = {}, mine = new Set();
    if (ids.length) {
      const marks = ids.map(() => "?").join(",");
      for (const v of q(`SELECT target, COUNT(*) n FROM forum_votes WHERE kind = 'post' AND target IN (${marks}) GROUP BY target`).all(...ids)) votes[v.target] = v.n;
      if (viewer) for (const v of q(`SELECT target FROM forum_votes WHERE kind = 'post' AND user_id = ? AND target IN (${marks})`).all(viewer.id, ...ids)) mine.add(v.target);
    }
    const users = new Map();
    const user = (id) => { if (!users.has(id)) users.set(id, userById(id)); return users.get(id); };
    const postOut = (p) => ({
      id: p.id, parent_id: p.parent_id, deleted: !!p.deleted, body: p.deleted ? "" : p.body,
      user: p.deleted ? null : user(p.user_id), created_at: p.created_at, edited_at: p.edited_at,
      votes: votes[p.id] || 0, voted: mine.has(p.id), mine: !!viewer && viewer.id === p.user_id && !p.deleted,
      role: p.deleted ? null : isSpeaker(t, { id: p.user_id }) ? "speaker" : p.user_id === t.user_id ? "author" : null,
      mentions: p.deleted ? [] : JSON.parse(p.mentions || "[]").filter((id) => !hidden.has(id)).map((id) => user(id)).filter(Boolean).map((u) => ({ id: u.id, name: u.name })),
    });
    const tops = [], byId = new Map();
    for (const p of rows) if (!p.parent_id) { const o = Object.assign(postOut(p), { replies: [] }); tops.push(o); byId.set(p.id, o); }
    for (const p of rows) {
      if (!p.parent_id) continue;
      let parent = byId.get(p.parent_id);
      // The post this answers is gone (its author left Confeine or is blocked): keep the reply under a placeholder.
      if (!parent) { parent = { id: p.parent_id, parent_id: null, deleted: true, body: "", user: null, created_at: p.created_at, votes: 0, voted: false, mine: false, role: null, mentions: [], replies: [] }; byId.set(p.parent_id, parent); tops.push(parent); }
      parent.replies.push(postOut(p));
    }
    // Drop deleted posts nobody answered.
    const posts = tops.filter((p) => !p.deleted || p.replies.length);
    const sort = query.get("sort");
    if (sort === "new") posts.sort((a, b) => b.id - a.id);
    else if (sort === "old") posts.sort((a, b) => a.id - b.id);
    else posts.sort((a, b) => b.votes - a.votes || (b.role === "speaker") - (a.role === "speaker") || a.id - b.id);
    const files = q(`SELECT f.* FROM forum_files f WHERE f.topic_id = ? ORDER BY f.id`).all(t.id).map((f) => ({
      id: f.id, kind: f.kind, name: f.name, size: f.size, url: f.file, created_at: f.created_at, user: user(f.user_id),
      can_delete: !!viewer && (viewer.id === f.user_id || canManage(t, viewer)),
    }));
    let following = false;
    if (viewer) {
      following = !!q("SELECT 1 FROM forum_follows WHERE topic_id = ? AND user_id = ? AND following = 1").get(t.id, viewer.id);
      markRead(viewer.id, " AND topic_id = ? AND kind != 'speaker'", [t.id]);
    }
    return { topic: topicOut(t, viewer, true), conf: confCard(t.conf_id), posts, files, following };
  });

  route("PUT", "/api/forum/topics/(\\d+)", async (req, res, ctx, m) => {
    const t = visibleTopic(m[1], ctx.user);
    if (!canManage(t, ctx.user)) throw new HttpError(403, "not_yours");
    const b = await json(req);
    const f = topicFields(b, t);
    // Only the author changes who the speaker is.
    let invite = null;
    if (t.kind === "talk" && ("speaker_id" in b || "speaker_me" in b) && t.user_id === ctx.user.id) {
      const sp = pickSpeaker(b, ctx.user);
      if (sp.id !== t.speaker_id) { f.speaker_id = sp.id; f.speaker_ok = sp.ok; if (sp.id && !sp.ok) invite = sp.id; }
    }
    const cols = Object.keys(f);
    if (cols.length) q(`UPDATE forum_topics SET ${cols.map((c) => c + " = ?").join(", ")}, edited_at = ? WHERE id = ?`).run(...cols.map((c) => f[c]), nowIso(), t.id);
    const nt = topicRow(t.id);
    if (invite) note(invite, "speaker", ctx.user, nt);
    return { topic: topicOut(nt, ctx.user, true) };
  }, true);

  route("DELETE", "/api/forum/topics/(\\d+)", (req, res, ctx, m) => {
    const t = topicRow(m[1]);
    if (t.user_id !== ctx.user.id && !ctx.user.is_admin) throw new HttpError(403, "not_yours");
    // Others' questions and answers stay unless an admin removes the topic.
    if (!ctx.user.is_admin && q("SELECT 1 FROM forum_posts WHERE topic_id = ? AND user_id != ? AND deleted = 0").get(t.id, ctx.user.id)) throw new HttpError(409, "topic_has_replies");
    removeTopic(t.id);
    return { deleted: true };
  }, true);
  function removeTopic(id) {
    const files = q("SELECT file FROM forum_files WHERE topic_id = ?").all(id);
    q("DELETE FROM forum_votes WHERE kind = 'post' AND target IN (SELECT id FROM forum_posts WHERE topic_id = ?)").run(id);
    q("DELETE FROM forum_votes WHERE kind = 'topic' AND target = ?").run(id);
    q("DELETE FROM forum_topics WHERE id = ?").run(id); // cascades to posts, files, follows and notes
    for (const f of files) fs.rm(path.join(dataDir, f.file), () => {});
  }

  // The person named as a talk's speaker says yes (badge, can add slides) or no.
  route("POST", "/api/forum/topics/(\\d+)/speaker", async (req, res, ctx, m) => {
    const t = visibleTopic(m[1], ctx.user);
    if (t.speaker_id !== ctx.user.id) throw new HttpError(403, "not_yours");
    const b = await json(req);
    if (b.accept) q("UPDATE forum_topics SET speaker_ok = 1 WHERE id = ?").run(t.id);
    else q("UPDATE forum_topics SET speaker_id = NULL, speaker_ok = 0 WHERE id = ?").run(t.id);
    if (b.accept) follow(t.id, ctx.user.id);
    markRead(ctx.user.id, " AND topic_id = ? AND kind = 'speaker'", [t.id]);
    return { topic: topicOut(topicRow(t.id), ctx.user, true) };
  }, true);

  route("POST", "/api/forum/topics/(\\d+)/follow", async (req, res, ctx, m) => {
    const t = visibleTopic(m[1], ctx.user);
    const on = (await json(req)).on ? 1 : 0;
    q(`INSERT INTO forum_follows (topic_id, user_id, following) VALUES (?, ?, ?) ON CONFLICT(topic_id, user_id) DO UPDATE SET following = excluded.following`).run(t.id, ctx.user.id, on);
    return { following: !!on };
  }, true);

  /* ---------- votes ---------- */
  route("POST", "/api/forum/(topics|posts)/(\\d+)/vote", async (req, res, ctx, m) => {
    limit(req, "vote", 300, 3600e3);
    const kind = m[1] === "topics" ? "topic" : "post";
    let owner;
    if (kind === "topic") owner = visibleTopic(m[2], ctx.user).user_id;
    else {
      const p = q("SELECT * FROM forum_posts WHERE id = ? AND deleted = 0").get(+m[2]);
      if (!p) throw new HttpError(404, "post_not_found");
      visibleTopic(p.topic_id, ctx.user);
      if (blockedSet(ctx.user.id).has(p.user_id)) throw new HttpError(404, "post_not_found");
      owner = p.user_id;
    }
    if (owner === ctx.user.id) throw new HttpError(400, "own_post");
    const on = !!(await json(req)).on;
    if (on) q("INSERT OR IGNORE INTO forum_votes (kind, target, user_id) VALUES (?, ?, ?)").run(kind, +m[2], ctx.user.id);
    else q("DELETE FROM forum_votes WHERE kind = ? AND target = ? AND user_id = ?").run(kind, +m[2], ctx.user.id);
    return { voted: on, votes: q("SELECT COUNT(*) n FROM forum_votes WHERE kind = ? AND target = ?").get(kind, +m[2]).n };
  }, true);

  /* ---------- posts ---------- */
  // @mentions: people the client picked; each must be on Confeine, not blocked, and still named in the text.
  function checkMentions(list, body, me) {
    if (!Array.isArray(list)) return [];
    const hidden = blockedSet(me.id), out = [];
    for (const raw of list.slice(0, 10)) {
      const id = +raw || 0;
      if (!id || id === me.id || hidden.has(id) || out.includes(id)) continue;
      const u = q("SELECT name FROM users WHERE id = ? AND banned = 0").get(id);
      if (u && body.includes("@" + u.name)) out.push(id);
    }
    return out;
  }

  route("POST", "/api/forum/topics/(\\d+)/posts", async (req, res, ctx, m) => {
    limit(req, "post", 60, 3600e3);
    const t = visibleTopic(m[1], ctx.user);
    const b = await json(req);
    const body = str(b.body, 5000, "body");
    if (!body) throw new HttpError(400, "empty_message");
    screen(body);
    let parent = null;
    if (b.parent_id) {
      parent = q("SELECT * FROM forum_posts WHERE id = ? AND topic_id = ?").get(+b.parent_id, t.id);
      if (!parent || parent.deleted || blockedSet(ctx.user.id).has(parent.user_id)) throw new HttpError(404, "post_not_found");
      if (parent.parent_id) parent = q("SELECT * FROM forum_posts WHERE id = ?").get(parent.parent_id) || parent; // replies stay one level deep
    }
    const mentions = checkMentions(b.mentions, body, ctx.user);
    const r = q("INSERT INTO forum_posts (topic_id, user_id, parent_id, body, mentions) VALUES (?, ?, ?, ?, ?)")
      .run(t.id, ctx.user.id, parent ? parent.id : null, body, JSON.stringify(mentions));
    const postId = Number(r.lastInsertRowid);
    q("UPDATE forum_topics SET last_at = ? WHERE id = ?").run(Date.now(), t.id);
    follow(t.id, ctx.user.id);

    // Who hears about it, and how: a mention beats the speaker's answer, which beats a reply, which beats plain activity.
    const tell = new Map();
    const want = (uid, kind) => { if (uid && uid !== ctx.user.id && (!tell.has(uid) || NOTE_RANK[kind] > NOTE_RANK[tell.get(uid)])) tell.set(uid, kind); };
    const followers = new Set(q("SELECT user_id FROM forum_follows WHERE topic_id = ? AND following = 1").all(t.id).map((x) => x.user_id));
    for (const uid of followers) want(uid, "activity");
    if (parent) {
      const replier = isSpeaker(t, ctx.user) ? "answer" : "reply";
      want(parent.user_id, replier);
      // Others in this conversation (who still follow the topic) see it as activity.
    } else {
      // A new question on a talk goes straight to its author and speaker, if they still follow it.
      for (const uid of [t.user_id, t.speaker_ok ? t.speaker_id : null]) if (uid && followers.has(uid)) want(uid, "reply");
    }
    for (const uid of mentions) want(uid, "mention");
    for (const [uid, kind] of tell) note(uid, kind, ctx.user, t, kind === "reply" && !parent ? null : postId);
    return { id: postId };
  }, true);

  route("PUT", "/api/forum/posts/(\\d+)", async (req, res, ctx, m) => {
    const p = q("SELECT * FROM forum_posts WHERE id = ? AND user_id = ? AND deleted = 0").get(+m[1], ctx.user.id);
    if (!p) throw new HttpError(404, "post_not_found");
    const b = await json(req);
    const body = str(b.body, 5000, "body");
    if (!body) throw new HttpError(400, "empty_message");
    screen(body);
    // Mentions added in an edit are linked but don't notify anyone.
    const keep = JSON.parse(p.mentions || "[]").concat(Array.isArray(b.mentions) ? b.mentions : []);
    q("UPDATE forum_posts SET body = ?, mentions = ?, edited_at = ? WHERE id = ?").run(body, JSON.stringify(checkMentions(keep, body, ctx.user)), nowIso(), p.id);
    return { ok: true };
  }, true);

  route("DELETE", "/api/forum/posts/(\\d+)", (req, res, ctx, m) => {
    const p = q("SELECT * FROM forum_posts WHERE id = ?").get(+m[1]);
    if (!p || (p.user_id !== ctx.user.id && !ctx.user.is_admin)) throw new HttpError(404, "post_not_found");
    removePost(p.id);
    return { deleted: true };
  }, true);
  // A post with replies leaves a "deleted" placeholder so the conversation still reads; one without goes entirely.
  function removePost(id) {
    q("DELETE FROM forum_votes WHERE kind = 'post' AND target = ?").run(id);
    q("DELETE FROM forum_notes WHERE post_id = ?").run(id);
    if (q("SELECT 1 FROM forum_posts WHERE parent_id = ?").get(id)) q("UPDATE forum_posts SET deleted = 1, body = '', mentions = '[]' WHERE id = ?").run(id);
    else q("DELETE FROM forum_posts WHERE id = ?").run(id);
  }

  // People to @mention in a topic: who has taken part, then who follows the conference.
  route("GET", "/api/forum/topics/(\\d+)/people", (req, res, ctx, m, query) => {
    const t = visibleTopic(m[1], ctx.user);
    const hidden = blockedSet(ctx.user.id);
    const needle = String(query.get("q") || "").trim().toLowerCase().slice(0, 60);
    const rows = q(`SELECT ${USER_COLS} FROM users u WHERE u.banned = 0 AND u.id != ? AND (
                      u.id IN (SELECT user_id FROM forum_posts WHERE topic_id = ? AND deleted = 0) OR u.id = ? OR (u.id = ? AND ?)
                      OR u.id IN (SELECT user_id FROM attendance WHERE conf_id = ?))
                    ORDER BY (u.id IN (SELECT user_id FROM forum_posts WHERE topic_id = ?)) DESC, u.citations DESC LIMIT 400`)
      .all(ctx.user.id, t.id, t.user_id, t.speaker_id || 0, t.speaker_ok, t.conf_id, t.id);
    return { people: rows.filter((u) => !hidden.has(u.id) && (!needle || u.name.toLowerCase().includes(needle))).slice(0, 8).map(publicUser) };
  }, true);

  /* ---------- files: slides, papers, posters ---------- */
  function fileExt(buf, name) {
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1];
    const want = ext && FILE_TYPES[ext.toLowerCase()];
    if (!want) return null;
    const sig = buf.subarray(0, 8);
    const ok = want === "pdf" ? sig.toString("ascii", 0, 5) === "%PDF-"
      : want === "zip" ? sig[0] === 0x50 && sig[1] === 0x4b && sig[2] === 0x03 && sig[3] === 0x04
      : want === "ole" ? sig.toString("hex") === "d0cf11e0a1b11ae1"
      : (sig[0] === 0x89 && sig.toString("ascii", 1, 4) === "PNG") || (sig[0] === 0xff && sig[1] === 0xd8) || (sig.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP");
    return ok ? ext.toLowerCase().replace("jpeg", "jpg") : null;
  }
  route("POST", "/api/forum/topics/(\\d+)/files", async (req, res, ctx, m, query) => {
    limit(req, "upload", 30, 3600e3);
    const t = visibleTopic(m[1], ctx.user);
    if (!canManage(t, ctx.user)) throw new HttpError(403, "not_yours");
    if (q("SELECT COUNT(*) n FROM forum_files WHERE topic_id = ?").get(t.id).n >= 10) throw new HttpError(409, "too_many_files");
    const name = str(query.get("name"), 160, "name").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
    const kind = FILE_KINDS.includes(query.get("kind")) ? query.get("kind") : "slides";
    const buf = await readBody(req, MAX_FILE);
    const ext = fileExt(buf, name);
    if (!ext) throw new HttpError(400, "unsupported_file");
    screen(name);
    const file = "/uploads/files/" + crypto.randomBytes(12).toString("hex") + "." + ext;
    fs.writeFileSync(path.join(dataDir, file), buf);
    const r = q("INSERT INTO forum_files (topic_id, user_id, kind, name, file, size) VALUES (?, ?, ?, ?, ?, ?)").run(t.id, ctx.user.id, kind, name || "file." + ext, file, buf.length);
    q("UPDATE forum_topics SET last_at = ? WHERE id = ?").run(Date.now(), t.id);
    return { id: Number(r.lastInsertRowid), url: file };
  }, true);
  route("DELETE", "/api/forum/files/(\\d+)", (req, res, ctx, m) => {
    const f = q("SELECT * FROM forum_files WHERE id = ?").get(+m[1]);
    if (!f) throw new HttpError(404, "file_not_found");
    if (f.user_id !== ctx.user.id && !canManage(topicRow(f.topic_id), ctx.user)) throw new HttpError(403, "not_yours");
    q("DELETE FROM forum_files WHERE id = ?").run(f.id);
    fs.rm(path.join(dataDir, f.file), () => {});
    return { ok: true };
  }, true);

  /* ---------- notes in Messages ---------- */
  route("GET", "/api/forum/notes", (req, res, ctx) => {
    const notes = notesOf(ctx.user.id, 30).map((n) => ({
      id: n.id, kind: n.kind, n: n.n, actor: userById(n.actor_id), topic: { id: n.topic_id, title: n.title, conf: confCard(n.conf_id) },
      post_id: n.post_id, created_at: iso(n.created_at), read: !!n.read_at,
      // An invitation to be a talk's speaker stays until it's answered.
      waiting: n.kind === "speaker" && !!q("SELECT 1 FROM forum_topics WHERE id = ? AND speaker_id = ? AND speaker_ok = 0").get(n.topic_id, ctx.user.id),
    }));
    return { notes, unread: unreadCount(ctx.user.id) };
  }, true);
  route("POST", "/api/forum/notes/read", async (req, res, ctx) => {
    const b = await json(req);
    if (Array.isArray(b.ids)) { const ids = b.ids.map(Number).filter(Boolean).slice(0, 100); if (ids.length) markRead(ctx.user.id, ` AND id IN (${ids.map(() => "?").join(",")})`, ids); }
    else markRead(ctx.user.id, " AND kind != 'speaker'", []);
    return { unread: unreadCount(ctx.user.id) };
  }, true);

  /* ---------- reports and account deletion ---------- */
  function reportSnapshot(kind, target, viewer) {
    if (kind === "topic") {
      const t = visibleTopic(target, viewer);
      return { title: t.title, body: t.body, conf_id: t.conf_id, topic_id: t.id, user_id: t.user_id };
    }
    const p = q("SELECT * FROM forum_posts WHERE id = ? AND deleted = 0").get(+target || 0);
    if (!p) throw new HttpError(404, "not_found");
    const t = visibleTopic(p.topic_id, viewer);
    return { body: p.body, title: t.title, conf_id: t.conf_id, topic_id: t.id, user_id: p.user_id };
  }
  function adminRemove(kind, target) {
    if (kind === "topic") removeTopic(+target);
    else if (kind === "post") removePost(+target);
  }
  // Files on disk that go with an account: its uploads and the files on its topics.
  function filesOfUser(userId) {
    return q("SELECT file FROM forum_files WHERE user_id = ? OR topic_id IN (SELECT id FROM forum_topics WHERE user_id = ?)").all(userId, userId).map((f) => f.file);
  }

  return { unreadCount, reportSnapshot, adminRemove, filesOfUser };
}

module.exports = { registerForum };
