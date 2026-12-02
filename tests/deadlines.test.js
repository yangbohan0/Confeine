"use strict";
// Submission deadlines: CFP calendar, follows, reminders, emails and the calendar feed. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { category, parseLead } = require("../server/deadlines.js");

const DAY = 864e5;
let server, base, app;
const jar = {};
const outbox = [], pushed = [];
const mailer = { configured: () => true, async sendMail(m) { outbox.push(m); return true; } };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-deadlines-"));
const T0 = Date.now();
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, headers: r.headers, text };
}
async function register(who, extra = {}) {
  const r = await call(who, "POST", "/api/register", Object.assign({ email: who + "@test.org", password: "password123", name: who, accept_terms: true }, extra));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}

let ED, SERIES;
before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, adminEmails: "boss@test.org", limitFactor: 100, mailer, emailTimer: false,
    publicUrl: "https://confeine.test", emailDelayMs: 0, emailGapMs: 0,
    pusher: { enabled: {}, send: async (devices, note) => { pushed.push(note); return []; } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  // A test conference with deadlines a few days from now.
  await register("boss");
  const s = await call("boss", "POST", "/api/admin/series", { acronym: "ZZTC", name: "Zeta Test Conference", field: "cs", sub: "AI", website: "https://zztc.example.org",
    edition: { start: day(T0 + 60 * DAY), end: day(T0 + 63 * DAY), city: "Kuala Lumpur", country: "MY", link: "https://zztc.example.org/2027" } });
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const d = await call("boss", "GET", "/api/admin/series/" + s.json.id);
  ED = d.json.editions[0].id; SERIES = d.json.series.key;
  const r = await call("boss", "PUT", `/api/admin/editions/${ED}/deadlines`, { deadlines: [
    { type: "abstract", utc: iso(T0 + 5 * DAY) }, { type: "paper", utc: iso(T0 + 12 * DAY) }, { type: "camera-ready", day: day(T0 + 45 * DAY) }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.deadlines.length, 3);
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("deadline names are sorted into kinds; reminder days are cleaned", () => {
  assert.equal(category("paper"), "paper");
  assert.equal(category("late-breaking abstract"), "abstract");
  assert.equal(category("camera-ready"), "camera");
  assert.equal(category("Notification of acceptance"), "notification");
  assert.equal(category("special session proposal"), "proposal");
  assert.equal(category("registration"), "registration");
  assert.equal(category("clinical case"), "other");
  assert.deepEqual(parseLead("1,7,7,99,30"), [30, 7, 1]);
});

test("only admins edit deadlines; bad dates are refused", async () => {
  await register("eve");
  assert.equal((await call("eve", "PUT", `/api/admin/editions/${ED}/deadlines`, { deadlines: [] })).status, 403);
  assert.equal((await call("boss", "PUT", `/api/admin/editions/${ED}/deadlines`, { deadlines: [{ type: "paper", day: "2027-13-40" }] })).status, 400);
});

test("the calendar lists deadlines for everyone; filters by field and kind; 'mine' needs sign-in", async () => {
  const all = await call("x", "GET", "/api/deadlines?scope=all&field=cs&sub=AI&q=zztc");
  assert.equal(all.status, 200);
  assert.deepEqual(all.json.items.map((i) => i.cat), ["abstract", "paper", "camera"]);
  assert.equal(all.json.conferences[ED].acronym, "ZZTC");
  assert.equal((await call("x", "GET", "/api/deadlines?scope=all&q=zztc&cat=paper")).json.items.length, 1);
  // A month window can reach back into the past.
  const wide = await call("x", "GET", `/api/deadlines?scope=all&q=zztc&from=${day(T0 + 10 * DAY)}&to=${day(T0 + 20 * DAY)}`);
  assert.deepEqual(wide.json.items.map((i) => i.cat), ["paper"]);
  assert.equal((await call("x", "GET", "/api/deadlines?scope=mine")).status, 401);
});

test("follow a conference: it shows as mine, gets one reminder per reminder day, on the badge, by push and by email", async () => {
  const ann = await register("ann");
  await call("ann", "POST", "/api/devices", { token: "ann-phone", platform: "ios" });
  assert.deepEqual((await call("ann", "GET", "/api/deadlines?scope=mine")).json.items, []);
  assert.equal((await call("ann", "POST", "/api/me/cfp/follow/nope-cs")).status, 404);
  assert.equal((await call("ann", "POST", `/api/me/cfp/follow/${SERIES}`)).status, 200);
  const mine = (await call("ann", "GET", "/api/deadlines?scope=mine")).json.items;
  assert.equal(mine.length, 3);
  assert.ok(mine.every((i) => i.why === "follow" && i.followed));
  const cfp = (await call("ann", "GET", "/api/me/cfp")).json;
  assert.deepEqual(cfp.lead, [7, 1]);
  assert.equal(cfp.series[0].conf.id, ED);

  // Following already made the 7-day reminder for the abstract deadline (5 days away), and only that one.
  let alerts = (await call("ann", "GET", "/api/me/alerts")).json.alerts;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].cat, "abstract");
  assert.equal(alerts[0].lead, 7);
  assert.equal((await call("ann", "GET", "/api/me")).json.pending.deadlines, 1);
  assert.ok(pushed.some((n) => /ZZTC 2027: abstract deadline closes in 5 days/.test(n.body)));
  app.runDeadlines(Date.now());
  assert.equal((await call("ann", "GET", "/api/me/alerts")).json.alerts.length, 1, "no duplicates");

  // Four and a half days later: the 1-day reminder.
  app.runDeadlines(T0 + 4.5 * DAY);
  alerts = (await call("ann", "GET", "/api/me/alerts")).json.alerts;
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].lead, 1);

  await call("ann", "POST", "/api/me/alerts/seen");
  assert.equal((await call("ann", "GET", "/api/me")).json.pending.deadlines, 0);

  await app.flushEmails(Date.now() + 1000);
  const mail = outbox.find((m) => m.to === "ann@test.org");
  assert.ok(mail, "emailed");
  assert.match(mail.subject, /deadline reminder|ZZTC/);
  assert.match(mail.text, /ZZTC 2027/);
  assert.match(mail.text, /k=deadline/);
});

