"use strict";
// Email reminders: queued, checked again, sent as throttled digests, unsubscribable. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const mailerLib = require("../server/mailer.js");

const DELAY = 15 * 60e3, GAP = 6 * 3600e3;
let server, base, app;
const jar = {};
const outbox = [];
const mailer = { on: true, configured() { return this.on; }, async sendMail(m) { outbox.push(m); return true; } };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-notify-"));
const confs = require("../data/conferences.json").conferences;
const UP = confs.find((c) => c.start > new Date().toISOString().slice(0, 10)) || confs[0];

async function call(who, method, p, body, extra = {}) {
  const headers = { "x-confeine": "1", ...extra };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
async function register(who) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}
const later = (ms) => Date.now() + ms;
const mailsTo = (who) => outbox.filter((m) => m.to === who + "@test.org");

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, pusher: { enabled: {}, send: async () => [] },
    mailer, publicUrl: "https://confeine.test", emailDelayMs: DELAY, emailGapMs: GAP, emailTimer: false });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("reminders wait, then go out together in one digest; the next one waits for the gap", async () => {
  const ann = await register("ann"), bo = await register("bo"), cy = await register("cy");
  await call("ann", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [bo.id], group: "none" });
  await call("cy", "POST", `/api/friends/${bo.id}`, {});
  await app.flushEmails(Date.now());
  assert.equal(mailsTo("bo").length, 0, "nothing at once");

  await app.flushEmails(later(DELAY + 1000));
  const [mail] = mailsTo("bo");
  assert.ok(mail, "one digest after the delay");
  assert.equal(mailsTo("bo").length, 1);
  assert.match(mail.subject, /2 /);
  assert.match(mail.text, new RegExp(`ann invites you to ${UP.acronym}`));
  assert.match(mail.text, /cy sent you a friend request/);
  assert.doesNotMatch(mail.text, /您好/, "English readers get English only");
  assert.match(mail.text, /https:\/\/confeine\.test\/#\/friends/);
  assert.match(mail.headers["List-Unsubscribe"], /^<https:\/\/confeine\.test\/api\/email\/unsubscribe\?u=\d+&t=[\w-]+&k=all>$/);

  // A new request soon after: held until the gap has passed, then sent.
  const dee = await register("dee");
  await call("dee", "POST", `/api/friends/${bo.id}`, {});
  await app.flushEmails(later(DELAY + 2000));
  assert.equal(mailsTo("bo").length, 1, "held back by the gap");
  await app.flushEmails(later(GAP + DELAY + 5000));
  assert.equal(mailsTo("bo").length, 2);
  assert.match(mailsTo("bo")[1].text, /dee sent you a friend request/);
  assert.doesNotMatch(mailsTo("bo")[1].text, /cy sent you a friend request/, "already emailed");
  assert.ok(ann && cy);
});

test("answered, withdrawn or blocked reminders are dropped before sending", async () => {
  const eve = await register("eve"), fay = await register("fay"), gus = await register("gus");
  await call("fay", "POST", `/api/friends/${eve.id}`, {});
  await call("gus", "POST", `/api/friends/${eve.id}`, {});
  await call("eve", "POST", `/api/friends/${fay.id}`, {}); // eve accepts on the site
  await call("eve", "POST", `/api/blocks/${gus.id}`);
  await app.flushEmails(later(DELAY + 1000));
  assert.equal(mailsTo("eve").length, 0, "nothing left to remind about, so no email");

  // Relation to confirm, then a photo tag; both answered in time → nothing.
  await call("fay", "PUT", `/api/friends/${eve.id}/relation`, { relation: "coauthor" });
  await call("eve", "POST", `/api/friends/${fay.id}/relation/confirm`);
  await app.flushEmails(later(DELAY + 2000));
  assert.equal(mailsTo("eve").length, 0);

  // Unanswered relation request → emailed, with the relation spelled out.
  await call("fay", "PUT", "/api/me/lang", { lang: "zh" }); // uses the site in Chinese: Chinese first
  await call("eve", "PUT", `/api/friends/${fay.id}/relation`, { relation: "advisor" });
  await app.flushEmails(later(DELAY + 3000));
  assert.equal(mailsTo("fay").length, 1);
  assert.match(mailsTo("fay")[0].text, /eve 请您确认双方的关系（您是其导师）/);
  assert.match(mailsTo("fay")[0].text, /^fay，您好/);
  assert.match(mailsTo("fay")[0].subject, /^Confeine：/);
});

