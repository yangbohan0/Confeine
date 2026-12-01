/* Confeine: share image of a scholar's academic lineage.
 * Draws advisors, the scholar, academic siblings and students (by cohort) as one tall, print-like
 * image with a QR code back to their lineage page, for WeChat, WhatsApp, LinkedIn and the like.
 * Drawn in the browser from /api/lineage/<id>?share=1, which returns only what the public may see:
 * each person's "hide my advisors/students" choice applies (the owner's own included) and blocked
 * people are left out. Loaded with the tree page; assets/qrcode.js is fetched on demand. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  var W = 1080, M = 88, SCALE = 2;
  var SERIF = '"Iowan Old Style", Charter, "Bitstream Charter", "Palatino Linotype", Palatino, Georgia, "Noto Serif", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif';
  var SANS = '"Helvetica Neue", Inter, system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
  // Three looks. Same layout; paper, ink and the one accent colour differ.
  var THEMES = {
    ivory: { label: ["象牙", "Ivory"], bg: "#f6f1e7", bg2: "#efe7d6", ink: "#1f1b16", muted: "#776d60", accent: "#a17d2e", line: "#d6cab3",
      avBg: "#e8dfcc", avInk: "#5b4a2a", qrBox: false, serifTitle: true },
    midnight: { label: ["午夜", "Midnight"], bg: "#0d1424", bg2: "#1a2542", ink: "#f2ead8", muted: "#98a1b3", accent: "#cfae68", line: "#334063",
      avBg: "#1f2b4a", avInk: "#e6d3a3", qrBox: true, serifTitle: true },
    minimal: { label: ["简约", "Minimal"], bg: "#ffffff", bg2: "#f4f6fa", ink: "#111827", muted: "#6b7280", accent: "#1c4f9c", line: "#e3e7ee",
      avBg: "#eef2f8", avInk: "#1c4f9c", qrBox: false, serifTitle: false },
  };
  var MAX = { advisors: 8, siblings: 40, students: 50 };

  function F(t, style, size, serif) { return style + " " + size + "px " + (serif ? SERIF : SANS); }
  function fit(c, s, w) {
    s = String(s || "");
    if (c.measureText(s).width <= w) return s;
    while (s.length > 1 && c.measureText(s + "…").width > w) s = s.slice(0, -1);
    return s + "…";
  }
  // Letter-spaced small caps, drawn by hand (canvas letterSpacing isn't everywhere yet).
  function spacedWidth(c, s, sp) { var w = 0; for (var i = 0; i < s.length; i++) w += c.measureText(s[i]).width + (i ? sp : 0); return w; }
  function spaced(c, s, x, y, sp, align) {
    var w = spacedWidth(c, s, sp), cx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    c.textAlign = "left";
    for (var i = 0; i < s.length; i++) { c.fillText(s[i], cx, y); cx += c.measureText(s[i]).width + sp; }
    return w;
  }
  function caps(s) { return CN.lang === "zh" ? s : s.toUpperCase(); }
  function initials(name) {
    var s = String(name || "?").replace(/\(.*?\)/g, "").trim();
    if (/[㐀-鿿]/.test(s)) return s.charAt(0);
    var p = s.split(/\s+/).filter(Boolean);
    return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }
  function yearShort(c) { return c ? (CN.lang === "zh" ? String(c).slice(2) + "级" : "’" + String(c).slice(2)) : ""; }
  function degreeName(d) { return CN.cohortText(null, d); }

  // Avatars come from our own /uploads (same origin, or CORS for the app). Any that fail are drawn as initials.
  function loadImages(people) {
    var out = {};
    return Promise.all(people.filter(function (p) { return p.avatar; }).map(function (p) {
      return new Promise(function (done) {
        var img = new Image(), t = setTimeout(done, 5000);
        img.crossOrigin = "anonymous";
        img.onload = function () { clearTimeout(t); out[p.id] = img; done(); };
        img.onerror = function () { clearTimeout(t); done(); };
        img.src = CN.asset(p.avatar);
      });
    })).then(function () { return out; });
  }

  function avatar(c, t, imgs, p, cx, cy, d, ring) {
    var r = d / 2, img = !p.placeholder && imgs[p.id];
    c.save();
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
    if (img) {
      c.save(); c.clip();
      var s = Math.min(img.naturalWidth, img.naturalHeight);
      c.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, cx - r, cy - r, d, d);
      c.restore();
    } else {
      c.fillStyle = p.placeholder ? t.bg : t.avBg; c.fill();
      c.fillStyle = p.placeholder ? t.muted : t.avInk; c.font = F(t, "400", Math.round(d * (initials(p.name).length > 1 ? 0.34 : 0.42)), true);
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(initials(p.name), cx, cy + d * 0.03);
    }
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
    c.lineWidth = p.placeholder ? 2 : 1.5; c.strokeStyle = p.placeholder ? t.muted : t.line;
    if (p.placeholder) c.setLineDash([6, 6]);
    c.stroke(); c.setLineDash([]);
    if (ring) { c.beginPath(); c.arc(cx, cy, r + 12, 0, Math.PI * 2); c.lineWidth = 2; c.strokeStyle = t.accent; c.stroke(); }
    c.restore();
  }

  // Lay everything out once to learn the height, then draw for real.
  function render(data, theme, imgs, qr) {
    var t = THEMES[theme] || THEMES.ivory, ops = [], y = 0, inner = W - M * 2, CX = W / 2;
    function op(f) { ops.push(f); }
    var u = data.user;
    var advisors = data.advisors.slice(0, MAX.advisors), sibs = (data.siblings || []).slice(0, MAX.siblings), students = data.students.slice(0, MAX.students);
    var ns = { a: data.advisors.length, s: (data.siblings || []).length, st: data.students.length };

    // Masthead
    op(function (c) {
      c.fillStyle = t.ink; c.font = F(t, "600", 20); c.textBaseline = "alphabetic";
      spaced(c, "CONFEINE", M, 96, 7);
      c.fillStyle = t.muted; c.font = F(t, "500", 18);
      spaced(c, caps(L("学术谱系", "Academic Lineage")), W - M, 96, CN.lang === "zh" ? 6 : 5, "right");
      c.fillStyle = t.line; c.fillRect(M, 124, inner, 1.5);
    });

    // Title
    op(function (c) {
      c.textBaseline = "alphabetic"; c.fillStyle = t.accent; c.font = F(t, "600", 20);
      spaced(c, caps(L("学术传承", "The academic lineage of")), CX, 234, CN.lang === "zh" ? 10 : 5, "center");
      c.fillStyle = t.ink; c.font = F(t, t.serifTitle ? "400" : "600", 86, t.serifTitle); c.textAlign = "center";
      c.fillText(fit(c, u.name, inner), CX, 336);
      c.fillStyle = t.muted; c.font = F(t, t.serifTitle ? "italic 400" : "400", 30, t.serifTitle);
      c.fillText(fit(c, [u.title, u.institution].filter(Boolean).join(", "), inner), CX, 392);
      ornament(c, t, CX, 446);
    });
    y = 500;

    // Numbers
    var stats = [[ns.a, L("位导师", ns.a === 1 ? "Advisor" : "Advisors")], [ns.s, L("位同门", ns.s === 1 ? "Academic sibling" : "Academic siblings")], [ns.st, L("位学生", ns.st === 1 ? "Student" : "Students")]]
      .filter(function (s) { return s[0] > 0; });
    if (stats.length) {
      var sy = y, cw = inner / stats.length;
      op(function (c) {
        stats.forEach(function (s, i) {
          var x = M + cw * i + cw / 2;
          c.textAlign = "center"; c.textBaseline = "alphabetic";
          c.fillStyle = t.ink; c.font = F(t, "400", 64, true); c.fillText(String(s[0]), x, sy + 64);
          c.fillStyle = t.muted; c.font = F(t, "500", 17); spaced(c, caps(s[1]), x, sy + 104, 3, "center");
          if (i) { c.fillStyle = t.line; c.fillRect(M + cw * i, sy + 10, 1.5, 100); }
        });
      });
      y += 200;
    }

    function label(text) {
      var yy = y;
      op(function (c) {
        c.font = F(t, "600", 19); c.fillStyle = t.accent; c.textBaseline = "alphabetic";
        var w = spaced(c, caps(text), CX, yy, 5, "center");
        c.fillStyle = t.line; c.fillRect(M, yy - 7, CX - w / 2 - 28 - M, 1.5); c.fillRect(CX + w / 2 + 28, yy - 7, W - M - (CX + w / 2 + 28), 1.5);
      });
      y += 40;
    }
    function vline(x, y1, y2) { op(function (c) { c.fillStyle = t.accent; c.globalAlpha = 0.55; c.fillRect(x - 1, y1, 2, y2 - y1); }); }

    // A centred row of people: avatar, name, a small line under it. Returns the avatar centres.
    function people(list, perRow, d, nameSize, sub) {
      var tops = [], rowH = d + 104;
      for (var i = 0; i < list.length; i += perRow) {
        var row = list.slice(i, i + perRow), slot = inner / perRow, x0 = CX - (row.length * slot) / 2, yy = y;
        row.forEach(function (p, j) {
          var cx = x0 + slot * j + slot / 2;
          tops.push({ x: cx, y: yy, bottom: yy + rowH - 20 });
          op(function (c) {
            avatar(c, t, imgs, p, cx, yy + d / 2, d);
            c.textAlign = "center"; c.textBaseline = "alphabetic";
            c.fillStyle = t.ink; c.font = F(t, "400", nameSize, true); c.fillText(fit(c, p.name, slot - 16), cx, yy + d + 44);
            var s = sub(p);
            if (s) { c.fillStyle = p.placeholder ? t.accent : t.muted; c.font = F(t, p.placeholder ? "italic 400" : "400", 19, p.placeholder); c.fillText(fit(c, s, slot - 16), cx, yy + d + 76); }
          });
        });
        y += rowH;
      }
      return tops;
    }
    function moreLine(n) {
      if (n <= 0) return;
      var yy = y + 10;
      op(function (c) { c.textAlign = "center"; c.fillStyle = t.muted; c.font = F(t, "italic 400", 24, true); c.fillText(L("还有 " + n + " 位，见完整谱系", "and " + n + " more in the full lineage"), CX, yy); });
      y += 50;
    }
    var invited = function (p) { return p.placeholder ? L("尚未加入", "Not yet on Confeine") : ""; };

    // Advisors, joined to the scholar by thin lines
    var advBottoms = [];
    if (advisors.length) {
      label(L("导师", ns.a === 1 ? "Advisor" : "Advisors"));
      y += 14;
      advBottoms = people(advisors, Math.min(advisors.length, 4), 112, 30, function (p) { return invited(p) || p.institution || ""; });
      moreLine(ns.a - advisors.length);
    }

    // The scholar
    var meD = 176, meTop = y + 60;
    if (advBottoms.length) {
      var busY = meTop - 30, lastRow = advBottoms.filter(function (b) { return b.y === advBottoms[advBottoms.length - 1].y; });
      var xs = lastRow.map(function (b) { return b.x; });
      lastRow.forEach(function (b) { vline(b.x, b.bottom, busY); });
      if (xs.length > 1) op(function (c) { c.fillStyle = t.accent; c.globalAlpha = 0.55; c.fillRect(Math.min.apply(null, xs), busY - 1, Math.max.apply(null, xs) - Math.min.apply(null, xs), 2); });
      vline(CX, busY, meTop - 12);
    }
    op(function (c) {
      avatar(c, t, imgs, u, CX, meTop + meD / 2 + 12, meD, true);
      c.textAlign = "center"; c.textBaseline = "alphabetic";
      c.fillStyle = t.ink; c.font = F(t, "400", 48, true); c.fillText(fit(c, u.name, inner), CX, meTop + meD + 84);
      var ct = CN.cohortText(u.cohort, u.degree);
      c.fillStyle = t.accent; c.font = F(t, "600", 18);
      if (ct) spaced(c, caps(ct), CX, meTop + meD + 124, 3, "center");
    });
    y = meTop + meD + 150;

    // Academic siblings: a line of names, like a book's dedication
    if (sibs.length) {
      y += 50;
      label(L("同门", ns.s === 1 ? "Academic sibling" : "Academic siblings"));
      var meas = document.createElement("canvas").getContext("2d"), lines = [[]], lw = 0, sep = "  ·  ";
      meas.font = F(t, "400", 28, true);
      var sepW = meas.measureText(sep).width;
      sibs.forEach(function (p) {
        meas.font = F(t, "400", 28, true); var w = meas.measureText(p.name).width;
        meas.font = F(t, "400", 22); w += p.cohort ? meas.measureText(" " + yearShort(p.cohort)).width : 0;
        var add = (lines[lines.length - 1].length ? sepW : 0) + w;
        if (lw + add > inner && lines[lines.length - 1].length) { lines.push([]); lw = 0; add = w; }
        lines[lines.length - 1].push({ p: p, w: w }); lw += add;
      });
      lines.forEach(function (ln) {
        var yy = y + 10, total = ln.reduce(function (s, it, i) { return s + it.w + (i ? sepW : 0); }, 0);
        op(function (c) {
          var x = CX - total / 2; c.textAlign = "left"; c.textBaseline = "alphabetic";
          ln.forEach(function (it, i) {
            if (i) { c.fillStyle = t.accent; c.font = F(t, "400", 28, true); c.fillText(sep, x, yy); x += sepW; }
            c.fillStyle = t.ink; c.font = F(t, "400", 28, true); c.fillText(it.p.name, x, yy); var nw = c.measureText(it.p.name).width;
            if (it.p.cohort) { c.fillStyle = t.muted; c.font = F(t, "400", 22); c.fillText(" " + yearShort(it.p.cohort), x + nw, yy); }
            x += it.w;
          });
        });
        y += 50;
      });
      moreLine(ns.s - sibs.length);
    }

    // Students, by cohort, newest first
    if (students.length) {
      var spineTop = y - (sibs.length ? 0 : 20);
      y += 50;
      if (!sibs.length) vline(CX, spineTop, y - 34);
      label(L("学生", ns.st === 1 ? "Student" : "Students"));
      var groups = [], at = {};
      students.forEach(function (p) { var k = p.cohort || 0; if (!(k in at)) { at[k] = groups.length; groups.push({ cohort: k, people: [] }); } groups[at[k]].people.push(p); });
      groups.sort(function (a, b) { return (b.cohort || -1) - (a.cohort || -1); });
      groups.forEach(function (g, gi) {
        if (gi) y += 26;
        var degs = g.people.map(function (p) { return p.degree; }), same = degs.every(function (d) { return d === degs[0]; });
        if (groups.length > 1 || g.cohort) {
          var head = g.cohort ? L(g.cohort + " 级", "Class of " + g.cohort) + (same && degs[0] ? "  ·  " + degreeName(degs[0]) : "") : L("未填写届次", "Cohort not specified");
          var yy = y + 8;
          op(function (c) { c.fillStyle = t.muted; c.font = F(t, "500", 17); c.textBaseline = "alphabetic"; spaced(c, caps(head), CX, yy, 3, "center"); });
          y += 38;
        }
        people(g.people, 5, 92, 25, function (p) { return invited(p) || (same ? "" : degreeName(p.degree)); });
        y += 6;
      });
      moreLine(ns.st - students.length);
    }

    if (!ns.a && !ns.st && !sibs.length) {
      var ey = y + 40;
      op(function (c) { c.textAlign = "center"; c.fillStyle = t.muted; c.font = F(t, "italic 400", 30, true); c.fillText(L("每一条学术谱系，皆源于此。", "Every lineage begins somewhere."), CX, ey); });
      y += 80;
    }

    // Colophon: QR code back to the lineage page
    y += 60;
    var fy = y, qs = 196;
    op(function (c) {
      c.fillStyle = t.line; c.fillRect(M, fy, inner, 1.5);
      var qx = W - M - qs, qy = fy + 56;
      if (t.qrBox) { c.fillStyle = "#ffffff"; c.beginPath(); c.rect(qx - 14, qy - 14, qs + 28, qs + 28); c.fill(); }
      drawQr(c, qr, qx, qy, qs, t.qrBox ? "#0d1424" : t.ink);
      var tw = qx - M - 60;
      c.textAlign = "left"; c.textBaseline = "alphabetic";
      c.fillStyle = t.ink; c.font = F(t, "400", 38, true); c.fillText(fit(c, L("扫码查看完整谱系", "Scan to view the full lineage"), tw), M, qy + 44);
      c.fillStyle = t.muted; c.font = F(t, "400", 22);
      wrap(c, L("了解同门学者，以及他们即将参加的学术会议。", "Discover the scholars who share your academic lineage and the conferences they will attend."), M, qy + 92, tw, 32, 2);
      c.fillStyle = t.accent; c.font = F(t, "600", 20); spaced(c, qr.text.replace(/^https?:\/\//, ""), M, qy + 190, 1);
    });
    y += 56 + qs + 72;

    var canvas = document.createElement("canvas");
    canvas.width = W * SCALE; canvas.height = Math.ceil(y) * SCALE;
    var ctx = canvas.getContext("2d");
    ctx.scale(SCALE, SCALE);
    background(ctx, t, Math.ceil(y));
    ops.forEach(function (f) { ctx.save(); f(ctx); ctx.restore(); });
    return canvas;
  }

  function background(c, t, h) {
    c.fillStyle = t.bg; c.fillRect(0, 0, W, h);
    var g = c.createRadialGradient(W / 2, 0, 40, W / 2, 0, W * 1.1);
    g.addColorStop(0, t.bg2); g.addColorStop(1, t.bg);
    c.globalAlpha = 0.9; c.fillStyle = g; c.fillRect(0, 0, W, Math.min(h, 1400)); c.globalAlpha = 1;
    c.strokeStyle = t.line; c.lineWidth = 1.5; c.strokeRect(28, 28, W - 56, h - 56);
  }
  function ornament(c, t, x, y) {
    c.fillStyle = t.accent;
    c.fillRect(x - 90, y - 0.75, 70, 1.5); c.fillRect(x + 20, y - 0.75, 70, 1.5);
    c.save(); c.translate(x, y); c.rotate(Math.PI / 4); c.fillRect(-5, -5, 10, 10); c.restore();
  }
  function wrap(c, text, x, y, w, lh, maxLines) {
    var words = CN.lang === "zh" ? text.split("") : text.split(" "), line = "", n = 0, joiner = CN.lang === "zh" ? "" : " ";
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + joiner + words[i] : words[i];
      if (c.measureText(test).width > w && line) { c.fillText(line, x, y + n * lh); n++; line = words[i]; if (n >= maxLines) return; }
      else line = test;
    }
    if (line && n < maxLines) c.fillText(line, x, y + n * lh);
  }

  function makeQr(text) {
    var q = window.qrcode(0, "M");
    q.addData(text); q.make();
    return { text: text, n: q.getModuleCount(), dark: function (r, c) { return q.isDark(r, c); } };
  }
  function drawQr(c, qr, x, y, s, color) {
    var m = s / qr.n;
    c.fillStyle = color;
    for (var r = 0; r < qr.n; r++) for (var k = 0; k < qr.n; k++) if (qr.dark(r, k)) c.fillRect(x + k * m, y + r * m, m + 0.4, m + 0.4);
  }
  function makeQr(text) {
    var q = window.qrcode(0, "M");
    q.addData(text); q.make();
    return { text: text, n: q.getModuleCount(), dark: function (r, c) { return q.isDark(r, c); } };
  }
  function drawQr(c, qr, x, y, s) {
    var m = s / qr.n;
    c.fillStyle = "#16213a";
    for (var r = 0; r < qr.n; r++) for (var k = 0; k < qr.n; k++) if (qr.dark(r, k)) c.fillRect(Math.floor(x + k * m), Math.floor(y + r * m), Math.ceil(m), Math.ceil(m));
  }

  function loadScript(src) {
    return new Promise(function (ok, bad) {
      if (window.qrcode) return ok();
      var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
  }

  function treeLink(id) { return (CN.API || location.origin) + "/t/" + id; }

  // Open the share dialog for a scholar's tree.
  CN.shareTree = function (id) {
    var theme = CN.store("confeine.shareTheme") || "ivory";
    if (!THEMES[theme]) theme = "ivory";
    var d = document.createElement("dialog");
    // In the app the WebView can neither download nor share files itself: the system share sheet does both.
    var native = !!(CN.mobile && CN.mobile.canShareFiles);
    d.className = "share-dialog";
    d.innerHTML = '<div class="share-box"><div class="share-top"><h2>' + esc(L("分享学术谱系", "Share your academic lineage")) + '</h2><button class="linkbtn" data-close aria-label="' + esc(L("关闭", "Close")) + '">✕</button></div>' +
      '<div class="share-themes" role="radiogroup">' + Object.keys(THEMES).map(function (k) {
        return '<button type="button" role="radio" data-theme="' + k + '" aria-checked="' + (k === theme) + '"><i style="background:' + THEMES[k].bg + ";border-color:" + THEMES[k].accent + '"></i>' + esc(L(THEMES[k].label[0], THEMES[k].label[1])) + "</button>";
      }).join("") + "</div>" +
      '<div class="share-preview"><p class="muted">' + esc(L("正在生成…", "Generating…")) + "</p></div>" +
      '<p class="muted small share-hint">' + esc(native
        ? L("点击“分享或保存”，可发送到微信、WhatsApp 等应用，或保存到相册。图片仅包含已公开的导师、同门及学生。", "Tap “Share or save” to send the image to WhatsApp, WeChat and other apps, or to save it to your photos. Only advisors, lab-mates and students who are publicly visible are shown.")
        : L("长按图片即可保存或发送（微信中同样适用）。图片仅包含已公开的导师、同门及学生。", "Press and hold the image to save or send it. Only advisors, lab-mates and students who are publicly visible are shown.")) + "</p>" +
      '<div class="row-actions"><button class="btn sun" data-act="share" hidden>' + esc(native ? L("分享或保存", "Share or save") : L("分享", "Share")) + "</button>" +
      (native ? "" : '<a class="btn" data-act="save" download="confeine-lineage.jpg">' + esc(L("保存图片", "Save image")) + "</a>") +
      '<button class="btn ghost" data-act="copy">' + esc(L("复制链接", "Copy link")) + "</button></div></div>";
    document.body.appendChild(d);
    d.addEventListener("close", function () { d.remove(); });
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
    d.showModal();

    var preview = d.querySelector(".share-preview"), save = d.querySelector('[data-act="save"]') || document.createElement("a"), shareBtn = d.querySelector('[data-act="share"]');
    var data, imgs, qr, blob;
    var link = treeLink(id);
    function draw() {
      var canvas = render(data, theme, imgs, qr), url;
      try { url = canvas.toDataURL("image/jpeg", 0.92); } catch (e) { imgs = {}; canvas = render(data, theme, imgs, qr); url = canvas.toDataURL("image/jpeg", 0.92); } // a tainted avatar: draw initials instead
      preview.innerHTML = '<img alt="' + esc(L(data.user.name + " 的学术谱系", "The academic lineage of " + data.user.name)) + '" src="' + url + '">';
      save.href = url;
      save.download = "confeine-" + (data.user.name || "tree").replace(/[\\/:*?"<>|\s]+/g, "-") + ".jpg";
      blob = null;
      canvas.toBlob(function (b) {
        blob = b;
        var file = b && new File([b], save.download, { type: "image/jpeg" });
        shareBtn.hidden = !(file && (native || (navigator.canShare && navigator.canShare({ files: [file] }))));
      }, "image/jpeg", 0.92);
    }
    Promise.all([CN.api("GET", "/api/lineage/" + id + "?share=1"), loadScript("assets/qrcode.js")]).then(function (r) {
      data = r[0];
      qr = makeQr(link);
      var people = [data.user].concat(data.advisors, data.students, data.siblings || []).filter(function (p) { return !p.placeholder; });
      return loadImages(people);
    }).then(function (m) { imgs = m; draw(); }).catch(function (e) { preview.innerHTML = '<p class="bad">' + esc(CN.errText(e)) + "</p>"; });

    d.querySelector(".share-themes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-theme]"); if (!b || !data) return;
      theme = b.dataset.theme; CN.store("confeine.shareTheme", theme);
      d.querySelectorAll("[data-theme]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      draw();
    });
    shareBtn.addEventListener("click", function () {
      if (!blob) return;
      var title = L(data.user.name + " 的学术谱系", "The academic lineage of " + data.user.name);
      if (native) {
        CN.mobile.shareImage(blob, save.download, title, link).catch(function () { CN.toast(L("无法打开分享面板，请稍后重试。", "The share sheet could not be opened. Please try again."), "bad"); });
        return;
      }
      var file = new File([blob], save.download, { type: "image/jpeg" });
      navigator.share({ files: [file], title: title, text: link }).catch(function () {});
    });
    d.querySelector('[data-act="copy"]').addEventListener("click", function () {
      var done = function () { CN.toast(L("链接已复制", "Link copied")); };
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { prompt(L("复制链接", "Copy link"), link); });
      else prompt(L("复制链接", "Copy link"), link);
    });
  };
  CN.shareTree.render = render; // for previews and tests
  CN.shareTree.THEMES = THEMES;
})();
