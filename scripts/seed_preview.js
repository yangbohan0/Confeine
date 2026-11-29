#!/usr/bin/env node
/*
 * Build a PREVIEW database: fictional scholars (marked as demo accounts) with an academic
 * lineage, friends, relation requests, invitations, travel groups, photos and messages,
 * so every feature can be reviewed before going live. Never run this in production.
 *
 *   node --no-warnings scripts/seed_preview.js DATA_DIR [--serve]   (--serve: then run the site on PORT, default 8080)
 * Every preview account uses the password: preview2026
 */
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const args = process.argv.slice(2);
const serve = args.includes("--serve");
const dataDir = path.resolve(args.find((a) => !a.startsWith("--")) || "var-preview");
fs.mkdirSync(dataDir, { recursive: true });
process.env.DATA_DIR = dataDir;
const { createApp } = require("../server/index.js");

const PW = "preview2026";
const T = "preview.test";
const PEOPLE = {
  grand: { interests: "knowledge representation, logic, planning", name: "Maximilian Alexander von Hohenberg-Schwarzenfeld", inst: "Technical University of Munich", title: "Professor Emeritus", country: "DE", cit: 61200, h: 88 },
  prof: { interests: "natural language processing, low-resource languages, Malay NLP", name: "Ahmad Faizal bin Abdul Rahman", inst: "Universiti Malaya", title: "Professor", country: "MY", cit: 18400, h: 49 },
  me: { interests: "multilingual NLP, speech recognition, low-resource languages", name: "Nurul Aisyah binti Mohd Kamaruddin", inst: "Universiti Malaya", title: "PhD Candidate", country: "MY", cit: 412, h: 9, cohort: 2022, degree: "phd" },
  thana: { interests: "machine translation, Thai NLP", name: "Thanakorn Srisuwannapong", inst: "Universiti Malaya", title: "PhD Candidate", country: "TH", cit: 690, h: 11, cohort: 2021, degree: "phd" },
  seun: { interests: "speech recognition, African languages", name: "Oluwaseun Adebayo-Ogunleye", inst: "Universiti Malaya", title: "Research Assistant", country: "NG", cit: 120, h: 5, cohort: 2022, degree: "master" },
  jiayi: { interests: "large language models, evaluation", name: "陈佳怡 Chen Jiayi", inst: "Universiti Malaya", title: "PhD Student", country: "CN", cit: 64, h: 3, cohort: 2023, degree: "phd" },
  sofia: { interests: "human-computer interaction, accessibility", name: "Sofía Valentina Hernández-Castañeda", inst: "Universiti Putra Malaysia", title: "Senior Lecturer", country: "CO", cit: 2950, h: 24 },
  rajesh: { interests: "information retrieval, recommender systems", name: "Rajesh Venkataraman Subramaniam", inst: "National University of Singapore", title: "Associate Professor", country: "SG", cit: 8800, h: 37 },
  siti: { interests: "computer vision, agriculture imaging", name: "Siti Hajar binti Ismail", inst: "Universiti Putra Malaysia", title: "Lecturer", country: "MY", cit: 830, h: 14 },
  haziq: { interests: "question answering, Malay NLP", name: "Muhammad Haziq bin Zulkifli", inst: "Universiti Malaya", title: "PhD Student", country: "MY", cit: 22, h: 2, cohort: 2024, degree: "phd" },
  kenji: { interests: "computer vision, robotics", name: "渡辺 健二 Kenji Watanabe", inst: "Kyoto University", title: "Professor", country: "JP", cit: 22400, h: 58 },
  emilie: { interests: "medical imaging, oncology data", name: "Émilie Dubois-Lefèvre", inst: "Université Paris-Saclay", title: "Maître de conférences", country: "FR", cit: 4100, h: 28 },
  admin: { interests: "", name: "Confeine Admin (preview)", inst: "Confeine", title: "", country: "MY", cit: 0, h: 0 },
};

function photo(file, title, sub, hue) {
  execFileSync("python3", ["-I", "-c", `
import sys, random
from PIL import Image, ImageDraw
w, h = 1280, 860; hue = int(sys.argv[4])
img = Image.new("RGB", (w, h)); d = ImageDraw.Draw(img)
import colorsys
for y in range(h):
    r, g, b = colorsys.hsv_to_rgb((hue + y / h * 30) % 360 / 360, 0.35, 0.95 - y / h * 0.45)
    d.line([(0, y), (w, y)], fill=(int(r * 255), int(g * 255), int(b * 255)))
random.seed(hue)
for i in range(6):
    x = 120 + i * 190 + random.randint(-20, 20); top = 380 + random.randint(-30, 30)
    d.ellipse([x - 52, top - 52, x + 52, top + 52], fill=(40, 46, 60))
    d.rounded_rectangle([x - 85, top + 60, x + 85, h], 60, fill=(40 + i * 8, 52, 78))
img.save(sys.argv[1], quality=88)
`, file, title, sub, String(hue)]);
  return fs.readFileSync(file);
}

