"use strict";
// Real addresses for search engines and link previews (server/seo.js): conference pages with
// schema.org Event data, listings by country and field, deadlines, sitemap.xml and robots.txt.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const registry = require("../server/registry");

test("seo: crawlable pages, structured data, sitemap and robots", async () => {
  const app = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "seo-")), tracker: false, imageProxy: false, limitFactor: 100, adminEmails: "boss@t.org",
    publicUrl: "https://confeine.example", clock: () => Date.parse("2027-01-10T00:00:00Z") });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const S = "http://127.0.0.1:" + app.server.address().port;
  try {
    await fetch(S + "/api/meta");
    const sid = registry.createSeries(app.db, { acronym: "SEOT", name: "Symposium on <Search> & Engines", field: "cs", sub: "AI", origin: "manual" });
    registry.saveEdition(app.db, sid, { year: 2027, start: "2027-05-03", end: "2027-05-05", city: "Kuala Lumpur", country: "MY", mode: "hybrid",
      deadlines: [{ type: "paper", utc: "2027-02-03T11:59:59Z" }, { type: "abstract", utc: "2027-01-20T09:00:00Z" }] }, "admin");
    // An admin edit rebuilds the cached conference list.
    const H = { "x-confeine": "1", "content-type": "application/json" };
    const r = await fetch(S + "/api/register", { method: "POST", headers: H, body: JSON.stringify({ email: "boss@t.org", password: "password123", name: "Boss", accept_terms: true }) });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    await fetch(S + "/api/admin/series/" + sid, { method: "PUT", headers: { ...H, cookie }, body: JSON.stringify({ name: "Symposium on <Search> & Engines" }) });
    const id = registry.listConferences(app.db, "2027-01-01").find((c) => c.acronym === "SEOT").id;
    const get = async (p) => { const res = await fetch(S + p); return { status: res.status, type: res.headers.get("content-type"), body: await res.text() }; };
    const page = await get("/conferences/" + id);
    assert.equal(page.status, 200);
    assert.match(page.body, /<title>SEOT 2027: Symposium on &lt;Search&gt; &amp; Engines \| Confeine<\/title>/);
    assert.match(page.body, new RegExp('<link rel="canonical" href="https://confeine.example/conferences/' + id + '">'));
    assert.match(page.body, /<meta property="og:url" content="https:\/\/confeine.example\/conferences\//);
    assert.match(page.body, /<meta name="cn-route" content="\/c\//);
    assert.match(page.body, /Paper submission<\/b> · 2 February 2027 \(AoE\)/);
    // An exact time from the organizers keeps its time, in the venue's zone (Kuala Lumpur, UTC+8), not "AoE".
    assert.match(page.body, /Abstract submission<\/b> · 20 January 2027, 17:00 GMT\+8/);
    assert.match(page.body, /src="\/assets\/app\.js\?v=[0-9a-f]{10}"/, "assets load from any path and are versioned");
    const ld = [...page.body.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const ev = ld.find((x) => x["@type"] === "Event");
    assert.equal(ev.startDate, "2027-05-03");
    assert.equal(ev.eventAttendanceMode, "https://schema.org/MixedEventAttendanceMode");
    assert.equal(ev.location[0].address.addressCountry, "MY");
    assert.ok(!/<\/script>/.test(ld.map((x) => JSON.stringify(x)).join("")));

    const country = await get("/conferences/country/malaysia");
    assert.equal(country.status, 200);
    assert.match(country.body, /<h1>Academic conferences in Malaysia 2027<\/h1>/);
    assert.match(country.body, /content="\/\?country=MY" data-path="\/conferences\/country\/malaysia"/);
    assert.match(country.body, new RegExp('href="/conferences/' + id + '"'));
    assert.equal((await get("/conferences/field/computer-science/artificial-intelligence")).status, 200);
    assert.equal((await get("/conferences/country/narnia")).status, 404);
    const missing = await get("/conferences/no-such-conference");
    assert.equal(missing.status, 404);
    assert.match(missing.body, /<meta name="robots" content="noindex">/);
    assert.match((await get("/deadlines")).body, /2 February 2027 \(AoE\)<\/b> · Paper submission/);

    const map = await get("/sitemap.xml");
    assert.match(map.type, /xml/);
    assert.match(map.body, new RegExp("<loc>https://confeine.example/conferences/" + id + "</loc>"));
    assert.match(map.body, /<loc>https:\/\/confeine.example\/conferences\/country\/malaysia<\/loc>/);
    assert.ok(!/\/u\/|#\//.test(map.body), "no scholar pages or hash routes");
    const robots = await get("/robots.txt");
    assert.match(robots.body, /Sitemap: https:\/\/confeine.example\/sitemap.xml/);
    assert.match(robots.body, /Disallow: \/api\//);

    const home = await get("/");
    assert.match(home.body, /"@type":"Organization"/);
    assert.match(home.body, /href="\/conferences"/);
    const asset = await fetch(S + "/assets/app.js?v=0123456789");
    assert.match(asset.headers.get("cache-control"), /immutable/);
    assert.equal((await fetch(S + "/assets/app.js")).headers.get("cache-control"), "no-cache");
  } finally {
    app.server.close();
    if (app.close) app.close();
  }
});
