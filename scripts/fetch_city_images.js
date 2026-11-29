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
const SKIP_FILE = /map|locator|location|flag|coat[_ ]of[_ ]arms|seal|logo|emblem|montage_icon|letter_from|oil_on_canvas|painting|engraving|portrait|protest|dimos_|administrative|factbook|minister|president|mayor|governor|ceremony|meeting|summit|signing|visit_|_visit|parade|riot|funeral|demonstration|cartoon|diagram|chart|graph|umbrella|occupy|revolution|movement|rally|election|campaign|strike|police|military|army|navy|air[_ ]force|soldier|jet|aircraft|tank|warship|black[_ ]knight|war[_ ]|_war|battle|memorial|cemetery|grave|tomb|smog|pollution|haze|fire|flood|disaster|earthquake|ruins|bomb|attack|crisis|slum|traffic[_ ]jam|\.svg|\.gif|\.tif/i;
// Extra photos are picked by file name alone, so they keep to plain city views.
const NOT_EXTRA = /religio|mosque|church|temple|cathedral|cattedrale|catedral|cathédrale|basilique|duomo|kirche|kerk|kirkja|iglesia|shrine|pagoda|monaster|basilica|synagogue|mausoleum|portrait|statue|museum_exhibit|interior|inside|shame|nazi|book[_ ]burning|kabukicho|red[_ ]light|nightclub|night[_ ]club|biergarten|beer|bar_|casino|props|breaking_bad|store|refinery|swimmers|iss0|view_of_earth|airport|prison|penitentiary/i;
const HISTORIC = /(^|[^0-9])(1[5-9][0-9]{2})([0-9]{2}){0,2}([^0-9]|$)/; // old photos and prints: "Singapore_1865", "Hong_Kong_1971"
const SCENIC = /skyline|aerial|panorama|cityscape|view|harbou?r|night|downtown|old[_ ]town|banner/i;

// Extra photos must be recent city views: named as one, taken since 1995 (no paintings or
// old prints), and not filed under events, damage, protests, war, religion or art.
const BAD_CATS = /painting|drawing|engraving|print|map|protest|demonstration|riot|disaster|damage|tornado|hurricane|flood|fire|explosion|accident|war|military|army|police|pandemic|covid|politic|election|religio|church|mosque|temple|cathedral|funeral|cemetery|people|portrait|events in|gala|parade|festival|satellite|sentinel|landsat|international space station|chart|diagram/i;
const EXTRA_NAME = /skyline|aerial|panorama|cityscape|city[_ ]view|view[_ ]of|view[_ ]from|downtown|harbou?r|waterfront|night|old[_ ]town|city[_ ]centre|city[_ ]center|cbd|river|lake|bay|beach/i;
function goodExtra(x) {
  return EXTRA_NAME.test(x.file) && !SKIP_FILE.test(x.file) && x._year >= 1995 && !BAD_CATS.test(x._cats) && !/_by_|google_art|lacma|woodcut|photochrom|lccn/i.test(x.file);
}

