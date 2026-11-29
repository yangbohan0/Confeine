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

test("family tree: one level at a time with counts; each scholar can hide their advisors or students", async () => {
  const gp = await register("grandpa"), adv = await register("advi"), s1 = await register("stu1"), s2 = await register("stu2");
  const link = async (aWho, a, bWho, b) => { // a is b's advisor
    await call(aWho, "POST", `/api/friends/${b.id}`, { relation: "student" });
    await call(bWho, "POST", `/api/friends/${a.id}`, {});
    await call(bWho, "POST", `/api/friends/${a.id}/relation/confirm`);
  };
  await link("grandpa", gp, "advi", adv); await link("advi", adv, "stu1", s1); await link("advi", adv, "stu2", s2);
  let t = (await call("anon", "GET", `/api/lineage/${adv.id}`)).json;
  assert.deepEqual(t.advisors.map((x) => x.id), [gp.id]);
  assert.equal(t.advisors[0].student_count, 1, "grandpa has one student");
  assert.deepEqual(t.students.map((x) => x.id).sort(), [s1.id, s2.id].sort());
  // Advi hides her students: others see none, she still sees hers.
  assert.equal((await call("advi", "PUT", "/api/me", { show_students: false })).json.user.show_students, false);
  t = (await call("anon", "GET", `/api/lineage/${adv.id}`)).json;
  assert.equal(t.students.length, 0); assert.equal(t.hidden.students, true);
  assert.equal(t.advisors.length, 1, "advisors still shown");
  assert.equal((await call("anon", "GET", `/api/users/${adv.id}`)).json.relations.students.length, 0);
  assert.equal((await call("advi", "GET", `/api/lineage/${adv.id}`)).json.students.length, 2);
  assert.equal((await call("anon", "GET", `/api/lineage/${gp.id}`)).json.students[0].student_count, 0, "counts respect her choice too");
  // Stu1 hides advisors.
  await call("stu1", "PUT", "/api/me", { show_advisors: false });
  assert.equal((await call("anon", "GET", `/api/lineage/${s1.id}`)).json.advisors.length, 0);
  assert.equal((await call("anon", "GET", "/api/lineage/999999")).status, 404);
});

test("unregistered advisors: added by name, claimed by the real person, confirmed by the student who added them", async () => {
  const kid = await register("kid"), other = await register("other");
  // Kid adds an advisor who isn't on Confeine yet.
  const ph = (await call("kid", "POST", "/api/placeholders", { name: "Prof. Old", institution: "Old U", role: "advisor" })).json;
  assert.equal(ph.placeholder, true);
  assert.equal((await call("kid", "POST", "/api/placeholders", { name: "", role: "advisor" })).status, 400);
  assert.equal((await call("kid", "POST", "/api/placeholders", { name: "x", role: "boss" })).status, 400);
  let t = (await call("anon", "GET", `/api/lineage/${kid.id}`)).json;
  assert.equal(t.advisors[0].name, "Prof. Old");
  assert.equal(t.advisors[0].claim, undefined);
  // Only the creator can delete it.
  assert.equal((await call("other", "DELETE", `/api/placeholders/${ph.pid}`)).status, 403);

  // The real professor signs up and says "that's me". Someone else can't claim it at the same time.
  const prof = await register("realprof");
  assert.equal((await call("realprof", "POST", `/api/placeholders/${ph.pid}/claim`)).json.claim.by_me, true);
  assert.equal((await call("other", "POST", `/api/placeholders/${ph.pid}/claim`)).status, 409);
  assert.equal((await call("kid", "POST", `/api/placeholders/${ph.pid}/claim`)).status, 400, "the creator can't claim");
  assert.equal((await call("kid", "GET", "/api/me")).json.pending.friends, 1);
  assert.equal((await call("kid", "GET", "/api/friends")).json.claims[0].claim.user.id, prof.id);
  // Only the creator confirms.
  assert.equal((await call("realprof", "POST", `/api/placeholders/${ph.pid}/claim/approve`)).status, 403);
  assert.equal((await call("kid", "POST", `/api/placeholders/${ph.pid}/claim/approve`)).json.ok, true);
  t = (await call("anon", "GET", `/api/lineage/${kid.id}`)).json;
  assert.deepEqual(t.advisors.map((x) => x.id), [prof.id], "the placeholder became the real person");
  assert.equal((await call("anon", "GET", `/api/lineage/${prof.id}`)).json.students[0].id, kid.id);
  assert.equal((await call("kid", "GET", "/api/me")).json.pending.friends, 0);
  assert.equal((await call("kid", "GET", `/api/users/${prof.id}`)).json.friendship.status, "friends");

  // A declined claim frees the placeholder again.
  const ph2 = (await call("kid", "POST", "/api/placeholders", { name: "Little One", role: "student" })).json;
  await call("other", "POST", `/api/placeholders/${ph2.pid}/claim`);
  assert.equal((await call("kid", "DELETE", `/api/placeholders/${ph2.pid}/claim`)).status, 200);
  assert.equal((await call("anon", "GET", `/api/lineage/${kid.id}`)).json.students[0].name, "Little One");
  // Blocked people can't claim.
  await call("kid", "POST", `/api/blocks/${other.id}`);
  assert.equal((await call("other", "POST", `/api/placeholders/${ph2.pid}/claim`)).status, 403);
});

