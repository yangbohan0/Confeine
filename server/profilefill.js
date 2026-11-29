"use strict";
/*
 * Fill in a new scholar's profile from what they have already published about themselves:
 * - their ORCID record (public API, no key), for name, institution, position, country,
 *   degrees (which gives the cohort), keywords and biography;
 * - OpenAlex (by ORCID) for research topics, which we map onto our own fields;
 * - optionally their university profile page, read once and best effort.
 * Nothing is saved here: the result is a suggestion the person reviews and edits.
 */
const dns = require("node:dns").promises;
const net = require("node:net");
const { parseRobots, allowed, UA } = require("./tracker/fetcher");

const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

// "https://orcid.org/0000-0002-1825-0097", "orcid.org/…", "0000 0002 1825 0097" → "0000-0002-1825-0097"
function normalizeOrcid(s) {
  const m = /(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})[\s-]?(\d{3}[\dXx])/.exec(String(s || ""));
  if (!m) return "";
  const id = (m[1] + "-" + m[2] + "-" + m[3] + "-" + m[4]).toUpperCase();
  return ORCID_RE.test(id) && checksumOk(id) ? id : "";
}
// ORCID's last character is an ISO 7064 11-2 check digit, which catches most typos.
function checksumOk(id) {
  const d = id.replace(/-/g, "");
  let total = 0;
  for (let i = 0; i < 15; i++) total = (total + Number(d[i])) * 2;
  const r = (12 - (total % 11)) % 11;
  return d[15] === (r === 10 ? "X" : String(r));
}

/* ---------------- degrees and cohort ---------------- */
function degreeOf(title) {
  const t = String(title || "").toLowerCase();
  if (/post-?doc|博士后/.test(t)) return "postdoc";
  if (/\bph\.?\s?d\b|doctor|dphil|d\.phil|\bedd\b|\bdba\b|博士/.test(t)) return "phd";
  if (/master|\bm\.?\s?(sc|s|a|eng|phil|ba|ed)\b|\bmba\b|\bllm\b|硕士|研究生/.test(t)) return "master";
  if (/bachelor|\bb\.?\s?(sc|s|a|eng|ed)\b|\bllb\b|undergrad|本科|学士/.test(t)) return "bachelor";
  return "";
}
const year = (d) => { const y = d && d.year && Number(d.year.value); return Number.isInteger(y) ? y : null; };
const val = (x) => (x && typeof x === "object" && "value" in x ? x.value : x) || "";

// Each employment / education / qualification as a flat row.
function affiliations(record, kind, key) {
  const groups = (((record || {})["activities-summary"] || {})[kind] || {})["affiliation-group"] || [];
  const out = [];
  for (const g of groups) for (const s of g.summaries || []) {
    const a = s[key];
    if (!a || !a.organization) continue;
    out.push({
      org: String(a.organization.name || "").trim(), country: String(((a.organization.address || {}).country) || "").toUpperCase(),
      dept: String(a["department-name"] || ""), role: String(a["role-title"] || ""),
      start: year(a["start-date"]), end: year(a["end-date"]),
    });
  }
  return out;
}
const newestFirst = (a, b) => (b.start || 0) - (a.start || 0);

