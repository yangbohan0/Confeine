"use strict";
// Trip planning for a conference: visa pointers, a rough budget and lodging search links.
// Everything here is an estimate built from data/travel.json; nothing calls a paid or third-party API.
const path = require("node:path");
const fs = require("node:fs");

const T = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "travel.json"), "utf8"));
const SCHENGEN = new Set(T.schengen);
const FREE = new Set(T.freeMovement);
const PASSPORTS = new Set(T.passports);

const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(d + "T00:00:00Z");

function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
function plain(s) { return norm(s).normalize("NFD").replace(/[̀-ͯ]/g, ""); }

// Where a city is: a known city, else the country's main hub. `basis` says which, so the page can be honest about it.
function locate(city, country) {
  const cc = String(country || "").toUpperCase();
  const c = norm(city).replace(/,.*$/, "");
  const hit = T.cities[c + "|" + cc] || T.cities[plain(c) + "|" + cc];
  if (hit) return { lat: hit[0], lon: hit[1], basis: "city" };
  const k = T.countries[cc];
  if (k) return { lat: k[0], lon: k[1], basis: "country" };
  return null;
}
function km(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)));
}
// Economy round trip, USD: a base plus a per-km rate that tapers on long hauls. Under 150 km people go by road or rail.
function flightUsd(dist) {
  if (dist < 150) return 0;
  const usd = 100 + 0.12 * Math.min(dist, 3000) + 0.07 * Math.max(0, dist - 3000);
  return Math.round(usd / 10) * 10;
}
// Arrive the day before, leave the day after.
function stay(c) {
  const start = dayMs(c.start), end = dayMs(c.end || c.start);
  const checkIn = iso(start - DAY), checkOut = iso(end + DAY);
  return { checkIn, checkOut, nights: Math.round((end - start) / DAY) + 2, days: Math.round((end - start) / DAY) + 1 };
}

function currencyFor(country) { return T.currencyByCountry[String(country || "").toUpperCase()] || "USD"; }
function isStudent(title) { return /student|phd candidate|doctoral|master|undergrad|博士生|硕士|研究生|本科/i.test(String(title || "")); }

function budget(c, home, opts = {}) {
  const k = T.countries[c.country] || [0, 0, 150, 55];
  const s = stay(c);
  let flight = null, dist = null, basis = null;
  const from = home && home.country ? locate(home.city, home.country) : null;
  const to = locate(c.city, c.country);
  if (from && to) {
    dist = km(from, to);
    flight = flightUsd(dist);
    basis = from.basis === "city" && to.basis === "city" ? "city" : "country";
  }
  const student = opts.student ?? isStudent(home && home.title);
  return {
    usd: { registration: student ? T.registration.student : T.registration.regular, flight, hotel: k[2], daily: k[3], visa: 0, other: 0 },
    nights: s.nights, days: s.days, km: dist, basis, student,
  };
}

function wikiPolicy(cc) {
  const n = T.wiki[cc] || null;
  return n ? "https://en.wikipedia.org/wiki/Visa_policy_of_" + n : null;
}
// What we can say about entry for this passport and host. We only state the certain cases (same country,
// EU/EEA/Swiss free movement); otherwise we point to the official site and give a timeline.
function visa(c, passport, countryNameEn) {
  const host = c.country === "PR" ? "US" : c.country;
  const p = PASSPORTS.has(passport) ? passport : "";
  const schengen = SCHENGEN.has(host);
  const v = T.visa[host] || (schengen ? {} : null);
  const base = schengen ? T.visa._schengen : {};
  const weeks = (v && v.weeks) || base.weeks || 8;
  const start = dayMs(c.start);
  const out = {
    host, passport: p, schengen,
    official: (v && v.url) || base.url || null,
    schengenUrl: schengen ? T.visa._schengen.url : null,
    etias: schengen ? T.visa._schengen.etias : null,
    eta: v && v.eta ? { name: v.eta[0], url: v.eta[1] } : null,
    arrival: v && v.arrival ? { name: v.arrival[0], url: v.arrival[1] } : null,
    waitTimes: (v && v.wait) || null,
    conferenceVisa: !!(v && v.conference),
    policy: wikiPolicy(host) || (countryNameEn ? "https://en.wikipedia.org/wiki/Visa_policy_of_" + countryNameEn.replace(/ /g, "_") : null),
    weeks,
    applyBy: iso(start - weeks * 7 * DAY),
    letterBy: iso(start - (weeks + 4) * 7 * DAY),
    kind: "check",
  };
  if (!p) out.kind = "unknown";
  else if (p === host || (p === "US" && host === "US")) out.kind = "domestic";
  else if (FREE.has(p) && (FREE.has(host))) out.kind = "free_movement";
  return out;
}