test("each kind can be switched off in settings; the unsubscribe link switches it off without signing in", async () => {
  const hal = await register("hal"), ida = await register("ida"), jo = await register("jo");
  let me = (await call("hal", "GET", "/api/me")).json.user;
  assert.deepEqual(me.email_prefs, { invite: true, friend: true, relation: true, photo: true, deadline: true, newconf: true, forum: true, meet: true });
  assert.equal(me.email_enabled, true);
  me = (await call("hal", "PUT", "/api/me", { email_prefs: { friend: false } })).json.user;
  assert.deepEqual(me.email_prefs, { invite: true, friend: false, relation: true, photo: true, deadline: true, newconf: true, forum: true, meet: true });
  await call("ida", "POST", `/api/friends/${hal.id}`, {});
  await app.flushEmails(later(DELAY + 1000));
  assert.equal(mailsTo("hal").length, 0, "friend requests are off");

  await call("ida", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [hal.id], group: "none" });
  await app.flushEmails(later(DELAY + 1000));
  const mail = mailsTo("hal")[0];
  const link = /https:\/\/confeine\.test(\/api\/email\/unsubscribe\?[^\s]+k=invite)/.exec(mail.text)[1];

  // Opening the link only asks; pressing the button (a plain form post, no app header) unsubscribes.
  const page = await fetch(base + link);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<form method="post"/);
  assert.equal((await call("hal", "GET", "/api/me")).json.user.email_prefs.invite, true);
  assert.equal((await fetch(base + link.replace(/t=[\w-]+/, "t=wrong"), { method: "POST" })).status, 400);
  const done = await fetch(base + link, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  assert.equal(done.status, 200);
  assert.match(await done.text(), /Unsubscribed/);
  assert.equal((await call("hal", "GET", "/api/me")).json.user.email_prefs.invite, false);

  await call("jo", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [hal.id], group: "none" });
  await app.flushEmails(later(GAP + DELAY + 9000));
  assert.equal(mailsTo("hal").length, 1, "no more invitation emails");
});

test("without a mail service nothing is queued", async () => {
  const kai = await register("kai"), lu = await register("lu");
  mailer.on = false;
  try {
    await call("lu", "POST", `/api/friends/${kai.id}`, {});
    assert.equal((await call("kai", "GET", "/api/me")).json.user.email_enabled, false);
    mailer.on = true;
    await app.flushEmails(later(DELAY + 1000));
    assert.equal(mailsTo("kai").length, 0);
  } finally { mailer.on = true; }
});

test("SMTP client: logs in, sends a UTF-8 message and quits", async () => {
  const seen = [];
  const smtp = net.createServer((s) => {
    let buf = "", inData = false;
    s.write("220 test ESMTP\r\n");
    s.on("data", (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) { if (line === ".") { inData = false; s.write("250 queued\r\n"); } else seen.push(line); continue; }
        seen.push("> " + line);
        if (/^EHLO/.test(line)) s.write("250-test\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n");
        else if (/^AUTH PLAIN/.test(line)) s.write("235 ok\r\n");
        else if (/^(MAIL|RCPT)/.test(line)) s.write("250 ok\r\n");
        else if (line === "DATA") { inData = true; s.write("354 go\r\n"); }
        else if (line === "QUIT") { s.write("221 bye\r\n"); s.end(); }
      }
    });
  });
  await new Promise((r) => smtp.listen(0, "127.0.0.1", r));
  try {
    const env = { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.address().port), SMTP_SECURE: "0", SMTP_USER: "u@x.org", SMTP_PASS: "p", MAIL_FROM: "Confeine 会议 <notify@x.org>" };
    assert.equal(mailerLib.configured(env), true);
    assert.equal(await mailerLib.sendMail({ to: "a@b.org", subject: "你好 hello", text: "第一行\n.second", headers: { "List-Unsubscribe": "<https://x/u>" } }, env), true);
    assert.ok(seen.includes("> AUTH PLAIN " + Buffer.from("\0u@x.org\0p").toString("base64")));
    assert.ok(seen.includes("> MAIL FROM:<notify@x.org>") && seen.includes("> RCPT TO:<a@b.org>"));
    assert.ok(seen.includes("Subject: =?UTF-8?B?" + Buffer.from("你好 hello").toString("base64") + "?="));
    assert.ok(seen.includes("List-Unsubscribe: <https://x/u>"));
    const body = seen.slice(seen.indexOf("") + 1, seen.indexOf("> QUIT")).join("");
    assert.equal(Buffer.from(body, "base64").toString(), "第一行\r\n.second");
    assert.equal(seen.at(-1), "> QUIT");
  } finally { smtp.close(); }
  assert.equal(mailerLib.configured({}), false);
});
