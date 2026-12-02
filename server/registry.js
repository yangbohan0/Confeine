"use strict";
/*
 * The conference registry: Confeine's own database of conference series and
 * their editions. Everything shown on the site comes from here.
 *
 *   series    one row per recurring conference (e.g. "ASCO Annual Meeting"):
 *             primary field/sub-field, secondary tags, organizer, website,
 *             how often it runs, and when the tracker should look at it next.
 *   editions  one row per edition (e.g. ASCO 2027) with dates, place,
 *             deadlines, where the facts were verified and by whom.
 *
 * Imports (the weekly build of data/conferences.json) only fill in what
 * nobody has edited: an edition changed by an admin or by the tracker is
 * "locked" and imports leave it alone.
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS series (
  id              INTEGER PRIMARY KEY,
  key             TEXT NOT NULL UNIQUE,
  acronym         TEXT NOT NULL,
  name            TEXT NOT NULL,
  organizer       TEXT NOT NULL DEFAULT '',
  website         TEXT NOT NULL DEFAULT '',
  field           TEXT NOT NULL,
  sub             TEXT NOT NULL DEFAULT '',
  tags            TEXT NOT NULL DEFAULT '[]',
  frequency       TEXT NOT NULL DEFAULT 'annual',
  tier            TEXT NOT NULL DEFAULT 'major',
  rank            TEXT NOT NULL DEFAULT '{}',
  origin          TEXT NOT NULL,
  locked          INTEGER NOT NULL DEFAULT 0,
  tracking        INTEGER NOT NULL DEFAULT 1,
  next_check_at   TEXT,
  last_checked_at TEXT,
  check_failures  INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS series_field ON series(field, sub);
CREATE INDEX IF NOT EXISTS series_next_check ON series(tracking, next_check_at);

CREATE TABLE IF NOT EXISTS editions (
  id              TEXT PRIMARY KEY,
  series_id       INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  year            INTEGER NOT NULL,
  start           TEXT NOT NULL,
  end             TEXT NOT NULL,
  date_text       TEXT NOT NULL DEFAULT '',
  place_text      TEXT NOT NULL DEFAULT '',
  city            TEXT,
  country         TEXT,
  mode            TEXT NOT NULL DEFAULT 'in-person',
  link            TEXT,
  image           TEXT,
  deadlines       TEXT NOT NULL DEFAULT '[]',
  status          TEXT NOT NULL DEFAULT 'confirmed',
  origin          TEXT NOT NULL,
  locked          INTEGER NOT NULL DEFAULT 0,
  verified_at     TEXT,
  verified_source TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS edition_series ON editions(series_id, start);
CREATE INDEX IF NOT EXISTS edition_start ON editions(start);

CREATE TABLE IF NOT EXISTS tracker_checks (
  id           INTEGER PRIMARY KEY,
  series_id    INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  fetched_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  http_status  INTEGER,
  content_hash TEXT,
  outcome      TEXT NOT NULL,
  detail       TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS check_series ON tracker_checks(series_id, id);

CREATE TABLE IF NOT EXISTS review_items (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL,
  series_id   INTEGER REFERENCES series(id) ON DELETE CASCADE,
  edition_id  TEXT,
  proposal    TEXT NOT NULL,
  evidence    TEXT NOT NULL DEFAULT '{}',
  confidence  REAL NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'pending',
  note        TEXT NOT NULL DEFAULT '',
  reviewer_id INTEGER,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS review_status ON review_items(status, id);

CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

-- Pages that list many conferences (a society's meetings calendar, a university's events page).
-- The discovery job reads them to find series we do not have yet.
CREATE TABLE IF NOT EXISTS sources (
  id              INTEGER PRIMARY KEY,
  url             TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL DEFAULT '',
  field           TEXT NOT NULL DEFAULT '',
  sub             TEXT NOT NULL DEFAULT '',
  active          INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT,
  next_check_at   TEXT,
  last_outcome    TEXT NOT NULL DEFAULT '',
  found_total     INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
`;

const now = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

// "2027 MRS Spring Meeting", "65th IEEE Conference on …", "ICMAT (ICMAT 2027)" describe one edition;
// the series keeps the name without year or edition number.
function seriesName(name) {
  return String(name || "")
    .replace(/\(([^()]*)\)/g, (m, inner) => (/\b(19|20)\d\d\b/.test(inner) && inner.replace(/\b(19|20)\d\d\b/, "").trim().split(/\s+/).length <= 2 ? "" : m))
    .replace(/[''’]?\b(19|20)\d\d\b/g, "")
    .replace(/\b\d{1,3}(st|nd|rd|th)\b\s*/gi, "")
    .replace(/\s+([,:;)])/g, "$1").replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ")
    .replace(/^[\s,:;–-]+|[\s,:;–-]+$/g, "").trim() || String(name || "");
}

