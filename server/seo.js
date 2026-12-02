"use strict";
/* Pages for search engines and link previews.

   The site itself is a single-page app with hash routes (#/c/<id>), which search
   engines see as one page. Here the server answers real addresses with the same
   index.html, filled in with that page's title, description, canonical link,
   Open Graph tags, schema.org data and a plain HTML version of the content:

     /                                  home (links into the pages below)
     /conferences                       all conferences, by month
     /conferences/<id>                  one conference (schema.org Event)
     /conferences/country/<country>     conferences in one country
     /conferences/field/<field>[/<sub>] conferences in one field or sub-field
     /deadlines                         upcoming submission deadlines
     /sitemap.xml, /robots.txt

   The browser app then starts as usual on that page (assets/app.js reads the
   address or <meta name="cn-route">). Only public conference data is used:
   no scholar names, attendance lists, photos or messages, so nothing here
   exposes members. Scholar pages stay out of search engines. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { COUNTRY_TZ } = require("./onsite.js");

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DL_LABEL = { "submission-open": "Submissions open", abstract: "Abstract submission", paper: "Paper submission", notification: "Author notification",
  "camera-ready": "Camera-ready", registration: "Registration" };
const MODE = { "in-person": "In person", hybrid: "Hybrid (in person and online)", online: "Online" };
const SITE_DESC = "Confeine is a free platform for scholars: academic conferences worldwide with dates, venues and submission deadlines, and the colleagues who are attending.";

function slugify(s) {
  return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// JSON inside <script type="application/ld+json">: "<" escaped so text can never close the tag.
const ldJson = (o) => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, "\\u003c") + "</script>";
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };

function dayText(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return d + " " + MONTHS[m - 1] + " " + y;
}
function rangeText(c) {
  if (!c.start) return c.dateText || "Dates to be announced";
  const [y1, m1, d1] = c.start.split("-").map(Number), [y2, m2, d2] = (c.end || c.start).split("-").map(Number);
  if (c.start === (c.end || c.start)) return dayText(c.start);
  if (y1 === y2 && m1 === m2) return d1 + "–" + d2 + " " + MONTHS[m1 - 1] + " " + y1;
  if (y1 === y2) return d1 + " " + MONTHS[m1 - 1] + " – " + d2 + " " + MONTHS[m2 - 1] + " " + y1;
  return dayText(c.start) + " – " + dayText(c.end);
}
// A deadline's calendar day: date-only deadlines are stored as the end of that day Anywhere on Earth.
const deadlineDay = (utc) => new Date(Date.parse(utc) - 12 * 3600e3).toISOString().slice(0, 10);
// Date-only deadlines: 23:59:59 AoE (stored as 11:59:59Z the next day); openings: 00:00 AoE (12:00:00Z).
// Anything else is an exact moment the organizers gave, which we must show with its time and zone.
const isAoe = (dl) => /T11:59:59Z$/.test(dl.utc) || (dl.type === "submission-open" && /T12:00:00Z$/.test(dl.utc));
const zoneOf = (c) => COUNTRY_TZ[c.country] || "UTC"; // countries with several zones: UTC, which is never wrong
function wall(utc, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23", timeZoneName: "short" }).formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  return { day: p.year + "-" + p.month + "-" + p.day, time: p.hour + ":" + p.minute, zone: p.timeZoneName };
}
const dlDay = (dl, c) => (isAoe(dl) ? deadlineDay(dl.utc) : wall(dl.utc, zoneOf(c)).day);
function dlText(dl, c) {
  if (isAoe(dl)) return dayText(deadlineDay(dl.utc)) + (dl.type === "submission-open" ? "" : " (AoE)");
  const w = wall(dl.utc, zoneOf(c));
  return dayText(w.day) + ", " + w.time + " " + w.zone;
}
const title = (c) => (c.acronym ? c.acronym + " " + c.year : c.name);

function createSeo({ root, conferences, details, base, now = () => Date.now() }) {
  /* ---------- the page template (index.html) and versioned assets ---------- */
  const versions = new Map();
  function assetVersion(rel) {
    const file = path.join(root, "assets", rel);
    let st;
    try { st = fs.statSync(file); } catch { return ""; }
    const hit = versions.get(rel);
    if (hit && hit.mtime === st.mtimeMs) return hit.v;
    const v = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 10);
    versions.set(rel, { mtime: st.mtimeMs, v });
    return v;
  }
  let tpl = { mtime: 0, html: "" };
  function template() {
    const file = path.join(root, "index.html");
    const st = fs.statSync(file);
    if (tpl.mtime !== st.mtimeMs) tpl = { mtime: st.mtimeMs, html: fs.readFileSync(file, "utf8") };
    return tpl.html;
  }
  const defaultTitle = () => (/<title>([^<]*)<\/title>/.exec(template()) || [])[1] || "Confeine";

  // index.html filled in for one page. Assets get absolute, versioned addresses so they
  // load from any path and can be cached for a long time.
  function page(req, p) {
    const origin = base(req);
    const url = origin + p.path;
    let html = template();
    const set = (re, val) => { html = html.replace(re, (m, a) => a + esc(val) + '"'); };
    const tt = defaultTitle();
    if (p.title) html = html.replace(/<title>[^<]*<\/title>/, "<title>" + esc(p.title) + "</title>");
    if (p.description) set(/(<meta name="description" content=")[^"]*"/, p.description);
    set(/(<meta property="og:title" content=")[^"]*"/, p.ogTitle || p.title || tt);
    if (p.description) set(/(<meta property="og:description" content=")[^"]*"/, p.description);
    set(/(<meta property="og:url" content=")[^"]*"/, url);
    if (p.ogType) set(/(<meta property="og:type" content=")[^"]*"/, p.ogType);
    const img = p.image || "/assets/og-image.png";
    set(/(<meta property="og:image" content=")[^"]*"/, /^https?:/.test(img) ? img : origin + img);
    if (p.image) html = html.replace(/<meta property="og:image:(?:width|height)" content="\d+">\n?/g, "");
    const head = [
      p.noindex ? '<meta name="robots" content="noindex">' : '<link rel="canonical" href="' + esc(url) + '">',
      p.route ? '<meta name="cn-route" content="' + esc(p.route) + '" data-path="' + esc(p.path) + '" data-title="' + esc(tt) + '">' : "",
      p.image ? '<meta name="twitter:image" content="' + esc(img) + '">' : "",
    ].concat((p.ld || []).map(ldJson)).filter(Boolean).join("\n");
    html = html.replace("</head>", head + "\n</head>");
    if (p.body) html = html.replace(/<main id="view">[\s\S]*?<\/main>/, '<main id="view">' + p.body + "</main>");
    html = html.replace(/(src|href)="assets\/([^"?#]+)"/g, (m, attr, rel) => {
      const v = assetVersion(rel);
      return attr + '="/assets/' + rel + (v ? "?v=" + v : "") + '"';
    });
    return html;
  }

  /* ---------- conference data, indexed for the pages ---------- */
  let cache = { key: null };
  function data() {
    const cc = conferences();
    if (cache.key === cc) return cache;
    const meta = cc.meta || {};
    const all = Array.from(cc.byId.values()).filter((c) => c.start).sort((a, b) => a.start.localeCompare(b.start) || title(a).localeCompare(title(b)));
    const countries = new Map(), fields = new Map();
    const countryName = (code) => (meta.countries && meta.countries[code] && meta.countries[code].en) || code;
    for (const [code, v] of Object.entries(meta.countries || {})) countries.set(slugify(v.en), { code, name: v.en, slug: slugify(v.en) });
    for (const f of meta.fields || []) {
      const fs_ = { id: f.id, name: f.en, slug: slugify(f.en), subs: new Map() };
      for (const s of f.subs || []) fs_.subs.set(slugify(s.en), { id: s.id, name: s.en, slug: slugify(s.en), field: fs_ });
      fields.set(fs_.slug, fs_);
    }
    const fieldById = new Map(Array.from(fields.values()).map((f) => [f.id, f]));
    const countrySlug = (code) => slugify(countryName(code));
    cache = { key: cc, all, countries, fields, fieldById, countryName, countrySlug };
    return cache;
  }
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const upcoming = (list) => list.filter((c) => (c.end || c.start) >= today());

  /* ---------- HTML pieces ---------- */
  function place(c, d) {
    if (c.mode === "online") return "Online";
    const country = c.country ? d.countryName(c.country) : "";
    if (c.city && country) return c.city + ", " + country;
    return c.placeText || country || "Venue to be announced";
  }
  function item(c, d) {
    return '<li><a href="/conferences/' + encodeURIComponent(c.id) + '"><b>' + esc(title(c)) + "</b></a> " +
      (c.acronym && c.name !== c.acronym ? '<span class="ssr-name">' + esc(c.name) + "</span> " : "") +
      '<span class="ssr-meta">' + esc(rangeText(c) + " · " + place(c, d)) + "</span></li>";
  }
  function byMonth(list, d) {
    const groups = [];
    for (const c of list) {
      const k = c.start.slice(0, 7);
      if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, items: [] });
      groups[groups.length - 1].items.push(c);
    }
    return groups.map((g) => "<h2>" + esc(MONTHS[Number(g.k.slice(5)) - 1] + " " + g.k.slice(0, 4)) + '</h2><ul class="ssr-list">' + g.items.map((c) => item(c, d)).join("") + "</ul>").join("");
  }
  function browse(d) {
    const counts = new Map(), fcounts = new Map();
    for (const c of upcoming(d.all)) {
      if (c.country) counts.set(c.country, (counts.get(c.country) || 0) + 1);
      if (c.field) fcounts.set(c.field, (fcounts.get(c.field) || 0) + 1);
    }
    const cs = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || d.countryName(a[0]).localeCompare(d.countryName(b[0])));
    const fs_ = Array.from(fcounts.entries()).map(([id, n]) => [d.fieldById.get(id), n]).filter((x) => x[0]).sort((a, b) => a[0].name.localeCompare(b[0].name));
    return '<h2>Browse by field</h2><ul class="ssr-tags">' + fs_.map(([f, n]) => '<li><a href="/conferences/field/' + f.slug + '">' + esc(f.name) + "</a> (" + n + ")</li>").join("") + "</ul>" +
      '<h2>Browse by country</h2><ul class="ssr-tags">' + cs.map(([code, n]) => '<li><a href="/conferences/country/' + d.countrySlug(code) + '">' + esc(d.countryName(code)) + "</a> (" + n + ")</li>").join("") + "</ul>";
  }
  const crumbs = (list) => '<nav class="ssr-crumbs" aria-label="Breadcrumb">' + list.map((x, i) => (i < list.length - 1 ? '<a href="' + x[1] + '">' + esc(x[0]) + "</a> › " : "<span>" + esc(x[0]) + "</span>")).join("") + "</nav>";
  const crumbLd = (req, list) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: list.map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x[0], item: base(req) + x[1] })) });
  // Visitors with scripts see the usual loading mark until the app replaces this (assets/boot.js, .js .ssr in style.css).
  const wrap = (inner) => '<div class="boot ssr-boot"><span class="boot-sun"></span></div><div class="wrap page ssr">' + inner + "</div>";
  const yearSpan = (list) => {
    const ys = Array.from(new Set(list.map((c) => c.start.slice(0, 4)))).sort();
    return !ys.length ? "" : ys.length === 1 ? ys[0] : ys[0] + "–" + ys[ys.length - 1];
  };

  /* ---------- pages ---------- */
  function home(req) {
    const d = data(), up = upcoming(d.all);
    const body = wrap("<h1>Confeine. Where great minds meet.</h1><p>" + esc(SITE_DESC) + "</p>" +
      '<p><a href="/conferences">All upcoming conferences</a> (' + up.length + ') · <a href="/deadlines">Submission deadlines</a> · <a href="/#/register">Create a free account</a></p>' +
      "<h2>Coming up</h2><ul class=\"ssr-list\">" + up.slice(0, 30).map((c) => item(c, d)).join("") + "</ul>" + browse(d));
    const origin = base(req);
    return page(req, { path: "/", body, ld: [
      { "@context": "https://schema.org", "@type": "Organization", name: "Confeine", url: origin + "/", logo: origin + "/assets/apple-touch-icon.png" },
      { "@context": "https://schema.org", "@type": "WebSite", name: "Confeine", url: origin + "/" },
    ] });
  }

  function listPage(req, { path: p, h1, intro, list, route, crumbList, docTitle, description }) {
    const d = data(), up = upcoming(list), past = list.filter((c) => (c.end || c.start) < today()).reverse();
    const body = wrap(crumbs(crumbList) + "<h1>" + esc(h1) + "</h1><p>" + esc(intro) + "</p>" +
      (up.length ? byMonth(up, d) : "<p>No upcoming conferences are listed yet.</p>") +
      (past.length ? '<h2>Recently held</h2><ul class="ssr-list">' + past.slice(0, 40).map((c) => item(c, d)).join("") + "</ul>" : "") + browse(d));
    return page(req, { path: p, title: docTitle, description, route, body, ld: [crumbLd(req, crumbList),
      { "@context": "https://schema.org", "@type": "ItemList", name: h1,
        itemListElement: up.slice(0, 100).map((c, i) => ({ "@type": "ListItem", position: i + 1, url: base(req) + "/conferences/" + encodeURIComponent(c.id), name: title(c) })) }] });
  }

  function allConferences(req) {
    const d = data(), up = upcoming(d.all), ys = yearSpan(up);
    return listPage(req, { path: "/conferences", h1: "Academic conferences worldwide" + (ys ? " " + ys : ""),
      intro: up.length + " upcoming academic conferences across all disciplines, with dates, venues and submission deadlines. Listings are curated and checked against official conference websites.",
      list: d.all, route: "/", crumbList: [["Confeine", "/"], ["Conferences", "/conferences"]],
      docTitle: "Academic Conferences " + (ys || "") + ": Dates, Venues and Deadlines | Confeine",
      description: "Browse " + up.length + " upcoming academic conferences worldwide by field, country and month, with submission deadlines. Free for scholars." });
  }

  function countryPage(req, slug) {
    const d = data(), ct = d.countries.get(slug);
    if (!ct) return null;
    const list = d.all.filter((c) => c.country === ct.code);
    if (!list.length) return null;
    const up = upcoming(list), ys = yearSpan(up.length ? up : list);
    return listPage(req, { path: "/conferences/country/" + slug, h1: "Academic conferences in " + ct.name + (ys ? " " + ys : ""),
      intro: up.length + " upcoming academic conference" + (up.length === 1 ? "" : "s") + " in " + ct.name + ", with dates, host cities and submission deadlines.",
      list, route: "/?" + new URLSearchParams({ country: ct.code }), crumbList: [["Confeine", "/"], ["Conferences", "/conferences"], [ct.name, "/conferences/country/" + slug]],
      docTitle: "Academic Conferences in " + ct.name + (ys ? " " + ys : "") + " | Confeine",
      description: "Upcoming academic conferences in " + ct.name + (ys ? " (" + ys + ")" : "") + ": dates, cities and submission deadlines across all disciplines. Free for scholars." });
  }

  function fieldPage(req, fslug, sslug) {
    const d = data(), f = d.fields.get(fslug);
    if (!f) return null;
    const s = sslug ? f.subs.get(sslug) : null;
    if (sslug && !s) return null;
    const list = d.all.filter((c) => c.field === f.id && (!s || c.sub === s.id));
    if (!list.length) return null;
    const name = s ? s.name : f.name, up = upcoming(list), ys = yearSpan(up.length ? up : list);
    const p = "/conferences/field/" + f.slug + (s ? "/" + s.slug : "");
    const subs = !s ? Array.from(f.subs.values()).filter((x) => d.all.some((c) => c.field === f.id && c.sub === x.id)) : [];
    const res = listPage(req, { path: p, h1: name + " conferences" + (ys ? " " + ys : ""),
      intro: up.length + " upcoming " + name + " conference" + (up.length === 1 ? "" : "s") + " worldwide, with dates, venues and submission deadlines." +
        (subs.length ? " Topics: " + subs.map((x) => x.name).join(", ") + "." : ""),
      list, route: "/?" + new URLSearchParams({ field: s ? f.id + ":" + s.id : f.id }),
      crumbList: [["Confeine", "/"], ["Conferences", "/conferences"], [f.name, "/conferences/field/" + f.slug]].concat(s ? [[s.name, p]] : []),
      docTitle: name + " Conferences " + (ys || "") + ": Deadlines and Venues | Confeine",
      description: "Upcoming " + name + " conferences" + (ys ? " " + ys : "") + " worldwide: dates, venues and submission deadlines. Free for scholars." });
    if (!subs.length) return res;
    // Links to the sub-fields, after the introduction.
    const links = '<ul class="ssr-tags">' + subs.map((x) => '<li><a href="' + p + "/" + x.slug + '">' + esc(x.name) + "</a></li>").join("") + "</ul>";
    return res.replace(/(<div class="wrap page ssr">[\s\S]*?<\/p>)/, "$1" + links);
  }

  function deadlinesPage(req) {
    const d = data(), t = today(), rows = [];
    for (const c of d.all) for (const dl of c.deadlines || []) {
      if (!dl.utc || !DL_LABEL[dl.type] || dl.type === "notification" || dl.type === "camera-ready") continue;
      const day = dlDay(dl, c);
      if (day >= t) rows.push({ day, c, dl });
    }
    rows.sort((a, b) => a.day.localeCompare(b.day) || title(a.c).localeCompare(title(b.c)));
    const ys = Array.from(new Set(rows.map((r) => r.day.slice(0, 4)))).sort();
    const span = !ys.length ? "" : ys.length === 1 ? ys[0] : ys[0] + "–" + ys[ys.length - 1];
    let html = "", month = "";
    for (const r of rows) {
      const k = r.day.slice(0, 7);
      if (k !== month) { html += (month ? "</ul>" : "") + "<h2>" + esc(MONTHS[Number(k.slice(5)) - 1] + " " + k.slice(0, 4)) + '</h2><ul class="ssr-list">'; month = k; }
      html += "<li><b>" + esc(dlText(r.dl, r.c)) + "</b> · " + esc(DL_LABEL[r.dl.type]) + ' · <a href="/conferences/' + encodeURIComponent(r.c.id) + '">' + esc(title(r.c)) + "</a> " +
        '<span class="ssr-meta">' + esc(r.c.name + " · " + place(r.c, d)) + "</span></li>";
    }
    if (month) html += "</ul>";
    const crumbList = [["Confeine", "/"], ["Submission deadlines", "/deadlines"]];
    return page(req, { path: "/deadlines", route: "/deadlines", title: "Conference Submission Deadlines " + span + " | Confeine",
      description: rows.length + " upcoming paper and abstract submission deadlines for academic conferences worldwide. Get reminders before each deadline, free.",
      ld: [crumbLd(req, crumbList)],
      body: wrap(crumbs(crumbList) + "<h1>Conference submission deadlines" + (span ? " " + span : "") + "</h1>" +
        "<p>Upcoming abstract, paper and registration deadlines. Where the organizers give a time, it is shown in the conference's local time zone; dates marked AoE are the end of that day, Anywhere on Earth (UTC−12). Always check the official website before submitting. Sign in to follow conferences and receive reminders.</p>" +
        (html || "<p>No upcoming deadlines are listed yet.</p>")) });
  }

  function conferencePage(req, id) {
    const d = data();
    const c = conferences().byId.get(id);
    if (!c || !c.start) return null;
    const det = (details && details(id)) || {};
    const f = d.fieldById.get(c.field), s = f && c.sub ? Array.from(f.subs.values()).find((x) => x.id === c.sub) : null;
    const where = place(c, d), when = rangeText(c), name = title(c);
    const dls = (c.deadlines || []).filter((x) => x.utc && DL_LABEL[x.type]).sort((a, b) => a.utc.localeCompare(b.utc));
    const next = dls.find((x) => (x.type === "paper" || x.type === "abstract") && dlDay(x, c) >= today());
    const ended = (c.end || c.start) < today();
    const about = String(det.about || "").trim();
    const core = about ? name + ": " + about :
      name + (c.acronym && c.name !== c.acronym ? ", the " + c.name + "," : "") + (ended ? " was held " : " takes place ") + when + (c.mode === "online" ? " online" : " in " + where) + "." +
      (next ? " " + DL_LABEL[next.type] + " deadline: " + dlText(next, c) + "." : "");
    const tail = " Dates, deadlines and attendees on Confeine.";
    const description = core.length + tail.length <= 200 ? core + tail : clip(core, 200);
    const p = "/conferences/" + encodeURIComponent(c.id);
    const crumbList = [["Confeine", "/"], ["Conferences", "/conferences"]]
      .concat(c.country && c.mode !== "online" ? [[d.countryName(c.country), "/conferences/country/" + d.countrySlug(c.country)]] : f ? [[f.name, "/conferences/field/" + f.slug]] : [])
      .concat([[name, p]]);
    const ranks = Object.entries(c.rank || {}).filter(([, v]) => v).map(([k, v]) => ({ ccf: "CCF", core: "CORE", thcpl: "TH-CPL" }[k] || k.toUpperCase()) + " " + v);
    // Listed from a poster, an email or a news page: say so, mark what is still unconfirmed, and give the registration or contact route.
    const n = c.notice || {}, un = (what) => ((n.unconfirmed || []).includes(what) ? " (to be confirmed)" : "");
    const SOURCE = { news: "the university's announcement", poster: "the organizers' call-for-papers poster", email: "the organizers' announcement email",
      social: "the organizers' post", form: "the organizers' registration form", organizer: "documents from the organizers" };
    const contact = n.contact && !c.link ? (/@/.test(n.contact) && !/^https?:/i.test(n.contact)
      ? '<a href="mailto:' + esc(n.contact) + '">' + esc(n.contact) + "</a>" : '<a href="' + esc(n.contact) + '" rel="nofollow noopener">Registration form</a>') : "";
    const facts = [["Dates", when + un("dates")], ["Location", where + un("venue")], ["Format", MODE[c.mode] || ""],
      ["Field", f ? '<a href="/conferences/field/' + f.slug + '">' + esc(f.name) + "</a>" + (s ? ' · <a href="/conferences/field/' + f.slug + "/" + s.slug + '">' + esc(s.name) + "</a>" : "") : "", true],
      ["Organizer", c.organizer || ""], ["Venue", det.venue || ""], ["Ranking", ranks.join(", ")],
      ["Registration or enquiries", contact, true], ["Source", SOURCE[n.kind] ? "Dates checked against " + SOURCE[n.kind] + (n.note ? ". " + n.note : "") : ""]].filter((x) => x[1]);
    const related = (key, pred) => {
      const list = upcoming(d.all).filter((x) => x.id !== c.id && pred(x)).slice(0, 8);
      return list.length ? "<h2>" + esc(key) + '</h2><ul class="ssr-list">' + list.map((x) => item(x, d)).join("") + "</ul>" : "";
    };
    const body = wrap(crumbs(crumbList) + "<h1>" + esc(name) + "</h1>" + (c.acronym && c.name !== c.acronym ? '<p class="ssr-lead">' + esc(c.name) + "</p>" : "") +
      "<dl class=\"ssr-facts\">" + facts.map((x) => "<dt>" + esc(x[0]) + "</dt><dd>" + (x[2] ? x[1] : esc(x[1])) + "</dd>").join("") + "</dl>" +
      (dls.length ? "<h2>Important dates</h2><ul class=\"ssr-list\">" + dls.map((x) => "<li><b>" + esc(DL_LABEL[x.type]) + "</b> · " + esc(dlText(x, c) + un("deadlines")) + (x.note ? " (" + esc(x.note) + ")" : "") + "</li>").join("") +
        "<li><b>Conference</b> · " + esc(when) + "</li></ul>" : "") +
      (about ? "<h2>About the conference</h2>" + about.split(/\n\s*\n/).slice(0, 8).map((x) => "<p>" + esc(x.trim()) + "</p>").join("") : "") +
      '<p><a href="/#/c/' + encodeURIComponent(c.id) + '">Open in Confeine</a> to follow this conference, receive deadline reminders, see which colleagues are attending and plan your trip.</p>' +
      (c.country && c.mode !== "online" ? related("More conferences in " + d.countryName(c.country), (x) => x.country === c.country) : "") +
      (f ? related("More " + (s ? s.name : f.name) + " conferences", (x) => x.field === c.field && (!s || x.sub === c.sub)) : ""));
    const origin = base(req);
    const image = c.image && /^https:\/\//.test(c.image) ? c.image : "";
    const loc = [];
    if (c.mode !== "online" && (c.city || c.placeText)) {
      loc.push({ "@type": "Place", name: det.venue || c.placeText || where,
        address: Object.assign({ "@type": "PostalAddress" }, c.city ? { addressLocality: c.city } : {}, c.country ? { addressCountry: c.country } : {}) });
    }
    if (c.mode === "online" || c.mode === "hybrid") loc.push({ "@type": "VirtualLocation", url: origin + p });
    const event = { "@context": "https://schema.org", "@type": "Event", name: c.name + (c.acronym && c.name !== c.acronym ? " (" + name + ")" : ""),
      startDate: c.start, endDate: c.end || c.start, eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/" + ({ online: "Online", hybrid: "Mixed" }[c.mode] || "Offline") + "EventAttendanceMode",
      description, url: origin + p, image: [image || origin + "/assets/og-image.png"] };
    if (loc.length) event.location = loc.length === 1 ? loc[0] : loc;
    if (c.organizer) event.organizer = { "@type": "Organization", name: c.organizer };
    return page(req, { path: p, route: "/c/" + c.id, title: name + (c.acronym && c.name !== c.acronym ? ": " + c.name : "") + " | Confeine",
      ogTitle: name + " · " + when + (c.mode === "online" ? " · Online" : where ? " · " + where : ""), description, image, ogType: "article", body,
      ld: [event, crumbLd(req, crumbList)] });
  }

  function notFound(req, p) {
    return page(req, { path: p, noindex: true, title: "Page not found | Confeine",
      body: wrap("<h1>Page not found</h1><p>This conference is not listed, or it ended more than a year ago.</p><p><a href=\"/conferences\">Browse all conferences</a></p>") });
  }

  /* ---------- sitemap and robots.txt ---------- */
  function sitemap(req) {
    const d = data(), origin = base(req), urls = [["/", "daily"], ["/conferences", "daily"], ["/deadlines", "daily"]];
    const countries = new Set(d.all.map((c) => c.country).filter(Boolean));
    for (const code of Array.from(countries).sort()) if (d.countries.has(d.countrySlug(code))) urls.push(["/conferences/country/" + d.countrySlug(code), "weekly"]);
    for (const f of d.fields.values()) {
      if (!d.all.some((c) => c.field === f.id)) continue;
      urls.push(["/conferences/field/" + f.slug, "weekly"]);
      for (const s of f.subs.values()) if (d.all.some((c) => c.field === f.id && c.sub === s.id)) urls.push(["/conferences/field/" + f.slug + "/" + s.slug, "weekly"]);
    }
    for (const c of d.all) urls.push(["/conferences/" + encodeURIComponent(c.id), "weekly", c.verifiedOn ? String(c.verifiedOn).slice(0, 10) : ""]);
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map(([u, freq, mod]) => "<url><loc>" + esc(origin + u) + "</loc>" + (mod && /^\d{4}-\d{2}-\d{2}$/.test(mod) ? "<lastmod>" + mod + "</lastmod>" : "") + "<changefreq>" + freq + "</changefreq></url>").join("\n") +
      "\n</urlset>\n";
  }
  // The data center's address is secret, so it is never listed here; it sends its own noindex header.
  const robots = (req) => "User-agent: *\nDisallow: /api/\nDisallow: /uploads/\nDisallow: /img\nDisallow: /cal/\n\nSitemap: " + base(req) + "/sitemap.xml\n";

  /* ---------- request handling ---------- */
  function send(res, status, type, body, cache) {
    res.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(body), "Cache-Control": cache || "public, max-age=300" });
    res.end(body);
  }
  // Answers the request and returns true when the address is one of the pages above.
  function handle(req, res, pathname) {
    const html = "text/html; charset=utf-8";
    if (pathname === "/" || pathname === "/index.html") { send(res, 200, html, home(req), "no-cache"); return true; }
    if (pathname === "/robots.txt") { send(res, 200, "text/plain; charset=utf-8", robots(req), "public, max-age=86400"); return true; }
    if (pathname === "/sitemap.xml") { send(res, 200, "application/xml; charset=utf-8", sitemap(req), "public, max-age=3600"); return true; }
    if (pathname === "/deadlines" || pathname === "/deadlines/") { send(res, 200, html, deadlinesPage(req)); return true; }
    const p = pathname.replace(/\/+$/, "");
    if (p === "/conferences") { send(res, 200, html, allConferences(req)); return true; }
    let m = /^\/conferences\/country\/([a-z0-9-]{1,80})$/.exec(p);
    if (m) { const out = countryPage(req, m[1]); send(res, out ? 200 : 404, html, out || notFound(req, p)); return true; }
    m = /^\/conferences\/field\/([a-z0-9-]{1,80})(?:\/([a-z0-9-]{1,80}))?$/.exec(p);
    if (m) { const out = fieldPage(req, m[1], m[2]); send(res, out ? 200 : 404, html, out || notFound(req, p)); return true; }
    m = /^\/conferences\/([^/]{1,80})$/.exec(p);
    if (m) {
      let id;
      try { id = decodeURIComponent(m[1]); } catch { id = ""; }
      const out = id && conferencePage(req, id);
      send(res, out ? 200 : 404, html, out || notFound(req, p));
      return true;
    }
    return false;
  }
  // Versioned assets (?v=<hash>) never change, so browsers may keep them for a year.
  const assetCache = (search) => (/[?&]v=[0-9a-f]{6,}/.test(search || "") ? "public, max-age=31536000, immutable" : "no-cache");

  return { handle, assetCache, sitemap, robots };
}

module.exports = { createSeo, slugify };
