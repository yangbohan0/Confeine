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

test("budget: registration only from published rates; local scholars get no flight or hotel", () => {
  const c = { id: "x", start: "2026-12-07", end: "2026-12-08", city: "Kuala Lumpur", country: "MY" };
  // No published rates: left blank rather than guessed.
  assert.equal(travel.budget(c, { city: "Tokyo", country: "JP" }).usd.registration, null);
  const fees = { currency: "MYR", items: [
    { label: "International presenter", amount: 600, tags: ["intl"] },
    { label: "Malaysia-based presenter", amount: 250, tags: ["local"] },
    { label: "Host university staff", amount: 150, tags: ["member"] },
    { label: "Student presenter", amount: 120, tags: ["student"] },
    { label: "Observer", amount: 80, tags: ["attendee", "bogus"] },
    { label: "", amount: 5 }, { label: "Bad", amount: -1 },
  ] };
  const myr = (b) => Math.round(b.usd.registration * 4.2);
  const local = travel.budget(c, { city: "Kuala Lumpur", country: "MY" }, { fees, student: false });
  assert.equal(local.local, true);
  assert.equal(local.usd.flight, 0);
  assert.equal(local.usd.hotel, 0);
  assert.equal(local.nights, 0);
  assert.equal(myr(local), 250);
  assert.equal(local.fees.items.length, 5); // the malformed rows are dropped
  assert.deepEqual(local.fees.items[4].tags, ["attendee"]);
  // Nearby (Petaling Jaya, ~10 km) is local too; Penang is not.
  assert.equal(travel.budget(c, { city: "Petaling Jaya", country: "MY" }).local, true);
  const penang = travel.budget(c, { city: "Penang", country: "MY" }, { fees });
  assert.equal(penang.local, false);
  assert.ok(penang.usd.flight > 0 && penang.nights > 0);
  assert.equal(myr(penang), 250);
  assert.equal(myr(travel.budget(c, { city: "Beijing", country: "CN" }, { fees })), 600);
  assert.equal(myr(travel.budget(c, { city: "Beijing", country: "CN" }, { fees, student: true })), 120);
  assert.equal(myr(travel.budget(c, { city: "Beijing", country: "CN" }, { fees, fee: 4 })), 80); // chosen on the page
  assert.equal(travel.cleanFees({ currency: "XXX", items: [{ label: "A", amount: 1 }] }), null);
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

test("trip: ICMET 2026 uses the organizers' published rates", async () => {
  const id = "/api/conferences/icmet2026/trip";
  const kl = await call("nobody", "GET", id + "?home_country=MY&home_city=Kuala%20Lumpur");
  assert.equal(kl.status, 200);
  assert.equal(kl.json.budget.fees.currency, "MYR");
  assert.equal(kl.json.budget.fees.items[kl.json.budget.fee].amount, 250);
  assert.equal(kl.json.budget.local, true);
  assert.equal(kl.json.budget.nights, 0);
  assert.match(kl.json.conf.reg_link, /^https:\/\/umevent\.um\.edu\.my\//);
  const abroad = await call("nobody", "GET", id + "?home_country=CN&home_city=Beijing");
  assert.equal(abroad.json.budget.fees.items[abroad.json.budget.fee].amount, 600);
  const observer = await call("nobody", "GET", id + "?home_country=CN&home_city=Beijing&fee=4");
  assert.equal(observer.json.budget.fees.items[observer.json.budget.fee].amount, 80);
  // A conference without published rates leaves registration blank.
  assert.equal((await call("nobody", "GET", T + "/trip?home_country=MY")).json.budget.usd.registration, null);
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
