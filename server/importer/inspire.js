"use strict";
/*
 * INSPIRE-HEP conferences (https://inspirehep.net/conferences).
 * INSPIRE's metadata is released under CC0, so we may store and show it.
 * Coverage: physics conferences, workshops and schools worldwide, mostly
 * high-energy, nuclear, astro, gravitation and quantum physics.
 *
 * INSPIRE lists the official website but rarely deadlines, so candidates come
 * without deadlines; the tracker reads them from the official site later.
 */
const { guessAcronym } = require("../tracker/discover");
const { CITIES } = require("../tracker/cities");

const API = "https://inspirehep.net/api/conferences";
const FIELDS = "control_number,titles,acronyms,series,opening_date,closing_date,addresses,urls,inspire_categories";
const UA = "ConfeineImporter/1.0 (+https://confeine.com/bot)";
const EVENT_WORDS = /\b(conference|congress|meeting|symposium|summit|workshop|school|colloquium|forum|days|week|seminar)\b/i;

// INSPIRE subject categories -> our physics sub-fields.
const SUB = {
  "Experiment-HEP": "HEP", "Phenomenology-HEP": "HEP", "Theory-HEP": "HEP", "Lattice": "HEP", "Accelerators": "HEP",
  "Experiment-Nucl": "HEP", "Theory-Nucl": "HEP", "Instrumentation": "HEP", "Computing": "HEP", "Data Analysis and Statistics": "HEP",
  "Astrophysics": "ASTRO", "Gravitation and Cosmology": "ASTRO",
  "Condensed Matter": "COND",
  "Quantum Physics": "GEN", "General Physics": "GEN", "Math and Math Physics": "GEN", "Other": "GEN",
};

function subFor(categories) {
  const votes = {};
  for (const c of categories || []) { const s = SUB[c.term]; if (s) votes[s] = (votes[s] || 0) + 1; }
  const order = ["HEP", "ASTRO", "COND", "GEN"];
  return order.reduce((best, s) => ((votes[s] || 0) > (votes[best] || 0) ? s : best), "HEP");
}

function officialLink(urls) {
  for (const u of urls || []) {
    try {
      const x = new URL(String(u.value || "").trim());
      if (/^https?:$/.test(x.protocol) && /\.[a-z]{2,}$/i.test(x.hostname)) return x.href;
    } catch { /* not a URL */ }
  }
  return null;
}

// "Chulalongkorn University, Bangkok" -> "Bangkok"; "Prevessin (CERN)" -> "Prevessin"; "Heidelberg University" -> "Heidelberg".
function cleanCity(raw) {
  if (!raw) return { city: null, known: false };
  const parts = String(raw).replace(/\(.*?\)/g, " ").split(",").map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const known = parts.find((p) => CITIES[p.toLowerCase()]);
  if (known) return { city: known, known: true };
  for (const p of parts) {
    const bare = p.replace(/\b(university|universit[äà]t|institute|campus|center|centre)( of)?\b/gi, " ").replace(/\s+/g, " ").trim();
    if (CITIES[bare.toLowerCase()]) return { city: bare, known: true };
  }
  const plain = parts.filter((p) => !/\d|universit|institut|foundation|center|centre|campus|laborator/i.test(p));
  return { city: plain.length ? plain[plain.length - 1] : null, known: false };
}

// One INSPIRE record -> one candidate (or null).
function toCandidate(m) {
  const t = (m.titles || [])[0] || {};
  let name = String(t.title || "").trim().replace(/^["“”']+|["“”']+$/g, "");
  // Some records put a contact person in the title and the event in the subtitle.
  let odd = false;
  if (t.subtitle && !EVENT_WORDS.test(name) && name.split(/\s+/).length <= 3) { name = String(t.subtitle).trim(); odd = true; }
  if (!name || !m.opening_date) return null;
  const series = (m.series || [])[0];
  const fromSeries = series && series.name && series.name.length <= 14 && !/\s.*\s/.test(series.name) ? series.name : "";
  const noYear = (a) => String(a || "").replace(/\s*['’]?((19|20)\d\d|\d\d)$/, "").trim();
  // "HEPNP2027", "Neutel 27" are fine; "Dark Matter" or "QIS; HEP" are not acronyms.
  const given = (m.acronyms || []).map(noYear).find((a) => /^[\p{L}\d&+-]{2,16}$/u.test(a) && /\p{Lu}/u.test(a));
  const acronym = given || noYear(fromSeries) || noYear(guessAcronym(name));
  const addr = (m.addresses || [])[0] || {};
  const place = cleanCity((addr.cities || [])[0]);
  const city = place.city;
  const online = /\b(online|virtual)\b/i.test(name + " " + (addr.place_name || "")) && !city;
  const link = officialLink(m.urls);
  const record = "https://inspirehep.net/conferences/" + m.control_number;
  let confidence = 0.7;
  if (m.series || (m.acronyms || []).length) confidence += 0.1;
  if (link) confidence += 0.05; else confidence -= 0.1;
  if (!city && !online) confidence -= 0.2;
  else if (city && !place.known) confidence -= 0.05;
  if (odd) confidence -= 0.15;
  if (/\bschool\b/i.test(name)) confidence -= 0.05; // a training school rather than a conference
  return {
    source: "inspire", sourceId: "inspire:" + m.control_number, license: "CC0",
    acronym, name, organizer: "", field: "phys", sub: subFor(m.inspire_categories),
    start: m.opening_date, end: m.closing_date || m.opening_date,
    city, country: addr.country_code || null, mode: online ? "online" : "in-person",
    link: link || record, deadlines: [], confidence,
    evidence: { url: record, snippet: [name, [m.opening_date, m.closing_date].filter(Boolean).join(" – "), [city, addr.country_code].filter(Boolean).join(", ")].join(" · ") },
  };
}

// Every upcoming conference INSPIRE lists. opts.fetch replaces global fetch (tests).
async function fetchCandidates(opts = {}) {
  const get = opts.fetch || fetch;
  const out = [];
  for (let page = 1; page <= (opts.maxPages || 20); page++) {
    const url = `${opts.api || API}?size=100&page=${page}&sort=dateasc&start_date=upcoming&fields=${FIELDS}`;
    const r = await get(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`INSPIRE answered ${r.status}`);
    const j = await r.json();
    const hits = (j.hits && j.hits.hits) || [];
    for (const h of hits) { const c = toCandidate(h.metadata || {}); if (c) out.push(c); }
    if (hits.length < 100) break;
    await new Promise((res) => setTimeout(res, opts.pause ?? 1000)); // be gentle with a shared public service
  }
  return out;
}

module.exports = { fetchCandidates, toCandidate, subFor, cleanCity };
