"use strict";
// Organizers start a listing from their documents: uploads (PDF, Word, PowerPoint, images, text), the website and
// pasted text are read into a pre-filled draft; the documents go with the submission for the reviewers. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { zip } = require("../server/zip.js");
const { officeKind, officeText } = require("../server/officedoc.js");

let server, base, app;
const jar = {}, seen = [];
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-draft-"));
const NEXT = new Date().getUTCFullYear() + 1;

// The AI reader, replaced: it records what it was given and answers like the real one.
const fakeAi = {
  enabled: () => true,
  readConference: async (docs, ctx) => {
    seen.push({ docs, ctx });
    return {
      acronym: "ICMET " + NEXT, name: "International Conference on Media Education and Training", organizer: "Faculty of Arts and Social Sciences, Universiti Malaya",
      field: "soc", sub: "nonsense", start: NEXT + "-12-01", end: NEXT + "-12-02", city: "Kuala Lumpur", country: "my", venue: "FASS, Universiti Malaya",
      mode: "in-person", deadlines: { submission_open: "", abstract: NEXT + "-09-30", paper: "not a date", notification: NEXT + "-10-15", camera_ready: "", registration: NEXT + "-12-30" },
      link: "javascript:alert(1)", cfp_link: "https://icmet.example.edu/cfp", reg_link: "", about: "The conference brings together scholars of media education.\n\n\n\nKeynote speakers: A. Speaker (UM)",
      fees: { currency: "myr", items: [{ label: "Local presenter", amount: "RM 350.00", applies_to: "local" }, { label: "International presenter", amount: "150", applies_to: "intl" }, { label: "Free", amount: "0", applies_to: "" }] },
      talks: [
        { date: NEXT + "-12-01", start: "9:00", end: "09:30", title: "Opening ceremony", speakers: "", room: "Auditorium", session: "", kind: "session" },
        { date: NEXT + "-12-01", start: "09:30", end: "09:00", title: "Keynote", speakers: "A. Speaker", room: "Auditorium", session: "", kind: "keynote" },
        { date: "Day 2", start: "10:00", end: "", title: "Bad row", speakers: "", room: "", session: "", kind: "talk" },
      ],
      timezone: "Asia/Kuala_Lumpur", unsure: ["acronym", "fees", "bogus"], summary: "A call for papers and a programme.",
    };
  },
};

async function call(who, method, p, body, raw) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (raw) { headers["content-type"] = "application/octet-stream"; body = raw; }
  else if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const type = r.headers.get("content-type") || "";
  const buf = Buffer.from(await r.arrayBuffer());
  let json; try { json = JSON.parse(buf.toString("utf8")); } catch { json = null; }
  return { status: r.status, json, buf, type };
}
async function register(who) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}
const docx = (text) => zip([{ name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
  { name: "word/document.xml", data: Buffer.from(`<w:document><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Abstract deadline</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>30 Sep</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`) }]);

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, limitFactor: 100, adminEmails: "boss@test.org", ai: fakeAi,
    mailer: { configured: () => true, sendMail: async () => true },
    fetchSite: async (u) => (u.startsWith("https://icmet.example.edu")
      ? { ok: true, url: u, html: u.endsWith("/cfp") ? "<title>Call for papers</title><p>Abstracts due 30 September</p>" : '<title>ICMET</title><h1>ICMET</h1><a href="/cfp">Call for papers</a><a href="https://elsewhere.example.com/">Sponsor</a>' }
      : { ok: false, reason: "network" }) });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
  await register("org");
  await register("other");
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("Word and PowerPoint files are read as text", () => {
  const d = docx("ICMET &amp; friends");
  assert.equal(officeKind(d), "docx");
  assert.equal(officeText(d), "ICMET & friends\nAbstract deadline\t30 Sep");
  const p = zip([{ name: "ppt/slides/slide2.xml", data: Buffer.from("<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>") },
    { name: "ppt/slides/slide1.xml", data: Buffer.from("<p:sld><a:p><a:r><a:t>First</a:t></a:r></a:p></p:sld>") }]);
  assert.equal(officeKind(p), "pptx");
  assert.equal(officeText(p), "[Slide 1]\nFirst\n\n[Slide 2]\nSecond");
  assert.equal(officeKind(Buffer.from("PK\u0003\u0004 not really")), null);
});

