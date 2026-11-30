"use strict";
// Bulk import: open datasets -> review queue; series for the tracker; deadline extraction.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const registry = require("../server/registry");
const importer = require("../server/importer");
const inspire = require("../server/importer/inspire");
const pack = require("../server/importer/pack");
const { extractDeadlines } = require("../server/tracker/extract");
const { checkSeries } = require("../server/tracker");

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  registry.ensure(db);
  return db;
}
const Y = new Date().getUTCFullYear() + 1;

// Two records shaped like INSPIRE's API answers.
const RECORDS = [
  { control_number: 1001, titles: [{ title: `Zimanyi School ${Y}` }], series: [{ name: "Zimanyi School", number: 26 }], opening_date: `${Y}-12-01`, closing_date: `${Y}-12-05`,
    addresses: [{ cities: ["Budapest"], country_code: "HU" }], urls: [{ value: "https://zimanyischool.kfki.hu/" }], inspire_categories: [{ term: "Theory-Nucl" }, { term: "Phenomenology-HEP" }] },
  { control_number: 1002, titles: [{ title: "Andres Florez", subtitle: `SILAFAE ${Y}` }], acronyms: ["SILAFAE"], opening_date: `${Y}-11-30`, closing_date: `${Y}-12-04`,
    addresses: [{ cities: ["Bogota"], country_code: "CO" }], urls: [{ value: "https://" }], inspire_categories: [{ term: "Astrophysics" }, { term: "Gravitation and Cosmology" }, { term: "Theory-HEP" }] },
];

test("INSPIRE records become physics candidates", async () => {
  const [a, b] = RECORDS.map(inspire.toCandidate);
  assert.equal(a.field, "phys"); assert.equal(a.sub, "HEP"); assert.equal(a.acronym, "Zimanyi School");
  assert.equal(a.link, "https://zimanyischool.kfki.hu/"); assert.equal(a.sourceId, "inspire:1001"); assert.equal(a.license, "CC0");
  // A person's name in the title: the subtitle names the event, and the empty URL falls back to the INSPIRE record.
  assert.equal(b.name, `SILAFAE ${Y}`); assert.equal(b.acronym, "SILAFAE"); assert.equal(b.sub, "ASTRO");
  assert.equal(b.link, "https://inspirehep.net/conferences/1002");
  assert.ok(b.confidence < a.confidence);
  // Paging through the API.
  const seen = [];
  const fake = async (url) => { seen.push(url); return { ok: true, json: async () => ({ hits: { hits: RECORDS.map((m) => ({ metadata: m })) } }) }; };
  const cands = await inspire.fetchCandidates({ fetch: fake, pause: 0 });
  assert.equal(cands.length, 2); assert.equal(seen.length, 1); assert.match(seen[0], /start_date=upcoming/);
});

test("candidates land in the review queue, deduplicated", () => {
  const db = freshDb();
  const sid = registry.createSeries(db, { acronym: "WCE", name: "World Congress of Examples", field: "med", website: "https://wce.example.org/" });
  registry.saveEdition(db, sid, { id: "wce" + Y, start: `${Y}-06-14`, end: `${Y}-06-17` }, "admin");
  const base = { source: "test", license: "CC0", field: "med", sub: "GEN", city: "Lisbon", country: "pt", confidence: 0.8 };
  const cands = [
    Object.assign({}, base, { sourceId: "t:1", acronym: "WCE", name: `World Congress of Examples ${Y}`, start: `${Y}-06-14`, end: `${Y}-06-17` }), // have it
    Object.assign({}, base, { sourceId: "t:2", acronym: "WCE", name: `World Congress of Examples ${Y + 1}`, start: `${Y + 1}-06-10`, end: `${Y + 1}-06-13`,
      deadlines: [{ type: "abstract", utc: `${Y + 1}-01-15T11:59:59Z` }] }), // next edition of a known series
    Object.assign({}, base, { sourceId: "t:3", acronym: "NSE", name: "New Symposium on Examples", start: `${Y}-09-01`, end: `${Y}-09-03`, link: "https://nse.example.org/" }),
    Object.assign({}, base, { sourceId: "t:4", acronym: "OLD", name: "Old Meeting", start: "2020-01-01", end: "2020-01-02" }),
    Object.assign({}, base, { sourceId: "t:5", acronym: "WS", name: "World Science Congress", start: `${Y}-03-01`, end: `${Y}-03-02`, link: "https://waset.org/x" }),
    Object.assign({}, base, { sourceId: "t:6", acronym: "BAD", name: "Bad field", field: "nope", start: `${Y}-03-01` }),
  ];
  const dry = importer.importCandidates(db, cands, { dryRun: true });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM review_items").get().n, 0, "dry run writes nothing");
  const r = importer.importCandidates(db, cands);
  assert.deepEqual(r.counts, dry.counts);
  assert.deepEqual([r.counts.existing, r.counts.new_edition, r.counts.new_series, r.counts.past, r.counts.blocked, r.counts.invalid], [1, 1, 1, 1, 1, 1]);
  const items = db.prepare("SELECT * FROM review_items ORDER BY id").all();
  assert.equal(items[0].kind, "new_edition"); assert.equal(items[0].series_id, sid);
  const p = JSON.parse(items[0].proposal), ev = JSON.parse(items[0].evidence);
  assert.equal(p.country, "PT"); assert.equal(p.deadlines[0].type, "abstract"); assert.equal(ev.source, "test"); assert.equal(ev.sourceId, "t:2");
  // Running the same import again adds nothing.
  assert.equal(importer.importCandidates(db, cands).counts.pending, 2);
  // A rejected finding is not proposed again.
  db.prepare("UPDATE review_items SET status = 'rejected' WHERE kind = 'new_series'").run();
  assert.equal(importer.importCandidates(db, cands).counts.rejected_before, 1);
});

