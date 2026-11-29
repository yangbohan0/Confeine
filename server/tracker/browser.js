"use strict";
/*
 * Optional browser rendering for pages that build their content with
 * JavaScript. Used only after a normal fetch of the same address succeeded
 * (HTTP 200, allowed by robots.txt) but showed no dates. It is never used to
 * get past a site that blocks automated access.
 *
 * Needs the `playwright` package and a Chromium (or BROWSER_PATH pointing at
 * one). Turn it on with TRACKER_BROWSER=1.
 */
const { UA } = require("./fetcher");

let browser = null, closing = null, idleTimer = null, busy = 0;

function available() {
  try { require.resolve("playwright"); return true; } catch { return false; }
}

async function getBrowser() {
  if (closing) await closing;
  if (!browser) {
    const { chromium } = require("playwright");
    const opts = { headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] };
    if (process.env.BROWSER_PATH) opts.executablePath = process.env.BROWSER_PATH;
    browser = await chromium.launch(opts);
  }
  return browser;
}

function scheduleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (busy || !browser) return;
    const b = browser;
    browser = null;
    closing = b.close().catch(() => {}).finally(() => { closing = null; });
  }, 120e3);
  if (idleTimer.unref) idleTimer.unref();
}

// Rendered HTML of a page, or null.
async function render(url, timeout = 25000) {
  if (!available()) return null;
  busy++;
  let ctx = null;
  try {
    const b = await getBrowser();
    ctx = await b.newContext({ userAgent: UA, locale: "en-US", javaScriptEnabled: true });
    // Pictures, fonts and media are not needed to read dates.
    await ctx.route("**/*", (route) => (["image", "media", "font"].includes(route.request().resourceType()) ? route.abort() : route.continue()));
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout });
    if (!res || res.status() >= 400) return null;
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    return await page.content();
  } catch {
    return null;
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    busy--;
    scheduleClose();
  }
}

async function shutdown() { clearTimeout(idleTimer); if (browser) { const b = browser; browser = null; await b.close().catch(() => {}); } }

module.exports = { available, render, shutdown };