function start() {
  if (!serve) return;
  const port = parseInt(process.env.PORT, 10) || 8080;
  const app = createApp({ dataDir, adminEmails: "admin@" + T, adminPath: process.env.ADMIN_PATH || "/dc-preview" });
  app.server.listen(port, () => console.log(`Preview running at http://localhost:${port}  (sign in: me@${T} / ${PW})`));
}

(async () => {
  const { server, db } = createApp({ dataDir, limitFactor: 1000, adminEmails: "admin@" + T });
  await new Promise((r) => server.listen(0, r));
  const base = "http://127.0.0.1:" + server.address().port;
  const jar = {};
  async function call(who, method, url, body, raw) {
    const headers = { "x-confeine": "1" };
    if (jar[who]) headers.cookie = jar[who];
    if (body && !raw) headers["content-type"] = "application/json";
    const r = await fetch(base + url, { method, headers, body: raw ? body : body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie");
    if (c) jar[who] = c.split(";")[0];
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${who} ${method} ${url} -> ${r.status} ${JSON.stringify(j)}`);
    return j;
  }
  const id = {};
  for (const [k, p] of Object.entries(PEOPLE)) {
    const email = k + "@" + T;
    let u;
    try { u = (await call(k, "POST", "/api/login", { email, password: PW })).user; }
    catch {
      u = (await call(k, "POST", "/api/register", { email, password: PW, name: p.name, institution: p.inst, title: p.title, country: p.country,
        field: "cs", sub: "AI", accept_terms: true, cohort: p.cohort, degree: p.degree,
        interests: p.interests || "machine learning",
        bio: "Preview account for reviewing Confeine before launch. 用于上线前预览的示例账号。" })).user;
    }
    id[k] = u.id;
    db.prepare("UPDATE users SET is_demo = 1, citations = ?, h_index = ?, i10_index = ?, works = ?, city = ?, metrics_updated = ? WHERE id = ?")
      .run(p.cit, p.h, Math.round(p.h * 1.8), Math.max(3, Math.round(p.cit / 70)), p.country === "MY" ? "Kuala Lumpur" : "", new Date().toISOString().slice(0, 10), u.id);
  }
  if (db.prepare("SELECT COUNT(*) n FROM friends WHERE a = ? OR b = ?").get(id.me, id.me).n) { console.log("Preview data already there."); server.close(); return start(); }

  // advisor -> student, confirmed by the student
  async function lineage(adv, stu, cohort, degree) {
    await call(adv, "POST", `/api/friends/${id[stu]}`, { relation: "student", cohort, degree });
    await call(stu, "POST", `/api/friends/${id[adv]}`, {});
    await call(stu, "POST", `/api/friends/${id[adv]}/relation/confirm`);
  }
  await lineage("grand", "prof", 2003, "phd");
  await lineage("grand", "emilie", 2008, "postdoc");
  await lineage("prof", "me", 2022, "phd");
  await lineage("prof", "thana", 2021, "phd");
  await lineage("prof", "seun", 2022, "master");
  await lineage("prof", "jiayi", 2023, "phd");
  // Not on Confeine yet: placeholders in the professor's tree; Haziq says "this is me" (waiting for the professor).
  await call("prof", "POST", "/api/placeholders", { name: "Lim Wei Jie", institution: "Universiti Malaya", role: "student", cohort: 2019, degree: "phd" });
  const ph = await call("prof", "POST", "/api/placeholders", { name: "Muhammad Haziq", institution: "Universiti Malaya", role: "student", cohort: 2024, degree: "phd" });
  await call("haziq", "POST", `/api/placeholders/${ph.pid || ph.id}/claim`);

  // My friends: a confirmed colleague, a co-author waiting for my confirmation, an incoming friend request.
  await call("me", "POST", `/api/friends/${id.sofia}`, {});
  await call("sofia", "POST", `/api/friends/${id.me}`, { relation: "colleague" });
  await call("me", "POST", `/api/friends/${id.sofia}/relation/confirm`);
  await call("rajesh", "POST", `/api/friends/${id.me}`, {});
  await call("me", "POST", `/api/friends/${id.rajesh}`, {});
  await call("rajesh", "PUT", `/api/friends/${id.me}/relation`, { relation: "coauthor" });
  await call("siti", "POST", `/api/friends/${id.me}`, {});
  await call("kenji", "POST", `/api/friends/${id.prof}`, {});
  await call("prof", "POST", `/api/friends/${id.kenji}`, { relation: "colleague" });

  // Conferences
  const AAAI = "aaai27", ICLR = "iclr27", WWW = "www27", MED = "sabcs2026";
  const go = (who, c, status = "going") => call(who, "POST", `/api/conferences/${c}/attend`, { status });
  const g1 = await call("prof", "POST", `/api/conferences/${AAAI}/groups`, { title: "UM lab trip to Montréal", from_city: "Kuala Lumpur",
    depart_date: "2027-02-14", capacity: 8, note: "Flying KUL → YUL via Doha on 14 Feb. Shared Airbnb near the venue; practice talks the evening before." });
  await call("thana", "POST", `/api/groups/${g1.id}/join`);
  await go("jiayi", AAAI, "interested"); await go("sofia", AAAI); await go("kenji", AAAI); await go("emilie", AAAI, "interested"); await go("grand", AAAI);
  await go("me", AAAI, "interested");
  await call("prof", "POST", `/api/conferences/${AAAI}/invites`, { user_ids: [id.me, id.seun], group_id: g1.id });

  const g2 = await call("me", "POST", `/api/conferences/${ICLR}/groups`, { title: "KL → San Francisco, poster folks", from_city: "Kuala Lumpur",
    depart_date: "2027-04-24", capacity: 5, note: "Looking for 2–3 people to share a room in SoMa. Poster session is on day 2." });
  await call("seun", "POST", `/api/groups/${g2.id}/join`);
  await go("rajesh", ICLR, "interested"); await go("prof", ICLR, "interested"); await go("kenji", ICLR);
  await go("sofia", WWW); await go("kenji", WWW); await go("me", WWW, "interested");
  await go("emilie", MED, "interested");
  try { await call("sofia", "POST", `/api/conferences/${WWW}/invite-link`, {}); } catch {}

  // Messages
  await call("prof", "POST", `/api/rooms/group:${g1.id}/messages`, { body: "I've booked the Airbnb for 14–19 Feb. Thanakorn, please send me your passport name for the booking." });
  await call("thana", "POST", `/api/rooms/group:${g1.id}/messages`, { body: "Done, sent by email. Shall we do the practice talk on the 15th?" });
  await call("me", "POST", `/api/rooms/group:${g2.id}/messages`, { body: "Hi Seun! I found a flight on 24 April, KUL → SFO via Tokyo. Want to book together?" });
  await call("seun", "POST", `/api/rooms/group:${g2.id}/messages`, { body: "Yes please 🙌 I'll bring the poster tube." });
  await call("kenji", "POST", `/api/rooms/conf:${AAAI}/messages`, { body: "Anyone presenting in the multilingual NLP track? Happy to meet for coffee." });
  await call("sofia", "POST", `/api/rooms/conf:${AAAI}/messages`, { body: "Me! Poster on Wednesday afternoon. Let's meet." });
  await call("sofia", "POST", `/api/dm/${id.me}`, {}).catch(() => {});
  const dm = "dm:" + Math.min(id.me, id.sofia) + ":" + Math.max(id.me, id.sofia);
  await call("sofia", "POST", `/api/rooms/${dm}/messages`, { body: "Aisyah, are you coming to WWW in Dublin? We could share a taxi from the airport." });

  // Photos: a conference photo tagging me (waiting for my confirmation) and one of us two.
  const tmp = path.join(dataDir, "tmp-photo.jpg");
  const p1 = await call("thana", "POST", `/api/conferences/${AAAI}/photos?caption=${encodeURIComponent("Lab dinner before the conference")}`,
    photo(tmp, "Lab dinner", "AAAI · Montréal", 18), true);
  await call("thana", "POST", `/api/photos/${p1.id}/tags`, { user_id: id.thana });
  await call("thana", "POST", `/api/photos/${p1.id}/tags`, { user_id: id.me });
  await call("thana", "POST", `/api/photos/${p1.id}/tags`, { user_id: id.prof });
  await call("prof", "POST", `/api/photos/${p1.id}/tags/${id.prof}/approve`).catch(() => {});
  await call("sofia", "POST", `/api/friends/${id.me}/photos?caption=${encodeURIComponent("Workshop at UPM")}`, photo(tmp, "UPM workshop", "Serdang, Selangor", 200), true).catch((e) => console.warn(e.message));
  fs.rmSync(tmp, { force: true });
  server.close();
  console.log(`Preview data ready in ${dataDir}. Accounts: <key>@${T} / ${PW}`, id);
  start();
})().catch((e) => { console.error(e); process.exit(1); });
