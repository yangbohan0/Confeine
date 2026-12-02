"use strict";
// Organizers submit their conference (with timeline and programme), admins review it, confirmed organizers
// propose updates that are shown as differences and keep the programme's saved talks. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

let server, base, app;
const jar = {}, pushed = [], mails = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-org-"));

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

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, limitFactor: 100, adminEmails: "boss@test.org",
    mailer: { configured: () => true, sendMail: async (m) => { mails.push(m); return true; } },
    pusher: { enabled: {}, send: async (devices, note) => { pushed.push({ devices, note }); return []; } } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
  await register("prof");
  await register("fan");
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const NEW = {
  acronym: "MySoil", name: "Malaysian Symposium on Soil Science", organizer: "Malaysian Society of Soil Science", field: "agri", mode: "in-person",
  start: "2027-08-10", end: "2027-08-12", city: "Serdang", country: "MY", venue: "Universiti Putra Malaysia, Serdang",
  about: "A three-day symposium on soil health.\n\nOpen to researchers and students.", link: "https://mysoil.example.org/2027",
  cfp_link: "https://mysoil.example.org/2027/call", reg_link: "https://mysoil.example.org/2027/register",
  deadlines: { "submission-open": "2027-02-01", abstract: "2027-04-30", notification: "2027-05-31" },
  fees: { currency: "MYR", items: [{ label: "International delegate", amount: 1200, tags: ["intl"] }, { label: "Local delegate", amount: 700, tags: ["local", "nonsense"] }, { label: "", amount: 1 }] },
  role: "chair", contact_name: "Prof. Example", contact_email: "chair@upm.example.edu",
  talks: [
    { start: "2027-08-10T09:00", end: "2027-08-10T10:00", room: "Main Hall", kind: "keynote", title: "Soil Health in the Tropics", speakers: "A. Keynote" },
    { start: "2027-08-10T10:30", end: "2027-08-10T10:50", room: "Room 2", kind: "talk", session: "Session A", title: "Peat Soils and Carbon", speakers: "B. Speaker" },
    { start: "2027-08-11T09:00", end: "", room: "Room 2", kind: "talk", title: "Rice Paddies Revisited", speakers: "C. Speaker" },
  ],
};

