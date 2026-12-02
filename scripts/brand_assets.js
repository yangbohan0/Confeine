#!/usr/bin/env node
/* Regenerate every logo file from one definition: favicon, logo SVGs, social share image,
 * Apple touch icon, app icons and splash screens for iOS and Android.
 *
 *   node scripts/brand_assets.js        (needs Playwright, like scripts/store_shots.js)
 *
 * The mark is the caffeine molecule (six-ring fused with a five-ring, orange dot on top).
 * The wordmark is "Confeine" in EB Garamond SemiBold (SIL Open Font License), converted to
 * outlines so it renders identically everywhere. The site nav uses the same shapes inline
 * (CN.brandMark / CN.brandWord in assets/core.js); keep them in step when changing this file.
 */
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");

const BLUE = "#1c4f9c", SUN = "#f5ad12", INK = "#16213a", NAVY = "#0f1d36", CREAM = "#fff6dc";
// Mark on a 48 × 48 grid; its drawn area is roughly x 4–44, y 9.5–39.5.
const mark = (line, dot) =>
  '<g fill="none" stroke="' + line + '" stroke-width="4.6" stroke-linejoin="round">' +
  '<path d="M15.5 15 25.03 20.5 25.03 31.5 15.5 37 5.97 31.5 5.97 20.5Z"/><path d="M25.03 20.5 35.49 17.1 41.96 26 35.49 34.9 25.03 31.5"/></g>' +
  '<circle cx="15.5" cy="15" r="5.4" fill="' + dot + '"/>';