/* ---------------- advisor in free text ---------------- */
const TITLE = "(?:(?:Assoc(?:iate)?\\.?|Asst\\.?|Assistant|Emeritus)\\s+)?(?:Prof(?:essor)?\\.?|Dr\\.?)\\s*";
const NAME = "([A-Z][A-Za-z'’\\-]+(?:\\s+(?:bin|binti|van|von|de|da|al|el|[A-Z][A-Za-z'’\\-.]*)){1,4})";
const ADVISOR_EN = [
  new RegExp("(?:under\\s+the\\s+)?(?:supervision|guidance|mentorship)\\s+of\\s+(?:" + TITLE + ")?" + NAME),
  new RegExp("(?:supervised|advised|mentored)\\s+by\\s+(?:" + TITLE + ")?" + NAME),
  new RegExp("(?:supervisor|advisor|adviser)s?\\s*(?:is|was|:|-|–)?\\s*(?:" + TITLE + ")?" + NAME, "i"),
];
const ADVISOR_ZH = /(?:导师|指导老师|指导教师|师从)\s*(?:[:：为是]\s*)?([一-龥]{2,4}?)(?=教授|副教授|研究员|老师|博士|[，,。；;\s（(]|$)/;
const STOP = /^(the|my|a|an|his|her|their|prof|professor|dr|university|department|school|faculty|of)$/i;

function findAdvisor(text) {
  const s = String(text || "").replace(/\s+/g, " ");
  const zh = ADVISOR_ZH.exec(s);
  if (zh) return zh[1];
  for (const re of ADVISOR_EN) {
    const m = re.exec(s);
    if (!m) continue;
    // Stop at words that start a new phrase ("Prof. Lee Wei at University…").
    const words = m[1].split(/\s+/);
    const cut = words.findIndex((w, i) => i > 0 && /^(at|in|from|and|on|University|Department|School|Faculty|Institute|College)$/.test(w));
    const name = (cut > 0 ? words.slice(0, cut) : words).join(" ").replace(/[.,;:]+$/, "");
    if (name.split(" ").length >= 2 && !STOP.test(name.split(" ")[0])) return name;
  }
  return "";
}

/* ---------------- research topics → our fields ---------------- */
// Matched against OpenAlex subfield names first (then field names, then ORCID keywords). First rule wins.
const FIELD_RULES = [
  [/artificial intelligence|machine learning|computer vision|pattern recognition|natural language|deep learning|neural net/, "cs:AI"],
  [/graphics|computer-aided design|media technology|multimedia/, "cs:CG"],
  [/security|cryptograph|privacy/, "cs:SC"],
  [/computer networks|wireless|internet of things|networking/, "cs:NW"],
  [/software|programming language/, "cs:SE"],
  [/human-computer|human computer|interaction/, "cs:HI"],
  [/computational theory|theory of computation|algorithms/, "cs:CT"],
  [/hardware and architecture|parallel|distributed|storage/, "cs:DS"],
  [/^information systems$|data mining|information retrieval|database/, "cs:DB"],
  [/computer science|computing/, "cs"],
  [/biomedical engineering|bioengineering/, "eng:BME"],
  [/aerospace/, "eng:AERO"],
  [/chemical engineering|process chemistry/, "eng:CHE"],
  [/electrical|electronic engineering|signal processing|control and systems/, "eng:EE"],
  [/mechanical|mechanics of materials/, "eng:ME"],
  [/civil|structural|building|construction|architecture/, "eng:CIV"],
  [/industrial|manufactur/, "eng:IND"],
  [/^energy|renewable|fuel technology|nuclear energy|energy engineering/, "eng:ENER"],
  [/engineering/, "eng"],
  [/statistic|probability/, "math:STAT"],
  [/operations research|management science|decision sciences/, "math:OR"],
  [/applied math|computational math|numerical|modeling and simulation/, "math:APPL"],
  [/algebra|number theory|geometry|topology|^analysis$|discrete math|^logic$/, "math:PURE"],
  [/mathemat/, "math"],
  [/nuclear and high energy|high energy|particle/, "phys:HEP"],
  [/astronomy|astrophysic|space and planetary/, "phys:ASTRO"],
  [/optics|photonic/, "phys:OPT"],
  [/condensed matter|surfaces, coatings/, "phys:COND"],
  [/physics/, "phys:GEN"],
  [/nano/, "chem:NANO"],
  [/polymer/, "chem:POLY"],
  [/materials|ceramics|metals and alloys/, "chem:MAT"],
  [/chemistry/, "chem:GEN"],
  [/food science/, "agri:FOOD"],
  [/agronomy|crop|plant science|horticulture|soil science/, "agri:CROP"],
  [/veterinary|animal science|equine|small animals|food animals/, "agri:ANIM"],
  [/forestry|aquatic science|fisheries/, "agri:FOR"],
  [/agricultural econ/, "agri:AGEC"],
  [/oncology|cancer/, "med:ONC"],
  [/cardiology|cardiovascular/, "med:CARD"],
  [/neurology/, "med:NEURO"],
  [/public health|epidemiology|health policy|occupational health/, "med:PH"],
  [/pharmac|toxicology|drug discovery/, "med:PHARM"],
  [/surgery|orthopedic|anesthesiology/, "med:SURG"],
  [/pediatric/, "med:PED"],
  [/nursing/, "med:NUR"],
  [/dentist|dental|oral surgery/, "med:DENT"],
  [/psychiatr/, "med:PSYC"],
  [/neuroscience/, "bio:NEURO"],
  [/genetics|genomic/, "bio:GENE"],
  [/microbiology|immunology|virology|parasitology/, "bio:MICRO"],
  [/ecology|evolution|insect science/, "bio:ECO"],
  [/molecular biology|cell biology|biochemistry|biophysics|structural biology/, "bio:MOL"],
  [/medicine|radiology|health professions|health sciences/, "med:GEN"],
  [/remote sensing|computers in earth sciences|geograph(?!y, planning)/, "earth:GIS"],
  [/geology|geophysics|geochemistry|earth-surface/, "earth:GEO"],
  [/atmospheric|climate|global and planetary change/, "earth:CLIM"],
  [/ocean/, "earth:OCEAN"],
  [/environmental|pollution|waste management|conservation|sustainab/, "earth:ENV"],
  [/earth and planetary/, "earth"],
  [/agricultural|biological sciences/, "agri"],
  [/accounting/, "econ:ACC"],
  [/finance|banking/, "econ:FIN"],
  [/marketing/, "econ:MKT"],
  [/tourism|hospitality/, "econ:TOUR"],
  [/management information|management of technology/, "econ:IS"],
  [/economics|econometrics/, "econ:ECON"],
  [/management|business|strategy|organizational behavior/, "econ:MGMT"],
  [/psycholog/, "soc:PSY"],
  [/political|public administration|international relations/, "soc:POL"],
  [/communication|media/, "soc:COMM"],
  [/anthropolog|cultural studies/, "soc:ANTH"],
  [/urban studies|geography, planning|demography/, "soc:GEOG"],
  [/higher education/, "edu:HE"],
  [/e-learning|educational technology/, "edu:TECH"],
  [/language teaching|tesol|second language/, "edu:LANG"],
  [/education/, "edu:GEN"],
  [/international law/, "law:INTL"],
  [/intellectual property/, "law:IP"],
  [/\blaw\b/, "law:GEN"],
  [/islam/, "hum:ISL"],
  [/linguistic|language/, "hum:LING"],
  [/history/, "hum:HIST"],
  [/philosophy/, "hum:PHIL"],
  [/literature|literary/, "hum:LIT"],
  [/religio/, "hum:REL"],
  [/visual arts|music|arts/, "hum:ARTS"],
  [/sociology|social sciences|gender studies/, "soc:SOC"],
];
function ruleFor(text) {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return "";
  for (const [re, key] of FIELD_RULES) if (re.test(t)) return key;
  return "";
}
// OpenAlex topics (each with subfield, field and how many works) and ORCID keywords → { field, sub }.
function guessField(topics, keywords) {
  const score = new Map();
  const add = (key, w) => { if (key) score.set(key, (score.get(key) || 0) + w); };
  for (const t of (topics || []).slice(0, 10)) {
    const w = t.count || 1;
    add(ruleFor((t.subfield || {}).display_name) || ruleFor((t.field || {}).display_name), w);
  }
  if (!score.size) for (const k of keywords || []) add(ruleFor(k), 1);
  if (!score.size) return { field: "", sub: "" };
  // Votes for "cs" also count towards "cs:AI" and friends, and the other way round when choosing the field.
  const byField = new Map();
  for (const [k, w] of score) { const f = k.split(":")[0]; byField.set(f, (byField.get(f) || 0) + w); }
  const field = [...byField].sort((a, b) => b[1] - a[1])[0][0];
  const subs = [...score].filter(([k]) => k.startsWith(field + ":")).sort((a, b) => b[1] - a[1]);
  return { field, sub: subs.length ? subs[0][0].split(":")[1] : "" };
}

/* ---------------- ORCID record → suggestion ---------------- */
function fromOrcid(record) {
  const person = (record && record.person) || {};
  const nm = person.name || {};
  const name = String(val(nm["credit-name"]) || [val(nm["given-names"]), val(nm["family-name"])].filter(Boolean).join(" ")).trim();
  const jobs = affiliations(record, "employments", "employment-summary").sort(newestFirst);
  const studies = affiliations(record, "educations", "education-summary")
    .concat(affiliations(record, "qualifications", "qualification-summary")).sort(newestFirst);
  const current = jobs.find((j) => !j.end) || jobs[0] || null;
  const studying = studies.find((s) => !s.end && s.start) || null;
  // Where they are now: a current job, or else the degree they're studying for.
  const now = current && (!studying || !current.end) ? current : studying || current;
  // Their cohort: the most recent graduate degree (PhD before master's when both started the same year).
  const grad = studies.map((s) => Object.assign({ degree: degreeOf(s.role) }, s)).filter((s) => s.degree === "phd" || s.degree === "master")
    .sort((a, b) => (b.start || 0) - (a.start || 0) || (a.degree === "phd" ? -1 : 1))[0] || null;
  const keywords = ((person.keywords || {}).keyword || []).map((k) => String(k.content || "").trim()).filter(Boolean)
    .flatMap((k) => k.split(/\s*[,;，；]\s*/)).filter(Boolean);
  const bio = String(((person.biography || {}).content) || "").trim();
  const urls = ((person["researcher-urls"] || {})["researcher-url"] || []).map((u) => String(val(u.url) || "")).filter((u) => /^https?:\/\//.test(u));
  const country = (now && now.country) || String(val((((person.addresses || {}).address || [])[0] || {}).country) || "").toUpperCase();
  const out = {
    name, institution: now ? now.org : "", title: current && !current.end ? current.role : (studying ? degreeLabel(degreeOf(studying.role)) : ""),
    country: /^[A-Z]{2}$/.test(country) ? country : "",
    cohort: grad && grad.start ? grad.start : null, degree: grad ? grad.degree : "",
    interests: keywords.slice(0, 8).join(", ").slice(0, 200), bio: bio.slice(0, 600),
    homepage: urls[0] || "", keywords,
  };
  const advName = findAdvisor(bio);
  if (advName) out.advisor = { name: advName, institution: grad ? grad.org : "" };
  out.studies = studies.slice(0, 6).map((s) => ({ institution: s.org, degree: degreeOf(s.role), role: s.role, start: s.start, end: s.end }));
  return out;
}
function degreeLabel(d) { return { phd: "PhD student", master: "Master's student", bachelor: "Undergraduate", postdoc: "Postdoc" }[d] || ""; }

/* ---------------- a university profile page ---------------- */
const decode = (s) => String(s || "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n));
function meta(html, prop) {
  const re = new RegExp("<meta[^>]+(?:property|name)=[\"']" + prop + "[\"'][^>]*>", "i");
  const tag = re.exec(html);
  const c = tag && /content=["']([^"']*)["']/i.exec(tag[0]);
  return c ? decode(c[1]).trim() : "";
}
function pageText(html) {
  return decode(String(html).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr|dt|dd)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\n\s*/g, "\n").trim();
}
function fromPage(html, pageUrl) {
  const out = {};
  const ld = [];
  for (const m of String(html).matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1]); ld.push(...(Array.isArray(j) ? j : j["@graph"] || [j])); } catch { /* not JSON */ }
  }
  const p = ld.find((x) => x && /Person/.test(x["@type"]));
  if (p) {
    out.name = String(p.name || "").trim();
    const aff = Array.isArray(p.affiliation) ? p.affiliation[0] : p.affiliation || p.worksFor;
    if (aff) out.institution = String(aff.name || aff || "").trim();
    if (p.jobTitle) out.title = String(p.jobTitle).trim();
  }
  const orcid = normalizeOrcid((/orcid\.org\/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i.exec(html) || [])[1]);
  if (orcid) out.orcid = orcid;
  if (!out.name) {
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
    const t = h1 ? pageText(h1[1]) : (meta(html, "og:title") || "").split(/\s[|–-]\s/)[0];
    if (t && t.length <= 80) out.name = t.replace(/^(Prof(essor)?\.?|Dr\.?|Assoc\.? Prof\.?)\s+/i, "").trim();
  }
  if (!out.institution) out.institution = meta(html, "og:site_name").slice(0, 120);
  const text = pageText(html);
  // "Research interests: …" (or 研究方向：…) up to the end of that paragraph.
  const ri = /(?:research\s+(?:interests?|areas?|focus)|areas?\s+of\s+(?:expertise|interest)|研究方向|研究兴趣|研究领域)\s*[:：]?\s*\n?([^\n]{3,300})/i.exec(text);
  if (ri) out.interests = ri[1].replace(/\s*[•·|]\s*/g, ", ").trim().slice(0, 200);
  const adv = findAdvisor(text);
  if (adv) out.advisor = { name: adv, institution: out.institution || "" };
  out.homepage = pageUrl;
  for (const k of Object.keys(out)) if (out[k] === "") delete out[k];
  return out;
}

