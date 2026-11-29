#!/usr/bin/env node
/*
 * Find a photo of each host city on Wikimedia Commons, for conferences whose
 * official website has no share image. Saves data/city_images.json with the
 * photo, its author and licence (shown on the conference page).
 *
 *   node --no-warnings scripts/fetch_city_images.js              # cities not yet looked up
 *   node --no-warnings scripts/fetch_city_images.js --refresh    # look up every city again
 *   DATA_DIR=/var/lib/confeine node ...                           # also cover conferences in the live database
 *
 * Uses the Wikipedia and Commons APIs politely: one request at a time, with pauses.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { placeCity, FILE } = require("../server/cityphoto");

const ROOT = path.join(__dirname, "..");
const UA = "ConfeineBot/1.0 (https://confeine.com; support@confeine.com)";
const REFRESH = process.argv.includes("--refresh");
const RETRY_DAYS = 30;
const SKIP_FILE = /map|locator|location|flag|coat[_ ]of[_ ]arms|seal|logo|emblem|banner|montage_icon|\.svg|\.gif|\.tif/i;
const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Words that show a Wikipedia article is about a place in the right country.
const ALIASES = {
  US: ["United States", "U.S.", "American", "USA"], GB: ["United Kingdom", "England", "Scotland", "Wales", "Northern Ireland", "British"],
  KR: ["South Korea", "Korea"], CN: ["China", "Chinese"], HK: ["Hong Kong"], TW: ["Taiwan"], MO: ["Macau", "Macao"],
  AE: ["United Arab Emirates", "UAE", "Emirate"], NL: ["Netherlands", "Dutch"], CZ: ["Czech"], RU: ["Russia"], VN: ["Vietnam", "Viet Nam"],
};

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    await sleep(1200);
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!r) continue;
    if (r.status === 429 || r.status >= 500) { await sleep(10000 * (i + 1)); continue; }
    if (r.status === 404) return null;
    if (!r.ok) return null;
    return r.json();
  }
  throw new Error("unavailable");
}

const fileOf = (u) => { const m = /\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/.exec(u || ""); return m ? decodeURIComponent(m[1]) : null; };
const strip = (h) => String(h || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

async function commons(file) {
  const j = await getJson("https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&titles=" +
    encodeURIComponent("File:" + file));
  const page = j && Object.values(j.query.pages)[0];
  const ii = page && page.imageinfo && page.imageinfo[0];
  if (!ii || ii.width < 800 || ii.width < ii.height) return null; // landscape photos only
  const m = ii.extmetadata || {};
  const license = strip(m.LicenseShortName && m.LicenseShortName.value);
  if (!/^(CC|Public domain|PD)/i.test(license)) return null;
  return {
    url: String(ii.thumburl || ii.url).split("?")[0], file, page: ii.descriptionurl,
    author: strip(m.Artist && m.Artist.value).slice(0, 120), license, licenseUrl: (m.LicenseUrl && m.LicenseUrl.value) || "",
  };
}

async function lookup(name, cc, countries) {
  const country = (countries[cc] && countries[cc].en) || cc;
  const words = [country].concat(ALIASES[cc] || []);
  for (const title of [name, name + ", " + country]) {
    const s = await getJson("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/ /g, "_")));
    if (!s || s.type === "disambiguation") continue;
    const text = (s.description || "") + " " + (s.extract || "");
    if (!words.some((w) => text.includes(w))) continue;
    const files = [];
    const lead = fileOf(s.originalimage && s.originalimage.source);
    if (lead) files.push(lead);
    const media = await getJson("https://en.wikipedia.org/api/rest_v1/page/media-list/" + encodeURIComponent(s.titles.canonical));
    for (const it of (media && media.items) || []) {
      if (it.type === "image" && it.title) files.push(it.title.replace(/^File:/, ""));
      if (files.length > 8) break;
    }
    for (const f of [...new Set(files)]) {
      if (SKIP_FILE.test(f)) continue;
      const photo = await commons(f);
      if (photo) return Object.assign(photo, { title: s.titles.normalized || name, article: s.content_urls && s.content_urls.desktop.page });
    }
    return null;
  }
  return null;
}

(async () => {
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "conferences.json"), "utf8"));
  let confs = build.conferences;
  const dbPath = process.env.DATA_DIR && path.join(process.env.DATA_DIR, "confeine.db");
  if (dbPath && fs.existsSync(dbPath)) {
    const { DatabaseSync } = require("node:sqlite");
    const registry = require("../server/registry");
    const db = new DatabaseSync(dbPath, { readOnly: true });
    confs = confs.concat(registry.listConferences(db, "0000"));
    db.close();
  }
  const cutoff = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const want = new Map();
  for (const c of confs) {
    if (c.image || (c.end || c.start || "") < cutoff) continue;
    const p = placeCity(c);
    if (p && !want.has(p.key)) want.set(p.key, p);
  }
  const out = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { cities: {} };
  const todo = [...want.values()].filter((p) => {
    const e = out.cities[p.key];
    if (!e || REFRESH) return true;
    return !e.url && (Date.now() - Date.parse(e.checked)) / 864e5 > RETRY_DAYS;
  });
  console.log(`${want.size} host cities without official images; looking up ${todo.length}`);
  let found = 0, n = 0;
  for (const p of todo) {
    n++;
    try {
      const photo = await lookup(p.name, p.country, build.countries || {});
      out.cities[p.key] = photo ? Object.assign(photo, { checked: today }) : { checked: today, status: "none" };
      if (photo) found++;
    } catch (e) {
      out.cities[p.key] = { checked: today, status: "error" };
    }
    if (n % 20 === 0) { fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n"); console.log(`  ${n}/${todo.length}, ${found} photos`); }
  }
  out.generated = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  out.note = "Host-city photos from Wikimedia Commons, used when a conference website has no share image. Each entry records the author and licence.";
  const sorted = Object.fromEntries(Object.keys(out.cities).sort().map((k) => [k, out.cities[k]]));
  fs.writeFileSync(FILE, JSON.stringify({ note: out.note, generated: out.generated, cities: sorted }, null, 1) + "\n");
  const total = Object.values(sorted).filter((e) => e.url).length;
  console.log(`${found} new photos; ${total} cities have a photo -> ${path.relative(ROOT, FILE)}`);
})().catch((e) => { console.error(e); process.exit(1); });