const WORD = "M405 14Q330 14 263 -10Q196 -33 144 -77Q93 -121 64 -182Q34 -244 34 -319Q34 -389 63 -451Q92 -513 145 -561Q198 -609 272 -636Q345 -664 433 -664Q467 -664 498 -660Q528 -655 557 -648Q586 -642 614 -632Q625 -628 632 -621Q638 -614 639 -602Q643 -572 645 -542Q647 -513 647 -484Q648 -474 640 -470Q632 -465 623 -468Q614 -472 610 -483Q602 -511 592 -536Q581 -560 560 -577Q537 -596 502 -608Q467 -619 420 -619Q366 -619 322 -597Q278 -575 246 -536Q215 -497 198 -448Q181 -399 181 -345Q181 -281 196 -224Q212 -167 244 -124Q275 -80 320 -56Q365 -31 423 -31Q497 -31 543 -63Q589 -95 621 -158Q629 -174 643 -174Q657 -173 657 -157Q657 -145 654 -127Q651 -109 646 -88Q640 -68 633 -48Q629 -36 623 -30Q617 -24 605 -19Q567 -3 516 6Q464 14 405 14ZM945 14Q886 14 839 -12Q792 -39 764 -86Q736 -133 736 -192Q736 -238 754 -280Q772 -322 803 -355Q834 -388 876 -408Q918 -427 966 -427Q1027 -427 1076 -398Q1124 -370 1153 -323Q1182 -276 1182 -220Q1182 -158 1156 -104Q1129 -51 1076 -18Q1024 14 945 14ZM965 -25Q990 -25 1010 -35Q1029 -45 1041 -66Q1053 -87 1058 -122Q1062 -156 1062 -196Q1062 -249 1048 -292Q1034 -335 1009 -361Q984 -387 950 -387Q931 -387 916 -380Q900 -374 887 -359Q869 -338 862 -302Q856 -265 856 -217Q856 -169 870 -125Q885 -81 910 -53Q934 -25 965 -25ZM1251 3Q1243 3 1237 -0Q1231 -4 1231 -10Q1231 -18 1238 -22Q1244 -26 1254 -29Q1269 -33 1282 -40Q1294 -47 1294 -67V-291Q1294 -314 1288 -330Q1281 -347 1260 -352Q1256 -354 1253 -358Q1250 -361 1250 -369Q1250 -382 1259 -384Q1294 -392 1328 -406Q1363 -419 1389 -434Q1393 -436 1397 -439Q1401 -442 1405 -442Q1410 -442 1412 -438Q1413 -435 1413 -431Q1413 -424 1410 -405Q1408 -386 1408 -372Q1408 -368 1408 -364Q1409 -359 1410 -358Q1444 -390 1480 -408Q1517 -426 1563 -426Q1614 -426 1648 -387Q1683 -348 1683 -284V-66Q1683 -46 1695 -40Q1707 -34 1722 -29Q1730 -26 1737 -22Q1744 -17 1744 -9Q1744 -3 1738 0Q1731 3 1725 3Q1705 3 1690 2Q1675 0 1660 -1Q1646 -2 1628 -2Q1611 -2 1596 -1Q1581 0 1566 2Q1550 3 1530 3Q1525 3 1519 0Q1513 -3 1513 -9Q1513 -17 1519 -22Q1525 -26 1533 -29Q1548 -34 1560 -40Q1571 -46 1571 -66V-269Q1571 -309 1552 -332Q1532 -355 1499 -355Q1472 -355 1452 -347Q1432 -339 1413 -324Q1409 -321 1407 -316Q1405 -310 1405 -304V-66Q1405 -46 1416 -40Q1428 -33 1443 -29Q1464 -22 1464 -10Q1464 -4 1459 -0Q1454 3 1446 3Q1426 3 1411 2Q1396 0 1382 -1Q1368 -2 1350 -2Q1333 -2 1318 -1Q1303 0 1287 2Q1271 3 1251 3ZM1804 3Q1796 3 1790 -0Q1784 -4 1784 -10Q1784 -18 1790 -22Q1795 -26 1804 -28Q1830 -36 1838 -44Q1847 -52 1847 -70V-353Q1837 -353 1824 -354Q1811 -354 1795 -355Q1790 -356 1786 -365Q1781 -374 1781 -381Q1781 -384 1784 -386Q1787 -388 1789 -389Q1804 -396 1818 -402Q1831 -408 1847 -415Q1849 -498 1874 -554Q1898 -610 1935 -644Q1972 -677 2014 -692Q2055 -706 2091 -706Q2155 -706 2184 -688Q2214 -669 2214 -634Q2214 -612 2204 -600Q2194 -587 2177 -587Q2168 -587 2160 -594Q2151 -602 2141 -614Q2125 -630 2104 -646Q2082 -662 2049 -662Q2007 -662 1982 -625Q1958 -588 1958 -510V-425Q1958 -418 1962 -416Q1966 -413 1972 -413H2089Q2096 -413 2100 -408Q2104 -404 2104 -398Q2104 -390 2102 -380Q2100 -371 2096 -365Q2092 -357 2088 -357H1988Q1970 -357 1964 -352Q1958 -348 1958 -337V-81Q1958 -57 1970 -46Q1982 -36 2023 -29Q2044 -25 2044 -11Q2044 -5 2039 -1Q2034 3 2026 3Q1996 3 1963 0Q1930 -2 1904 -2Q1887 -2 1872 -1Q1857 0 1840 2Q1824 3 1804 3ZM2295 14Q2240 14 2198 -14Q2156 -42 2132 -92Q2108 -141 2108 -204Q2108 -265 2136 -316Q2165 -366 2213 -396Q2261 -426 2318 -426Q2360 -426 2393 -408Q2426 -391 2446 -360Q2465 -330 2465 -292Q2465 -256 2434 -256H2231Q2217 -256 2210 -248Q2204 -241 2204 -221Q2204 -179 2222 -145Q2241 -111 2272 -91Q2303 -71 2343 -71Q2372 -71 2396 -82Q2421 -94 2443 -114Q2447 -117 2450 -120Q2453 -122 2456 -122Q2466 -122 2466 -110Q2466 -96 2454 -76Q2442 -53 2420 -32Q2397 -11 2365 2Q2333 14 2295 14ZM2231 -295H2302Q2328 -295 2341 -296Q2354 -297 2366 -300Q2371 -301 2373 -308Q2375 -316 2375 -326Q2375 -353 2354 -372Q2334 -390 2304 -390Q2283 -390 2263 -378Q2243 -365 2230 -346Q2217 -327 2218 -307Q2218 -295 2231 -295ZM2531 3Q2523 3 2518 -0Q2513 -4 2513 -10Q2513 -18 2519 -22Q2525 -26 2533 -28Q2557 -34 2568 -41Q2578 -48 2578 -65V-282Q2578 -314 2568 -330Q2558 -346 2534 -350Q2529 -351 2526 -356Q2523 -360 2523 -366Q2523 -380 2534 -381Q2582 -391 2618 -408Q2653 -426 2672 -436Q2686 -443 2690 -443Q2701 -443 2701 -433Q2700 -419 2697 -394Q2694 -370 2692 -342Q2689 -315 2689 -291V-66Q2689 -51 2700 -43Q2711 -35 2735 -28Q2743 -25 2749 -22Q2755 -18 2755 -10Q2755 2 2738 2Q2719 2 2702 1Q2684 0 2668 -1Q2651 -2 2633 -2Q2616 -2 2600 -1Q2584 0 2568 2Q2551 3 2531 3ZM2631 -501Q2602 -501 2582 -521Q2562 -541 2562 -569Q2562 -600 2582 -620Q2602 -640 2631 -640Q2661 -640 2681 -620Q2701 -600 2701 -569Q2701 -541 2681 -521Q2661 -501 2631 -501ZM2812 3Q2804 3 2798 -0Q2792 -4 2792 -10Q2792 -18 2798 -22Q2805 -26 2815 -29Q2830 -33 2842 -40Q2855 -47 2855 -67V-291Q2855 -314 2848 -330Q2842 -347 2821 -352Q2817 -354 2814 -358Q2811 -361 2811 -369Q2811 -382 2820 -384Q2855 -392 2890 -406Q2924 -419 2950 -434Q2954 -436 2958 -439Q2962 -442 2966 -442Q2971 -442 2972 -438Q2974 -435 2974 -431Q2974 -424 2972 -405Q2969 -386 2969 -372Q2969 -368 2970 -364Q2970 -359 2971 -358Q3005 -390 3042 -408Q3078 -426 3124 -426Q3175 -426 3210 -387Q3244 -348 3244 -284V-66Q3244 -46 3256 -40Q3268 -34 3283 -29Q3291 -26 3298 -22Q3305 -17 3305 -9Q3305 -3 3298 0Q3292 3 3286 3Q3266 3 3251 2Q3236 0 3222 -1Q3207 -2 3189 -2Q3172 -2 3157 -1Q3142 0 3126 2Q3111 3 3091 3Q3086 3 3080 0Q3074 -3 3074 -9Q3074 -17 3080 -22Q3086 -26 3094 -29Q3109 -34 3120 -40Q3132 -46 3132 -66V-269Q3132 -309 3112 -332Q3093 -355 3060 -355Q3033 -355 3013 -347Q2993 -339 2974 -324Q2970 -321 2968 -316Q2966 -310 2966 -304V-66Q2966 -46 2978 -40Q2989 -33 3004 -29Q3025 -22 3025 -10Q3025 -4 3020 -0Q3015 3 3007 3Q2987 3 2972 2Q2957 0 2943 -1Q2929 -2 2911 -2Q2894 -2 2879 -1Q2864 0 2848 2Q2832 3 2812 3ZM3535 14Q3480 14 3438 -14Q3396 -42 3372 -92Q3348 -141 3348 -204Q3348 -265 3376 -316Q3405 -366 3453 -396Q3501 -426 3558 -426Q3600 -426 3633 -408Q3666 -391 3686 -360Q3705 -330 3705 -292Q3705 -256 3674 -256H3471Q3457 -256 3450 -248Q3444 -241 3444 -221Q3444 -179 3462 -145Q3481 -111 3512 -91Q3543 -71 3583 -71Q3612 -71 3636 -82Q3661 -94 3683 -114Q3687 -117 3690 -120Q3693 -122 3696 -122Q3706 -122 3706 -110Q3706 -96 3694 -76Q3682 -53 3660 -32Q3637 -11 3605 2Q3573 14 3535 14ZM3471 -295H3542Q3568 -295 3581 -296Q3594 -297 3606 -300Q3611 -301 3613 -308Q3615 -316 3615 -326Q3615 -353 3594 -372Q3574 -390 3544 -390Q3523 -390 3503 -378Q3483 -365 3470 -346Q3457 -327 3458 -307Q3458 -295 3471 -295Z";
const WORD_BOX = { x: 34, y: -706, w: 3672, h: 720 };
const svg = (vb, body, w, h) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb + '"' + (w ? ' width="' + w + '" height="' + h + '"' : "") + ">" + body + "</svg>";

