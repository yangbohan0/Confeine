"use strict";
// Launch cleanup script: dry run changes nothing, needs Gong Jiankun identified, keeps admins and real data, backs up first.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "..");
const node = (script, dir, args, env = {}) => spawnSync(process.execPath, ["--no-warnings", path.join(root, "scripts", script), ...args, "--data-dir", dir],
  { encoding: "utf8", env: { ...process.env, ADMIN_EMAILS: "", ...env } });

test("remove_test_data: dry run, safety checks, then confirmed removal with backup", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-clean-"));
  try {
    assert.equal(node("demo_data.js", dir, ["add"]).status, 0);
    const db = new DatabaseSync(path.join(dir, "confeine.db"));
    const n = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    const add = (email, name) => Number(db.prepare("INSERT INTO users (email, pass_hash, name) VALUES (?, 'x', ?)").run(email, name).lastInsertRowid);
    const real = () => db.prepare("SELECT id FROM users WHERE is_demo = 0 ORDER BY id").all().map((r) => r.id);

    // No Gong Jiankun: refuses.
    let r = node("remove_test_data.js", dir, []);
    assert.notEqual(r.status, 0); assert.match(r.stderr, /Gong Jiankun/);

    const gong = add("jk@um.edu.my", "Gong Jiankun");
    const admin = add("boss@example.net", "Site Admin");
    const tester = add("test1@gmail.com", "test");
    db.prepare("INSERT INTO attendance (user_id, conf_id, status) VALUES (?, 'icmet2026', 'going')").run(gong);
    const demoUsers = n("users") - 3, talks = n("talks"), series = n("series");

    // Dry run: lists, changes nothing.
    r = node("remove_test_data.js", dir, [], { ADMIN_EMAILS: "boss@example.net" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /DRY RUN/); assert.match(r.stdout, /LOOK LIKE TEST ACCOUNTS[\s\S]*test1@gmail\.com/);
    assert.equal(n("users"), demoUsers + 3);
    assert.ok(fs.existsSync(path.join(dir, "uploads", "demo")));

    // A second name match is ambiguous; --keep-id resolves it; Gong and admins can't be added to the delete list.
    const twin = add("other@x.org", "Jiankun Gong");
    assert.notEqual(node("remove_test_data.js", dir, []).status, 0);
    assert.notEqual(node("remove_test_data.js", dir, ["--keep-id", String(gong), "--also-delete", String(gong)]).status, 0);
    assert.notEqual(node("remove_test_data.js", dir, ["--keep-id", String(gong), "--also-delete", String(admin)], { ADMIN_EMAILS: "boss@example.net" }).status, 0);

    r = node("remove_test_data.js", dir, ["--keep-id", String(gong), "--also-delete", `${tester},${twin}`, "--confirm"], { ADMIN_EMAILS: "boss@example.net" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(real(), [gong, admin]);
    assert.equal(n("users"), 2);
    assert.equal(n("attendance"), 1);
    assert.equal(n("series"), series);
    assert.ok(n("talks") < talks, "demo programmes removed");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.ok(!fs.existsSync(path.join(dir, "uploads", "demo")));
    const backups = fs.readdirSync(path.join(dir, "backups"));
    assert.equal(backups.length, 1);
    const old = new DatabaseSync(path.join(dir, "backups", backups[0]), { readOnly: true });
    assert.equal(old.prepare("SELECT COUNT(*) n FROM users").get().n, demoUsers + 4);
    old.close(); db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