test("documents and the website become a checked, pre-filled draft", async () => {
  assert.equal((await call("org", "GET", "/api/submissions/mine")).json.ai, true);
  // Unsupported files are refused; signed-out visitors cannot upload.
  assert.equal((await call("anon", "POST", "/api/submissions/docs?name=x.pdf", undefined, Buffer.from("%PDF-1.4 x"))).status, 401);
  assert.equal((await call("org", "POST", "/api/submissions/docs?name=x.exe", undefined, Buffer.from("MZ\u0000\u0000"))).json.error, "unsupported_document");
  const pdf = await call("org", "POST", "/api/submissions/docs?name=" + encodeURIComponent("CFP ICMET.pdf"), undefined, Buffer.from("%PDF-1.4 call for papers"));
  assert.equal(pdf.json.kind, "pdf");
  const word = await call("org", "POST", "/api/submissions/docs?name=brochure.docx", undefined, docx("Brochure text"));
  assert.equal(word.json.kind, "docx");
  const txt = await call("org", "POST", "/api/submissions/docs?name=notes.txt", undefined, Buffer.from("Venue: FASS"));
  assert.equal(txt.json.kind, "text");
  // Someone else's document is not read for me.
  const theirs = await call("other", "POST", "/api/submissions/docs?name=t.pdf", undefined, Buffer.from("%PDF-1.4 theirs"));

  assert.equal((await call("org", "POST", "/api/submissions/draft", {})).json.error, "nothing_to_read");
  const r = await call("org", "POST", "/api/submissions/draft", { docs: [pdf.json.id, word.json.id, txt.json.id, theirs.json.id], link: "https://icmet.example.edu/", text: "Registration closes on 30 November." });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const given = seen.at(-1).docs;
  assert.deepEqual(given.map((d) => d.kind), ["pdf", "text", "text", "text", "text"], "PDF as a document, Word and text as text, the website, the pasted text");
  assert.match(given[1].text, /Brochure text/);
  assert.match(given[3].text, /Call for papers[\s\S]*Abstracts due 30 September/, "the linked call for papers page on the same site is read too");
  assert.ok(!given[3].text.includes("Page: https://elsewhere"), "other sites are not followed");
  assert.ok(seen.at(-1).ctx.fields.some((f) => f.id === "soc"));

  const d = r.json.draft;
  assert.equal(d.acronym, "ICMET", "the year is dropped from the acronym");
  assert.equal(d.sub, "", "an unknown sub-field is left empty");
  assert.equal(d.country, "MY");
  assert.equal(d.link, "https://icmet.example.edu/", "an unusable link falls back to the address given");
  assert.deepEqual(d.deadlines, { abstract: NEXT + "-09-30", notification: NEXT + "-10-15" }, "invalid dates and deadlines after the conference are dropped");
  assert.deepEqual(d.fees, { currency: "MYR", items: [{ label: "Local presenter", amount: 350, tags: ["local"] }, { label: "International presenter", amount: 150, tags: ["intl"] }] });
  assert.equal(d.talks.length, 2, "rows without a date are dropped");
  assert.equal(d.talks[0].start, NEXT + "-12-01T09:00");
  assert.equal(d.talks[1].end, "", "an end before the start is dropped");
  assert.equal(d.about, "The conference brings together scholars of media education.\n\nKeynote speakers: A. Speaker (UM)");
  assert.equal(d.tz, "Asia/Kuala_Lumpur");
  assert.deepEqual(r.json.unsure, ["acronym", "fees"]);
  assert.deepEqual(r.json.docs.map((x) => x.name), ["CFP ICMET.pdf", "brochure.docx", "notes.txt"]);

  // Submitted with its documents. Without a website, the documents are enough.
  const body = Object.assign({}, d, { field: "soc", link: "", docs: r.json.docs.map((x) => x.id).concat(theirs.json.id) });
  assert.equal((await call("org", "POST", "/api/submissions", Object.assign({}, body, { docs: [] }))).json.error, "missing_link");
  const s = await call("org", "POST", "/api/submissions", body);
  assert.equal(s.status, 200, JSON.stringify(s.json));
  assert.deepEqual(s.json.docs.map((x) => x.name), ["CFP ICMET.pdf", "brochure.docx", "notes.txt"], "only my own documents are attached");
  assert.equal(s.json.talks, 2);

  // Editing keeps the documents without sending them again.
  const put = await call("org", "PUT", `/api/submissions/${s.json.id}`, Object.assign({}, body, { venue: "Main hall", docs: undefined }));
  assert.equal(put.status, 200, JSON.stringify(put.json));
  assert.equal(put.json.docs.length, 3);

  // Reviewers see and open them; others cannot.
  const pending = (await call("boss", "GET", "/api/admin/submissions?status=pending")).json.submissions.find((x) => x.id === s.json.id);
  assert.equal(pending.docs.length, 3);
  const file = await call("boss", "GET", `/api/submission-docs/${pdf.json.id}`);
  assert.equal(file.status, 200);
  assert.equal(file.type, "application/pdf");
  assert.equal(file.buf.toString(), "%PDF-1.4 call for papers");
  assert.equal((await call("other", "GET", `/api/submission-docs/${pdf.json.id}`)).status, 404);
  assert.equal((await call("org", "GET", `/api/submission-docs/${pdf.json.id}`)).status, 200);
});

test("a website that cannot be read is reported, and reading needs the AI key", async () => {
  const r = await call("org", "POST", "/api/submissions/draft", { link: "https://unreachable.example.org/" });
  assert.equal(r.status, 422);
  assert.equal(r.json.error, "nothing_readable");
  const off = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "confeine-draft-off-")), imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false,
    ai: { enabled: () => false }, mailer: { configured: () => false, sendMail: async () => true } });
  await new Promise((res) => off.server.listen(0, "127.0.0.1", res));
  const b2 = "http://127.0.0.1:" + off.server.address().port;
  const reg = await fetch(b2 + "/api/register", { method: "POST", headers: { "x-confeine": "1", "content-type": "application/json" },
    body: JSON.stringify({ email: "x@test.org", password: "password123", name: "x", accept_terms: true }) });
  const cookie = reg.headers.get("set-cookie").split(";")[0];
  const mine = await (await fetch(b2 + "/api/submissions/mine", { headers: { cookie } })).json();
  assert.equal(mine.ai, false);
  const d = await fetch(b2 + "/api/submissions/draft", { method: "POST", headers: { cookie, "x-confeine": "1", "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) });
  assert.equal(d.status, 503);
  off.server.closeAllConnections(); off.server.close();
});
