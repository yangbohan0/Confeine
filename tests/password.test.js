"use strict";
// Forgot / reset / change password. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base;
const jar = {};
const outbox = [];
const mailer = { on: true, configured() { return this.on; }, async sendMail(m) { outbox.push(m); return true; } };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-password-"));

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
const tokenIn = (m) => /#\/reset\?token=([\w-]+)/.exec(m.text)[1];

before(async () => {
  server = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, pusher: { enabled: {}, send: async () => [] },
    mailer, publicUrl: "https://confeine.test", emailTimer: false }).server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("forgot password emails a one-time link; resetting signs out other sessions", async () => {
  await call("ann", "POST", "/api/register", { email: "ann@test.org", password: "password123", name: "Ann", accept_terms: true });
  const unknown = await call("x", "POST", "/api/password/forgot", { email: "nobody@test.org" });
  const known = await call("x", "POST", "/api/password/forgot", { email: "ANN@test.org" });
  assert.deepEqual(unknown.json, known.json, "the answer does not reveal whether an account exists");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, "ann@test.org");
  assert.match(outbox[0].text, /https:\/\/confeine\.test\/#\/reset\?token=/);
  const token = tokenIn(outbox[0]);

  assert.equal((await call("x", "POST", "/api/password/reset", { token, password: "short" })).status, 400);
  assert.equal((await call("x", "POST", "/api/password/reset", { token: "wrong", password: "newpassword1" })).json.error, "invalid_token");
  const ok = await call("reset", "POST", "/api/password/reset", { token, password: "newpassword1" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.name, "Ann");
  assert.equal((await call("ann", "GET", "/api/me")).json.user, null, "the old session is signed out");
  assert.equal((await call("reset", "GET", "/api/me")).json.user.name, "Ann", "signed in after the reset");
  assert.equal((await call("x", "POST", "/api/password/reset", { token, password: "again12345" })).json.error, "invalid_token", "links work once");
  assert.equal((await call("ann", "POST", "/api/login", { email: "ann@test.org", password: "newpassword1" })).status, 200);
});

test("without a mail service the page says so instead of pretending", async () => {
  mailer.on = false;
  const r = await call("x", "POST", "/api/password/forgot", { email: "ann@test.org" });
  assert.deepEqual(r.json, { ok: true, mail: false });
  mailer.on = true;
});

test("changing the password needs the current one and keeps this session", async () => {
  await call("bo", "POST", "/api/register", { email: "bo@test.org", password: "password123", name: "Bo", accept_terms: true });
  await call("bo2", "POST", "/api/login", { email: "bo@test.org", password: "password123" });
  assert.equal((await call("bo", "PUT", "/api/me/password", { current: "wrong", password: "another123" })).status, 401);
  assert.equal((await call("bo", "PUT", "/api/me/password", { current: "password123", password: "another123" })).status, 200);
  assert.equal((await call("bo", "GET", "/api/me")).json.user.name, "Bo");
  assert.equal((await call("bo2", "GET", "/api/me")).json.user, null, "other devices are signed out");
  assert.equal((await call("bo", "PUT", "/api/me/lang", { lang: "zh" })).status, 200);
  assert.equal((await call("bo", "GET", "/api/me")).json.user.lang, "zh");
});
