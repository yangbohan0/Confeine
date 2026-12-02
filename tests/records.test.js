"use strict";
// My conference record (talk claims, programme from the printed copy, documents, notes) and industry
// collaboration (organisation accounts, scholar opt-in, proposals). The AI and OpenAlex are stubbed. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { nameMatches } = require("../server/records.js");

const CONF = "siggrapha26"; // 2026-12-01 to 2026-12-04, Kuala Lumpur
const EMPTY = "tcc25"; // no programme
let server, base, app, clock = Date.parse("2026-12-02T01:00:00Z");
const jar = {}, ids = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-records-"));
const PDF = Buffer.from("%PDF-1.4\n% test\n");
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from("PNG\r\n\x1a\n"), Buffer.alloc(20)]);
const aiCalls = [];
const fakeAi = {
  enabled: () => true,
  readProgramme: async (buf, mime, c) => { aiCalls.push(["programme", mime, c.acronym]); return { timezone_hint: "", rows: [
    { date: "2025-12-02", start: "9:00", end: "", title: "Opening keynote", speakers: "Ivan Damgard", room: "Aud 1", session: "", kind: "keynote" },
    { date: "2025-12-02", start: "10:00", end: "10:30", title: "Coffee", speakers: "", room: "", session: "", kind: "break" },
    { date: "not a day", start: "11:00", end: "", title: "Bad row", speakers: "", room: "", session: "", kind: "talk" },
  ] }; },
  readReceipt: async (buf, mime) => { aiCalls.push(["receipt", mime]); return { kind: "invoice", title: "Registration fee", issuer: "SIGGRAPH Asia", date: "2026-10-01", amount: "1,250.50", currency: "myr", sensitive: false }; },
};

async function call(who, method, p, body, raw) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (raw) headers["content-type"] = "application/octet-stream";
  else if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body: raw || body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const buf = Buffer.from(await r.arrayBuffer());
  let json; try { json = JSON.parse(buf.toString("utf8")); } catch { json = null; }
  return { status: r.status, json, buf, headers: r.headers };
}
async function register(who, name) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: name || who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  ids[who] = r.json.user.id;
  return r.json.user;
}

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, recordsTimer: false, limitFactor: 100, enterprise: true, adminEmails: "boss@test.org",
    clock: () => clock, ai: fakeAi, openalexWork: async (x) => (x.doi ? { title: "Attention Is All You Need", publication_year: 2017, doi: "https://doi.org/" + x.doi,
      authorships: [{ author: { display_name: "A. Vaswani" } }], primary_location: { source: { display_name: "NeurIPS" } } } : null),
    pusher: { enabled: {}, send: async () => [] } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
  await register("ada", "Ada Lovelace");
  await register("eve", "Eve Mallory");
  await call("boss", "POST", `/api/admin/programme/${CONF}/talks`, { tz: "Asia/Kuala_Lumpur", talks: [
    { start: "2026-12-02T10:00", end: "2026-12-02T11:00", room: "Hall A", kind: "keynote", title: "Neural Rendering at Scale", speakers: "Ada Lovelace (Univ. of London)" },
    { start: "2026-12-02T11:30", end: "2026-12-02T12:00", room: "Room 301", title: "Splats", speakers: "Grace Hopper" },
  ] });
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const talkId = async (title) => (await call("anon", "GET", `/api/conferences/${CONF}/programme`)).json.talks.find((t) => t.title === title).id;

test("names match a speakers line regardless of accents, order and affiliations", () => {
  assert.ok(nameMatches("Ada Lovelace", "Ada Lovelace (Univ. of London), C. Babbage"));
  assert.ok(nameMatches("José Pérez", "J. Smith; Pérez José"));
  assert.ok(nameMatches("王小明", "王小明（马来亚大学）"));
  assert.ok(!nameMatches("Ada Lovelace", "Ada Byron"));
  assert.ok(!nameMatches("Li", "Li Wei"), "one short word is not enough");
});