function links(c, home) {
  const s = stay(c);
  const where = [c.city, c.placeText && !c.city ? c.placeText : ""].filter(Boolean).join(" ") || c.placeText || "";
  const city = encodeURIComponent(c.placeText || where);
  const out = {
    checkIn: s.checkIn, checkOut: s.checkOut,
    booking: `https://www.booking.com/searchresults.html?ss=${city}&checkin=${s.checkIn}&checkout=${s.checkOut}&group_adults=1&no_rooms=1`,
    airbnb: `https://www.airbnb.com/s/${city}/homes?checkin=${s.checkIn}&checkout=${s.checkOut}&adults=1`,
    google: `https://www.google.com/travel/hotels/${city}?q=${encodeURIComponent("hotels near " + (c.placeText || where))}`,
    maps: `https://www.google.com/maps/search/${encodeURIComponent("hotels near " + (c.placeText || where))}`,
  };
  const from = home && (home.city || home.countryName);
  out.flights = "https://www.google.com/travel/flights?q=" + encodeURIComponent(
    "Flights to " + (c.city || c.placeText) + (from ? " from " + from : "") + " on " + s.checkIn + " through " + s.checkOut);
  return out;
}

// What a saved plan may hold. Unknown keys are dropped; numbers are clamped.
const MONEY = ["registration", "flight", "hotel", "daily", "visa", "other"];
const CHECKS = ["register", "letter", "visa", "flight", "hotel", "insurance"];
function cleanPlan(b) {
  const p = {};
  if (typeof b.currency === "string" && T.usdRates[b.currency]) p.currency = b.currency;
  if (typeof b.passport === "string" && PASSPORTS.has(b.passport)) p.passport = b.passport;
  if (typeof b.home_city === "string") p.home_city = b.home_city.trim().slice(0, 80);
  if (typeof b.home_country === "string" && T.countries[b.home_country]) p.home_country = b.home_country;
  if (b.student !== undefined) p.student = !!b.student;
  if (b.share_room !== undefined) p.share_room = !!b.share_room;
  const n = (x, max) => (Number.isFinite(+x) && +x >= 0 ? Math.min(Math.round(+x * 100) / 100, max) : undefined);
  if (b.amounts && typeof b.amounts === "object") {
    p.amounts = {};
    for (const k of MONEY) { const v = n(b.amounts[k], 1e9); if (v !== undefined && b.amounts[k] !== null && b.amounts[k] !== "") p.amounts[k] = v; }
  }
  for (const k of ["nights", "days"]) { const v = n(b[k], 60); if (v !== undefined && b[k] !== null && b[k] !== "") p[k] = Math.round(v); }
  if (b.checks && typeof b.checks === "object") {
    p.checks = {};
    for (const k of CHECKS) if (b.checks[k]) p.checks[k] = true;
  }
  return p;
}

module.exports = { locate, km, flightUsd, stay, budget, visa, links, cleanPlan, currencyFor, isStudent,
  rates: T.usdRates, ratesUpdated: T.updated, passports: T.passports, hasCountry: (cc) => !!T.countries[cc] };
