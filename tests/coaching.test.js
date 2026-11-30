"use strict";
// Submission coaching inquiries and what signed-out visitors see on a conference page.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base;
const jar = {}, mails = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-coach-"));
const confs = require("../data/conferences.json").conferences;
const CONF = confs.find((c) => c.start > new Date().toISOString().slice(0, 10)) || confs[0];

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
const register = (who) => call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });

before(async () => {
  const app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, adminEmails: "boss@test.org", limitFactor: 100,
    mailer: { configured: () => true, sendMail: async (m) => { mails.push(m); return true; } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("guests see how many are going, not who", async () => {
  await register("amy");
  assert.equal((await call("amy", "POST", `/api/conferences/${CONF.id}/attend`, { status: "going" })).status, 200);
  const guest = (await call("guest", "GET", `/api/conferences/${CONF.id}`)).json;
  assert.equal(guest.guest, true);
  assert.deepEqual(guest.going, []);
  assert.equal(guest.counts.going, 1);
  const member = (await call("amy", "GET", `/api/conferences/${CONF.id}`)).json;
  assert.equal(member.going.length, 1);
  assert.equal(member.going[0].name, "amy");
});

test("coaching requests: validation, guests and members, admin inbox", async () => {
  const url = `/api/conferences/${CONF.id}/coaching`;
  const ok = { name: "Guest Scholar", email: "g@uni.edu", services: ["review"], consent: true };
  assert.equal((await call("guest", "POST", url, Object.assign({}, ok, { email: "nope" }))).json.error, "invalid_email");
  assert.equal((await call("guest", "POST", url, Object.assign({}, ok, { consent: false }))).json.error, "missing_consent");
  assert.equal((await call("guest", "POST", url, Object.assign({}, ok, { services: [] }))).json.error, "missing_message");
  assert.equal((await call("guest", "POST", "/api/conferences/nope-2099/coaching", ok)).status, 404);
  // The hidden field only bots fill in: accepted quietly, not saved.
  assert.equal((await call("guest", "POST", url, Object.assign({}, ok, { website: "http://spam" }))).json.ok, true);

  let r = await call("guest", "POST", url, Object.assign({}, ok, { stage: "draft_ready", services: ["review", "bogus"], message: "Is my paper a fit?" }));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await call("amy", "POST", url, { name: "amy", email: "amy@test.org", message: "Help with my talk", consent: true, lang: "zh" });
  assert.equal(r.status, 200);
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(mails.filter((m) => /coaching request/.test(m.subject)).length, 2);
  assert.equal(mails[0].to, "boss@test.org");
  assert.equal(mails[0].headers["Reply-To"], "g@uni.edu");

  assert.equal((await call("amy", "GET", "/api/admin/coaching")).status, 403);
  await register("boss");
  const list = (await call("boss", "GET", "/api/admin/coaching?status=new")).json.requests;
  assert.equal(list.length, 2);
  const g = list.find((x) => x.email === "g@uni.edu");
  assert.deepEqual(g.services, ["review"]);
  assert.equal(g.user_id, null);
  assert.equal(g.conf.acronym, CONF.acronym);
  assert.equal(list.find((x) => x.email === "amy@test.org").lang, "zh");
  assert.equal((await call("boss", "GET", "/api/admin/overview")).json.coaching, 2);

  assert.equal((await call("boss", "POST", `/api/admin/coaching/${g.id}`, { status: "contacted", note: "Sent options" })).status, 200);
  assert.equal((await call("boss", "POST", `/api/admin/coaching/${g.id}`, { status: "weird" })).status, 400);
  const contacted = (await call("boss", "GET", "/api/admin/coaching?status=contacted")).json.requests;
  assert.equal(contacted.length, 1);
  assert.equal(contacted[0].admin_note, "Sent options");
});
