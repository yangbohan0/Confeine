"use strict";
// Trip planner: visa pointers, budget estimate, saved plans and room sharing.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const travel = require("../server/travel.js");
const { createApp } = require("../server/index.js");

test("budget: flight estimate from home city, nights around the conference, student rate", () => {
  const c = { id: "x", start: "2026-12-07", end: "2026-12-10", city: "San Diego", country: "US", placeText: "San Diego, United States" };
  const b = travel.budget(c, { city: "Kuala Lumpur", country: "MY", title: "PhD student" });
  assert.equal(b.basis, "city");
  assert.ok(b.km > 13000 && b.km < 15000, String(b.km));
  assert.ok(b.usd.flight > 900 && b.usd.flight < 1800, String(b.usd.flight));
  assert.equal(b.nights, 5); // Dec 6 to Dec 11
  assert.equal(b.days, 4);
  assert.equal(b.student, true);
  assert.equal(travel.budget(c, { city: "", country: "" }).usd.flight, null);
  // Same city: no flight.
  assert.equal(travel.budget(c, { city: "San Diego", country: "US" }).usd.flight, 0);
  // Unknown city falls back to the country's hub.
  assert.equal(travel.budget(c, { city: "Nowhere", country: "MY" }).basis, "country");
});

test("visa: only the certain cases are stated; otherwise official links and a timeline", () => {
  const de = { start: "2026-12-07", end: "2026-12-10", country: "DE" };
  assert.equal(travel.visa(de, "DE").kind, "domestic");
  assert.equal(travel.visa(de, "FR").kind, "free_movement");
  assert.equal(travel.visa(de, "").kind, "unknown");
  const v = travel.visa(de, "MY");
  assert.equal(v.kind, "check");
  assert.equal(v.schengen, true);
  assert.match(v.official, /^https:\/\//);
  assert.ok(v.letterBy < v.applyBy && v.applyBy < de.start);
  const us = travel.visa({ start: "2026-12-07", country: "US" }, "MY");
  assert.equal(us.eta.name, "ESTA");
  assert.equal(us.weeks, 16);
  assert.ok(us.waitTimes);
  assert.equal(travel.visa({ start: "2026-12-07", country: "IN" }, "MY").conferenceVisa, true);
});

test("plans keep only known fields", () => {
  const p = travel.cleanPlan({ currency: "MYR", passport: "MY", evil: 1, amounts: { flight: 1200, hotel: -5, junk: 3 }, nights: 400, checks: { visa: true, hack: true } });
  assert.deepEqual(p, { currency: "MYR", passport: "MY", amounts: { flight: 1200 }, nights: 60, checks: { visa: true } });
  assert.deepEqual(travel.cleanPlan({ currency: "XXX", passport: "ZZ" }), {});
});

let server, base;
const jar = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-trip-"));
const confs = require("../data/conferences.json").conferences;
const CONF = confs.find((c) => c.start > new Date().toISOString().slice(0, 10) && c.mode !== "online") || confs[0];
async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json };
}
async function register(who, extra = {}) {
  const r = await call(who, "POST", "/api/register", Object.assign({ email: who + "@trip.org", password: "password123", name: who, accept_terms: true }, extra));
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.user;
}
before(async () => {
  const app = createApp({ dataDir, imageProxy: false, tracker: false, limitFactor: 100, emailTimer: false });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const T = "/api/conferences/" + encodeURIComponent(CONF.id);

test("trip: defaults for visitors, saved plan for scholars", async () => {
  const anon = await call("nobody", "GET", T + "/trip?passport=MY&home_country=MY&home_city=Kuala%20Lumpur");
  assert.equal(anon.status, 200);
  assert.equal(anon.json.passport, "MY");
  assert.equal(anon.json.currency, "MYR");
  assert.ok(anon.json.links.booking.startsWith("https://www.booking.com/"));
  assert.equal((await call("nobody", "PUT", T + "/trip", { currency: "EUR" })).status, 401);

  await register("tia", { country: "MY" });
  assert.equal((await call("tia", "PUT", "/api/me", { city: "Serdang" })).status, 200);
  const mine = await call("tia", "GET", T + "/trip");
  assert.equal(mine.json.passport, "MY"); // from the profile's country
  assert.equal(mine.json.home.city, "Serdang");
  const put = await call("tia", "PUT", T + "/trip", { currency: "EUR", passport: "CN", amounts: { registration: 500 }, checks: { letter: true } });
  assert.equal(put.status, 200);
  const again = await call("tia", "GET", T + "/trip");
  assert.equal(again.json.passport, "CN");
  assert.equal(again.json.currency, "EUR");
  assert.deepEqual(again.json.plan.amounts, { registration: 500 });
});

test("room sharing: attendees only, dates overlap, same-gender filter, blocks hide both ways", async () => {
  const s = travel.stay(CONF);
  const listing = (extra = {}) => Object.assign({ check_in: s.checkIn, check_out: s.checkOut }, extra);
  const ana = await register("ana");
  const ben = await register("ben");
  const cai = await register("cai");
  const dee = await register("dee");
  // Not attending: can't list, sees only a count.
  assert.equal((await call("ana", "PUT", T + "/roomshare", listing())).status, 403);
  for (const who of ["ana", "ben", "cai", "dee"]) await call(who, "POST", T + "/attend", { status: "interested" });
  assert.equal((await call("ana", "PUT", T + "/roomshare", listing({ gender: "woman", same_gender: true, note: "early riser" }))).status, 200);
  assert.equal((await call("ben", "PUT", T + "/roomshare", listing({ gender: "man" }))).status, 200);
  assert.equal((await call("cai", "PUT", T + "/roomshare", listing({ gender: "woman" }))).status, 200);
  // Same-gender needs a gender; bad dates are refused.
  assert.equal((await call("dee", "PUT", T + "/roomshare", listing({ same_gender: true }))).status, 400);
  assert.equal((await call("dee", "PUT", T + "/roomshare", { check_in: s.checkOut, check_out: s.checkIn })).status, 400);

  const names = async (who) => (await call(who, "GET", T + "/roomshare")).json.matches.map((m) => m.user.name).sort();
  assert.deepEqual(await names("ana"), ["cai"]); // ben is a man and ana asked for women only
  assert.deepEqual(await names("ben"), ["cai"]); // ana's listing is hidden from ben
  assert.deepEqual(await names("cai"), ["ana", "ben"]);
  const one = (await call("cai", "GET", T + "/roomshare")).json.matches.find((m) => m.user.name === "ana");
  assert.equal(one.gender, undefined); // gender is never sent
  assert.equal(one.note, "early riser");

  // Blocking hides listings both ways.
  await call("cai", "POST", "/api/blocks/" + ben.id);
  assert.deepEqual(await names("cai"), ["ana"]);
  assert.deepEqual(await names("ben"), []);
  // Leaving the conference removes the listing.
  await call("ana", "POST", T + "/attend", { status: null });
  assert.deepEqual(await names("cai"), []);
  const gone = await call("ana", "GET", T + "/roomshare");
  assert.equal(gone.json.attending, false);
  assert.equal(gone.json.mine, null);
  assert.equal(gone.json.matches.length, 0);
  assert.ok(ana.id && dee.id);
});