test("an organizer submits a full listing; it waits for review, then goes live with its details and programme", async () => {
  // Bad programme rows are pointed out by row number.
  const bad = await call("prof", "POST", "/api/submissions", Object.assign({}, NEW, { talks: [NEW.talks[0], { start: "nonsense", title: "x" }] }));
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "invalid_programme_row");
  assert.equal(bad.json.row, 2);
  // Submissions must open before the first deadline; deadlines can't fall after the conference.
  assert.equal((await call("prof", "POST", "/api/submissions", Object.assign({}, NEW, { deadlines: { "submission-open": "2027-05-01", abstract: "2027-04-30" } }))).json.error, "invalid_deadline_order");
  assert.equal((await call("prof", "POST", "/api/submissions", Object.assign({}, NEW, { deadlines: { paper: "2027-09-01" } }))).json.error, "invalid_deadline");
  // An organizer must leave a contact email.
  assert.equal((await call("prof", "POST", "/api/submissions", Object.assign({}, NEW, { contact_email: "" }))).json.error, "missing_contact_email");

  const s = await call("prof", "POST", "/api/submissions", NEW);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.equal(s.json.status, "pending");
  assert.equal(s.json.talks, 3);
  assert.ok(mails.some((m) => m.to === "boss@test.org" && /new conference submitted, MySoil 2027/.test(m.subject)), "admins are told");
  assert.equal((await call("anon", "GET", "/api/search?q=MySoil")).json.total, 0, "hidden until approved");

  // The sender can still change it while it waits.
  const put = await call("prof", "PUT", `/api/submissions/${s.json.id}`, Object.assign({}, NEW, { venue: "UPM Convention Centre" }));
  assert.equal(put.json.data.venue, "UPM Convention Centre");

  // The data center sees everything, including the private contact.
  const q = await call("boss", "GET", "/api/admin/submissions?status=pending");
  const item = q.json.submissions.find((x) => x.id === s.json.id);
  assert.equal(item.data.contact_email, "chair@upm.example.edu");
  assert.equal(item.data.talks.length, 3);
  assert.equal((await call("prof", "GET", "/api/admin/submissions")).status, 403);

  const r = await call("boss", "POST", `/api/admin/submissions/${s.json.id}/review`, { action: "approve", grant: true, note: "Welcome" });
  assert.equal(r.json.status, "approved", JSON.stringify(r.json));
  const id = r.json.conf_id;
  const listed = (await call("anon", "GET", "/api/search?q=MySoil")).json.items.find((c) => c.id === id);
  assert.ok(listed, "now listed");
  assert.deepEqual(listed.deadlines.map((d) => d.type).sort(), ["abstract", "notification", "submission-open"]);
  assert.ok(pushed.some((p) => p.devices.some((d) => d.token === "dev-prof") && /is now live/.test(p.note.title)), "the sender is told");
  assert.ok(mails.some((m) => m.to === "prof@test.org" && /now live/.test(m.subject)));

  // The page shows the organizers' details, never the contact email.
  const page = await call("anon", "GET", `/api/conferences/${id}`);
  assert.equal(page.json.details.venue, "UPM Convention Centre");
  assert.match(page.json.details.about, /soil health/);
  assert.equal(page.json.details.by_organizers, true);
  // Published rates reach the page and the trip budget.
  assert.deepEqual(page.json.details.fees.items.map((x) => [x.amount, x.tags]), [[1200, ["intl"]], [700, ["local"]]]);
  const trip = await call("anon", "GET", `/api/conferences/${id}/trip?home_country=SG&home_city=Singapore`);
  assert.equal(trip.json.budget.fees.items[trip.json.budget.fee].amount, 1200);
  assert.equal(page.json.details.can_update, false);
  assert.ok(!JSON.stringify(page.json).includes("chair@upm"));
  assert.equal((await call("prof", "GET", `/api/conferences/${id}`)).json.details.can_update, true);

  // The programme is in, in Malaysian time.
  const prog = await call("anon", "GET", `/api/conferences/${id}/programme`);
  assert.equal(prog.json.talks.length, 3);
  assert.equal(prog.json.talks[0].start, "2027-08-10T01:00:00Z");
  assert.equal(prog.json.talks[2].end, "2027-08-11T01:30:00Z", "no end time means 30 minutes");

  const mine = await call("prof", "GET", "/api/submissions/mine");
  assert.equal(mine.json.managed.length, 1);
  assert.equal(mine.json.managed[0].id, id);
});

test("deadlines keep the exact time and zone the organizers give; a plain date is the end of the day AoE", async () => {
  const body = Object.assign({}, NEW, { acronym: "TZT", name: "Time Zone Test Symposium", link: "https://tzt.example.org/2027", role: "", talks: undefined,
    deadlines: { abstract: "2027-01-20 17:00", paper: "2027-03-01" }, dl_tz: "UTC+8" });
  assert.equal((await call("prof", "POST", "/api/submissions", Object.assign({}, body, { dl_tz: "Mars" }))).json.error, "invalid_deadline");
  assert.equal((await call("prof", "POST", "/api/submissions", Object.assign({}, body, { deadlines: { abstract: "2027-01-20 25:00" } }))).json.error, "invalid_deadline");
  const s = await call("prof", "POST", "/api/submissions", body);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  const r = await call("boss", "POST", `/api/admin/submissions/${s.json.id}/review`, { action: "approve" });
  assert.equal(r.json.status, "approved", JSON.stringify(r.json));
  const listed = (await call("anon", "GET", "/api/search?q=TZT")).json.items.find((c) => c.id === r.json.conf_id);
  const at = Object.fromEntries(listed.deadlines.map((d) => [d.type, d.utc]));
  assert.equal(at.abstract, "2027-01-20T09:00:00Z", "17:00 at UTC+8");
  assert.equal(at.paper, "2027-03-01T15:59:59Z", "a plain date ends at 23:59 in the chosen zone");
  // Editing starts from the exact moments, written in UTC.
  const form = (await call("prof", "GET", "/api/submissions/listed/" + encodeURIComponent(r.json.conf_id))).json;
  const data = form.data || form;
  assert.equal(data.dl_tz, "+00:00", JSON.stringify(form).slice(0, 300));
  assert.equal(data.deadlines.abstract, "2027-01-20 09:00");
});

