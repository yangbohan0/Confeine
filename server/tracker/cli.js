#!/usr/bin/env node
"use strict";
/*
 * Run the tracker by hand.
 *
 *   node --no-warnings server/tracker/cli.js                 # check up to 30 due series
 *   node --no-warnings server/tracker/cli.js --limit 100
 *   node --no-warnings server/tracker/cli.js --series aom-econ,egu-earth --dry-run
 *   node --no-warnings server/tracker/cli.js --auto-apply 0.9   # add new editions found with ≥90% confidence
 *   node --no-warnings server/tracker/cli.js --browser          # render script-built pages (needs playwright)
 *
 * Uses DATA_DIR (default ./var) like the server.
 */
const path = require("node:path");
const fs = require("node:fs");
const { open } = require("../db");
const registry = require("../registry");
const { runDue } = require("./index");

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf("--" + name); return i < 0 ? def : args[i + 1]; };
const flag = (name) => args.includes("--" + name);

const dataDir = arg("data-dir", process.env.DATA_DIR || path.join(__dirname, "..", "..", "var"));
fs.mkdirSync(dataDir, { recursive: true });
const db = open(path.join(dataDir, "confeine.db"));
registry.ensure(db);
const build = path.join(__dirname, "..", "..", "data", "conferences.json");
const st = fs.statSync(build);
if (registry.getMeta(db, "build_mtime") !== String(st.mtimeMs)) {
  console.log("import:", JSON.stringify(registry.importBuild(db, JSON.parse(fs.readFileSync(build, "utf8")))));
  registry.setMeta(db, "build_mtime", st.mtimeMs);
}

(async () => {
  const keys = arg("series", "") ? arg("series").split(",") : null;
  const results = await runDue(db, {
    keys, limit: +arg("limit", 30), concurrency: +arg("concurrency", 6), dryRun: flag("dry-run"),
    autoApply: arg("auto-apply") ? +arg("auto-apply") : null,
    browser: flag("browser") || undefined,
    onResult: (r) => console.log(`${r.series.padEnd(28)} ${r.outcome}${(r.actions || []).filter((a) => a.type !== "confirmed")
      .map((a) => `\n    ${a.type}: ${a.to ? a.from.join("→") + " ⇒ " + a.to.join("→") : a.start + "→" + a.end + " " + (a.city || "")} (${a.confidence}) ${a.url}`).join("")}`),
  });
  const tally = {};
  for (const r of results) for (const o of String(r.outcome).split(",")) tally[o] = (tally[o] || 0) + 1;
  console.log("\nsummary:", JSON.stringify(tally));
  const fails = {};
  for (const r of results) for (const p of r.pages || []) if (!p.ok) fails[p.reason] = (fails[p.reason] || 0) + 1;
  const blocked = results.filter((r) => (r.pages || []).length && (r.pages || []).every((p) => !p.ok)).length;
  console.log("pages not readable:", JSON.stringify(fails), "| series with no readable page:", blocked);
  const rendered = results.reduce((n, r) => n + (r.pages || []).filter((p) => p.reason === "rendered").length, 0);
  if (rendered) console.log("pages rendered in the browser:", rendered);
  await require("./browser").shutdown();
})();
