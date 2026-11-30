"use strict";
// The demo data script: adds every kind of row, refuses a database with real accounts unless told, and removes it all.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");

const script = path.join(__dirname, "..", "scripts", "demo_data.js");
const run = (dir, ...args) => spawnSync(process.execPath, ["--no-warnings", script, ...args, "--data-dir", dir], { encoding: "utf8" });

test("demo data: add fills every section, add again replaces it, remove leaves real data alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-demo-"));
  try {
    assert.equal(run(dir, "add").status, 0);
    const db = new DatabaseSync(path.join(dir, "confeine.db"));
    const n = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    const tables = ["users", "friends", "placeholders", "attendance", "groups", "messages", "invites", "photos", "photo_tags", "talks", "talk_saves",
      "talk_changes", "presence", "meetings", "card_contacts", "trip_plans", "room_shares", "cfp_follows", "forum_topics", "forum_posts", "forum_files",
      "forum_votes", "forum_notes", "reports", "submissions"];
    for (const t of tables) assert.ok(n(t) > 0, t + " is empty");
    const users = n("users");
    assert.equal(run(dir, "add").status, 0);
    assert.equal(n("users"), users);
    // A real account: add now needs --live, and remove keeps it.
    db.prepare("INSERT INTO users (email, pass_hash, name) VALUES ('real@example.com', 'x', 'Real Person')").run();
    db.prepare("INSERT INTO attendance (user_id, conf_id, status) VALUES ((SELECT id FROM users WHERE email = 'real@example.com'), 'x', 'going')").run();
    const refused = run(dir, "add");
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /--live/);
    assert.equal(run(dir, "add", "--live").status, 0);
    assert.equal(run(dir, "remove").status, 0);
    assert.equal(n("users"), 1);
    for (const t of tables.filter((t) => t !== "users" && t !== "attendance")) assert.equal(n(t), 0, t + " not cleaned up");
    assert.equal(n("attendance"), 1);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM programme").get().n, 0);
    assert.ok(!fs.existsSync(path.join(dir, "uploads", "demo")));
    assert.deepEqual(fs.readdirSync(path.join(dir, "uploads", "files")).filter((f) => f.startsWith("demo-")), []);
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
