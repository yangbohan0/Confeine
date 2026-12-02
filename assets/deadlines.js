/* Confeine: submission deadlines. The CFP calendar page (#/deadlines), follow buttons, reminders on the Messages page. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;
  var DAY = 864e5;

  var CAT = {
    open: ["投稿开放", "Submissions open"],
    abstract: ["摘要截止", "Abstract"], paper: ["论文截止", "Paper"], notification: ["录用通知", "Notification"],
    camera: ["终稿截止", "Camera-ready"], registration: ["注册截止", "Registration"], proposal: ["提案截止", "Proposals"], other: ["截止", "Deadline"],
  };
  // Same rules as server/deadlines.js: the many names organizers use, in a few kinds.
  function category(type) {
    var t = String(type || "").toLowerCase();
    if (/\bopens?\b|opening|submissions? start|call opens/.test(t)) return "open";
    if (/camera|final (paper|version)|publication[- ]ready/.test(t)) return "camera";
    if (/notif|decision|accept/.test(t)) return "notification";
    if (/regist/.test(t)) return "registration";
    if (/abstract/.test(t)) return "abstract";
    if (/proposal|session|workshop|tutorial|symposi|minisymposium|panel/.test(t)) return "proposal";
    if (!t || /paper|submission|full|manuscript/.test(t)) return "paper";
    return "other";
  }
  // "Abstract", or "Abstract · late-breaking" when the organizer's name says more.
  function label(type, cat) {
    cat = cat || category(type);
    var base = L(CAT[cat][0], CAT[cat][1]), t = String(type || "").toLowerCase();
    var plain = { open: "submission-open", abstract: "abstract", paper: "paper", notification: "notification", camera: "camera-ready", registration: "registration", proposal: "proposal" };
    if (cat === "other") return type || base;
    if (!t || cat === "open" || t === plain[cat] || t === "submission" || t === "full paper") return base;
    return base + " · " + t.replace(/\b(abstract|paper|deadline|proposals?)\b/g, "").replace(/\s+/g, " ").trim();
  }
  function leftText(ms) {
    var d = ms - CN.nowMs;
    if (d < 0) return L("已截止", "Closed");
    if (d < DAY) { var h = Math.max(1, Math.round(d / 3600e3)); return L("还剩 {h} 小时", "{h} h left", { h: h }); }
    var n = Math.ceil(d / DAY);
    return CN.Lp(n, "还剩 {n} 天", "{n} day left", "{n} days left");
  }
  // Submissions opening is a start, not a deadline.
  function leftFor(ms, cat) {
    if (cat !== "open") return leftText(ms);
    var d = ms - CN.nowMs;
    if (d <= 0) return L("已开放投稿", "Open now");
    var n = Math.ceil(d / DAY);
    return CN.Lp(n, "{n} 天后开放", "Opens in {n} day", "Opens in {n} days");
  }
  function hm(ms) { var d = new Date(ms); return CN.pad(d.getHours()) + ":" + CN.pad(d.getMinutes()); }
  var WD = { zh: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
  function wd(d) { return CN.intl ? CN.dfmt(d, { weekday: "short" }) : WD[CN.lang === "zh" ? "zh" : "en"][d.getDay()]; }
  function tzName() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } }
  var BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg>';

  // Follow a conference series for deadline reminders.
  function setFollow(series, on) {
    return CN.api(on ? "POST" : "DELETE", "/api/me/cfp/follow/" + encodeURIComponent(series)).then(function () {
      CN.toast(on ? L("已关注，截止日期前将提醒您", "Following. You will be reminded before each deadline.") : L("已取消关注", "Unfollowed"));
    });
  }
  CN.dl = { category: category, label: label, leftText: leftText, leftFor: leftFor, setFollow: setFollow, BELL: BELL };

  /* ============================================================ the page */
  CN.views.deadlines = function (view, query) {
    var mine = CN.me && query.get("scope") !== "all";
    var mode = query.get("view") === "month" ? "month" : "list";
    var narrow = window.matchMedia("(max-width: 860px)").matches;
    if (narrow) mode = "list";
    var month = /^\d{4}-\d{2}$/.test(query.get("m") || "") ? query.get("m") : CN.today.slice(0, 7);
    var field = query.get("field") || "", cat = query.get("cat") || "", text = query.get("q") || "";
    var settings = null, items = [], confs = {}, dayOpen = null;

    function href(o) {
      var p = new URLSearchParams();
      var s = Object.assign({ scope: mine ? "" : "all", view: mode === "month" ? "month" : "", m: mode === "month" ? month : "", field: field, cat: cat, q: text }, o || {});
      Object.keys(s).forEach(function (k) { if (s[k]) p.set(k, s[k]); });
      var qs = p.toString();
      return "#/deadlines" + (qs ? "?" + qs : "");
    }

    view.innerHTML = '<div class="wrap page dl-page"><div class="page-head dl-head"><p class="eyebrow">' + esc(L("投稿日历", "Submission deadlines")) + "</p><h1>" + esc(L("投稿截止", "Deadlines")) + "</h1>" +
      '<p class="muted">' + esc(L("关注会议与研究方向，截止前接收提醒，并可同步至您的日历。时间均按您所在时区显示", "Follow conferences and research fields, receive reminders before deadlines and sync them to your calendar. Times are shown in your local time zone")) +
      esc(tzName() ? L("（{tzName}）。", " ({tzName}).", { tzName: tzName() }) : L("。", ".")) + "</p></div>" +
      '<div class="dl-layout"><section class="dl-main">' +
      '<div class="dl-bar"><div class="tabs">' +
      (CN.me ? '<a href="' + esc(hrefScope(true)) + '" class="' + (mine ? "on" : "") + '">' + esc(L("我关注的", "Following")) + "</a>" : "") +
      '<a href="' + esc(hrefScope(false)) + '" class="' + (!mine ? "on" : "") + '">' + esc(L("全部会议", "All conferences")) + "</a></div>" +
      (narrow ? "" : '<div class="dl-seg" role="group"><a href="' + esc(href({ view: "", m: "" })) + '" class="' + (mode === "list" ? "on" : "") + '">' + esc(L("列表", "List")) + '</a><a href="' + esc(href({ view: "month", m: month })) + '" class="' + (mode === "month" ? "on" : "") + '">' + esc(L("月历", "Month")) + "</a></div>") +
      "</div>" +
      '<div class="toolbar dl-tools">' + CN.fieldPicker(field, { id: "dl-field", name: "field", any: L("全部领域", "All fields") }) +
      '<select id="dl-cat"><option value="">' + esc(L("全部截止类型", "All deadline types")) + "</option>" + ["open", "abstract", "paper", "notification", "camera", "registration", "proposal"].map(function (k) {
        return '<option value="' + k + '"' + (k === cat ? " selected" : "") + ">" + esc(L(CAT[k][0], CAT[k][1])) + "</option>";
      }).join("") + "</select>" +
      '<input id="dl-q" type="search" placeholder="' + esc(L("会议简称或名称", "Conference name")) + '" value="' + esc(text) + '"></div>' +
      '<div id="dl-body"><p class="muted">…</p></div></section>' +
      '<aside class="dl-side" id="dl-side"></aside></div></div>';
    function hrefScope(m) { var keep = mine; mine = m; var h = href(); mine = keep; return h; }

    function go(o) { location.hash = href(o); }
    $("#dl-field").addEventListener("change", function () { field = $("#dl-field input").value; go(); });
    $("#dl-cat").addEventListener("change", function () { cat = $("#dl-cat").value; go(); });
    var t;
    $("#dl-q").addEventListener("input", function () { clearTimeout(t); t = setTimeout(function () { text = $("#dl-q").value.trim(); load(); history.replaceState(null, "", href()); }, 300); });

    function range() {
      if (mode !== "month") return {};
      var y = +month.slice(0, 4), m = +month.slice(5, 7);
      var first = new Date(Date.UTC(y, m - 1, 1)), last = new Date(Date.UTC(y, m, 1));
      // A day either side, so deadlines near midnight land on the right local day.
      return { from: new Date(first - 7 * DAY).toISOString().slice(0, 10), to: new Date(+last + 7 * DAY).toISOString().slice(0, 10) };
    }
    function load() {
      var p = new URLSearchParams({ scope: mine ? "mine" : "all" }), r = range();
      if (r.from) { p.set("from", r.from); p.set("to", r.to); }
      if (field) { var fp = field.split(":"); p.set("field", fp[0]); if (fp[1]) p.set("sub", fp[1]); }
      if (cat) p.set("cat", cat);
      if (text) p.set("q", text);
      return CN.api("GET", "/api/deadlines?" + p).then(function (j) {
        confs = {}; CN.remember(Object.keys(j.conferences).map(function (k) { return j.conferences[k]; })).forEach(function (c) { confs[c.id] = c; });
        items = j.items.map(function (x) { return Object.assign({ ms: Date.parse(x.utc) }, x); });
        render();
      }).catch(function (e) { $("#dl-body").innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }

    function followed(c) { return !!(settings && settings.series.some(function (s) { return s.series === c.series; })); }
    function bell(c) {
      var on = followed(c);
      return '<button type="button" class="dl-bell' + (on ? " on" : "") + '" data-follow="' + esc(c.series) + '" aria-pressed="' + on + '" title="' +
        esc(on ? L("已关注：截止前将提醒您（点击取消）", "Following: you will be reminded (select to stop)") : L("关注该会议，截止前提醒我", "Follow and remind me before deadlines")) + '">' + BELL + "</button>";
    }
    function why(x) {
      if (!mine || !x.why) return "";
      var w = { follow: L("已关注", "Following"), attend: CN.myAttendance[x.conf_id] === "going" ? L("报名参加", "Attending") : L("感兴趣", "Interested"), field: L("订阅的研究方向", "Your field") }[x.why];
      return '<span class="dl-why dl-why-' + x.why + '">' + esc(w) + "</span>";
    }
    function row(x) {
      var c = confs[x.conf_id], d = new Date(x.ms), left = x.ms - CN.nowMs;
      var cls = x.cat === "open" ? (left < 0 ? "opened" : "") : left < 0 ? "past" : left < 3 * DAY ? "urgent" : left < 14 * DAY ? "soon" : "";
      return '<li class="dl-row ' + cls + '"><time class="dl-date" datetime="' + esc(x.utc) + '"><b>' + d.getDate() + "</b><small>" + esc(wd(d)) + "</small></time>" +
        '<a class="dl-what" href="#/c/' + encodeURIComponent(c.id) + '"><span class="dl-title"><b>' + esc(c.acronym + " " + c.year) + '</b><span class="dl-type cat-' + x.cat + '">' + esc(label(x.type, x.cat)) + "</span>" + why(x) + "</span>" +
        '<small class="dl-sub">' + esc(c.name) + "</small>" +
        '<small class="dl-sub2">' + esc(L("会议 ", "Conference ") + CN.fmtRange(c) + ", " + c.start.slice(0, 4) + " · " + CN.placeText(c)) + "</small></a>" +
        '<span class="dl-left"><b>' + esc(leftFor(x.ms, x.cat)) + "</b><small>" + esc(hm(x.ms)) + "</small></span>" + (CN.me ? bell(c) : "") + "</li>";
    }
    function render() {
      if (mode === "month") return renderMonth();
      if (!items.length) return empty();
      var html = "", cur = "";
      items.forEach(function (x) {
        var d = new Date(x.ms), key = d.getFullYear() + "-" + d.getMonth();
        if (key !== cur) {
          if (cur) html += "</ul>";
          cur = key;
          var n = items.filter(function (y) { var e = new Date(y.ms); return e.getFullYear() + "-" + e.getMonth() === key; }).length;
          html += '<h3 class="dl-month">' + esc(CN.monthName(d.getFullYear(), d.getMonth() + 1)) + "<small>" + esc(CN.Lp(n, "{n} 个截止", "{n} deadline", "{n} deadlines")) + '</small></h3><ul class="dl-list">';
        }
        html += row(x);
      });
      $("#dl-body").innerHTML = html + "</ul>";
    }
    function empty() {
      var setup = mine && settings && !settings.series.length;
      $("#dl-body").innerHTML = '<div class="empty"><h3>' + esc(setup ? L("您尚未关注任何会议或研究方向", "You are not following any conferences or fields yet") : L("没有符合条件的截止日期", "No deadlines match")) + "</h3><p>" +
        esc(setup ? L("在“全部会议”中点击铃铛关注会议，或在会议页选择“报名参加”或“感兴趣”，其截止日期即会显示在此处。", "Select the bell on a conference under All conferences, or choose “I will attend” or “Interested” on its page, and its deadlines will appear here.")
          : L("请尝试其他领域或截止类型。", "Try another field or deadline type.")) + "</p>" +
        (mine ? '<div class="row-actions"><a class="btn ghost" href="' + esc(hrefScope(false)) + '">' + esc(L("查看全部会议的截止日期", "View all deadlines")) + "</a></div>" : "") + "</div>";
    }

    function renderMonth() {
      var y = +month.slice(0, 4), m = +month.slice(5, 7);
      var first = new Date(y, m - 1, 1), start = new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7));
      var byDay = {};
      items.forEach(function (x) { var k = CN.localDateStr(new Date(x.ms)); (byDay[k] = byDay[k] || []).push(x); });
      var prev = CN.localDateStr(new Date(y, m - 2, 1)).slice(0, 7), next = CN.localDateStr(new Date(y, m, 1)).slice(0, 7);
      var inMonth = items.filter(function (x) { var d = new Date(x.ms); return d.getFullYear() === y && d.getMonth() === m - 1; }).length;
      var html = '<div class="cal-head"><a class="btn ghost small" href="' + esc(href({ m: prev })) + '" aria-label="' + esc(L("上个月", "Previous month")) + '">‹</a><h3>' + esc(CN.monthName(y, m)) +
        "<small>" + esc(CN.Lp(inMonth, "{n} 个截止", "{n} deadline", "{n} deadlines")) + '</small></h3><a class="btn ghost small" href="' + esc(href({ m: next })) + '" aria-label="' + esc(L("下个月", "Next month")) + '">›</a>' +
        (month !== CN.today.slice(0, 7) ? '<a class="linkbtn small" href="' + esc(href({ m: CN.today.slice(0, 7) })) + '">' + esc(L("返回本月", "Today")) + "</a>" : "") + "</div>" +
        '<div class="cal-grid"><div class="cal-wd">' + [1, 2, 3, 4, 5, 6, 0].map(function (i) { return "<span>" + esc(wd(new Date(2023, 0, 1 + i))) + "</span>"; }).join("") + "</div>";
      for (var i = 0; i < 42; i++) {
        var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = CN.localDateStr(d), list = byDay[k] || [];
        if (i === 35 && d.getMonth() !== m - 1) break;
        var cls = (d.getMonth() !== m - 1 ? " out" : "") + (k === CN.today ? " today" : "") + (k < CN.today ? " gone" : "") + (dayOpen === k ? " open" : "");
        html += '<div class="cal-day' + cls + '"' + (list.length ? ' data-day="' + k + '"' : "") + '><span class="cal-n">' + d.getDate() + "</span>" +
          list.slice(0, 3).map(function (x) { var c = confs[x.conf_id]; return '<a class="cal-pill cat-' + x.cat + '" href="#/c/' + encodeURIComponent(c.id) + '" title="' + esc(c.acronym + " " + c.year + " · " + label(x.type, x.cat) + " · " + hm(x.ms)) + '">' + esc(c.acronym) + "<i>" + esc(L(CAT[x.cat][0].replace("截止", ""), CAT[x.cat][1])) + "</i></a>"; }).join("") +
          (list.length > 3 ? '<button type="button" class="cal-more" data-day="' + k + '">' + esc(L("还有 {x1} 个", "+{x1} more", { x1: (list.length - 3) })) + "</button>" : "") + "</div>";
      }
      html += "</div>";
      var open = dayOpen && byDay[dayOpen];
      if (open) html += '<h3 class="dl-month">' + esc(CN.fmtRange({ start: dayOpen, end: dayOpen }) + " · " + wd(CN.parseDay(dayOpen))) + '</h3><ul class="dl-list">' + open.map(row).join("") + "</ul>";
      else if (!inMonth) html += '<p class="muted small cal-none">' + esc(mine ? L("本月没有您关注的截止日期。", "None of the conferences you follow close this month.") : L("本月没有符合条件的截止日期。", "No matching deadlines this month.")) + "</p>";
      $("#dl-body").innerHTML = html;
    }

    /* ---------------- side panel: what I follow, reminder days, calendar sync ---------------- */
    function renderSide() {
      var side = $("#dl-side");
      if (!CN.me) {
        side.innerHTML = '<section class="panel dl-cta"><h2>' + esc(L("截稿提醒", "Deadline reminders")) + "</h2><p class=\"muted small\">" +
          esc(L("登录后可订阅研究方向、关注会议，在截止前 7 天和 1 天接收提醒，并同步至 Google、Apple 或 Outlook 日历。", "Sign in to follow fields and conferences, receive reminders 7 days and 1 day before each deadline, and sync with Google, Apple or Outlook Calendar.")) +
          '</p><div class="row-actions"><a class="btn sun" href="#/register">' + esc(L("免费注册", "Create a free account")) + '</a><a class="btn ghost" href="#/login?next=' + encodeURIComponent("/deadlines") + '">' + esc(L("登录", "Sign in")) + "</a></div></section>";
        return;
      }
      if (!settings) { side.innerHTML = '<section class="panel"><p class="muted">…</p></section>'; return; }
      var s = settings, me = CN.me;
      var hasMine = me.field && !s.fields.some(function (f) { return f.field === me.field && (f.sub || "") === (me.sub || ""); });
      var cal = s.calendar;
      side.innerHTML = '<details class="panel dl-settings"' + (narrow ? "" : " open") + "><summary><h2>" + esc(L("我的提醒", "My reminders")) + "</h2>" +
        '<span class="muted small">' + esc(L("{fields} 个方向 · {series} 个会议", "{fields} fields · {series} conferences", { fields: s.fields.length, series: s.series.length })) + "</span></summary>" +
        '<h3 class="sub-h">' + esc(L("订阅的研究方向", "Fields I follow")) + "</h3>" +
        '<div class="dl-chips">' + (s.fields.length ? s.fields.map(function (f, i) {
          return '<span class="dl-chip">' + esc(CN.fieldName(f.field, f.sub) || f.field) + '<button type="button" data-unfield="' + i + '" aria-label="' + esc(L("取消订阅", "Remove")) + '">×</button></span>';
        }).join("") : '<span class="muted small">' + esc(L("暂无订阅", "None yet")) + "</span>") + "</div>" +
        (hasMine ? '<button type="button" class="btn ghost small block" id="dl-addmine">+ ' + esc(L("订阅我的研究方向：", "Add my field: ") + CN.fieldName(me.field, me.sub)) + "</button>" : "") +
        '<div class="dl-addfield">' + CN.fieldPicker("", { id: "dl-newfield", name: "newfield", any: L("添加研究方向…", "Add a field…") }) + '<button type="button" class="btn small" id="dl-addfield">' + esc(L("订阅", "Add")) + "</button></div>" +
        '<p class="muted small">' + esc(L("订阅的研究方向仅每周汇总一次未来两周的截止日期，不会添加至日历；如需添加至日历，请关注相应会议。", "Fields receive a weekly summary of the next two weeks' deadlines and are not added to your calendar. To add deadlines to your calendar, follow the conference.")) + "</p>" +
        '<h3 class="sub-h">' + esc(L("关注的会议", "Conferences I follow")) + "</h3>" +
        (s.series.length ? '<ul class="dl-follows">' + s.series.map(function (f) {
          var c = CN.remember([f.conf])[0];
          return '<li><a href="#/c/' + encodeURIComponent(c.id) + '"><b>' + esc(c.acronym + " " + c.year) + "</b><small>" + esc(c._next ? label(c._next.type) + " · " + leftText(c._next.ms) : L("下一届截止日期尚未公布", "Next deadline not yet announced")) + "</small></a>" +
            '<button type="button" class="linkbtn small muted" data-follow="' + esc(f.series) + '">' + esc(L("取消关注", "Unfollow")) + "</button></li>";
        }).join("") + "</ul>" : '<p class="muted small">' + esc(L("可在列表或会议页点击铃铛进行关注。", "Select the bell in the list or on a conference page to follow.")) + "</p>") +
        '<label class="f-check"><input type="checkbox" id="dl-attending"' + (s.attending ? " checked" : "") + "><span>" + esc(L("我报名参加或感兴趣的会议同样提醒", "Also remind me about conferences I am attending or interested in")) + "</span></label>" +
        '<h3 class="sub-h">' + esc(L("提前提醒时间", "Reminder timing")) + '</h3><div class="dl-leads">' + s.leads.map(function (n) {
          return '<button type="button" class="dl-lead' + (s.lead.indexOf(n) >= 0 ? " on" : "") + '" data-lead="' + n + '" aria-pressed="' + (s.lead.indexOf(n) >= 0) + '">' + esc(CN.Lp(n, "{n} 天", "{n} day", "{n} days")) + "</button>";
        }).join("") + "</div>" +
        '<p class="muted small">' + esc(L("提醒将显示在“消息”页及手机通知中。", "Reminders appear on the Messages page and as phone notifications.")) + "</p>" +
        '<label class="f-check"><input type="checkbox" id="dl-email"' + (s.email ? " checked" : "") + "><span>" + esc(L("同时发送邮件提醒", "Also send email reminders")) + "</span></label>" +
        (s.email_enabled ? "" : '<p class="muted small">' + esc(L("（网站邮件服务开通后方可发送邮件。）", "(Emails will be sent once the mail service is configured.)")) + "</p>") +
        '<h3 class="sub-h">' + esc(L("同步至我的日历", "Sync with my calendar")) + "</h3>" +
        '<p class="muted small">' + esc(L("订阅后，新关注的会议及日期更新将自动同步至您的日历。", "Once subscribed, newly followed conferences and date changes will appear in your calendar automatically.")) + "</p>" +
        '<div class="dl-cal">' +
        '<a class="btn ghost small" href="' + esc(cal.google) + '" target="_blank" rel="noopener">Google Calendar</a>' +
        '<a class="btn ghost small" href="' + esc(cal.webcal) + '">' + esc(L("Apple 日历", "Apple Calendar")) + "</a>" +
        '<a class="btn ghost small" href="' + esc(cal.outlook) + '" target="_blank" rel="noopener">Outlook.com</a>' +
        '<a class="btn ghost small" href="' + esc(cal.office) + '" target="_blank" rel="noopener">Outlook (Microsoft 365)</a></div>' +
        '<div class="dl-feed"><input readonly value="' + esc(cal.feed) + '" aria-label="' + esc(L("日历订阅链接", "Calendar feed link")) + '"><button type="button" class="btn small" id="dl-copy">' + esc(L("复制", "Copy")) + "</button></div>" +
        '<p class="muted small">' + esc(L("这是您的私人链接，持有该链接者可查看您的关注内容。", "This is your private link. Anyone with it can see what you follow.")) +
        ' <button type="button" class="linkbtn small" id="dl-reset">' + esc(L("重新生成链接", "Reset link")) + "</button></p></details>";
    }
    function save(body) {
      return CN.api("PUT", "/api/me/cfp", body).then(function (j) { settings = j; renderSide(); if (mine) load(); }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    }
    function loadSettings() {
      if (!CN.me) { renderSide(); return Promise.resolve(); }
      renderSide();
      return CN.api("GET", "/api/me/cfp").then(function (j) { settings = j; renderSide(); }).catch(function () {});
    }

    view.addEventListener("click", function (e) {
      var f = e.target.closest("[data-follow]");
      if (f) {
        e.preventDefault();
        var series = f.dataset.follow, on = !(settings && settings.series.some(function (s) { return s.series === series; }));
        setFollow(series, on).then(function () { return CN.api("GET", "/api/me/cfp"); }).then(function (j) { settings = j; renderSide(); if (mine) load(); else render(); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var day = e.target.closest("[data-day]");
      if (day && !e.target.closest("a")) { dayOpen = dayOpen === day.dataset.day ? null : day.dataset.day; renderMonth(); return; }
      var lead = e.target.closest("[data-lead]");
      if (lead) {
        var n = +lead.dataset.lead, cur = settings.lead.slice(), i = cur.indexOf(n);
        if (i >= 0) cur.splice(i, 1); else cur.push(n);
        if (!cur.length) { CN.toast(L("请至少保留一个提醒时间", "Please keep at least one reminder time")); return; }
        save({ lead: cur }); return;
      }
      var uf = e.target.closest("[data-unfield]");
      if (uf) { save({ fields: settings.fields.filter(function (x, i) { return String(i) !== uf.dataset.unfield; }) }); return; }
      if (e.target.closest("#dl-addmine")) { save({ fields: settings.fields.concat([{ field: CN.me.field, sub: CN.me.sub || "" }]) }); return; }
      if (e.target.closest("#dl-addfield")) {
        var v = $("#dl-newfield input").value;
        if (!v) { CN.toast(L("请先选择研究方向", "Please select a field first")); return; }
        var p = v.split(":"); save({ fields: settings.fields.concat([{ field: p[0], sub: p[1] || "" }]) }); return;
      }
      if (e.target.closest("#dl-copy")) {
        var link = settings.calendar.feed;
        (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { CN.toast(L("链接已复制，可粘贴至任意日历应用的“通过网址订阅”功能。", "Link copied. Paste it into any calendar app that supports subscribing by URL.")); })
          .catch(function () { $(".dl-feed input").select(); });
        return;
      }
      if (e.target.closest("#dl-reset")) {
        CN.api("POST", "/api/me/cfp/calendar/reset").then(function (j) { settings = j; renderSide(); CN.toast(L("已生成新链接，旧链接已失效，请在日历中重新订阅。", "A new link has been created and the old one no longer works. Please subscribe again in your calendar.")); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      }
    });
    view.addEventListener("change", function (e) {
      if (e.target.id === "dl-attending") save({ attending: e.target.checked });
      if (e.target.id === "dl-email") save({ email: e.target.checked });
    });

    loadSettings().then(load);
  };

  /* ============================================================ reminders on the Messages page */
  // Returns HTML for the newest reminders and marks them seen.
  CN.dl.notices = function () {
    if (!CN.me) return Promise.resolve("");
    return CN.api("GET", "/api/me/alerts").then(function (j) {
      var byId = {};
      CN.remember(Object.keys(j.conferences).map(function (k) { return j.conferences[k]; })).forEach(function (c) { byId[c.id] = c; });
      var fresh = j.alerts.filter(function (a) { return !a.seen || Date.now() - Date.parse(a.created_at) < 3 * DAY; }).slice(0, 4);
      if (!fresh.length) return "";
      if (j.alerts.some(function (a) { return !a.seen; })) CN.api("POST", "/api/me/alerts/seen").then(function () { CN.pending.deadlines = 0; if (CN.renderBadge) CN.renderBadge(); }).catch(function () {});
      return '<section class="tag-requests dl-notices"><div class="panel-head"><h2>' + esc(L("投稿截止提醒", "Deadline reminders")) + '</h2><a class="small" href="#/deadlines">' + esc(L("查看日历 →", "View calendar →")) + "</a></div>" +
        fresh.map(function (a) {
          if (a.kind === "newconf") {
            var nl = a.items.map(function (x) { return byId[x.conf_id]; }).filter(Boolean);
            var one = nl.length === 1 ? nl[0] : null;
            return '<a class="dl-notice' + (a.seen ? "" : " new") + '" href="' + (one ? "#/c/" + encodeURIComponent(one.id) : "#/deadlines?scope=all") + '">' + BELL + "<span><b>" +
              esc(one ? L("您订阅的方向有新会议：{acronym} {year}", "New in your field: {acronym} {year}", { acronym: one.acronym, year: one.year }) : L("您订阅的方向新增 {total} 个会议", "{total} new conferences in your fields", { total: a.total })) + "</b><small>" +
              esc(one ? L("会议 ", "Conference ") + CN.fmtRange(one) + ", " + one.start.slice(0, 4) + " · " + CN.placeText(one) : nl.slice(0, 5).map(function (c) { return c.acronym; }).join(", ")) + "</small></span></a>";
          }
          if (a.kind === "digest") {
            var list = a.items.map(function (x) { return byId[x.conf_id]; }).filter(Boolean);
            var names = list.slice(0, 4).map(function (c) { return c.acronym; }).join(", ") + (list.length > 4 ? " …" : "");
            return '<a class="dl-notice' + (a.seen ? "" : " new") + '" href="#/deadlines">' + BELL + "<span><b>" + esc(CN.Lp(a.total, "您订阅的方向未来两周有 {n} 个截止", "{n} deadline in your fields in the next two weeks", "{n} deadlines in your fields in the next two weeks")) + "</b><small>" + esc(names) + "</small></span></a>";
          }
          var c = byId[a.conf_id], ms = Date.parse(a.utc);
          return '<a class="dl-notice' + (a.seen ? "" : " new") + (a.cat !== "open" && ms - CN.nowMs < 3 * DAY ? " urgent" : "") + '" href="#/c/' + encodeURIComponent(c.id) + '">' + BELL + "<span><b>" + esc(c.acronym + " " + c.year + " · " + label(a.type, a.cat)) + "</b><small>" +
            esc((a.cat === "open" ? L("已开放", "Open now") : leftText(ms)) + " · " + CN.fmtDateTime(ms) + " · " + L("会议 ", "Conference ") + CN.fmtRange(c) + ", " + c.start.slice(0, 4)) + "</small></span></a>";
        }).join("") + "</section>";
    }).catch(function () { return ""; });
  };
})();