test("an already listed conference is pointed out instead of duplicated", async () => {
  const r = await call("fan", "POST", "/api/submissions", Object.assign({}, NEW, { role: "", talks: undefined }));
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "already_listed");
  assert.ok(r.json.conf_id);
});

test("updates are reviewed as differences; the programme keeps saved talks and tells the people who saved them", async () => {
  const id = (await call("prof", "GET", "/api/submissions/mine")).json.managed[0].id;
  // A scholar saves a talk.
  const prog = (await call("fan", "GET", `/api/conferences/${id}/programme`)).json.talks;
  const peat = prog.find((t) => t.title === "Peat Soils and Carbon");
  assert.equal((await call("fan", "POST", `/api/talks/${peat.id}/save`)).status, 200);

  // The form starts from what is listed.
  const form = (await call("prof", "GET", `/api/submissions/listed/${id}`)).json;
  assert.equal(form.manager, true);
  assert.equal(form.data.deadlines.abstract, "2027-04-30");
  assert.equal(form.data.talks.length, 3);
  assert.equal(form.data.talks[1].start, "2027-08-10T10:30");

  const talks = form.data.talks.map((t) => (t.title === "Peat Soils and Carbon" ? Object.assign({}, t, { room: "Room 5" }) : t))
    .filter((t) => t.title !== "Rice Paddies Revisited")
    .concat([{ start: "2027-08-12T09:00", end: "2027-08-12T09:30", room: "Room 5", kind: "talk", title: "Closing Lecture", speakers: "D. Speaker" }]);
  const upd = Object.assign({}, form.data, { acronym: "Renamed", deadlines: Object.assign({}, form.data.deadlines, { abstract: "2027-05-07" }), talks, conf_id: id });
  const s = await call("prof", "POST", "/api/submissions", upd);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.equal(s.json.kind, "edit");
  // Sending again replaces the open proposal rather than adding another.
  const s2 = await call("prof", "POST", "/api/submissions", upd);
  assert.equal(s2.json.id, s.json.id);

  const item = (await call("boss", "GET", "/api/admin/submissions?status=pending")).json.submissions.find((x) => x.id === s.json.id);
  assert.equal(item.manager, true);
  const fields = item.changes.map((c) => c.field);
  assert.ok(fields.includes("deadline:abstract") && fields.includes("programme"), JSON.stringify(item.changes));
  assert.ok(!fields.includes("name"), "unchanged fields are not listed");

  // Nothing changes before approval.
  assert.equal((await call("anon", "GET", `/api/conferences/${id}/programme`)).json.talks.find((t) => t.id === peat.id).room, "Room 2");
  pushed.length = 0;
  const r = await call("boss", "POST", `/api/admin/submissions/${s.json.id}/review`, { action: "approve" });
  assert.equal(r.json.status, "approved", JSON.stringify(r.json));

  const after = (await call("fan", "GET", `/api/conferences/${id}/programme`)).json.talks;
  const moved = after.find((t) => t.title === "Peat Soils and Carbon");
  assert.equal(moved.id, peat.id, "the saved talk is the same talk");
  assert.equal(moved.room, "Room 5");
  assert.ok(!after.some((t) => t.title === "Rice Paddies Revisited"), "an unsaved talk that was left out is removed");
  assert.ok(after.some((t) => t.title === "Closing Lecture"));
  assert.ok(pushed.some((p) => p.devices.some((d) => d.token === "dev-fan") && /Now in Room 5/.test(p.note.body)), "the person who saved it is told");
  const c = (await call("anon", "GET", "/api/search?q=MySoil")).json.items.find((x) => x.id === id);
  assert.equal(c.acronym, "MySoil", "the acronym stays as listed");
  assert.equal(c.deadlines.find((d) => d.type === "abstract").utc.slice(0, 10), "2027-05-08");
});

