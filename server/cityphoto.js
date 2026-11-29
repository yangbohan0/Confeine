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
      if (cc && (!strict || !c.country || cc === c.country)) return { name: p, key: p.toLowerCase() + "|" + cc, country: cc };
    }
  }
  if (c.city && c.country && /^[\p{L} .'-]{2,40}$/u.test(c.city) && !/\b(univ|universit|hotel|centre|center|hall|campus|online|virtual)/i.test(c.city)) {
    return { name: c.city, key: c.city.toLowerCase() + "|" + c.country, country: c.country };
  }
  return null;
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
  return { url: p.url, credit: { author: p.author || "", license: p.license || "", licenseUrl: p.licenseUrl || "", page: p.page || "", city: p.title || place.name } };
}

// Changes whenever data/city_images.json changes, so caches built from it can be renewed.
function stamp() { photos(); return cache.mtime; }

module.exports = { placeCity, photoFor, photos, stamp, FILE };