function seriesKeyFor(c) {
  if (c.source === "ccfddl") return "ccf-" + slug(c.acronym);
  return slug(c.acronym) + "-" + c.field;
}

// The tracker starts from the site root of the latest edition's page.
function websiteFromLink(link) {
  try { const u = new URL(link); return u.origin + "/"; } catch { return ""; }
}

function ensure(db) {
  db.exec(SCHEMA);
  // Where the facts of an edition come from when there is no official website (a poster, an email, a news page),
  // which of them are still unconfirmed, and how to register or reach the organizers. See cleanNotice.
  if (!db.prepare("PRAGMA table_info(editions)").all().some((c) => c.name === "notice")) db.exec("ALTER TABLE editions ADD COLUMN notice TEXT NOT NULL DEFAULT '{}'");
}

const SOURCE_KINDS = ["website", "news", "poster", "email", "social", "form", "organizer"];
const UNCONFIRMED = ["dates", "venue", "deadlines", "fees"];
// { kind, note, contact, unconfirmed: [...] } with only known values; {} when there is nothing to say.
function cleanNotice(n) {
  if (!n || typeof n !== "object") return {};
  const out = {};
  if (SOURCE_KINDS.includes(n.kind)) out.kind = n.kind;
  const note = String(n.note || "").trim().slice(0, 200);
  if (note) out.note = note;
  const contact = String(n.contact || "").trim().slice(0, 300);
  if (/^https?:\/\/[^\s]+$/i.test(contact) || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) out.contact = contact;
  const un = (Array.isArray(n.unconfirmed) ? n.unconfirmed : String(n.unconfirmed || "").split(",")).map((x) => String(x).trim()).filter((x) => UNCONFIRMED.includes(x));
  if (un.length) out.unconfirmed = [...new Set(un)];
  return out;
}

/* ---------------------------------------------------------------- import */

