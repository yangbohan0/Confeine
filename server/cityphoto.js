"use strict";
/*
 * Photos of host cities, for conferences whose official website has no share image.
 * Photos come from Wikimedia Commons under free licences; data/city_images.json is
 * filled by scripts/fetch_city_images.js and records the author and licence of each,
 * which the conference page shows.
 */
const fs = require("node:fs");
const path = require("node:path");
const { CITIES } = require("./tracker/cities");

const FILE = path.join(__dirname, "..", "data", "city_images.json");

function place(name, cc, region) {
  const base = name.toLowerCase() + "|" + cc;
  // Same-named US cities in different states get their own photos.
  const key = region && cc === "US" && !TITLES[base] ? base + "|" + region.toLowerCase() : base;
  return { name, key, country: cc, region, title: TITLES[base] || (region && region !== "D.C." ? name + ", " + region : region ? name + ", D.C." : null) };
}

// The city a conference takes place in, as { name, key }. Place text such as
// "KLCC, Kuala Lumpur, Malaysia" names a venue first, so a known city in any
// part of it wins over the stored city field.
function placeCity(c) {
  if (!c || c.mode === "online") return null;
  const parts = String(c.placeText || "").split(/[,;·|]/).map((s) => s.trim()).filter(Boolean);
  const names = parts.concat(c.city ? [c.city] : []);
  // A known city in the same country first; then any known city (Hong Kong is listed
  // under HK while some sources file it under CN).
  for (const strict of [true, false]) {
    for (const p of names) {
      const cc = CITIES[p.toLowerCase()];
      if (cc && (!strict || !c.country || cc === c.country)) return place(p, cc, regionAfter(parts, parts.indexOf(p), cc));
    }
  }
  // Not in our city list: the stored city, or else a part of the place text that is
  // not a venue ("Universitat Rovira i Virgili, Tarragona, Spain" → Tarragona).
  const plain = (x) => /^[\p{L} .'-]{2,40}$/u.test(x) && !/(univ|universit|hotel|centre|center|hall|campus|online|virtual|tbd|resort|institute|convention)/i.test(x);
  const name = c.country && [c.city].concat(parts.slice(0, -1)).find((x) => x && plain(x));
  if (name) return place(name, c.country, regionAfter(parts, parts.indexOf(name), c.country));
  return null;
}

const US_STATES = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
  NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", DC: "D.C." };
// Article titles for names that mean something else on their own.
const TITLES = {
  "new york|US": "New York City", "washington|US": "Washington, D.C.", "washington dc|US": "Washington, D.C.",
  // Same-named places: the US city that hosts conferences (universities), unless a state is given.
  "new brunswick|US": "New Brunswick, New Jersey", "rochester|US": "Rochester, New York", "columbus|US": "Columbus, Ohio",
  "burlington|US": "Burlington, Vermont", "notre dame|US": "Notre Dame, Indiana", "santa clara|US": "Santa Clara, California",
  "cambridge|US": "Cambridge, Massachusetts", "princeton|US": "Princeton, New Jersey", "ithaca|US": "Ithaca, New York",
};

// The US state after a city ("Boulder, CO, USA" → "Colorado"), so "Boulder, Colorado" finds the right article.
function regionAfter(parts, i, country) {
  if (country !== "US" || i < 0 || !parts[i + 1]) return null;
  const r = parts[i + 1].replace(/\./g, "").trim();
  if (US_STATES[r.toUpperCase()]) return US_STATES[r.toUpperCase()];
  return Object.values(US_STATES).find((v) => v.toLowerCase() === r.toLowerCase()) || null;
}

let cache = { mtime: 0, map: {} };
function photos() {
  try {
    const m = fs.statSync(FILE).mtimeMs;
    if (m !== cache.mtime) cache = { mtime: m, map: JSON.parse(fs.readFileSync(FILE, "utf8")).cities || {} };
  } catch { cache = { mtime: 0, map: {} }; }
  return cache.map;
}

// { url, credit: { author, license, licenseUrl, page, city } } or null.
function photoFor(c) {
  const place = placeCity(c);
  if (!place) return null;
  const p = photos()[place.key];
  if (!p || !p.url) return null;
  // Conferences in the same city take turns among its photos; each keeps the same one.
  const all = [p].concat(p.alts || []);
  let h = 0;
  for (const ch of String(c.id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = all[h % all.length];
  return { url: pick.url, credit: { author: pick.author || "", license: pick.license || "", licenseUrl: pick.licenseUrl || "", page: pick.page || "", city: p.title || place.name } };
}

// Changes whenever data/city_images.json changes, so caches built from it can be renewed.
function stamp() { photos(); return cache.mtime; }

module.exports = { placeCity, photoFor, photos, stamp, FILE };
