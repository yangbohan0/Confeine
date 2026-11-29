"use strict";
// Sign-up auto-fill from ORCID, OpenAlex and a university profile page. No network: every
// outside service is a fake. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { createApp } = require("../server/index.js");
const pf = require("../server/profilefill.js");

const ORCID = "0000-0002-1825-0097";
const aff = (key, org, role, start, end, country = "MY") => ({ summaries: [{ [key]: {
  "role-title": role, "department-name": "Faculty of Computer Science",
  "start-date": start ? { year: { value: String(start) } } : null, "end-date": end ? { year: { value: String(end) } } : null,
  organization: { name: org, address: { city: "Kuala Lumpur", country } },
} }] });
const RECORD = {
  person: {
    name: { "given-names": { value: "Siti" }, "family-name": { value: "Aminah" }, "credit-name": null },
    biography: { content: "PhD candidate working on medical image segmentation under the supervision of Prof. Lee Wei Ming at Universiti Malaya." },
    keywords: { keyword: [{ content: "medical imaging" }, { content: "deep learning, segmentation" }] },
    "researcher-urls": { "researcher-url": [{ "url-name": "Lab", url: { value: "https://example.edu/~siti" } }] },
  },
  "activities-summary": {
    employments: { "affiliation-group": [aff("employment-summary", "Universiti Malaya", "Graduate Research Assistant", 2022, null)] },
    educations: { "affiliation-group": [
      aff("education-summary", "Universiti Malaya", "Doctor of Philosophy (PhD)", 2022, null),
      aff("education-summary", "Universiti Putra Malaysia", "MSc Computer Science", 2019, 2021),
      aff("education-summary", "Universiti Putra Malaysia", "BSc", 2015, 2019),
    ] },
  },
};
const OPENALEX = {
  id: "https://openalex.org/A123", last_known_institutions: [{ display_name: "University of Malaya", country_code: "MY" }],
  topics: [
    { display_name: "Medical Image Segmentation", count: 9, subfield: { display_name: "Computer Vision and Pattern Recognition" }, field: { display_name: "Computer Science" } },
    { display_name: "Radiomics", count: 3, subfield: { display_name: "Radiology, Nuclear Medicine and Imaging" }, field: { display_name: "Medicine" } },
  ],
};