test("talk claims: verified name match confirms at once, others wait for the data center", async () => {
  const keynote = await talkId("Neural Rendering at Scale"), splats = await talkId("Splats");
  // Not verified yet: pending even though the name matches.
  assert.equal((await call("ada", "POST", `/api/talks/${keynote}/claim`)).json.status, "pending");
  assert.equal((await call("ada", "DELETE", `/api/talks/${keynote}/claim`)).json.status, null);
  app.db.prepare("UPDATE users SET work_email_verified = 1, work_email = 'ada@uni.edu' WHERE id = ?").run(ids.ada);
  const r = await call("ada", "POST", `/api/talks/${keynote}/claim`);
  assert.equal(r.json.status, "confirmed");
  assert.ok(r.json.topic_id, "the talk's discussion thread now has her as speaker");
  const topic = app.db.prepare("SELECT speaker_id, speaker_ok FROM forum_topics WHERE id = ?").get(r.json.topic_id);
  assert.deepEqual([topic.speaker_id, topic.speaker_ok], [ids.ada, 1]);
  const prof = await call("anon", "GET", `/api/users/${ids.ada}/talks`);
  assert.equal(prof.json.talks.length, 1);
  assert.equal(prof.json.talks[0].conf.id, CONF);
  // She is now going and has the talk in her schedule.
  const sched = await call("ada", "GET", `/api/me/schedule?conf=${CONF}`);
  assert.equal(sched.json.items.length, 1);
  // Eve claims someone else's talk: waits for review, then is rejected.
  assert.equal((await call("eve", "POST", `/api/talks/${splats}/claim`)).json.status, "pending");
  const extras = await call("eve", "GET", `/api/conferences/${CONF}/extras`);
  assert.equal(extras.json.mine[splats], "pending");
  assert.equal(extras.json.speakers[keynote][0].id, ids.ada);
  assert.equal((await call("eve", "GET", "/api/admin/claims")).status, 403);
  const pend = await call("boss", "GET", "/api/admin/claims");
  assert.equal(pend.json.claims.length, 1);
  assert.equal(pend.json.claims[0].name_match, false);
  await call("boss", "POST", `/api/admin/claims/${splats}/${ids.eve}`, { approve: false });
  assert.equal((await call("eve", "POST", `/api/talks/${splats}/claim`)).status, 409);
  assert.equal((await call("anon", "GET", `/api/users/${ids.eve}/talks`)).json.talks.length, 0);
  // Only the confirmed speaker edits the abstract and paper link.
  assert.equal((await call("eve", "PUT", `/api/talks/${keynote}/mine`, { abstract: "x" })).status, 403);
  const ed = await call("ada", "PUT", `/api/talks/${keynote}/mine`, { abstract: "We render the world.", link: "https://doi.org/10.1/abc" });
  assert.equal(ed.json.talk.abstract, "We render the world.");
  assert.equal((await call("ada", "PUT", `/api/talks/${keynote}/mine`, { link: "javascript:alert(1)" })).status, 400);
});

test("programme from the printed copy: read, check, publish while the conference has none", async () => {
  const ex = await call("eve", "GET", `/api/conferences/${EMPTY}/extras`);
  assert.equal(ex.json.can_import, true);
  assert.equal((await call("eve", "POST", `/api/conferences/${EMPTY}/programme/read`, undefined, Buffer.from("not a pdf"))).status, 400);
  const r = await call("eve", "POST", `/api/conferences/${EMPTY}/programme/read`, undefined, PNG);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(aiCalls.at(-1), ["programme", "image/png", "TCC"]);
  assert.equal(r.json.rows.length, 2, "the row without a real date is dropped");
  assert.equal(r.json.rows[0].start, "2025-12-02T09:00");
  assert.equal(r.json.rows[0].end, "2025-12-02T10:00", "a missing end runs to the next item");
  assert.ok(r.json.start && r.json.end, "the conference days come back so the check can flag other dates");
  // A programme from another event (dates far outside this conference) is refused, naming the row.
  const wrong = r.json.rows.map((x, i) => (i === 1 ? Object.assign({}, x, { start: "2027-02-16T09:00", end: "2027-02-16T10:00" }) : x));
  const bad = await call("eve", "POST", `/api/conferences/${EMPTY}/programme/contribute`, { rows: wrong, tz: r.json.tz });
  assert.equal(bad.json.error, "programme_outside_dates");
  assert.equal(bad.json.row, 2);
  const pub = await call("eve", "POST", `/api/conferences/${EMPTY}/programme/contribute`, { rows: r.json.rows, tz: r.json.tz });
  assert.equal(pub.json.added, 2, JSON.stringify(pub.json));
  const prog = await call("anon", "GET", `/api/conferences/${EMPTY}/programme`);
  assert.equal(prog.json.source, "attendee");
  assert.equal(prog.json.talks.length, 2);
  assert.equal((await call("eve", "POST", `/api/conferences/${EMPTY}/programme/read`, undefined, PNG)).status, 409, "only while there is none");
  const list = await call("boss", "GET", "/api/admin/programme-contribs");
  assert.equal(list.json.items[0].rows, 2);
  await call("boss", "POST", `/api/admin/programme-contribs/${list.json.items[0].id}`, { action: "revert" });
  assert.equal((await call("anon", "GET", `/api/conferences/${EMPTY}/programme`)).json.talks.length, 0);
});

