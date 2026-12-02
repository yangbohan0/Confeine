/* Data center: the Analytics tab (aggregate usage statistics from /api/admin/analytics). Loaded only by admin.html. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;
  var C1 = "#2c6cd0", C2 = "#c98400"; // validated pair: blue for scholars, amber for visitors / interested
  var NS = "http://www.w3.org/2000/svg";

  function fmt(n) { return (n || 0).toLocaleString(CN.lang === "zh" ? "zh-CN" : "en-US"); }
  function pctOf(a, b) { return b ? (Math.round((a / b) * 1000) / 10) + "%" : "—"; }
  function delta(now, prev) {
    if (!prev && !now) return "";
    if (!prev) return '<span class="an-delta up">' + esc(L("新增", "new")) + "</span>";
    var d = Math.round(((now - prev) / prev) * 100);
    return '<span class="an-delta ' + (d > 0 ? "up" : d < 0 ? "down" : "") + '">' + (d > 0 ? "▲ " : d < 0 ? "▼ " : "") + Math.abs(d) + "%</span>";
  }
  function shortDay(d) {
    var p = d.split("-");
    return CN.lang === "zh" ? +p[1] + "月" + +p[2] + "日" : new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  }
  function niceMax(v) {
    if (v <= 4) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  // Long ranges are drawn by week so bars stay readable.
  function bucket(days, arrays) {
    if (days.length <= 92) return { labels: days.map(function (d) { return [d]; }), values: arrays };
    var labels = [], values = arrays.map(function () { return []; });
    for (var i = 0; i < days.length; i += 7) {
      labels.push(days.slice(i, i + 7));
      arrays.forEach(function (a, k) { values[k].push(a.slice(i, i + 7).reduce(function (s, x) { return s + x; }, 0)); });
    }
    return { labels: labels, values: values };
  }
  function spanLabel(ds) { return ds.length > 1 ? shortDay(ds[0]) + " – " + shortDay(ds[ds.length - 1]) : shortDay(ds[0]); }

  /* ---------- one tooltip for every chart ---------- */
  var tip;
  function showTip(e, html) {
    if (!tip) { tip = document.createElement("div"); tip.className = "an-tip"; document.body.appendChild(tip); }
    tip.innerHTML = html; tip.hidden = false;
    var r = tip.getBoundingClientRect(), x = e.clientX + 14, y = e.clientY - r.height - 10;
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
    if (y < 8) y = e.clientY + 16;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTip() { if (tip) tip.hidden = true; }

  function el(name, attrs) { var n = document.createElementNS(NS, name); for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }

  /* Time chart: one or two series on one axis, as bars (kind "bar") or lines. */
  function timeChart(box, opt) {
    var W = Math.max(box.clientWidth, 280), H = 210, padL = 34, padR = 8, padT = 10, padB = 26;
    var labels = opt.labels, series = opt.series, n = labels.length;
    var max = niceMax(Math.max.apply(null, series.reduce(function (a, s) { return a.concat(s.values); }, [1])));
    var iw = W - padL - padR, ih = H - padT - padB, step = iw / n;
    var y = function (v) { return padT + ih - (v / max) * ih; };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": opt.title || "" });
    [0, 0.5, 1].forEach(function (f) {
      var v = max * f;
      svg.appendChild(el("line", { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: f ? "an-grid" : "an-base" }));
      var t = el("text", { x: padL - 6, y: y(v) + 4, class: "an-ax", "text-anchor": "end" }); t.textContent = fmt(v); svg.appendChild(t);
    });
    var ticks = Math.min(n, W < 420 ? 3 : 5);
    for (var i = 0; i < ticks; i++) {
      var idx = ticks === 1 ? 0 : Math.round((i * (n - 1)) / (ticks - 1));
      var tx = el("text", { x: padL + step * idx + step / 2, y: H - 8, class: "an-ax", "text-anchor": i === 0 ? "start" : i === ticks - 1 ? "end" : "middle" });
      tx.textContent = shortDay(labels[idx][0]); svg.appendChild(tx);
    }
    if (opt.kind === "bar") {
      var bw = Math.max(Math.min(step - 2, 22), 1.5);
      series[0].values.forEach(function (v, k) {
        if (!v) return;
        var x = padL + step * k + (step - bw) / 2, top = y(v), h = padT + ih - top, r = Math.min(3, bw / 2, h);
        svg.appendChild(el("path", { d: "M" + x + "," + (top + h) + "V" + (top + r) + "q0,-" + r + " " + r + ",-" + r + "H" + (x + bw - r) + "q" + r + ",0 " + r + "," + r + "V" + (top + h) + "Z", fill: series[0].color }));
      });
    } else {
      series.forEach(function (s) {
        var d = s.values.map(function (v, k) { return (k ? "L" : "M") + (padL + step * k + step / 2).toFixed(1) + "," + y(v).toFixed(1); }).join("");
        svg.appendChild(el("path", { d: d, fill: "none", stroke: s.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      });
    }
    var cross = el("line", { y1: padT, y2: padT + ih, class: "an-cross", visibility: "hidden" });
    svg.appendChild(cross);
    var dots = series.map(function (s) { var c = el("circle", { r: 4, fill: s.color, stroke: "#fff", "stroke-width": 2, visibility: "hidden" }); svg.appendChild(c); return c; });
    var hit = el("rect", { x: padL, y: padT, width: iw, height: ih + padB, fill: "transparent" });
    svg.appendChild(hit);
    hit.addEventListener("mousemove", function (e) {
      var r = svg.getBoundingClientRect(), k = Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) * (W / r.width) - padL) / step)));
      var cx = padL + step * k + step / 2;
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
      series.forEach(function (s, j) {
        if (opt.kind === "bar") return;
        dots[j].setAttribute("cx", cx); dots[j].setAttribute("cy", y(s.values[k])); dots[j].setAttribute("visibility", "visible");
      });
      showTip(e, "<b>" + esc(spanLabel(labels[k])) + "</b>" + series.map(function (s) {
        return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + " <b>" + fmt(s.values[k]) + "</b></span>";
      }).join(""));
    });
    hit.addEventListener("mouseleave", function () { cross.setAttribute("visibility", "hidden"); dots.forEach(function (d) { d.setAttribute("visibility", "hidden"); }); hideTip(); });
    box.innerHTML = "";
    box.appendChild(svg);
  }

  /* Ranked list with thin bars: rows = [{ label, sub, parts: [{ n, color, name }] }]. */
  function rankBars(rows, empty) {
    if (!rows.length) return '<p class="muted small an-empty">' + esc(empty) + "</p>";
    var max = Math.max.apply(null, rows.map(function (r) { return r.parts.reduce(function (a, p) { return a + p.n; }, 0); }).concat([1]));
    return '<ol class="an-rank">' + rows.map(function (r) {
      var total = r.parts.reduce(function (a, p) { return a + p.n; }, 0);
      var tipHtml = "<b>" + esc(r.label) + "</b>" + r.parts.map(function (p) { return '<span><i style="background:' + p.color + '"></i>' + esc(p.name) + " <b>" + fmt(p.n) + "</b></span>"; }).join("");
      return '<li data-tip="' + esc(tipHtml) + '"><div class="an-rank-top"><span class="an-rank-l">' + (r.href ? '<a href="' + esc(r.href) + '" target="_blank" rel="noopener">' + esc(r.label) + "</a>" : esc(r.label)) +
        (r.sub ? ' <small class="muted">' + esc(r.sub) + "</small>" : "") + '</span><b>' + fmt(total) + "</b></div>" +
        '<div class="an-bar">' + r.parts.map(function (p) { return p.n ? '<span style="width:' + (p.n / max) * 100 + "%;background:" + p.color + '"></span>' : ""; }).join("") + "</div></li>";
    }).join("") + "</ol>";
  }

  function card(title, sub, inner, cls) {
    return '<section class="an-card' + (cls ? " " + cls : "") + '"><header><h3>' + esc(title) + "</h3>" + (sub ? '<p class="muted small">' + esc(sub) + "</p>" : "") + "</header>" + inner + "</section>";
  }
  function legend(items) {
    return '<div class="an-legend">' + items.map(function (i) { return '<span><i style="background:' + i[1] + '"></i>' + esc(i[0]) + "</span>"; }).join("") + "</div>";
  }

  var GATE_NAME = { website: ["会议官网", "Official website"], calendar: ["加入日历", "Add to calendar"], slides: ["下载讲稿", "Download slides"], people: ["参会学者名单", "Attendee list"], link: ["其他链接", "Other links"] };
  var PLAT_NAME = { web: ["电脑网页", "Desktop web"], mweb: ["手机网页", "Phone browser"], app: ["App", "App"] };
  var PAGE_NAME = { home: ["会议墙", "Conference wall"], conf: ["会议详情", "Conference page"], deadlines: ["截稿日历", "Deadlines"], scholars: ["学者", "Scholars"], user: ["学者主页", "Scholar profile"],
    rank: ["排行榜", "Leaderboard"], messages: ["消息", "Messages"], friends: ["好友", "Friends"], me: ["我的", "My account"], register: ["注册", "Registration"], login: ["登录", "Sign-in"],
    discuss: ["讨论区", "Discussion"], topic: ["讨论帖", "Discussion topic"], tree: ["学术谱系", "Academic lineage"], card: ["电子名片", "Business card"], today: ["今日", "Today"], suggest: ["推荐学者", "Suggestions"],
    submit: ["提交会议", "Submit a conference"], join: ["邀请链接", "Invitation link"], terms: ["用户协议", "Terms"], privacy: ["隐私政策", "Privacy"], support: ["帮助", "Help"], record: ["参会记录", "Records"], missing: ["不存在的页面", "Not found"] };
  var EMAIL_NAME = { invite: ["参会邀请", "Conference invitations"], friend: ["好友请求", "Friend requests"], relation: ["关系确认", "Relationship confirmations"], photo: ["照片标记", "Photo tags"],
    deadline: ["投稿截止提醒", "Deadline reminders"], newconf: ["订阅方向的新会议", "New conferences in subscribed fields"], forum: ["讨论区回复", "Discussion replies"], meet: ["会面邀约", "Meeting requests"] };
  var STATUS_NAME = { "new": ["待处理", "New"], contacted: ["已联系", "Contacted"], done: ["已完成", "Completed"], closed: ["已关闭", "Closed"], spam: ["垃圾信息", "Spam"] };
  function nm(map, k) { var v = map[k]; return v ? L(v[0], v[1]) : k; }
  function sourceName(k) {
    if (k === "direct") return L("直接访问 / 未知", "Direct / unknown");
    if (k.indexOf("tag:") === 0) return L("推广链接：", "Campaign: ") + k.slice(4);
    return k;
  }
  function viaName(k) {
    if (k === "direct") return L("直接注册", "Registered directly");
    if (k === "invite") return L("邀请链接", "Invitation link");
    if (k.indexOf("gate:") === 0) return L("锁定功能：", "Locked feature: ") + nm(GATE_NAME, k.slice(5));
    return k;
  }

  /* ---------- monthly-active-scholar milestones and the enterprise switch (server/features.js) ---------- */
  function milestoneCard(ms) {
    if (!ms) return "";
    var list = ms.milestones, mau = ms.mau;
    var target = ms.next || (list.length ? list[list.length - 1].n : 0);
    var pct = target ? Math.min(100, (mau / target) * 100) : 0;
    var head = '<div class="ms-head"><div class="ms-now"><b>' + fmt(mau) + "</b><span>" + esc(L("位月活跃学者（最近 30 天）", "monthly active scholars (last 30 days)")) + "</span></div>" +
      (ms.next ? '<p class="ms-next">' + esc(L("距下一个里程碑 " + fmt(ms.next) + " 还差 ", "To the next milestone of " + fmt(ms.next) + ": ")) + "<b>" + fmt(ms.next - mau) + "</b>" + esc(L(" 位", " to go")) + "</p>"
        : list.length ? '<p class="ms-next">' + esc(L("所有里程碑均已达到。", "All milestones reached.")) + "</p>" : "") + "</div>" +
      '<div class="ms-track" role="progressbar" aria-valuemin="0" aria-valuemax="' + target + '" aria-valuenow="' + mau + '"><span style="width:' + pct + '%"></span></div>';
    var rows = '<ol class="ms-list">' + list.map(function (m) {
      return '<li class="' + (m.reached_at ? "done" : "") + '"><span class="ms-dot" aria-hidden="true">' + (m.reached_at ? "✓" : "") + "</span><div><b>" + fmt(m.n) + "</b>" +
        (m.note ? '<span class="muted small"> · ' + esc(m.note) + "</span>" : "") + '<br><small class="muted">' +
        esc(m.reached_at ? L("已于 " + m.reached_at.slice(0, 10) + " 达到，已通知管理员", "Reached on " + m.reached_at.slice(0, 10) + "; admins notified")
          : L("还差 " + fmt(Math.max(0, m.n - mau)) + " 位", fmt(Math.max(0, m.n - mau)) + " to go")) + "</small></div></li>";
    }).join("") + "</ol>";
    var mailNote = '<p class="muted small">' + esc(ms.mail ? L("达到里程碑时会发邮件给 ADMIN_EMAILS 中的管理员，并在这里标记。", "When a milestone is reached, the admins in ADMIN_EMAILS are emailed and it is marked here.")
      : L("邮件服务尚未配置：达到里程碑时只在这里标记。配置 SMTP 后会同时发邮件给 ADMIN_EMAILS。", "Email is not configured yet, so milestones are only marked here. Once SMTP is set up, the admins in ADMIN_EMAILS are emailed too.")) + "</p>";
    var sw = '<div class="ms-switch"><div><b>' + esc(L("企业合作与付费咨询", "Organisation accounts and paid consultations")) + '</b> <span class="chip ' + (ms.enterprise ? "ok" : "") + '">' +
      esc(ms.enterprise ? L("已开放", "On") : L("未开放", "Off")) + "</span><p class=\"muted small\">" +
      esc(ms.enterprise ? L("公开网站和 App 显示企业合作、学者付费咨询及其费用说明。", "The public site and the app show organisation accounts, paid consultations and their fees.")
        : L("公开网站和 App 不显示任何企业合作、付费咨询或费用内容；相关页面和接口返回“页面不存在”。已有数据保留，开放后恢复。", "The public site and the app show nothing about organisation accounts, paid consultations or fees; their pages and API answer “not found”. Existing data is kept and returns when switched on.")) +
      '</p></div><button type="button" class="btn ' + (ms.enterprise ? "ghost" : "") + ' small" id="ms-toggle">' + esc(ms.enterprise ? L("关闭", "Switch off") : L("开放", "Switch on")) + "</button></div>";
    var edit = '<details class="ms-edit"><summary class="small">' + esc(L("调整里程碑", "Change milestones")) + "</summary><form id=\"ms-form\">" +
      list.concat([{ n: "", note: "" }]).map(function (m) {
        return '<div class="ms-row"><input name="n" type="number" min="1" step="1" value="' + esc(String(m.n)) + '" placeholder="' + esc(L("人数", "Scholars")) + '" aria-label="' + esc(L("月活人数", "Monthly active scholars")) + '">' +
          '<input name="note" maxlength="200" value="' + esc(m.note) + '" placeholder="' + esc(L("说明（选填）", "Note (optional)")) + '" aria-label="' + esc(L("说明", "Note")) + '"></div>';
      }).join("") + '<p class="muted small">' + esc(L("清空人数即可删除该项。", "Clear a number to remove that milestone.")) + '</p><button class="btn small" type="submit">' + esc(L("保存", "Save")) + "</button></form></details>";
    return card(L("月活里程碑", "Monthly active scholar milestones"), L("达到 1,000 位月活跃学者时，再评估是否开放企业合作与付费咨询", "At 1,000 monthly active scholars, review whether to open organisation accounts and paid consultations"),
      head + rows + mailNote + sw + edit, "an-wide ms-card");
  }

  function bindMilestones(body, reload) {
    var t = body.querySelector("#ms-toggle"), f = body.querySelector("#ms-form");
    if (t) t.addEventListener("click", function () {
      var on = !CN.feature("enterprise");
      if (t.dataset.sure !== "1") { t.dataset.sure = "1"; t.textContent = on ? L("确认开放", "Confirm: switch on") : L("确认关闭", "Confirm: switch off"); return; }
      t.disabled = true;
      CN.api("POST", "/api/admin/features", { enterprise: on }).then(function (s) {
        CN.config.features = Object.assign({}, CN.config.features, { enterprise: s.enterprise });
        CN.toast(s.enterprise ? L("已开放企业合作与付费咨询", "Organisation accounts and paid consultations are on") : L("已关闭企业合作与付费咨询", "Organisation accounts and paid consultations are off"));
        location.reload();
      }).catch(function (err) { t.disabled = false; CN.toast(CN.errText(err)); });
    });
    if (f) f.addEventListener("submit", function (e) {
      e.preventDefault();
      var ns = f.querySelectorAll('[name="n"]'), notes = f.querySelectorAll('[name="note"]'), list = [];
      for (var i = 0; i < ns.length; i++) if (+ns[i].value > 0) list.push({ n: +ns[i].value, note: notes[i].value });
      if (!list.length) { CN.toast(L("至少保留一个里程碑", "Keep at least one milestone")); return; }
      CN.api("POST", "/api/admin/features", { milestones: list }).then(function () { CN.toast(L("已保存", "Saved")); reload(); })
        .catch(function (err) { CN.toast(CN.errText(err)); });
    });
  }

  CN.adminAnalytics = function (body, query) {
    var days = [7, 30, 90, 365].indexOf(+query.get("days")) >= 0 ? +query.get("days") : 30;
    body.innerHTML = '<p class="muted">…</p>';
    CN.api("GET", "/api/admin/analytics?days=" + days).then(function (a) { render(body, a, days); bindMilestones(body, function () { CN.adminAnalytics(body, query); }); })
      .catch(function (err) { body.innerHTML = '<div class="empty"><h3>' + esc(CN.errText(err)) + "</h3></div>"; });
  };

  function render(body, a, days) {
    var RANGES = [[7, L("7 天", "7 days")], [30, L("30 天", "30 days")], [90, L("90 天", "90 days")], [365, L("1 年", "1 year")]];
    var f = a.funnel, t = a.traffic, u = a.users, act = a.active, co = a.coaching;
    var conv = pctOf(f.signups, f.guests);
    function kpi(label, value, sub) {
      return '<div class="an-kpi"><span>' + esc(label) + "</span><b>" + value + "</b><small>" + sub + "</small></div>";
    }
    var kpis = [
      kpi(L("注册学者", "Registered scholars"), fmt(u.total), esc(L("本期新增 ", "New in period ")) + "<b>" + fmt(u.newUsers) + "</b> " + delta(u.newUsers, u.newPrev)),
      kpi(L("活跃学者", "Active scholars"), fmt(act.today), esc(L("今日 · 7 日 ", "today · 7-day ")) + "<b>" + fmt(act.wau) + "</b>" + esc(L(" · 30 日 ", " · 30-day ")) + "<b>" + fmt(act.mau) + "</b>"),
      kpi(L("访客", "Visitors"), fmt(t.visitors), esc(L("其中未登录 ", "signed out ")) + "<b>" + fmt(t.guests) + "</b> " + delta(t.visitors, t.visitorsPrev)),
      kpi(L("访客注册转化", "Visitor-to-registration"), conv, esc(L("新注册 ÷ 未登录访客", "new accounts ÷ signed-out visitors"))),
      kpi(L("投稿咨询", "Coaching inquiries"), fmt(co.inRange), esc(L("累计 ", "all time ")) + "<b>" + fmt(co.total) + "</b> " + delta(co.inRange, co.prev)),
    ].join("");

    var b = bucket(a.dayList, [u.regs, act.dau, t.visitorsByDay, co.byDay]);
    var unit = a.dayList.length > 92 ? L("（按周）", " (weekly)") : L("（按日）", " (daily)");

    // Guest funnel
    var steps = [
      [L("未登录访客", "Signed-out visitors"), f.guests],
      [L("点击锁定功能", "Opened a locked feature"), f.gateTotal],
      [L("点击“免费注册”", "Chose “Create a free account”"), f.gateGoTotal],
      [L("完成注册（来自锁定功能）", "Registered (from a locked feature)"), f.via.filter(function (r) { return r.key.indexOf("gate:") === 0; }).reduce(function (s, r) { return s + r.n; }, 0)],
    ];
    var top = Math.max(steps[0][1], 1);
    var funnel = '<ol class="an-funnel">' + steps.map(function (s, i) {
      return '<li><div class="an-funnel-top"><span>' + esc(s[0]) + "</span><b>" + fmt(s[1]) + "</b>" + (i ? '<small class="muted">' + esc(pctOf(s[1], steps[i - 1][1])) + "</small>" : "") + "</div>" +
        '<div class="an-bar"><span style="width:' + Math.max((s[1] / top) * 100, s[1] ? 0.8 : 0) + "%;background:" + C1 + '"></span></div></li>';
    }).join("") + "</ol>";
    var gateKeys = {};
    f.gate.concat(f.gateGo).forEach(function (r) { gateKeys[r.key] = 1; });
    f.via.forEach(function (r) { if (r.key.indexOf("gate:") === 0) gateKeys[r.key.slice(5)] = 1; });
    var gateRows = Object.keys(gateKeys).map(function (k) {
      var g = (f.gate.find(function (r) { return r.key === k; }) || { n: 0 }).n, go = (f.gateGo.find(function (r) { return r.key === k; }) || { n: 0 }).n,
        s = (f.via.find(function (r) { return r.key === "gate:" + k; }) || { n: 0 }).n;
      return [nm(GATE_NAME, k), g, go, s];
    }).sort(function (x, y) { return y[1] - x[1]; });
    var gateTable = gateRows.length ? '<table class="an-table"><thead><tr><th>' + esc(L("锁定功能", "Locked feature")) + "</th><th>" + esc(L("点击", "Clicks")) + "</th><th>" + esc(L("点注册", "Chose register")) +
      "</th><th>" + esc(L("完成注册", "Registered")) + "</th></tr></thead><tbody>" + gateRows.map(function (r) {
        return "<tr><td>" + esc(r[0]) + "</td><td>" + fmt(r[1]) + "</td><td>" + fmt(r[2]) + "</td><td>" + fmt(r[3]) + "</td></tr>";
      }).join("") + "</tbody></table>" : "";

    var confRows = a.topConfs.map(function (c) {
      return { label: c.acronym || c.name, sub: [c.start, c.city].filter(Boolean).join(" · "), href: "/#/c/" + encodeURIComponent(c.id),
        parts: [{ n: c.going, color: C1, name: L("我会参加", "Attending") }, { n: c.interested, color: C2, name: L("感兴趣", "Interested") }] };
    });
    var srcRows = t.sources.map(function (r) { return { label: sourceName(r.key), parts: [{ n: r.n, color: C1, name: L("访问", "Visits") }] }; });
    var sigSrc = f.sources.map(function (r) { return { label: sourceName(r.key), parts: [{ n: r.n, color: C1, name: L("注册", "Registrations") }] }; });
    var viaRows = f.via.map(function (r) { return { label: viaName(r.key), parts: [{ n: r.n, color: C1, name: L("注册", "Registrations") }] }; });
    var platRows = t.platform.map(function (r) { return { label: nm(PLAT_NAME, r.key), parts: [{ n: r.n, color: C1, name: L("访客", "Visitors") }] }; });
    var pageRows = t.pages.map(function (r) { return { label: nm(PAGE_NAME, r.key), parts: [{ n: r.n, color: C1, name: L("浏览", "Page views") }] }; });
    var ctryRows = u.byCountry.map(function (r) { return { label: CN.countryName(r.key) || r.key, parts: [{ n: r.n, color: C1, name: L("学者", "Scholars") }] }; });

    var emailTable = '<table class="an-table"><thead><tr><th>' + esc(L("邮件类型", "Email")) + "</th><th>" + esc(L("正在接收", "Receiving")) + "</th><th>" + esc(L("退订链接", "Unsubscribe link")) +
      "</th><th>" + esc(L("设置中关闭", "Turned off in settings")) + "</th></tr></thead><tbody>" + a.email.map(function (e) {
        return "<tr><td>" + esc(nm(EMAIL_NAME, e.kind)) + "</td><td>" + fmt(e.on) + " <small class=\"muted\">" + esc(pctOf(e.on, u.total)) + "</small></td><td>" + fmt(e.offLink) + "</td><td>" + fmt(e.offSettings) + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<p class="muted small">' + esc(L("订阅研究方向的学者 ", "Scholars subscribed to a field: ")) + "<b>" + fmt(a.fieldSubs) + "</b>" + esc(L("　·　关注了会议系列截稿的学者 ", "  ·  following a series for deadlines: ")) + "<b>" + fmt(a.seriesFollows) + "</b></p>";

    var coachInner = '<div class="an-chips">' + (co.byStatus.length ? co.byStatus.map(function (s) { return '<span class="chip">' + esc(nm(STATUS_NAME, s.status)) + " · " + fmt(s.n) + "</span>"; }).join("") : "") + "</div>" +
      '<div class="an-chart" id="an-coach"></div>' +
      (co.topConfs.length ? '<h4 class="an-h4">' + esc(L("本期咨询最多的会议", "Most inquiries in this period")) + "</h4>" + rankBars(co.topConfs.map(function (c) { return { label: c.acronym || c.name, parts: [{ n: c.n, color: C1, name: L("咨询", "Inquiries") }] }; }), "") : "") +
      '<p class="small"><a href="#/?tab=coaching">' + esc(L("处理投稿咨询 →", "Handle coaching inquiries →")) + "</a></p>";

    body.innerHTML =
      '<div class="an-head"><div class="seg-pill" role="group">' + RANGES.map(function (r) { return '<a class="' + (r[0] === days ? "on" : "") + '" href="#/?tab=analytics&days=' + r[0] + '">' + esc(r[1]) + "</a>"; }).join("") + "</div>" +
      '<p class="muted small">' + esc(L("只保存汇总数字；不含测试账号和管理员；不使用第三方统计或 Cookie。", "Aggregate counts only. Demo accounts and admins are excluded. No third-party trackers or cookies.")) +
      (a.statsSince ? " " + esc(L("访问统计自 " + a.statsSince + " 起。", "Visit statistics since " + a.statsSince + ".")) : " " + esc(L("访问统计将在网站收到访问后开始累计。", "Visit statistics start with the next visit to the site."))) + "</p></div>" +
      '<div class="an-kpis">' + kpis + "</div>" +
      '<div class="an-grid">' + milestoneCard(a.milestones) +
      card(L("新注册", "New registrations") + unit, L("本期共 ", "") + fmt(u.newUsers) + L(" 位；累计 ", " in period; ") + fmt(u.total) + L(" 位", " in total"), '<div class="an-chart" id="an-reg"></div>') +
      card(L("活跃学者与访客", "Active scholars and visitors") + unit, L("本期活跃学者 ", "Active scholars in period: ") + fmt(act.inRange) + " " + delta(act.inRange, act.prevRange).replace(/<[^>]+>/g, ""),
        legend([[L("活跃学者", "Active scholars"), C1], [L("访客", "Visitors"), C2]]) + '<div class="an-chart" id="an-act"></div>') +
      card(L("访客转化", "Visitor conversion"), L("未登录访客点击带锁的功能后，看到注册卡片并完成注册的过程", "Signed-out visitors who open a locked feature, see the registration card and register"), funnel + gateTable) +
      card(L("新注册来源", "Where registrations come from"), L("按注册时的入口与首次访问来源统计", "By entry point and first-visit source"), rankBars(viaRows, L("本期暂无注册", "No registrations in this period")) +
        (sigSrc.length ? '<h4 class="an-h4">' + esc(L("首次访问来源", "First-visit source")) + "</h4>" + rankBars(sigSrc, "") : "") +
        (ctryRows.length ? '<h4 class="an-h4">' + esc(L("学者所在国家/地区（累计）", "Scholars by country or region (all time)")) + "</h4>" + rankBars(ctryRows, "") : "")) +
      card(L("关注最多的会议", "Most-followed conferences"), L("尚未结束的会议，按“我会参加”和“感兴趣”的人数", "Upcoming conferences, by scholars attending or interested"),
        legend([[L("我会参加", "Attending"), C1], [L("感兴趣", "Interested"), C2]]) + rankBars(confRows, L("暂无学者关注会议", "No conferences followed yet")), "an-wide") +
      card(L("访问来源", "Top referrers"), L("访客来自的网站或推广链接（链接后加 ?ref=名称 即可区分推广渠道）", "Referring sites and campaign links (add ?ref=name to a link to track a campaign)"),
        rankBars(srcRows, L("本期暂无外部来源", "No external sources in this period"))) +
      card(L("访问设备与页面", "Devices and pages"), "", rankBars(platRows, L("暂无数据", "No data")) + (pageRows.length ? '<h4 class="an-h4">' + esc(L("浏览最多的页面", "Most viewed pages")) + "</h4>" + rankBars(pageRows, "") : "")) +
      card(L("投稿咨询", "Coaching inquiries") + unit, L("本期 ", "") + fmt(co.inRange) + L(" 条", " in period"), coachInner) +
      card(L("邮件订阅", "Email subscriptions"), L("各类提醒邮件的接收人数，以及本期退订次数", "Scholars receiving each email, and opt-outs in this period"), emailTable) +
      "</div>";

    function draw() {
      timeChart($("#an-reg"), { kind: "bar", labels: b.labels, title: L("新注册", "New registrations"), series: [{ name: L("新注册", "New registrations"), color: C1, values: b.values[0] }] });
      timeChart($("#an-act"), { kind: "line", labels: b.labels, title: L("活跃学者与访客", "Active scholars and visitors"),
        series: [{ name: L("活跃学者", "Active scholars") + (b.labels[0].length > 1 ? L("（人·天）", " (scholar-days)") : ""), color: C1, values: b.values[1] }, { name: L("访客", "Visitors"), color: C2, values: b.values[2] }] });
      timeChart($("#an-coach"), { kind: "bar", labels: b.labels, title: L("投稿咨询", "Coaching inquiries"), series: [{ name: L("投稿咨询", "Coaching inquiries"), color: C1, values: b.values[3] }] });
    }
    draw();
    var w = window.innerWidth, onResize = function () { if (Math.abs(window.innerWidth - w) > 40 && document.body.contains($("#an-reg"))) { w = window.innerWidth; draw(); } };
    window.addEventListener("resize", onResize);
    body.addEventListener("mousemove", function (e) {
      var li = e.target.closest && e.target.closest("[data-tip]");
      if (li) showTip(e, li.getAttribute("data-tip")); else if (!e.target.closest("svg")) hideTip();
    });
    body.addEventListener("mouseleave", hideTip);
  }
})();