// Mark centred in a square of side s, the molecule spanning `frac` of the side.
function markIn(s, frac, line, dot) {
  const k = (s * frac) / 40, cx = 24, cy = 24.5;
  return '<g transform="translate(' + (s / 2 - cx * k) + " " + (s / 2 - cy * k) + ") scale(" + k + ')">' + mark(line, dot) + "</g>";
}
// Horizontal lockup: mark + wordmark, height = cap-ish height h of the wordmark box.
function lockup(color, line, dot) {
  const mh = 33, wh = 18.5, gap = 9.5, ww = (wh * WORD_BOX.w) / WORD_BOX.h;
  const W = 44 + gap + ww, H = mh;
  return svg("0 0 " + W.toFixed(1) + " " + H, '<g transform="translate(-2 -8)">' + mark(line, dot) + "</g>" +
    '<g transform="translate(' + (44 + gap) + " " + ((H - wh) / 2 + 1) + ") scale(" + wh / WORD_BOX.h + ") translate(" + -WORD_BOX.x + " " + -WORD_BOX.y + ')"><path fill="' + color + '" d="' + WORD + '"/></g>');
}

const BG_LIGHT = "radial-gradient(circle at 80% 12%, #ffe8a8 0, rgba(255,232,168,0) 48%), radial-gradient(circle at 0% 100%, #e3efff 0, rgba(227,239,255,0) 52%), #fdf8ec";
const BG_DARK = "radial-gradient(circle at 80% 12%, #23467f 0, rgba(35,70,127,0) 50%), " + NAVY;
const TAGLINE = "Where great minds meet.";
const SUBLINE = "The social network for the global academic community.";

