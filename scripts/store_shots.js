#!/usr/bin/env node
/*
 * Store screenshots of the app, taken from the real app build with demo data.
 *
 *   node --no-warnings scripts/store_shots.js        # → store/screenshots/<device>/<lang>/NN-name.png
 *
 * Starts a throwaway server with the fictional demo scholars (scripts/demo_data.js),
 * builds the app pages against it into a temporary folder, and photographs each
 * screen at the sizes the stores ask for (SHOTS_DEVICES=android limits it to one device):
 *   iphone-6.9   1320 × 2868  (App Store: the one iPhone size that is required)
 *   android      1080 × 1920  (Google Play phone screenshots)
 * Needs Playwright with Chromium (pre-installed in the dev container).
 */
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "store", "screenshots");
const DEVICES = [
  { name: "iphone-6.9", width: 440, height: 956, scale: 3 },
  { name: "android", width: 360, height: 640, scale: 3 },
];
const LANGS = [{ code: "en", locale: "en-US" }, { code: "zh", locale: "zh-CN" }];
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", json: "application/json" };

(async () => {
  const { chromium } = require("playwright");
  const { createApp } = require(path.join(ROOT, "server", "index.js"));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-shots-"));
  const dataDir = path.join(tmp, "data"), web = path.join(tmp, "web");
  execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "scripts", "demo_data.js"), "add", "--data-dir", dataDir], { stdio: "ignore" });
  const { server } = createApp({ dataDir, tracker: false, limitFactor: 1000 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const api = "http://127.0.0.1:" + server.address().port;
  execFileSync(process.execPath, [path.join(ROOT, "scripts", "build_app.js")], { env: { ...process.env, CONFEINE_API: api, APP_OUT: web }, stdio: "ignore" });

  // Sign in once as a demo scholar and pick what the screens show.
  const post = (p, body, token) => fetch(api + p, { method: "POST", body: JSON.stringify(body || {}),
    headers: { "x-confeine": "1", "x-confeine-client": "app", "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) } }).then((r) => r.json());
  const { token, user } = await post("/api/login", { email: "aina@confeine-demo.invalid", password: "demo12345" });
  const get = (p) => fetch(api + p, { headers: { "x-confeine": "1", authorization: "Bearer " + token } }).then((r) => r.json());
  // The conference shown is the one the demo scholar is about to attend, with a programme she has saved talks in.
  const mine = await get("/api/me/schedule");
  const talk = (mine.items || []).find((x) => x.type === "talk");
  let confId = talk && talk.talk && talk.talk.conf_id;
  if (!confId) { const hot = await get("/api/search?sort=hot"); confId = ((hot.items || []).find((c) => c.image) || hot.items[0]).id; }
  const c = encodeURIComponent(confId);

  // The attendee's journey: plan, prepare, attend, follow up. Up to 10 screenshots per language are allowed.
  const SCREENS = [
    ["01-today", "#/today"],
    ["02-explore", "#/"],
    ["03-conference", "#/c/" + c],
    ["04-schedule", "#/c/" + c + "?sec=schedule"],
    ["05-deadlines", "#/deadlines"],
    ["06-card", "#/card"],
    ["07-discuss", "#/c/" + c + "?sec=discuss"],
    ["08-lineage", "#/tree/" + user.id],
  ];
  const ONLY = process.env.SHOTS_DEVICES ? process.env.SHOTS_DEVICES.split(",") : null;

  const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessRespectPreflightResults"] });
  let count = 0;
  for (const dev of DEVICES.filter((d) => !ONLY || ONLY.includes(d.name))) for (const lang of LANGS) {
    const ctx = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.scale,
      isMobile: true, hasTouch: true, locale: lang.locale, timezoneId: "Asia/Kuala_Lumpur" });
    await ctx.addInitScript(([t, l]) => { try { localStorage.setItem("confeine.token", t); localStorage.setItem("confeine.lang", l); } catch {} }, [token, lang.code]);
    await ctx.route("https://localhost/**", (route) => {
      let p = new URL(route.request().url()).pathname; if (p === "/") p = "/index.html";
      const f = path.join(web, p);
      if (!f.startsWith(web) || !fs.existsSync(f)) return route.fulfill({ status: 404, body: "" });
      route.fulfill({ body: fs.readFileSync(f), contentType: TYPES[p.split(".").pop()] || "application/octet-stream" });
    });
    const page = await ctx.newPage();
    const dir = path.join(OUT, dev.name, lang.code);
    fs.mkdirSync(dir, { recursive: true });
    await page.goto("https://localhost/");
    // Wait until the app has finished starting (it moves itself to #/today), so the first screen isn't overtaken.
    await page.waitForFunction(() => window.CN && CN.me && location.hash === "#/today" && document.querySelector("#view") && document.querySelector("#view").children.length, null, { timeout: 15000 });
    for (const [name, hash] of SCREENS) {
      await page.evaluate((h) => { location.hash = h; window.scrollTo(0, 0); }, hash);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(1200);
      await page.screenshot({ path: path.join(dir, name + ".png") });
      count++;
    }
    await ctx.close();
  }
  await browser.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${count} screenshots in ${path.relative(ROOT, OUT)}/ (conference shown: ${confId})`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