test("同门: an advisor's other students, and my circle for conferences", async () => {
  const boss = await register("boss2"), s1 = await register("sib1"), s2 = await register("sib2"), s3 = await register("sib3");
  for (const [who, s] of [["sib1", s1], ["sib2", s2], ["sib3", s3]]) {
    await call("boss2", "POST", `/api/friends/${s.id}`, { relation: "student" });
    await call(who, "POST", `/api/friends/${boss.id}`, {});
    await call(who, "POST", `/api/friends/${boss.id}/relation/confirm`);
  }
  const t = (await call("anon", "GET", `/api/lineage/${s1.id}`)).json;
  assert.deepEqual(t.siblings.map((x) => x.id).sort(), [s2.id, s3.id].sort());
  const c = (await call("sib1", "GET", "/api/me/circle")).json;
  assert.deepEqual(c.advisors.map((x) => x.id), [boss.id]);
  assert.equal(c.siblings.length, 2);
  // The advisor hides their students: no 同门 shown to others.
  await call("boss2", "PUT", "/api/me", { show_students: false });
  assert.equal((await call("anon", "GET", `/api/lineage/${s1.id}`)).json.siblings.length, 0);
  assert.equal((await call("anon", "GET", "/api/me/circle")).status, 401);
});

test("cohorts: advisor/student links carry the year and degree, confirmed together, newest cohort first", async () => {
  const prof = await register("cohortprof"), s1 = await register("cohort21"), s2 = await register("cohort23");
  for (const [s, year] of [[s1, 2021], [s2, 2023]]) {
    await call(s.name, "POST", `/api/friends/${prof.id}`, { relation: "advisor", cohort: year, degree: "phd" });
    await call("cohortprof", "POST", `/api/friends/${s.id}`, {});
    const v = (await call("cohortprof", "GET", "/api/friends")).json.friends.find((f) => f.user.id === s.id);
    assert.deepEqual([v.relation, v.cohort, v.degree, v.relation_ok], ["student", year, "phd", false]);
    await call("cohortprof", "POST", `/api/friends/${s.id}/relation/confirm`);
  }
  const t = (await call("anon", "GET", `/api/lineage/${prof.id}`)).json;
  assert.deepEqual(t.students.map((x) => [x.name, x.cohort, x.degree]), [["cohort23", 2023, "phd"], ["cohort21", 2021, "phd"]]);
  // Nonsense years and degrees are dropped; other relations carry none.
  await call("cohort21", "PUT", `/api/friends/${prof.id}/relation`, { relation: "advisor", cohort: 1700, degree: "wizard" });
  const v = (await call("cohort21", "GET", "/api/friends")).json.friends.find((f) => f.user.id === prof.id);
  assert.equal(v.cohort, null); assert.equal(v.degree, "");
  await call("cohort21", "PUT", `/api/friends/${prof.id}/relation`, { relation: "colleague", cohort: 2020 });
  assert.equal((await call("cohort21", "GET", "/api/friends")).json.friends.find((f) => f.user.id === prof.id).cohort, undefined);
});