test("reminders for a conference I unfollowed are not emailed", async () => {
  await register("bea");
  await call("bea", "POST", `/api/me/cfp/follow/${SERIES}`);
  await call("bea", "DELETE", `/api/me/cfp/follow/${SERIES}`);
  await app.flushEmails(Date.now() + 1000);
  assert.equal(outbox.filter((m) => m.to === "bea@test.org").length, 0);
  assert.equal((await call("bea", "GET", "/api/deadlines?scope=mine")).json.items.length, 0);
});

test("conferences I attend count unless I switch that off; reminder days and email can be changed", async () => {
  await register("cy");
  await call("cy", "POST", `/api/conferences/${ED}/attend`, { status: "going" });
  assert.ok((await call("cy", "GET", "/api/deadlines?scope=mine")).json.items.every((i) => i.why === "attend"));
  const s = (await call("cy", "PUT", "/api/me/cfp", { attending: false, lead: [14, 3, 99], email: false })).json;
  assert.equal(s.attending, false);
  assert.deepEqual(s.lead, [14, 3]);
  assert.equal(s.email, false);
  assert.equal((await call("cy", "GET", "/api/me")).json.user.email_prefs.deadline, false, "same switch as the email settings");
  assert.equal((await call("cy", "GET", "/api/deadlines?scope=mine")).json.items.length, 0);
});

test("subscribed fields get a weekly round-up, not one reminder per deadline", async () => {
  await register("dan");
  const s = (await call("dan", "PUT", "/api/me/cfp", { fields: [{ field: "cs", sub: "AI" }, { field: "cs", sub: "AI" }, { field: "nope" }] })).json;
  assert.deepEqual(s.fields, [{ field: "cs", sub: "AI" }]);
  assert.equal((await call("dan", "GET", "/api/deadlines?scope=mine&q=zztc")).json.items.length, 0, "fields stay out of my calendar");
  app.runDeadlines(Date.now());
  let alerts = (await call("dan", "GET", "/api/me/alerts")).json.alerts;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "digest");
  assert.ok(alerts[0].items.some((x) => x.conf_id === ED));
  app.runDeadlines(Date.now() + 2 * DAY);
  assert.equal((await call("dan", "GET", "/api/me/alerts")).json.alerts.length, 1, "once a week");
  app.runDeadlines(Date.now() + 7 * DAY);
  assert.equal((await call("dan", "GET", "/api/me/alerts")).json.alerts.length, 2);
});

test("private calendar feed for Google, Apple and Outlook; resetting the link stops the old one", async () => {
  await register("fay");
  await call("fay", "POST", `/api/me/cfp/follow/${SERIES}`);
  const cal = (await call("fay", "GET", "/api/me/cfp")).json.calendar;
  assert.match(cal.feed, /^https:\/\/confeine\.test\/cal\/[\w-]+\.ics$/);
  assert.match(cal.webcal, /^webcal:\/\/confeine\.test\/cal\//);
  assert.ok(cal.google.startsWith("https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2F"));
  assert.ok(cal.outlook.startsWith("https://outlook.live.com/calendar/0/addfromweb?url=https%3A%2F%2F"));
  const feedPath = new URL(cal.feed).pathname;
  const r = await fetch(base + feedPath);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/calendar/);
  const ics = await r.text();
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /SUMMARY:ZZTC 2027 · Abstract deadline/);
  assert.match(ics, /SUMMARY:ZZTC 2027 · Camera-ready/);
  assert.match(ics, /TRIGGER:-P7D/);
  assert.match(ics, /DTSTART;VALUE=DATE:/, "the conference itself as an all-day event");
  assert.ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "lines are folded");
  const fresh = (await call("fay", "POST", "/api/me/cfp/calendar/reset")).json.calendar;
  assert.notEqual(fresh.feed, cal.feed);
  assert.equal((await fetch(base + feedPath)).status, 404);
  assert.equal((await fetch(base + new URL(fresh.feed).pathname)).status, 200);
  assert.equal((await fetch(base + "/cal/short.ics")).status, 404);
});

