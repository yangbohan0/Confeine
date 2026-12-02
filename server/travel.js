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

// Registration fees as the organizers publish them: { currency, items: [{ label, label_zh?, amount, tags: [...] }], source?, checked? }.
// Tags say who a rate is for: local (based in the host country), intl, student, member (the host institution or society),
// attendee (not presenting). Anything malformed is dropped, so a bad row never reaches the page.
const FEE_TAGS = ["local", "intl", "student", "member", "attendee"];
function cleanFees(f) {
  if (!f || typeof f !== "object" || !T.usdRates[f.currency] || !Array.isArray(f.items)) return null;
  const items = [];
  for (const x of f.items.slice(0, 12)) {
    const amount = Number(x && x.amount), label = String((x && x.label) || "").trim().slice(0, 120);
    if (!label || !Number.isFinite(amount) || amount < 0 || amount > 1e8) continue;
    const it = { label, amount: Math.round(amount * 100) / 100, tags: (Array.isArray(x.tags) ? x.tags : []).filter((t) => FEE_TAGS.includes(t)) };
    if (x.label_zh) it.label_zh = String(x.label_zh).trim().slice(0, 120);
    items.push(it);
  }
  if (!items.length) return null;
  const out = { currency: f.currency, items };
  if (typeof f.source === "string" && /^https?:\/\//.test(f.source)) out.source = f.source.slice(0, 500);
  if (typeof f.checked === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.checked)) out.checked = f.checked;
  return out;
}
// The rate most likely to apply: presenter over observer, the host-institution rate only if chosen, student if a student,
// local or international by where the scholar is based. The page lets them pick another.
function pickFee(fees, { local, student }) {
  const score = (x) => {
    const t = new Set(x.tags);
    if (t.has("member")) return -1;
    let s = 0;
    if (t.has("attendee")) s -= 2;
    if (t.has("student")) s += student ? 3 : -5;
    if (local !== null) { if (t.has("local")) s += local ? 2 : -5; if (t.has("intl")) s += local ? -5 : 2; }
    return s;
  };
  let best = 0, top = -Infinity;
  fees.items.forEach((x, i) => { const s = score(x); if (s > top) { top = s; best = i; } });
  return best;
}

// A rough nightly range for mid-range hotels near the venue, in USD. A known conference city has its own range;
// elsewhere it spreads around the country figure. Never presented as a quote: the page labels it an estimate.
const r10 = (n) => Math.round(n / 10) * 10;
function hotelRange(c) {
  const cc = String(c.country || "").toUpperCase(), city = norm(c.city).replace(/,.*$/, "");
  const H = T.hotelCities || {};
  const hit = H[city + "|" + cc] || H[plain(city) + "|" + cc];
  if (hit) return { lo: hit[0], hi: hit[1], basis: "city" };
  const k = T.countries[cc];
  const mid = k ? k[2] : 150;
  return { lo: r10(mid * 0.7), hi: r10(mid * 1.35), basis: k ? "country" : "none" };
}
// Where the venue is and how far it is from home: straight-line distance and a rough flying time (cruise ~800 km/h
// plus about an hour for take-off, landing and taxiing). Under 150 km it is a road or rail trip, so no flying time.
function placeOf(c, home) {
  const to = locate(c.city, c.country);
  if (!to) return null;
  const out = { venue: { lat: to.lat, lon: to.lon, basis: to.basis }, from: null, km: null, hours: null };
  const from = home && home.country ? locate(home.city, home.country) : null;
  if (from) {
    out.from = { lat: from.lat, lon: from.lon, basis: from.basis };
    out.km = km(from, to);
    out.hours = out.km < 150 ? null : Math.max(1, Math.round((out.km / 800 + 1) * 2) / 2);
  }
  return out;
}

// Within this distance the scholar is treated as local: no flight, no hotel, and only meals and local transport.
const LOCAL_KM = 60;

function budget(c, home, opts = {}) {
  const k = T.countries[c.country] || [0, 0, 150, 55];
  const s = stay(c);
  const hotels = hotelRange(c);
  let flight = null, dist = null, basis = null;
  const from = home && home.country ? locate(home.city, home.country) : null;
  const to = locate(c.city, c.country);
  if (from && to) {
    dist = km(from, to);
    flight = flightUsd(dist);
    basis = from.basis === "city" && to.basis === "city" ? "city" : "country";
  }
  // Local only when both ends are known cities; a country-level guess is too coarse to drop the hotel.
  const sameCity = home && home.city && c.city && plain(home.city) === plain(c.city) && home.country === c.country;
  const local = !!(sameCity || (dist !== null && basis === "city" && dist <= LOCAL_KM));
  const student = opts.student ?? isStudent(home && home.title);
  // Registration: only the organizers' published rates. Without them we leave it blank rather than guess.
  const fees = cleanFees(opts.fees);
  let registration = null, fee = null;
  if (fees) {
    const inCountry = home && home.country ? home.country === c.country : null;
    fee = Number.isInteger(opts.fee) && opts.fee >= 0 && opts.fee < fees.items.length ? opts.fee : pickFee(fees, { local: inCountry, student });
    registration = fees.items[fee].amount / T.usdRates[fees.currency];
  }
  return {
    usd: { registration, flight: local ? 0 : flight, hotel: local ? 0 : r10((hotels.lo + hotels.hi) / 2), daily: local ? Math.round(k[3] / 2) : k[3], visa: 0, other: 0 },
    nights: local ? 0 : s.nights, days: s.days, km: dist, basis, student, local, hotels,
    fees: fees ? Object.assign({}, fees, { usd: fees.items.map((x) => x.amount / T.usdRates[fees.currency]) }) : null, fee,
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
  if (b.fee !== undefined && b.fee !== null && Number.isInteger(+b.fee) && +b.fee >= 0 && +b.fee < 12) p.fee = +b.fee;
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

module.exports = { cleanFees, FEE_TAGS, locate, km, flightUsd, stay, budget, hotelRange, placeOf, visa, links, cleanPlan, currencyFor, isStudent,
  rates: T.usdRates, ratesUpdated: T.updated, passports: T.passports, hasCountry: (cc) => !!T.countries[cc] };
