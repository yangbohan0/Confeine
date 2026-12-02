/* Confeine app: the Today screen and the conference sub-tabs.
 *
 * Today (#/today) is the app's home. It follows where the scholar is with each conference:
 *   before  the next submission deadline, then my conferences with one next step each
 *   during  a live view of the conference I'm at (my schedule, who's here, my card, Discuss)
 *   after   a recap row that leads to the talk discussions and photos
 * Phone screens stay sparse: one row per conference, one action per row, no names in summary lines.
 *
 * CN.confTabs splits a conference page into Overview · Prepare · Schedule · People · Discuss · Photos in the app.
 * Tools from other modules are mounted when they are loaded: CN.onsite (schedule, people, card), CN.forum.
 */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;
  var DAY = 864e5;
  var RECAP_DAYS = 45; // a finished conference stays on Today this long

  var ICON = {
    qr: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="8" y="8" width="3" height="3"/><rect x="13" y="8" width="3" height="3"/><rect x="8" y="13" width="3" height="3"/><path d="M13 13h3v3"/>',
    schedule: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8 14h3"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="16.8" cy="9.5" r="2.5"/><path d="M15.8 14.2c2.4-.2 4.3 1.3 4.8 4.3"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.8 15.6c.6-1.4 1.6-2 2.7-2s2.1.6 2.7 2M14 10h4M14 13.5h3"/>',
    discuss: '<path d="M4 5.5h16v10H9l-4.5 3.5V15.5H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    explore: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  };
  function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + "</svg>"; }

  function daysUntil(day) { return CN.dayDiff(CN.today, day); }
  function dateBox(day) {
    var d = CN.parseDay(day);
    return '<span class="t-date"><small>' + esc(CN.lang === "zh" ? (d.getMonth() + 1) + "月" : CN.monthShort(d.getMonth() + 1).toLocaleUpperCase(CN.locale)) + "</small><b>" + d.getDate() + "</b></span>";
  }
  function confHref(c, sec) { return "#/c/" + encodeURIComponent(c.id) + (sec ? "?sec=" + sec : ""); }
  function title(c) { return c.acronym + " " + c.year; }
  function place(c) { return CN.placeText(c) || (c.mode === "online" ? L("线上", "Online") : ""); }
  function city(c) { return c.mode === "online" ? L("线上", "Online") : c.city || CN.placeText(c); }

  // The scholar's own card and its QR code (from assets/onsite.js when it is loaded).
  function openCard() {
    if (CN.onsite && CN.onsite.qrDialog) CN.onsite.qrDialog();
    else location.hash = "#/friends";
  }

  /* ============================================================ Today */
  CN.views.today = function (view) {
    var d = new Date(), wd = CN.lang === "zh" ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()];
    var dateLine = CN.intl ? CN.dfmt(d, { weekday: "long", day: "numeric", month: "short" }) : CN.lang === "zh" ? (d.getMonth() + 1) + "月" + d.getDate() + "日 " + wd : wd + ", " + d.getDate() + " " + CN.MON[d.getMonth()];
    view.innerHTML = '<div class="wrap today"><header class="t-head"><div><p class="t-kicker" id="t-kicker">' + esc(dateLine) + "</p><h1>" + esc(L("今天", "Today")) + "</h1></div>" +
      '<div class="t-head-actions">' + (CN.me ? '<button type="button" class="t-icon" id="t-card" aria-label="' + esc(L("我的名片与扫码加好友", "My card and QR code")) + '">' + svg("qr") + "</button>" +
        '<a class="t-me" href="#/u/' + CN.me.id + '" aria-label="' + esc(L("我的主页", "My profile")) + '">' + CN.avatar(CN.me, 38) + "</a>" : "") + "</div></header>" +
      '<div id="t-body"><div class="boot small"><span class="boot-sun"></span></div></div></div>';
    if ($("#t-card")) $("#t-card").addEventListener("click", openCard);
    if (!CN.me) return guest(view);

    Promise.all([
      CN.api("GET", "/api/users/" + CN.me.id).catch(function () { return { attendance: [] }; }),
      CN.api("GET", "/api/deadlines?scope=mine&limit=1").catch(function () { return { items: [] }; }),
    ]).then(function (r) {
      if (!view.isConnected) return;
      var mine = (r[0].attendance || []).filter(function (a) { return a.conf; }).map(function (a) {
        var c = CN.remember([a.conf])[0]; return { c: c, status: a.status };
      });
      render(view, mine, r[1]);
    });
  };

  function guest(view) {
    $("#t-body").innerHTML =
      '<section class="t-card t-welcome"><h2>' + esc(L("您的学术会议，从准备到回顾", "Your conferences, from preparation to review")) + "</h2>" +
      "<p>" + esc(L("投稿截止提醒、出行准备、会场日程与名片、会后讨论，一站式管理。", "Deadline reminders, travel planning, on-site schedule and card, and post-conference discussion in one place.")) + "</p>" +
      '<div class="row-actions"><a class="btn sun" href="#/register">' + esc(L("免费注册", "Create a free account")) + '</a><a class="btn ghost" href="#/login">' + esc(L("登录", "Sign in")) + "</a></div></section>" +
      '<a class="t-card t-row t-link" href="#/">' + svg("explore") + '<span class="t-grow"><b>' + esc(L("浏览全球学术会议", "Browse conferences worldwide")) + "</b><small>" + esc(L("按领域、国家和月份查询", "By field, country and month")) + '</small></span><span class="t-chev">›</span></a>';
  }

  function render(view, mine, dl) {
    var live = [], upcoming = [], recap = [];
    mine.forEach(function (x) {
      var c = x.c;
      if (c._status === "live" && x.status === "going") live.push(x);
      else if (c._status === "upcoming" || c._status === "live") upcoming.push(x);
      else if (x.status === "going" && daysUntil(c.end) >= -RECAP_DAYS) recap.push(x);
    });
    // Going before interested, then soonest first.
    upcoming.sort(function (a, b) { return (a.status === "going" ? 0 : 1) - (b.status === "going" ? 0 : 1) || a.c.start.localeCompare(b.c.start); });
    recap.sort(function (a, b) { return b.c.end.localeCompare(a.c.end); });

    var html = "";
    var at = live[0] && live[0].c;
    if (at) {
      var day = daysUntil(at.start) * -1 + 1, days = CN.dayDiff(at.start, at.end) + 1;
      $("#t-kicker").textContent = title(at) + " · " + L("第 {day} 天，共 {days} 天", "Day {day} of {days}", { day: day, days: days });
      html += liveHtml(at);
    }
    html += deadlineHtml(dl);
    if (CN.pendingTotal() - (CN.pending.deadlines || 0) > 0) {
      var n = CN.pendingTotal() - (CN.pending.deadlines || 0);
      html += '<a class="t-card t-row t-link t-pending" href="#/messages"><span class="t-count">' + n + '</span><span class="t-grow"><b>' +
        esc(CN.Lp(n, "{n} 项事务待您回复", "{n} request is waiting for you", "{n} requests are waiting for you")) + "</b><small>" +
        esc(L("好友、邀请、照片标记", "Friends, invitations, photo tags")) + '</small></span><span class="t-chev">›</span></a>';
    }
    var rest = upcoming.filter(function (x) { return !at || x.c.id !== at.id; });
    if (rest.length || recap.length) html += '<h2 class="t-label">' + esc(L("我的会议", "Your conferences")) + "</h2>";
    var featured = !at && rest[0] && rest[0].status === "going" ? rest.shift() : null;
    if (featured) html += featuredHtml(featured.c);
    if (rest.length || recap.length) {
      html += '<div class="t-card t-list">' + rest.slice(0, 5).map(function (x) {
        var c = x.c, n = daysUntil(c.start);
        return rowHtml(c, city(c) + " · " + (x.status === "going" ? L("{n} 天后", "in {n} days", { n: n }) : L("感兴趣", "Interested")),
          x.status === "going" ? '<span class="t-pill sun">' + esc(L("参加", "Going")) + "</span>" : '<span class="t-pill grey">' + esc(L("待定", "Undecided")) + "</span>", confHref(c));
      }).join("") + recap.slice(0, 3).map(function (x) {
        return rowHtml(x.c, city(x.c) + " · " + L("讨论与照片", "Talks and photos"), '<span class="t-pill blue">' + esc(L("会后回顾", "Review")) + "</span>", confHref(x.c, "discuss"));
      }).join("") + "</div>";
    }
    if (!mine.length) {
      html += '<section class="t-card t-empty"><h2>' + esc(L("暂无计划参加的会议", "No conferences yet")) + "</h2><p>" +
        esc(L("在会议页选择“我会参加”或“感兴趣”，会议将显示在此处，并逐步提示您所需的准备事项。", "Select “I will attend” or “Interested” on a conference page and it will appear here, with the preparations that follow.")) +
        '</p><div class="row-actions"><a class="btn sun" href="#/welcome?step=' + (CN.me.onboarding ? 1 : 2) + '">' + esc(L("获取会议推荐", "Get recommendations")) + '</a><a class="btn ghost" href="#/">' + esc(L("发现会议", "Explore conferences")) + "</a></div></section>";
    }
    $("#t-body").innerHTML = html;
    if (featured) nextStep(featured.c);
    if (at && CN.onsite && $("#t-upnext")) upNext(at);
  }

  function deadlineHtml(dl) {
    var it = dl && dl.items && dl.items[0];
    if (!it) return "";
    var c = (dl.conferences && dl.conferences[it.conf_id]) || CN.byId[it.conf_id] || { acronym: it.conf_id, year: "" };
    var ms = Date.parse(it.utc), left = ms - CN.nowMs, n = Math.max(0, Math.ceil(left / DAY));
    var big = left < DAY ? Math.max(1, Math.round(left / 3600e3)) : n, unit = left < DAY ? L("小时", "hours remaining") : (n === 1 ? L("天", "day left") : L("天", "days left"));
    return '<a class="t-card t-deadline" href="#/deadlines"><span class="t-grow"><small class="t-tag">' + esc(L("下一个截止", "Next deadline") + " · " + CN.dl.label(it.type, it.cat)) + "</small>" +
      "<b>" + esc(title(c)) + "</b><small>" + esc(CN.fmtDateTime(ms)) + '</small></span><span class="t-left' + (n <= 7 ? " soon" : "") + '"><b>' + big + "</b><small>" + esc(unit) + "</small></span></a>";
  }

  function rowHtml(c, sub, right, href) {
    return '<a class="t-row" href="' + href + '">' + dateBox(c.start) + '<span class="t-grow"><b>' + esc(title(c)) + "</b><small>" + esc(sub) + "</small></span>" + right + "</a>";
  }

  function featuredHtml(c) {
    var n = daysUntil(c.start);
    return '<section class="t-card t-feature"><a class="t-cover" href="' + confHref(c) + '">' + CN.coverHtml(c, "t-cover-img") + '<span class="t-shade"></span>' +
      '<span class="t-chip">' + esc(n === 0 ? L("今日开始", "Starts today") : L("{n} 天后出发", "Going · in {n} days", { n: n })) + "</span>" +
      '<span class="t-cover-text"><small>' + esc(CN.fmtRange(c) + " " + c.start.slice(0, 4) + " · " + place(c)) + "</small><b>" + esc(title(c)) + "</b></span></a>" +
      '<div class="t-next" id="t-next"><div class="t-progress"><span>' + esc(L("出行准备", "Travel planning")) + '</span><small></small></div><div class="t-bar"><i style="width:0"></i></div>' +
      '<a class="t-step" href="' + confHref(c, "prepare") + '"><span class="t-grow"><b>' + esc(L("签证、预算、住宿与合住", "Visa, budget, accommodation")) + "</b></span><span class=\"btn small\">" + esc(L("开始", "Start")) + "</span></a></div></section>";
  }

  // The first unticked step of the trip plan, from the same list as the Prepare tab (assets/trip.js).
  function nextStep(c) {
    if (!CN.tripSteps || c.mode === "online") return;
    CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/trip").then(function (t) {
      var box = $("#t-next");
      if (!box) return;
      var steps = CN.tripSteps(c, t.visa), checks = (t.plan && t.plan.checks) || {};
      var done = steps.filter(function (s) { return checks[s.k]; }).length, next = steps.filter(function (s) { return !checks[s.k]; })[0];
      box.querySelector(".t-progress small").textContent = L("已完成 {done} / {steps}", "{done} of {steps} done", { done: done, steps: steps.length });
      box.querySelector(".t-bar i").style.width = Math.round(100 * done / steps.length) + "%";
      if (!next) { box.querySelector(".t-step b").textContent = L("已全部完成", "All complete"); return; }
      var by = next.by ? daysUntil(next.by) : null;
      box.querySelector(".t-step .t-grow").innerHTML = "<b>" + esc(L("下一步：", "Next step: ") + next.t) + "</b>" +
        (by !== null ? "<small" + (by < 0 ? ' class="late"' : "") + ">" + esc(by < 0 ? L("建议尽快办理", "Recommended as soon as possible") : L("建议 {by} 天内", "Aim to do it within {by} days", { by: by })) + "</small>" : "");
    }).catch(function () {});
  }

  function liveHtml(c) {
    var tiles = [
      [confHref(c, "schedule"), "schedule", L("我的日程", "My schedule"), L("报告与约见", "Talks and meetings")],
      [confHref(c, "people"), "people", L("在场学者", "At the venue"), L("约见同行", "Meet colleagues")],
      CN.onsite && CN.onsite.qrDialog ? ["card", "card", L("我的名片", "My card"), L("扫码交换名片", "Exchange cards")] : [confHref(c, "photos"), "card", L("现场相册", "Photos"), L("上传与标记", "Upload and tag")],
      [confHref(c, "discuss"), "discuss", L("讨论", "Discussion"), L("报告问答", "Talk Q&A")],
    ];
    return '<a class="t-live" href="' + confHref(c, "schedule") + '"><small>' + esc(L("正在参加", "Attending")) + "</small><b>" + esc(title(c)) + "</b><span>" + esc(place(c)) + "</span></a>" +
      '<div class="t-tiles">' + tiles.map(function (t) {
        return t[0] === "card" ? '<button type="button" class="t-tile" data-card>' + svg(t[1]) + "<b>" + esc(t[2]) + "</b><small>" + esc(t[3]) + "</small></button>"
          : '<a class="t-tile" href="' + t[0] + '">' + svg(t[1]) + "<b>" + esc(t[2]) + "</b><small>" + esc(t[3]) + "</small></a>";
      }).join("") + "</div>" + (CN.onsite ? '<div id="t-upnext"></div>' : "");
  }

  // Now and next from my schedule (saved talks and meetings, assets/onsite.js), in the conference's time zone.
  function upNext(c) {
    CN.api("GET", "/api/me/schedule?conf=" + encodeURIComponent(c.id)).then(function (j) {
      var box = $("#t-upnext");
      if (!box) return;
      var hm = function (iso) {
        try { return new Intl.DateTimeFormat("en-GB", { timeZone: j.tz || undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)); }
        catch (e) { var d = new Date(iso); return CN.pad(d.getHours()) + ":" + CN.pad(d.getMinutes()); }
      };
      var now = Date.now();
      var items = (j.items || []).filter(function (i) { return Date.parse(i.end) > now && !(i.talk && i.talk.status === "cancelled"); });
      var cur = items.filter(function (i) { return Date.parse(i.start) <= now; })[0];
      var next = items.filter(function (i) { return i !== cur; }).slice(0, 3);
      function what(i) { return i.talk ? i.talk.title : L("约见", "Meeting") + (i.meeting.place ? " · " + i.meeting.place : ""); }
      function where(i) { return i.talk ? (i.talk.room || "") : i.meeting.status === "pending" ? L("等待对方回复", "Awaiting reply") : L("已确认", "Confirmed"); }
      var html = "";
      if (cur) {
        html += '<a class="t-now" href="' + confHref(c, "schedule") + '"><small>' + esc(L("正在进行 · {hm} 结束", "Happening now · ends {hm}", { hm: hm(cur.end) })) + "</small><b>" + esc(what(cur)) + "</b><span>" + esc(where(cur)) + "</span></a>";
      }
      var changed = items.filter(function (i) { return i.talk && i.talk.unseen && i.talk.changed; })[0];
      if (changed) {
        var ch = changed.talk.changed;
        html += '<a class="t-alert" href="' + confHref(c, "schedule") + '"><b>' + esc(ch.status ? L("报告取消", "Cancelled.") : ch.room ? L("更换会场", "Room change.") : L("时间调整", "Time change.")) + "</b> " +
          esc(ch.room ? L("{hm} 的报告改到 {room}", "Your {hm} talk moved to {room}.", { hm: hm(changed.start), room: changed.talk.room }) : L("“{title}”改到 {hm}", "“{title}” now starts at {hm}.", { title: changed.talk.title, hm: hm(changed.start) })) + "</a>";
      }
      html += '<h2 class="t-label t-label-row"><span>' + esc(L("接下来", "Up next")) + '</span><a href="' + confHref(c, "schedule") + '">' + esc(L("完整日程", "Full schedule")) + "</a></h2>";
      html += next.length ? '<div class="t-card t-list">' + next.map(function (i) {
        return '<a class="t-row t-slot" href="' + confHref(c, "schedule") + '"><span class="t-time">' + esc(hm(i.start)) + '</span><span class="t-grow"><b>' + esc(what(i)) + "</b><small>" + esc(where(i)) + "</small></span></a>";
      }).join("") + "</div>" : '<a class="t-card t-row t-link" href="' + confHref(c, "schedule") + '">' + svg("schedule") + '<span class="t-grow"><b>' + esc(L("收藏感兴趣的报告", "Save the talks you plan to attend")) + "</b><small>" +
        esc(L("开始前将提醒您，会场变更时也将通知您", "You will be reminded before each talk and notified of any room change")) + '</small></span><span class="t-chev">›</span></a>';
      box.innerHTML = html;
    }).catch(function () {});
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest(".today [data-card]")) openCard();
  });

  /* ============================================================ conference sub-tabs (app) */
  CN.confTabs = function (view, c) {
    var q = new URLSearchParams((location.hash.split("?")[1] || ""));
    var names = ["about", "schedule", "people", "discuss", "photos", "prepare"].concat(CN.me && CN.records ? ["record"] : []); // travel planning is secondary to the conference itself
    var webTab = { overview: "about", trip: "prepare" }[q.get("tab")] || q.get("tab"); // the website's tab names
    var sec = names.indexOf(q.get("sec")) >= 0 ? q.get("sec") : names.indexOf(webTab) >= 0 ? webTab :
      c._status === "live" ? "schedule" : c._status === "past" ? "discuss" : "about";
    var labels = { about: L("概览", "Overview"), prepare: L("出行", "Travel"), schedule: L("日程", "Schedule"), people: L("同行", "Attendees"), discuss: L("讨论", "Discussion"), photos: L("相册", "Photos"), record: L("档案", "Record") };
    var strip = document.createElement("nav");
    strip.className = "ctabs";
    strip.setAttribute("role", "tablist");
    strip.innerHTML = names.map(function (k) { return '<button type="button" role="tab" data-csec="' + k + '">' + esc(labels[k]) + "</button>"; }).join("");
    var hero = view.querySelector(".conf-hero");
    hero.parentNode.insertBefore(strip, hero.nextSibling);

    // Sections that only exist in the app.
    var main = view.querySelector(".conf-main");
    var sched = document.createElement("section");
    sched.className = "app-sec"; sched.dataset.sec = "schedule"; sched.id = "app-schedule";
    main.insertBefore(sched, main.firstChild);
    var people = document.createElement("section");
    people.className = "app-sec"; people.dataset.sec = "people"; people.id = "app-people";
    main.appendChild(people);
    var rec = document.createElement("section");
    rec.className = "app-sec"; rec.dataset.sec = "record"; rec.id = "app-record";
    main.appendChild(rec);
    var mounted = {};
    function mount(k) {
      if (mounted[k]) return;
      mounted[k] = true;
      if (k === "schedule") {
        if (CN.onsite && CN.onsite.schedule) CN.onsite.schedule(sched, c, { mine: q.get("view") === "mine" });
        else sched.innerHTML = '<div class="ctab-empty">' + svg("schedule") + "<h2>" + esc(L("日程尚未公布", "The programme has not been published yet")) + "</h2><p>" +
          esc(L("主办方公布日程后，您可在此收藏报告、生成个人日程，并在报告时间或会场变更时收到提醒。", "Once the organizers publish the programme, you can save talks here to build your schedule and receive alerts about changes of time or room.")) + "</p></div>";
      }
      if (k === "record" && CN.records) CN.records.conf(rec, c);
      if (k === "people") {
        if (CN.onsite && CN.onsite.people) CN.onsite.people(people, c);
        else people.hidden = true;
      }
    }
    function show(k, push) {
      sec = k;
      mount(k);
      Array.prototype.forEach.call(strip.children, function (b) { var on = b.dataset.csec === k; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
      Array.prototype.forEach.call(view.querySelectorAll("[data-sec]:not(.conf-grid)"), function (el) {
        var on = el.dataset.sec.split(" ").indexOf(k) >= 0;
        el.classList.toggle("sec-off", !on);
      });
      view.querySelector(".conf-grid").dataset.sec = k;
      if (push) {
        history.replaceState(null, "", "#/c/" + encodeURIComponent(c.id) + "?sec=" + k);
        var top = strip.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(strip).top) || 0);
        if (window.scrollY > top) window.scrollTo(0, top);
      }
    }
    strip.addEventListener("click", function (e) { var b = e.target.closest("[data-csec]"); if (b) show(b.dataset.csec, true); });
    show(sec, false);
  };
})();
