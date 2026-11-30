"use strict";
// Welcome steps after sign-up: onboarding flag, recommended conferences, colleagues.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const search = require("../server/search.js");

let server, base;
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-welcome-"));
const today = new Date().toISOString().slice(0, 10);
const upcoming = require("../data/conferences.json").conferences.filter((c) => c.end >= today);

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  return { status: r.status, json: await r.json() };
}
async function register(who, extra = {}) {
  const r = await call(who, "POST", "/api/register", Object.assign({ email: who + "@test.org", password: "password123", name: who, accept_terms: true }, extra));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

before(async () => {
  const app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100 });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("new scholars get the welcome steps until they finish or skip", async () => {
  const u = await register("wen", { field: "cs", sub: "AI" });
  assert.equal(u.onboarding, true);
  assert.equal((await call("wen", "GET", "/api/me")).json.user.onboarding, true);
  assert.equal((await call("wen", "POST", "/api/me/onboarding")).status, 200);
  assert.equal((await call("wen", "GET", "/api/me")).json.user.onboarding, false);
  assert.equal((await call("anon", "POST", "/api/me/onboarding")).status, 401);
});

test("recommended conferences follow the chosen fields and are upcoming", async () => {
  await register("rec", { field: "cs", sub: "AI" });
  const field = upcoming[0].field;
  const r = await call("rec", "GET", "/api/me/recommended?fields=" + field + ",nonsense:x&limit=6");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.fields, [{ field, sub: "" }]);
  assert.ok(r.json.items.length > 0 && r.json.items.length <= 6);
  assert.ok(r.json.items.every((c) => c.end >= today));
  assert.equal(r.json.items[0].field, field);
  assert.equal(r.json.items[0].why, "field");
  // Without a list, the subscribed fields are used (sign-up subscribes to the profile field).
  const d = await call("rec", "GET", "/api/me/recommended");
  assert.deepEqual(d.json.fields.map((f) => f.field), ["cs"]);
  assert.equal((await call("anon", "GET", "/api/me/recommended")).status, 401);
});

test("recommend() takes turns between fields and fills up with other conferences", () => {
  const index = search.buildIndex(upcoming, { fields: [], countries: {} });
  const fields = [...new Set(upcoming.map((c) => c.field))].slice(0, 2).map((field) => ({ field, sub: "" }));
  const out = search.recommend(index, { stats: {}, countries: {} }, { fields, limit: 4 });
  assert.equal(out.length, 4);
  if (fields.length === 2) assert.deepEqual(out.slice(0, 2).map((c) => c.field).sort(), fields.map((f) => f.field).sort());
  assert.equal(new Set(out.map((c) => c.id)).size, out.length);
  const none = search.recommend(index, { stats: {}, countries: {} }, { fields: [], limit: 3 });
  assert.equal(none.length, 3);
  assert.ok(none.every((c) => c.why !== "field"));
});

test("colleagues: people at the same conferences and in the same field, never blocked or already linked", async () => {
  const me = await register("col1", { field: "bio" });
  const same = await register("col2", { field: "bio" });
  const conf = await register("col3", { field: "law" });
  const blocked = await register("col4", { field: "bio" });
  const id = upcoming[0].id;
  await call("col1", "POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: "interested" });
  await call("col3", "POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: "going" });
  await call("col1", "POST", "/api/blocks/" + blocked.id);
  let r = await call("col1", "GET", "/api/me/colleagues");
  const ids = r.json.people.map((p) => p.user.id);
  assert.equal(ids[0], conf.id);
  assert.equal(r.json.people[0].why, "conference");
  assert.equal(r.json.people[0].conf.id, id);
  assert.ok(ids.includes(same.id));
  assert.ok(!ids.includes(blocked.id) && !ids.includes(me.id));
  await call("col1", "POST", "/api/friends/" + same.id, {});
  r = await call("col1", "GET", "/api/me/colleagues");
  assert.ok(!r.json.people.some((p) => p.user.id === same.id));
});