test("sign-up with an advisor: suggests the advisor, people who added me, and classmates of the same cohort", async () => {
  const reg = async (who, name, advisor) => {
    const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name, accept_terms: true, institution: "Universiti Malaya", advisor });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.user;
  };
  const tan = await reg("tan", "Tan Mei Ling");
  // Two students signed up naming her (one as "Prof. Tan Mei Ling"), in 2021 and 2019; one hides their advisors.
  const ali = await reg("ali", "Ali Hassan", { name: "Prof. Tan Mei Ling", institution: "Universiti Malaya", cohort: 2021, degree: "phd" });
  const siti = await reg("siti", "Siti Aminah", { name: "tan mei ling", cohort: 2019, degree: "master" });
  const hid = await reg("hid", "Hidden Student", { name: "Tan Mei Ling", cohort: 2021 });
  await call("hid", "PUT", "/api/me", { show_advisors: false });
  // Ali's tree already has her, as an unconfirmed placeholder with his cohort.
  const tree = (await call("ali", "GET", `/api/lineage/${ali.id}`)).json;
  assert.deepEqual(tree.advisors.map((a) => [a.placeholder, a.name, a.cohort, a.degree]), [[true, "Prof. Tan Mei Ling", 2021, "phd"]]);

  // A new 2021 student: sees the advisor, Ali (same cohort) before Siti, and not the student who hides advisors.
  const nur = await reg("nur", "Nur Izzati", { name: "Tan Mei Ling", institution: "UM, Universiti Malaya", cohort: 2021, degree: "phd" });
  let sg = (await call("nur", "GET", "/api/me/suggestions")).json;
  assert.deepEqual(sg.advisors.map((a) => [a.user.id, a.cohort]), [[tan.id, 2021]]);
  assert.deepEqual(sg.classmates.map((c) => [c.user.id, c.same_cohort]), [[ali.id, true], [siti.id, false]]);
  assert.ok(!sg.classmates.some((c) => c.user.id === hid.id));
  // Same advisor name at a different university doesn't count.
  await reg("harv", "Other Person", { name: "Tan Mei Ling", institution: "Harvard", cohort: 2021 });
  assert.ok(!(await call("nur", "GET", "/api/me/suggestions")).json.classmates.some((c) => c.user.name === "Other Person"));

  // Nur asks Tan to be her advisor; once Tan accepts and confirms, Nur's placeholder goes away and Tan isn't suggested again.
  await call("nur", "POST", `/api/friends/${tan.id}`, { relation: "advisor", cohort: 2021, degree: "phd" });
  sg = (await call("nur", "GET", "/api/me/suggestions")).json;
  assert.equal(sg.advisors.length, 0, "already asked");
  await call("tan", "POST", `/api/friends/${nur.id}`, {});
  await call("tan", "POST", `/api/friends/${nur.id}/relation/confirm`);
  const t2 = (await call("nur", "GET", `/api/lineage/${nur.id}`)).json;
  assert.deepEqual(t2.advisors.map((a) => [a.id, a.cohort, !!a.placeholder]), [[tan.id, 2021, false]]);

  // Tan added a student by name before he joined; he is told about it after signing up.
  const ph = (await call("tan", "POST", "/api/placeholders", { role: "student", name: "Lim Wei Jie", cohort: 2018, degree: "phd" })).json;
  const lim = await reg("lim", "Lim Wei Jie");
  sg = (await call("lim", "GET", "/api/me/suggestions")).json;
  assert.deepEqual(sg.named.map((p) => [p.pid, p.by.id, p.role, p.cohort]), [[ph.pid, tan.id, "student", 2018]]);
  assert.equal((await call("lim", "POST", `/api/placeholders/${ph.pid}/claim`)).status, 200);
  await call("tan", "POST", `/api/placeholders/${ph.pid}/claim/approve`);
  const t3 = (await call("anon", "GET", `/api/lineage/${tan.id}`)).json;
  assert.deepEqual(t3.students.map((s) => [s.name, s.cohort]), [["Nur Izzati", 2021], ["Lim Wei Jie", 2018]]);
  // Nur's 同门 now includes Lim via the confirmed advisor.
  assert.ok((await call("nur", "GET", "/api/me/suggestions")).json.classmates.some((c) => c.user.id === lim.id && !c.same_cohort));
});

