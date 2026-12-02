#!/usr/bin/env node
/*
 * One-off launch cleanup: remove every demo/test account and everything it made, keep all real data.
 *
 *   node --no-warnings scripts/remove_test_data.js [--data-dir DIR]                      dry run (default): list only
 *   node --no-warnings scripts/remove_test_data.js [--data-dir DIR] --confirm            back up, then delete
 *   ... --also-delete 12,15     also delete these extra account ids (only after reviewing the dry-run list)
 *   ... --keep-id 7             which account is Gong Jiankun, if the name match is not unique
 *
 * On the server use the wrapper: sudo bash /opt/confeine/deploy/remove-demo-data.sh [--confirm]
 *
 * What counts as test data (deleted): accounts with is_demo = 1 AND an @confeine-demo.invalid (or the older
 * demo*@example.org) address, plus whatever they created (cascade), the demo conference programmes listed in
 * meta.demo_programmes, demo uploads, and loose chat rooms / invites left behind.
 * Always kept: the real account of Gong Jiankun (refuses to run unless exactly one match), every ADMIN_EMAILS
 * account, every other account (listed for review; flagged when it looks like a test account), all conferences
 * (series/editions/registry, imported and organizer-submitted listings, ICMET 2026 and its programme).
 * Every row count shown in the dry run is measured by doing the deletion inside a transaction and rolling it back.
 */
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");

const DOMAIN = "confeine-demo.invalid";
const args = process.argv.slice(2);
const flag = (n) => args.includes("--" + n);
const opt = (n) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : null; };
const dataDir = path.resolve(opt("data-dir") || process.env.DATA_DIR || path.join(__dirname, "..", "var"));
const confirm = flag("confirm");
const ids = (s) => (s || "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => {
  if (!/^\d+$/.test(x)) fail(`Not an account id: ${x}`);
  return Number(x);
});
const alsoDelete = ids(opt("also-delete"));
const keepId = opt("keep-id") ? ids(opt("keep-id"))[0] : null;
const adminEmails = new Set((process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));

function fail(msg) { console.error("\nSTOPPED, nothing was changed: " + msg + "\n"); process.exit(1); }

const dbFile = path.join(dataDir, "confeine.db");
if (!fs.existsSync(dbFile)) fail(`No database at ${dbFile}`);
const db = new DatabaseSync(dbFile);
db.exec("PRAGMA busy_timeout = 10000");
db.exec("PRAGMA foreign_keys = ON");
const q = (sql) => db.prepare(sql);
const tables = q("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
const has = (t) => tables.includes(t);
const cols = (t) => has(t) ? q(`PRAGMA table_info("${t}")`).all().map((c) => c.name) : [];
const inList = (xs) => xs.map(() => "?").join(",") || "NULL";
const metaJson = (k) => { try { return JSON.parse((has("meta") && q("SELECT value FROM meta WHERE key = ?").get(k)?.value) || "null"); } catch { return null; } };

/* ---------------------------------------------------------------- who is who */
const lastSeen = has("user_activity") ? "(SELECT MAX(day) FROM user_activity a WHERE a.user_id = u.id)" : "NULL";
const users = q(`SELECT u.id, u.name, u.email, u.is_demo, u.created_at, u.institution, ${lastSeen} AS last_seen FROM users u ORDER BY u.id`).all();
const isDemoEmail = (e) => String(e).toLowerCase().endsWith("@" + DOMAIN) || /^demo.*@example\.org$/i.test(String(e));
const demo = users.filter((u) => u.is_demo === 1 && isDemoEmail(u.email));
const others = users.filter((u) => !demo.includes(u));

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z一-鿿]/g, "");
const gongCandidates = others.filter((u) => { const n = norm(u.name); return n.includes("gong") && n.includes("jiankun"); });
let gong;
if (keepId != null) {
  gong = others.find((u) => u.id === keepId);
  if (!gong) fail(`--keep-id ${keepId} is not a real (non-demo) account.`);
} else if (gongCandidates.length === 1) gong = gongCandidates[0];
else {
  console.error(gongCandidates.length ? "\nSeveral accounts match Gong Jiankun:" : "\nNo real account named Gong Jiankun was found.");
  for (const u of gongCandidates) console.error(`  id ${u.id}  ${u.name}  <${u.email}>  joined ${u.created_at}`);
  if (!gongCandidates.length) {
    console.error("Real accounts:");
    for (const u of others) console.error(`  id ${u.id}  ${u.name}  <${u.email}>  joined ${u.created_at}`);
  }
  fail("Gong Jiankun's account must be identified exactly. Re-run with --keep-id <id> for the right account.");
}
if (gong.is_demo || isDemoEmail(gong.email)) fail(`The Gong Jiankun account (id ${gong.id}) looks like a demo account; check it by hand.`);

