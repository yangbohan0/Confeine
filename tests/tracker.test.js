"use strict";
// The tracker against a small fake conference website served locally.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const registry = require("../server/registry");
const { checkSeries } = require("../server/tracker");
const { parseRobots, allowed } = require("../server/tracker/fetcher");
const discover = require("../server/tracker/discover");

let site, base;
const pages = {
  "/robots.txt": "User-agent: *\nDisallow: /private/\n",
  "/": `<title>World Congress of Examples</title><a href="/2028/">WCE 2028</a><a href="/private/2028">secret</a>`,
  "/2027/": `<h1>WCE 2027</h1><p>The World Congress of Examples 2027 takes place 14–17 June 2027 in Lisbon, Portugal.</p>
             <p>Abstract deadline: 15 January 2027</p>`,
  "/2028/": `<h1>WCE 2028</h1><p>Save the date: WCE 2028 will be held June 5-8, 2028, in Kyoto, Japan.</p>`,
  "/private/2028": `<p>WCE 2028: March 1-4, 2028</p>`,
  "/society/": `<title>Example Society</title><a href="/society/events/">Upcoming Events</a><a href="/society/news">News</a>`,
  "/society/events/": `<h1>Upcoming meetings</h1>
    <ul><li><a href="https://geo.example.org/2027">Asian Geoscience Symposium (AGS 2027)</a></li><li>12–15 October 2027 · Kuala Lumpur, Malaysia</li>
    <li>World Congress of Examples 2027, 14–17 June 2027, Lisbon</li>
    <li>Abstract submission deadline: 1 March 2027</li>
    <li>Book by 2 May 2027 to get the conference hotel rate</li></ul>`,
};
const hits = [];

before(async () => {
  site = http.createServer((req, res) => {
    hits.push(req.url);
    const body = pages[req.url];
    if (body === undefined) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": req.url.endsWith(".txt") ? "text/plain" : "text/html" });
    res.end(body);
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${site.address().port}`;
});
after(() => site.close());

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  registry.ensure(db);
  return db;
}

test("robots.txt rules", () => {
  const rules = parseRobots("User-agent: googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\nAllow: /admin/public\n");
  assert.equal(allowed(rules, "/admin/x"), false);
  assert.equal(allowed(rules, "/admin/public/x"), true);
  assert.equal(allowed(rules, "/meetings/2027"), true);
});

test("confirms the upcoming edition and proposes the next one", async () => {
  const db = freshDb();
  const sid = registry.createSeries(db, { acronym: "WCE", name: "World Congress of Examples", field: "med", website: base + "/" });
  registry.saveEdition(db, sid, { id: "wce2027", start: "2027-06-14", end: "2027-06-17", city: "Lisbon", country: "PT", link: base + "/2027/" }, "admin");
  const series = db.prepare("SELECT * FROM series WHERE id = ?").get(sid);
  const r = await checkSeries(db, series, { fetch: { gap: 0 } });
  assert.match(r.outcome, /confirmed/);
  assert.match(r.outcome, /new_edition/);
  const e = db.prepare("SELECT verified_source FROM editions WHERE id = 'wce2027'").get();
  assert.equal(e.verified_source, base + "/2027/");
  const item = db.prepare("SELECT * FROM review_items WHERE kind = 'new_edition'").get();
  const p = JSON.parse(item.proposal);
  assert.deepEqual([p.start, p.end, p.city, p.country], ["2028-06-05", "2028-06-08", "Kyoto", "JP"]);
  assert.ok(!hits.includes("/private/2028"), "robots.txt was respected");
  const s2 = db.prepare("SELECT next_check_at FROM series WHERE id = ?").get(sid);
  assert.ok(s2.next_check_at > new Date().toISOString(), "next check scheduled");
});

test("flags a change in dates for review instead of applying it", async () => {
  const db = freshDb();
  const sid = registry.createSeries(db, { acronym: "WCE", name: "World Congress of Examples", field: "med", website: base + "/" });
  registry.saveEdition(db, sid, { id: "wce2027", start: "2027-06-21", end: "2027-06-24", link: base + "/2027/" }, "admin");
  const r = await checkSeries(db, db.prepare("SELECT * FROM series WHERE id = ?").get(sid), { fetch: { gap: 0 } });
  assert.match(r.outcome, /changed/);
  const e = db.prepare("SELECT start FROM editions WHERE id = 'wce2027'").get();
  assert.equal(e.start, "2027-06-21", "edition unchanged until reviewed");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM review_items WHERE kind = 'changed_edition'").get().n, 1);
});

test("imports keep edited editions", () => {
  const db = freshDb();
  const build = { conferences: [{ id: "x2027", acronym: "X", name: "X Conf", year: 2027, field: "cs", start: "2027-01-01", end: "2027-01-03", source: "curated", link: "https://x.org/2027" }] };
  registry.importBuild(db, build);
  const sid = db.prepare("SELECT series_id FROM editions WHERE id = 'x2027'").get().series_id;
  registry.saveEdition(db, sid, { id: "x2027", start: "2027-01-02", end: "2027-01-04" }, "admin");
  const counts = registry.importBuild(db, build);
  assert.equal(counts.locked, 1);
  assert.equal(db.prepare("SELECT start FROM editions WHERE id = 'x2027'").get().start, "2027-01-02");
});

test("discovery finds new conferences on a society's events page and skips known ones", async () => {
  const db = freshDb();
  const sid = registry.createSeries(db, { acronym: "WCE", name: "World Congress of Examples", field: "med", website: base + "/" });
  registry.saveEdition(db, sid, { id: "wce2027", start: "2027-06-14", end: "2027-06-17", city: "Lisbon", country: "PT", link: base + "/2027/" }, "admin");
  db.prepare("INSERT INTO sources (url, name, field) VALUES (?, 'Example Society', 'earth')").run(base + "/society/");
  const src = db.prepare("SELECT * FROM sources").get();
  const r = await discover.checkSource(db, src, { fetch: { gap: 0 } });
  assert.ok(r.ok);
  assert.ok(hits.includes("/society/events/"), "followed the events link");
  assert.deepEqual(r.found.map((f) => [f.acronym, f.start, f.end, f.city]), [["AGS", "2027-10-12", "2027-10-15", "Kuala Lumpur"]]);
  const item = db.prepare("SELECT * FROM review_items WHERE kind = 'new_series'").get();
  const p = JSON.parse(item.proposal);
  assert.equal(p.field, "earth");
  assert.equal(p.organizer, "Example Society");
  assert.equal(p.link, "https://geo.example.org/2027");
  // Reading the page again does not propose it twice.
  await discover.checkSource(db, src, { fetch: { gap: 0 } });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM review_items WHERE kind = 'new_series'").get().n, 1);
});

test("discovery seeds its sources from the societies already tracked", () => {
  const db = freshDb();
  registry.createSeries(db, { acronym: "ABC", name: "ABC Meeting", field: "bio", website: "https://abc.example.org/", origin: "manual" });
  assert.equal(discover.seedSources(db), 1);
  assert.equal(discover.seedSources(db), 0, "only on the first run");
});
