"use strict";
// The image proxy downloads each conference image once, shares that download between
// requests that arrive together, and waits and retries when the image site says "too many requests".
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const registry = require("../server/registry");

test("image proxy: one download for simultaneous requests, retry after 429, then cache", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex");
  let hits = 0;
  const img = http.createServer((q, r) => {
    hits++;
    if (hits === 1) { r.writeHead(429, { "retry-after": "1", "content-type": "text/html" }); return r.end("slow down"); }
    setTimeout(() => { r.writeHead(200, { "content-type": "image/png" }); r.end(png); }, 200);
  });
  await new Promise((r) => img.listen(0, "127.0.0.1", r));
  const target = `http://127.0.0.1:${img.address().port}/p.png`;
  const app = createApp({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "img-")), tracker: false, imageProxy: true, adminEmails: "boss@t.org", limitFactor: 100 });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const S = "http://127.0.0.1:" + app.server.address().port;
  try {
    await fetch(S + "/api/meta");
    const sid = registry.createSeries(app.db, { acronym: "PXT", name: "Proxy Test", field: "cs", origin: "manual" });
    registry.saveEdition(app.db, sid, { year: 2027, start: "2027-05-01", end: "2027-05-02", city: "X", country: "MY", image: target }, "admin");
    const H = { "x-confeine": "1", "content-type": "application/json" };
    const r = await fetch(S + "/api/register", { method: "POST", headers: H, body: JSON.stringify({ email: "boss@t.org", password: "password123", name: "Boss", accept_terms: true }) });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    await fetch(S + "/api/admin/series/" + sid, { method: "PUT", headers: { ...H, cookie }, body: JSON.stringify({ name: "Proxy Test 2" }) }); // refresh the list

    const u = S + "/img?u=" + encodeURIComponent(target);
    const res = await Promise.all([fetch(u), fetch(u), fetch(u)]);
    assert.deepEqual(res.map((x) => x.status), [200, 200, 200]);
    assert.equal(res[0].headers.get("content-type"), "image/png");
    assert.equal(hits, 2, "one refused request, then one download shared by all three");
    assert.equal((await fetch(u)).status, 200);
    assert.equal(hits, 2, "served from the cache afterwards");
  } finally {
    app.server.close();
    img.close();
  }
});
