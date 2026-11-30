"use strict";
// Regressions found by the simulated-user run (many bots using every feature at once). Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base, app;
const jar = {};
const mails = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-bughunt-"));
const confs = require("../data/conferences.json").conferences;
const CONF = confs.find((c) => c.start > new Date().toISOString().slice(0, 10)) || confs[0];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body instanceof Buffer) headers["content-type"] = "application/octet-stream";
  else if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c && c.startsWith("cn_session=")) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
async function register(who, extra = {}) {
  const r = await call(who, "POST", "/api/register", Object.assign({ email: who + "@test.org", password: "password123", name: who, accept_terms: true }, extra));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, limitFactor: 100, adminEmails: "boss@test.org",
    mailer: { configured: () => true, sendMail: async (m) => { mails.push(m); return true; } },
    pusher: { enabled: {}, send: async () => [] } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("login accepts the email in any case and with spaces, like sign-up", async () => {
  await register("casey");
  assert.equal((await call("x", "POST", "/api/login", { email: "  CASEY@Test.org ", password: "password123" })).status, 200);
});

test("signed-out visitors don't get who follows a conference, through search or travel groups", async () => {
  const u = await register("going1");
  await call("going1", "POST", `/api/conferences/${CONF.id}/groups`, { title: "From Kuala Lumpur", capacity: 4 });
  assert.equal((await call("guest", "GET", "/api/users?conf=" + CONF.id)).status, 401);
  const page = (await call("guest", "GET", "/api/conferences/" + CONF.id)).json;
  const g = page.groups.find((x) => x.title === "From Kuala Lumpur");
  assert.deepEqual(g.members, []);
  assert.equal(g.member_count, 1);
  assert.equal(g.owner_id, null);
  // Members still see the list.
  const signed = (await call("going1", "GET", "/api/conferences/" + CONF.id)).json.groups.find((x) => x.title === "From Kuala Lumpur");
  assert.equal(signed.members[0].id, u.id);
  assert.ok((await call("going1", "GET", "/api/users?conf=" + CONF.id)).json.users.some((x) => x.id === u.id));
});

test("an accepted invitation can't be flipped to declined", async () => {
  await register("inv1"); const b = await register("inv2");
  await call("inv1", "POST", `/api/conferences/${CONF.id}/invites`, { user_ids: [b.id] });
  const id = (await call("inv2", "GET", "/api/invites")).json.invites[0].id;
  assert.equal((await call("inv2", "POST", `/api/invites/${id}/accept`, {})).status, 200);
  assert.equal((await call("inv2", "POST", `/api/invites/${id}/decline`)).status, 409);
});

test("someone who blocked me: their profile is gone for me, mine stays for them", async () => {
  const a = await register("blk1"), b = await register("blk2");
  await call("blk1", "POST", "/api/blocks/" + b.id);
  assert.equal((await call("blk2", "GET", "/api/users/" + a.id)).status, 404);
  assert.equal((await call("blk1", "GET", "/api/users/" + b.id)).status, 200); // so they can find it to unblock
});

test("oversize uploads get a 413 answer, not a dropped connection", async () => {
  await register("big");
  const r = await call("big", "POST", `/api/conferences/${CONF.id}/photos`, Buffer.concat([PNG, Buffer.alloc(7 * 1024 * 1024)]));
  assert.equal(r.status, 413);
  assert.equal(r.json.error, "too_large");
  const j = await call("big", "PUT", `/api/conferences/${CONF.id}/trip`, { note: "x".repeat(70 * 1024) });
  assert.equal(j.status, 413);
});

test("impossible calendar days are refused", async () => {
  await register("days");
  const sub = { acronym: "TST", name: "Test Conference", field: "cs", link: "https://tst-days.org", start: "2027-02-30", end: "2027-02-30", country: "MY" };
  assert.equal((await call("days", "POST", "/api/submissions", sub)).json.error, "invalid_dates");
  assert.equal((await call("days", "POST", "/api/submissions", Object.assign({}, sub, { start: "2027-03-01", end: "2027-03-02", deadline: "2027-02-29" }))).json.error, "invalid_deadline");
  assert.equal((await call("days", "POST", `/api/conferences/${CONF.id}/groups`, { title: "Group", depart_date: "2027-04-31" })).status, 400);
  const t = await call("days", "POST", `/api/conferences/${CONF.id}/forum`, { kind: "talk", title: "A talk", talk_date: "2027-06-31" });
  assert.equal(t.status, 400);
});

test("a per-kind unsubscribe link (deadlines) only switches that kind off", async () => {
  const u = await register("unsub");
  const row = app.db.prepare("SELECT email_token FROM users WHERE id = ?").get(u.id);
  let token = row && row.email_token;
  if (!token) { token = "tok" + Date.now(); app.db.prepare("UPDATE users SET email_token = ? WHERE id = ?").run(token, u.id); }
  const page = await fetch(`${base}/api/email/unsubscribe?u=${u.id}&t=${token}&k=deadline`).then((r) => r.text());
  assert.match(page, /deadline reminders/);
  assert.equal((await fetch(`${base}/api/email/unsubscribe?u=${u.id}&t=${token}&k=deadline`, { method: "POST" })).status, 200);
  const prefs = (await call("unsub", "GET", "/api/me")).json.user.email_prefs;
  assert.equal(prefs.deadline, false);
  assert.equal(prefs.friend, true);
  assert.equal(prefs.invite, true);
});
