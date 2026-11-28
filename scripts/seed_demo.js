#!/usr/bin/env node
/*
 * Fill a local database with clearly labelled DEMO scholars, travel groups and
 * messages so the site can be tried out. Every demo person and institution is
 * fictional and shows a "Demo account" badge. Never run this in production.
 *
 *   node --no-warnings scripts/seed_demo.js [DATA_DIR]      (default ./var)
 * All demo accounts use the password: demo12345
 */
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { open } = require("../server/db");
const crypto = require("node:crypto");

const dataDir = process.argv[2] || process.env.DATA_DIR || path.join(__dirname, "..", "var");
fs.mkdirSync(dataDir, { recursive: true });
const db = open(path.join(dataDir, "confeine.db"));
const confs = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "conferences.json"), "utf8")).conferences;

function hash(pw) {
  const salt = crypto.randomBytes(16);
  return "scrypt$" + salt.toString("hex") + "$" + crypto.scryptSync(pw, salt, 32).toString("hex");
}
const PW = hash("demo12345");

const PEOPLE = [
  { name: "林晓雨 (Demo)", title: "教授", inst: "东湖大学", country: "CN", city: "Wuhan", field: "cs", sub: "AI", cit: 48210, h: 71, i10: 190, works: 260,
    topics: ["Computer Vision", "Multimodal Learning", "Medical Image Analysis"], interests: "computer vision, multimodal learning, medical imaging" },
  { name: "Daniel Okafor (Demo)", title: "Associate Professor", inst: "Northbridge University", country: "GB", city: "London", field: "cs", sub: "AI", cit: 21400, h: 52, i10: 120, works: 140,
    topics: ["Computer Vision", "Self-Supervised Learning", "Representation Learning"], interests: "self-supervised learning, computer vision" },
  { name: "Sofia Marín (Demo)", title: "Assistant Professor", inst: "Lakeside Institute of Technology", country: "ES", city: "Valencia", field: "cs", sub: "HI", cit: 6900, h: 31, i10: 58, works: 88,
    topics: ["Human-Computer Interaction", "Accessibility", "Social Computing"], interests: "accessibility, social computing, HCI" },
  { name: "陈启航 (Demo)", title: "博士后", inst: "南岭科技大学", country: "CN", city: "Shenzhen", field: "cs", sub: "SC", cit: 3120, h: 22, i10: 30, works: 45,
    topics: ["Network Security", "Privacy-Preserving Machine Learning", "Federated Learning"], interests: "federated learning, privacy, security" },
  { name: "Aiko Tanaka (Demo)", title: "Professor", inst: "Kansai Graduate Institute", country: "JP", city: "Kyoto", field: "cs", sub: "DB", cit: 15800, h: 47, i10: 102, works: 175,
    topics: ["Data Mining", "Graph Neural Networks", "Information Retrieval"], interests: "graph learning, data mining, retrieval" },
  { name: "Lukas Brenner (Demo)", title: "PhD Student", inst: "Rheinland Technical University", country: "DE", city: "Aachen", field: "cs", sub: "AI", cit: 890, h: 11, i10: 12, works: 19,
    topics: ["Multimodal Learning", "Large Language Models", "Computer Vision"], interests: "vision-language models, multimodal learning" },
  { name: "Priya Raman (Demo)", title: "Senior Researcher", inst: "Coastal Research Lab", country: "SG", city: "Singapore", field: "cs", sub: "NW", cit: 9400, h: 38, i10: 80, works: 120,
    topics: ["Wireless Networks", "Edge Computing", "Federated Learning"], interests: "edge computing, federated learning, networking" },
  { name: "王一舟 (Demo)", title: "副教授", inst: "西岭师范大学", country: "CN", city: "Xi'an", field: "cs", sub: "SE", cit: 5200, h: 29, i10: 61, works: 97,
    topics: ["Software Testing", "Program Analysis", "Large Language Models"], interests: "software testing, program analysis, LLM for code" },
];

