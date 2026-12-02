/* Confeine core: state, API client, live updates, formatting, covers. */
(function () {
  "use strict";
  var CN = (window.CN = {});

  /* ---------- language ---------- */
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  CN.store = store;
  // Brand: the caffeine-molecule mark and the "Confeine" wordmark (EB Garamond SemiBold, outlined so it
  // looks the same on every system). Source of truth for the image files is scripts/brand_assets.js.
  CN.brandMark = '<svg class="brand-mark" viewBox="2 8 44 33" aria-hidden="true"><g fill="none" stroke="var(--blue)" stroke-width="4.6" stroke-linejoin="round">' +
    '<path d="M15.5 15 25.03 20.5 25.03 31.5 15.5 37 5.97 31.5 5.97 20.5Z"/><path d="M25.03 20.5 35.49 17.1 41.96 26 35.49 34.9 25.03 31.5"/></g>' +
    '<circle cx="15.5" cy="15" r="5.4" fill="var(--sun)"/></svg>';
  CN.brandWord = '<svg class="brand-word" viewBox="34 -706 3672 720" aria-hidden="true"><path fill="currentColor" d="M405 14Q330 14 263 -10Q196 -33 144 -77Q93 -121 64 -182Q34 -244 34 -319Q34 -389 63 -451Q92 -513 145 -561Q198 -609 272 -636Q345 -664 433 -664Q467 -664 498 -660Q528 -655 557 -648Q586 -642 614 -632Q625 -628 632 -621Q638 -614 639 -602Q643 -572 645 -542Q647 -513 647 -484Q648 -474 640 -470Q632 -465 623 -468Q614 -472 610 -483Q602 -511 592 -536Q581 -560 560 -577Q537 -596 502 -608Q467 -619 420 -619Q366 -619 322 -597Q278 -575 246 -536Q215 -497 198 -448Q181 -399 181 -345Q181 -281 196 -224Q212 -167 244 -124Q275 -80 320 -56Q365 -31 423 -31Q497 -31 543 -63Q589 -95 621 -158Q629 -174 643 -174Q657 -173 657 -157Q657 -145 654 -127Q651 -109 646 -88Q640 -68 633 -48Q629 -36 623 -30Q617 -24 605 -19Q567 -3 516 6Q464 14 405 14ZM945 14Q886 14 839 -12Q792 -39 764 -86Q736 -133 736 -192Q736 -238 754 -280Q772 -322 803 -355Q834 -388 876 -408Q918 -427 966 -427Q1027 -427 1076 -398Q1124 -370 1153 -323Q1182 -276 1182 -220Q1182 -158 1156 -104Q1129 -51 1076 -18Q1024 14 945 14ZM965 -25Q990 -25 1010 -35Q1029 -45 1041 -66Q1053 -87 1058 -122Q1062 -156 1062 -196Q1062 -249 1048 -292Q1034 -335 1009 -361Q984 -387 950 -387Q931 -387 916 -380Q900 -374 887 -359Q869 -338 862 -302Q856 -265 856 -217Q856 -169 870 -125Q885 -81 910 -53Q934 -25 965 -25ZM1251 3Q1243 3 1237 -0Q1231 -4 1231 -10Q1231 -18 1238 -22Q1244 -26 1254 -29Q1269 -33 1282 -40Q1294 -47 1294 -67V-291Q1294 -314 1288 -330Q1281 -347 1260 -352Q1256 -354 1253 -358Q1250 -361 1250 -369Q1250 -382 1259 -384Q1294 -392 1328 -406Q1363 -419 1389 -434Q1393 -436 1397 -439Q1401 -442 1405 -442Q1410 -442 1412 -438Q1413 -435 1413 -431Q1413 -424 1410 -405Q1408 -386 1408 -372Q1408 -368 1408 -364Q1409 -359 1410 -358Q1444 -390 1480 -408Q1517 -426 1563 -426Q1614 -426 1648 -387Q1683 -348 1683 -284V-66Q1683 -46 1695 -40Q1707 -34 1722 -29Q1730 -26 1737 -22Q1744 -17 1744 -9Q1744 -3 1738 0Q1731 3 1725 3Q1705 3 1690 2Q1675 0 1660 -1Q1646 -2 1628 -2Q1611 -2 1596 -1Q1581 0 1566 2Q1550 3 1530 3Q1525 3 1519 0Q1513 -3 1513 -9Q1513 -17 1519 -22Q1525 -26 1533 -29Q1548 -34 1560 -40Q1571 -46 1571 -66V-269Q1571 -309 1552 -332Q1532 -355 1499 -355Q1472 -355 1452 -347Q1432 -339 1413 -324Q1409 -321 1407 -316Q1405 -310 1405 -304V-66Q1405 -46 1416 -40Q1428 -33 1443 -29Q1464 -22 1464 -10Q1464 -4 1459 -0Q1454 3 1446 3Q1426 3 1411 2Q1396 0 1382 -1Q1368 -2 1350 -2Q1333 -2 1318 -1Q1303 0 1287 2Q1271 3 1251 3ZM1804 3Q1796 3 1790 -0Q1784 -4 1784 -10Q1784 -18 1790 -22Q1795 -26 1804 -28Q1830 -36 1838 -44Q1847 -52 1847 -70V-353Q1837 -353 1824 -354Q1811 -354 1795 -355Q1790 -356 1786 -365Q1781 -374 1781 -381Q1781 -384 1784 -386Q1787 -388 1789 -389Q1804 -396 1818 -402Q1831 -408 1847 -415Q1849 -498 1874 -554Q1898 -610 1935 -644Q1972 -677 2014 -692Q2055 -706 2091 -706Q2155 -706 2184 -688Q2214 -669 2214 -634Q2214 -612 2204 -600Q2194 -587 2177 -587Q2168 -587 2160 -594Q2151 -602 2141 -614Q2125 -630 2104 -646Q2082 -662 2049 -662Q2007 -662 1982 -625Q1958 -588 1958 -510V-425Q1958 -418 1962 -416Q1966 -413 1972 -413H2089Q2096 -413 2100 -408Q2104 -404 2104 -398Q2104 -390 2102 -380Q2100 -371 2096 -365Q2092 -357 2088 -357H1988Q1970 -357 1964 -352Q1958 -348 1958 -337V-81Q1958 -57 1970 -46Q1982 -36 2023 -29Q2044 -25 2044 -11Q2044 -5 2039 -1Q2034 3 2026 3Q1996 3 1963 0Q1930 -2 1904 -2Q1887 -2 1872 -1Q1857 0 1840 2Q1824 3 1804 3ZM2295 14Q2240 14 2198 -14Q2156 -42 2132 -92Q2108 -141 2108 -204Q2108 -265 2136 -316Q2165 -366 2213 -396Q2261 -426 2318 -426Q2360 -426 2393 -408Q2426 -391 2446 -360Q2465 -330 2465 -292Q2465 -256 2434 -256H2231Q2217 -256 2210 -248Q2204 -241 2204 -221Q2204 -179 2222 -145Q2241 -111 2272 -91Q2303 -71 2343 -71Q2372 -71 2396 -82Q2421 -94 2443 -114Q2447 -117 2450 -120Q2453 -122 2456 -122Q2466 -122 2466 -110Q2466 -96 2454 -76Q2442 -53 2420 -32Q2397 -11 2365 2Q2333 14 2295 14ZM2231 -295H2302Q2328 -295 2341 -296Q2354 -297 2366 -300Q2371 -301 2373 -308Q2375 -316 2375 -326Q2375 -353 2354 -372Q2334 -390 2304 -390Q2283 -390 2263 -378Q2243 -365 2230 -346Q2217 -327 2218 -307Q2218 -295 2231 -295ZM2531 3Q2523 3 2518 -0Q2513 -4 2513 -10Q2513 -18 2519 -22Q2525 -26 2533 -28Q2557 -34 2568 -41Q2578 -48 2578 -65V-282Q2578 -314 2568 -330Q2558 -346 2534 -350Q2529 -351 2526 -356Q2523 -360 2523 -366Q2523 -380 2534 -381Q2582 -391 2618 -408Q2653 -426 2672 -436Q2686 -443 2690 -443Q2701 -443 2701 -433Q2700 -419 2697 -394Q2694 -370 2692 -342Q2689 -315 2689 -291V-66Q2689 -51 2700 -43Q2711 -35 2735 -28Q2743 -25 2749 -22Q2755 -18 2755 -10Q2755 2 2738 2Q2719 2 2702 1Q2684 0 2668 -1Q2651 -2 2633 -2Q2616 -2 2600 -1Q2584 0 2568 2Q2551 3 2531 3ZM2631 -501Q2602 -501 2582 -521Q2562 -541 2562 -569Q2562 -600 2582 -620Q2602 -640 2631 -640Q2661 -640 2681 -620Q2701 -600 2701 -569Q2701 -541 2681 -521Q2661 -501 2631 -501ZM2812 3Q2804 3 2798 -0Q2792 -4 2792 -10Q2792 -18 2798 -22Q2805 -26 2815 -29Q2830 -33 2842 -40Q2855 -47 2855 -67V-291Q2855 -314 2848 -330Q2842 -347 2821 -352Q2817 -354 2814 -358Q2811 -361 2811 -369Q2811 -382 2820 -384Q2855 -392 2890 -406Q2924 -419 2950 -434Q2954 -436 2958 -439Q2962 -442 2966 -442Q2971 -442 2972 -438Q2974 -435 2974 -431Q2974 -424 2972 -405Q2969 -386 2969 -372Q2969 -368 2970 -364Q2970 -359 2971 -358Q3005 -390 3042 -408Q3078 -426 3124 -426Q3175 -426 3210 -387Q3244 -348 3244 -284V-66Q3244 -46 3256 -40Q3268 -34 3283 -29Q3291 -26 3298 -22Q3305 -17 3305 -9Q3305 -3 3298 0Q3292 3 3286 3Q3266 3 3251 2Q3236 0 3222 -1Q3207 -2 3189 -2Q3172 -2 3157 -1Q3142 0 3126 2Q3111 3 3091 3Q3086 3 3080 0Q3074 -3 3074 -9Q3074 -17 3080 -22Q3086 -26 3094 -29Q3109 -34 3120 -40Q3132 -46 3132 -66V-269Q3132 -309 3112 -332Q3093 -355 3060 -355Q3033 -355 3013 -347Q2993 -339 2974 -324Q2970 -321 2968 -316Q2966 -310 2966 -304V-66Q2966 -46 2978 -40Q2989 -33 3004 -29Q3025 -22 3025 -10Q3025 -4 3020 -0Q3015 3 3007 3Q2987 3 2972 2Q2957 0 2943 -1Q2929 -2 2911 -2Q2894 -2 2879 -1Q2864 0 2848 2Q2832 3 2812 3ZM3535 14Q3480 14 3438 -14Q3396 -42 3372 -92Q3348 -141 3348 -204Q3348 -265 3376 -316Q3405 -366 3453 -396Q3501 -426 3558 -426Q3600 -426 3633 -408Q3666 -391 3686 -360Q3705 -330 3705 -292Q3705 -256 3674 -256H3471Q3457 -256 3450 -248Q3444 -241 3444 -221Q3444 -179 3462 -145Q3481 -111 3512 -91Q3543 -71 3583 -71Q3612 -71 3636 -82Q3661 -94 3683 -114Q3687 -117 3690 -120Q3693 -122 3696 -122Q3706 -122 3706 -110Q3706 -96 3694 -76Q3682 -53 3660 -32Q3637 -11 3605 2Q3573 14 3535 14ZM3471 -295H3542Q3568 -295 3581 -296Q3594 -297 3606 -300Q3611 -301 3613 -308Q3615 -316 3615 -326Q3615 -353 3594 -372Q3574 -390 3544 -390Q3523 -390 3503 -378Q3483 -365 3470 -346Q3457 -327 3458 -307Q3458 -295 3471 -295Z"/></svg>';
  /* Interface languages. Strings are written in the code as L("中文", "English"); every other language is a
     catalogue in assets/i18n/<code>.json keyed by the English text (see scripts/i18n.js), loaded on demand.
     A string missing from a catalogue falls back to English (Traditional Chinese falls back to Simplified).
     CN.ui is the chosen language; CN.lang stays "zh" or "en" (the base used for bilingual data and formats). */
  CN.LANGS = [
    { code: "en", name: "English", en: "English" },
    { code: "zh", name: "简体中文", en: "Chinese (Simplified)", tag: "zh-CN" },
    { code: "zh-Hant", name: "繁體中文", en: "Chinese (Traditional)", tag: "zh-Hant" },
    { code: "es", name: "Español", en: "Spanish" },
    { code: "fr", name: "Français", en: "French" },
    { code: "de", name: "Deutsch", en: "German" },
    { code: "pt", name: "Português", en: "Portuguese" },
    { code: "it", name: "Italiano", en: "Italian" },
    { code: "ru", name: "Русский", en: "Russian" },
    { code: "tr", name: "Türkçe", en: "Turkish" },
    { code: "ar", name: "العربية", en: "Arabic", rtl: true },
    { code: "ja", name: "日本語", en: "Japanese" },
    { code: "ko", name: "한국어", en: "Korean" },
    { code: "ms", name: "Bahasa Melayu", en: "Malay" },
    { code: "id", name: "Bahasa Indonesia", en: "Indonesian" },
    { code: "vi", name: "Tiếng Việt", en: "Vietnamese" },
    { code: "th", name: "ไทย", en: "Thai", intl: "th-TH-u-ca-gregory" },
  ];
  CN.I18N = {}; // code -> { "English text": "translation" }
  // Catalogues sit next to this script (works on /conferences/… pages and inside the app).
  var I18N_BASE = (function () {
    var src = document.currentScript && document.currentScript.src;
    return src ? src.replace(/core\.js(\?.*)?$/, "i18n/") : "assets/i18n/";
  })();
  function langInfo(code) { return CN.LANGS.find(function (x) { return x.code === code; }); }
  // "zh-TW" → "zh-Hant", "pt-BR" → "pt", "nb" → null.
  CN.matchLang = function (tag) {
    tag = String(tag || "").trim();
    if (!tag) return null;
    if (langInfo(tag)) return tag;
    var t = tag.toLowerCase();
    if (/^zh[-_](hant|tw|hk|mo)/.test(t)) return "zh-Hant";
    var base = t.split(/[-_]/)[0];
    if (base === "zh") return "zh";
    if (base === "in") base = "id"; // old code for Indonesian
    return langInfo(base) ? base : null;
  };
  function pickLang() {
    var q = null;
    try { q = new URLSearchParams(location.search).get("lang"); } catch (e) { /* ignore */ }
    var chosen = CN.matchLang(q) || CN.matchLang(store("confeine.lang"));
    if (chosen) return chosen;
    var prefs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (var i = 0; i < prefs.length; i++) { var m = CN.matchLang(prefs[i]); if (m) return m; }
    return "en";
  }
  function applyLang(code) {
    var info = langInfo(code) || CN.LANGS[0];
    CN.ui = info.code;
    CN.lang = info.code.indexOf("zh") === 0 ? "zh" : "en";
    CN.locale = info.intl || info.tag || info.code; // Intl locale (Thai dates use the Gregorian year, as conferences do)
    CN.rtl = !!info.rtl;
    // Languages other than English and Chinese format dates and names through Intl.
    CN.intl = CN.lang === "en" && CN.ui !== "en";
    document.documentElement.lang = info.tag || info.code;
    document.documentElement.dir = CN.rtl ? "rtl" : "ltr";
  }
  applyLang(pickLang());
  if (/[?&]lang=/.test(location.search)) store("confeine.lang", CN.ui); // a shared ?lang= link sets the language
  CN.langInfo = function (code) { return langInfo(code || CN.ui); };
  // Load the catalogue for a language (no-op for English and Simplified Chinese).
  CN.loadLang = function (code) {
    if (code === "en" || code === "zh" || CN.I18N[code]) return Promise.resolve();
    return fetch(I18N_BASE + code + ".json").then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (t) { CN.I18N[code] = t.strings || {}; }).catch(function () { /* English fallback */ });
  };
  CN.setLang = function (code) {
    return CN.loadLang(code).then(function () { applyLang(code); store("confeine.lang", CN.ui); });
  };
  function fill(s, vars) {
    return vars ? String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }) : s;
  }
  // L("中文", "English") picks the string for the current language. Optional vars fill {placeholders}:
  // L("还剩 {n} 天", "{n} days left", { n: 3 }).
  CN.L = function (zh, en, vars) {
    if (CN.ui === "zh") return fill(zh, vars);
    if (CN.ui === "en") return fill(en, vars);
    var t = CN.I18N[CN.ui];
    var hit = t && t[en];
    return fill(hit != null ? hit : CN.ui === "zh-Hant" ? zh : en, vars);
  };
  // Counted phrases: Lp(n, "{n} 天", "{n} day", "{n} days").
  CN.Lp = function (n, zh, one, other) { return CN.L(zh, n === 1 ? one : other, { n: CN.ui === "en" || CN.ui === "zh" ? n : CN.fmtNum(n) }); };
  // A translated word with no Chinese source text (data such as field names, continents).
  CN.T = function (en) { var t = CN.I18N[CN.ui]; return (t && t[en]) || en; };
  // Locale for Intl date formats (English pages use day-month order).
  CN.dateLocale = function () { return CN.ui === "en" ? "en-GB" : CN.ui === "zh" ? "zh-CN" : CN.locale; };
  CN.fmtNum = function (n) { try { return new Intl.NumberFormat(CN.locale).format(n); } catch (e) { return String(n); } };
  var L = CN.L;

  /* ---------- small helpers ---------- */
  CN.$ = function (sel, root) { return (root || document).querySelector(sel); };
  CN.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  CN.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var esc = CN.esc;
  CN.safeUrl = function (u) { return /^https?:\/\//i.test(u || "") ? u : null; };
  CN.pad = function (n) { return (n < 10 ? "0" : "") + n; };
  CN.localDateStr = function (d) { return d.getFullYear() + "-" + CN.pad(d.getMonth() + 1) + "-" + CN.pad(d.getDate()); };
  CN.parseDay = function (s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); };
  CN.dayDiff = function (a, b) { return Math.round((CN.parseDay(b) - CN.parseDay(a)) / 864e5); };
  CN.hash = function (s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  CN.MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ---------- prose: plain text written by organizers, laid out for reading ----------
     Organizers paste plain text. Without asking them for any markup, we recognize the shapes such text
     usually has and lay them out: blank lines separate paragraphs; a quoted theme becomes a callout;
     "Keynote speakers: A (Univ), B (Univ) and C (Univ)" becomes a heading with a list of people;
     "…five tracks: X; Y; and Z." becomes a sentence with a list; "Chair: A. Secretary: B." becomes a
     short list of roles; lines starting with "-", "•" or "1." are a list; a short line ending in ":" is a heading.
     Returns { theme, blocks: [html…] } so callers can show part of it on small screens. */
  var BULLET = /^\s*(?:[-•*·–—]|\d{1,2}[.)、]|[（(]\d{1,2}[)）])\s+/;
  var LABEL = /^([A-Z一-鿿][^:：.。,，;；"“”()（）\n]{1,40}?)\s*[:：]\s*([\s\S]+)$/;
  function cleanItem(s) { return s.trim().replace(/^(?:and|or|以及|及|和)\s*/i, "").replace(/[.。;；,，]+$/, "").trim(); }
  function personOf(s) {
    var m = /^(.+?)\s*[(（]([^()（）]+)[)）]$/.exec(s);
    return m ? { name: m[1].trim(), aff: m[2].trim() } : null;
  }
  // "A (X), B (Y) and C (Z)" or "A；B；C" → items, or null when the text is a sentence rather than a list.
  function listItems(s) {
    var body = s.trim().replace(/[.。]$/, "");
    var parts = null;
    if (/[;；]/.test(body)) parts = body.split(/\s*[;；]\s*/);
    else if ((body.match(/[)）]/g) || []).length >= 2) parts = body.split(/(?<=[)）])\s*(?:,\s*(?:and\s+)?|\s+and\s+|，\s*|、\s*|\s*及\s*|\s*和\s*)/);
    else if (/、/.test(body) && !/[,，]/.test(body)) parts = body.split("、");
    if (!parts) return null;
    parts = parts.map(cleanItem).filter(Boolean);
    if (parts.length < 2 || parts.some(function (p) { return p.length > 160; })) return null;
    return parts;
  }
  function listHtml(items, numbered) {
    var people = items.map(personOf);
    if (people.every(Boolean)) {
      return '<ul class="prose-people">' + people.map(function (p) { return "<li><b>" + esc(p.name) + "</b><span>" + esc(p.aff) + "</span></li>"; }).join("") + "</ul>";
    }
    var tag = numbered ? "ol" : "ul";
    return "<" + tag + ' class="prose-list' + (items.length >= 4 && items.every(function (x) { return x.length <= 60; }) ? " two" : "") + '">' +
      items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</" + tag + ">";
  }
  function para(s) { return "<p>" + esc(s.trim()).replace(/\n/g, "<br>") + "</p>"; }
  CN.prose = function (text) {
    var theme = null, blocks = [];
    var raw = String(text || "").replace(/\r\n?/g, "\n").trim();
    if (!raw) return { theme: null, blocks: [] };
    // The conference theme, quoted in the first paragraphs, is lifted into a callout.
    var tm = /(?:^|(?<=[.。]\s*))[^.。\n]*?\btheme\b[^.。\n"“]*?(?:is|was|:)\s*["“]([^"”\n]{6,200})["”][.。]?[ \t]*/i.exec(raw) ||
      /(?:^|(?<=[.。]\s*))[^.。\n]*?主题[^。\n“「"]*?(?:为|是|：|:)\s*[“「"]([^”」"\n]{4,200})[”」"][。.]?[ \t]*/.exec(raw);
    if (tm && tm.index < 1200) { theme = tm[1].trim(); raw = (raw.slice(0, tm.index) + raw.slice(tm.index + tm[0].length)).replace(/[ \t]+\n/g, "\n").trim(); }
    raw.split(/\n\s*\n/).forEach(function (blk) {
      blk = blk.trim(); if (!blk) return;
      var lines = blk.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      // A heading line on its own: short, no full stop, ends with a colon or starts with "#".
      if (lines.length === 1 && /^#{1,4}\s+\S/.test(lines[0])) { blocks.push("<h3>" + esc(lines[0].replace(/^#+\s*/, "").replace(/[:：]$/, "")) + "</h3>"); return; }
      if (lines.length === 1 && lines[0].length <= 60 && /[:：]$/.test(lines[0]) && !/[.。]\s/.test(lines[0])) { blocks.push("<h3>" + esc(lines[0].replace(/[:：]$/, "")) + "</h3>"); return; }
      // Bulleted lines, with an optional heading or lead-in line first.
      var bullets = lines.filter(function (l) { return BULLET.test(l); });
      if (bullets.length >= 2 && (bullets.length === lines.length || (bullets.length === lines.length - 1 && !BULLET.test(lines[0])))) {
        var head = bullets.length === lines.length ? "" : lines[0];
        var numbered = /^\s*(?:\d|[（(]\d)/.test(bullets[0]);
        var out = head ? (head.length <= 60 && /[:：]$/.test(head) ? "<h3>" + esc(head.replace(/[:：]$/, "")) + "</h3>" : para(head)) : "";
        blocks.push(out + listHtml(bullets.map(function (l) { return l.replace(BULLET, "").trim(); }), numbered)); return;
      }
      var one = lines.join(" ");
      // Several "Role: Name." statements in one paragraph.
      var roleRe = /(?:^|[.。;；]\s*)([A-Z一-鿿][A-Za-z一-鿿'’&\- ]{1,40}?)\s*[:：]\s*/g, roles = [], m;
      while ((m = roleRe.exec(one))) roles.push({ label: m[1].trim(), at: m.index + m[0].length, from: m.index });
      if (roles.length >= 2 && roles[0].from === 0) {
        var vals = roles.map(function (r, i) { return cleanItem(one.slice(r.at, i + 1 < roles.length ? roles[i + 1].from + 1 : one.length)); });
        if (vals.every(function (v) { return v && v.length <= 120 && !/[:：]/.test(v); })) {
          blocks.push('<dl class="prose-roles">' + roles.map(function (r, i) { return "<div><dt>" + esc(r.label) + "</dt><dd>" + esc(vals[i]) + "</dd></div>"; }).join("") + "</dl>");
          return;
        }
      }
      // "Label: a list" → heading + list; "Label: a sentence" → heading + paragraph.
      var lm = LABEL.exec(one);
      var items = lm && lm[1].split(/\s+/).length <= 6 ? listItems(lm[2]) : null;
      if (lm && lm[1].split(/\s+/).length <= 6 && (items || !/^[a-z]/.test(lm[2]))) {
        blocks.push("<h3>" + esc(lm[1]) + "</h3>" + (items ? listHtml(items) : para(lm[2])));
        return;
      }
      // "…in five tracks: A; B; and C." → the sentence, then the list.
      var im = /^([\s\S]{20,}?)[:：]\s*([^:：]+)$/.exec(one), li = im && /[;；]/.test(im[2]) ? listItems(im[2]) : null;
      if (li && li.length >= 3) { blocks.push(para(im[1] + (/[一-鿿]$/.test(im[1]) ? "：" : ":")) + listHtml(li)); return; }
      blocks.push(para(blk));
    });
    return { theme: theme, blocks: blocks };
  };

  // Intl date text in the interface language: CN.dfmt(date, { month: "short", day: "numeric" }).
  CN.dfmt = function (d, opts) {
    try { return new Intl.DateTimeFormat(CN.locale, opts).format(d); } catch (e) { return d.toDateString(); }
  };
  // Day-level dates used across pages. style: "ymd" (5 Mar 2026), "md" (Mar 5), "mon" (Mar). utc reads the UTC date.
  CN.dateStr = function (d, style, utc) {
    var o = style === "mon" ? { month: "short" } : style === "md" ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" };
    if (utc) o.timeZone = "UTC";
    return CN.dfmt(d, o);
  };
  CN.monthName = function (y, m) { return CN.intl ? CN.dfmt(new Date(y, m - 1, 1), { year: "numeric", month: "long" }) : CN.lang === "zh" ? y + "年" + m + "月" : CN.MON[m - 1] + " " + y; };
  CN.monthShort = function (m) { return CN.intl ? CN.dfmt(new Date(2000, m - 1, 1), { month: "short" }) : CN.lang === "zh" ? m + "月" : CN.MON[m - 1]; };
  CN.fmtRange = function (c) {
    var s = CN.parseDay(c.start), e = CN.parseDay(c.end);
    if (CN.intl) {
      var f = { month: "short", day: "numeric" };
      if (c.start === c.end) return CN.dfmt(s, f);
      if (CN.ui === "ja" || CN.ui === "ko") return CN.dfmt(s, f) + "～" + CN.dfmt(e, f); // ICU writes 02/27～03/03; 2月27日～3月3日 reads better
      try { return new Intl.DateTimeFormat(CN.locale, f).formatRange(s, e); } catch (x) { return CN.dfmt(s, f) + "–" + CN.dfmt(e, f); }
    }
    var sm = s.getMonth() + 1, em = e.getMonth() + 1, sd = s.getDate(), ed = e.getDate();
    if (CN.lang === "zh") {
      if (c.start === c.end) return sm + "月" + sd + "日";
      return sm + "月" + sd + "–" + (em !== sm ? em + "月" : "") + ed + "日";
    }
    if (c.start === c.end) return CN.MON[sm - 1] + " " + sd;
    return CN.MON[sm - 1] + " " + sd + "–" + (em !== sm ? CN.MON[em - 1] + " " : "") + ed;
  };
  CN.fmtDateTime = function (ms) {
    var d = new Date(ms), hm = CN.pad(d.getHours()) + ":" + CN.pad(d.getMinutes());
    if (CN.intl) return CN.dfmt(d, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    return CN.lang === "zh" ? d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm
      : CN.MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear() + " " + hm;
  };
  CN.fmtTime = function (iso) {
    var d = new Date(iso), n = new Date();
    var hm = CN.pad(d.getHours()) + ":" + CN.pad(d.getMinutes());
    if (CN.localDateStr(d) === CN.localDateStr(n)) return hm;
    if (CN.intl) return CN.dfmt(d, { month: "short", day: "numeric" }) + " " + hm;
    return (CN.lang === "zh" ? (d.getMonth() + 1) + "月" + d.getDate() + "日 " : CN.MON[d.getMonth()] + " " + d.getDate() + " ") + hm;
  };
  CN.num = function (n) {
    n = n || 0;
    if (CN.intl) { try { return new Intl.NumberFormat(CN.locale, n >= 10000 ? { notation: "compact", maximumFractionDigits: n >= 100000 ? 0 : 1 } : {}).format(n); } catch (e) { /* fall through */ } }
    if (n >= 10000) return CN.lang === "zh" ? (n / 10000).toFixed(n >= 100000 ? 0 : 1) + "万" : (n / 1000).toFixed(n >= 100000 ? 0 : 1) + "k";
    return String(n);
  };

  /* ---------- data ---------- */
  CN.data = null;       // taxonomy and highlights from /api/meta (no conference list)
  CN.highlights = null;
  CN.byId = {};          // conferences seen so far (search pages, highlights, detail pages)
  CN.stats = { conferences: {}, scholars: 0 };
  CN.me = null;          // signed-in user
  CN.myAttendance = {};  // confId -> going | interested
  CN.unread = 0;
  // Things waiting for my answer: photo tags, friend requests (and relations to confirm), invitations.
  CN.pending = { tags: 0, friends: 0, invites: 0, deadlines: 0, forum: 0, meetings: 0 };
  CN.pendingTotal = function () { return (CN.pending.tags || 0) + (CN.pending.friends || 0) + (CN.pending.invites || 0) + (CN.pending.deadlines || 0) + (CN.pending.forum || 0) + (CN.pending.meetings || 0) + (CN.pending.collab || 0) + (CN.pending.consult || 0); };
  CN.blocked = {};       // userId -> true, people I blocked
  CN.config = { imageProxy: true, features: {} };
  // Site switches from /api/config. "enterprise" = organisation accounts and paid consultations (off until the data center opens them).
  CN.feature = function (name) { return !!(CN.config.features && CN.config.features[name]); };

  // Bilingual data ({ zh, en }): other languages use the catalogue, keyed by the English name.
  CN.name = function (o) {
    if (!o) return "";
    if (CN.ui === "en" || CN.ui === "zh") return o[CN.lang] || o.en;
    var t = CN.I18N[CN.ui], hit = t && o.en && t[o.en];
    return hit || (CN.ui === "zh-Hant" ? o.zh || o.en : o.en);
  };
  var regionNames = {};
  CN.countryName = function (code) {
    if (!code || !CN.data.countries[code]) return "";
    if (CN.ui !== "en" && CN.ui !== "zh") {
      try {
        var rn = regionNames[CN.locale] || (regionNames[CN.locale] = new Intl.DisplayNames([CN.locale], { type: "region" }));
        var n = rn.of(code);
        if (n && n !== code) return n;
      } catch (e) { /* older browsers: catalogue below */ }
    }
    return CN.name(CN.data.countries[code]);
  };
  CN.fieldName = function (field, sub) {
    var f = CN.data.fields.find(function (x) { return x.id === field; });
    var s = f && sub ? f.subs.find(function (x) { return x.id === sub; }) : null;
    return s ? CN.name(s) : f ? CN.name(f) : "";
  };

  CN.prepare = function () {
    var now = new Date();
    CN.nowMs = now.getTime();
    CN.today = CN.localDateStr(now);
    Object.keys(CN.byId).forEach(function (id) { CN.prepareConf(CN.byId[id]); });
  };
  CN.prepareConf = function (c) {
    if (!CN.today) { var now = new Date(); CN.nowMs = now.getTime(); CN.today = CN.localDateStr(now); }
    (function () {
      c._status = c.end < CN.today ? "past" : c.start > CN.today ? "upcoming" : "live";
      c._next = null; c._last = null;
      (c.deadlines || []).forEach(function (d) {
        var ms = Date.parse(d.utc);
        if (isNaN(ms)) return;
        if (ms >= CN.nowMs && (!c._next || ms < c._next.ms)) c._next = { ms: ms, type: d.type };
        if (!c._last || ms > c._last.ms) c._last = { ms: ms };
      });
      c._month = c.start.slice(0, 7);
    })();
    return c;
  };
  // Keep conferences we received so other pages can show them without asking again.
  CN.remember = function (list) {
    return (list || []).map(function (c) {
      var known = CN.byId[c.id];
      if (known && !c.deadlines && known.deadlines) c = Object.assign({}, known, c); // short cards keep earlier details
      if (c.stats) CN.stats.conferences[c.id] = c.stats;
      CN.byId[c.id] = CN.prepareConf(c);
      return CN.byId[c.id];
    });
  };
  CN.getConf = function (id) {
    if (CN.byId[id] && CN.byId[id].deadlines) return Promise.resolve(CN.byId[id]);
    return CN.api("GET", "/api/conf/" + encodeURIComponent(id)).then(function (c) { return CN.remember([c])[0]; });
  };

  /* ---------- running inside the mobile app ---------- */
  // The app build sets window.CONFEINE_APP = { api: "https://confeine.com" }. The website leaves it unset.
  CN.APP = !!window.CONFEINE_APP;
  CN.API = (window.CONFEINE_APP && window.CONFEINE_APP.api) || "";
  CN.PUBLIC_URL = CN.API || location.origin;
  // The website also answers real addresses for search engines (server/seo.js): /conferences/<id>,
  // /conferences/country/<name>, /deadlines … The page they open, as a hash route ("/c/<id>"), or "".
  CN.pathRoute = function () {
    if (CN.APP) return "";
    var p = location.pathname;
    if (p === "/" || p === "/index.html") return "";
    var m = /^\/conferences\/([^\/]+)\/?$/.exec(p);
    if (m && m[1] !== "country" && m[1] !== "field") return "/c/" + m[1];
    var meta = document.querySelector('meta[name="cn-route"]');
    return meta && meta.getAttribute("data-path") === p.replace(/\/+$/, "") ? meta.getAttribute("content") : "";
  };
  // The current page as a route ("/c/icml2026?tab=trip"), for "come back here after signing in" links.
  CN.here = function () { return location.hash.slice(1) || CN.pathRoute() || "/"; };
  CN.token = null; // app session token (the website uses an HttpOnly cookie instead)
  CN.plugin = function (name) {
    var C = window.Capacitor;
    if (!C) return null;
    return (C.Plugins && C.Plugins[name]) || (C.registerPlugin ? C.registerPlugin(name) : null);
  };
  CN.loadToken = function () {
    if (!CN.APP) return Promise.resolve();
    var prefs = CN.plugin("Preferences");
    var p = prefs ? prefs.get({ key: "confeine.token" }).then(function (r) { return r && r.value; }) : Promise.resolve(store("confeine.token"));
    return p.then(function (t) { CN.token = t || null; }).catch(function () {});
  };
  CN.setToken = function (t) {
    CN.token = t || null;
    var prefs = CN.plugin("Preferences");
    if (prefs) (t ? prefs.set({ key: "confeine.token", value: t }) : prefs.remove({ key: "confeine.token" })).catch(function () {});
    else store("confeine.token", t || "");
  };
  // Server files ("/uploads/…", "/img?…") live on the server, not inside the app.
  CN.asset = function (u) { return u && u.charAt(0) === "/" && CN.API ? CN.API + u : u; };

  /* ---------- API ---------- */
  CN.api = function (method, path, body, raw) {
    var opts = { method: method, headers: { "x-confeine": "1" }, credentials: CN.APP ? "omit" : "same-origin" };
    if (CN.APP) { opts.headers["x-confeine-client"] = "app"; if (CN.token) opts.headers.authorization = "Bearer " + CN.token; path = CN.API + path; }
    if (raw) { opts.body = raw; opts.headers["content-type"] = raw.type || "application/octet-stream"; }
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers["content-type"] = "application/json"; }
    return fetch(path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || "http_" + r.status); e.code = j.error; e.status = r.status; e.info = j; throw e; }
        if (CN.APP && j && j.token) CN.setToken(j.token);
        return j;
      });
    });
  };

  var ERRORS = {
    email_taken: ["该邮箱已注册，请直接登录", "This email address is already registered. Please sign in."],
    wrong_credentials: ["邮箱或密码错误", "Incorrect email or password"],
    weak_password: ["密码至少需要 8 位", "Passwords must contain at least 8 characters"],
    invalid_email: ["邮箱格式不正确", "Please enter a valid email address"],
    missing_feedback: ["请填写反馈内容", "Please write your message"],
    too_long_message: ["内容过长，请精简后再发送", "The message is too long. Please shorten it and try again."],
    missing_name: ["请填写姓名", "Please enter your name"],
    missing_consent: ["请勾选同意通过邮件联系", "Please confirm that we may contact you by email"],
    missing_message: ["请至少选择一项服务，或填写补充说明", "Please select at least one service or add a short description"],
    login_required: ["请先登录", "Please sign in first"],
    group_full: ["这个小组已经满员了", "This group is full"],
    not_an_image: ["只支持 JPG、PNG、WebP 或 GIF 图片", "Only JPG, PNG, WebP and GIF images are supported"],
    too_large: ["图片大小不能超过 6 MB", "Images must not exceed 6 MB"],
    invalid_scholar_url: ["请粘贴 Google Scholar 个人主页链接（scholar.google.com/citations?user=…）", "Please paste your Google Scholar profile link (scholar.google.com/citations?user=…)"],
    invalid_orcid: ["ORCID 格式应为 0000-0000-0000-0000", "ORCID iDs use the format 0000-0000-0000-0000"],
    invalid_homepage: ["主页链接须以 http:// 或 https:// 开头", "Homepage links must begin with http:// or https://"],
    orcid_not_found: ["ORCID 中未找到该编号，请核对后重试", "No ORCID record matches this iD. Please check the number."],
    lookup_unavailable: ["暂时无法读取相关资料，请手动填写", "These details cannot be retrieved at the moment. Please enter them manually."],
    invalid_url: ["链接须以 http:// 或 https:// 开头", "Links must begin with http:// or https://"],
    openalex_not_found: ["未找到该作者", "Author not found"],
    openalex_unavailable: ["学术数据库暂时无法连接，请稍后重试", "The publication database is currently unavailable. Please try again later."],
    too_many_requests: ["操作过于频繁，请稍后重试", "Too many requests. Please try again shortly."],
    forbidden: ["您没有访问权限", "You do not have permission to view this page"],
    unsupported_document: ["只支持 PDF、Word（.docx）、PowerPoint（.pptx）、图片或文本文件", "Only PDF, Word (.docx), PowerPoint (.pptx), image and text files are supported"],
    document_too_large: ["图片不能超过 5 MB", "Images must not exceed 5 MB"],
    nothing_to_read: ["请上传会议材料、填写官网或粘贴文字", "Please upload a document, give the website or paste some text"],
    unsupported_file: ["只支持 PDF、PowerPoint、Word 或图片文件", "Only PDF, PowerPoint, Word and image files are supported"],
    too_many_files: ["每个话题最多上传 10 个文件", "Each topic may include up to 10 files"],
    own_post: ["不能为自己的帖子点赞", "You cannot upvote your own post"],
    missing_title: ["请填写标题（至少 3 个字）", "Please enter a title (at least 3 characters)"],
    invalid_paper_url: ["论文链接须以 http:// 或 https:// 开头", "Paper links must begin with http:// or https://"],
    topic_not_found: ["该话题不存在或已被删除", "This topic does not exist or has been removed"],
    post_not_found: ["该帖子已被删除", "This post has been removed"],
    not_yours: ["仅发起人或报告人可执行此操作", "Only the topic author or the speaker can do this"],
    empty_message: ["内容不能为空", "Please enter some content"],
    terms_required: ["请阅读并同意用户协议和隐私政策", "Please read and accept the Terms of Use and Privacy Policy"],
    inappropriate: ["内容包含不当用语，请修改后提交", "This text contains language that is not permitted. Please revise it."],
    account_suspended: ["该账号因违反社区规范已被停用", "This account has been suspended for violating the community guidelines"],
    cannot_ban_admin: ["不能停用管理员账号", "Administrator accounts cannot be suspended"],
    blocked: ["由于存在拉黑关系，无法接受该邀请", "This invitation cannot be accepted because one of you has blocked the other"],
    invite_not_found: ["该邀请已失效", "This invitation has expired"],
    invite_answered: ["该邀请已回复", "This invitation has already been answered"],
    blocked_organizer: ["该主办方被列入掠夺性会议名单，无法收录", "This organizer appears on our predatory conference list and cannot be listed"],
    already_listed: ["该会议已收录", "This conference is already listed"],
    invalid_deadline: ["投稿时间线中的日期有误：日期须有效，且不晚于会议闭幕日", "A date in the submission timeline is not valid: it must be a real date no later than the closing day"],
    invalid_deadline_order: ["投稿开放日期须早于摘要或论文截止日期", "Submissions must open before the abstract or paper deadline"],
    invalid_contact_email: ["机构邮箱格式不正确", "Please enter a valid institutional email address"],
    missing_contact_email: ["请填写机构邮箱，以便核实主办方身份", "Please provide your institutional email so that we can verify your role"],
    missing_tz: ["该国家有多个时区，请选择日程所用的时区", "This country spans several time zones. Please choose the time zone of the programme."],
    too_many_talks: ["日程最多 1500 条", "The programme may contain up to 1,500 items"],
    invalid_cfp_link: ["征稿页面链接须以 http:// 或 https:// 开头", "Links must begin with http:// or https://"],
    invalid_reg_link: ["注册页面链接须以 http:// 或 https:// 开头", "Links must begin with http:// or https://"],
    already_reviewed: ["该提交已审核，无法修改", "This submission has already been reviewed and can no longer be changed"],
    already_submitted: ["该会议已有人提交，正在审核中", "This conference has already been submitted and is under review"],
    invalid_dates: ["日期有误：请填写今天之后、三年以内的日期，且结束日期不早于开始日期", "Invalid dates: they must fall within the next three years, and the end date may not precede the start date"],
    missing_link: ["请填写会议官网", "Please enter the official website"],
    invalid_link: ["官网链接须以 http:// 或 https:// 开头", "Website links must begin with http:// or https://"],
    invalid_website: ["官网链接须以 http:// 或 https:// 开头", "Website links must begin with http:// or https://"],
    invalid_field: ["请选择研究领域", "Please choose a field"],
    blocked: ["由于存在拉黑关系，无法执行此操作", "This action is unavailable because one of you has blocked the other"],
    nothing_to_confirm: ["该请求已失效", "This request is no longer available"],
    already_claimed: ["该学者已被认领，正在等待确认", "This person has already been claimed and is awaiting confirmation"],
    too_many_placeholders: ["最多可添加 30 位未注册的导师或学生", "You can add up to 30 advisors or students who have not yet registered"],
    not_during_conference: ["该功能在会议开始前 3 天开放", "This feature becomes available 3 days before the conference"],
    not_here: ["对方已离开会场", "This person is no longer at the venue"],
    not_open_to_meet: ["对方暂不接受约见", "This person is not accepting meeting requests at the moment"],
    already_asked: ["您已发出约见请求，请等待对方回复", "You have already sent a request. Please wait for a reply."],
    invalid_start: ["请选择会议期间且晚于当前的时间", "Please choose a time during the conference and later than now"],
    meeting_answered: ["该约见已处理", "This meeting request has already been answered"],
    meeting_not_found: ["该约见已不存在", "This meeting no longer exists"],
    card_expired: ["二维码已过期，请对方刷新名片", "This code has expired. Please ask the card owner to refresh it."],
    card_not_found: ["未找到该名片", "Card not found"],
    own_card: ["这是您本人的名片", "This is your own card"],
    talk_not_found: ["该报告已被删除", "This talk has been removed"],
    invalid_tz: ["时区格式有误，例如 Asia/Kuala_Lumpur", "Invalid time zone, e.g. Asia/Kuala_Lumpur"],
    invalid_start_time: ["开始时间格式有误", "Invalid start time"],
    invalid_end: ["结束时间须晚于开始时间", "The end time must be later than the start time"],
  };
  CN.addErrors = function (m) { Object.keys(m).forEach(function (k) { ERRORS[k] = m[k]; }); };
  CN.errText = function (e) {
    if (e && e.code === "too_many_requests" && e.info && e.info.retry_after) {
      var mins = Math.max(1, Math.ceil(e.info.retry_after / 60));
      return CN.Lp(mins, "尝试次数过多，请在 {n} 分钟后重试。", "Too many attempts. Please try again in {n} minute.", "Too many attempts. Please try again in {n} minutes.");
    }
    var m = e && ERRORS[e.code];
    if (m) return L(m[0], m[1]);
    // fetch() itself failed: no answer from the server at all.
    if (e && !e.status && e.name === "TypeError") return L("无法连接到服务器，请检查网络后重试", "Could not reach the server. Please check your connection and try again.");
    return L("系统出现错误，请稍后重试", "An error occurred. Please try again later.");
  };

  CN.toast = function (msg, kind) {
    var box = CN.$("#toast");
    var el = document.createElement("div");
    el.className = "toast-item" + (kind ? " " + kind : "");
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { el.classList.add("out"); setTimeout(function () { el.remove(); }, 300); }, 3200);
  };

  /* ---------- live updates (Server-Sent Events) ---------- */
  var es = null, esRooms = "", listeners = [];
  var liveListeners = [];
  CN.onLive = function (name, fn) { var l = { name: name, fn: fn }; liveListeners.push(l); return function () { liveListeners = liveListeners.filter(function (x) { return x !== l; }); }; };
  CN.onMessage = function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; };
  CN.watchRooms = function (rooms) {
    var key = (rooms || []).join(",");
    if (es && key === esRooms) return;
    if (es) es.close();
    esRooms = key;
    if (!window.EventSource) return;
    var q = [];
    if (key) q.push("rooms=" + encodeURIComponent(key));
    if (CN.APP && CN.token) q.push("access_token=" + encodeURIComponent(CN.token));
    es = new EventSource(CN.API + "/api/stream" + (q.length ? "?" + q.join("&") : ""));
    es.addEventListener("message", function (ev) {
      var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      listeners.forEach(function (fn) { fn(msg); });
    });
    // A tag, friend request or invitation arrived: update the badge.
    es.addEventListener("pending", function (ev) {
      try { CN.pending = JSON.parse(ev.data) || CN.pending; } catch (e) { return; }
      if (CN.renderBadge) CN.renderBadge();
      if (CN.onPending) CN.onPending();
    });
    // At the conference: a saved talk changed, something is about to start, someone exchanged cards with you.
    ["schedule", "remind", "card"].forEach(function (name) {
      es.addEventListener(name, function (ev) {
        var data; try { data = JSON.parse(ev.data); } catch (e) { return; }
        liveListeners.forEach(function (l) { if (l.name === name) l.fn(data); });
      });
    });
  };

  /* ---------- images & covers ---------- */
  CN.imgSrc = function (u) {
    if (!u) return null;
    if (u.charAt(0) === "/") return CN.asset(u);
    return CN.config.imageProxy ? CN.asset("/img?u=" + encodeURIComponent(u)) : u;
  };
  CN.coverOf = function (c) {
    var st = c.stats || CN.stats.conferences[c.id];
    return c.image ? CN.imgSrc(c.image) : st && st.cover ? CN.asset(st.cover) : null;
  };

  // Generated artwork for conferences without a promotional image: a sky in
  // the conference's colors with the sun at a position derived from its name.
  var SKIES = [
    ["#ffd36e", "#ff9f6b", "#6fa8dc"], ["#ffe9a8", "#8fc9ff", "#2f6db5"], ["#ffcf91", "#f7a3b5", "#7a8fd6"],
    ["#fff0b8", "#9edfc8", "#2f8f8a"], ["#ffdca3", "#a5c8ff", "#4b5fb8"], ["#ffe6a0", "#ffb38a", "#c4606e"],
  ];
  CN.coverSvg = function (c) {
    var h = CN.hash(c.id || c.acronym);
    var sky = SKIES[h % SKIES.length];
    var sx = 20 + (h >> 3) % 60, sy = 22 + (h >> 7) % 26, gid = "g" + (h % 100000);
    var hills = "";
    for (var i = 0; i < 3; i++) {
      var y = 70 + i * 9, a = 6 + ((h >> (i * 4)) % 8);
      hills += '<path d="M0 ' + y + " Q 25 " + (y - a) + " 50 " + y + " T 100 " + (y - (a >> 1)) + ' V100 H0Z" fill="#fff" opacity="' + (0.16 + i * 0.12) + '"/>';
    }
    var label = String(c.acronym || "").slice(0, 20);
    // Fit the name inside the card: roughly 0.66em per capital letter across 88 units.
    var size = Math.min(17, Math.max(7, 88 / (label.length * 0.66)));
    return '<svg class="gen-cover" viewBox="0 0 100 62.5" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="' + sky[0] + '"/>' +
      '<stop offset="0.55" stop-color="' + sky[1] + '"/><stop offset="1" stop-color="' + sky[2] + '"/></linearGradient>' +
      '<radialGradient id="' + gid + 's"><stop offset="0" stop-color="#fffbe6"/><stop offset="0.35" stop-color="#fff3c2" stop-opacity="0.9"/><stop offset="1" stop-color="#fff3c2" stop-opacity="0"/></radialGradient></defs>' +
      '<rect width="100" height="100" fill="url(#' + gid + ')"/>' +
      '<circle cx="' + sx + '" cy="' + sy + '" r="26" fill="url(#' + gid + 's)"/><circle cx="' + sx + '" cy="' + sy + '" r="6.5" fill="#fffdf0"/>' +
      '<g transform="translate(0,-28)">' + hills + "</g>" +
      '<text x="6" y="56" font-family="Georgia, \'Songti SC\', serif" font-weight="700" font-size="' + size + '" fill="#fff" opacity="0.95">' + esc(label) + "</text>" +
      "</svg>";
  };
  CN.coverHtml = function (c, cls) {
    var src = CN.coverOf(c);
    var gen = CN.coverSvg(c);
    return '<div class="cover ' + (cls || "") + '">' + gen +
      (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="1"' +
        (c.image && c.imageCredit ? ' title="' + esc(CN.creditText(c.imageCredit)) + '"' : "") + ">" : "") + "</div>";
  };
  // "Kuala Lumpur · Photo: Name, CC BY-SA 4.0, Wikimedia Commons"
  CN.creditText = function (cr) {
    return cr.city + " · " + L("照片：", "Photo: ") + [cr.author, cr.license].filter(Boolean).join(", ") + ", Wikimedia Commons";
  };
  // Images that fail to load reveal the generated cover underneath.
  document.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t.tagName === "IMG" && t.getAttribute("data-fallback")) t.remove();
  }, true);
  document.addEventListener("load", function (e) {
    var t = e.target;
    // Tiny images (tracking pixels, icons) are not covers.
    if (t && t.tagName === "IMG" && t.getAttribute("data-fallback") && t.naturalWidth && t.naturalWidth < 120) t.remove();
    else if (t && t.tagName === "IMG") t.classList.add("loaded");
  }, true);

  /* ---------- avatars ---------- */
  var AV = ["#f0a32c", "#3f7fd6", "#2d9c86", "#d4687a", "#7a6ad6", "#e07b39"];
  CN.avatar = function (u, size) {
    size = size || 36;
    if (!u) return "";
    var st = 'style="width:' + size + "px;height:" + size + "px;font-size:" + Math.round(size * 0.42) + 'px"';
    if (u.avatar) return '<img class="avatar" ' + st + ' src="' + esc(CN.asset(u.avatar)) + '" alt="">';
    var ch = (u.name || "?").trim().charAt(0).toUpperCase();
    return '<span class="avatar" ' + st.replace('style="', 'style="background:' + AV[(u.id || 0) % AV.length] + ";") + ">" + esc(ch) + "</span>";
  };
  CN.userLine = function (u) {
    return [u.title, u.institution].filter(Boolean).join(" · ");
  };

  /* ---------- my advisors, students, 同门 and friends at conferences ---------- */
  // Loaded once and kept for half a minute; anything that changes attendance calls it with force.
  var circleCache = null;
  CN.circleConfs = function (force) {
    if (!CN.me) return Promise.resolve({ people: {}, conferences: [], byId: {} });
    if (circleCache && !force && Date.now() - circleCache.at < 30000) return circleCache.p;
    var p = CN.api("GET", "/api/me/circle/conferences").then(function (j) {
      j.byId = {};
      j.conferences.forEach(function (x) { j.byId[x.conf.id] = x; });
      return j;
    }).catch(function () { circleCache = null; return { people: {}, conferences: [], byId: {} }; });
    circleCache = { at: Date.now(), p: p };
    return p;
  };
  CN.circleRoleName = function (role) {
    return { advisor: L("导师", "Advisor"), student: L("学生", "Student"), sibling: L("同门", "Lab-mate"), friend: L("好友", "Friend") }[role] || "";
  };
  /* ---------- ranks ---------- */
  CN.rankChips = function (c) {
    return Object.keys(c.rank || {}).map(function (k) {
      var v = c.rank[k];
      var top = (k === "ccf" && v === "A") || (k === "core" && (v === "A*" || v === "A")) || (k === "thcpl" && v === "A");
      var lbl = { ccf: "CCF", core: "CORE", thcpl: "TH-CPL" }[k] || k.toUpperCase();
      return '<span class="chip' + (top ? " chip-top" : "") + '">' + esc(lbl + " " + v) + "</span>";
    }).join("");
  };

  CN.placeText = function (c) {
    if (c.mode === "online") return L("线上会议", "Online");
    if (c.mode === "tbd" || (!c.city && !c.country)) return L("地点待定", "Venue TBD");
    var cn = CN.countryName(c.country);
    var city = c.city && c.city !== cn ? c.city : "";
    return [city, cn].filter(Boolean).join(" · ");
  };

  /* ---------- language picker ----------
     The globe button in the top bar (and "Language" rows in the phone menus) open this list. Each language
     is shown in its own name, with the English name below, so anyone can find theirs. onPick(code) re-renders. */
  CN.globe = '<svg class="globe" viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/>' +
    '<path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9s1.3-6.4 3.9-9z"/></g></svg>';
  CN.openLangPicker = function (onPick) {
    var old = document.querySelector(".lang-dialog"); if (old) old.remove();
    var d = document.createElement("dialog");
    d.className = "lang-dialog";
    var title = L("选择语言", "Choose your language");
    d.innerHTML = '<form method="dialog" class="lang-box"><div class="lang-head"><h2>' + CN.globe + "<span>" + esc(title) + "</span></h2>" +
      (title !== "Choose your language" ? '<p class="muted small" lang="en">Choose your language</p>' : "") +
      '<button class="lang-x" value="close" aria-label="' + esc(L("关闭", "Close")) + '">×</button></div>' +
      '<div class="lang-list" role="listbox" aria-label="' + esc(title) + '">' + CN.LANGS.map(function (x) {
        var on = x.code === CN.ui;
        return '<button class="lang-opt' + (on ? " on" : "") + '" value="' + x.code + '" role="option" aria-selected="' + on + '" lang="' + (x.tag || x.code) + '"' + (x.rtl ? ' dir="rtl"' : "") + ">" +
          "<b>" + esc(x.name) + '</b><small lang="en" dir="ltr">' + esc(x.en) + "</small>" + (on ? '<i aria-hidden="true">✓</i>' : "") + "</button>";
      }).join("") + "</div>" +
      (CN.ui !== "en" && CN.ui !== "zh" ? '<p class="lang-note">' + esc(L("此语言的界面文字为机器翻译，正在请母语人士审阅。", "Interface text in this language is machine-translated and is being reviewed by native speakers.")) + "</p>" : "") +
      "</form>";
    document.body.appendChild(d);
    d.addEventListener("close", function () {
      var v = d.returnValue;
      d.remove();
      if (!v || v === "close" || v === CN.ui) return;
      CN.setLang(v).then(function () { if (onPick) onPick(v); });
    });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); }); // tap outside closes
    d.showModal();
    var cur = d.querySelector(".lang-opt.on"); if (cur) cur.focus();
  };
  // English-only documents (Terms, Privacy): a note in the reader's language that the English text applies.
  CN.englishOnlyNote = function () {
    if (CN.ui === "en" || CN.ui === "zh") return "";
    return '<p class="lang-note doc-note">' + esc(L("本文件以英文提供，英文版本具有约束力。", "This document is provided in English. The English version is authoritative.")) + "</p>";
  };

  /* ---------- report something ---------- */
  CN.report = function (kind, target, label) {
    if (!CN.requireLogin()) return;
    var REASONS = [["spam", L("垃圾信息或广告", "Spam or advertising")], ["harassment", L("骚扰或欺凌", "Harassment or bullying")], ["hate", L("仇恨或歧视", "Hate or discrimination")],
      ["sexual", L("色情内容", "Sexual content")], ["violence", L("暴力或威胁", "Violence or threats")], ["impersonation", L("冒充他人", "Impersonation")],
      ["fake", L("虚假或欺诈信息", "False or fraudulent information")], ["other", L("其他", "Something else")]];
    var d = document.createElement("dialog");
    d.className = "report-dialog";
    d.innerHTML = '<form method="dialog" class="report-form"><h2>' + esc(L("举报", "Report")) + (label ? " · " + esc(label) : "") + '</h2><p class="muted small">' +
      esc(L("我们将在 24 小时内处理，被举报人不会得知举报人身份。", "Reports are reviewed within 24 hours. Your identity will not be disclosed to the person reported.")) + "</p>" +
      REASONS.map(function (r, i) { return '<label class="f-check"><input type="radio" name="reason" value="' + r[0] + '"' + (i === 0 ? " checked" : "") + "><span>" + esc(r[1]) + "</span></label>"; }).join("") +
      '<label class="f"><span>' + esc(L("补充说明（选填）", "Details (optional)")) + '</span><textarea name="details" rows="3" maxlength="500"></textarea></label>' +
      '<div class="row-actions"><button class="btn" value="send">' + esc(L("提交举报", "Submit report")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div></form>";
    document.body.appendChild(d);
    d.addEventListener("close", function () {
      if (d.returnValue === "send") {
        var f = d.querySelector("form");
        CN.api("POST", "/api/reports", { kind: kind, target: String(target), reason: f.reason.value, details: f.details.value })
          .then(function () { CN.toast(L("举报已提交，感谢您的反馈", "Your report has been submitted. Thank you.")); }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
      }
      d.remove();
    });
    d.showModal();
  };

  CN.requireLogin = function () {
    if (CN.me) return true;
    CN.toast(L("请先登录", "Please sign in to continue"));
    location.hash = "#/login?next=" + encodeURIComponent(CN.here());
    return false;
  };

  /* ---------- members-only actions ----------
     Guests can read everything. A few high-value actions (a conference's official website, adding it to a
     calendar, downloading slides) carry data-gate="<reason>": for guests they look locked (body.is-guest, see
     style.css) and a tap opens a short "join free" card instead. CN.gate(reason) returns the attribute. */
  // What signed-out visitors don't get: the names of who's going (the server sends counts only), and whether a
  // "free for scholars" line shows at the foot of conference pages.
  CN.guest = { people: true, banner: false };
  CN.gate = function (reason) { return ' data-gate="' + esc(reason || "link") + '"'; };
  // What a guest gets out of an account, depending on what they tried to open.
  var GATE_HEAD = {
    website: ["注册后即可访问会议官网", "Create a free account to visit the official website"],
    calendar: ["注册后即可将会议加入日历", "Create a free account to add this conference to your calendar"],
    slides: ["注册后即可下载报告讲稿", "Create a free account to download the slides"],
    people: ["注册后即可查看参会学者", "Create a free account to view attendees"],
    link: ["注册后即可访问", "Create a free account to continue"],
  };
  /* Self-hosted visitor statistics (server/analytics.js): no cookies and no identifiers. The first page of a visit
     also sends where it came from (the referring site's address, or a ?ref= / utm_source tag on our link), and that
     source and the last locked button a guest tried are kept in this tab only, to credit a sign-up. */
  function sessGet(k) { try { return sessionStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function sessSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  var tracked = false;
  CN.track = function (e, extra) {
    var b = Object.assign({ e: e }, extra || {});
    if (e === "view") {
      b.p = CN.APP ? "app" : window.matchMedia && window.matchMedia("(max-width: 640px)").matches ? "mweb" : "web";
      if (!tracked) {
        tracked = true;
        var qs = new URLSearchParams(location.search), tag = qs.get("ref") || qs.get("utm_source") || "";
        b.ref = CN.APP ? "" : document.referrer || ""; b.src = tag;
        if (!sessGet("confeine.src")) sessSet("confeine.src", tag || b.ref || "-");
      }
    }
    if (e === "gate") sessSet("confeine.via", b.reason || "link");
    CN.api("POST", "/api/t", b).catch(function () { /* statistics never get in the way */ });
  };
  // Sent with a new account: which locked button (if any) and which first-visit source led to it.
  CN.signupSource = function () { var s = sessGet("confeine.src"); return { via: sessGet("confeine.via") || undefined, src: s && s !== "-" ? s : undefined }; };

  CN.joinPrompt = function (reason) {
    var old = document.querySelector(".join-dialog"); if (old) old.remove();
    var next = encodeURIComponent(CN.here());
    var head = GATE_HEAD[reason] || GATE_HEAD.link;
    var perks = [
      [L("会议官网与征稿通知", "Official websites and calls for papers"), L("直接访问会议官方网站及征稿信息", "Direct access to official conference information")],
      [L("截稿提醒", "Deadline reminders"), L("摘要及论文截止日期前，通过邮件发送提醒", "Email notifications ahead of abstract and paper deadlines")],
      [L("参会学者", "Attendees"), L("查看同行、导师及同门的参会安排", "See which colleagues, advisors and lab-mates plan to attend")],
      [L("结伴出行与会面", "Travel and meetings"), L("组织结伴出行、合住及会场会面", "Arrange shared travel, accommodation and on-site meetings")],
    ];
    var d = document.createElement("dialog");
    d.className = "join-dialog";
    d.innerHTML = '<form method="dialog" class="join-box"><button class="join-x" value="close" aria-label="' + esc(L("关闭", "Close")) + '">×</button>' +
      '<span class="join-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.4"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg></span>' +
      "<h2>" + esc(L(head[0], head[1])) + '</h2><p class="muted">' + esc(L("Confeine 面向学者免费开放。注册约需一分钟，并可通过 ORCID 自动导入个人资料。", "Confeine is free for scholars. Registration takes about a minute, and your profile can be imported from ORCID.")) + "</p>" +
      '<ul class="join-perks">' + perks.map(function (p) { return "<li><b>" + esc(p[0]) + "</b><small>" + esc(p[1]) + "</small></li>"; }).join("") + "</ul>" +
      '<a class="btn sun block" href="#/register?next=' + next + '" data-join-go>' + esc(L("免费注册", "Create a free account")) + "</a>" +
      '<p class="muted small center">' + esc(L("已有账号？", "Already registered? ")) + '<a href="#/login?next=' + next + '" data-join-go>' + esc(L("登录", "Sign in")) + "</a></p></form>";
    document.body.appendChild(d);
    d.addEventListener("click", function (e) {
      var go = e.target.closest && e.target.closest("[data-join-go]");
      if (go && /register/.test(go.getAttribute("href"))) CN.track("gate_go", { reason: reason || "link" });
      if (e.target === d || go) d.close();
    });
    d.addEventListener("close", function () { d.remove(); });
    d.showModal();
  };
  // Capture phase, so the gate runs before a link opens or a button's own handler fires.
  document.addEventListener("click", function (e) {
    var g = e.target.closest && e.target.closest("[data-gate]");
    if (!g || CN.me) return;
    e.preventDefault(); e.stopPropagation();
    CN.track("gate", { reason: g.dataset.gate });
    CN.joinPrompt(g.dataset.gate);
  }, true);
})();

/* Where the viewer is: profile country, else a choice saved in this browser, else a guess from the time zone. */
(function () {
  var CN = window.CN;
  var TZ = {
    "Asia/Kuala_Lumpur": "MY", "Asia/Kuching": "MY", "Asia/Singapore": "SG", "Asia/Jakarta": "ID", "Asia/Makassar": "ID", "Asia/Bangkok": "TH",
    "Asia/Manila": "PH", "Asia/Ho_Chi_Minh": "VN", "Asia/Saigon": "VN", "Asia/Phnom_Penh": "KH", "Asia/Brunei": "BN", "Asia/Yangon": "MM",
    "Asia/Shanghai": "CN", "Asia/Chongqing": "CN", "Asia/Urumqi": "CN", "Asia/Hong_Kong": "HK", "Asia/Macau": "MO", "Asia/Taipei": "TW",
    "Asia/Tokyo": "JP", "Asia/Seoul": "KR", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Dhaka": "BD", "Asia/Karachi": "PK", "Asia/Colombo": "LK",
    "Asia/Kathmandu": "NP", "Asia/Dubai": "AE", "Asia/Qatar": "QA", "Asia/Riyadh": "SA", "Asia/Tehran": "IR", "Asia/Jerusalem": "IL", "Europe/Istanbul": "TR",
    "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Paris": "FR", "Europe/Berlin": "DE", "Europe/Madrid": "ES", "Europe/Rome": "IT",
    "Europe/Amsterdam": "NL", "Europe/Brussels": "BE", "Europe/Zurich": "CH", "Europe/Vienna": "AT", "Europe/Stockholm": "SE", "Europe/Oslo": "NO",
    "Europe/Copenhagen": "DK", "Europe/Helsinki": "FI", "Europe/Warsaw": "PL", "Europe/Prague": "CZ", "Europe/Budapest": "HU", "Europe/Lisbon": "PT",
    "Europe/Athens": "GR", "Europe/Bucharest": "RO", "Europe/Kiev": "UA", "Europe/Kyiv": "UA",
    "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US", "America/Phoenix": "US", "America/Anchorage": "US",
    "Pacific/Honolulu": "US", "America/Toronto": "CA", "America/Vancouver": "CA", "America/Edmonton": "CA", "America/Montreal": "CA", "America/Halifax": "CA",
    "America/Mexico_City": "MX", "America/Sao_Paulo": "BR", "America/Argentina/Buenos_Aires": "AR", "America/Santiago": "CL", "America/Bogota": "CO", "America/Lima": "PE",
    "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "Australia/Brisbane": "AU", "Australia/Perth": "AU", "Australia/Adelaide": "AU", "Pacific/Auckland": "NZ",
    "Africa/Johannesburg": "ZA", "Africa/Cairo": "EG", "Africa/Nairobi": "KE", "Africa/Lagos": "NG", "Africa/Casablanca": "MA",
  };
  CN.location = function () {
    if (CN.me && CN.me.country) return CN.me.country;
    var saved = CN.store("confeine.loc");
    if (saved !== null) return saved;
    try { return TZ[Intl.DateTimeFormat().resolvedOptions().timeZone] || ""; } catch (e) { return ""; }
  };
  CN.setLocation = function (code) { CN.store("confeine.loc", code || ""); };
  // 0 = same country, 1 = same continent, 2 = elsewhere (online and TBD last).
  CN.distanceRank = function (c, here) {
    if (!here || !c.country) return 3;
    if (c.country === here) return 0;
    var a = CN.data.countries[c.country], b = CN.data.countries[here];
    return a && b && a.continent === b.continent ? 1 : 2;
  };
  CN.FLAME = '<svg class="flame" viewBox="0 0 12 14" aria-hidden="true"><path d="M6.6 0c.4 2.2-.6 3.4-1.7 4.6C3.8 5.8 2.5 7.1 2.5 9.2 2.5 11.6 4.1 14 6.4 14c2.6 0 4.4-2 4.4-4.9 0-2-1.1-3.4-2-4.4.1 1.3-.4 2.2-1.2 2.6C8 5.2 8.3 2.2 6.6 0Z"/></svg>';
})();

/* Shared form helpers and data reload (used by the site and the admin console). */
(function () {
  var CN = window.CN, esc = CN.esc, L = CN.L;
  CN.fieldOptions = function(sel, withSubs) {
    return CN.data.fields.map(function (f) {
      var o = '<option value="' + f.id + '"' + (sel === f.id ? " selected" : "") + ">" + esc(CN.name(f)) + "</option>";
      if (withSubs && f.subs.length) o += f.subs.map(function (s) { var k = f.id + ":" + s.id; return '<option value="' + k + '"' + (sel === k ? " selected" : "") + ">　" + esc(CN.name(s)) + "</option>"; }).join("");
      return o;
    }).join("");
  };
  /* Two-step field menu: main field, then (optionally) a narrower area within it.
     The choice goes into a hidden input as "field" or "field:sub", so forms read it
     exactly like the old single menu. opts: name (default "fieldsub"), required,
     any (label for "no field"), id (on the wrapper; it fires "change" when the choice changes). */
  CN.fieldPicker = function (sel, opts) {
    opts = opts || {};
    var parts = String(sel || "").split(":"), fid = parts[0] || "", sid = parts[1] || "";
    var field = null;
    var main = CN.data.fields.map(function (f) {
      if (f.id === fid) field = f;
      return '<option value="' + f.id + '"' + (f.id === fid ? " selected" : "") + ">" + esc(CN.name(f)) + "</option>";
    }).join("");
    return '<div class="fieldpick"' + (opts.id ? ' id="' + opts.id + '"' : "") + ">" +
      '<select class="fp-field" aria-label="' + esc(L("研究领域", "Field")) + '"' + (opts.required ? " required" : "") + '><option value="">' +
        esc(opts.any || L("选择领域", "Choose a field")) + "</option>" + main + "</select>" +
      '<select class="fp-sub" aria-label="' + esc(L("细分方向", "Area")) + '"' + (field && field.subs.length ? "" : " disabled") + ">" + subOptions(field, sid) + "</select>" +
      '<input type="hidden" name="' + (opts.name || "fieldsub") + '" value="' + esc(field ? (sid ? fid + ":" + sid : fid) : "") + '"></div>';
  };
  function subOptions(field, sid) {
    if (!field) return '<option value="">' + esc(L("细分方向（先选领域）", "Area (choose a field first)")) + "</option>";
    if (!field.subs.length) return '<option value="">' + esc(L("无细分方向", "No narrower areas")) + "</option>";
    return '<option value="">' + esc(L("全部{name}", "All of {name}", { name: CN.name(field) })) + "</option>" + field.subs.map(function (s) {
      return '<option value="' + s.id + '"' + (s.id === sid ? " selected" : "") + ">" + esc(CN.name(s)) + "</option>";
    }).join("");
  }
  // Runs in the capture phase, so the hidden value is up to date before any listener on the page sees the change.
  document.addEventListener("change", function (e) {
    var t = e.target, box = t.closest && t.closest(".fieldpick");
    if (!box || t.type === "hidden") return;
    var main = box.querySelector(".fp-field"), sub = box.querySelector(".fp-sub");
    var field = null;
    CN.data.fields.forEach(function (f) { if (f.id === main.value) field = f; });
    if (t === main) {
      sub.innerHTML = subOptions(field, "");
      sub.disabled = !field || !field.subs.length;
    }
    box.querySelector('input[type="hidden"]').value = field ? (sub.value ? field.id + ":" + sub.value : field.id) : "";
  }, true);

  CN.countryOptions = function(sel) {
    var codes = Object.keys(CN.data.countries).sort(function (a, b) { return CN.countryName(a).localeCompare(CN.countryName(b), CN.locale); });
    return codes.map(function (c) { return '<option value="' + c + '"' + (sel === c ? " selected" : "") + ">" + esc(CN.countryName(c)) + "</option>"; }).join("");
  };
  // Fetch the conference list again (after an admin change or a new submission).
  CN.reloadData = function () {
    return CN.api("GET", "/api/meta?loc=" + encodeURIComponent(CN.location ? CN.location() : "")).then(function (d) {
      CN.data = d; CN.highlights = d.highlights; CN.stats.scholars = d.scholars;
      CN.byId = {};
      ["hot", "near", "postcards"].forEach(function (k) { d.highlights[k] = CN.remember(d.highlights[k]); });
      CN.prepare();
    }).catch(function () {});
  };
})();

/* Registry filled by home.js and pages.js; app.js routes to these. */
window.CN.views = {};
window.CN.cleanup = [];
window.CN.SUBMIT_URL = "#/submit";