// Only public web addresses: no localhost, private networks or cloud metadata endpoints.
function isPublicIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return !(a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  const x = ip.toLowerCase();
  if (x.startsWith("::ffff:")) return isPublicIp(x.slice(7));
  return !(x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe80"));
}
async function publicHost(hostname) {
  const h = hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(h) ? [{ address: h }] : await dns.lookup(h, { all: true });
  return addrs.length > 0 && addrs.every((a) => isPublicIp(a.address));
}

/*
 * The lookup service. `fetchImpl` is replaceable for tests; `allowPrivate` lets tests use a local server.
 */
function createProfileFill({ fetchImpl = fetch, allowPrivate = false, orcidBase = "https://pub.orcid.org/v3.0", openalexBase = "https://api.openalex.org" } = {}) {
  async function getJson(url) {
    const r = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "Confeine/1.0 (+https://confeine.com)" }, signal: AbortSignal.timeout(10000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error("http_" + r.status);
    return r.json();
  }
  // Read a page as text, following at most 3 redirects, each checked again; robots.txt is honoured.
  async function getPage(start) {
    let url = start;
    for (let hop = 0; hop < 4; hop++) {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error("bad_url");
      if (!allowPrivate && !(await publicHost(u.hostname))) throw new Error("bad_url");
      if (hop === 0) {
        try {
          const rb = await fetchImpl(u.origin + "/robots.txt", { headers: { "User-Agent": UA }, redirect: "manual", signal: AbortSignal.timeout(6000) });
          if (rb.status === 200 && !allowed(parseRobots(await rb.text()), u.pathname + u.search)) throw new Error("robots");
        } catch (e) { if (e.message === "robots") throw e; }
      }
      const r = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.5" }, redirect: "manual", signal: AbortSignal.timeout(10000) });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url).href; continue; }
      if (!r.ok) throw new Error("http_" + r.status);
      const type = r.headers.get("content-type") || "";
      if (type && !/html|text/.test(type)) throw new Error("not_html");
      const body = await r.text();
      return { url, html: body.slice(0, 2 * 1024 * 1024) };
    }
    throw new Error("too_many_redirects");
  }

  async function lookup({ orcid, url }) {
    const result = { found: {}, sources: [], notes: [] };
    const merge = (o) => { for (const [k, v] of Object.entries(o)) if (v !== "" && v != null && result.found[k] == null) result.found[k] = v; };
    let id = normalizeOrcid(orcid);
    if (orcid && !id) result.notes.push("invalid_orcid");
    let page = null;
    if (url) {
      try {
        const p = await getPage(url);
        page = fromPage(p.html, p.url);
        if (!id && page.orcid) id = page.orcid;
        result.sources.push("page");
      } catch (e) { result.notes.push(e.message === "robots" ? "page_robots" : "page_unavailable"); }
    }
    let topics = [];
    if (id) {
      result.found.orcid = id;
      const [rec, oa] = await Promise.allSettled([getJson(orcidBase + "/" + id + "/record"), getJson(openalexBase + "/authors/orcid:" + id)]);
      if (rec.status === "fulfilled" && rec.value) { merge(fromOrcid(rec.value)); result.sources.push("orcid"); }
      else result.notes.push(rec.status === "fulfilled" ? "orcid_not_found" : "orcid_unavailable");
      if (oa.status === "fulfilled" && oa.value) {
        const a = oa.value;
        topics = a.topics || [];
        const inst = (a.last_known_institutions || [])[0] || {};
        merge({ institution: inst.display_name || "", country: String(inst.country_code || "").toUpperCase() });
        if (!result.found.interests && topics.length) result.found.interests = topics.slice(0, 5).map((t) => t.display_name).join(", ").slice(0, 200);
        result.found.openalex_id = String(a.id || "").replace("https://openalex.org/", "");
        result.sources.push("openalex");
      }
    }
    if (page) { merge(page); result.found.homepage = page.homepage; } // the page they gave us is their homepage
    const f = guessField(topics, (result.found.keywords || []).concat(String(result.found.interests || "").split(/\s*,\s*/)));
    if (f.field) { result.found.field = f.field; result.found.sub = f.sub; }
    delete result.found.keywords;
    return result;
  }
  return { lookup };
}

module.exports = { createProfileFill, normalizeOrcid, fromOrcid, fromPage, guessField, findAdvisor, degreeOf, isPublicIp };
