"use strict";
// Conferences without an official website: source, unconfirmed facts and a registration/contact route. Run: npm test
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const registry = require("../server/registry.js");

test("a conference listed from a poster shows its source, what is unconfirmed and how to register", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-notice-"));
  const app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, limitFactor: 100, adminEmails: "boss@t.org",
    publicUrl: "https://confeine.example", pusher: { enabled: {}, send: async () => [] } });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const S = "http://127.0.0.1:" + app.server.address().port, H = { "x-confeine": "1", "content-type": "application/json" };
  try {
    const r = await fetch(S + "/api/register", { method: "POST", headers: H, body: JSON.stringify({ email: "boss@t.org", password: "password123", name: "Boss", accept_terms: true }) });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    const next = new Date().getUTCFullYear() + 1;
    const sid = registry.createSeries(app.db, { acronym: "PERFIX", name: "National Physics Test Conference", field: "phys", origin: "manual" });
    const save = await fetch(S + "/api/admin/series/" + sid + "/editions", { method: "POST", headers: { ...H, cookie }, body: JSON.stringify({
      start: next + "-03-08", end: next + "-03-10", city: "Kuala Lumpur", country: "MY", link: "", source: "https://uni.example.edu/news/perfix",
      notice: { kind: "poster", note: "Call-for-papers poster, Nov 2026", contact: "perfix@uni.example.edu", unconfirmed: ["venue", "nonsense"] } }) });
    assert.equal(save.status, 200, await save.text());
    const c = registry.listConferences(app.db, "2000-01-01").find((x) => x.acronym === "PERFIX");
    assert.deepEqual(c.notice, { kind: "poster", note: "Call-for-papers poster, Nov 2026", contact: "perfix@uni.example.edu", unconfirmed: ["venue"] });
    assert.equal(c.verifiedAt, "https://uni.example.edu/news/perfix");
    const page = await (await fetch(S + "/conferences/" + c.id)).text();
    assert.match(page, /Kuala Lumpur, Malaysia \(to be confirmed\)/);
    assert.match(page, /mailto:perfix@uni\.example\.edu/);
    assert.match(page, /Dates checked against the organizers(&#39;|&#x27;|')? call-for-papers poster/);
    // Bad values are dropped, not stored.
    assert.deepEqual(registry.cleanNotice({ kind: "rumour", contact: "javascript:alert(1)", unconfirmed: "dates, x" }), { unconfirmed: ["dates"] });
  } finally {
    app.server.closeAllConnections(); app.server.close(); fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
