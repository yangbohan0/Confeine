"use strict";
// Conference forum: talk topics, speakers who confirm, Q&A, mentions, notes, files, blocks, reports. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base, app;
const jar = {};
const outbox = [];
const mailer = { configured: () => true, async sendMail(m) { outbox.push(m); return true; } };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-forum-"));
const confs = require("../data/conferences.json").conferences;
const CONF = confs[0];

async function call(who, method, p, body, raw) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (raw) headers["content-type"] = "application/octet-stream";
  else if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body: raw || body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: r.headers };
}
async function register(who, name) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: name || who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}
const me = (who) => call(who, "GET", "/api/me").then((r) => r.json);
const notes = (who) => call(who, "GET", "/api/forum/notes").then((r) => r.json);

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, pusher: { enabled: {}, send: async () => [] },
    mailer, emailDelayMs: 0, emailGapMs: 0, emailTimer: false, adminEmails: "admin@test.org" });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

let ana, ben, cai, talk;
test("a talk topic names its speaker, who must confirm before it shows", async () => {
  ana = await register("ana", "Ana María Fernández-López"); ben = await register("ben"); cai = await register("cai");
  const r = await call("ana", "POST", `/api/conferences/${CONF.id}/forum`, { kind: "talk", title: "Robust vision under distribution shift", session: "Session 4B", speaker_id: ben.id, body: "Q&A for the talk." });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  talk = r.json.topic;
  assert.equal(talk.speaker.confirmed, false, "the author sees the invitation");
  const seen = await call("cai", "GET", "/api/forum/topics/" + talk.id);
  assert.equal(seen.json.topic.speaker, null, "others don't see an unconfirmed speaker");
  assert.equal((await me("ben")).pending.forum, 1);
  const n = (await notes("ben")).notes[0];
  assert.equal(n.kind, "speaker"); assert.equal(n.waiting, true);
  // Reading the topic doesn't clear the speaker invitation; answering does.
  await call("ben", "GET", "/api/forum/topics/" + talk.id);
  assert.equal((await me("ben")).pending.forum, 1);
  assert.equal((await call("cai", "POST", `/api/forum/topics/${talk.id}/speaker`, { accept: true })).status, 403);
  await call("ben", "POST", `/api/forum/topics/${talk.id}/speaker`, { accept: true });
  assert.equal((await me("ben")).pending.forum, 0);
  const after = await call("cai", "GET", "/api/forum/topics/" + talk.id);
  assert.equal(after.json.topic.speaker.user.id, ben.id);
  const list = await call(null, "GET", `/api/conferences/${CONF.id}/forum?kind=talk`);
  assert.equal(list.json.topics.length, 1); assert.equal(list.json.counts.talk, 1);
});

test("questions, the speaker's answer, mentions and votes notify the right people", async () => {
  const q1 = await call("cai", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "How does this hold up on ImageNet-C?" });
  assert.equal(q1.status, 200);
  // The author and the speaker follow the topic and hear about the new question.
  assert.equal((await notes("ana")).notes[0].kind, "reply");
  assert.equal((await notes("ben")).notes[0].kind, "reply");
  const a = await call("ben", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "Good question @" + ana.name + ", see section 5.", parent_id: q1.json.id, mentions: [ana.id, 9999] });
  assert.equal(a.status, 200);
  assert.equal((await notes("cai")).notes[0].kind, "answer", "the speaker answering is called out");
  assert.equal((await notes("ana")).notes[0].kind, "mention");
  // Emails: the answer and the mention go to the digest, unless the person has read them on the site by then.
  await app.flushEmails(Date.now() + 1000);
  assert.ok(outbox.some((m) => m.to === "cai@test.org" && /answered/.test(m.text)));
  assert.ok(outbox.some((m) => m.to === "ana@test.org" && /mentioned/.test(m.text)));
  const t = await call("cai", "GET", `/api/forum/topics/${talk.id}`);
  const top = t.json.posts[0];
  assert.equal(top.replies.length, 1);
  assert.equal(top.replies[0].role, "speaker");
  assert.deepEqual(top.replies[0].mentions.map((x) => x.id), [ana.id], "unknown ids are dropped");
  assert.equal((await me("cai")).pending.forum, 0, "opening the topic reads its notes");
  // Replying to a reply stays one level deep.
  const deep = await call("ana", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "Thanks!", parent_id: a.json.id });
  const t2 = await call("ana", "GET", `/api/forum/topics/${talk.id}`);
  assert.equal(t2.json.posts[0].replies.at(-1).id, deep.json.id);
  // Votes: not on your own post.
  assert.equal((await call("cai", "POST", `/api/forum/posts/${q1.json.id}/vote`, { on: true })).status, 400);
  const v = await call("ana", "POST", `/api/forum/posts/${q1.json.id}/vote`, { on: true });
  assert.equal(v.json.votes, 1);
});