test("when my advisor already added me by name, claiming it is the only suggestion, and it tidies my own placeholder", async () => {
  const reg = async (who, name, advisor) => (await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name, accept_terms: true, advisor })).json.user;
  const prof = await reg("ngprof", "Ng Kok Wah");
  const ph = (await call("ngprof", "POST", "/api/placeholders", { role: "student", name: "Wu Wen", cohort: 2025, degree: "phd" })).json;
  const wu = await reg("wuwen", "Wu Wen", { name: "Ng Kok Wah", cohort: 2025, degree: "phd" });
  const sg = (await call("wuwen", "GET", "/api/me/suggestions")).json;
  assert.equal(sg.advisors.length, 0);
  assert.deepEqual(sg.named.map((p) => p.pid), [ph.pid]);
  await call("wuwen", "POST", `/api/placeholders/${ph.pid}/claim`);
  await call("ngprof", "POST", `/api/placeholders/${ph.pid}/claim/approve`);
  const t = (await call("wuwen", "GET", `/api/lineage/${wu.id}`)).json;
  assert.deepEqual(t.advisors.map((a) => [a.id, a.cohort, !!a.placeholder]), [[prof.id, 2025, false]]);
});

test("my cohort comes from sign-up: links use it without asking, and a profile edit shows everywhere", async () => {
  const prof = await register("cohortprof2");
  const r = await call("stu25", "POST", "/api/register", { email: "stu25@test.org", password: "password123", name: "Stu", accept_terms: true, cohort: 2025, degree: "master" });
  const stu = r.json.user;
  assert.deepEqual([stu.cohort, stu.degree], [2025, "master"]);
  await call("cohortprof2", "POST", `/api/friends/${stu.id}`, { relation: "student" });
  await call("stu25", "POST", `/api/friends/${prof.id}`, {});
  const v = (await call("stu25", "GET", "/api/friends")).json.friends.find((f) => f.user.id === prof.id);
  assert.deepEqual([v.relation, v.cohort, v.degree], ["advisor", 2025, "master"]);
  await call("stu25", "POST", `/api/friends/${prof.id}/relation/confirm`);
  await call("stu25", "PUT", "/api/me", { cohort: 2024, degree: "phd" });
  const t = (await call("anon", "GET", `/api/lineage/${prof.id}`)).json;
  assert.deepEqual(t.students.map((s) => [s.id, s.cohort, s.degree]), [[stu.id, 2024, "phd"]]);
  assert.deepEqual((await call("anon", "GET", `/api/lineage/${stu.id}`)).json.advisors.map((a) => [a.id, a.cohort]), [[prof.id, 2024]]);
});

test("share image data (?share=1) shows only what the public sees, even to the owner, and leaves out blocked 同门", async () => {
  const boss = await register("sboss"), me = await register("sme"), mate = await register("smate"), foe = await register("sfoe"), kid = await register("skid");
  const link = async (aWho, a, bWho, b) => {
    await call(aWho, "POST", `/api/friends/${b.id}`, { relation: "student" });
    await call(bWho, "POST", `/api/friends/${a.id}`, {});
    await call(bWho, "POST", `/api/friends/${a.id}/relation/confirm`);
  };
  await link("sboss", boss, "sme", me); await link("sboss", boss, "smate", mate); await link("sboss", boss, "sfoe", foe); await link("sme", me, "skid", kid);
  await call("sme", "POST", "/api/placeholders", { name: "Not Here Yet", role: "student" });
  let t = (await call("sme", "GET", `/api/lineage/${me.id}?share=1`)).json;
  assert.deepEqual(t.advisors.map((x) => x.id), [boss.id]);
  assert.deepEqual(t.siblings.map((x) => x.id).sort(), [mate.id, foe.id].sort());
  assert.equal(t.students.length, 2, "registered student and the placeholder");

  // I hide my students: the page still shows them to me, the share image doesn't.
  await call("sme", "PUT", "/api/me", { show_students: false });
  assert.equal((await call("sme", "GET", `/api/lineage/${me.id}`)).json.students.length, 2);
  t = (await call("sme", "GET", `/api/lineage/${me.id}?share=1`)).json;
  assert.equal(t.students.length, 0); assert.equal(t.hidden.students, true);
  // Our advisor hides their students: no 同门 on the image either.
  await call("sboss", "PUT", "/api/me", { show_students: false });
  assert.equal((await call("sme", "GET", `/api/lineage/${me.id}?share=1`)).json.siblings.length, 0);
  await call("sboss", "PUT", "/api/me", { show_students: true });
  // A 同门 I blocked (or who blocked me) is left out.
  await call("sfoe", "POST", `/api/blocks/${me.id}`);
  t = (await call("sme", "GET", `/api/lineage/${me.id}?share=1`)).json;
  assert.deepEqual(t.siblings.map((x) => x.id), [mate.id]);

  // A placeholder's claim status is never on the image.
  const ph = (await call("sme", "POST", "/api/placeholders", { name: "Old Prof", role: "advisor" })).json;
  await call("skid", "POST", `/api/placeholders/${ph.pid}/claim`);
  assert.ok((await call("sme", "GET", `/api/lineage/${me.id}`)).json.advisors.some((x) => x.claim));
  assert.ok(!(await call("sme", "GET", `/api/lineage/${me.id}?share=1`)).json.advisors.some((x) => x.claim));
});