function splashHTML(w, h, dark) {
  const u = Math.min(w, h) / 1000;
  return '<body style="margin:0;width:' + w + "px;height:" + h + "px;background:" + (dark ? BG_DARK : BG_LIGHT) + ';display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Inter,\'Segoe UI\',system-ui,sans-serif">' +
    svg("2 8 44 33", mark(dark ? "#ffffff" : BLUE, SUN), 150 * u, 112 * u) +
    '<div style="margin-top:' + 44 * u + 'px">' + svg(WORD_BOX.x + " " + WORD_BOX.y + " " + WORD_BOX.w + " " + WORD_BOX.h, '<path fill="' + (dark ? "#ffffff" : INK) + '" d="' + WORD + '"/>', 300 * u, (300 * u * WORD_BOX.h) / WORD_BOX.w) + "</div>" +
    '<div style="margin-top:' + 26 * u + "px;font-size:" + 26 * u + "px;letter-spacing:.01em;color:" + (dark ? "#b9c6dc" : "#5c6a80") + '">' + TAGLINE + "</div></body>";
}

function pngSize(file) { const b = fs.readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
function walk(dir, name, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, name, out); else if (name.test(e.name)) out.push(p);
  }
  return out;
}

(async () => {
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const fontCss = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=block">';
  async function shot(file, w, h, html, transparent) {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent("<!doctype html><html><head>" + fontCss + "<style>*{box-sizing:border-box}svg{display:block}</style></head>" + html + "</html>", { waitUntil: "networkidle" }).catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    let buf = await page.screenshot({ omitBackground: !!transparent, clip: { x: 0, y: 0, width: w, height: h } });
    if (file.endsWith(".webp")) {
      buf = Buffer.from(await page.evaluate(async (b64) => {
        const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; c.getContext("2d").drawImage(img, 0, 0);
        return c.toDataURL("image/webp", 0.92).split(",")[1];
      }, buf.toString("base64")), "base64");
    }
    fs.writeFileSync(file, buf);
    console.log("wrote", path.relative(ROOT, file), w + "x" + h);
  }
  const body = (bg, inner, w, h) => '<body style="margin:0;width:' + w + "px;height:" + h + "px;background:" + bg + '">' + inner + "</body>";
  const iconTile = (s, frac, radius) => body(BG_LIGHT, '<div style="width:' + s + "px;height:" + s + "px;border-radius:" + radius + ';overflow:hidden;background:' + BG_LIGHT + '">' + svg("0 0 " + s + " " + s, markIn(s, frac, BLUE, SUN), s, s) + "</div>", s, s);

  // Vector files.
  const w = (f, s) => { fs.writeFileSync(path.join(ROOT, f), s + "\n"); console.log("wrote", f); };
  w("assets/icon.svg", svg("0 0 48 48", '<rect width="48" height="48" rx="10.5" fill="' + CREAM + '"/>' + markIn(48, 0.86, BLUE, SUN)));
  w("assets/logo.svg", lockup(INK, BLUE, SUN));
  w("assets/logo-white.svg", lockup("#ffffff", "#ffffff", SUN));
  w("assets/logo-mark.svg", svg("2 8 44 33", mark(BLUE, SUN)));

  // Web: Apple touch icon and the social share card.
  await shot(path.join(ROOT, "assets/apple-touch-icon.png"), 180, 180, iconTile(180, 0.66, "0"));
  await shot(path.join(ROOT, "assets/og-image.png"), 1200, 630, '<body style="margin:0;width:1200px;height:630px;background:' + BG_LIGHT + ';display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Inter,system-ui,sans-serif">' +
    '<div style="width:620px">' + lockup(INK, BLUE, SUN).replace("<svg ", '<svg width="620" ') + "</div>" +
    '<div style="margin-top:38px;font-size:36px;font-weight:600;color:#16213a">' + TAGLINE + "</div>" +
    '<div style="margin-top:12px;font-size:22px;color:#6b7890">' + SUBLINE + '</div></body>');

  // App sources (resources/) used by @capacitor/assets, and the PWA-style icon set.
  await shot(path.join(ROOT, "resources/icon-only.png"), 1024, 1024, iconTile(1024, 0.62, "0"));
  await shot(path.join(ROOT, "resources/icon-background.png"), 1024, 1024, body(BG_LIGHT, "", 1024, 1024));
  await shot(path.join(ROOT, "resources/icon-foreground.png"), 1024, 1024, body("transparent", svg("0 0 1024 1024", markIn(1024, 0.5, BLUE, SUN), 1024, 1024), 1024, 1024), true);
  await shot(path.join(ROOT, "resources/splash.png"), 2732, 2732, splashHTML(2732, 2732, false));
  await shot(path.join(ROOT, "resources/splash-dark.png"), 2732, 2732, splashHTML(2732, 2732, true));
  for (const s of [48, 72, 96, 128, 192, 256, 512]) await shot(path.join(ROOT, "icons/icon-" + s + ".webp"), s, s, iconTile(s, 0.62, "0"));

  // iOS.
  const ios = path.join(ROOT, "ios/App/App/Assets.xcassets");
  await shot(path.join(ios, "AppIcon.appiconset/AppIcon-512@2x.png"), 1024, 1024, iconTile(1024, 0.62, "0"));
  for (const f of walk(path.join(ios, "Splash.imageset"), /\.png$/)) { const [sw, sh] = pngSize(f); await shot(f, sw, sh, splashHTML(sw, sh, /dark/.test(f))); }

  // Android launcher icons and splash screens, at the sizes already in the project.
  const res = path.join(ROOT, "android/app/src/main/res");
  for (const f of walk(res, /^ic_launcher.*\.png$/)) {
    const [s] = pngSize(f), n = path.basename(f);
    if (n === "ic_launcher_foreground.png") await shot(f, s, s, body("transparent", svg("0 0 " + s + " " + s, markIn(s, 0.5, BLUE, SUN), s, s), s, s), true);
    else if (n === "ic_launcher_background.png") await shot(f, s, s, body(BG_LIGHT, "", s, s));
    else await shot(f, s, s, iconTile(s, 0.6, n === "ic_launcher_round.png" ? "50%" : "18%").replace("background:" + BG_LIGHT + '">', 'background:transparent">'), true);
  }
  for (const f of walk(res, /^splash\.png$/)) { const [sw, sh] = pngSize(f); await shot(f, sw, sh, splashHTML(sw, sh, /night/.test(f))); }
  await browser.close();
})();