test("documents: private to their owner, read by AI, editable, exported as a ZIP", async () => {
  const up = await call("ada", "POST", `/api/records/${CONF}/files?name=${encodeURIComponent("Invoice 1.pdf")}`, undefined, PDF);
  assert.equal(up.status, 200, JSON.stringify(up.json));
  const f = up.json.file;
  assert.deepEqual([f.kind, f.amount, f.currency, f.date, f.read_by_ai], ["invoice", "1250.50", "MYR", "2026-10-01", true]);
  assert.ok(!fs.readdirSync(path.join(dataDir, "uploads")).some((x) => x.endsWith(".pdf")), "not in the public uploads folder");
  assert.equal((await call("eve", "GET", f.url)).status, 404, "someone else cannot open it");
  assert.equal((await call("anon", "GET", f.url)).status, 401);
  const own = await call("ada", "GET", f.url);
  assert.equal(own.status, 200);
  assert.equal(own.headers.get("content-type"), "application/pdf");
  assert.equal((await call("ada", "PUT", `/api/records/files/${f.id}`, { amount: "12abc" })).status, 400);
  await call("ada", "PUT", `/api/records/files/${f.id}`, { amount: "1300", note: "=HYPERLINK(\"x\")" });
  await call("ada", "POST", `/api/records/${CONF}/files?name=cert.png&read=0&kind=certificate`, undefined, PNG);
  const rec = await call("ada", "GET", `/api/records/${CONF}`);
  assert.equal(rec.json.files.length, 2);
  assert.deepEqual(rec.json.totals, { MYR: 1300 });
  const z = await call("ada", "GET", `/api/records/${CONF}/export`);
  assert.equal(z.status, 200);
  assert.equal(z.headers.get("content-type"), "application/zip");
  const text = z.buf.toString("latin1");
  assert.ok(text.startsWith("PK\x03\x04"));
  assert.ok(text.includes("summary.csv") && text.includes("01-invoice-Invoice 1.pdf"));
  assert.ok(text.includes("'=HYPERLINK"), "spreadsheet formulas are defused");
  assert.equal((await call("eve", "GET", `/api/records/${CONF}/export`)).status, 404);
});

test("notes: literature leads completed from OpenAlex, private ideas, follow-up reminders", async () => {
  const keynote = await talkId("Neural Rendering at Scale");
  const ref = await call("ada", "POST", `/api/records/${CONF}/notes`, { kind: "reference", ref: "see 10.48550/arXiv.1706.03762", talk_id: keynote });
  assert.equal(ref.json.note.ref.title, "Attention Is All You Need");
  assert.equal(ref.json.note.talk.id, keynote);
  const idea = await call("ada", "POST", `/api/records/${CONF}/notes`, { kind: "idea", body: "Joint dataset on splats", person_id: ids.eve, follow_up: "2026-12-05" });
  assert.equal(idea.json.note.person.id, ids.eve);
  assert.equal((await call("ada", "POST", `/api/records/${CONF}/notes`, { kind: "note" })).status, 400);
  assert.equal((await call("eve", "PUT", `/api/records/notes/${idea.json.note.id}`, { body: "mine now" })).status, 404);
  assert.equal(app.recordsTick(Date.parse("2026-12-04T12:00:00Z")), 0);
  assert.equal(app.recordsTick(Date.parse("2026-12-05T01:00:00Z")), 1);
  assert.equal(app.recordsTick(Date.parse("2026-12-06T01:00:00Z")), 0, "once");
  const all = await call("ada", "GET", "/api/records");
  const row = all.json.conferences.find((c) => c.conf.id === CONF);
  assert.deepEqual([row.files, row.notes, row.talks, row.follow_ups], [2, 2, 1, 1]);
});