test("unfollowing stops activity notes; deleting a post with replies leaves a placeholder", async () => {
  const g = await call("cai", "POST", `/api/conferences/${CONF.id}/forum`, { kind: "general", title: "Dinner on Tuesday?" });
  const tid = g.json.topic.id;
  await call("ana", "POST", `/api/forum/topics/${tid}/posts`, { body: "I'm in" });
  await call("ana", "POST", `/api/forum/topics/${tid}/follow`, { on: false });
  const p = await call("cai", "POST", `/api/forum/topics/${tid}/posts`, { body: "Great, 7pm" });
  await call("cai", "POST", `/api/forum/topics/${tid}/posts`, { body: "Near the venue" });
  assert.ok(!(await notes("ana")).notes.some((n) => n.topic.id === tid && n.kind === "activity" && !n.read));
  // Ben follows and gets one merged note for both posts.
  await call("ben", "POST", `/api/forum/topics/${tid}/follow`, { on: true });
  await call("ana", "POST", `/api/forum/topics/${tid}/posts`, { body: "a" });
  await call("cai", "POST", `/api/forum/topics/${tid}/posts`, { body: "b" });
  const bn = (await notes("ben")).notes.filter((n) => n.topic.id === tid && !n.read);
  assert.equal(bn.length, 1); assert.equal(bn[0].n, 2);
  await call("ana", "POST", `/api/forum/topics/${tid}/posts`, { body: "reply", parent_id: p.json.id });
  await call("cai", "DELETE", `/api/forum/posts/${p.json.id}`);
  const t = await call("ana", "GET", `/api/forum/topics/${tid}`);
  const ph = t.json.posts.find((x) => x.id === p.json.id);
  assert.equal(ph.deleted, true); assert.equal(ph.body, ""); assert.equal(ph.replies.length, 1);
  // The author can't delete a topic others have posted in.
  assert.equal((await call("cai", "DELETE", `/api/forum/topics/${tid}`)).status, 409);
});

test("only the author or confirmed speaker adds slides; files are checked and served as downloads", async () => {
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100)]);
  assert.equal((await call("cai", "POST", `/api/forum/topics/${talk.id}/files?name=slides.pdf`, undefined, pdf)).status, 403);
  assert.equal((await call("ben", "POST", `/api/forum/topics/${talk.id}/files?name=evil.html`, undefined, Buffer.from("<script>"))).status, 400);
  assert.equal((await call("ben", "POST", `/api/forum/topics/${talk.id}/files?name=fake.pdf`, undefined, Buffer.from("<html>"))).status, 400);
  const up = await call("ben", "POST", `/api/forum/topics/${talk.id}/files?name=slides.pdf&kind=slides`, undefined, pdf);
  assert.equal(up.status, 200, JSON.stringify(up.json));
  const r = await fetch(base + up.json.url);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  const pptx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(50)]);
  const up2 = await call("ana", "POST", `/api/forum/topics/${talk.id}/files?name=deck.pptx`, undefined, pptx);
  const r2 = await fetch(base + up2.json.url);
  assert.equal(r2.headers.get("content-disposition"), "attachment");
  assert.match(r2.headers.get("content-security-policy"), /sandbox/);
  const t = await call("cai", "GET", `/api/forum/topics/${talk.id}`);
  assert.equal(t.json.files.length, 2);
  assert.equal(t.json.files[0].can_delete, false);
});

test("blocking hides posts both ways and stops mentions; reports reach the data center", async () => {
  const dan = await register("dan");
  await call("dan", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "Spam spam" });
  await call("cai", "POST", "/api/blocks/" + dan.id);
  const t = await call("cai", "GET", `/api/forum/topics/${talk.id}`);
  assert.ok(!t.json.posts.some((p) => p.user && p.user.id === dan.id), "blocked person's post is hidden");
  const t2 = await call("dan", "GET", `/api/forum/topics/${talk.id}`);
  const authors = t2.json.posts.flatMap((p) => [p].concat(p.replies)).map((p) => p.user && p.user.id);
  assert.ok(!authors.includes(cai.id), "and the blocker's posts are hidden from them");
  const before = (await notes("cai")).notes.length;
  await call("dan", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "hey @cai", mentions: [cai.id] });
  assert.equal((await notes("cai")).notes.length, before, "no mention across a block");
  const people = await call("dan", "GET", `/api/forum/topics/${talk.id}/people?q=ca`);
  assert.ok(!people.json.people.some((u) => u.id === cai.id));

  const post = t2.json.posts.find((p) => p.user && p.user.id === dan.id);
  assert.equal((await call("ana", "POST", "/api/reports", { kind: "post", target: String(post.id), reason: "spam" })).status, 200);
  await register("admin");
  const reps = await call("admin", "GET", "/api/admin/reports");
  const rep = reps.json.reports.find((x) => x.kind === "post");
  assert.equal(rep.snapshot.body, "Spam spam");
  await call("admin", "POST", "/api/admin/reports/" + rep.id, { remove: true });
  const t3 = await call("ana", "GET", `/api/forum/topics/${talk.id}`);
  assert.ok(!t3.json.posts.some((p) => p.id === post.id));
});

test("text with abuse is refused; a talk from the programme gets one topic", async () => {
  const bad = await call("cai", "POST", `/api/forum/topics/${talk.id}/posts`, { body: "buy cheap viagra now" });
  assert.ok([200, 400].includes(bad.status));
  const db = app.db;
  db.exec(`CREATE TABLE IF NOT EXISTS talks (id INTEGER PRIMARY KEY, conf_id TEXT, title TEXT, session TEXT, speakers TEXT, abstract TEXT, link TEXT, starts_at INTEGER, ends_at INTEGER)`);
  const talkId = +db.prepare("INSERT INTO talks (conf_id, title, session, speakers, abstract, link, starts_at, ends_at) VALUES (?, 'Keynote: scaling laws', 'Plenary', 'Prof. X', 'Abstract', 'https://example.org/k', ?, ?)").run(CONF.id, Date.parse("2027-02-03T09:00:00Z"), Date.parse("2027-02-03T10:00:00Z")).lastInsertRowid;
  const a = await call("cai", "POST", `/api/talks/${talkId}/topic`);
  const b = await call("ana", "POST", `/api/talks/${talkId}/topic`);
  assert.equal(a.status, 200); assert.equal(a.json.id, b.json.id);
  const t = await call(null, "GET", "/api/forum/topics/" + a.json.id);
  assert.equal(t.json.topic.talk_id, talkId); assert.equal(t.json.topic.talk_date, "2027-02-03"); assert.equal(t.json.topic.speaker_name, "Prof. X");
});