db.exec("BEGIN");
const ids = [];
const insUser = db.prepare(`INSERT INTO users (email, pass_hash, name, institution, title, field, sub, country, city, bio, interests,
  openalex_id, citations, h_index, i10_index, works, topics, is_demo, work_email, work_email_verified, metrics_updated)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'demo', ?, ?, ?, ?, ?, 1, ?, 1, ?)`);
PEOPLE.forEach((p, i) => {
  const email = `demo${i + 1}@example.org`;
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) { ids.push(existing.id); return; }
  const topics = JSON.stringify(p.topics.map((t, k) => ({ name: t, share: +(0.5 / (k + 1)).toFixed(2) })));
  const r = insUser.run(email, PW, p.name, p.inst, p.title, p.field, p.sub, p.country, p.city,
    "Demo profile for trying out Confeine. 这是用于体验网站的示例资料。", p.interests, p.cit, p.h, p.i10, p.works, topics,
    `demo${i + 1}@example.org`, new Date().toISOString().slice(0, 10));
  ids.push(Number(r.lastInsertRowid));
  const insPub = db.prepare("INSERT INTO publications (user_id, title, venue, year, citations, source) VALUES (?, ?, ?, ?, ?, 'manual')");
  insPub.run(ids[i], `Demo paper on ${p.topics[0].toLowerCase()} and ${p.topics[1].toLowerCase()}`, "Demo Proceedings", 2025, Math.round(p.cit / 20));
  insPub.run(ids[i], `A demo study of ${p.topics[2].toLowerCase()}`, "Demo Journal", 2024, Math.round(p.cit / 45));
});

// Upcoming top conferences that have real images get demo sign-ups.
const today = new Date().toISOString().slice(0, 10);
const upcoming = confs.filter((c) => c.start > today && c.image && c.rank && (c.rank.ccf === "A" || c.rank.core === "A*")).slice(0, 6);
const att = db.prepare("INSERT OR IGNORE INTO attendance (user_id, conf_id, status) VALUES (?, ?, ?)");
const member = db.prepare("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)");
upcoming.forEach((c, ci) => {
  ids.forEach((id, k) => {
    if ((k + ci) % 3 === 0) { att.run(id, c.id, "going"); member.run("conf:" + c.id, id); }
    else if ((k + ci) % 3 === 1 && k < 6) att.run(id, c.id, "interested");
  });
});
const first = upcoming[0];
if (first && !db.prepare("SELECT 1 FROM groups WHERE conf_id = ?").get(first.id)) {
  const g = db.prepare("INSERT INTO groups (conf_id, owner_id, title, from_city, depart_date, capacity, note) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(first.id, ids[0], "武汉/北京出发，一起拼行程（示例）", "Beijing", first.start, 6, "示例小组：同航班、合住酒店，会前一起过一遍报告。");
  const room = "group:" + Number(g.lastInsertRowid);
  [ids[0], ids[3], ids[7]].forEach((id) => { member.run(room, id); att.run(id, first.id, "going"); });
  const msg = db.prepare("INSERT INTO messages (room, user_id, body) VALUES (?, ?, ?)");
  msg.run(room, ids[0], "大家好！我订了出发前一天的酒店，有需要合住的可以说一声。");
  msg.run(room, ids[3], "我也是那天到，报告 PPT 可以互相看看 🙌");
  msg.run("conf:" + first.id, ids[1], "Anyone presenting in the self-supervised learning session? Happy to meet up.");
  msg.run("conf:" + first.id, ids[5], "Yes! Poster on day 2. Let's grab coffee.");
  const dm = "dm:" + Math.min(ids[0], ids[1]) + ":" + Math.max(ids[0], ids[1]);
  member.run(dm, ids[0]); member.run(dm, ids[1]);
  msg.run(dm, ids[1], "Hi Xiaoyu, I enjoyed your talk on multimodal medical imaging. Would you like to collaborate?");
}
db.exec("COMMIT");
console.log(`Demo data ready in ${dataDir}: ${ids.length} demo scholars (password demo12345), ${upcoming.length} conferences with sign-ups.`);
