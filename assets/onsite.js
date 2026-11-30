/* At the conference: the programme and my schedule (?tab=schedule), who's here and meetups (?tab=people),
   and business cards (#/card, #/card/<token>). Each view mounts into any element, so the app can place them
   in its own screens: CN.onsite.schedule(el, conf, { mine }), CN.onsite.people(el, conf), CN.onsite.card(el), CN.onsite.cardView(el, token). */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;
  var O = CN.onsite = {};

  /* ---------------- time in the conference's time zone ---------------- */
  var LOC = function () { return CN.lang === "zh" ? "zh-CN" : "en-GB"; };
  function fmt(iso, tz, opts) {
    try { return new Intl.DateTimeFormat(LOC(), Object.assign({ timeZone: tz }, opts)).format(new Date(iso)); }
    catch (e) { return new Intl.DateTimeFormat(LOC(), opts).format(new Date(iso)); }
  }
  function hm(iso, tz) { return fmt(iso, tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
  function dayKey(iso, tz) { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)); } catch (e) { return iso.slice(0, 10); } }
  function dayLabel(key, tz, long) {
    var d = key + "T12:00:00Z";
    return fmt(d, "UTC", long ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "short", day: "numeric", month: "short" });
  }
  function tzOffset(tz, ms) {
    var p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  }
  // "2026-12-02" + "09:30" in the conference's zone -> ISO in UTC.
  function zonedIso(day, time, tz) {
    var d = day.split("-"), t = time.split(":");
    var guess = Date.UTC(+d[0], +d[1] - 1, +d[2], +t[0], +t[1]);
    var ms = guess - tzOffset(tz, guess);
    var again = guess - tzOffset(tz, ms);
    return new Date(again).toISOString();
  }
  function tzName(tz, iso) {
    if (!tz || tz === "UTC") return "UTC";
    var city = tz.split("/").pop().replace(/_/g, " ");
    var off = Math.round(tzOffset(tz, Date.parse(iso || new Date().toISOString())) / 60000);
    var sign = off >= 0 ? "+" : "−", a = Math.abs(off);
    return city + " (GMT" + sign + Math.floor(a / 60) + (a % 60 ? ":" + CN.pad(a % 60) : "") + ")";
  }
  O.fmt = fmt; O.hm = hm;

  var KIND = {
    keynote: ["主旨报告", "Keynote"], panel: ["圆桌", "Panel"], poster: ["海报", "Posters"], workshop: ["研讨会", "Workshop"], tutorial: ["教程", "Tutorial"],
    break: ["休息", "Break"], social: ["社交活动", "Social"], session: ["分会场", "Session"], talk: ["报告", "Talk"],
  };
  function kindName(k) { var x = KIND[k] || KIND.talk; return L(x[0], x[1]); }
  var STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" fill="currentColor"/></svg>';

  /* ---------------- conference page tabs ---------------- */
  O.TABS = ["overview", "trip", "schedule", "people", "discuss"];
  O.tabStrip = function (c, tab, canTrip) {
    if (CN.APP) return ""; // the app shell draws its own conference strip (?sec=) and mounts these views itself
    var base = "#/c/" + encodeURIComponent(c.id);
    if (canTrip === undefined) canTrip = c._status !== "past" && c.mode !== "online" && !!CN.tripPanel;
    var items = [["overview", base, L("概览", "Overview")]].concat(canTrip ? [["trip", base + "?tab=trip", L("出行准备", "Travel planning")]] : [])
      .concat([["schedule", base + "?tab=schedule", L("日程", "Schedule")], ["people", base + "?tab=people", L("约见", "People")], ["discuss", base + "?tab=discuss", L("讨论", "Discussion")]]);
    return '<nav class="conf-tabs"><div class="wrap">' + items.map(function (t) {
      return '<a class="' + (tab === t[0] ? "on" : "") + '" href="' + t[1] + '">' + esc(t[2]) + "</a>";
    }).join("") + (CN.me ? '<a class="conf-tabs-card" href="#/card">' + esc(L("我的名片", "My card")) + "</a>" : "") + "</div></nav>";
  };

  /* ================================================================ schedule */
  O.schedule = function (el, c, opts) {
    opts = opts || {};
    var mine = !!opts.mine, data = null, sched = null, day = null, roomSel = "", qText = "";
    var base = "#/c/" + encodeURIComponent(c.id) + "?tab=schedule";
    el.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';

    function load() {
      return Promise.all([
        CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/programme"),
        CN.me ? CN.api("GET", "/api/me/schedule?conf=" + encodeURIComponent(c.id)) : Promise.resolve(null),
      ]).then(function (r) { data = r[0]; sched = r[1]; render(); })
        .catch(function (e) { el.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    function days() {
      var seen = {}, out = [];
      data.talks.forEach(function (t) { var k = dayKey(t.start, data.tz); if (!seen[k]) { seen[k] = 1; out.push(k); } });
      return out;
    }
    function changeNote(t) {
      var ch = t.changed; if (!ch) return "";
      var bits = [];
      if (t.status === "cancelled") bits.push(L("已取消", "Cancelled"));
      if (ch.room) bits.push(L("换到 " + (t.room || "新会场") + "（原 " + (ch.room.from || "—") + "）", "Moved to " + (t.room || "a new room") + " (was " + (ch.room.from || "—") + ")"));
      if (ch.time) bits.push(L("改到 " + dayLabel(dayKey(t.start, data.tz), data.tz) + " " + hm(t.start, data.tz) + "（原 " + hm(ch.time.from, data.tz) + "）",
        "New time " + dayLabel(dayKey(t.start, data.tz), data.tz) + " " + hm(t.start, data.tz) + " (was " + hm(ch.time.from, data.tz) + ")"));
      if (ch.status && t.status !== "cancelled") bits.push(L("已恢复", "Reinstated"));
      return bits.length ? '<p class="talk-change">' + esc(bits.join(" · ")) + "</p>" : "";
    }
    function talkCard(t, opt) {
      opt = opt || {};
      var dim = t.kind === "break";
      return '<article class="talk' + (t.saved ? " saved" : "") + (t.status === "cancelled" ? " cancelled" : "") + (dim ? " dim" : "") + (opt.unseen ? " unseen" : "") + '" data-talk="' + t.id + '">' +
        '<div class="talk-main">' +
        (opt.time ? '<p class="talk-when">' + esc(hm(t.start, data.tz) + "–" + hm(t.end, data.tz)) + "</p>" : "") +
        (function () {
          // The session name is left out when it only repeats the kind ("Keynote", "Posters").
          var kind = t.kind !== "talk" ? kindName(t.kind) : "", sess = t.session && [kind.toLowerCase(), t.kind].indexOf(t.session.toLowerCase().replace(/s$/, "")) < 0 && t.session.toLowerCase() !== kind.toLowerCase() ? t.session : "";
          return kind || sess ? '<p class="talk-meta">' + (kind ? '<span class="talk-kind k-' + esc(t.kind) + '">' + esc(kind) + "</span>" : "") + (sess ? "<span>" + esc(sess) + "</span>" : "") + "</p>" : "";
        })() +
        "<h3>" + esc(t.title) + "</h3>" +
        (t.speakers ? '<p class="talk-speakers">' + esc(t.speakers) + "</p>" : "") +
        changeNote(t) +
        '<div class="talk-foot">' + (t.room ? '<span class="talk-room">' + CN.PIN + esc(t.room) + "</span>" : "") +
        (t.abstract ? '<button type="button" class="linkbtn small" data-abs="' + t.id + '">' + esc(L("摘要", "Abstract")) + "</button>" : "") +
        (data.forum && !dim ? (t.topic_id ? '<a class="small" href="#/topic/' + t.topic_id + '">' + esc(L("讨论", "Discussion")) + "</a>" : '<button type="button" class="linkbtn small" data-topic="' + t.id + '">' + esc(L("讨论", "Discussion")) + "</button>") : "") +
        (t.link && CN.safeUrl(t.link) ? '<a class="small" href="' + esc(t.link) + '" target="_blank" rel="noopener">' + esc(L("论文", "Paper")) + " ↗</a>" : "") +
        "</div>" + (t.abstract ? '<p class="talk-abs" id="abs-' + t.id + '" hidden>' + esc(t.abstract) + "</p>" : "") + "</div>" +
        (dim ? "" : '<button type="button" class="star' + (t.saved ? " on" : "") + '" data-save="' + t.id + '" aria-pressed="' + !!t.saved + '" title="' + esc(t.saved ? L("从我的日程移除", "Remove from my schedule") : L("加入我的日程", "Add to my schedule")) + '">' + STAR + "</button>") +
        "</article>";
    }
    function head() {
      var n = sched ? sched.items.length : 0, unseen = sched ? sched.unseen : 0;
      return '<div class="sched-head"><div class="seg-pill" role="tablist">' +
        '<a role="tab" class="' + (mine ? "" : "on") + '" href="' + base + '">' + esc(L("全部日程", "Full programme")) + "</a>" +
        '<a role="tab" class="' + (mine ? "on" : "") + '" href="' + base + '&view=mine">' + esc(L("我的日程", "My schedule")) + (n ? " <b>" + n + "</b>" : "") + (unseen ? '<i class="dot" title="' + esc(L("有变更", "Changes")) + '"></i>' : "") + "</a></div>" +
        '<p class="muted small sched-tz">' + esc(L("时间为会议当地时间：", "Times are shown in the conference's local time: ") + tzName(data.tz, data.talks[0] && data.talks[0].start)) + "</p></div>";
    }
    function render() {
      if (!data.talks.length && !(mine && sched && sched.items.length)) {
        el.innerHTML = head() + '<div class="empty sched-empty"><h3>' + esc(L("日程尚未公布", "The programme has not been published yet")) + "</h3><p>" +
          esc(L("主办方公布日程后将添加至此处。届时您可收藏感兴趣的报告，开始前将收到提醒；报告更换会场或调整时间时，也将及时通知您。", "The programme will be added here once the organizers publish it. You can then save talks and receive a reminder before each one, as well as prompt notice of any change of room or time.")) + "</p></div>";
        return;
      }
      if (mine) return renderMine();
      var ds = days();
      if (!day || ds.indexOf(day) < 0) {
        var today = dayKey(new Date().toISOString(), data.tz);
        day = ds.indexOf(today) >= 0 ? today : ds[0];
      }
      var list = data.talks.filter(function (t) {
        if (dayKey(t.start, data.tz) !== day) return false;
        if (roomSel && t.room !== roomSel) return false;
        if (qText) { var hay = (t.title + " " + t.speakers + " " + t.session).toLowerCase(); if (hay.indexOf(qText) < 0) return false; }
        return true;
      });
      var slots = [], byStart = {};
      list.forEach(function (t) { var k = t.start; if (!byStart[k]) { byStart[k] = []; slots.push(k); } byStart[k].push(t); });
      el.innerHTML = head() +
        '<div class="sched-bar"><div class="day-chips">' + ds.map(function (d, i) {
          return '<button type="button" class="' + (d === day ? "on" : "") + '" data-day="' + d + '"><small>' + esc(L("第 " + (i + 1) + " 天", "Day " + (i + 1))) + "</small>" + esc(dayLabel(d, data.tz)) + "</button>";
        }).join("") + "</div>" +
        '<div class="sched-filters"><input type="search" id="sched-q" placeholder="' + esc(L("搜索报告或报告人", "Search talks or speakers")) + '" value="' + esc(qText) + '">' +
        (data.rooms.length > 1 ? '<select id="sched-room"><option value="">' + esc(L("全部会场", "All rooms")) + "</option>" + data.rooms.map(function (r) { return '<option' + (r === roomSel ? " selected" : "") + ">" + esc(r) + "</option>"; }).join("") + "</select>" : "") + "</div></div>" +
        (slots.length ? '<div class="slots">' + slots.map(function (s) {
          var ts = byStart[s];
          return '<section class="slot"><div class="slot-time"><b>' + esc(hm(s, data.tz)) + "</b><small>" + esc(hm(ts[0].end, data.tz)) + "</small></div>" +
            '<div class="slot-talks' + (ts.length > 1 ? " parallel" : "") + '">' + ts.map(function (t) { return talkCard(t); }).join("") + "</div></section>";
        }).join("") + "</div>" : '<p class="muted center">' + esc(L("没有符合条件的报告", "No matching talks")) + "</p>") +
        (CN.me ? "" : '<p class="muted small center">' + esc(L("登录后可收藏报告，并在开始前收到提醒。", "Sign in to save talks and receive a reminder before each one.")) + "</p>");
    }
    function renderMine() {
      if (!CN.me) { el.innerHTML = head() + '<div class="empty"><h3>' + esc(L("登录后可查看您的日程", "Sign in to view your schedule")) + '</h3><div class="row-actions"><a class="btn" href="#/login">' + esc(L("登录", "Sign in")) + "</a></div></div>"; return; }
      var items = sched.items, groups = [], byDay = {};
      items.forEach(function (it) { var k = dayKey(it.start, data.tz); if (!byDay[k]) { byDay[k] = []; groups.push(k); } byDay[k].push(it); });
      var opts = [0, 5, 10, 15, 30, 60];
      el.innerHTML = head() +
        '<div class="mine-bar"><label class="remind">' + esc(L("开始前提醒我", "Remind me before it starts")) + ' <select id="remind">' + opts.map(function (n) {
          return '<option value="' + n + '"' + (n === sched.remind_minutes ? " selected" : "") + ">" + esc(n ? L(n + " 分钟", n + " min before") : L("不提醒", "Off")) + "</option>";
        }).join("") + "</select></label>" +
        (CN.APP || !items.length ? "" : '<button type="button" class="linkbtn small" id="mine-ics">' + esc(L("导出到日历", "Export to calendar")) + "</button>") + "</div>" +
        (sched.unseen ? '<p class="notice-line">' + esc(L(sched.unseen + " 个报告有变动，已用黄色标出。", sched.unseen + (sched.unseen > 1 ? " talks have" : " talk has") + " changed, marked in amber.")) + "</p>" : "") +
        (items.length ? groups.map(function (g) {
          return '<section class="mine-day"><h3>' + esc(dayLabel(g, data.tz, true)) + "</h3>" + byDay[g].map(function (it) {
            if (it.type === "talk") return talkCard(it.talk, { time: true, unseen: it.talk.unseen });
            var m = it.meeting;
            return '<article class="talk meet-item' + (m.status === "pending" ? " pending" : "") + '"><div class="talk-main"><p class="talk-when">' + esc(hm(m.start, data.tz) + "–" + hm(m.end, data.tz)) + "</p>" +
              '<p class="talk-meta"><span class="talk-kind k-meet">' + esc(m.status !== "pending" ? L("约见", "Meeting") : m.mine ? L("约见 · 等待对方回复", "Meeting · awaiting reply") : L("约见请求 · 待您回复", "Meeting request · awaiting your reply")) + "</span></p>" +
              '<h3><a href="#/u/' + m.with.id + '">' + esc(m.with.name) + "</a></h3>" + (m.note ? '<p class="talk-speakers">' + esc(m.note) + "</p>" : "") +
              '<div class="talk-foot">' + (m.place ? '<span class="talk-room">' + CN.PIN + esc(m.place) + "</span>" : "") + '<a class="small" href="#/c/' + encodeURIComponent(c.id) + '?tab=people">' + esc(L("查看约见", "Meetings")) + "</a></div></div>" +
              CN.avatar(m.with, 40) + "</article>";
          }).join("") + "</section>";
        }).join("") : '<div class="empty"><h3>' + esc(L("您尚未收藏报告", "No saved talks yet")) + "</h3><p>" + esc(L("在全部日程中点击 ☆ 收藏。已接受的约见也将显示在此处。", "Select ☆ in the full programme to save a talk. Accepted meetings also appear here.")) + '</p><div class="row-actions"><a class="btn" href="' + base + '">' + esc(L("查看全部日程", "View the programme")) + "</a></div></div>");
      if (sched.unseen) setTimeout(function () { CN.api("POST", "/api/me/schedule/seen", { conf: c.id }).catch(function () {}); }, 1500);
    }

    el.addEventListener("click", function (e) {
      var d = e.target.closest("[data-day]");
      if (d) { day = d.dataset.day; render(); return; }
      var ab = e.target.closest("[data-abs]");
      if (ab) { var p = el.querySelector("#abs-" + ab.dataset.abs); if (p) p.hidden = !p.hidden; return; }
      var tp = e.target.closest("[data-topic]");
      if (tp) {
        if (!CN.requireLogin()) return;
        CN.api("POST", "/api/talks/" + tp.dataset.topic + "/topic").then(function (j) { location.hash = "#/topic/" + j.id; }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var sv = e.target.closest("[data-save]");
      if (sv) {
        if (!CN.requireLogin()) return;
        var id = +sv.dataset.save, t = data.talks.filter(function (x) { return x.id === id; })[0] || { saved: true };
        var on = !t.saved;
        CN.api(on ? "POST" : "DELETE", "/api/talks/" + id + "/save").then(function () {
          CN.toast(on ? L("已加入我的日程，开始前将提醒您", "Added to your schedule. You will be reminded before it starts.") : L("已从我的日程移除", "Removed from your schedule"));
          if (on && !CN.myAttendance[c.id]) CN.myAttendance[c.id] = "interested";
          return load();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      if (e.target.closest("#mine-ics")) exportIcs();
    });
    el.addEventListener("input", function (e) {
      if (e.target.id === "sched-q") { qText = e.target.value.trim().toLowerCase(); clearTimeout(el._t); el._t = setTimeout(function () { var pos = e.target.selectionStart; render(); var i = el.querySelector("#sched-q"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 200); }
    });
    el.addEventListener("change", function (e) {
      if (e.target.id === "sched-room") { roomSel = e.target.value; render(); }
      if (e.target.id === "remind") {
        CN.api("PUT", "/api/me/schedule/settings", { remind_minutes: +e.target.value }).then(function (j) {
          sched.remind_minutes = j.remind_minutes;
          CN.toast(j.remind_minutes ? L("将在开始前 " + j.remind_minutes + " 分钟提醒您", "You will be reminded " + j.remind_minutes + " minutes before") : L("已关闭提醒", "Reminders off"));
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      }
    });
    function exportIcs() {
      var stamp = function (iso) { return iso.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"); };
      var e = function (s) { return String(s || "").replace(/[\\;,]/g, function (x) { return "\\" + x; }).replace(/\n/g, "\\n"); };
      var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Confeine//Schedule//EN", "CALSCALE:GREGORIAN"];
      sched.items.forEach(function (it) {
        var t = it.talk, m = it.meeting;
        if (t && t.status === "cancelled") return;
        lines.push("BEGIN:VEVENT", "UID:" + (t ? "talk-" + t.id : "meet-" + m.id) + "@confeine.com", "DTSTAMP:" + stamp(new Date().toISOString()),
          "DTSTART:" + stamp(it.start), "DTEND:" + stamp(it.end),
          "SUMMARY:" + e(t ? t.title : L("约见 ", "Meeting with ") + m.with.name), "LOCATION:" + e(t ? t.room : m.place),
          "DESCRIPTION:" + e((t ? t.speakers : m.note) + "\n" + c.acronym + " " + c.year), "END:VEVENT");
      });
      lines.push("END:VCALENDAR");
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
      a.download = c.acronym.replace(/\W+/g, "") + "-" + c.year + "-my-schedule.ics";
      document.body.appendChild(a); a.click(); a.remove();
    }
    var off = CN.onLive("schedule", function (p) { if (p.conf_id === c.id) load(); });
    CN.cleanup.push(off);
    load();
  };

  /* ================================================================ people: who's here and meetups */
  O.people = function (el, c) {
    var here = null, filter = "";
    if (!CN.me) {
      el.innerHTML = '<div class="empty"><h3>' + esc(L("登录后可查看在场学者", "Sign in to see who is at the venue")) + "</h3><p>" +
        esc(L("会议期间，参会学者可标记“我在会场”，并接受咖啡交流或会面邀约。", "During the conference, attendees can mark themselves as present and accept invitations for coffee or a meeting.")) +
        '</p><div class="row-actions"><a class="btn" href="#/login?next=' + encodeURIComponent("/c/" + c.id + "?tab=people") + '">' + esc(L("登录", "Sign in")) + "</a></div></div>";
      return;
    }
    el.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    function load() {
      return CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/here").then(function (j) { here = j; render(); })
        .catch(function (e) { el.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    function statusBox() {
      if (!here.open) {
        return '<section class="panel here-me"><h2>' + esc(L("会场功能尚未开放", "Available closer to the conference")) + "</h2><p class=\"muted small\">" +
          esc(L("从 " + fmt(here.opens_at, here.tz, { day: "numeric", month: "long" }) + " 起（会前 3 天），去参会的学者可以标记“我在会场”，互相约咖啡、约见面。",
            "From " + fmt(here.opens_at, here.tz, { day: "numeric", month: "long" }) + " (3 days before), people who are going can mark themselves as here and set up coffees and meetings.")) + "</p></section>";
      }
      var me = here.me;
      if (!me) {
        return '<section class="panel here-me"><h2>' + esc(L("您是否在会场？", "Are you at the venue?")) + '</h2><p class="muted small">' +
          esc(L("标记后，其他参会学者可看到您在场，并向您发起约见。您可随时取消标记。", "Once marked as present, other attendees can see you and send meeting requests. You can turn this off at any time.")) + "</p>" + presenceForm({ visible: "everyone", open: true, note: "" }) + "</section>";
      }
      return '<section class="panel here-me on"><div class="here-state"><span class="here-dot"></span><div><b>' + esc(L("您已标记在会场", "You are marked as present")) + "</b><p class=\"muted small\">" +
        esc((me.visible === "friends" ? L("只有好友能看到", "Visible to friends only") : L("参会学者都能看到", "Visible to everyone at the conference")) + " · " + (me.open ? L("接受约见", "Open to meeting") : L("暂不接受约见", "Not taking requests"))) +
        "</p>" + (me.note ? '<p class="here-note">“' + esc(me.note) + "”</p>" : "") + '</div></div><details class="here-edit"><summary class="linkbtn small">' + esc(L("修改", "Edit")) + "</summary>" + presenceForm(me) +
        '</details><button type="button" class="linkbtn small muted" id="leave">' + esc(L("我已离开会场", "I have left the venue")) + "</button></section>";
    }
    function presenceForm(p) {
      return '<form class="presence-form" id="presence-form">' +
        '<div class="radio-row"><label><input type="radio" name="visible" value="everyone"' + (p.visible !== "friends" ? " checked" : "") + "> " + esc(L("参会学者都能看到", "Everyone at the conference")) + "</label>" +
        '<label><input type="radio" name="visible" value="friends"' + (p.visible === "friends" ? " checked" : "") + "> " + esc(L("仅好友可见", "Friends only")) + "</label></div>" +
        '<label class="f-check"><input type="checkbox" name="open"' + (p.open ? " checked" : "") + "><span>" + esc(L("接受咖啡交流 / 会面邀约", "Open to coffee and meeting requests")) + "</span></label>" +
        '<label class="f"><span>' + esc(L("希望交流的话题（选填）", "Topics you would like to discuss (optional)")) + '</span><input name="note" maxlength="140" value="' + esc(p.note || "") + '" placeholder="' + esc(L("例：寻找图学习方向的合作者", "e.g. Seeking collaborators in graph learning")) + '"></label>' +
        '<button class="btn sun" type="submit">' + esc(here.me ? L("保存", "Save") : L("我在会场", "I am at the venue")) + "</button></form>";
    }
    function meetRow(m) {
      var when = fmt(m.start, here.tz, { weekday: "short", day: "numeric", month: "short" }) + " " + hm(m.start, here.tz) + "–" + hm(m.end, here.tz);
      var act = "";
      if (m.status === "pending" && !m.mine) act = '<div class="row-actions"><button class="btn sun small" data-meet="' + m.id + ':accept">' + esc(L("接受", "Accept")) + '</button><button class="btn ghost small" data-meet="' + m.id + ':decline">' + esc(L("婉拒", "Decline")) + "</button></div>";
      else if (m.status === "pending" || m.status === "accepted") act = '<div class="row-actions"><button class="btn ghost small" data-dm="' + m.with.id + '">' + esc(L("发消息", "Message")) + '</button><button class="linkbtn small muted" data-meet="' + m.id + ':cancel">' + esc(m.status === "pending" ? L("撤回", "Withdraw") : L("取消约见", "Cancel")) + "</button></div>";
      var st = { pending: m.mine ? L("等待对方回复", "Awaiting reply") : L("希望与您会面", "Would like to meet you"), accepted: L("已确认", "Confirmed"), declined: L("对方无法赴约", "Unavailable"), cancelled: L("已取消", "Cancelled") }[m.status];
      return '<li class="meet ' + m.status + '">' + CN.avatar(m.with, 40) + '<div class="meet-body"><p><a href="#/u/' + m.with.id + '"><b>' + esc(m.with.name) + '</b></a> <span class="meet-st">' + esc(st) + "</span></p>" +
        '<p class="small">' + esc(when) + (m.place ? " · " + esc(m.place) : "") + "</p>" + (m.note ? '<p class="small muted">“' + esc(m.note) + "”</p>" : "") +
        (m.reply ? '<p class="small muted">' + esc(L("回复：", "Reply: ") + m.reply) + "</p>" : "") + act + "</div></li>";
    }
    function meetingsBox() {
      var ms = here.meetings, now = Date.now();
      var incoming = ms.filter(function (m) { return m.status === "pending" && !m.mine && Date.parse(m.end) > now; });
      var upcoming = ms.filter(function (m) { return (m.status === "accepted" || (m.status === "pending" && m.mine)) && Date.parse(m.end) > now; });
      var past = ms.filter(function (m) { return incoming.indexOf(m) < 0 && upcoming.indexOf(m) < 0; });
      return '<section class="panel"><div class="panel-head"><h2>' + esc(L("我的约见", "My meetings")) + "</h2></div>" +
        (incoming.length ? '<h3 class="sub-h">' + esc(L("待您回复", "Awaiting your reply")) + '</h3><ul class="meets">' + incoming.map(meetRow).join("") + "</ul>" : "") +
        (upcoming.length ? '<h3 class="sub-h">' + esc(L("即将进行", "Coming up")) + '</h3><ul class="meets">' + upcoming.map(meetRow).join("") + "</ul>" : "") +
        (!incoming.length && !upcoming.length ? '<p class="muted small">' + esc(L("暂无约见。可在左侧找到希望结识的学者，点击“约见”。", "No meetings yet. Find someone in the list and select “Ask to meet”.")) + "</p>" : "") +
        (past.length ? '<details class="past-meets"><summary class="muted small">' + esc(L("已结束或取消（" + past.length + "）", "Past or cancelled (" + past.length + ")")) + '</summary><ul class="meets">' + past.map(meetRow).join("") + "</ul></details>" : "") +
        "</section>";
    }
    function personCard(p) {
      return '<li class="here-person">' + '<a href="#/u/' + p.user.id + '">' + CN.avatar(p.user, 48) + '</a><div class="hp-body"><p class="hp-name"><a href="#/u/' + p.user.id + '">' + esc(p.user.name) + "</a>" +
        (p.friends ? ' <span class="chip">' + esc(L("好友", "Friend")) + "</span>" : "") + '</p><p class="small muted hp-line">' + esc(CN.userLine(p.user)) + "</p>" +
        (p.note ? '<p class="small hp-note">“' + esc(p.note) + "”</p>" : "") + "</div>" +
        '<div class="hp-act">' + (p.open ? '<button class="btn small" data-ask="' + p.user.id + '">' + esc(L("约见", "Request a meeting")) + "</button>" : '<span class="muted small">' + esc(L("暂不接受约见", "Not accepting requests")) + "</span>") +
        '<button class="linkbtn small" data-dm="' + p.user.id + '">' + esc(L("发消息", "Message")) + "</button></div></li>";
    }
    function render() {
      var people = here.people.filter(function (p) { return !filter || (p.user.name + " " + CN.userLine(p.user) + " " + p.note).toLowerCase().indexOf(filter) >= 0; });
      var friendsFirst = people.filter(function (p) { return p.friends; }).concat(people.filter(function (p) { return !p.friends; }));
      el.innerHTML = '<div class="people-grid"><div class="people-main"><section class="panel"><div class="panel-head"><h2>' + esc(L("在场学者", "At the venue")) + '</h2><span class="muted small">' +
        esc(here.open ? L(here.people.length + " 人", here.people.length + " here") : "") + "</span></div>" +
        (here.people.length > 6 ? '<input type="search" class="here-search" id="here-q" placeholder="' + esc(L("搜索姓名、单位或话题", "Search names, institutions or topics")) + '" value="' + esc(filter) + '">' : "") +
        (friendsFirst.length ? '<ul class="here-list">' + friendsFirst.map(personCard).join("") + "</ul>" :
          '<p class="muted small">' + esc(here.open ? L("暂无其他学者标记在场。标记本人后，其他学者即可找到您。", "No one else is marked as present yet. Mark yourself so that others can find you.") : L("会议开始前 3 天开放。", "Available 3 days before the conference.")) + "</p>") +
        '<p class="muted small here-privacy">' + esc(L("仅显示主动标记在场的学者；存在拉黑关系的双方互不可见。", "Only people who have marked themselves as present are shown. People who have blocked each other cannot see each other.")) + "</p>" +
        '</section></div><aside class="people-side">' + statusBox() + meetingsBox() +
        '<a class="panel card-promo" href="#/card"><b>' + esc(L("交换电子名片", "Exchange digital cards")) + '</b><span class="muted small">' + esc(L("出示二维码，对方扫码后即可互存名片并成为好友。", "Show your QR code. A single scan saves both cards and connects you as friends.")) + "</span></a>" +
        "</aside></div>";
    }
    function askDialog(uid) {
      var p = here.people.filter(function (x) { return x.user.id === uid; })[0];
      if (!p) return;
      var start = dayKey(here.start, here.tz), end = dayKey(new Date(Date.parse(here.end) - 60000).toISOString(), here.tz), days = [];
      for (var d = new Date(start + "T12:00:00Z"); d.toISOString().slice(0, 10) <= end && days.length < 14; d = new Date(d.getTime() + 864e5)) days.push(d.toISOString().slice(0, 10));
      var today = dayKey(new Date().toISOString(), here.tz);
      var nowT = Date.now() + 30 * 60000, next = new Date(nowT);
      var hh = fmt(next.toISOString(), here.tz, { hour: "2-digit", hourCycle: "h23" }).replace(/\D/g, ""), mm = Math.ceil(next.getUTCMinutes() / 15) * 15 % 60;
      var dlg = document.createElement("dialog");
      dlg.className = "ask-dialog";
      dlg.innerHTML = '<form method="dialog" class="ask-box" id="ask-form"><div class="ask-top">' + CN.avatar(p.user, 44) + "<div><h2>" + esc(L("约见", "Request a meeting")) + "</h2><p class=\"muted small\">" + esc(p.user.name) + "</p></div></div>" +
        '<div class="ask-row"><label class="f"><span>' + esc(L("日期", "Day")) + '</span><select name="day">' + days.map(function (d) { return '<option value="' + d + '"' + (d === today ? " selected" : "") + ">" + esc(dayLabel(d, here.tz)) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f"><span>' + esc(L("时间", "Time")) + '</span><input type="time" name="time" step="900" required value="' + (days.indexOf(today) >= 0 && +hh >= 7 && +hh <= 20 ? CN.pad(+hh) + ":" + CN.pad(mm) : "10:00") + '"></label>' +
        '<label class="f"><span>' + esc(L("时长", "Length")) + '</span><select name="minutes"><option value="15">15 min</option><option value="30" selected>30 min</option><option value="45">45 min</option><option value="60">1 h</option></select></label></div>' +
        '<label class="f"><span>' + esc(L("地点", "Place")) + '</span><input name="place" maxlength="120" list="ask-places" placeholder="' + esc(L("例：咖啡区、海报区入口", "e.g. Coffee area, poster hall entrance")) + '"></label>' +
        '<datalist id="ask-places"><option>' + esc(L("咖啡区", "Coffee area")) + "</option><option>" + esc(L("签到处", "Registration desk")) + "</option><option>" + esc(L("海报区", "Poster hall")) + "</option></datalist>" +
        '<label class="f"><span>' + esc(L("希望交流的话题（选填）", "Topics you would like to discuss (optional)")) + '</span><textarea name="note" rows="2" maxlength="400"></textarea></label>' +
        '<p class="muted small">' + esc(L("时间为会议当地时间：", "Conference local time: ") + tzName(here.tz, here.start)) + "</p>" +
        '<div class="row-actions"><button class="btn sun" value="send">' + esc(L("发送邀约", "Send request")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div></form>";
      document.body.appendChild(dlg);
      dlg.addEventListener("close", function () {
        var f = dlg.querySelector("form");
        if (dlg.returnValue === "send") {
          CN.api("POST", "/api/conferences/" + encodeURIComponent(c.id) + "/meetings", { to: uid, start: zonedIso(f.day.value, f.time.value, here.tz), minutes: +f.minutes.value, place: f.place.value, note: f.note.value })
            .then(function () { CN.toast(L("已发送，对方接受后将加入您的日程", "Request sent. It will be added to your schedule once accepted.")); load(); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        }
        dlg.remove();
      });
      dlg.showModal();
    }
    el.addEventListener("submit", function (e) {
      if (e.target.id !== "presence-form") return;
      e.preventDefault();
      var f = e.target;
      CN.api("PUT", "/api/conferences/" + encodeURIComponent(c.id) + "/presence", { visible: f.visible.value, open: f.open.checked, note: f.note.value }).then(function () {
        CN.myAttendance[c.id] = "going";
        CN.toast(L("已标记在会场", "You are marked as present")); load();
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    el.addEventListener("click", function (e) {
      var a = e.target.closest("[data-ask]");
      if (a) { askDialog(+a.dataset.ask); return; }
      if (e.target.closest("#leave")) { CN.api("DELETE", "/api/conferences/" + encodeURIComponent(c.id) + "/presence").then(function () { CN.toast(L("已取消在场标记", "You are no longer marked as present")); load(); }); return; }
      var mt = e.target.closest("[data-meet]");
      if (mt) {
        var x = mt.dataset.meet.split(":");
        CN.api("POST", "/api/meetings/" + x[0] + "/" + x[1]).then(function () {
          CN.toast({ accept: L("已接受并加入您的日程", "Accepted and added to your schedule"), decline: L("已婉拒", "Declined"), cancel: L("已取消", "Cancelled") }[x[1]]);
          load();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      }
    });
    el.addEventListener("input", function (e) {
      if (e.target.id === "here-q") { filter = e.target.value.trim().toLowerCase(); var pos = e.target.selectionStart; render(); var i = el.querySelector("#here-q"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }
    });
    var prev = CN.onPending;
    CN.onPending = function () { if (prev) prev(); if (el.isConnected) load(); };
    CN.cleanup.push(function () { CN.onPending = null; });
    load();
  };

  /* ================================================================ business cards */
  function loadQr() {
    return new Promise(function (ok, bad) {
      if (window.qrcode) return ok();
      var s = document.createElement("script"); s.src = "assets/qrcode.js"; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
  }
  function qrSvg(text) {
    var q = window.qrcode(0, "M"); q.addData(text); q.make();
    var n = q.getModuleCount(), path = "";
    for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) path += "M" + k + " " + r + "h1v1h-1z";
    return '<svg class="qr" viewBox="-2 -2 ' + (n + 4) + " " + (n + 4) + '" shape-rendering="crispEdges" role="img" aria-label="QR"><rect x="-2" y="-2" width="' + (n + 4) + '" height="' + (n + 4) + '" fill="#fff"/><path d="' + path + '" fill="#16213a"/></svg>';
  }
  var publicBase = function () { return (CN.APP ? CN.API : location.origin) || "https://confeine.com"; };
  function cardLink(token) { return publicBase() + "/k/" + token; }
  function cardFace(k) {
    var links = [];
    if (k.contact && k.contact.work_email) links.push('<a href="mailto:' + esc(k.contact.work_email) + '">' + esc(k.contact.work_email) + "</a>");
    if (k.orcid) links.push('<a href="https://orcid.org/' + esc(k.orcid) + '" target="_blank" rel="noopener">ORCID ' + esc(k.orcid) + "</a>");
    if (CN.safeUrl(k.homepage)) links.push('<a href="' + esc(k.homepage) + '" target="_blank" rel="noopener">' + esc(k.homepage.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")) + "</a>");
    if (CN.safeUrl(k.linkedin)) links.push('<a href="' + esc(k.linkedin) + '" target="_blank" rel="noopener">LinkedIn</a>');
    if (CN.safeUrl(k.scholar_url)) links.push('<a href="' + esc(k.scholar_url) + '" target="_blank" rel="noopener">Google Scholar</a>');
    var field = CN.fieldName(k.field, k.sub);
    return '<div class="bcard"><div class="bcard-top">' + CN.avatar(k, 64) + '<div class="bcard-id"><h2>' + esc(k.name) + "</h2>" +
      (k.title ? '<p class="bcard-title">' + esc(k.title) + "</p>" : "") + (k.institution ? '<p class="bcard-inst">' + esc(k.institution) + (k.work_domain ? ' <span class="verified" title="' + esc(L("已验证工作邮箱 ", "Verified work email at ") + k.work_domain) + '">✓</span>' : "") + "</p>" : "") + "</div></div>" +
      (field || (k.topics && k.topics.length) ? '<p class="bcard-field">' + esc([field].concat(k.topics || []).filter(Boolean).slice(0, 4).join(" · ")) + "</p>" : "") +
      (k.metrics_verified && k.h_index ? '<p class="bcard-metrics"><span><b>' + esc(CN.num(k.citations)) + "</b> " + esc(L("引用", "citations")) + "</span><span><b>" + k.h_index + "</b> h-index</span></p>" : "") +
      (links.length ? '<p class="bcard-links">' + links.join("") + "</p>" : "") +
      '<p class="bcard-brand">Confeine</p></div>';
  }

  // The card someone sees after scanning: a formal, upright business card. Photo and name on top,
  // the name large, title and institution smaller beneath; research areas and contacts below a rule.
  function cardPortrait(k) {
    var rows = [];
    if (k.contact && k.contact.work_email) rows.push(["Email", '<a href="mailto:' + esc(k.contact.work_email) + '">' + esc(k.contact.work_email) + "</a>"]);
    if (CN.safeUrl(k.homepage)) rows.push([L("主页", "Website"), '<a href="' + esc(k.homepage) + '" target="_blank" rel="noopener">' + esc(k.homepage.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")) + "</a>"]);
    if (k.orcid) rows.push(["ORCID", '<a href="https://orcid.org/' + esc(k.orcid) + '" target="_blank" rel="noopener">' + esc(k.orcid) + "</a>"]);
    var more = [];
    if (CN.safeUrl(k.scholar_url)) more.push('<a href="' + esc(k.scholar_url) + '" target="_blank" rel="noopener">Google Scholar</a>');
    if (CN.safeUrl(k.linkedin)) more.push('<a href="' + esc(k.linkedin) + '" target="_blank" rel="noopener">LinkedIn</a>');
    if (CN.safeUrl(k.researchgate)) more.push('<a href="' + esc(k.researchgate) + '" target="_blank" rel="noopener">ResearchGate</a>');
    if (more.length) rows.push([L("链接", "Links"), more.join(" · ")]);
    var field = [CN.fieldName(k.field, k.sub)].concat(k.topics || []).filter(Boolean).slice(0, 3).join(" · ");
    var place = [k.city, CN.countryName(k.country)].filter(Boolean).join(", ");
    return '<article class="pcard"><div class="pcard-head">' + CN.avatar(k, 96) + "<h1>" + esc(k.name) + "</h1>" +
      (k.title ? '<p class="pcard-title">' + esc(k.title) + "</p>" : "") +
      (k.institution ? '<p class="pcard-inst">' + esc(k.institution) + (k.work_domain ? ' <span class="verified" title="' + esc(L("已验证工作邮箱 ", "Verified work email at ") + k.work_domain) + '">✓</span>' : "") + "</p>" : "") +
      (place ? '<p class="pcard-place">' + esc(place) + "</p>" : "") + "</div>" +
      '<div class="pcard-rule"><span></span></div>' +
      (field ? '<p class="pcard-field">' + esc(field) + "</p>" : "") +
      (k.metrics_verified && k.h_index ? '<p class="pcard-metrics"><span><b>' + esc(CN.num(k.citations)) + "</b>" + esc(L("引用", "citations")) + "</span><span><b>" + k.h_index + "</b>h-index</span></p>" : "") +
      (rows.length ? '<dl class="pcard-rows">' + rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" : "") +
      '<p class="pcard-brand">Confeine</p></article>';
  }

  // My card: QR code for in-person exchange, a permanent link, and the cards I've collected.
  O.card = function (el) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/card"); return; }
    var mine = null, cards = [], filter = "", timer = null;
    el.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    function load() {
      return Promise.all([CN.api("GET", "/api/me/card"), CN.api("GET", "/api/me/cards"), loadQr()]).then(function (r) { mine = r[0]; cards = r[1].cards; render(); schedule(); })
        .catch(function (e) { el.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    // The code changes every few minutes, so a photo of it soon stops working.
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        if (!el.isConnected) return;
        CN.api("GET", "/api/me/card").then(function (j) { mine = j; var q = el.querySelector("#live-qr"); if (q) q.innerHTML = qrSvg(cardLink(j.live_token)); schedule(); }).catch(function () {});
      }, Math.max(60, (mine.refresh_in || 600) / 2) * 1000);
    }
    function collected() {
      var list = cards.filter(function (x) { return !filter || (x.card.name + " " + x.card.institution + " " + (x.note || "") + " " + (x.conf ? x.conf.acronym : "")).toLowerCase().indexOf(filter) >= 0; });
      return list.length ? '<ul class="cards-list">' + list.map(function (x) {
        var k = x.card;
        return '<li class="card-row" data-uid="' + k.id + '"><a href="#/u/' + k.id + '">' + CN.avatar(k, 44) + '</a><div class="cr-body"><p><a href="#/u/' + k.id + '"><b>' + esc(k.name) + "</b></a></p>" +
          '<p class="small muted">' + esc(CN.userLine(k)) + "</p>" +
          '<p class="small cr-met">' + esc((x.conf ? L("相识于 " + x.conf.acronym + " " + x.conf.year, "Met at " + x.conf.acronym + " " + x.conf.year) + " · " : "") + (x.via === "scan" ? L("当面交换", "exchanged in person") : L("通过链接保存", "saved from a link")) + " · " + fmt(x.saved_at, undefined, { day: "numeric", month: "short", year: "numeric" })) + "</p>" +
          (k.contact && k.contact.work_email ? '<p class="small"><a href="mailto:' + esc(k.contact.work_email) + '">' + esc(k.contact.work_email) + "</a></p>" : "") +
          '<textarea class="cr-note" rows="1" maxlength="300" data-note="' + k.id + '" placeholder="' + esc(L("备注：交流内容、后续安排…", "Note: topics discussed, next steps…")) + '">' + esc(x.note || "") + "</textarea></div>" +
          '<div class="cr-act"><button class="btn ghost small" data-dm="' + k.id + '">' + esc(L("发消息", "Message")) + '</button><button class="linkbtn small muted" data-unsave="' + k.id + '">' + esc(L("移除", "Remove")) + "</button></div></li>";
      }).join("") + "</ul>" : '<p class="muted small">' + esc(cards.length ? L("没有符合条件的名片", "No matching cards") : L("暂未收到名片。可在会场出示您的二维码，或扫描对方的二维码。", "No cards yet. Show your QR code at the conference or scan someone else's.")) + "</p>";
    }
    function render() {
      el.innerHTML = '<div class="wrap page card-page"><div class="card-grid"><section class="card-mine"><p class="eyebrow">' + esc(L("我的电子名片", "My digital card")) + "</p>" + cardFace(mine.card) +
        '<div class="qr-box"><div id="live-qr">' + qrSvg(cardLink(mine.live_token)) + '</div><div class="qr-text"><b>' + esc(L("当面交换", "Exchange in person")) + "</b><p class=\"small muted\">" +
        esc(L("请对方使用手机相机扫描：双方将互存名片并直接成为好友。二维码每隔几分钟自动更换，截图转发无效。", "Ask the other person to scan this with their phone camera: you will both save each other's cards and be connected as friends. The code changes every few minutes, so screenshots will not remain valid.")) + "</p>" +
        (canScan() ? '<button type="button" class="btn small" id="scan">' + esc(L("扫描对方名片", "Scan their card")) + "</button>" : "") + "</div></div>" +
        '<details class="perm-link"><summary>' + esc(L("长期链接（可用于幻灯片、胸牌或邮件签名）", "Permanent link (for slides, badges or email signatures)")) + "</summary>" +
        '<p class="small muted">' + esc(L("打开该链接的人可保存您的名片并发送好友请求，经您确认后方可成为好友。", "Anyone who opens this link can save your card and send you a friend request, which requires your confirmation.")) + "</p>" +
        '<div class="copy-row"><input readonly value="' + esc(cardLink(mine.link_token)) + '" id="perm-url"><button type="button" class="btn ghost small" id="copy-perm">' + esc(L("复制", "Copy")) + '</button></div>' +
        '<button type="button" class="linkbtn small muted" id="new-perm">' + esc(L("重新生成链接（旧链接将失效）", "Create a new link (the old one will stop working)")) + "</button></details>" +
        '<p class="small muted"><a href="#/me">' + esc(L("名片内容来自您的个人资料，前往修改 →", "Your card reflects your profile. Edit profile →")) + "</a></p></section>" +
        '<section class="panel card-collected"><div class="panel-head"><h2>' + esc(L("收到的名片", "Cards collected")) + '</h2><span class="muted small">' + cards.length + "</span></div>" +
        (cards.length > 5 ? '<input type="search" class="here-search" id="cards-q" placeholder="' + esc(L("搜索姓名、单位、会议或备注", "Search names, institutions, conferences or notes")) + '" value="' + esc(filter) + '">' : "") +
        '<div id="cards-body">' + collected() + "</div></section></div></div>";
    }
    el.addEventListener("click", function (e) {
      if (e.target.closest("#copy-perm")) { var v = el.querySelector("#perm-url").value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(function () { CN.toast(L("链接已复制", "Link copied")); }).catch(function () { CN.toast(v); }); return; }
      if (e.target.closest("#new-perm")) { CN.api("POST", "/api/me/card/link").then(function (j) { mine.link_token = j.link_token; render(); CN.toast(L("已生成新链接", "New link created")); }); return; }
      if (e.target.closest("#scan")) { scan(); return; }
      var un = e.target.closest("[data-unsave]");
      if (un) { CN.api("DELETE", "/api/me/cards/" + un.dataset.unsave).then(function () { cards = cards.filter(function (x) { return String(x.card.id) !== un.dataset.unsave; }); render(); }); }
    });
    el.addEventListener("change", function (e) {
      var n = e.target.closest("[data-note]");
      if (n) CN.api("PUT", "/api/me/cards/" + n.dataset.note, { note: n.value }).then(function () {
        cards.forEach(function (x) { if (String(x.card.id) === n.dataset.note) x.note = n.value; }); CN.toast(L("备注已保存", "Note saved"));
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    el.addEventListener("input", function (e) { if (e.target.id === "cards-q") { filter = e.target.value.trim().toLowerCase(); el.querySelector("#cards-body").innerHTML = collected(); } });
    var off = CN.onLive("card", function () { CN.api("GET", "/api/me/cards").then(function (j) { cards = j.cards; if (el.isConnected) { var b = el.querySelector("#cards-body"); if (b) b.innerHTML = collected(); } }); });
    CN.cleanup.push(off, function () { clearTimeout(timer); });
    load();
  };

  // Scanning: the app's native scanner; in a browser, the camera where the browser can read QR codes.
  // Elsewhere the phone's own camera app opens the link.
  function canScan() { return !!((CN.mobile && CN.mobile.canScan) || (window.BarcodeDetector && navigator.mediaDevices)); }
  // A Confeine card code: https://confeine.com/k/<token> (or a #/card/<token> link).
  function cardToken(text) {
    var m = /\/k\/([A-Za-z0-9_.-]{8,60})$/.exec(text || "") || /#\/card\/([A-Za-z0-9_.-]{8,60})$/.exec(text || "");
    return m ? m[1] : null;
  }
  O.cardToken = cardToken;
  function scan() {
    if (CN.mobile && CN.mobile.canScan) {
      CN.mobile.scanQr().then(function (text) {
        if (text === null) return;
        var t = cardToken(text);
        if (t) location.hash = "#/card/" + t;
        else CN.toast(L("这不是 Confeine 名片二维码", "This is not a Confeine card QR code."), "bad");
      }).catch(function () { CN.toast(L("无法打开相机。请在系统设置中允许 Confeine 使用相机。", "The camera could not be opened. Please allow Confeine to use the camera in your phone's settings."), "bad"); });
      return;
    }
    if (!(window.BarcodeDetector && navigator.mediaDevices)) return;
    var dlg = document.createElement("dialog"), stream = null, stop = false;
    dlg.className = "scan-dialog";
    dlg.innerHTML = '<div class="scan-box"><video playsinline muted></video><p class="small">' + esc(L("请对准对方名片上的二维码", "Point the camera at the QR code on their card")) + '</p><button class="btn ghost small" data-close>' + esc(L("关闭", "Close")) + "</button></div>";
    document.body.appendChild(dlg);
    var close = function () { stop = true; if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); dlg.remove(); };
    dlg.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) close(); });
    dlg.addEventListener("cancel", close);
    dlg.showModal();
    var video = dlg.querySelector("video"), det = new window.BarcodeDetector({ formats: ["qr_code"] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(function (s) {
      stream = s; video.srcObject = s; video.play();
      (function loop() {
        if (stop) return;
        det.detect(video).then(function (codes) {
          var hit = codes.map(function (x) { return cardToken(x.rawValue); }).filter(Boolean)[0];
          if (hit) { close(); location.hash = "#/card/" + hit; return; }
          setTimeout(loop, 250);
        }).catch(function () { setTimeout(loop, 500); });
      })();
    }).catch(function () { close(); CN.toast(L("无法打开相机，请使用手机自带相机扫码", "The camera could not be opened. Please use your phone's camera app to scan the code."), "bad"); });
  }

  // "Add by QR code" (Friends page, and the app's friends screen): my live code, plus scanning theirs.
  // It is the same in-person exchange as the card page: one scan saves both cards and makes you friends.
  O.qrDialog = function () {
    if (!CN.requireLogin()) return;
    var dlg = document.createElement("dialog"), timer = null;
    dlg.className = "ask-dialog qr-dialog";
    dlg.innerHTML = '<div class="ask-box"><div class="ask-top"><div><h2>' + esc(L("扫码加好友", "Add by QR code")) + '</h2><p class="muted small">' +
      esc(L("请对方使用手机相机扫描此二维码：双方将直接成为好友并互存名片。二维码每隔几分钟自动更换。", "Ask the other person to scan this code with their phone camera: you will be connected as friends and save each other's cards. The code changes every few minutes.")) +
      '</p></div></div><div class="qr-big" id="qr-big"><div class="boot"><span class="boot-sun"></span></div></div>' +
      '<div class="row-actions">' + (canScan() ? '<button type="button" class="btn" data-scan>' + esc(L("扫描对方二维码", "Scan their code")) + "</button>" : "") +
      '<a class="btn ghost" href="#/card" data-close>' + esc(L("我的名片", "My card")) + '</a><button type="button" class="linkbtn muted" data-close>' + esc(L("关闭", "Close")) + "</button></div></div>";
    document.body.appendChild(dlg);
    var close = function () { clearTimeout(timer); if (dlg.open) dlg.close(); dlg.remove(); };
    dlg.addEventListener("click", function (e) {
      if (e.target.closest("[data-scan]")) { close(); scan(); return; }
      if (e.target.closest("[data-close]") || e.target === dlg) close();
    });
    dlg.addEventListener("cancel", close);
    dlg.showModal();
    (function refresh() {
      Promise.all([CN.api("GET", "/api/me/card"), loadQr()]).then(function (r) {
        var box = dlg.querySelector("#qr-big"); if (!box) return;
        box.innerHTML = qrSvg(cardLink(r[0].live_token));
        timer = setTimeout(refresh, Math.max(60, (r[0].refresh_in || 600) / 2) * 1000);
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); close(); });
    })();
    var off = CN.onLive("card", function () { close(); off(); });
  };
  O.scan = function () { scan(); };

  // Someone's card, opened from their QR code or link.
  O.cardView = function (el, token) {
    el.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    function load() {
      CN.api("GET", "/api/cards/" + encodeURIComponent(token)).then(render).catch(function (e) {
        el.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(CN.errText(e)) + "</h3>" +
          (e && e.code === "card_expired" ? "<p>" + esc(L("当面交换的二维码将在几分钟后失效，请对方刷新名片页面后重新扫描。", "In-person codes expire after a few minutes. Ask the card owner to refresh their card page and scan again.")) + "</p>" : "") + "</div></div>";
      });
    }
    function render(j) {
      var k = j.card, f = j.friendship, act;
      if (j.mine) act = '<p class="muted">' + esc(L("这是您本人的名片。", "This is your own card.")) + ' <a href="#/card">' + esc(L("打开我的名片", "Open my card")) + "</a></p>";
      else if (!CN.me) act = '<p>' + esc(L("登录后可保存名片并添加好友。", "Sign in to save this card and connect.")) + '</p><div class="row-actions"><a class="btn sun" href="#/login?next=' + encodeURIComponent("/card/" + token) + '">' + esc(L("登录", "Sign in")) + '</a><a class="btn ghost" href="#/register?next=' + encodeURIComponent("/card/" + token) + '">' + esc(L("注册 Confeine", "Register with Confeine")) + "</a></div>";
      else if (j.live) act = (j.saved && f && f.status === "friends" ? '<p class="ok-line">✓ ' + esc(L("名片已交换，双方已成为好友", "Cards exchanged. You are now connected as friends.")) + "</p>" :
        '<button class="btn sun" id="exchange">' + esc(L("交换名片并加为好友", "Exchange cards and connect")) + '</button><p class="small muted">' + esc(L("双方将互存名片，并直接成为好友。", "You will save each other's cards and be connected as friends.")) + "</p>");
      else act = (j.saved ? '<p class="ok-line">✓ ' + esc(L("已保存至您的名片夹", "Saved to your cards")) + "</p>" : '<label class="f-check"><input type="checkbox" id="also-friend"' + (f && f.status !== "none" ? " disabled" : " checked") + "><span>" + esc(L("同时发送好友请求", "Also send a friend request")) + '</span></label><button class="btn sun" id="exchange">' + esc(L("保存名片", "Save card")) + "</button>");
      el.innerHTML = '<div class="card-view-bg"><div class="wrap page card-view">' + cardPortrait(k) + '<div class="card-view-act">' + act +
        (CN.me && !j.mine ? '<p class="small"><a href="#/u/' + k.id + '">' + esc(L("查看完整主页", "Full profile")) + '</a> · <a href="#/card">' + esc(L("我的名片夹", "My cards")) + "</a></p>" : "") + "</div></div></div>";
      var ex = el.querySelector("#exchange");
      if (ex) ex.addEventListener("click", function () {
        var af = el.querySelector("#also-friend");
        CN.api("POST", "/api/cards/" + encodeURIComponent(token) + "/exchange", { friend: af ? af.checked && !af.disabled : false }).then(function (r) {
          CN.toast(r.live ? L("名片已交换，双方已成为好友", "Cards exchanged. You are now connected as friends.") : L("名片已保存", "Card saved"));
          load();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      });
    }
    load();
  };

  CN.views.card = function (view, query, token) {
    if (token) return O.cardView(view, token);
    O.card(view);
  };

  /* ---------------- reminders and changes anywhere on the site ---------------- */
  CN.onLive("remind", function (p) {
    CN.toast(p.type === "talk" ? L(p.minutes + " 分钟后开始：" + p.title + (p.room ? "（" + p.room + "）" : ""), "Starts in " + p.minutes + " min: " + p.title + (p.room ? " · " + p.room : ""))
      : L(p.minutes + " 分钟后和 " + p.with + " 见面" + (p.place ? "（" + p.place + "）" : ""), "Meeting " + p.with + " in " + p.minutes + " min" + (p.place ? " · " + p.place : "")));
  });
  CN.onLive("schedule", function (p) {
    var t = p.talk;
    CN.toast(p.changed.indexOf("cancelled") >= 0 ? L("已取消：" + t.title, "Cancelled: " + t.title)
      : p.changed.indexOf("room") >= 0 ? L("换会场：" + t.title + " → " + t.room, "Room change: " + t.title + " → " + t.room)
      : L("改时间：" + t.title, "Time change: " + t.title), "bad");
  });
  CN.onLive("card", function (p) { CN.toast(L(p.from.name + " 与您交换了名片", p.from.name + " exchanged cards with you")); });

  // Meeting requests waiting for me, for the Messages page.
  O.meetingNotices = function () {
    if (!CN.me || !CN.pending.meetings) return Promise.resolve("");
    return CN.api("GET", "/api/meetings").then(function (j) {
      if (!j.incoming.length) return "";
      return '<section class="tag-requests"><h2>' + esc(L("约见请求", "Meeting requests")) + "</h2>" + j.incoming.map(function (m) {
        var c = CN.remember([m.conf])[0];
        return '<div class="tag-req">' + CN.avatar(m.with, 44) + '<div><p class="small">' + esc(L(m.with.name + " 想在 " + c.acronym + " " + c.year + " 与您会面", m.with.name + " would like to meet at " + c.acronym + " " + c.year)) +
          '<br><span class="muted">' + esc(fmt(m.start, m.tz, { weekday: "short", day: "numeric", month: "short" }) + " " + hm(m.start, m.tz) + (m.place ? " · " + m.place : "")) + "</span></p>" +
          '<div class="row-actions"><a class="btn sun small" href="#/c/' + encodeURIComponent(c.id) + '?tab=people">' + esc(L("前往回复", "Reply")) + "</a></div></div></div>";
      }).join("") + "</section>";
    }).catch(function () { return ""; });
  };
})();