test("industry: verified paying organisations reach only scholars who opted in, contact after acceptance", async () => {
  await register("acme", "Acme contact");
  // An organisation needs a verified, paid account.
  assert.equal((await call("acme", "GET", "/api/org/experts")).status, 403);
  const app1 = await call("acme", "POST", "/api/org", { name: "Acme Sdn Bhd", reg_no: "202301000001", country: "my", industry: "Robotics" });
  assert.equal(app1.json.org.status, "pending");
  assert.equal((await call("acme", "POST", "/api/org/licence", undefined, PDF)).json.org.has_licence, true);
  // A scholar with conference activity cannot silently become an organisation.
  assert.equal((await call("ada", "POST", "/api/org", { name: "Ada Labs", reg_no: "1", country: "GB" })).status, 409);
  const org = (await call("boss", "GET", "/api/admin/orgs")).json.orgs.find((o) => o.name === "Acme Sdn Bhd");
  await call("boss", "POST", `/api/admin/orgs/${org.id}`, { status: "verified" });
  assert.equal((await call("acme", "GET", "/api/org/experts")).status, 402, "verified but unpaid");
  await call("boss", "POST", `/api/admin/orgs/${org.id}`, { paid_until: "2027-12-01", quota: 1 });
  assert.equal((await call("acme", "GET", "/api/org/experts")).json.experts.length, 0, "nobody is listed by default");
  // Organisation accounts are not scholars and cannot message or befriend anyone on their own.
  assert.ok(!(await call("anon", "GET", "/api/users")).json.users.some((u) => u.id === ids.acme));
  assert.equal((await call("acme", "POST", `/api/dm/${ids.ada}`)).status, 403);
  assert.equal((await call("acme", "POST", `/api/friends/${ids.ada}`, {})).status, 403);
  assert.equal((await call("acme", "GET", `/api/users/${ids.ada}`)).json.user.contact, null, "no email before acceptance");
  // Ada opts in.
  assert.equal((await call("ada", "PUT", "/api/me/industry", { open: true, kinds: [] })).status, 400);
  await call("ada", "PUT", "/api/me/industry", { open: true, kinds: ["consulting", "funding"], note: "Rendering for manufacturing" });
  const ex = await call("acme", "GET", "/api/org/experts?kind=consulting");
  assert.deepEqual(ex.json.experts.map((u) => u.id), [ids.ada]);
  assert.equal(ex.json.experts[0].contact, undefined);
  const body = "We would like to fund a one-year study on neural rendering for factory digital twins.";
  assert.equal((await call("acme", "POST", "/api/org/proposals", { to: ids.ada, kind: "licensing", title: "Licence", body })).status, 400, "kind not welcome");
  assert.equal((await call("acme", "POST", "/api/org/proposals", { to: ids.eve, kind: "funding", title: "Study", body })).status, 404, "not opted in");
  const p = await call("acme", "POST", "/api/org/proposals", { to: ids.ada, kind: "funding", title: "Digital twin study", body, budget: "USD 50,000" });
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.equal((await call("acme", "POST", "/api/org/proposals", { to: ids.ada, kind: "funding", title: "Again", body })).status, 409);
  assert.equal((await call("ada", "GET", "/api/me")).json.pending.collab, 1);
  const inbox = await call("ada", "GET", "/api/me/proposals");
  assert.equal(inbox.json.proposals[0].org.name, "Acme Sdn Bhd");
  const acc = await call("ada", "POST", `/api/me/proposals/${p.json.proposal.id}/accept`, { reply: "Happy to discuss." });
  assert.equal(acc.json.status, "accepted");
  // Now they can talk, and Acme sees her work email.
  const msgs = await call("acme", "GET", `/api/rooms/${encodeURIComponent(acc.json.room)}/messages`);
  assert.equal(msgs.json.canWrite, true);
  assert.equal(msgs.json.messages[0].body, "Happy to discuss.");
  const sent = await call("acme", "GET", "/api/org/proposals");
  assert.equal(sent.json.proposals[0].scholar.contact.work_email, "ada@uni.edu");
  assert.equal(sent.json.org.used, 1);
  // Monthly quota.
  await call("eve", "PUT", "/api/me/industry", { open: true, kinds: ["talk"] });
  assert.equal((await call("acme", "POST", "/api/org/proposals", { to: ids.eve, kind: "talk", title: "Keynote at our summit", body })).status, 429);
  // Organisations do not opt in as experts.
  assert.equal((await call("acme", "PUT", "/api/me/industry", { open: true, kinds: ["talk"] })).status, 403);
});
