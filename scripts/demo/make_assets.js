#!/usr/bin/env node
/*
 * Draws the illustrated "conference photos" and sample slide PDFs used by scripts/demo_data.js.
 * The output is committed (scripts/demo/photos/*.jpg, scripts/demo/files/*.pdf), so this only needs
 * running again to change the pictures. Needs Playwright (a development machine, not the server).
 *   node scripts/demo/make_assets.js
 */
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { chromium } = require("playwright");

const W = 1200, H = 800;
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const SKIN = ["#f1c7a5", "#d9a37e", "#b97a56", "#8d5a3b", "#5f3b26", "#e8b996"];
const HAIR = ["#1d1611", "#2f2219", "#5a3b22", "#8a6a45", "#bfbfbf", "#151515", "#3b2a1e"];
const CLOTH = ["#24324a", "#3c5a7a", "#7a2e3a", "#2f5d50", "#d9d4c7", "#5b4a7a", "#c46a3a", "#e6e1d6", "#1e1e24", "#8aa4b8"];

// A person seen from behind (audience) or from the front (group photo), at x,y with scale s.
function person(x, y, s, front) {
  const skin = pick(SKIN), hair = pick(HAIR), cloth = pick(CLOTH), long = rnd() < 0.4;
  const head = 22 * s, bodyW = 64 * s, bodyH = 80 * s;
  let g = `<g>`;
  g += `<path d="M${x - bodyW / 2},${y + bodyH} Q${x - bodyW / 2},${y + 14 * s} ${x},${y + 12 * s} Q${x + bodyW / 2},${y + 14 * s} ${x + bodyW / 2},${y + bodyH} Z" fill="${cloth}"/>`;
  if (front) {
    g += `<rect x="${x - 6 * s}" y="${y + 2 * s}" width="${12 * s}" height="${14 * s}" fill="${skin}"/>`;
    if (long) g += `<ellipse cx="${x}" cy="${y - head * 0.2}" rx="${head * 1.15}" ry="${head * 1.35}" fill="${hair}"/>`;
    g += `<ellipse cx="${x}" cy="${y - head * 0.4}" rx="${head * 0.9}" ry="${head * 1.05}" fill="${skin}"/>`;
    g += `<path d="M${x - head * 0.95},${y - head * 0.5} Q${x},${y - head * 2} ${x + head * 0.95},${y - head * 0.5} Q${x},${y - head * 1.2} ${x - head * 0.95},${y - head * 0.5}Z" fill="${hair}"/>`;
    g += `<rect x="${x - 9 * s}" y="${y + 30 * s}" width="${18 * s}" height="${24 * s}" rx="${2 * s}" fill="#fff" opacity=".85"/><line x1="${x - 9 * s}" y1="${y + 14 * s}" x2="${x}" y2="${y + 30 * s}" stroke="#c0392b" stroke-width="${2 * s}"/><line x1="${x + 9 * s}" y1="${y + 14 * s}" x2="${x}" y2="${y + 30 * s}" stroke="#c0392b" stroke-width="${2 * s}"/>`;
  } else {
    g += `<ellipse cx="${x}" cy="${y - head * 0.3}" rx="${head * (long ? 1.05 : 0.95)}" ry="${head * (long ? 1.3 : 1.1)}" fill="${hair}"/>`;
  }
  return g + `</g>`;
}
function svg(body, bg) { return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${bg || ""}${body}</svg>`; }
const grain = `<filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .08 0"/></filter><rect width="${W}" height="${H}" filter="url(#n)"/>`;
const vignette = `<radialGradient id="v" cx=".5" cy=".5" r=".75"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient><rect width="${W}" height="${H}" fill="url(#v)"/>`;
function audience(rows, y0, dark) {
  let out = "";
  for (let r = rows - 1; r >= 0; r--) {
    const s = 1.5 - r * 0.22, y = y0 + (rows - r) * 70 * (s / 1.3), n = Math.round(W / (70 * s)) + 1;
    out += `<rect x="0" y="${y + 40 * s}" width="${W}" height="${30 * s}" fill="${dark ? "#1a1420" : "#7a2e2e"}" opacity=".9"/>`;
    for (let i = 0; i < n; i++) if (rnd() < 0.85) out += person(i * 70 * s + (r % 2) * 30 + rnd() * 10, y, s, false);
  }
  return out;
}

const SCENES = {
  "keynote-hall": () => svg(
    `<rect width="${W}" height="${H}" fill="#0e0d16"/><rect x="250" y="70" width="700" height="390" rx="6" fill="#f5f2ea"/>
     <rect x="250" y="70" width="700" height="390" rx="6" fill="url(#scr)"/>
     <text x="290" y="150" font-family="Georgia,serif" font-size="40" fill="#14213d">Towards Robust Multimodal</text>
     <text x="290" y="198" font-family="Georgia,serif" font-size="40" fill="#14213d">Perception in the Wild</text>
     <rect x="290" y="232" width="120" height="5" fill="#c8553d"/>
     <rect x="290" y="270" width="250" height="150" fill="#dfe7ef"/><path d="M300,410 L360,330 L410,370 L470,300 L530,410Z" fill="#7ba2c4"/>
     <rect x="570" y="270" width="340" height="14" fill="#c9ced6"/><rect x="570" y="300" width="300" height="14" fill="#c9ced6"/><rect x="570" y="330" width="320" height="14" fill="#c9ced6"/><rect x="570" y="360" width="250" height="14" fill="#c9ced6"/>
     <rect x="960" y="380" width="14" height="120" fill="#333"/><rect x="930" y="360" width="74" height="30" rx="4" fill="#2a2a33"/>
     <g opacity=".9">${person(1000, 400, 1.3, true)}</g>
     <rect x="0" y="470" width="${W}" height="20" fill="#2b2433"/>
     ${audience(4, 470, true)}`,
    `<defs><linearGradient id="scr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#ffd" stop-opacity="0"/></linearGradient></defs>`),
  "poster-session": () => {
    let b = `<rect width="${W}" height="${H}" fill="#e9e4da"/><rect y="0" width="${W}" height="120" fill="#d8d2c6"/>`;
    for (let i = 0; i < 6; i++) b += `<rect x="${i * 120 + 20}" y="30" width="80" height="14" fill="#fffbe9" opacity=".8"/>`;
    for (let i = 0; i < 5; i++) {
      const x = 40 + i * 235;
      b += `<rect x="${x}" y="150" width="200" height="290" fill="#fff" stroke="#bbb"/><rect x="${x + 12}" y="164" width="176" height="30" fill="${pick(["#14213d", "#2f5d50", "#7a2e3a", "#3c5a7a"])}"/>`;
      for (let k = 0; k < 4; k++) b += `<rect x="${x + 12 + (k % 2) * 92}" y="${210 + Math.floor(k / 2) * 110}" width="84" height="96" fill="${pick(["#dfe7ef", "#f3e3d3", "#e5efe2", "#ece4f3"])}"/>`;
      b += `<rect x="${x + 95}" y="440" width="10" height="120" fill="#888"/>`;
    }
    for (let i = 0; i < 11; i++) b += person(60 + i * 105 + rnd() * 30, 520 + rnd() * 40, 1.6 + rnd() * 0.3, rnd() < 0.5);
    return svg(b + `<rect y="700" width="${W}" height="100" fill="#cfc6b6"/>`);
  },
  "group-photo": () => {
    let b = `<rect width="${W}" height="${H}" fill="#9cc3e0"/><rect y="0" width="${W}" height="${H}" fill="url(#sky)"/>
      <rect x="80" y="120" width="1040" height="420" fill="#efe9df"/><g fill="#d9d0c1">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${110 + i * 150}" y="120" width="40" height="420"/>`).join("")}</g>
      <rect x="320" y="150" width="560" height="70" rx="4" fill="#14213d"/><text x="600" y="198" text-anchor="middle" font-family="Helvetica,Arial" font-weight="700" font-size="34" fill="#fff" letter-spacing="4">WELCOME, DELEGATES</text>
      <rect y="560" width="${W}" height="240" fill="#bdb3a3"/>${[0, 1, 2].map((i) => `<rect y="${560 + i * 60}" width="${W}" height="6" fill="#a59a88"/>`).join("")}`;
    for (let r = 0; r < 3; r++) for (let i = 0; i < 12; i++) b += person(80 + i * 95 + (r % 2) * 45, 440 + r * 75, 1.1 + r * 0.12, true);
    return svg(b, `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fa8dc"/><stop offset="1" stop-color="#d7e9f7"/></linearGradient></defs>`);
  },
  "coffee-break": () => {
    let b = `<rect width="${W}" height="${H}" fill="#f2e6d6"/><rect y="0" width="${W}" height="300" fill="#e7d5bd"/>
      <rect x="0" y="300" width="${W}" height="10" fill="#c9b08f"/>`;
    for (let i = 0; i < 6; i++) b += `<rect x="${i * 210 + 30}" y="40" width="150" height="220" fill="#cfe3ea" stroke="#fff" stroke-width="8"/>`;
    for (let i = 0; i < 3; i++) {
      const x = 150 + i * 380;
      b += `<ellipse cx="${x}" cy="600" rx="140" ry="40" fill="#fff"/><rect x="${x - 6}" y="600" width="12" height="150" fill="#999"/>`;
      for (let k = 0; k < 4; k++) b += `<rect x="${x - 70 + k * 40}" y="570" width="20" height="26" rx="3" fill="#fff" stroke="#6b4f3a" stroke-width="3"/>`;
    }
    for (let i = 0; i < 10; i++) b += person(70 + i * 115 + rnd() * 30, 440 + rnd() * 50, 1.7, rnd() < 0.6);
    return svg(b);
  },
  "city-dusk": () => {
    let b = `<rect width="${W}" height="${H}" fill="url(#dusk)"/>`;
    for (let i = 0; i < 40; i++) { const w = 30 + rnd() * 60, h = 120 + rnd() * 300, x = rnd() * W; b += `<rect x="${x}" y="${640 - h}" width="${w}" height="${h}" fill="#1b1f3a"/>`;
      for (let k = 0; k < h / 18; k++) if (rnd() < 0.5) b += `<rect x="${x + 6 + rnd() * (w - 14)}" y="${650 - h + k * 18}" width="5" height="7" fill="#ffd98a" opacity=".8"/>`; }
    b += `<path d="M530,640 L545,170 L560,120 L575,170 L590,640Z" fill="#2a2f55"/><path d="M640,640 L655,170 L670,120 L685,170 L700,640Z" fill="#2a2f55"/><rect x="560" y="330" width="110" height="10" fill="#2a2f55"/>
      <rect y="640" width="${W}" height="160" fill="#0f1226"/><rect y="660" width="${W}" height="140" fill="url(#refl)" opacity=".5"/>`;
    return svg(b, `<defs><linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b3a74"/><stop offset=".6" stop-color="#d9776a"/><stop offset="1" stop-color="#f4c38b"/></linearGradient>
      <linearGradient id="refl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9776a"/><stop offset="1" stop-color="#0f1226"/></linearGradient></defs>`);
  },
  "panel-discussion": () => {
    let b = `<rect width="${W}" height="${H}" fill="#16243a"/><rect x="0" y="0" width="${W}" height="420" fill="url(#st)"/>
      <rect x="140" y="60" width="920" height="80" fill="#0c1626"/><text x="600" y="112" text-anchor="middle" font-family="Helvetica,Arial" font-size="30" fill="#e7c27d" letter-spacing="3">PANEL · THE FUTURE OF PEER REVIEW</text>
      <rect x="120" y="420" width="960" height="40" fill="#3b2a1e"/>`;
    for (let i = 0; i < 4; i++) { const x = 250 + i * 230; b += `<rect x="${x - 40}" y="360" width="80" height="70" rx="10" fill="#7a2e3a"/>` + person(x, 300, 1.25, true); }
    b += `<rect y="460" width="${W}" height="340" fill="#0d0b12"/>` + audience(3, 500, true);
    return svg(b, `<defs><radialGradient id="st" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#3c5a7a"/><stop offset="1" stop-color="#16243a"/></radialGradient></defs>`);
  },
  "lab-dinner": () => {
    let b = `<rect width="${W}" height="${H}" fill="#2a1b14"/>`;
    for (let i = 0; i < 9; i++) b += `<circle cx="${80 + i * 130}" cy="70" r="14" fill="#ffd98a"/><circle cx="${80 + i * 130}" cy="70" r="50" fill="#ffd98a" opacity=".12"/><line x1="${80 + i * 130}" y1="0" x2="${80 + i * 130}" y2="56" stroke="#000" stroke-width="2"/>`;
    for (let i = 0; i < 6; i++) b += person(110 + i * 190, 360, 1.5, true);
    b += `<rect x="40" y="470" width="1120" height="60" fill="#e9dccb"/><rect x="40" y="530" width="1120" height="270" fill="#5b3a29"/>`;
    for (let i = 0; i < 12; i++) b += `<ellipse cx="${90 + i * 92}" cy="495" rx="30" ry="10" fill="#fff"/><rect x="${80 + i * 92 + 30}" y="455" width="8" height="30" fill="#b8d8d8" opacity=".7"/>`;
    return svg(b);
  },
  "registration-desk": () => {
    let b = `<rect width="${W}" height="${H}" fill="#f4f1ea"/><rect y="0" width="${W}" height="160" fill="#14213d"/>
      <text x="600" y="100" text-anchor="middle" font-family="Helvetica,Arial" font-weight="700" font-size="44" fill="#fff" letter-spacing="8">REGISTRATION</text>
      <rect x="80" y="420" width="1040" height="160" fill="#c8553d"/><rect x="80" y="400" width="1040" height="24" fill="#e7e1d4"/>`;
    for (let i = 0; i < 20; i++) b += `<rect x="${110 + i * 50}" y="365" width="34" height="44" rx="3" fill="#fff" stroke="#14213d"/><rect x="${116 + i * 50}" y="372" width="22" height="6" fill="#14213d"/>`;
    for (let i = 0; i < 5; i++) b += person(180 + i * 210, 260, 1.2, true);
    for (let i = 0; i < 8; i++) b += person(60 + i * 150, 640, 1.9, false);
    return svg(b);
  },
  "lecture-hall": () => {
    let b = `<rect width="${W}" height="${H}" fill="#cfd8df"/><rect x="0" y="0" width="${W}" height="380" fill="#e8edf0"/>
      <rect x="300" y="50" width="600" height="300" fill="#fff" stroke="#9aa"/><text x="330" y="110" font-family="Helvetica,Arial" font-weight="700" font-size="30" fill="#2f5d50">Session 4B · Medical Imaging</text>
      <path d="M340,320 L420,200 L500,260 L580,160 L660,240 L740,180 L860,320Z" fill="none" stroke="#c8553d" stroke-width="6"/><line x1="340" y1="320" x2="860" y2="320" stroke="#444" stroke-width="3"/>`;
    for (let i = 0; i < 4; i++) b += `<rect x="${i * 300 + 20}" y="0" width="12" height="380" fill="#b7c3cb"/>`;
    b += audience(5, 380, false);
    return svg(b);
  },
  "whiteboard": () => {
    let b = `<rect width="${W}" height="${H}" fill="#dfe3e1"/><rect x="120" y="60" width="960" height="460" fill="#fff" stroke="#9aa" stroke-width="6"/>
      <path d="M200,300 C300,120 420,420 520,220 S720,140 800,300" fill="none" stroke="#2c5aa0" stroke-width="6"/>
      <text x="200" y="140" font-family="Comic Sans MS,cursive" font-size="40" fill="#1d1d1d">L = E[log p(x|z)] − β·KL</text>
      <rect x="840" y="160" width="180" height="110" fill="none" stroke="#c0392b" stroke-width="5"/><text x="860" y="225" font-family="Comic Sans MS,cursive" font-size="30" fill="#c0392b">ablation?</text>
      <text x="220" y="460" font-family="Comic Sans MS,cursive" font-size="32" fill="#2f5d50">→ try on 3 datasets by Friday</text>`;
    for (let i = 0; i < 4; i++) b += person(250 + i * 230, 560, 1.7, i % 2 === 0);
    return svg(b);
  },
  "beach-excursion": () => {
    let b = `<rect width="${W}" height="${H}" fill="url(#sea)"/><rect y="520" width="${W}" height="280" fill="#ecd9b0"/><path d="M0,520 Q300,500 600,525 T1200,515 L1200,540 L0,540Z" fill="#fff" opacity=".7"/>
      <circle cx="950" cy="140" r="60" fill="#fff4c2"/>`;
    for (let i = 0; i < 7; i++) b += person(180 + i * 140, 470, 1.4, true);
    return svg(b, `<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc4e8"/><stop offset=".55" stop-color="#bfe6f5"/><stop offset=".56" stop-color="#2d8fb8"/><stop offset="1" stop-color="#3aa3c9"/></linearGradient></defs>`);
  },
  "workshop-room": () => {
    let b = `<rect width="${W}" height="${H}" fill="#efe9e0"/><rect x="60" y="60" width="520" height="300" fill="#1e2430"/><text x="90" y="130" font-family="Menlo,monospace" font-size="26" fill="#9fe3a2">$ python train.py --demo</text>
      <text x="90" y="175" font-family="Menlo,monospace" font-size="22" fill="#ddd">epoch 12  loss 0.183  acc 94.1%</text><text x="90" y="215" font-family="Menlo,monospace" font-size="22" fill="#ddd">epoch 13  loss 0.171  acc 94.6%</text>`;
    for (let r = 0; r < 2; r++) { b += `<rect x="40" y="${470 + r * 150}" width="1120" height="26" fill="#a8835c"/>`; for (let i = 0; i < 7; i++) { b += person(110 + i * 160, 400 + r * 150, 1.3 + r * 0.2, false); b += `<rect x="${80 + i * 160}" y="${445 + r * 150}" width="60" height="30" fill="#444"/>`; } }
    return svg(b);
  },
};

