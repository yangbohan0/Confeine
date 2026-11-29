"use strict";
// At the conference: programme and my schedule, reminders and change alerts, who's here and meetups,
// business cards. The clock is fixed to the second morning of SIGGRAPH Asia 2026 in Kuala Lumpur. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { zonedToUtc, utcToWall } = require("../server/onsite.js");

const CONF = "siggrapha26"; // 2026-12-01 to 2026-12-04, Kuala Lumpur
let server, base, app, clock = Date.parse("2026-12-02T01:00:00Z"); // 09:00 in KL
const pushed = [];
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-onsite-"));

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
  app.db.prepare("INSERT INTO devices (token, user_id, platform) VALUES (?, ?, 'ios')").run("dev-" + who, r.json.user.id);
  return r.json.user;
}
const pushesTo = (who) => pushed.filter((p) => p.devices.some((d) => d.token === "dev-" + who)).map((p) => p.note);

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, limitFactor: 100, adminEmails: "boss@test.org",
    clock: () => clock, pusher: { enabled: {}, send: async (devices, note) => { pushed.push({ devices, note }); return []; } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("time zone helpers convert local conference time both ways", () => {
  assert.equal(new Date(zonedToUtc("2026-12-02T09:30", "Asia/Kuala_Lumpur")).toISOString(), "2026-12-02T01:30:00.000Z");
  assert.equal(new Date(zonedToUtc("2026-07-01T09:00", "Europe/London")).toISOString(), "2026-07-01T08:00:00.000Z", "summer time");
  assert.equal(utcToWall(Date.parse("2026-12-02T01:30:00Z"), "Asia/Kuala_Lumpur"), "2026-12-02T09:30");
});

test("programme: admins import talks in local time; others can't", async () => {
  const p = await call("boss", "GET", `/api/admin/programme/${CONF}`);
  assert.equal(p.json.tz_guess, "Asia/Kuala_Lumpur");
  assert.equal((await call("anon", "GET", `/api/admin/programme/${CONF}`)).status, 401);
  const talks = [
    { start: "2026-12-02T10:00", end: "2026-12-02T11:00", room: "Hall A", kind: "keynote", title: "Neural Rendering at Scale", speakers: "Ada Lovelace" },
    { start: "2026-12-02T11:30", end: "2026-12-02T12:00", room: "Room 301", title: "Gaussian Splats for Everyone", session: "Rendering I" },
    { start: "2026-12-03T09:00", end: "2026-12-03T09:30", room: "Room 302", title: "Day Three Talk" },
  ];
  const r = await call("boss", "POST", `/api/admin/programme/${CONF}/talks`, { talks, tz: "Asia/Kuala_Lumpur" });
  assert.equal(r.json.added, 3, JSON.stringify(r.json));
  const prog = (await call("anon", "GET", `/api/conferences/${CONF}/programme`)).json;
  assert.equal(prog.tz, "Asia/Kuala_Lumpur");
  assert.equal(prog.talks[0].start, "2026-12-02T02:00:00Z");
  assert.deepEqual(prog.rooms, ["Hall A", "Room 301", "Room 302"]);
  assert.equal((await call("anon", "POST", `/api/admin/programme/${CONF}/talks`, { talks })).status, 401);
  assert.equal((await call("boss", "POST", `/api/admin/programme/${CONF}/talks`, { talks: [{ title: "x", start: "2026-12-02T10:00", end: "2026-12-02T09:00" }] })).status, 400);
});

test("my schedule: saving, reminders before a talk, and alerts when a saved talk changes", async () => {
  const ana = await register("ana"), ben = await register("ben");
  const prog = (await call("ana", "GET", `/api/conferences/${CONF}/programme`)).json;
  const keynote = prog.talks.find((t) => t.kind === "keynote"), splats = prog.talks.find((t) => t.title.startsWith("Gaussian"));
  await call("ana", "POST", `/api/talks/${keynote.id}/save`);
  await call("ana", "POST", `/api/talks/${splats.id}/save`);
  await call("ben", "POST", `/api/talks/${splats.id}/save`);
  const mine = (await call("ana", "GET", `/api/me/schedule?conf=${CONF}`)).json;
  assert.deepEqual(mine.items.map((i) => i.talk.id), [keynote.id, splats.id]);
  assert.equal(mine.remind_minutes, 10);
  assert.equal((await call("ana", "GET", "/api/me")).json.attendance[CONF], "interested", "saving a talk marks the conference");

  // Reminder: 10 minutes before the 10:00 keynote, once.
  clock = Date.parse("2026-12-02T01:49:00Z");
  assert.equal(app.onsiteTick(clock).sent, 0);
  clock = Date.parse("2026-12-02T01:51:00Z");
  assert.equal(app.onsiteTick(clock).sent, 1);
  assert.match(pushesTo("ana").at(-1).title, /In 9 min/);
  assert.equal(app.onsiteTick(clock).sent, 0, "not twice");
  // Ben turned reminders off.
  await call("ben", "PUT", "/api/me/schedule/settings", { remind_minutes: 0 });
  assert.equal((await call("ben", "PUT", "/api/me/schedule/settings", { remind_minutes: 7 })).status, 400);

  // The splats talk moves room and time: both savers are told, and it shows as changed until seen.
  const before = pushed.length;
  const r = await call("boss", "PUT", `/api/admin/talks/${splats.id}`, { room: "Hall B", start: "2026-12-02T14:00" });
  assert.equal(r.json.notified, 2);
  assert.equal(r.json.talk.end, "2026-12-02T06:30:00Z", "keeps its length");
  assert.equal(pushed.length - before, 2);
  assert.match(pushesTo("ben").at(-1).body, /Now in Hall B · New time .*14:00/);
  let s = (await call("ana", "GET", `/api/me/schedule?conf=${CONF}`)).json;
  const it = s.items.find((i) => i.talk.id === splats.id);
  assert.equal(it.talk.changed.room.from, "Room 301");
  assert.equal(it.talk.changed.time.from, "2026-12-02T03:30:00Z");
  assert.equal(s.unseen, 1);
  await call("ana", "POST", "/api/me/schedule/seen", { conf: CONF });
  clock += 1000;
  assert.equal((await call("ana", "GET", `/api/me/schedule?conf=${CONF}`)).json.unseen, 0);
  // Editing only the title tells nobody.
  assert.equal((await call("boss", "PUT", `/api/admin/talks/${splats.id}`, { title: "Gaussian Splats for Everyone (v2)" })).json.notified, 0);
  // Cancelling does, and a cancelled talk gets no reminder.
  await call("boss", "PUT", `/api/admin/talks/${splats.id}`, { status: "cancelled" });
  assert.match(pushesTo("ben").at(-1).body, /^Cancelled/);
  clock = Date.parse("2026-12-02T05:55:00Z");
  assert.equal(app.onsiteTick(clock).sent, 0);
  // Unsaving.
  await call("ana", "DELETE", `/api/talks/${keynote.id}/save`);
  assert.equal((await call("ana", "GET", `/api/me/schedule?conf=${CONF}`)).json.items.length, 1);
  clock = Date.parse("2026-12-02T01:00:00Z");
});

test("who's here: only during the conference, friends-only visibility, blocks hide people both ways", async () => {
  const cat = await register("cat"), dan = await register("dan"), eve = await register("eve");
  clock = Date.parse("2026-11-20T00:00:00Z");
  assert.equal((await call("cat", "PUT", `/api/conferences/${CONF}/presence`, {})).status, 409, "too early");
  assert.equal((await call("cat", "GET", `/api/conferences/${CONF}/here`)).json.open, false);
  clock = Date.parse("2026-12-02T01:00:00Z");
  assert.equal((await call("anon", "GET", `/api/conferences/${CONF}/here`)).status, 401);

  await call("cat", "PUT", `/api/conferences/${CONF}/presence`, { visible: "everyone", note: "Ask me about splats" });
  await call("dan", "PUT", `/api/conferences/${CONF}/presence`, { visible: "friends", open: false });
  assert.equal((await call("cat", "GET", "/api/me")).json.attendance[CONF], "going", "being here means going");
  let seen = (await call("eve", "GET", `/api/conferences/${CONF}/here`)).json.people.map((p) => p.user.name);
  assert.ok(seen.includes("cat") && !seen.includes("dan"), "dan is visible to friends only");
  // dan and eve become friends: eve now sees dan.
  await call("dan", "POST", `/api/friends/${eve.id}`, {});
  await call("eve", "POST", `/api/friends/${dan.id}`, {});
  seen = (await call("eve", "GET", `/api/conferences/${CONF}/here`)).json.people;
  assert.equal(seen.find((p) => p.user.name === "dan").friends, true);
  // Blocks hide people both ways.
  await call("cat", "POST", `/api/blocks/${eve.id}`);
  assert.ok(!(await call("eve", "GET", `/api/conferences/${CONF}/here`)).json.people.some((p) => p.user.name === "cat"));
  assert.ok(!(await call("cat", "GET", `/api/conferences/${CONF}/here`)).json.people.some((p) => p.user.name === "eve"));
  // Leaving.
  await call("dan", "DELETE", `/api/conferences/${CONF}/presence`);
  assert.ok(!(await call("eve", "GET", `/api/conferences/${CONF}/here`)).json.people.some((p) => p.user.name === "dan"));
});

test("meetups: ask someone here, accept or decline, reminders; closed and blocked cases refused", async () => {
  const fay = await register("fay"), gus = await register("gus"), hal = await register("hal");
  const at = "2026-12-02T07:00:00Z"; // 15:00 in KL
  // gus isn't marked as here yet.
  assert.equal((await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: gus.id, start: at })).status, 404);
  await call("gus", "PUT", `/api/conferences/${CONF}/presence`, { visible: "everyone" });
  await call("hal", "PUT", `/api/conferences/${CONF}/presence`, { visible: "everyone", open: false });
  assert.equal((await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: hal.id, start: at })).status, 409, "hal isn't taking requests");
  assert.equal((await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: gus.id, start: "2026-12-20T07:00:00Z" })).status, 400, "after the conference");
  const r = await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: gus.id, start: at, minutes: 30, place: "Coffee area", note: "Your splats paper" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: gus.id, start: at })).status, 409, "one open request at a time");
  assert.equal((await call("gus", "GET", "/api/me")).json.pending.meetings, 1);
  assert.match(pushesTo("gus").at(-1).body, /would like to meet at ACM SIGGRAPH ASIA 2026, .*15:00 · Coffee area/);
  assert.equal((await call("gus", "GET", "/api/meetings")).json.incoming[0].with.name, "fay");
  // Only gus can accept; fay can withdraw.
  assert.equal((await call("fay", "POST", `/api/meetings/${r.json.meeting.id}/accept`)).status, 403);
  const acc = await call("gus", "POST", `/api/meetings/${r.json.meeting.id}/accept`, { reply: "See you there" });
  assert.equal(acc.json.meeting.status, "accepted");
  assert.equal((await call("gus", "GET", "/api/me")).json.pending.meetings, 0);
  assert.match(pushesTo("fay").at(-1).body, /accepted your meeting/);
  assert.equal((await call("gus", "POST", `/api/meetings/${r.json.meeting.id}/decline`)).status, 409, "already answered");
  // It's in both schedules.
  const fs1 = (await call("fay", "GET", `/api/me/schedule?conf=${CONF}`)).json;
  assert.equal(fs1.items.find((i) => i.type === "meeting").meeting.with.name, "gus");
  // Reminder to both, 10 minutes before.
  clock = Date.parse("2026-12-02T06:51:00Z");
  assert.equal(app.onsiteTick(clock).sent, 2);
  assert.match(pushesTo("gus").at(-1).title, /Meeting in 9 min/);
  assert.equal(app.onsiteTick(clock).sent, 0);
  clock = Date.parse("2026-12-02T01:00:00Z");
  // A block ends it: requests are refused and the meeting disappears.
  await call("gus", "POST", `/api/blocks/${fay.id}`);
  assert.equal((await call("fay", "GET", `/api/conferences/${CONF}/here`)).json.meetings.length, 0);
  assert.equal((await call("fay", "POST", `/api/conferences/${CONF}/meetings`, { to: gus.id, start: at })).status, 404);
  assert.equal((await call("fay", "POST", `/api/meetings/${r.json.meeting.id}/cancel`)).status, 403);
});

