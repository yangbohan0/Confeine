"use strict";
// Self-hosted usage statistics: visitor beacons, sign-up attribution, active scholars, and the admin report.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { sourceOf } = require("../server/analytics.js");

let server, base, app;
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-analytics-"));
const confs = require("../data/conferences.json").conferences;
const today = new Date().toISOString().slice(0, 10);
const CONF = confs.find((c) => c.start > today) || confs[0];
const UA = "Mozilla/5.0 (Macintosh) Test";

async function call(who, method, p, body, extra = {}) {
  const headers = Object.assign({ "x-confeine": "1", "user-agent": UA }, extra);
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
const register = (who, extra = {}) => call(who, "POST", "/api/register", Object.assign({ email: who + "@test.org", password: "password123", name: who, accept_terms: true }, extra));

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, adminEmails: "boss@test.org", limitFactor: 100, trustProxy: true });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("source names keep only the host or a campaign tag", () => {
  assert.equal(sourceOf("https://www.google.com/search?q=secret", "", "confeine.com"), "google.com");
  assert.equal(sourceOf("https://confeine.com/#/c/x", "", "confeine.com"), "");
  assert.equal(sourceOf("https://l.facebook.com/l.php?u=x", "", ""), "facebook.com");
  assert.equal(sourceOf("", "UM Seminar!", ""), "tag:umseminar");
  assert.equal(sourceOf("not a url", "", ""), "");
});

test("visitors are counted once a day, bots and admins not at all", async () => {
  const ip = { "x-forwarded-for": "203.0.113.7" };
  await call("g1", "POST", "/api/t", { e: "view", p: "web", page: "home", ref: "https://www.google.com/search?q=x" }, ip);
  await call("g1", "POST", "/api/t", { e: "view", p: "web", page: "conf" }, ip);
  await call("g2", "POST", "/api/t", { e: "view", p: "mweb", page: "conf", src: "um" }, { "x-forwarded-for": "203.0.113.8" });
  await call("bot", "POST", "/api/t", { e: "view", page: "home" }, { "user-agent": "Googlebot/2.1", "x-forwarded-for": "203.0.113.9" });
  await call("g1", "POST", "/api/t", { e: "gate", reason: "website" }, ip);
  await call("g1", "POST", "/api/t", { e: "gate_go", reason: "website" }, ip);
  await call("g1", "POST", "/api/t", { e: "gate", reason: "<script>" }, ip);
  await register("boss");
  await call("boss", "POST", "/api/t", { e: "view", page: "home" }, { "x-forwarded-for": "203.0.113.10" });
  // Nothing identifying is kept beyond today's hashes.
  const seen = app.db.prepare("SELECT * FROM analytics_seen").all();
  assert.equal(seen.length, 2);
  assert.ok(!JSON.stringify(seen).includes("203.0.113"));
  const r = (await call("boss", "GET", "/api/admin/analytics?days=7")).json;
  assert.equal(r.traffic.visitors, 2);
  assert.equal(r.traffic.guests, 2);
  assert.equal(r.traffic.views, 3);
  assert.deepEqual(r.traffic.sources.map((s) => s.key).sort(), ["google.com", "tag:um"]);
  assert.equal(r.funnel.gateTotal, 2);
  assert.deepEqual(r.funnel.gate.map((g) => g.key).sort(), ["link", "website"]);
  assert.equal(r.funnel.gateGoTotal, 1);
});

test("sign-ups are credited to the locked button and source; demo accounts and admins are left out", async () => {
  await register("amy", { via: "website", src: "https://twitter.com/someone/status/1" });
  await register("ben", { src: "um" });
  await register("cat", { invite: "nonexistent" });
  await register("demo1", { email: "demo1@confeine-demo.invalid" });
  app.db.prepare("UPDATE users SET is_demo = 1 WHERE email = 'demo1@confeine-demo.invalid'").run();
  await call("amy", "POST", `/api/conferences/${CONF.id}/attend`, { status: "going" });
  await call("ben", "POST", `/api/conferences/${CONF.id}/attend`, { status: "interested" });
  await call("demo1", "POST", `/api/conferences/${CONF.id}/attend`, { status: "going" });
  await call("amy", "GET", "/api/me");
  await call("demo1", "GET", "/api/me");
  await call("boss", "GET", "/api/me");
  const r = (await call("boss", "GET", "/api/admin/analytics?days=30")).json;
  assert.equal(r.users.total, 3); // amy, ben, cat: the demo account and the admin are not counted
  assert.equal(r.users.newUsers, 3);
  const via = Object.fromEntries(r.funnel.via.map((v) => [v.key, v.n]));
  assert.equal(via["gate:website"], 1);
  assert.equal(via.invite, 1);
  const src = Object.fromEntries(r.funnel.sources.map((v) => [v.key, v.n]));
  assert.equal(src["twitter.com"], 1);
  assert.equal(src["tag:um"], 1);
  // Active today: amy, ben, cat (each made a request after signing up); not the demo account or the admin.
  const ids = app.db.prepare("SELECT u.email FROM user_activity a JOIN users u ON u.id = a.user_id").all().map((x) => x.email).sort();
  assert.deepEqual(ids, ["amy@test.org", "ben@test.org", "cat@test.org"]);
  assert.equal(r.active.today, 3);
  const top = r.topConfs.find((c) => c.id === CONF.id);
  assert.ok(top, "followed conference listed");
  assert.equal(top.going, 1);
  assert.equal(top.interested, 1);
  assert.equal(r.dayList.length, 30);
  assert.equal(r.users.regs.at(-1), 3);
});

test("email opt-outs from settings are counted", async () => {
  await call("amy", "PUT", "/api/me", { email_prefs: { deadline: false, friend: true } });
  await call("amy", "PUT", "/api/me", { email_prefs: { deadline: false } }); // already off: not counted twice
  const r = (await call("boss", "GET", "/api/admin/analytics?days=7")).json;
  const d = r.email.find((e) => e.kind === "deadline");
  assert.equal(d.offSettings, 1);
  assert.equal(d.on, 2);
});

test("only admins can read the analytics", async () => {
  assert.equal((await call("amy", "GET", "/api/admin/analytics")).status, 403);
  assert.equal((await call("nobody", "GET", "/api/admin/analytics")).status, 401);
});

test("deleting an account removes its activity rows", async () => {
  const id = app.db.prepare("SELECT id FROM users WHERE email = 'ben@test.org'").get().id;
  app.db.prepare("DELETE FROM users WHERE id = ?").run(id);
  assert.equal(app.db.prepare("SELECT COUNT(*) n FROM user_activity WHERE user_id = ?").get(id).n, 0);
});
