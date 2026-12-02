"use strict";
// Feedback and problem reports (#/feedback): guests and members, private screenshots, the data center, email, /api/config contact.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base;
const jar = {}, mails = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-feedback-"));
// A 1×1 PNG.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const buf = Buffer.from(await r.arrayBuffer());
  let json; try { json = JSON.parse(buf.toString("utf8")); } catch { json = null; }
  return { status: r.status, json, buf, type: r.headers.get("content-type") };
}
const register = (who) => call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });

before(async () => {
  const app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, adminEmails: "boss@test.org", limitFactor: 100, contactEmail: "hello@example.org",
    mailer: { configured: () => true, sendMail: async (m) => { mails.push(m); return true; } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("the public contact address comes from configuration", async () => {
  assert.equal((await call("guest", "GET", "/api/config")).json.contact, "hello@example.org");
  for (const [setting, want] of [[undefined, "support@confeine.com"], ["off", ""]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-contact-"));
    const saved = process.env.CONTACT_EMAIL;
    if (setting === undefined) delete process.env.CONTACT_EMAIL; else process.env.CONTACT_EMAIL = setting;
    const { server: s2 } = createApp({ dataDir: dir, imageProxy: false, tracker: false, emailTimer: false });
    await new Promise((r) => s2.listen(0, "127.0.0.1", r));
    const j = await (await fetch("http://127.0.0.1:" + s2.address().port + "/api/config")).json();
    s2.closeAllConnections(); s2.close(); fs.rmSync(dir, { recursive: true, force: true });
    if (saved === undefined) delete process.env.CONTACT_EMAIL; else process.env.CONTACT_EMAIL = saved;
    assert.equal(j.contact, want);
  }
});

test("feedback: validation, guests with a screenshot, members, admin inbox", async () => {
  assert.equal((await call("guest", "POST", "/api/feedback", { message: "" })).json.error, "missing_feedback");
  assert.equal((await call("guest", "POST", "/api/feedback", { message: "Hello there", email: "nope" })).json.error, "invalid_email");
  assert.equal((await call("guest", "POST", "/api/feedback", { message: "Hello there", screenshot: "data:text/html;base64,PGI+" })).json.error, "not_an_image");
  assert.equal((await call("guest", "POST", "/api/feedback", { message: "Hello there", screenshot: "data:image/png;base64,PGI+aGk8L2I+" })).json.error, "not_an_image");
  // The hidden field only bots fill in: accepted quietly, not saved.
  assert.equal((await call("guest", "POST", "/api/feedback", { message: "Buy now", website: "http://spam" })).json.ok, true);

  let r = await call("guest", "POST", "/api/feedback", { kind: "problem", message: "The deadline page shows the wrong month.", email: "G@Uni.edu", name: "Guest",
    page: "#/deadlines?view=month", agent: "TestBrowser/1.0", screen: "1280×800 @1x", lang: "en", screenshot: PNG });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const guestId = r.json.id;
  await new Promise((res) => setTimeout(res, 20));
  const mail = mails.find((m) => /problem report #/.test(m.subject));
  assert.ok(mail, "admins are emailed");
  assert.equal(mail.to, "boss@test.org");
  assert.equal(mail.headers["Reply-To"], "g@uni.edu");
  assert.match(mail.text, /#\/deadlines\?view=month/);

  await register("amy");
  // A page that is not one of ours is dropped (the data center links to it).
  r = await call("amy", "POST", "/api/feedback", { kind: "suggestion", message: "Please add an iCal export for my schedule.", page: "//evil.example/x", kind2: 1 });
  assert.equal(r.status, 200);

  // Only admins can read feedback and screenshots.
  assert.equal((await call("amy", "GET", "/api/admin/feedback")).status, 403);
  assert.equal((await call("guest", "GET", `/api/admin/feedback/${guestId}/screenshot`)).status, 401);
  await register("boss");
  const list = (await call("boss", "GET", "/api/admin/feedback")).json;
  assert.equal(list.items.length, 2);
  assert.equal(list.counts.new, 2);
  const g = list.items.find((x) => x.id === guestId), a = list.items.find((x) => x.id !== guestId);
  assert.equal(g.screenshot, true);
  assert.equal(g.email, "g@uni.edu");
  assert.equal(g.user, null);
  assert.equal(a.user.name, "amy");
  assert.equal(a.email, "amy@test.org", "members are answered at their account email");
  assert.equal(a.page, "");
  assert.equal(a.kind, "suggestion");
  const shot = await call("boss", "GET", `/api/admin/feedback/${guestId}/screenshot`);
  assert.equal(shot.status, 200);
  assert.equal(shot.type, "image/png");
  assert.match(shot.buf.toString("latin1", 1, 4), /PNG/);
  // Kept outside the public uploads folder.
  assert.equal(fs.readdirSync(path.join(dataDir, "private", "feedback")).length, 1);
  assert.ok(!fs.readdirSync(path.join(dataDir, "uploads")).some((f) => f.endsWith(".png")));

  assert.equal((await call("boss", "POST", `/api/admin/feedback/${guestId}`, { status: "closed", note: "Fixed in the next release" })).status, 200);
  assert.equal((await call("boss", "POST", `/api/admin/feedback/${guestId}`, { status: "bogus" })).json.error, "invalid_status");
  const closed = (await call("boss", "GET", "/api/admin/feedback?status=closed")).json.items;
  assert.equal(closed.length, 1);
  assert.equal(closed[0].admin_note, "Fixed in the next release");
  assert.equal((await call("boss", "GET", "/api/admin/overview")).json.feedback, 1);

  // Deleting an account keeps the feedback without the link to the person.
  assert.equal((await call("amy", "DELETE", "/api/me", { password: "password123" })).status, 200);
  const after = (await call("boss", "GET", "/api/admin/feedback?status=new")).json.items;
  assert.equal(after[0].user, null);
});