test("business cards: a live QR code exchanges cards and makes friends; a permanent link only saves and asks", async () => {
  const ivy = await register("ivy"), jon = await register("jon"), kay = await register("kay");
  await call("ivy", "PUT", "/api/me", { title: "Associate Professor", institution: "Universiti Malaya" });
  const mine = (await call("ivy", "GET", "/api/me/card")).json;
  assert.equal(mine.card.institution, "Universiti Malaya");
  assert.ok(mine.live_token && mine.link_token);
  // Anyone can view the card from the code.
  const view = await call("anon", "GET", `/api/cards/${mine.live_token}`);
  assert.equal(view.json.card.name, "ivy");
  assert.equal(view.json.live, true);
  assert.equal(view.json.card.contact, null, "no email for people who aren't signed in");
  // Jon scans it: both saved, friends straight away.
  const ex = await call("jon", "POST", `/api/cards/${mine.live_token}/exchange`, {});
  assert.equal(ex.json.friendship.status, "friends");
  assert.equal((await call("jon", "GET", "/api/me/cards")).json.cards[0].card.name, "ivy");
  const ivyCards = (await call("ivy", "GET", "/api/me/cards")).json.cards;
  assert.equal(ivyCards[0].card.name, "jon");
  assert.equal(ivyCards[0].via, "scan");
  assert.match(pushesTo("ivy").at(-1).body, /exchanged cards/);
  await call("ivy", "PUT", `/api/me/cards/${jon.id}`, { note: "Talk about a visit in March" });
  assert.equal((await call("ivy", "GET", "/api/me/cards")).json.cards[0].note, "Talk about a visit in March");
  // The code stops working after a few minutes; a tampered code never works.
  clock += 25 * 60e3;
  assert.equal((await call("kay", "POST", `/api/cards/${mine.live_token}/exchange`, {})).status, 410);
  const forged = mine.live_token.replace(/^[^.]+/, kay.id.toString(36));
  assert.equal((await call("anon", "GET", `/api/cards/${forged}`)).status, 404);
  // The permanent link: kay saves the card and sends a friend request that ivy has to accept.
  const link = await call("kay", "POST", `/api/cards/${mine.link_token}/exchange`, { friend: true });
  assert.equal(link.json.live, false);
  assert.equal(link.json.friendship.status, "outgoing");
  assert.ok(!(await call("ivy", "GET", "/api/me/cards")).json.cards.some((x) => x.card.name === "kay"), "a link doesn't put kay in ivy's cards");
  assert.equal((await call("ivy", "GET", "/api/me")).json.pending.friends, 1);
  // A new link turns off the old one.
  const fresh = (await call("ivy", "POST", "/api/me/card/link")).json.link_token;
  assert.notEqual(fresh, mine.link_token);
  assert.equal((await call("anon", "GET", `/api/cards/${mine.link_token}`)).status, 404);
  // Blocked people can't open each other's cards.
  await call("ivy", "POST", `/api/blocks/${kay.id}`);
  assert.equal((await call("kay", "GET", `/api/cards/${fresh}`)).status, 404);
  assert.ok(!(await call("kay", "GET", "/api/me/cards")).json.cards.length, "and ivy's card leaves kay's list");
  // Your own card can't be exchanged with yourself.
  assert.equal((await call("ivy", "POST", `/api/cards/${fresh}/exchange`, {})).status, 400);
  clock = Date.parse("2026-12-02T01:00:00Z");
});