test("anyone can suggest a correction; only a sender with a role can be confirmed as an organizer", async () => {
  const id = (await call("prof", "GET", "/api/submissions/mine")).json.managed[0].id;
  const form = (await call("fan", "GET", `/api/submissions/listed/${id}`)).json;
  assert.equal(form.manager, false);
  const s = await call("fan", "POST", "/api/submissions", Object.assign({}, form.data, { city: "Kuala Lumpur", conf_id: id, talks: undefined }));
  assert.equal(s.status, 200, JSON.stringify(s.json));
  await call("boss", "POST", `/api/admin/submissions/${s.json.id}/review`, { action: "approve", grant: true });
  assert.equal((await call("fan", "GET", "/api/submissions/mine")).json.managed.length, 0);
  // The programme was left alone (no talks sent).
  assert.equal((await call("anon", "GET", `/api/conferences/${id}/programme`)).json.talks.length, 3);
  const orgs = (await call("boss", "GET", "/api/admin/organizers")).json.organizers;
  assert.equal(orgs.length, 1);
  assert.equal(orgs[0].contact_email, "chair@upm.example.edu");
  // Withdrawing my own pending proposal.
  const w = await call("fan", "POST", "/api/submissions", Object.assign({}, form.data, { city: "Putrajaya", conf_id: id, talks: undefined }));
  assert.equal((await call("fan", "DELETE", `/api/submissions/${w.json.id}`)).status, 200);
  assert.equal((await call("fan", "DELETE", `/api/submissions/${w.json.id}`)).status, 404);
});

test("programmes shipped in data/programmes are applied once per version and keep organizer edits", async () => {
  // The bundled ICMET 2026 programme was applied when the app started.
  const prog = await call("fan", "GET", "/api/conferences/icmet2026/programme");
  assert.equal(prog.status, 200);
  assert.equal(prog.json.tz, "Asia/Kuala_Lumpur");
  assert.equal(prog.json.talks.filter((t) => t.kind === "talk").length, 67);
  assert.equal(prog.json.talks.filter((t) => t.kind === "keynote").length, 4);
  assert.deepEqual(prog.json.rooms, ["DKA", "DKB", "DKC", "DKD", "DKE"]);
  const first = prog.json.talks.find((t) => t.room === "DKA" && t.kind === "talk");
  assert.equal(first.start, "2026-12-01T03:00:00Z"); // 11:00 in Kuala Lumpur
  assert.match(first.session, /Session 1-A: AI in Education & Media Literacy \(Chair: Dr Haroon Baloch\)/);
  const page = await call("fan", "GET", "/api/conferences/icmet2026");
  assert.match(JSON.stringify(page.json), /Future-Proofing Media Professions/);

  // A second start with the same file changes nothing; a saved talk keeps its save.
  const saved = prog.json.talks.find((t) => t.kind === "talk");
  await call("fan", "POST", `/api/talks/${saved.id}/save`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-prog-"));
  const file = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "programmes", "icmet2026.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "icmet2026.json"), JSON.stringify(file));
  assert.deepEqual(app.organizers.seedProgrammes(dir), ["icmet2026"]); // a different file content counts as a new version
  assert.deepEqual(app.organizers.seedProgrammes(dir), []);
  // An edit by an organizer or admin is not overwritten by a later version of the file.
  app.db.prepare("UPDATE conf_details SET about = 'Edited by the organizers.', updated_by = 1 WHERE conf_id = 'icmet2026'").run();
  file.talks.find((t) => t.title === saved.title).room = "DKZ";
  fs.writeFileSync(path.join(dir, "icmet2026.json"), JSON.stringify(file));
  assert.deepEqual(app.organizers.seedProgrammes(dir), ["icmet2026"]);
  assert.equal(app.db.prepare("SELECT about FROM conf_details WHERE conf_id = 'icmet2026'").get().about, "Edited by the organizers.");
  const after = (await call("fan", "GET", "/api/conferences/icmet2026/programme")).json.talks.find((t) => t.id === saved.id);
  assert.equal(after.room, "DKZ"); assert.equal(after.saved, true);
  fs.rmSync(dir, { recursive: true, force: true });
});
