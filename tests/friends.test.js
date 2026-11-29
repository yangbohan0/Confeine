"use strict";
// Friends and blocking: blocked people can't be friends or label each other. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { open } = require("../server/db.js");

let server, base;
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-friends-"));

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
async function register(who) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

before(async () => {
  const app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, pusher: { enabled: {}, send: async () => [] } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("blocking ends a friendship and its advisor/student relation; neither side can re-add or relabel", async () => {
  const kim = await register("kim"), ray = await register("ray");
  await call("kim", "POST", `/api/friends/${ray.id}`, { relation: "student" });
  assert.equal((await call("ray", "POST", `/api/friends/${kim.id}`, {})).json.status, "friends");
  assert.equal((await call("ray", "POST", `/api/friends/${kim.id}/relation/confirm`)).json.relation_ok, true);
  assert.equal((await call("anon", "GET", `/api/users/${kim.id}`)).json.relations.students[0].id, ray.id);

  await call("ray", "POST", `/api/blocks/${kim.id}`);
  assert.equal((await call("kim", "GET", "/api/friends")).json.friends.length, 0);
  assert.equal((await call("anon", "GET", `/api/users/${kim.id}`)).json.relations.students.length, 0, "no longer public");
  assert.equal((await call("anon", "GET", `/api/users/${kim.id}`)).json.friend_count, 0);
  for (const [who, other] of [["kim", ray], ["ray", kim]]) {
    assert.equal((await call(who, "POST", `/api/friends/${other.id}`, {})).status, 403, who + " can't send a request");
    assert.equal((await call(who, "PUT", `/api/friends/${other.id}/relation`, { relation: "colleague" })).status, 403, who + " can't label");
  }
  // Unblocking doesn't bring anything back.
  await call("ray", "DELETE", `/api/blocks/${kim.id}`);
  assert.equal((await call("kim", "GET", `/api/users/${ray.id}`)).json.friendship.status, "none");
});

test("blocking removes a pending friend request from the badge", async () => {
  const amy = await register("amy"), zed = await register("zed");
  await call("zed", "POST", `/api/friends/${amy.id}`, {});
  assert.equal((await call("amy", "GET", "/api/me")).json.pending.friends, 1);
  await call("amy", "POST", `/api/blocks/${zed.id}`);
  assert.equal((await call("amy", "GET", "/api/me")).json.pending.friends, 0);
  assert.equal((await call("amy", "GET", "/api/friends")).json.incoming.length, 0);
});

test("a relation waiting for confirmation can't be confirmed once either side blocks", async () => {
  const pat = await register("pat"), sam = await register("sam");
  await call("pat", "POST", `/api/friends/${sam.id}`, {});
  await call("sam", "POST", `/api/friends/${pat.id}`, {});
  await call("pat", "PUT", `/api/friends/${sam.id}/relation`, { relation: "advisor" });
  await call("pat", "POST", `/api/blocks/${sam.id}`);
  assert.equal((await call("sam", "POST", `/api/friends/${pat.id}/relation/confirm`)).status, 403);
  assert.equal((await call("anon", "GET", `/api/users/${pat.id}`)).json.relations.advisors.length, 0);
});

test("on start, friendships between people who blocked each other earlier are cleared", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-migrate-"));
  const file = path.join(dir, "c.db");
  let db = open(file);
  for (const n of [1, 2, 3]) db.prepare("INSERT INTO users (id, email, pass_hash, name) VALUES (?, ?, 'x', ?)").run(n, n + "@t.org", "u" + n);
  db.prepare("INSERT INTO friends (a, b, requested_by, status, relation, advisor, relation_ok) VALUES (1, 2, 1, 'accepted', 'advisor', 1, 1)").run();
  db.prepare("INSERT INTO friends (a, b, requested_by, status) VALUES (1, 3, 1, 'accepted')").run();
  db.prepare("INSERT INTO blocks (user_id, blocked_id) VALUES (2, 1)").run();
  db.close();
  db = open(file);
  assert.deepEqual(db.prepare("SELECT a, b FROM friends").all().map((r) => r.a + "-" + r.b), ["1-3"]);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("friends can also be labelled as friends or partners; unknown labels are refused", async () => {
  const ivy = await register("ivy"), jon = await register("jon");
  await call("ivy", "POST", `/api/friends/${jon.id}`, {});
  await call("jon", "POST", `/api/friends/${ivy.id}`, {});
  for (const relation of ["friend", "partner"]) {
    assert.equal((await call("ivy", "PUT", `/api/friends/${jon.id}/relation`, { relation })).json.relation, relation);
    assert.equal((await call("jon", "POST", `/api/friends/${ivy.id}/relation/confirm`)).json.relation_ok, true);
  }
  assert.equal((await call("ivy", "PUT", `/api/friends/${jon.id}/relation`, { relation: "boss" })).status, 400);
  assert.equal((await call("anon", "GET", `/api/users/${ivy.id}`)).json.relations.advisors.length, 0, "only advisor/student is public");
});
