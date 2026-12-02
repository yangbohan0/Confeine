"use strict";
// The enterprise switch (organisation accounts and paid consultations, off by default) and the monthly-active milestones.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base, app;
const jar = {};
const sent = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-features-"));
const mailer = { sendMail: async (m) => { sent.push(m); return true; }, configured: () => true };

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1", "user-agent": "Mozilla/5.0 Test" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, location: r.headers.get("location") };
}
const register = (who) => call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, recordsTimer: false, consultTimer: false, featuresTimer: false,
    adminEmails: "boss@test.org", limitFactor: 100, mailer, publicUrl: "https://confeine.example" });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
  await register("amy");
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("enterprise features are off by default: pages, APIs and short links answer as if they did not exist", async () => {
  assert.deepEqual((await call("amy", "GET", "/api/config")).json.features, { enterprise: false });
  for (const p of ["/api/consult/config", "/api/consult/fee?amount=100", "/api/me/expert", "/api/consults", "/api/org", "/api/me/industry", "/api/me/proposals", "/api/experts/some-one"]) {
    assert.equal((await call("amy", "GET", p)).status, 404, p);
  }
  assert.equal((await call("amy", "PUT", "/api/me/expert", { headline: "x" })).status, 404);
  assert.equal((await call("amy", "POST", "/api/org", { name: "Acme" })).status, 404);
  const me = (await call("amy", "GET", "/api/me")).json;
  assert.equal(me.pending.collab, 0);
  assert.equal(me.pending.consult, 0);
  const x = await call(null, "GET", "/x/some-one");
  assert.equal(x.status, 302);
  assert.equal(x.location, "/");
  // The data center still reaches its own tabs.
  assert.equal((await call("boss", "GET", "/api/admin/consults")).status, 200);
  assert.equal((await call("boss", "GET", "/api/admin/orgs")).status, 200);
});

test("only an admin can switch the enterprise features on, in one step, and off again", async () => {
  assert.equal((await call("amy", "POST", "/api/admin/features", { enterprise: true })).status, 403);
  const on = (await call("boss", "POST", "/api/admin/features", { enterprise: true })).json;
  assert.equal(on.enterprise, true);
  assert.deepEqual((await call("amy", "GET", "/api/config")).json.features, { enterprise: true });
  assert.equal((await call("amy", "GET", "/api/consult/config")).status, 200);
  assert.equal((await call("amy", "GET", "/api/me/expert")).status, 200);
  assert.equal((await call(null, "GET", "/x/some-one")).location, "/#/expert/some-one");
  await call("boss", "POST", "/api/admin/features", { enterprise: false });
  assert.equal((await call("amy", "GET", "/api/consult/config")).status, 404);
});

test("monthly active milestones: progress on the dashboard, admins emailed once when each is reached", async () => {
  let a = (await call("boss", "GET", "/api/admin/analytics?days=30")).json;
  assert.deepEqual(a.milestones.milestones.map((m) => m.n), [500, 1000]);
  assert.equal(a.milestones.next, 500);
  assert.equal(a.milestones.mau, 1); // amy (the admin is not counted)
  // Lower the thresholds so the test population reaches the first one.
  const bad = await call("boss", "POST", "/api/admin/features", { milestones: [{ n: -3 }] });
  assert.equal(bad.status, 400);
  for (const w of ["ben", "cat"]) await register(w);
  const s = (await call("boss", "POST", "/api/admin/features", { milestones: [{ n: 3, note: "Heads-up" }, { n: 5, note: "Review enterprise" }, { n: 3 }] })).json;
  assert.deepEqual(s.milestones.map((m) => m.n), [3, 5]);
  assert.ok(s.milestones[0].reached_at, "3 reached");
  assert.equal(s.milestones[1].reached_at, null);
  assert.equal(s.next, 5);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "boss@test.org");
  assert.match(sent[0].subject, /3 monthly active scholars/);
  assert.match(sent[0].text, /switched off/);
  // Checked again: no second email for the same milestone.
  assert.deepEqual(await app.features.check(), []);
  assert.equal(sent.length, 1);
  // Demo accounts never count toward a milestone.
  await register("demo9");
  app.db.prepare("UPDATE users SET is_demo = 1 WHERE email = 'demo9@test.org'").run();
  a = (await call("boss", "GET", "/api/admin/analytics?days=30")).json;
  assert.equal(a.milestones.mau, 3);
});