test("submissions opening: its own kind, one reminder on the day it opens; reminders name the conference dates too", async () => {
  const s = await call("boss", "POST", "/api/admin/series", { acronym: "OPNC", name: "Opening Test Conference", field: "cs", sub: "AI",
    edition: { start: day(T0 + 200 * DAY), end: day(T0 + 203 * DAY), city: "Penang", country: "MY", link: "https://opnc.example.org" } });
  const d = await call("boss", "GET", "/api/admin/series/" + s.json.id);
  const ed = d.json.editions[0].id;
  const r = await call("boss", "PUT", `/api/admin/editions/${ed}/deadlines`, { deadlines: [{ type: "submission-open", day: day(T0 + 2 * DAY) }, { type: "abstract", utc: iso(T0 + 40 * DAY) }] });
  assert.equal(r.json.deadlines[0].utc, day(T0 + 2 * DAY) + "T12:00:00Z", "opens at 00:00 Anywhere on Earth");
  assert.equal((await call("x", "GET", "/api/deadlines?scope=all&q=opnc&cat=open")).json.items.length, 1);
  await register("gil");
  await call("gil", "POST", `/api/conferences/${ed}/attend`, { status: "interested" });
  app.runDeadlines(Date.now());
  assert.equal((await call("gil", "GET", "/api/me/alerts")).json.alerts.length, 0, "not open yet");
  app.runDeadlines(T0 + 3 * DAY);
  const alerts = (await call("gil", "GET", "/api/me/alerts")).json.alerts;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].cat, "open");
  app.runDeadlines(T0 + 3.5 * DAY);
  assert.equal((await call("gil", "GET", "/api/me/alerts")).json.alerts.length, 1, "once");
  await app.flushEmails(T0 + 3.5 * DAY);
  const mail = outbox.find((m) => m.to === "gil@test.org");
  assert.ok(mail, "emailed");
  assert.match(mail.text, /OPNC \d{4}: submissions are open, due \d+ \w+ \d{4} \(conference /);
});

test("new conferences in my field: signing up with a field subscribes to it; a daily email lists what was added", async () => {
  const hy = await register("hy", { field: "cs", sub: "HI" });
  assert.deepEqual((await call("hy", "GET", "/api/me/cfp")).json.fields, [{ field: "cs", sub: "HI" }]);
  assert.equal((await call("hy", "GET", "/api/me")).json.user.email_prefs.newconf, true);
  app.runDeadlines(Date.now()); // the daily check has a starting point
  await new Promise((r) => setTimeout(r, 1100));
  const s = await call("boss", "POST", "/api/admin/series", { acronym: "NEWHCI", name: "New HCI Conference", field: "cs", sub: "HI",
    edition: { start: day(T0 + 120 * DAY), end: day(T0 + 122 * DAY), city: "Ipoh", country: "MY" } });
  assert.equal(s.status, 200);
  await call("boss", "POST", "/api/admin/series", { acronym: "OTHERF", name: "Other Field Conference", field: "med",
    edition: { start: day(T0 + 120 * DAY), end: day(T0 + 122 * DAY) } });
  app.runDeadlines(Date.now() + 3600e3);
  assert.equal((await call("hy", "GET", "/api/me/alerts")).json.alerts.filter((a) => a.kind === "newconf").length, 0, "once a day");
  const r = app.runDeadlines(Date.now() + 21 * 3600e3);
  assert.ok(r.newconf >= 1);
  const j = (await call("hy", "GET", "/api/me/alerts")).json;
  const nc = j.alerts.find((a) => a.kind === "newconf");
  assert.ok(nc);
  assert.deepEqual(nc.items.map((x) => j.conferences[x.conf_id].acronym), ["NEWHCI"]);
  await app.flushEmails(Date.now() + 22 * 3600e3);
  const mail = outbox.find((m) => m.to === "hy@test.org");
  assert.match(mail.text, /New conference in your field: NEWHCI \d{4} \(conference /);
  assert.match(mail.text, /k=newconf/);
});