const extra = alsoDelete.map((id) => {
  const u = others.find((x) => x.id === id);
  if (!u) fail(`--also-delete ${id}: no such account, or it is already in the demo list.`);
  if (u.id === gong.id) fail(`--also-delete ${id} is Gong Jiankun's account.`);
  if (adminEmails.has(String(u.email).toLowerCase())) fail(`--also-delete ${id} is an admin account (${u.email}).`);
  return u;
});
for (const u of demo) {
  if (u.id === gong.id) fail(`Gong Jiankun's account (id ${u.id}) is marked as demo; check it by hand.`);
  if (adminEmails.has(String(u.email).toLowerCase())) fail(`Admin account ${u.email} is marked as demo; check it by hand.`);
}
const doomed = [...demo, ...extra];
const doomedIds = doomed.map((u) => u.id);
const kept = others.filter((u) => !extra.includes(u));
const suspicious = (u) => /test|demo|example|fake|dummy|mailinator|tempmail|\.invalid$|\.test$|^a+@|^asdf|^qwe/i.test(u.email) ||
  /\btest|demo|fake|dummy|asdf|qwer|^[a-z]$/i.test(u.name || "");

/* ---------------------------------------------------------------- files to remove */
// Collect the upload files that belong to the accounts being removed (before their rows disappear).
function fileRefs(where, idsArr) {
  const out = [];
  const pick = (t, col, base) => {
    if (!has(t) || !cols(t).includes(col) || !cols(t).includes("user_id")) return;
    for (const r of q(`SELECT "${col}" AS f FROM "${t}" WHERE user_id IN (${inList(idsArr)}) AND "${col}" != ''`).all(...idsArr)) out.push({ t, col, f: r.f, base });
  };
  if (where === "doomed") {
    for (const r of q(`SELECT avatar AS f FROM users WHERE id IN (${inList(idsArr)}) AND avatar != ''`).all(...idsArr)) out.push({ t: "users", col: "avatar", f: r.f, base: "" });
    pick("photos", "file", ""); pick("forum_files", "file", "");
    pick("record_files", "file", "private/records"); pick("submission_docs", "file", "private/submissions"); pick("orgs", "licence_file", "private/orgs");
  }
  return out;
}
const resolveFile = ({ f, base }) => {
  if (/^https?:/i.test(f)) return null;
  const p = base ? path.join(dataDir, base, path.basename(f)) : path.join(dataDir, String(f).replace(/^\/+/, ""));
  return p.startsWith(dataDir + path.sep) ? p : null;
};
const refsBefore = fileRefs("doomed", doomedIds);

/* ---------------------------------------------------------------- the deletion */
const count = () => Object.fromEntries(tables.map((t) => [t, q(`SELECT COUNT(*) n FROM "${t}"`).get().n]));
const progs = (metaJson("demo_programmes") || []).filter((x) => typeof x === "string");
const before = count();
const confBefore = { series: before.series, editions: before.editions, sources: before.sources, programme_seeds: before.programme_seeds };