// Upsert everything in a build of data/conferences.json. Returns counts.
function importBuild(db, data) {
  const getSeries = db.prepare("SELECT * FROM series WHERE key = ?");
  const insSeries = db.prepare(`INSERT INTO series (key, acronym, name, organizer, website, field, sub, rank, origin, next_check_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const updSeries = db.prepare(`UPDATE series SET acronym = ?, name = ?, organizer = ?, website = CASE WHEN website = '' THEN ? ELSE website END,
                                field = ?, sub = ?, rank = ?, updated_at = ? WHERE id = ? AND locked = 0`);
  const getEdition = db.prepare("SELECT id, locked FROM editions WHERE id = ?");
  const insEdition = db.prepare(`INSERT INTO editions (id, series_id, year, start, end, date_text, place_text, city, country, mode, link, image,
                                 deadlines, origin, verified_at, verified_source, notice) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const updEdition = db.prepare(`UPDATE editions SET series_id = ?, year = ?, start = ?, end = ?, date_text = ?, place_text = ?, city = ?, country = ?,
                                 mode = ?, link = ?, image = ?, deadlines = ?, verified_source = COALESCE(?, verified_source), notice = ?, updated_at = ? WHERE id = ?`);
  const counts = { series: 0, editions: 0, updated: 0, locked: 0 };
  db.exec("BEGIN");
  try {
    for (const c of data.conferences) {
      if (c.source === "community") continue; // already in the registry
      const key = seriesKeyFor(c);
      let s = getSeries.get(key);
      const rank = JSON.stringify(c.rank || {});
      if (!s) {
        insSeries.run(key, c.acronym, seriesName(c.name), c.organizer || "", websiteFromLink(c.link), c.field, c.sub || "", rank,
          c.source === "ccfddl" ? "ccfddl" : "curated", now());
        s = getSeries.get(key);
        counts.series++;
      } else {
        updSeries.run(c.acronym, seriesName(c.name), c.organizer || "", websiteFromLink(c.link), c.field, c.sub || "", rank, now(), s.id);
      }
      const e = getEdition.get(c.id);
      const args = [c.start, c.end, c.dateText || "", c.placeText || "", c.city || null, c.country || null, c.mode || "in-person",
        c.link || null, c.image || null, JSON.stringify(c.deadlines || [])];
      if (!e) {
        insEdition.run(c.id, s.id, c.year, ...args, "import:" + (c.source || "build"), c.verifiedAt ? now() : null, c.verifiedAt || null, JSON.stringify(cleanNotice(c.notice)));
        counts.editions++;
      } else if (e.locked) {
        counts.locked++;
      } else {
        updEdition.run(s.id, c.year, ...args, c.verifiedAt || null, JSON.stringify(cleanNotice(c.notice)), now(), c.id);
        counts.updated++;
      }
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return counts;
}

/* ---------------------------------------------------------------- read */

function parseJson(s, fallback) { try { return JSON.parse(s); } catch { return fallback; } }

// Editions in the public shape the site uses (see data/conferences.json).
function listConferences(db, sinceDay) {
  const rows = db.prepare(`SELECT e.*, s.key AS series_key, s.acronym, s.name, s.organizer, s.field, s.sub, s.rank, s.tags, s.origin AS series_origin
                           FROM editions e JOIN series s ON s.id = e.series_id
                           WHERE e.end >= ? AND e.status != 'cancelled' ORDER BY e.start, s.acronym`).all(sinceDay);
  return rows.map((r) => ({
    id: r.id, series: r.series_key, acronym: r.acronym, name: r.name, organizer: r.organizer || null,
    year: r.year, field: r.field, sub: r.sub || null, tags: parseJson(r.tags, []),
    start: r.start, end: r.end, dateText: r.date_text, placeText: r.place_text, city: r.city, country: r.country,
    mode: r.mode, link: r.link, image: r.image, deadlines: parseJson(r.deadlines, []), rank: parseJson(r.rank, {}),
    source: r.origin.replace(/^import:/, ""), verifiedAt: r.verified_source || null, verifiedOn: r.verified_at || null,
    ...(() => { const n = cleanNotice(parseJson(r.notice, {})); return Object.keys(n).length ? { notice: n } : {}; })(),
  }));
}

/* ---------------------------------------------------------------- write */

function createSeries(db, s) {
  const r = db.prepare(`INSERT INTO series (key, acronym, name, organizer, website, field, sub, tags, frequency, tier, origin, locked, next_check_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
    .run(s.key || uniqueSeriesKey(db, slug(s.acronym) + "-" + s.field), s.acronym, s.name, s.organizer || "", s.website || "", s.field, s.sub || "",
      JSON.stringify(s.tags || []), s.frequency || "annual", s.tier || "major", s.origin || "manual", now());
  return Number(r.lastInsertRowid);
}
function uniqueSeriesKey(db, base) {
  let key = base, n = 2;
  while (db.prepare("SELECT 1 FROM series WHERE key = ?").get(key)) key = base + "-" + n++;
  return key;
}
function uniqueEditionId(db, base) {
  let id = base, n = 2;
  while (db.prepare("SELECT 1 FROM editions WHERE id = ?").get(id)) id = base + "-" + n++;
  return id;
}

// Add or replace an edition. Edits by people or the tracker lock it against imports.
function saveEdition(db, seriesId, e, origin) {
  const s = db.prepare("SELECT acronym FROM series WHERE id = ?").get(seriesId);
  const id = e.id || uniqueEditionId(db, slug(s.acronym) + e.start.slice(0, 4));
  const exists = db.prepare("SELECT 1 FROM editions WHERE id = ?").get(id);
  const vals = [+e.start.slice(0, 4), e.start, e.end || e.start, e.date_text || "", [e.city, e.country].filter(Boolean).join(", "),
    e.city || null, e.country || null, e.mode || "in-person", e.link || null, e.image || null, e.deadlines ? JSON.stringify(e.deadlines) : null,
    e.status || "confirmed", origin, e.verified_source ? now() : null, e.verified_source || null, e.notice ? JSON.stringify(cleanNotice(e.notice)) : null];
  if (exists) {
    db.prepare(`UPDATE editions SET year = ?, start = ?, end = ?, date_text = ?, place_text = ?, city = ?, country = ?, mode = ?, link = ?,
                image = COALESCE(?, image), deadlines = COALESCE(?, deadlines), status = ?, origin = ?, verified_at = COALESCE(?, verified_at),
                verified_source = COALESCE(?, verified_source), notice = COALESCE(?, notice), locked = 1, updated_at = ? WHERE id = ?`).run(...vals, now(), id);
  } else {
    vals[10] = vals[10] || "[]";
    vals[15] = vals[15] || "{}";
    db.prepare(`INSERT INTO editions (year, start, end, date_text, place_text, city, country, mode, link, image, deadlines, status, origin,
                verified_at, verified_source, notice, locked, id, series_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(...vals, id, seriesId);
  }
  return id;
}

function getMeta(db, key) { const r = db.prepare("SELECT value FROM meta WHERE key = ?").get(key); return r ? r.value : null; }
function setMeta(db, key, value) { db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value)); }

module.exports = { cleanNotice, SOURCE_KINDS, UNCONFIRMED, seriesName, ensure, importBuild, listConferences, createSeries, saveEdition, uniqueEditionId, getMeta, setMeta, seriesKeyFor, slug, now, parseJson };