test("society series are added for the tracker, once", () => {
  const db = freshDb();
  registry.createSeries(db, { acronym: "ASCO", name: "ASCO Annual Meeting", field: "med", website: "https://www.asco.org/annual-meeting" });
  const list = [
    { acronym: "ASCO", name: "ASCO Annual Meeting", website: "https://www.asco.org/annual-meeting", field: "med", sub: "ONC" },
    { acronym: "EAIE", name: "EAIE Conference", organizer: "European Association for International Education", website: "https://www.eaie.org/", field: "edu", sub: "HE" },
    { acronym: "X", name: "No website", website: "", field: "edu" },
  ];
  const r = importer.importSeries(db, list);
  assert.deepEqual([r.counts.existing, r.counts.added, r.counts.invalid], [1, 1, 1]);
  const s = db.prepare("SELECT * FROM series WHERE acronym = 'EAIE'").get();
  assert.equal(s.origin, "import:series"); assert.equal(s.tracking, 1); assert.equal(s.locked, 0); assert.ok(s.next_check_at);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM editions WHERE series_id = ?").get(s.id).n, 0, "not on the site until an edition is approved");
  assert.equal(importer.importSeries(db, list).counts.added, 0);
});

test("the bundled series list is valid", () => {
  const list = pack.readSeries(require("node:path").join(__dirname, "..", "data", "import", "series.json"));
  assert.ok(list.length >= 150);
  const r = importer.importSeries(freshDb(), list, { dryRun: true });
  assert.equal(r.counts.invalid, 0); assert.equal(r.counts.blocked, 0);
  assert.ok(Object.keys(r.byField).length >= 12, "covers most fields");
});

test("hand-checked edition lists: deadlines in local time become UTC", () => {
  assert.equal(pack.toUtc("2027-01-15", "UTC+8"), "2027-01-15T15:59:59Z");
  assert.equal(pack.toUtc("2027-01-15"), "2027-01-16T11:59:59Z"); // Anywhere on Earth
  assert.equal(pack.toUtc("2027-01-15 17:00", "UTC-5"), "2027-01-15T22:00:00Z");
});

test("submission deadlines are read from an official page", () => {
  const page = { title: "", metaDesc: "", text: [
    "Important dates", "Abstract submission deadline: 15 January 2027", "Call for papers opens 1 Sept 2026",
    "Early bird registration: 1 March 2027", "Full paper due", "March 30, 2027", "Abstract deadline extended to 22 January 2027",
    "Notification of acceptance: 1 April 2027", "The congress takes place 14-17 June 2027"].join("\n") };
  const d = extractDeadlines(page, "2027-06-14");
  assert.deepEqual(d.map((x) => [x.type, x.utc.slice(0, 10)]), [["submission open", "2026-09-02"], ["abstract", "2027-01-23"], ["paper", "2027-03-31"]]);
});

let site, siteBase;
before(async () => {
  site = http.createServer((req, res) => {
    const pages = { "/robots.txt": "", "/": `<title>Asian Example Forum</title><h1>AEF ${Y}</h1><p>The Asian Example Forum ${Y} will be held 10–12 November ${Y} in Kuala Lumpur, Malaysia.</p><p>Abstract submission deadline: 1 June ${Y}</p>` };
    const body = pages[req.url];
    res.writeHead(body === undefined ? 404 : 200, { "Content-Type": "text/html" });
    res.end(body || "");
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  siteBase = `http://127.0.0.1:${site.address().port}`;
});
after(() => site.close());

test("the tracker finds the first edition of a series added without dates, with its deadline", async () => {
  const db = freshDb();
  importer.importSeries(db, [{ acronym: "AEF", name: "Asian Example Forum", website: siteBase + "/", field: "soc", sub: "SOC" }]);
  const s = db.prepare("SELECT * FROM series WHERE acronym = 'AEF'").get();
  const r = await checkSeries(db, s, { fetch: { gap: 0 } });
  assert.match(r.outcome, /new_edition/);
  const p = JSON.parse(db.prepare("SELECT proposal FROM review_items WHERE kind = 'new_edition'").get().proposal);
  assert.deepEqual([p.start, p.end, p.city, p.country], [`${Y}-11-10`, `${Y}-11-12`, "Kuala Lumpur", "MY"]);
  assert.equal(p.deadlines[0].type, "abstract"); assert.equal(p.deadlines[0].utc.slice(0, 10), `${Y}-06-02`);
});