function fakeFetch(routes) {
  const calls = [];
  const fn = async (u) => {
    calls.push(String(u));
    for (const [prefix, body] of routes) if (String(u).startsWith(prefix)) {
      if (body instanceof Error) throw body;
      if (body === 404) return new Response("not found", { status: 404 });
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("nope", { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

test("ORCID iDs: links, spaces and the check digit", () => {
  assert.equal(pf.normalizeOrcid("https://orcid.org/0000-0002-1825-0097"), ORCID);
  assert.equal(pf.normalizeOrcid("0000 0002 1825 0097"), ORCID);
  assert.equal(pf.normalizeOrcid("0000-0002-1694-233x"), "0000-0002-1694-233X");
  assert.equal(pf.normalizeOrcid("0000-0002-1825-0098"), "", "wrong check digit");
  assert.equal(pf.normalizeOrcid("hello"), "");
});

test("an ORCID record gives institution, position, cohort, interests and the advisor named in the bio", () => {
  const f = pf.fromOrcid(RECORD);
  assert.equal(f.name, "Siti Aminah");
  assert.equal(f.institution, "Universiti Malaya");
  assert.equal(f.title, "Graduate Research Assistant");
  assert.equal(f.country, "MY");
  assert.equal(f.cohort, 2022);
  assert.equal(f.degree, "phd");
  assert.equal(f.interests, "medical imaging, deep learning, segmentation");
  assert.equal(f.homepage, "https://example.edu/~siti");
  assert.deepEqual(f.advisor, { name: "Lee Wei Ming", institution: "Universiti Malaya" });
});

test("degrees, advisors in free text and field guesses", () => {
  assert.equal(pf.degreeOf("Ph.D. in Physics"), "phd");
  assert.equal(pf.degreeOf("Master of Engineering"), "master");
  assert.equal(pf.degreeOf("硕士研究生"), "master");
  assert.equal(pf.degreeOf("Postdoctoral Fellow"), "postdoc");
  assert.equal(pf.findAdvisor("Supervisor: Dr. Ahmad Faiz bin Hassan, Department of Physics"), "Ahmad Faiz bin Hassan");
  assert.equal(pf.findAdvisor("He was advised by Professor Maria Garcia and worked on optics."), "Maria Garcia");
  assert.equal(pf.findAdvisor("博士导师：王建国教授"), "王建国");
  assert.equal(pf.findAdvisor("I supervise five PhD students."), "");
  assert.deepEqual(pf.guessField(OPENALEX.topics, []), { field: "cs", sub: "AI" });
  assert.deepEqual(pf.guessField([], ["Islamic finance", "sukuk"]), { field: "econ", sub: "FIN" });
  assert.deepEqual(pf.guessField([], ["public health", "epidemiology"]), { field: "med", sub: "PH" });
  assert.deepEqual(pf.guessField([], ["nothing here"]), { field: "", sub: "" });
});

test("a university profile page: name, institution, interests, advisor and the ORCID link", () => {
  const html = `<html><head><meta property="og:site_name" content="Universiti Putra Malaysia"><title>Staff</title></head><body>
    <h1>Dr. Nurul Huda</h1><p>Senior Lecturer</p><a href="https://orcid.org/${ORCID}">ORCID</a>
    <h3>Research Interests</h3><p>Food safety · Microbiology · Halal science</p>
    <p>PhD supervisor: Prof. Tan Chin Ping</p><script>var x = "Supervisor: Nobody Here";</script></body></html>`;
  const p = pf.fromPage(html, "https://upm.example/staff/1");
  assert.equal(p.name, "Nurul Huda");
  assert.equal(p.institution, "Universiti Putra Malaysia");
  assert.equal(p.orcid, ORCID);
  assert.equal(p.interests, "Food safety, Microbiology, Halal science");
  assert.equal(p.advisor.name, "Tan Chin Ping");
});

test("only public addresses are fetched", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.equal(pf.isPublicIp(ip), false, ip);
  for (const ip of ["8.8.8.8", "203.106.93.1", "2001:4860::8888"]) assert.equal(pf.isPublicIp(ip), true, ip);
});

let server, base, page;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-fill-"));
const fake = fakeFetch([
  ["https://pub.orcid.org/v3.0/" + ORCID, RECORD], ["https://api.openalex.org/authors/orcid:" + ORCID, OPENALEX],
  ["https://pub.orcid.org/v3.0/0000-0001-5109-3700", 404], ["https://api.openalex.org/authors/orcid:0000-0001-5109-3700", 404],
  ["https://pub.orcid.org/v3.0/0000-0003-1415-9269", new Error("down")], ["https://api.openalex.org/authors/orcid:0000-0003-1415-9269", new Error("down")],
]);
async function call(method, p, body, cookie) {
  const headers = { "x-confeine": "1", "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
before(async () => {
  // A local "university" site for the profile-page lookup (robots.txt shuts out one folder).
  page = http.createServer((q, r) => {
    if (q.url === "/robots.txt") { r.writeHead(200, { "content-type": "text/plain" }); return r.end("User-agent: *\nDisallow: /private/"); }
    if (q.url === "/old") { r.writeHead(301, { location: "/staff/9" }); return r.end(); }
    r.writeHead(200, { "content-type": "text/html" });
    r.end(`<h1>Siti Aminah</h1><a href="https://orcid.org/${ORCID}">orcid</a><p>Research interests: retinal imaging, explainable AI</p>`);
  });
  await new Promise((r) => page.listen(0, "127.0.0.1", r));
  const mixed = async (u, o) => (String(u).startsWith("http://127.0.0.1") ? fetch(u, o) : fake(u, o));
  const app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, pusher: { enabled: {}, send: async () => [] },
    profileFill: pf.createProfileFill({ fetchImpl: mixed, allowPrivate: true }) });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); page.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("lookup API: ORCID + OpenAlex suggestion, then sign-up saves what the person kept", async () => {
  const r = await call("POST", "/api/profile/lookup", { orcid: "https://orcid.org/" + ORCID });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const f = r.json.found;
  assert.deepEqual(r.json.sources, ["orcid", "openalex"]);
  assert.equal(f.orcid, ORCID);
  assert.equal(f.institution, "Universiti Malaya", "ORCID wins over OpenAlex");
  assert.equal(f.field, "cs"); assert.equal(f.sub, "AI");
  assert.equal(f.cohort, 2022); assert.equal(f.degree, "phd");
  assert.equal(f.advisor.name, "Lee Wei Ming");

  const reg = await call("POST", "/api/register", { email: "siti@test.org", password: "password123", name: f.name, accept_terms: true,
    institution: f.institution, field: f.field, sub: f.sub, country: f.country, cohort: f.cohort, degree: f.degree,
    orcid: f.orcid, title: f.title, interests: f.interests, homepage: f.homepage, advisor: f.advisor });
  assert.equal(reg.status, 200, JSON.stringify(reg.json));
  const u = reg.json.user;
  assert.equal(u.orcid, ORCID); assert.equal(u.title, "Graduate Research Assistant"); assert.equal(u.cohort, 2022);
  assert.equal(u.interests, "medical imaging, deep learning, segmentation"); assert.equal(u.country, "MY");
  const tree = await call("GET", "/api/lineage/" + u.id, undefined, reg.cookie);
  assert.equal(tree.json.advisors[0].name, "Lee Wei Ming", "advisor goes in as an unconfirmed placeholder");
  assert.equal(tree.json.advisors[0].placeholder, true);

  const bad = await call("POST", "/api/register", { email: "x@test.org", password: "password123", name: "X", accept_terms: true, orcid: "1234" });
  assert.equal(bad.status, 400);
});

test("lookup API: profile page (follows a redirect, finds the ORCID link, honours robots.txt)", async () => {
  const site = "http://127.0.0.1:" + page.address().port;
  const r = await call("POST", "/api/profile/lookup", { url: site + "/old" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.sources, ["page", "orcid", "openalex"]);
  assert.equal(r.json.found.orcid, ORCID);
  assert.equal(r.json.found.homepage, site + "/staff/9");
  assert.equal(r.json.found.interests, "medical imaging, deep learning, segmentation", "ORCID keywords come first");

  const blocked = await call("POST", "/api/profile/lookup", { url: site + "/private/me" });
  assert.equal(blocked.status, 502);
});

test("lookup API: unknown ORCID, service down, bad input", async () => {
  assert.equal((await call("POST", "/api/profile/lookup", { orcid: "0000-0001-5109-3700" })).status, 404);
  const down = await call("POST", "/api/profile/lookup", { orcid: "0000-0003-1415-9269" });
  assert.equal(down.status, 502); assert.equal(down.json.error, "lookup_unavailable");
  assert.equal((await call("POST", "/api/profile/lookup", { orcid: "0000-0002-1825-0098" })).status, 400);
  assert.equal((await call("POST", "/api/profile/lookup", {})).status, 400);
  assert.equal((await call("POST", "/api/profile/lookup", { url: "ftp://x.org" })).status, 400);
});

test("without the test switch, private addresses are refused", async () => {
  const strict = pf.createProfileFill({ fetchImpl: fake });
  const r = await strict.lookup({ url: "http://127.0.0.1:9/" });
  assert.deepEqual(r.sources, []);
  assert.deepEqual(r.notes, ["page_unavailable"]);
  assert.equal(fake.calls.filter((u) => u.includes("127.0.0.1:9")).length, 0);
});
