#!/usr/bin/env node
"use strict";
/*
 * Import conferences from open sources into the review queue.
 *
 *   node --no-warnings server/importer/cli.js --source inspire            # INSPIRE-HEP (CC0), upcoming physics meetings
 *   node --no-warnings server/importer/cli.js --source series             # data/import/series.json: society meetings for the tracker
 *   node --no-warnings server/importer/cli.js --source pack --file x.json # a hand-checked list of editions (same shape as curated)
 *   node --no-warnings server/importer/cli.js --source all                # inspire + series + every data/import/editions-*.json
 *   ... --dry-run    show what would happen, change nothing
 *
 * Nothing goes live on its own: editions wait in the data center's review
 * queue, and new series are only followed by the tracker until it finds dates.
 * Uses DATA_DIR (default ./var) like the server.
 */
const path = require("node:path");
const fs = require("node:fs");
const { open } = require("../db");
const registry = require("../registry");
const importer = require("./index");
const inspire = require("./inspire");
const pack = require("./pack");

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf("--" + name); return i < 0 ? def : args[i + 1]; };
const flag = (name) => args.includes("--" + name);
const ROOT = path.join(__dirname, "..", "..");

const dataDir = arg("data-dir", process.env.DATA_DIR || path.join(ROOT, "var"));
fs.mkdirSync(dataDir, { recursive: true });
const db = open(path.join(dataDir, "confeine.db"));
registry.ensure(db);
const build = path.join(ROOT, "data", "conferences.json");
const st = fs.statSync(build);
if (registry.getMeta(db, "build_mtime") !== String(st.mtimeMs)) {
  registry.importBuild(db, JSON.parse(fs.readFileSync(build, "utf8")));
  registry.setMeta(db, "build_mtime", st.mtimeMs);
}

const dryRun = flag("dry-run");
const source = arg("source", "all");

function report(title, r) {
  console.log(`\n== ${title}${dryRun ? " (dry run, nothing saved)" : ""}`);
  console.log(JSON.stringify(r.counts));
  for (const [f, n] of Object.entries(r.byField).sort()) console.log(`  ${f.padEnd(6)} ${JSON.stringify(n)}`);
  if (flag("verbose")) for (const x of r.results) console.log(`  ${x.outcome.padEnd(16)} ${x.acronym || ""} ${x.name || ""} ${x.start || ""} ${x.city || ""}`);
}

(async () => {
  if (source === "inspire" || source === "all") {
    const cands = await inspire.fetchCandidates();
    report(`INSPIRE-HEP: ${cands.length} upcoming conferences`, importer.importCandidates(db, cands, { dryRun }));
  }
  if (source === "series" || source === "all") {
    const file = arg("file", path.join(ROOT, "data", "import", "series.json"));
    report("Society conference series for the tracker", importer.importSeries(db, pack.readSeries(file), { dryRun, source: "series" }));
  }
  if (source === "pack" || source === "all") {
    const files = arg("file") ? [arg("file")] : fs.readdirSync(path.join(ROOT, "data", "import")).filter((f) => /^editions-.*\.json$/.test(f)).map((f) => path.join(ROOT, "data", "import", f));
    for (const f of files) report(path.basename(f), importer.importCandidates(db, pack.readEditions(f), { dryRun }));
  }
  if (!["inspire", "series", "pack", "all"].includes(source)) { console.error("Unknown --source " + source); process.exit(2); }
  if (!dryRun) console.log(`\nWaiting for review in the data center: ${db.prepare("SELECT COUNT(*) n FROM review_items WHERE status = 'pending'").get().n}`);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