// Hand-picked photos where the article's own images are flags, maps or history.
const OVERRIDES = {
  "hong kong|HK": "Avenue_of_Stars,_Hong_Kong_(2052819038).jpg",
  "hong kong sar|CN": "Avenue_of_Stars,_Hong_Kong_(2052819038).jpg",
  "singapore|SG": "Marina_Bay_Sands_20250903_(1).jpg",
  "macau|MO": "Aerial_view_of_Macau_at_night.jpg",
  "macao|MO": "Aerial_view_of_Macau_at_night.jpg",
  "macau sar|CN": "Aerial_view_of_Macau_at_night.jpg",
  "heraklion|GR": "Kreta_-_Iraklion_-_Venezianische_Loggia.jpg",
  "luxembourg|LU": "Luxembourg_City_Night_Wikimedia_Commons.jpg",
  "istanbul|TR": "Historical_peninsula_and_modern_skyline_of_Istanbul.jpg",
};
const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Words that show a Wikipedia article is about a place in the right country.
const ALIASES = {
  US: ["United States", "U.S.", "American", "USA"], GB: ["United Kingdom", "England", "Scotland", "Wales", "Northern Ireland", "British"],
  KR: ["South Korea", "Korea"], TR: ["Turkey", "Türkiye", "Turkish"], CN: ["China", "Chinese"], HK: ["Hong Kong"], TW: ["Taiwan"], MO: ["Macau", "Macao"],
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

// Licence, author and a 1280px copy for up to 50 Commons files at once.
async function commonsInfo(files) {
  const out = {};
  for (let i = 0; i < files.length; i += 50) {
    const j = await getJson("https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&titles=" +
      encodeURIComponent(files.slice(i, i + 50).map((f) => "File:" + f).join("|")));
    const norm = {};
    for (const n of (j && j.query && j.query.normalized) || []) norm[n.to] = n.from;
    for (const page of Object.values((j && j.query && j.query.pages) || {})) {
      const ii = page.imageinfo && page.imageinfo[0];
      const name = (norm[page.title] || page.title).replace(/^File:/, "");
      if (!ii || ii.width < 800 || ii.width < ii.height) { out[name] = null; continue; } // landscape photos only
      const m = ii.extmetadata || {};
      const license = strip(m.LicenseShortName && m.LicenseShortName.value);
      const year = +((/\b(1[89]\d\d|20\d\d)\b/.exec(strip(m.DateTimeOriginal && m.DateTimeOriginal.value)) || [])[1] || 0);
      out[name] = /^(CC|Public domain|PD)/i.test(license) ? {
        url: String(ii.thumburl || ii.url).split("?")[0], file: name, page: ii.descriptionurl,
        author: strip(m.Artist && m.Artist.value).slice(0, 120), license, licenseUrl: (m.LicenseUrl && m.LicenseUrl.value) || "",
        _year: year, _cats: strip(m.Categories && m.Categories.value),
      } : null;
    }
  }
  return out;
}

// Wikipedia articles for up to 20 titles at once: { title: { title, url, text, image } }.
async function articles(titles) {
  const out = {};
  for (let i = 0; i < titles.length; i += 20) {
    const batch = titles.slice(i, i + 20);
    const j = await getJson("https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages|description|extracts|pageprops|info&inprop=url" +
      "&piprop=name&exintro=1&explaintext=1&exsentences=3&exlimit=max&ppprop=disambiguation&titles=" + encodeURIComponent(batch.join("|")));
    const q = (j && j.query) || {};
    const back = {};
    for (const n of (q.normalized || []).concat(q.redirects || [])) back[n.to] = back[n.from] || n.from;
    for (const page of Object.values(q.pages || {})) {
      if (page.missing !== undefined || (page.pageprops && page.pageprops.disambiguation !== undefined)) continue;
      let asked = page.title;
      while (back[asked] && back[asked] !== asked) asked = back[asked];
      out[asked] = { title: page.title, url: page.fullurl, text: (page.description || "") + " " + (page.extract || ""), image: page.pageimage || null };
    }
  }
  return out;
}

// Other photos in an article, when its lead image is a map, a flag or a portrait.
async function moreFiles(title) {
  const media = await getJson("https://en.wikipedia.org/api/rest_v1/page/media-list/" + encodeURIComponent(title.replace(/ /g, "_")));
  const files = ((media && media.items) || []).filter((it) => it.type === "image" && it.title).map((it) => it.title.replace(/^File:/, ""))
    .filter((f) => !SKIP_FILE.test(f) && !HISTORIC.test(f) && !NOT_EXTRA.test(f));
  // City views first: skylines and aerial shots, then photos named after the city.
  const word = title.split(/[ ,]/)[0].toLowerCase();
  const score = (f) => (SCENIC.test(f) ? 2 : 0) + (f.toLowerCase().includes(word) ? 1 : 0);
  return files.map((f, i) => [f, score(f), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]).slice(0, 16);
}

async function lookupAll(places, countries) {
  const words = (cc) => [(countries[cc] && countries[cc].en) || cc].concat(ALIASES[cc] || []);
  const result = new Map();
  // Round 1: the city name; round 2: "City, Country" for names that are ambiguous or elsewhere.
  let pending = places;
  // Round 0: a precise title ("Boulder, Colorado", "New York City") where the place text gives one.
  for (const round of [0, 1, 2]) {
    const titleOf = (p) => round === 0 ? p.title : round === 2 ? p.name + ", " + ((countries[p.country] && countries[p.country].en) || p.country) : p.name;
    const ask = pending.filter((p) => titleOf(p));
    const arts = await articles([...new Set(ask.map(titleOf))]);
    const next = [];
    for (const p of pending) {
      const a = titleOf(p) && arts[titleOf(p)];
      if (a && words(p.country).some((w) => a.text.includes(w))) result.set(p.key, { place: p, article: a });
      else next.push(p);
    }
    pending = next;
  }
  // Lead images, checked in batches.
  const lead = [...result.values()].map((r) => r.article.image).filter((f) => f && !SKIP_FILE.test(f));
  const info = await commonsInfo([...new Set(lead)]);
  const photos = new Map();
  for (const [key, r] of result) {
    const f = r.article.image;
    let photo = f && !SKIP_FILE.test(f) ? info[f] : null;
    if (!photo) {
      const extra = (await moreFiles(r.article.title)).filter((x) => !SKIP_FILE.test(x));
      const more = extra.length ? await commonsInfo(extra) : {};
      photo = extra.map((x) => more[x]).find(Boolean) || null;
    }
    if (photo) { const { _year, _cats, ...keep } = photo; photos.set(key, Object.assign(keep, { title: r.article.title, article: r.article.url })); }
  }
  return photos;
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
  // Hand-picked photos replace whatever was found.
  const picks = Object.entries(OVERRIDES).filter(([k, f]) => want.has(k) && (!out.cities[k] || out.cities[k].file !== f));
  if (picks.length) {
    const info = await commonsInfo([...new Set(picks.map((x) => x[1]))]);
    for (const [k, f] of picks) if (info[f]) { const { _year, _cats, ...keep } = info[f]; out.cities[k] = Object.assign(keep, { title: want.get(k).name, checked: today }); }
  }
  for (let i = todo.length - 1; i >= 0; i--) if (OVERRIDES[todo[i].key] && out.cities[todo[i].key] && out.cities[todo[i].key].url) todo.splice(i, 1);
  let found = 0;
  for (let i = 0; i < todo.length; i += 40) {
    const batch = todo.slice(i, i + 40);
    let photos = new Map();
    try { photos = await lookupAll(batch, build.countries || {}); } catch (e) { console.error("  batch failed:", e.message); }
    for (const p of batch) {
      const photo = photos.get(p.key);
      out.cities[p.key] = photo ? Object.assign(photo, { checked: today }) : { checked: today, status: "none" };
      if (photo) found++;
    }
    fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
    console.log(`  ${Math.min(i + 40, todo.length)}/${todo.length}, ${found} photos`);
  }
  // A few more photos per city, so conferences in the same city don't all look alike.
  const needAlts = Object.entries(out.cities).filter(([k, e]) => e.url && want.has(k) && (REFRESH || !e.alts));
  console.log(`more photos for ${needAlts.length} cities`);
  for (let i = 0; i < needAlts.length; i += 10) {
    const batch = needAlts.slice(i, i + 10);
    const lists = [];
    for (const [, e] of batch) lists.push((await moreFiles(e.title || "").catch(() => [])).filter((f) => f !== e.file && EXTRA_NAME.test(f)).slice(0, 8));
    const info = await commonsInfo([...new Set(lists.flat())]).catch(() => ({}));
    batch.forEach(([, e], j) => {
      const seen = new Set([e.url]);
      e.alts = lists[j].map((f) => info[f]).filter((x) => x && goodExtra(x) && !seen.has(x.url) && seen.add(x.url)).slice(0, 3)
        .map((x) => ({ url: x.url, file: x.file, page: x.page, author: x.author, license: x.license, licenseUrl: x.licenseUrl }));
    });
    fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
    if ((i / 10) % 5 === 4) console.log(`  ${i + batch.length}/${needAlts.length}`);
  }
  out.generated = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  out.note = "Host-city photos from Wikimedia Commons, used when a conference website has no share image. Each entry records the author and licence.";
  const sorted = Object.fromEntries(Object.keys(out.cities).sort().map((k) => [k, out.cities[k]]));
  fs.writeFileSync(FILE, JSON.stringify({ note: out.note, generated: out.generated, cities: sorted }, null, 1) + "\n");
  const total = Object.values(sorted).filter((e) => e.url).length;
  console.log(`${found} new photos; ${total} cities have a photo -> ${path.relative(ROOT, FILE)}`);
})().catch((e) => { console.error(e); process.exit(1); });
