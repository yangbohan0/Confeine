"use strict";
/*
 * A basic filter for objectionable words in messages, group names, captions
 * and profiles. It catches obvious abuse and spam; reports and admin review
 * handle the rest. Extend the lists in data/moderation.json.
 */
const fs = require("node:fs");
const path = require("node:path");

let words = [];
try {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "moderation.json"), "utf8"));
  words = (cfg.blocked || []).map((w) => String(w).toLowerCase()).filter(Boolean);
} catch { words = []; }

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Latin words must match as whole words (so "class" does not hit "ass"); CJK words match anywhere.
const latin = words.filter((w) => /^[a-z0-9 '-]+$/.test(w));
const other = words.filter((w) => !/^[a-z0-9 '-]+$/.test(w));
const latinRe = latin.length ? new RegExp(`(^|[^a-z])(${latin.map(escapeRe).join("|")})(?=[^a-z]|$)`, "i") : null;

function flagged(text) {
  const t = String(text || "").toLowerCase();
  if (!t) return false;
  if (latinRe && latinRe.test(t)) return true;
  return other.some((w) => t.includes(w));
}

module.exports = { flagged };
