"use strict";
/*
 * Hand-checked lists kept in data/import/ (JSON, so the server needs no YAML parser).
 *
 * series.json:      [{ acronym, name, organizer, website, field, sub, frequency }]
 * editions-*.json:  { source, license, conferences: [{ acronym, name, organizer, field, sub, start, end,
 *                     city, country, mode, link, verified, deadlines: [{ type, date, timezone, note }] }] }
 *   date is "YYYY-MM-DD" (end of that day) or "YYYY-MM-DD HH:MM"; timezone like "UTC+8", default AoE (UTC-12).
 */
const fs = require("node:fs");
const path = require("node:path");

function readSeries(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(j) ? j : j.series || [];
}

function toUtc(date, tz) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(String(date || "").trim());
  if (!m) return null;
  const t = /^(?:UTC|GMT)\s*([+-]\d{1,2})?(?::?(\d{2}))?$/i.exec(String(tz || "UTC-12").trim());
  const offset = t ? (+(t[1] || 0)) * 60 + Math.sign(+(t[1] || 1)) * (+(t[2] || 0)) : -720;
  const local = Date.parse(`${m[1]}T${m[2] ? m[2] + ":" + m[3] + ":00" : "23:59:59"}Z`);
  return new Date(local - offset * 60e3).toISOString().replace(/\.\d+Z$/, "Z");
}

function readEditions(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const source = j.source || path.basename(file, ".json");
  return (j.conferences || []).map((c, i) => ({
    source, sourceId: `${source}:${c.acronym || c.name}:${c.start}`, license: j.license || null,
    acronym: c.acronym, name: c.name, organizer: c.organizer, field: c.field, sub: c.sub,
    start: c.start, end: c.end, city: c.city, country: c.country, mode: c.mode, link: c.link,
    deadlines: (c.deadlines || []).map((d) => ({ type: d.type || "paper", utc: toUtc(d.date, d.timezone), note: d.note || "" })),
    confidence: c.verified ? 0.9 : 0.7,
    evidence: { url: c.verified || c.link, official: !!c.verified, snippet: c.verified ? "Checked by hand on the official website" : "Added by hand, not yet checked" },
  }));
}

module.exports = { readSeries, readEditions, toUtc };