function del() {
  if (doomedIds.length) {
    if (has("reports")) q(`DELETE FROM reports WHERE reporter_id IN (${inList(doomedIds)}) OR CAST(json_extract(snapshot, '$.user_id') AS INTEGER) IN (${inList(doomedIds)})`).run(...doomedIds, ...doomedIds);
    if (has("feedback")) q(`DELETE FROM feedback WHERE user_id IN (${inList(doomedIds)})`).run(...doomedIds);
    q(`DELETE FROM users WHERE id IN (${inList(doomedIds)})`).run(...doomedIds); // the rest cascades
  }
  if (progs.length) {
    q(`DELETE FROM talks WHERE conf_id IN (${inList(progs)})`).run(...progs);
    q(`DELETE FROM programme WHERE conf_id IN (${inList(progs)})`).run(...progs);
  }
  if (has("messages")) q("DELETE FROM messages WHERE room LIKE 'group:%' AND CAST(substr(room, 7) AS INTEGER) NOT IN (SELECT id FROM groups)").run();
  if (has("room_members")) q("DELETE FROM room_members WHERE room LIKE 'group:%' AND CAST(substr(room, 7) AS INTEGER) NOT IN (SELECT id FROM groups)").run();
  if (has("forum_topics")) q("UPDATE forum_topics SET talk_id = NULL WHERE talk_id IS NOT NULL AND talk_id NOT IN (SELECT id FROM talks)").run();
  if (has("invites")) q("DELETE FROM invites WHERE group_id IS NOT NULL AND group_id NOT IN (SELECT id FROM groups) AND to_user IS NULL").run();
  if (has("meta")) q("DELETE FROM meta WHERE key = 'demo_programmes'").run();
}

