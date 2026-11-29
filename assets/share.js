/* Confeine: "我的师门" share image.
 * Draws a scholar's family tree (advisors, the scholar, 同门, students by cohort) onto one tall image
 * with a QR code back to their tree, for WeChat Moments, group chats and the like. Drawn in the
 * browser from /api/lineage/<id>?share=1, which returns only what the public may see: each person's
 * "hide my advisors/students" choice applies (the owner's own included) and blocked people are left out.
 * Loaded on demand from the tree page, together with assets/qrcode.js. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  var W = 1080, PAD = 72;
  // Three looks to choose from. Same layout; colours, fonts and the little decorations differ.
  var SANS = 'system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  var SERIF = '"Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "SimSun", Georgia, serif';
  var THEMES = {
    clear: { label: ["清爽", "Clear"], bg: "#ffffff", head: "#e8f0fc", ink: "#16213a", muted: "#5c6a80", accent: "#1c4f9c", accent2: "#f5ad12",
      card: "#f3f7fd", line: "#c9d6ea", me: "#fff1c9", font: SANS, title: SANS },
    navy: { label: ["墨蓝", "Navy"], bg: "#14213d", head: "#0e1830", ink: "#f6f0e1", muted: "#a9b3c7", accent: "#e0b04b", accent2: "#e0b04b",
      card: "#1d2d50", line: "#3a4c75", me: "#2a3c66", font: SANS, title: SERIF },
    paper: { label: ["宣纸", "Paper"], bg: "#f6efe2", head: "#efe4cf", ink: "#2b2118", muted: "#7a6a58", accent: "#b23a2a", accent2: "#b23a2a",
      card: "#fbf6ec", line: "#d8c7a8", me: "#f3e2c8", font: SERIF, title: SERIF },
  };
  var AV = ["#1c4f9c", "#11905c", "#c0570b", "#7b4bb7", "#b42335", "#0f7c8c", "#8a6d1d"];
  var MAX = { advisors: 8, siblings: 30, students: 48 };

  function font(t, weight, size, title) { return weight + " " + size + "px " + (title ? t.title : t.font); }
  // Shorten text with "…" until it fits.
  function fit(ctx, s, w) {
    s = String(s || "");
    if (ctx.measureText(s).width <= w) return s;
    while (s.length > 1 && ctx.measureText(s + "…").width > w) s = s.slice(0, -1);
    return s + "…";
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // Avatars come from our own /uploads (same origin, or CORS for the app). Any that fail are drawn as initials.
  function loadImages(people) {
    var out = {};
    return Promise.all(people.filter(function (p) { return p.avatar && !out[p.id]; }).map(function (p) {
      return new Promise(function (done) {
        var img = new Image(), t = setTimeout(done, 5000);
        img.crossOrigin = "anonymous";
        img.onload = function () { clearTimeout(t); out[p.id] = img; done(); };
        img.onerror = function () { clearTimeout(t); done(); };
        img.src = CN.asset(p.avatar);
      });
    })).then(function () { return out; });
  }

  function avatar(ctx, t, imgs, p, x, y, d) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); ctx.closePath();
    var img = !p.placeholder && imgs[p.id];
    if (img) {
      ctx.clip();
      var s = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, x, y, d, d);
    } else {
      ctx.fillStyle = p.placeholder ? t.line : AV[(p.id || 0) % AV.length];
      ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.font = font(t, 600, Math.round(d * 0.42)); ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText((p.name || "?").trim().charAt(0).toUpperCase(), x + d / 2, y + d / 2 + 1);
    }
    ctx.restore();
  }

  function cohortShort(c) { return c ? L(String(c).slice(2) + "级", "'" + String(c).slice(2)) : ""; }

  // Lay everything out once to learn the height, then draw for real.
  function render(data, theme, imgs, qr) {
    var t = THEMES[theme] || THEMES.clear;
    var ops = [], y = 0;
    function op(f) { ops.push(f); }
    var u = data.user;
    var advisors = data.advisors.slice(0, MAX.advisors), sibs = (data.siblings || []).slice(0, MAX.siblings), students = data.students.slice(0, MAX.students);
    var inner = W - PAD * 2;

    // Header
    var headH = 300;
    op(function (c) {
      c.fillStyle = t.head; c.fillRect(0, 0, W, headH);
      c.textAlign = "left"; c.textBaseline = "alphabetic";
      c.fillStyle = t.accent; c.font = font(t, 700, 30, true); c.fillText("Confeine", PAD, 92);
      c.fillStyle = t.muted; c.font = font(t, 500, 26); c.textAlign = "right"; c.fillText(L("学术谱系", "Academic family tree"), W - PAD, 92);
      c.textAlign = "left"; c.fillStyle = t.ink; c.font = font(t, 800, 68, true);
      c.fillText(fit(c, L(u.name + " 的师门", u.name + "’s academic family"), inner - (theme === "paper" ? 120 : 0)), PAD, 190);
      c.fillStyle = t.muted; c.font = font(t, 400, 30);
      c.fillText(fit(c, [u.title, u.institution].filter(Boolean).join(" · "), inner - (theme === "paper" ? 120 : 0)), PAD, 246);
      if (theme === "paper") seal(c, t, W - PAD - 104, 132, 104);
      if (theme === "navy") { c.fillStyle = t.accent; c.fillRect(PAD, headH - 6, 120, 6); }
      if (theme === "clear") { c.fillStyle = t.accent2; c.fillRect(0, headH - 8, W, 8); }
    });
    y = headH + 56;

    function heading(text, n) {
      var yy = y;
      op(function (c) {
        c.textAlign = "left"; c.textBaseline = "alphabetic";
        c.fillStyle = t.accent; c.fillRect(PAD, yy - 30, 8, 36);
        c.fillStyle = t.ink; c.font = font(t, 700, 38, true); c.fillText(text, PAD + 24, yy);
        if (n) { var w = c.measureText(text).width; c.fillStyle = t.muted; c.font = font(t, 500, 28); c.fillText(String(n), PAD + 24 + w + 16, yy); }
      });
      y += 36;
    }
    function connector() {
      var yy = y;
      op(function (c) { c.strokeStyle = t.line; c.lineWidth = 4; c.setLineDash([2, 10]); c.lineCap = "round"; c.beginPath(); c.moveTo(W / 2, yy); c.lineTo(W / 2, yy + 56); c.stroke(); c.setLineDash([]); });
      y += 56;
    }
    // A grid of people cards: avatar, name, a small line under it.
    function grid(list, cols, sub) {
      var gap = 20, cw = (inner - gap * (cols - 1)) / cols, ch = cols <= 2 ? 132 : 210, d = cols <= 2 ? 84 : 88;
      list.forEach(function (p, i) {
        var col = i % cols, row = Math.floor(i / cols), x = PAD + col * (cw + gap), yy = y + row * (ch + gap);
        op(function (c) {
          c.fillStyle = t.card; rrect(c, x, yy, cw, ch, 22); c.fill();
          if (p.placeholder) { c.strokeStyle = t.line; c.lineWidth = 3; c.setLineDash([10, 8]); rrect(c, x + 1.5, yy + 1.5, cw - 3, ch - 3, 21); c.stroke(); c.setLineDash([]); }
          var line = sub(p);
          if (cols <= 2) {
            avatar(c, t, imgs, p, x + 24, yy + (ch - d) / 2, d);
            var tx = x + 24 + d + 22, tw = cw - (tx - x) - 20;
            c.textAlign = "left"; c.textBaseline = "alphabetic";
            c.fillStyle = t.ink; c.font = font(t, 700, 34); c.fillText(fit(c, p.name, tw), tx, yy + (line ? 62 : 78));
            if (line) { c.fillStyle = t.muted; c.font = font(t, 400, 24); c.fillText(fit(c, line, tw), tx, yy + 100); }
          } else {
            avatar(c, t, imgs, p, x + (cw - d) / 2, yy + 22, d);
            c.textAlign = "center"; c.textBaseline = "alphabetic";
            c.fillStyle = t.ink; c.font = font(t, 700, 28); c.fillText(fit(c, p.name, cw - 20), x + cw / 2, yy + 146);
            if (line) { c.fillStyle = t.muted; c.font = font(t, 400, 21); c.fillText(fit(c, line, cw - 20), x + cw / 2, yy + 182); }
          }
        });
      });
      y += Math.ceil(list.length / cols) * (ch + gap) - gap;
    }
    function more(n) {
      if (n <= 0) return;
      var yy = y + 44;
      op(function (c) { c.textAlign = "center"; c.fillStyle = t.muted; c.font = font(t, 500, 26); c.fillText(L("还有 " + n + " 位，扫码查看全部", n + " more: scan to see everyone"), W / 2, yy); });
      y += 60;
    }
    var phLine = function (p) { return p.placeholder ? L("待加入 Confeine", "Not on Confeine yet") : ""; };

    // Advisors
    if (advisors.length) {
      heading(L("导师", "Advisors"), data.advisors.length);
      y += 4;
      grid(advisors, advisors.length === 1 ? 1 : 2, function (p) { return phLine(p) || p.institution || ""; });
      more(data.advisors.length - advisors.length);
      y += 20; connector();
    }

    // The scholar
    (function () {
      var yy = y, h = 220, d = 150;
      op(function (c) {
        c.fillStyle = t.me; rrect(c, PAD, yy, inner, h, 30); c.fill();
        c.strokeStyle = t.accent2; c.lineWidth = 4; rrect(c, PAD + 2, yy + 2, inner - 4, h - 4, 28); c.stroke();
        avatar(c, t, imgs, u, PAD + 36, yy + (h - d) / 2, d);
        var tx = PAD + 36 + d + 34, tw = inner - (tx - PAD) - 30;
        c.textAlign = "left"; c.textBaseline = "alphabetic";
        c.fillStyle = t.ink; c.font = font(t, 800, 50, true); c.fillText(fit(c, u.name, tw), tx, yy + 92);
        c.fillStyle = t.muted; c.font = font(t, 400, 28); c.fillText(fit(c, u.institution || "", tw), tx, yy + 140);
        var ct = CN.cohortText(u.cohort, u.degree);
        if (ct) { c.fillStyle = t.accent; c.font = font(t, 600, 26); c.fillText(fit(c, ct, tw), tx, yy + 182); }
      });
      y += h;
    })();

    // 同门: a flowing row of small chips
    if (sibs.length) {
      y += 52;
      heading(L("同门", "Academic siblings"), data.siblings.length);
      y += 4;
      var x = PAD, rowH = 76, gap = 16;
      var meas = document.createElement("canvas").getContext("2d");
      sibs.forEach(function (p) {
        meas.font = font(t, 600, 28);
        var label = p.name + (p.cohort ? " " + cohortShort(p.cohort) : "");
        var w = Math.min(inner, 22 + 52 + 14 + meas.measureText(label).width + 26);
        if (x + w > PAD + inner) { x = PAD; y += rowH + gap; }
        var xx = x, yy = y;
        op(function (c) {
          c.fillStyle = t.card; rrect(c, xx, yy, w, rowH, rowH / 2); c.fill();
          avatar(c, t, imgs, p, xx + 12, yy + 12, 52);
          c.textAlign = "left"; c.textBaseline = "middle"; c.fillStyle = t.ink; c.font = font(t, 600, 28);
          c.fillText(fit(c, p.name, w - 120), xx + 78, yy + rowH / 2 + 1);
          if (p.cohort) { var nw = c.measureText(fit(c, p.name, w - 120)).width; c.fillStyle = t.muted; c.font = font(t, 400, 24); c.fillText(cohortShort(p.cohort), xx + 78 + nw + 10, yy + rowH / 2 + 1); }
        });
        x += w + gap;
      });
      y += rowH;
      more(data.siblings.length - sibs.length);
    }

    // Students, by cohort, newest first
    if (students.length) {
      y += 20; connector();
      heading(L("学生", "Students"), data.students.length);
      var groups = [], at = {};
      students.forEach(function (p) { var k = p.cohort || 0; if (!(k in at)) { at[k] = groups.length; groups.push({ cohort: k, people: [] }); } groups[at[k]].people.push(p); });
      groups.sort(function (a, b) { return (b.cohort || -1) - (a.cohort || -1); });
      groups.forEach(function (g, gi) {
        y += gi ? 64 : 48;
        var degs = g.people.map(function (p) { return p.degree; }), same = degs.every(function (d) { return d === degs[0]; });
        var head = g.cohort ? CN.cohortText(g.cohort, same ? degs[0] : "") : L("未填届次", "Year not given");
        if (groups.length > 1 || g.cohort) {
          var yy = y;
          op(function (c) {
            c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillStyle = t.accent; c.font = font(t, 700, 28); c.fillText(head, PAD, yy);
            var w = c.measureText(head).width; c.fillStyle = t.muted; c.font = font(t, 400, 24); c.fillText(L(g.people.length + " 人", String(g.people.length)), PAD + w + 14, yy);
            c.strokeStyle = t.line; c.lineWidth = 2; c.beginPath(); c.moveTo(PAD + w + 80, yy - 9); c.lineTo(W - PAD, yy - 9); c.stroke();
          });
          y += 24;
        } else y -= 16;
        grid(g.people, 4, function (p) { return phLine(p) || (same ? "" : CN.cohortText(null, p.degree)) || p.institution || ""; });
      });
      more(data.students.length - students.length);
    }

    if (!data.advisors.length && !data.students.length && !sibs.length) {
      var ey = y + 70;
      op(function (c) { c.textAlign = "center"; c.fillStyle = t.muted; c.font = font(t, 400, 30); c.fillText(L("师门还在壮大中，等你加入", "This family is still growing. Join it."), W / 2, ey); });
      y += 100;
    }

    // Footer: QR code back to the tree
    y += 80;
    var fy = y, qs = 220, fh = qs + 96;
    op(function (c) {
      c.fillStyle = t.head; c.fillRect(0, fy, W, fh + 40);
      var qx = W - PAD - qs, qy = fy + 48;
      c.fillStyle = "#ffffff"; rrect(c, qx - 14, qy - 14, qs + 28, qs + 28, 18); c.fill();
      drawQr(c, qr, qx, qy, qs);
      var tw = qx - PAD - 50;
      c.textAlign = "left"; c.textBaseline = "alphabetic";
      c.fillStyle = t.ink; c.font = font(t, 700, 36, true); c.fillText(fit(c, L("扫码查看完整谱系", "Scan to see the whole tree"), tw), PAD, qy + 52);
      c.fillStyle = t.muted; c.font = font(t, 400, 26);
      c.fillText(fit(c, L("在 Confeine 找到你的导师、同门和学生", "Find your advisors, siblings and students"), tw), PAD, qy + 104);
      c.fillText(fit(c, L("一起去开学术会议", "and go to conferences together"), tw), PAD, qy + 142);
      c.fillStyle = t.accent; c.font = font(t, 600, 26); c.fillText(fit(c, qr.text.replace(/^https?:\/\//, ""), tw), PAD, qy + 206);
    });
    y += fh + 40;

    var canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = Math.ceil(y);
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = t.bg; ctx.fillRect(0, 0, W, canvas.height);
    ops.forEach(function (f) { ctx.save(); f(ctx); ctx.restore(); });
    if (theme === "paper") { ctx.strokeStyle = t.line; ctx.lineWidth = 3; ctx.strokeRect(20, 20, W - 40, canvas.height - 40); ctx.lineWidth = 1; ctx.strokeRect(30, 30, W - 60, canvas.height - 60); }
    return canvas;
  }

  // A red square seal reading 师门, for the paper look.
  function seal(c, t, x, y, s) {
    c.save();
    c.translate(x + s / 2, y + s / 2); c.rotate(-0.05);
    c.fillStyle = t.accent; rrect(c, -s / 2, -s / 2, s, s, 10); c.fill();
    c.strokeStyle = t.bg; c.lineWidth = 3; rrect(c, -s / 2 + 8, -s / 2 + 8, s - 16, s - 16, 6); c.stroke();
    c.fillStyle = t.bg; c.font = "700 38px " + SERIF; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("师", 0, -20); c.fillText("门", 0, 22);
    c.restore();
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
    var theme = CN.store("confeine.shareTheme") || "clear";
    if (!THEMES[theme]) theme = "clear";
    var d = document.createElement("dialog");
    d.className = "share-dialog";
    d.innerHTML = '<div class="share-box"><div class="share-top"><h2>' + esc(L("分享师门图", "Share family tree")) + '</h2><button class="linkbtn" data-close aria-label="' + esc(L("关闭", "Close")) + '">✕</button></div>' +
      '<div class="share-themes" role="radiogroup">' + Object.keys(THEMES).map(function (k) {
        return '<button type="button" role="radio" data-theme="' + k + '" aria-checked="' + (k === theme) + '"><i style="background:' + THEMES[k].bg + ";border-color:" + THEMES[k].accent + '"></i>' + esc(L(THEMES[k].label[0], THEMES[k].label[1])) + "</button>";
      }).join("") + "</div>" +
      '<div class="share-preview"><p class="muted">' + esc(L("正在生成…", "Drawing…")) + "</p></div>" +
      '<p class="muted small share-hint">' + esc(L("在微信里：长按图片，可以发给朋友或保存到相册再发朋友圈。图上只有公开可见的导师、同门和学生。",
        "In WeChat: press and hold the image to send or save it. The image only shows advisors, siblings and students everyone can already see.")) + "</p>" +
      '<div class="row-actions"><button class="btn sun" data-act="share" hidden>' + esc(L("分享", "Share")) + '</button><a class="btn" data-act="save" download="confeine-tree.png">' + esc(L("保存图片", "Save image")) + "</a>" +
      '<button class="btn ghost" data-act="copy">' + esc(L("复制链接", "Copy link")) + "</button></div></div>";
    document.body.appendChild(d);
    d.addEventListener("close", function () { d.remove(); });
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
    d.showModal();

    var preview = d.querySelector(".share-preview"), save = d.querySelector('[data-act="save"]'), shareBtn = d.querySelector('[data-act="share"]');
    var data, imgs, qr, blob;
    var link = treeLink(id);
    function draw() {
      var canvas = render(data, theme, imgs, qr), url;
      try { url = canvas.toDataURL("image/png"); } catch (e) { imgs = {}; canvas = render(data, theme, imgs, qr); url = canvas.toDataURL("image/png"); } // a tainted avatar: draw initials instead
      preview.innerHTML = '<img alt="' + esc(L(data.user.name + " 的师门", data.user.name + "’s academic family")) + '" src="' + url + '">';
      save.href = url;
      save.download = "confeine-" + (data.user.name || "tree").replace(/[\\/:*?"<>|\s]+/g, "-") + ".png";
      blob = null;
      canvas.toBlob(function (b) {
        blob = b;
        var file = b && new File([b], save.download, { type: "image/png" });
        shareBtn.hidden = !(file && navigator.canShare && navigator.canShare({ files: [file] }));
      }, "image/png");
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
      var file = new File([blob], save.download, { type: "image/png" });
      navigator.share({ files: [file], title: L(data.user.name + " 的师门", data.user.name + "’s academic family"), text: link }).catch(function () {});
    });
    d.querySelector('[data-act="copy"]').addEventListener("click", function () {
      var done = function () { CN.toast(L("链接已复制", "Link copied")); };
      if (navigator.clipboard) navigator.clipboard.writeText(link).then(done, function () { prompt(L("复制这个链接", "Copy this link"), link); });
      else prompt(L("复制这个链接", "Copy this link"), link);
    });
  };
  CN.shareTree.render = render; // for previews and tests
  CN.shareTree.THEMES = THEMES;
})();
