"use strict";
// Sign-up limits and test addresses. Run: npm test
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");

test("sign-up: a shared campus address gets 30 an hour, then a clear retry time; test addresses are not counted", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-register-"));
  const app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, pusher: { enabled: {}, send: async () => [] } });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + app.server.address().port;
  const reg = (email) => fetch(base + "/api/register", { method: "POST", headers: { "x-confeine": "1", "content-type": "application/json" },
    body: JSON.stringify({ email, password: "password123", name: "Scholar " + email.split("@")[0], accept_terms: true }) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    const before = (await (await fetch(base + "/api/stats")).json()).scholars;
    assert.equal((await reg("qa-01@example.com")).status, 200);
    assert.equal((await reg("lab@uni.test")).status, 200);
    assert.equal((await reg("real@um.edu.my")).status, 200);
    assert.equal((await (await fetch(base + "/api/stats")).json()).scholars, before + 1, "only the real address counts");
    for (let i = 3; i < 30; i++) assert.equal((await reg("s" + i + "@um.edu.my")).status, 200, "sign-up " + (i + 1));
    const over = await reg("late@um.edu.my");
    assert.equal(over.status, 429);
    assert.equal(over.json.error, "too_many_requests");
    assert.ok(over.json.retry_after > 0 && over.json.retry_after <= 3600, "says when to try again");
  } finally {
    app.server.closeAllConnections(); app.server.close(); fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
