"use strict";
// Run: npm test   (node --test, no network needed)
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base, app;
const pushed = [];
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-test-"));
const confs = require("../data/conferences.json").conferences;
const CONF = confs.find((c) => c.start > new Date().toISOString().slice(0, 10)) || confs[0];

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body instanceof Buffer) headers["content-type"] = "application/octet-stream";
  else if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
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
  app = createApp({ dataDir, imageProxy: false, tracker: false, adminEmails: "boss@test.org", limitFactor: 100,
    pusher: { enabled: {}, send: async (devices, note) => { pushed.push({ devices, note }); return devices.filter((d) => d.token === "stale").map((d) => d.token); } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("register, duplicate email, login, logout", async () => {
  await register("ann", { institution: "Test U", field: "cs", sub: "AI" });
  assert.equal((await call("x", "POST", "/api/register", { email: "ANN@test.org", password: "password123", name: "dup", accept_terms: true })).status, 409);
  assert.equal((await call("x", "POST", "/api/register", { email: "y@test.org", password: "short", name: "y", accept_terms: true })).status, 400);
  assert.equal((await call("x", "POST", "/api/login", { email: "ann@test.org", password: "wrong-pass" })).status, 401);
  assert.equal((await call("x", "POST", "/api/login", { email: "ann@test.org", password: "password123" })).status, 200);
  assert.equal((await call("x", "POST", "/api/logout")).status, 200);
  assert.equal((await call("x", "GET", "/api/me")).json.user, null);
});

test("state-changing requests need the x-confeine header", async () => {
  const r = await fetch(base + "/api/logout", { method: "POST" });
  assert.equal(r.status, 403);
});

test("profile: partial updates, validation, private work email", async () => {
  await register("bob");
  let r = await call("bob", "PUT", "/api/me", { institution: "Lake University", title: "Professor" });
  assert.equal(r.json.user.institution, "Lake University");
  r = await call("bob", "PUT", "/api/me", { city: "Kyoto" });
  assert.equal(r.json.user.institution, "Lake University", "fields not sent are kept");
  assert.equal((await call("bob", "PUT", "/api/me", { scholar_url: "https://example.com/me" })).status, 400);
  assert.equal((await call("bob", "PUT", "/api/me", { instagram: "https://facebook.com/x" })).status, 400);
  assert.equal((await call("bob", "PUT", "/api/me", { orcid: "1234" })).status, 400);
  r = await call("bob", "PUT", "/api/me", { scholar_url: "https://scholar.google.com/citations?user=abc", facebook: "https://www.facebook.com/bob",
    work_email: "bob@lake.edu", show_email: true });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.work_email_verified, false);
  const id = r.json.user.id;
  assert.equal((await call("anon", "GET", "/api/users/" + id)).json.user.contact, null, "hidden from signed-out visitors");
  assert.equal((await call("ann", "GET", "/api/users/" + id)).json.user.contact.work_email, "bob@lake.edu");
  // verification flow (development mode returns the link)
  r = await call("bob", "POST", "/api/me/verify-email");
  const v = await fetch(r.json.devLink.replace(/^http:\/\/[^/]+/, base), { redirect: "manual" });
  assert.match(v.headers.get("location"), /verified=1/);
  assert.equal((await call("ann", "GET", "/api/users/" + id)).json.user.work_domain, "lake.edu");
});

test("attendance, travel groups and group chat access", async () => {
  await register("cat");
  await register("dan");
  let r = await call("cat", "POST", `/api/conferences/${CONF.id}/attend`, { status: "going" });
  assert.equal(r.json.status, "going");
  r = await call("cat", "POST", `/api/conferences/${CONF.id}/groups`, { title: "Same flight", capacity: 2 });
  const gid = r.json.id;
  assert.equal((await call("dan", "GET", `/api/rooms/group:${gid}/messages`)).status, 403, "non-members can't read");
  assert.equal((await call("dan", "POST", `/api/groups/${gid}/join`)).status, 200);
  assert.equal((await call("ann", "POST", `/api/groups/${gid}/join`)).status, 409, "group is full");
  assert.equal((await call("dan", "POST", `/api/rooms/group:${gid}/messages`, { body: "hi all" })).status, 200);
  r = await call("anon", "GET", `/api/conferences/${CONF.id}`);
  assert.equal(r.json.groups[0].member_count, 2); // signed-out visitors get how many, not who
  assert.deepEqual(r.json.groups[0].members, []);
  assert.equal((await call("anon", "GET", "/api/stats")).json.conferences[CONF.id].groups, 1);
});

test("direct messages are private and count as unread", async () => {
  const eve = await register("eve");
  let r = await call("cat", "POST", "/api/dm/" + eve.id);
  const room = r.json.room;
  assert.equal((await call("cat", "POST", `/api/rooms/${room}/messages`, { body: "hello eve" })).status, 200);
  assert.equal((await call("dan", "GET", `/api/rooms/${room}/messages`)).status, 403);
  assert.equal((await call("eve", "GET", "/api/me")).json.unread, 1);
  await call("eve", "GET", `/api/rooms/${room}/messages`);
  assert.equal((await call("eve", "GET", "/api/me")).json.unread, 0);
});

test("leaderboard counts only imported metrics; similarity compares research", async () => {
  const a = await register("fay", { field: "cs", sub: "AI" });
  const b = await register("gus", { field: "cs", sub: "AI" });
  const c = await register("hal", { field: "bio" });
  const set = app.db.prepare("UPDATE users SET openalex_id = ?, citations = ?, h_index = ?, topics = ? WHERE id = ?");
  set.run("A1", 5000, 30, JSON.stringify([{ name: "Computer Vision", share: 0.5 }, { name: "Deep Learning", share: 0.3 }]), a.id);
  set.run("A2", 9000, 40, JSON.stringify([{ name: "Computer Vision", share: 0.6 }, { name: "Robotics", share: 0.2 }]), b.id);
  set.run("", 99999, 99, JSON.stringify([{ name: "CRISPR", share: 0.8 }]), c.id); // typed-in numbers don't count
  const board = (await call("anon", "GET", "/api/leaderboard")).json.users.map((u) => u.name);
  assert.deepEqual(board.slice(0, 2), ["gus", "fay"]);
  assert.ok(!board.includes("hal"));
  const near = (await call("fay", "GET", "/api/users/" + b.id)).json.user.similarity;
  const far = (await call("fay", "GET", "/api/users/" + c.id)).json.user.similarity;
  assert.ok(near.score > far.score, `${near.score} > ${far.score}`);
  assert.ok(near.shared.includes("Computer Vision"));
});

test("uploads accept only images; static files can't escape their folders", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
  let r = await call("cat", "POST", `/api/conferences/${CONF.id}/photos?caption=venue`, png);
  assert.equal(r.status, 200);
  assert.equal((await fetch(base + r.json.file)).headers.get("content-type"), "image/png");
  assert.equal((await call("cat", "POST", `/api/conferences/${CONF.id}/photos`, Buffer.from("<svg onload=alert(1)>"))).status, 400);
  assert.equal((await fetch(base + "/assets/../server/index.js")).status, 404);
  assert.ok([400, 404].includes((await fetch(base + "/uploads/..%2fconfeine.db")).status));
  assert.equal((await fetch(base + "/server/index.js")).status, 404);
  assert.equal((await fetch(base + "/img?u=https://example.com/a.png")).status, 404, "proxy only serves known conference images");
});

test("admin: add a series by hand, review a submission, normal users are kept out", async () => {
  await register("boss");
  await register("zoe");
  assert.equal((await call("zoe", "GET", "/api/admin/overview")).status, 403);
  // Manual series with its first edition appears on the site.
  let r = await call("boss", "POST", "/api/admin/series", { acronym: "MyConf", name: "Malaysian Conference on Examples", field: "agri", sub: "CROP",
    organizer: "Example Society", website: "https://example-society.my/", tags: "food security, rice",
    edition: { start: "2027-09-01", end: "2027-09-03", city: "Serdang", country: "MY", link: "https://example-society.my/2027" } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  let list = (await call("anon", "GET", "/api/search?q=MyConf")).json.items;
  const mine = list.find((c) => c.acronym === "MyConf");
  assert.ok(mine && mine.country === "MY" && mine.tags.includes("rice"));
  // A scholar submits; it is hidden until approved.
  r = await call("zoe", "POST", "/api/submissions", { acronym: "TestCon", name: "Test Conference on Soil", field: "agri", start: "2027-10-01",
    end: "2027-10-02", city: "Kuala Lumpur", country: "MY", link: "https://testcon.example.org/2027" });
  assert.equal(r.json.status, "pending");
  assert.equal((await call("anon", "GET", "/api/search?q=TestCon")).json.total, 0);
  assert.equal((await call("zoe", "POST", "/api/submissions", { acronym: "Bad", name: "Bad", field: "eng", start: "2027-10-01",
    link: "https://waset.org/x-2027" })).json.error, "blocked_organizer");
  r = await call("boss", "POST", `/api/admin/submissions/${r.json.id}/review`, { action: "approve" });
  assert.equal(r.json.status, "approved");
  list = (await call("anon", "GET", "/api/search?q=TestCon")).json.items;
  assert.ok(list.some((c) => c.acronym === "TestCon" && c.source === "submission"));
  const ov = (await call("boss", "GET", "/api/admin/overview")).json;
  assert.ok(ov.series >= 2 && ov.submissions === 0);
});

test("the data center is a separate page, not part of the public site", async () => {
  const page = await fetch(base + "/admin");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.match(await page.text(), /admin-app\.js/);
  const site = await (await fetch(base + "/")).text();
  assert.ok(!/admin\.js/.test(site), "public site does not load admin code");
  assert.equal((await fetch(base + "/admin.html")).status, 404);
});

test("the conference database is served one page at a time", async () => {
  assert.equal((await fetch(base + "/data/conferences.json")).status, 404, "no full download");
  let r = await call("anon", "GET", "/api/search?status=all");
  assert.equal(r.status, 200);
  assert.ok(r.json.total > 100, "total " + r.json.total);
  assert.equal(r.json.items.length, 24);
  assert.ok(r.json.facets.country.US > 0 && r.json.facets.field.cs > 0 && Object.keys(r.json.facets.month).length > 3);
  // Signed-out visitors stop after a few pages; signed-in users keep going.
  r = await call("anon", "GET", "/api/search?status=all&page=9");
  assert.equal(r.json.locked, true);
  assert.equal(r.json.items.length, 0);
  r = await call("ann", "GET", "/api/search?status=all&page=9");
  assert.equal(r.json.locked, false);
  assert.equal(r.json.items.length, 24);
  // Filters narrow results; facets count what each filter would give.
  r = await call("anon", "GET", "/api/search?field=med&country=MY");
  assert.ok(r.json.items.every((c) => c.field === "med" && c.country === "MY"));
  assert.ok(r.json.facets.country.US > 0, "country facet ignores the country filter");
  // One conference by id; the export is for admins only.
  const id = r.json.items[0] ? r.json.items[0].id : (await call("anon", "GET", "/api/search")).json.items[0].id;
  assert.equal((await call("anon", "GET", "/api/conf/" + id)).json.id, id);
  assert.equal((await call("anon", "GET", "/api/conf/nope")).status, 404);
  assert.equal((await call("ann", "GET", "/api/admin/export")).status, 403);
  const meta = (await call("anon", "GET", "/api/meta?loc=MY")).json;
  assert.ok(meta.fields.length === 14 && meta.highlights.upcoming > 100 && !("conferences" in meta));
});

test("admin approves a discovered series: it becomes a series with its first edition", async () => {
  app.db.prepare("INSERT INTO review_items (kind, proposal, evidence, confidence) VALUES ('new_series', ?, ?, 0.8)")
    .run(JSON.stringify({ acronym: "", name: "Some long sentence about the 2027 Regional Soil Forum", organizer: "Soil Society", field: "agri", sub: "",
      year: 2027, start: "2027-11-10", end: "2027-11-12", city: "Ipoh", country: "MY", link: "https://soil.example.org/forum2027" }), JSON.stringify({ url: "https://soil.example.org/events" }));
  const item = (await call("boss", "GET", "/api/admin/review")).json.items.find((i) => i.kind === "new_series");
  assert.ok(item);
  // The name needs fixing before it is approved.
  assert.equal((await call("boss", "POST", "/api/admin/review/" + item.id, { action: "approve" })).status, 400);
  const r = await call("boss", "POST", "/api/admin/review/" + item.id, { action: "approve", edits: { acronym: "RSF", name: "Regional Soil Forum", field: "agri", sub: "CROP" } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const found = (await call("anon", "GET", "/api/search?q=RSF")).json.items;
  assert.ok(found.some((c) => c.acronym === "RSF" && c.city === "Ipoh" && c.sub === "CROP" && c.source === "discovered"));
});

test("admin approves imported conferences in bulk: deadlines and source are kept", async () => {
  const { importCandidates } = require("../server/importer");
  const y = new Date().getUTCFullYear() + 1;
  const mk = (n, acronym) => ({ source: "inspire", sourceId: "inspire:9" + n, license: "CC0", acronym, name: "Workshop on Example Physics " + n, field: "phys", sub: "HEP",
    start: `${y}-10-0${n}`, end: `${y}-10-0${n + 1}`, city: "Kuala Lumpur", country: "MY", link: "https://wep" + n + ".example.org/", confidence: 0.8,
    deadlines: [{ type: "abstract", utc: `${y}-08-01T11:59:59Z` }], evidence: { url: "https://inspirehep.net/conferences/9" + n } });
  const r = importCandidates(app.db, [mk(1, "WEPA"), mk(3, "WEPB"), mk(5, "")]);
  assert.equal(r.counts.new_series, 3);
  const list = (await call("boss", "GET", "/api/admin/review?source=inspire")).json;
  assert.ok(list.sources.some((s) => s.source === "inspire" && s.n === 3));
  assert.equal(list.items.length, 3);
  assert.equal((await call("bob", "POST", "/api/admin/review/bulk", { action: "approve", ids: list.items.map((i) => i.id) })).status, 403);
  const b = (await call("boss", "POST", "/api/admin/review/bulk", { action: "approve", ids: list.items.map((i) => i.id) })).json;
  assert.equal(b.done, 2); assert.equal(b.failed.length, 1, "the one without an acronym needs a person");
  const c = (await call("anon", "GET", "/api/search?q=WEPA")).json.items.find((x) => x.acronym === "WEPA");
  assert.ok(c, "published after approval");
  assert.equal(c.source, "inspire");
  const conf = (await call("anon", "GET", "/api/conf/" + c.id)).json;
  assert.equal(conf.deadlines[0].type, "abstract");
  assert.ok(!conf.verifiedAt, "a dataset entry is not 'verified on the official website'");
});

test("registration requires agreeing to the terms", async () => {
  const r = await call("t1", "POST", "/api/register", { email: "t1@test.org", password: "password123", name: "T One" });
  assert.equal(r.json.error, "terms_required");
});

test("safety: word filter, blocking, reports, bans and account deletion", async () => {
  const mia = await register("mia");
  const ned = await register("ned");
  const room = (await call("mia", "POST", "/api/dm/" + ned.id)).json.room;
  assert.equal((await call("ned", "POST", `/api/rooms/${room}/messages`, { body: "you are a fuck up" })).json.error, "inappropriate");
  const sent = (await call("ned", "POST", `/api/rooms/${room}/messages`, { body: "buy my course" })).json.message;
  // Mia reports the message, then blocks Ned: he can no longer write to her and she no longer sees him.
  assert.equal((await call("mia", "POST", "/api/reports", { kind: "message", target: String(sent.id), reason: "spam" })).status, 200);
  await call("mia", "POST", "/api/blocks/" + ned.id);
  assert.equal((await call("ned", "POST", `/api/rooms/${room}/messages`, { body: "hello?" })).status, 403);
  assert.equal((await call("mia", "GET", `/api/rooms/${room}/messages`)).json.messages.length, 0);
  assert.ok(!(await call("mia", "GET", "/api/users?q=ned")).json.users.some((u) => u.id === ned.id));
  assert.equal((await call("mia", "GET", "/api/me")).json.blocked[0].id, ned.id);
  // The admin removes the message and suspends Ned.
  const rep = (await call("boss", "GET", "/api/admin/reports")).json.reports.find((x) => x.kind === "message" && x.target === String(sent.id));
  assert.equal(rep.snapshot.body, "buy my course");
  assert.equal((await call("boss", "POST", "/api/admin/reports/" + rep.id, { remove: true, ban: true })).json.done.join(), "removed,banned");
  assert.equal((await call("ned", "GET", "/api/me")).json.user, null, "session ended");
  assert.equal((await call("ned2", "POST", "/api/login", { email: "ned@test.org", password: "password123" })).json.error, "account_suspended");
  assert.equal((await call("anon", "GET", "/api/users/" + ned.id)).status, 404);
  // Mia deletes her account: wrong password first, then for real.
  assert.equal((await call("mia", "DELETE", "/api/me", { password: "nope" })).status, 401);
  assert.equal((await call("mia", "DELETE", "/api/me", { password: "password123" })).json.deleted, true);
  assert.equal((await call("anon", "GET", "/api/users/" + mia.id)).status, 404);
  assert.equal((await call("mia", "POST", "/api/login", { email: "mia@test.org", password: "password123" })).status, 401);
});

test("rate limits count each visitor separately behind a proxy", async () => {
  const { createApp } = require("../server/index.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-proxy-"));
  const { server: s2 } = createApp({ dataDir: dir, tracker: false, trustProxy: true });
  await new Promise((r) => s2.listen(0, "127.0.0.1", r));
  const b2 = "http://127.0.0.1:" + s2.address().port;
  const login = (ip) => fetch(b2 + "/api/login", { method: "POST", headers: { "x-confeine": "1", "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email: "nobody@test.org", password: "wrong-password" }) }).then((r) => r.status);
  for (let i = 0; i < 20; i++) await login("203.0.113.5");
  assert.equal(await login("203.0.113.5"), 429, "the busy visitor is slowed down");
  assert.equal(await login("198.51.100.7"), 401, "another visitor is not");
  s2.closeAllConnections(); s2.close(); fs.rmSync(dir, { recursive: true, force: true });
});

test("mobile app: bearer token, CORS, device registration and push on new messages", async () => {
  const appHeaders = { "x-confeine": "1", "x-confeine-client": "app", "content-type": "application/json", origin: "capacitor://localhost" };
  // CORS preflight from the iOS app
  let r = await fetch(base + "/api/login", { method: "OPTIONS", headers: { origin: "capacitor://localhost", "access-control-request-method": "POST" } });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), "capacitor://localhost");
  assert.match(r.headers.get("access-control-allow-headers"), /authorization/);
  // An unknown origin gets no CORS permission
  r = await fetch(base + "/api/meta", { headers: { origin: "https://evil.example" } });
  assert.equal(r.headers.get("access-control-allow-origin"), null);
  // App sign-up returns a token and sets no cookie
  r = await fetch(base + "/api/register", { method: "POST", headers: appHeaders, body: JSON.stringify({ email: "pho@test.org", password: "password123", name: "Pho", accept_terms: true }) });
  const j = await r.json();
  assert.ok(j.token && !r.headers.get("set-cookie"));
  const auth = { ...appHeaders, authorization: "Bearer " + j.token };
  assert.equal((await (await fetch(base + "/api/me", { headers: auth })).json()).user.email, "pho@test.org");
  // Register this phone, then receive a direct message: a push goes to the phone
  assert.equal((await fetch(base + "/api/devices", { method: "POST", headers: auth, body: JSON.stringify({ token: "apns-token-1", platform: "ios" }) })).status, 200);
  app.db.prepare("INSERT INTO devices (token, user_id, platform) VALUES ('stale', ?, 'android')").run(j.user.id);
  const sender = await register("quin");
  const room = (await call("quin", "POST", "/api/dm/" + j.user.id)).json.room;
  pushed.length = 0;
  await call("quin", "POST", `/api/rooms/${room}/messages`, { body: "Hi Pho, are you going to ESC?" });
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].note.title, "quin");
  assert.deepEqual(pushed[0].devices.map((d) => d.token).sort(), ["apns-token-1", "stale"]);
  assert.ok(!app.db.prepare("SELECT 1 FROM devices WHERE token = 'stale'").get(), "a token the service rejects is removed");
  // A phone set to Chinese gets Chinese notifications
  assert.equal((await fetch(base + "/api/devices", { method: "POST", headers: auth, body: JSON.stringify({ token: "apns-token-1", platform: "ios", lang: "zh" }) })).status, 200);
  assert.equal(app.db.prepare("SELECT lang FROM devices WHERE token = 'apns-token-1'").get().lang, "zh");
  pushed.length = 0;
  await call("quin", "POST", "/api/friends/" + j.user.id);
  await new Promise((res) => setTimeout(res, 50));
  const fr = pushed.find((p) => p.devices.some((d) => d.token === "apns-token-1"));
  assert.ok(fr && fr.note.zh && fr.devices[0].lang === "zh", "friend request push carries Chinese text and the phone's language");
  // The live stream accepts the token as a query parameter (EventSource can't send headers)
  const ctrl = new AbortController();
  const sr = await fetch(base + "/api/stream?access_token=" + j.token, { signal: ctrl.signal });
  assert.equal(sr.status, 200);
  ctrl.abort();
  // Only the stream accepts it in the address
  assert.equal((await (await fetch(base + "/api/me?access_token=" + j.token)).json()).user, null);
  void sender;
});

test("photo tags: self-tag counts at once, others need consent; shared history on profiles", async () => {
  const pia = await register("pia"), quinn = await register("quinn"), rex = await register("rex");
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
  const PAST = confs.find((c) => c.end < new Date().toISOString().slice(0, 10)) || CONF;
  for (const who of ["pia", "quinn"]) assert.equal((await call(who, "POST", `/api/conferences/${PAST.id}/attend`, { status: "going" })).status, 200);
  const photo = (await call("pia", "POST", `/api/conferences/${PAST.id}/photos?caption=group`, png)).json;

  // Tag myself: shows at once.
  let r = await call("pia", "POST", `/api/photos/${photo.id}/tags`, { user_id: pia.id });
  assert.equal(r.json.tags[0].status, "approved");
  // Rex doesn't follow this conference, so he can't be tagged in its photos.
  assert.equal((await call("pia", "POST", `/api/photos/${photo.id}/tags`, { user_id: rex.id })).status, 403);
  // Tag Quinn: waits for Quinn.
  r = await call("pia", "POST", `/api/photos/${photo.id}/tags`, { user_id: quinn.id });
  assert.equal(r.json.tags.find((t) => t.user.id === quinn.id).status, "pending");
  const seen = (await call("rex", "GET", `/api/conferences/${PAST.id}`)).json.photos.find((p) => p.id === photo.id);
  assert.ok(seen, "photo ids in the conference album are photo ids");
  assert.equal(seen.tags.length, 1, "others don't see pending tags");
  assert.equal((await call("quinn", "GET", "/api/me")).json.pending.tags, 1);
  assert.equal((await call("quinn", "GET", "/api/me/tags")).json.pending[0].id, photo.id);
  // Only Quinn can approve.
  assert.equal((await call("pia", "POST", `/api/photos/${photo.id}/tags/${quinn.id}/approve`)).status, 403);
  assert.equal((await call("quinn", "POST", `/api/photos/${photo.id}/tags/${quinn.id}/approve`)).status, 200);
  assert.equal((await call("quinn", "GET", "/api/me")).json.pending.tags, 0);

  // Pia's view of Quinn: the conference they both went to and their photo together.
  const prof = (await call("pia", "GET", `/api/users/${quinn.id}`)).json;
  assert.ok(prof.together.conferences.some((c) => c.id === PAST.id));
  assert.equal(prof.together.photos[0].id, photo.id);
  assert.equal(prof.photos[0].id, photo.id, "the photo shows on Quinn's profile");
  assert.equal((await call("quinn", "GET", `/api/users/${quinn.id}`)).json.together, null, "no 'together' on your own profile");

  // Rex can't remove someone else's tag; Quinn can remove her own.
  assert.equal((await call("rex", "DELETE", `/api/photos/${photo.id}/tags/${quinn.id}`)).status, 403);
  assert.equal((await call("quinn", "DELETE", `/api/photos/${photo.id}/tags/${quinn.id}`)).status, 200);
  assert.equal((await call("pia", "GET", `/api/users/${quinn.id}`)).json.together.photos.length, 0);
  // Blocked people can't tag each other.
  await call("quinn", "POST", `/api/blocks/${pia.id}`);
  assert.equal((await call("pia", "POST", `/api/photos/${photo.id}/tags`, { user_id: quinn.id })).status, 403);
});

test("friends: request, accept, relation needs the other's confirmation; advisor shows on both profiles", async () => {
  const prof = await register("prof"), stu = await register("stu");
  let r = await call("prof", "POST", `/api/friends/${stu.id}`, { relation: "student" }); // "stu is my student"
  assert.equal(r.json.status, "outgoing");
  assert.equal((await call("stu", "GET", "/api/me")).json.pending.friends, 1);
  r = await call("stu", "GET", "/api/friends");
  assert.equal(r.json.incoming[0].user.id, prof.id);
  r = await call("stu", "POST", `/api/friends/${prof.id}`, {}); // accepting = asking back
  assert.equal(r.json.status, "friends");
  assert.equal(r.json.relation, "advisor", "from stu's side, prof is the advisor");
  assert.equal(r.json.relation_ok, false);
  // Not public until stu confirms.
  assert.equal((await call("x", "GET", `/api/users/${stu.id}`)).json.relations.advisors.length, 0);
  assert.equal((await call("prof", "POST", `/api/friends/${stu.id}/relation/confirm`)).status, 404, "the proposer can't confirm");
  assert.equal((await call("stu", "POST", `/api/friends/${prof.id}/relation/confirm`)).json.relation_ok, true);
  assert.equal((await call("x", "GET", `/api/users/${stu.id}`)).json.relations.advisors[0].id, prof.id);
  assert.equal((await call("x", "GET", `/api/users/${prof.id}`)).json.relations.students[0].id, stu.id);
  assert.equal((await call("x", "GET", `/api/users/${prof.id}`)).json.friend_count, 1);
  // A photo of the two of them, outside any conference: stu confirms it.
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
  const ph = (await call("prof", "POST", `/api/friends/${stu.id}/photos?caption=lab`, png)).json;
  await call("stu", "POST", `/api/photos/${ph.id}/tags/${stu.id}/approve`);
  assert.equal((await call("prof", "GET", `/api/users/${stu.id}`)).json.together.photos[0].id, ph.id);
  // Changing the relation needs confirming again; removing the friend removes it.
  await call("stu", "PUT", `/api/friends/${prof.id}/relation`, { relation: "coauthor" });
  assert.equal((await call("x", "GET", `/api/users/${stu.id}`)).json.relations.advisors.length, 0);
  await call("prof", "DELETE", `/api/friends/${stu.id}`);
  assert.equal((await call("stu", "GET", `/api/users/${prof.id}`)).json.friendship.status, "none");
});

test("invitations: on-site invite joins the conference and the group; a link signs people up into it", async () => {
  const host = await register("host"), guest = await register("guest");
  const UP = confs.find((c) => c.start > new Date().toISOString().slice(0, 10) && c.id !== CONF.id) || CONF;
  let r = await call("host", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [guest.id], group: "new", group_title: "Host's group" });
  assert.equal(r.json.sent, 1);
  const gid = r.json.group_id;
  assert.ok(gid, "a travel group was started");
  assert.equal((await call("guest", "GET", "/api/me")).json.pending.invites, 1);
  const inv = (await call("guest", "GET", "/api/invites")).json.invites[0];
  assert.equal(inv.group.title, "Host's group");
  r = await call("guest", "POST", `/api/invites/${inv.id}/accept`, { status: "going" });
  assert.equal(r.json.room, "group:" + gid);
  const detail = (await call("guest", "GET", `/api/conferences/${UP.id}`)).json;
  assert.equal(detail.status, "going");
  assert.ok(detail.groups.find((g) => g.id === gid).joined);

  // Invitation link: someone new signs up from it.
  r = await call("host", "POST", `/api/conferences/${UP.id}/invite-link`, { group: "mine" });
  const token = r.json.token;
  assert.equal(r.json.group_id, gid);
  assert.equal((await call("anon", "GET", `/api/join/${token}`)).json.invite.from.id, host.id);
  assert.equal((await fetch(base + "/j/" + token, { redirect: "manual" })).headers.get("location"), "/#/join/" + token);
  r = await call("newbie", "POST", "/api/register", { email: "newbie@test.org", password: "password123", name: "newbie", accept_terms: true, invite: token });
  assert.equal(r.json.joined.room, "group:" + gid);
  assert.equal((await call("newbie", "GET", `/api/users/${host.id}`)).json.friendship.status, "friends");
  assert.equal((await call("newbie", "GET", `/api/conferences/${UP.id}`)).json.status, "going");
  assert.equal((await call("anon", "GET", "/api/join/not-a-real-token")).status, 404);
});

test("invitations and blocking: hidden, uncounted and can't be accepted; links stop when either side blocks or the inviter is suspended", async () => {
  const UP = confs.find((c) => c.start > new Date().toISOString().slice(0, 10) && c.id !== CONF.id) || CONF;
  const ivo = await register("ivo"), jud = await register("jud");
  let r = await call("ivo", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [jud.id], group: "new" });
  assert.equal(r.json.sent, 1);
  const inv = (await call("jud", "GET", "/api/invites")).json.invites[0];
  // Jud blocks Ivo: the invitation leaves her list and her badge, and saying yes is refused.
  await call("jud", "POST", `/api/blocks/${ivo.id}`);
  assert.equal((await call("jud", "GET", "/api/invites")).json.invites.length, 0);
  assert.equal((await call("jud", "GET", "/api/me")).json.pending.invites, 0, "the badge matches the list");
  assert.equal((await call("jud", "POST", `/api/invites/${inv.id}/accept`, { status: "going" })).json.error, "blocked");
  assert.equal((await call("jud", "GET", `/api/conferences/${UP.id}`)).json.status, null, "nothing changed for Jud");
  // Neither side can send a new one.
  assert.equal((await call("ivo", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [jud.id] })).json.sent, 0);
  assert.equal((await call("jud", "POST", `/api/conferences/${UP.id}/invites`, { user_ids: [ivo.id] })).json.sent, 0);
  // Ivo's link doesn't work for Jud either: no conference, no group, no friendship.
  const token = (await call("ivo", "POST", `/api/conferences/${UP.id}/invite-link`, { group: "mine" })).json.token;
  assert.equal((await call("jud", "POST", `/api/join/${token}`, { status: "going" })).json.error, "blocked");
  assert.ok(!(await call("jud", "GET", `/api/conferences/${UP.id}`)).json.groups.some((g) => g.joined));
  // Unblocked, the old invitation can be answered once.
  await call("jud", "DELETE", `/api/blocks/${ivo.id}`);
  assert.equal((await call("jud", "POST", `/api/invites/${inv.id}/accept`, { status: "interested" })).status, 200);
  assert.equal((await call("jud", "POST", `/api/invites/${inv.id}/accept`, { status: "going" })).json.error, "invite_answered");
  assert.equal((await call("jud", "GET", `/api/conferences/${UP.id}`)).json.status, "interested", "an invitation can be accepted as just interested");
  // A suspended inviter's link stops working, and signing up through it still creates the account.
  app.db.prepare("UPDATE users SET banned = 1 WHERE id = ?").run(ivo.id);
  assert.equal((await call("anon", "GET", `/api/join/${token}`)).status, 404);
  r = await call("kai", "POST", "/api/register", { email: "kai@test.org", password: "password123", name: "kai", accept_terms: true, invite: token });
  assert.equal(r.status, 200);
  assert.equal(r.json.joined, null);
});

test("app links: association files only once configured", async () => {
  assert.equal((await fetch(base + "/.well-known/apple-app-site-association")).status, 404);
  assert.equal((await fetch(base + "/.well-known/assetlinks.json")).status, 404);
  process.env.APPLE_TEAM_ID = "ABCDE12345";
  process.env.ANDROID_CERT_SHA256 = Array(32).fill("AB").join(":");
  try {
    const a = await (await fetch(base + "/.well-known/apple-app-site-association")).json();
    assert.deepEqual(a.applinks.details[0].appIDs, ["ABCDE12345.com.confeine.app"]);
    assert.ok(a.applinks.details[0].components.some((c) => c["/"] === "/k/*"));
    const g = await (await fetch(base + "/.well-known/assetlinks.json")).json();
    assert.equal(g[0].target.package_name, "com.confeine.app");
    assert.equal(g[0].target.sha256_cert_fingerprints.length, 1);
  } finally { delete process.env.APPLE_TEAM_ID; delete process.env.ANDROID_CERT_SHA256; }
});