let backupFile = null;
if (confirm) {
  // Full copy of the database first, so the whole cleanup can be undone by copying it back.
  const dir = path.join(dataDir, "backups");
  fs.mkdirSync(dir, { recursive: true });
  backupFile = path.join(dir, `before-test-data-removal-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  db.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
  const check = new DatabaseSync(backupFile, { readOnly: true });
  const n = check.prepare("SELECT COUNT(*) n FROM users").get().n;
  check.close();
  if (n !== users.length) fail(`backup check failed (${n} accounts in the copy, expected ${users.length})`);
}

db.exec("BEGIN IMMEDIATE");
let after, stillUsed;
try {
  del();
  after = count();
  // A file is only removed if nothing left in the database still points at it.
  const live = new Set();
  for (const [t, c] of [["users", "avatar"], ["photos", "file"], ["forum_files", "file"], ["record_files", "file"], ["submission_docs", "file"], ["orgs", "licence_file"]])
    if (has(t) && cols(t).includes(c)) for (const r of q(`SELECT "${c}" AS f FROM "${t}"`).all()) live.add(r.f);
  stillUsed = live;
  const confAfter = { series: after.series, editions: after.editions, sources: after.sources, programme_seeds: after.programme_seeds };
  if (JSON.stringify(confAfter) !== JSON.stringify(confBefore)) throw new Error("conference tables would change; aborting");
  if (!q("SELECT 1 FROM users WHERE id = ?").get(gong.id)) throw new Error("Gong Jiankun's account would be removed; aborting");
  for (const e of adminEmails) if (users.some((u) => u.email.toLowerCase() === e) && !q("SELECT 1 FROM users WHERE lower(email) = ?").get(e)) throw new Error(`admin ${e} would be removed; aborting`);
  db.exec(confirm ? "COMMIT" : "ROLLBACK");
} catch (e) { try { db.exec("ROLLBACK"); } catch {} fail(e.message); }

const files = [];
const seen = new Set();
for (const r of refsBefore) {
  if (stillUsed.has(r.f)) continue;
  const p = resolveFile(r);
  if (p && !seen.has(p) && fs.existsSync(p)) { seen.add(p); files.push(p); }
}
const demoDir = path.join(dataDir, "uploads", "demo");
const demoDirFiles = fs.existsSync(demoDir) ? fs.readdirSync(demoDir).map((f) => path.join(demoDir, f)).filter((p) => !seen.has(p)) : [];
const filesDir = path.join(dataDir, "uploads", "files");
const demoSlides = fs.existsSync(filesDir) ? fs.readdirSync(filesDir).filter((f) => f.startsWith("demo-")).map((f) => path.join(filesDir, f)).filter((p) => !seen.has(p)) : [];
const allFiles = [...files, ...demoDirFiles, ...demoSlides];

/* ---------------------------------------------------------------- report */
const line = (u) => `  id ${String(u.id).padEnd(5)} ${String(u.name || "(no name)").padEnd(30)} <${u.email}>  joined ${String(u.created_at).slice(0, 10)}` +
  (u.last_seen ? `, last active ${u.last_seen}` : "");
console.log(`\nDatabase: ${dbFile}`);
console.log(confirm ? "MODE: DELETE (confirmed)\n" : "MODE: DRY RUN. Nothing is changed. Add --confirm to delete.\n");

console.log(`=== ACCOUNTS TO DELETE: ${doomed.length} ===`);
console.log(`  ${demo.length} demo accounts (is_demo = 1, @${DOMAIN})`);
for (const u of demo) console.log(line(u));
if (extra.length) { console.log(`  ${extra.length} extra accounts you named with --also-delete:`); for (const u of extra) console.log(line(u)); }

console.log(`\n=== ACCOUNTS KEPT: ${kept.length} ===`);
console.log("  Gong Jiankun (kept):\n" + line(gong));
const admins = kept.filter((u) => adminEmails.has(String(u.email).toLowerCase()));
if (admins.length) { console.log("  Admin accounts (kept):"); for (const u of admins) console.log(line(u)); }
else console.log("  Admin accounts: none matched ADMIN_EMAILS" + (adminEmails.size ? "" : " (ADMIN_EMAILS not set)"));
const rest = kept.filter((u) => u !== gong && !admins.includes(u));
const sus = rest.filter(suspicious), plain = rest.filter((u) => !suspicious(u));
if (sus.length) {
  console.log(`  LOOK LIKE TEST ACCOUNTS, kept unless you add them with --also-delete: ${sus.length}`);
  for (const u of sus) console.log(line(u));
}
if (plain.length) { console.log(`  Other real accounts (kept): ${plain.length}`); for (const u of plain) console.log(line(u)); }

console.log(`\n=== ROWS ${confirm ? "DELETED" : "THAT WOULD BE DELETED"} (measured, then ${confirm ? "committed" : "rolled back"}) ===`);
const labels = {
  users: "accounts", sessions: "login sessions", publications: "publications", attendance: "going / interested marks",
  groups: "travel groups", room_members: "chat room memberships", messages: "chat and direct messages", photos: "photos",
  photo_tags: "photo tags", friends: "friendships and requests", placeholders: "lineage placeholders", invites: "invitations",
  submissions: "conference submissions", blocks: "blocks", reports: "reports", meetings: "meetup requests", presence: "on-site presence",
  card_contacts: "business-card contacts", forum_topics: "discussion threads", forum_posts: "discussion replies", forum_votes: "likes",
  forum_files: "uploaded slides", forum_follows: "discussion follows", forum_notes: "discussion notifications", trip_plans: "trip plans",
  room_shares: "roommate offers", talks: "talks in demo programmes", talk_saves: "saved talks (my schedule)", talk_changes: "schedule change notices",
  programme: "demo conference programmes", cfp_follows: "deadline follows", cfp_fields: "field subscriptions", user_activity: "activity days",
  email_queue: "queued emails", devices: "push devices", meta: "demo bookkeeping key", feedback: "feedback from test accounts",
};
let any = false;
for (const t of tables) {
  const d = before[t] - after[t];
  if (d > 0) { any = true; console.log(`  ${String(d).padStart(6)}  ${labels[t] || t}  (${t})`); }
}
if (!any) console.log("  nothing");
console.log(`\n=== UPLOADED FILES ${confirm ? "DELETED" : "THAT WOULD BE DELETED"}: ${allFiles.length} ===`);
for (const p of allFiles) console.log("  " + path.relative(dataDir, p));

console.log("\n=== UNCHANGED ===");
console.log(`  conference series ${confBefore.series}, editions ${confBefore.editions}, sources ${confBefore.sources}, seeded programmes ${confBefore.programme_seeds}`);
const realProgs = has("programme") ? q("SELECT conf_id FROM programme").all().map((r) => r.conf_id).filter((c) => !progs.includes(c)) : [];
console.log(`  conference programmes kept: ${realProgs.join(", ") || "none"}`);
console.log(`  demo programmes removed: ${progs.join(", ") || "none"}`);

if (!confirm) {
  console.log("\nDry run finished. Nothing was changed.");
  process.exit(0);
}

for (const p of allFiles) fs.rmSync(p, { force: true });
if (fs.existsSync(demoDir) && !fs.readdirSync(demoDir).length) fs.rmdirSync(demoDir);
db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
console.log(`\nDone. Test data removed.\nBackup of the database before the cleanup: ${backupFile}`);