test("tree short links from share images redirect to the tree page", async () => {
  const r = await fetch(base + "/t/42", { redirect: "manual" });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/#/tree/42");
  assert.equal((await fetch(base + "/t/abc", { redirect: "manual" })).status, 404);
  const img = await fetch(base + "/assets/qrcode.js");
  assert.equal(img.status, 200);
});

test("conferences my advisor, 同门 and friends follow: roles, groups, privacy and blocks", async () => {
  const confs = require("../data/conferences.json").conferences;
  const t0 = new Date().toISOString().slice(0, 10);
  const [A, B] = confs.filter((c) => c.start > t0);
  const PAST = confs.find((c) => c.end < t0);
  const prof = await register("cprof"), me = await register("cme"), sib = await register("csib"), pal = await register("cpal"), other = await register("cother");
  for (const [who, s] of [["cme", me], ["csib", sib]]) {
    await call("cprof", "POST", `/api/friends/${s.id}`, { relation: "student" });
    await call(who, "POST", `/api/friends/${prof.id}`, {});
    await call(who, "POST", `/api/friends/${prof.id}/relation/confirm`);
  }
  await call("cme", "POST", `/api/friends/${pal.id}`, {});
  await call("cpal", "POST", `/api/friends/${me.id}`, {});
  assert.deepEqual((await call("cme", "GET", "/api/me/circle/conferences")).json.conferences, []);

  await call("cprof", "POST", `/api/conferences/${A.id}/attend`, { status: "going" });
  const g = (await call("cprof", "POST", `/api/conferences/${A.id}/groups`, { title: "Lab trip", capacity: 6 })).json;
  await call("csib", "POST", `/api/conferences/${A.id}/attend`, { status: "interested" });
  await call("cpal", "POST", `/api/conferences/${B.id}/attend`, { status: "going" });
  await call("cother", "POST", `/api/conferences/${B.id}/attend`, { status: "going" }); // a stranger: not listed
  if (PAST) await call("cprof", "POST", `/api/conferences/${PAST.id}/attend`, { status: "going" }); // already over: not listed

  let r = (await call("cme", "GET", "/api/me/circle/conferences")).json;
  assert.deepEqual(r.conferences.map((x) => x.conf.id), [A.id, B.id], "advisor's conference first, past ones left out");
  const a = r.conferences[0];
  assert.deepEqual(a.people.map((p) => [p.id, p.role, p.status]), [[prof.id, "advisor", "going"], [sib.id, "sibling", "interested"]]);
  assert.equal(a.people[0].group.id, g.id);
  assert.equal(a.status, null);
  assert.deepEqual(r.conferences[1].people.map((p) => [p.id, p.role]), [[pal.id, "friend"]]);
  assert.equal(r.people[prof.id].role, "advisor");
  assert.equal(r.people[other.id], undefined);

  // My own status comes back so the page can show "you're going too".
  await call("cme", "POST", `/api/groups/${g.id}/join`);
  r = (await call("cme", "GET", "/api/me/circle/conferences")).json;
  assert.equal(r.conferences[0].status, "going");

  // The advisor hides their students: 同门 drop out, the advisor stays.
  await call("cprof", "PUT", "/api/me", { show_students: false });
  r = (await call("cme", "GET", "/api/me/circle/conferences")).json;
  assert.deepEqual(r.conferences[0].people.map((p) => p.id), [prof.id]);
  // Blocking a friend removes them.
  await call("cme", "POST", `/api/blocks/${pal.id}`);
  r = (await call("cme", "GET", "/api/me/circle/conferences")).json;
  assert.deepEqual(r.conferences.map((x) => x.conf.id), [A.id]);
  assert.equal((await call("anon", "GET", "/api/me/circle/conferences")).status, 401);
});