(async () => {
  const outPhotos = path.join(__dirname, "photos"), outFiles = path.join(__dirname, "files");
  fs.mkdirSync(outPhotos, { recursive: true }); fs.mkdirSync(outFiles, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  for (const [name, draw] of Object.entries(SCENES)) {
    const s = draw().replace("</svg>", `<defs>${""}</defs>${grain}${vignette}</svg>`);
    await page.setContent(`<html><body style="margin:0;filter:saturate(.92) contrast(1.03)">${s}</body></html>`);
    await page.screenshot({ path: path.join(outPhotos, name + ".jpg"), type: "jpeg", quality: 72 });
  }
  // Sample slides and a poster for the Discuss area.
  const slide = (title, sub, i, n) => `<section style="width:960px;height:540px;box-sizing:border-box;padding:56px 64px;page-break-after:always;font-family:Georgia,serif;background:${i ? "#fff" : "#14213d"};color:${i ? "#14213d" : "#fff"};position:relative">
    <div style="font-size:${i ? 34 : 46}px;line-height:1.2;font-weight:700">${title}</div><div style="margin-top:18px;font:20px Helvetica,Arial;opacity:.8">${sub}</div>
    ${i ? `<div style="margin-top:40px;display:flex;gap:24px"><div style="flex:1;height:240px;background:#dfe7ef"></div><div style="flex:1;font:20px/1.7 Helvetica,Arial">• Baseline vs. ours<br>• 3 benchmarks, 5 seeds<br>• Ablations in appendix</div></div>` : ""}
    <div style="position:absolute;bottom:24px;right:32px;font:14px Helvetica,Arial;opacity:.6">${i + 1} / ${n} · sample slides (demo data)</div></section>`;
  const decks = {
    "slides-multimodal": ["Robust Multimodal Perception in the Wild", "Keynote · sample slides for the Confeine demo", ["Why robustness?", "Method overview", "Results", "Limitations & open questions"]],
    "slides-medical": ["Label-Efficient Segmentation for Low-Resource Clinics", "Oral session · sample slides", ["The data problem", "Semi-supervised pipeline", "Results on 4 hospitals", "Take-aways"]],
    "poster-graph": ["Temporal Graph Retrieval at Scale", "Poster · sample PDF", ["Motivation", "Index design", "Latency vs. recall"]],
  };
  for (const [name, [title, sub, parts]] of Object.entries(decks)) {
    const n = parts.length + 1;
    await page.setContent(`<html><body style="margin:0">${slide(title, sub, 0, n)}${parts.map((p, i) => slide(p, title, i + 1, n)).join("")}</body></html>`);
    await page.pdf({ path: path.join(outFiles, name + ".pdf"), width: "960px", height: "540px", printBackground: true });
  }
  await browser.close();
  console.log("Wrote", Object.keys(SCENES).length, "photos and", Object.keys(decks).length, "PDFs");
})();
