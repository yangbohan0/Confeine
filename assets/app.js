/* ConfNow — client-side search over data/conferences.json. No dependencies. */
(function () {
  "use strict";

  var REPO = "https://github.com/yangbohan0/WeChat";
  var SUBMIT_URL = REPO + "/issues/new?template=add-conference.yml";
  var PAGE = 60; // rows rendered before "show more"
  var SOON_DAYS = 14; // deadline highlighted when this close
  var MONTHS_SHOWN = 15;

  var T = {
    zh: {
      brand: "会议此刻", headline: "此时此刻，全球的学术会议",
      lede: "按国家、研究领域和月份查找正在召开和即将召开的学术会议，以及还来得及投稿的截止日期。",
      search: "搜索", searchPh: "会议简称、全称或城市", country: "国家 / 地区", field: "研究领域",
      status: "状态", rank: "评级", openOnly: "仅看可投稿", byMonth: "按月份", allMonths: "全部月份",
      sort: "排序", where: "会议在哪里", aboutData: "关于数据", submit: "提交一场会议",
      allCountries: "全部国家和地区", online: "线上 / 待定", allFields: "全部领域", allOf: "全部",
      stActive: "正在进行和即将召开", stLive: "正在进行", stUpcoming: "即将召开", stAll: "全部（含已结束）",
      rkAll: "全部评级", sortDate: "按会议日期", sortDeadline: "按投稿截止",
      liveNow: "场正在进行", next7: "场 7 天内开幕", dl30: "个投稿 30 天内截止", countriesN: "个国家和地区",
      found: function (n) { return "找到 <b>" + n + "</b> 场会议"; },
      inMonth: function (m) { return "，" + m + "开幕"; },
      live: "进行中", ended: "已结束", today: "今天开幕",
      days: function (n) { return n === 1 ? "1 天" : n + " 天"; },
      startsIn: function (n) { return n + " 天后开幕"; },
      deadline: "投稿截止", abstract: "摘要截止", closed: "投稿已截止", noDl: "暂无截止信息",
      dlLeft: function (n) { return n <= 0 ? "今天截止" : "还剩 " + n + " 天"; },
      site: "官网", ics: "加入日历", hybrid: "线上线下", virtual: "线上", tbd: "地点待定",
      emptyT: "没有符合条件的会议", emptyP: "试试放宽筛选条件。这个领域或地区如果还没有收录，欢迎提交你知道的会议。",
      emptyField: "这个领域的会议还在收录中", reset: "清除筛选", more: "显示更多",
      aboutP1: function (n, d) { return "目前收录 " + n + " 场会议，数据更新于 " + d + "。"; },
      aboutP2: "计算机科学会议来自开源项目 CCF Deadlines（MIT 协议），含 CCF、CORE 与清华 TH-CPL 评级。其他领域由社区提交，每周自动更新。",
      aboutP3: "日期与截止时间请以会议官网为准。截止时间已换算为你的本地时间。",
      footSrc: "数据来源", footNote: "为学者而做：查会议、看截止、选去处。",
      monthFmt: function (y, m) { return y + "年" + m + "月"; },
      monthShort: function (m) { return m + "月"; },
      clock: "本地",
      local: "本地时间",
      loadErr: "会议数据加载失败，请刷新页面重试。"
    },
    en: {
      brand: "ConfNow", headline: "Academic conferences around the world, right now",
      lede: "Find conferences happening now and coming up, by country, field and month, along with the submission deadlines you can still make.",
      search: "Search", searchPh: "Acronym, full name or city", country: "Country / region", field: "Field",
      status: "Status", rank: "Ranking", openOnly: "Open for submissions", byMonth: "By month", allMonths: "All months",
      sort: "Sort", where: "Where they are", aboutData: "About the data", submit: "Submit a conference",
      allCountries: "All countries and regions", online: "Online / TBD", allFields: "All fields", allOf: "All of",
      stActive: "Happening now and upcoming", stLive: "Happening now", stUpcoming: "Upcoming", stAll: "All (including past)",
      rkAll: "Any ranking", sortDate: "By conference date", sortDeadline: "By submission deadline",
      liveNow: "happening now", next7: "opening within 7 days", dl30: "deadlines within 30 days", countriesN: "countries and regions",
      found: function (n) { return "<b>" + n + "</b> conference" + (n === 1 ? "" : "s"); },
      inMonth: function (m) { return " opening in " + m; },
      live: "Live", ended: "Ended", today: "Opens today",
      days: function (n) { return n === 1 ? "1 day" : n + " days"; },
      startsIn: function (n) { return "Opens in " + n + " day" + (n === 1 ? "" : "s"); },
      deadline: "Paper deadline", abstract: "Abstract deadline", closed: "Submissions closed", noDl: "No deadline listed",
      dlLeft: function (n) { return n <= 0 ? "Closes today" : n + " day" + (n === 1 ? "" : "s") + " left"; },
      site: "Website", ics: "Add to calendar", hybrid: "Hybrid", virtual: "Online", tbd: "Venue TBD",
      emptyT: "No conferences match", emptyP: "Try loosening the filters. If a field or region is missing, you can submit the conferences you know.",
      emptyField: "Conferences in this field are still being added", reset: "Clear filters", more: "Show more",
      aboutP1: function (n, d) { return n + " conferences listed, updated " + d + "."; },
      aboutP2: "Computer science conferences come from the open-source CCF Deadlines project (MIT license), with CCF, CORE and TH-CPL rankings. Other fields are community-submitted. Data refreshes weekly.",
      aboutP3: "Always confirm dates on the official website. Deadlines are shown in your local time.",
      footSrc: "Data sources", footNote: "Built for researchers: find conferences, track deadlines, choose where to go.",
      monthFmt: function (y, m) { return MON[m - 1] + " " + y; },
      monthShort: function (m) { return MON[m - 1]; },
      clock: "Local",
      local: "local time",
      loadErr: "Couldn't load the conference data. Refresh the page to try again."
    }
  };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var RANKS = [
    { id: "ccf:A", label: "CCF A" }, { id: "ccf:B", label: "CCF B" }, { id: "ccf:C", label: "CCF C" },
    { id: "core:A*", label: "CORE A*" }, { id: "core:A", label: "CORE A" }, { id: "core:B", label: "CORE B" },
    { id: "thcpl:A", label: "TH-CPL A" }, { id: "thcpl:B", label: "TH-CPL B" }
  ];
  var DEFAULTS = { q: "", country: "", field: "", status: "active", rank: "", open: false, month: "", sort: "date" };

  var data = null, confs = [], todayStr = "", nowMs = 0, shown = PAGE;
  var state = Object.assign({}, DEFAULTS);
  var embedded = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  var lang = store("confnow.lang") || ((navigator.language || "zh").toLowerCase().indexOf("zh") === 0 ? "zh" : "en");
  function t(k) { return T[lang][k]; }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : null; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function localDateStr(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseDay(s) { var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function dayDiff(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 864e5); }

  function name(obj) { return obj ? obj[lang] || obj.en : ""; }
  function countryName(code) { return code && data.countries[code] ? name(data.countries[code]) : ""; }
  function fieldOf(c) {
    var f = data.fields.find(function (x) { return x.id === c.field; });
    var s = f && c.sub ? f.subs.find(function (x) { return x.id === c.sub; }) : null;
    return s ? name(s) : f ? name(f) : "";
  }

  /* ---------- derived values ---------- */
  function prepare() {
    var now = new Date();
    nowMs = now.getTime();
    todayStr = localDateStr(now);
    confs.forEach(function (c) {
      c._status = c.end < todayStr ? "past" : c.start > todayStr ? "upcoming" : "live";
      c._next = null;
      c._last = null;
      (c.deadlines || []).forEach(function (d) {
        var ms = Date.parse(d.utc);
        if (isNaN(ms)) return;
        if (ms >= nowMs && (!c._next || ms < c._next.ms)) c._next = { ms: ms, type: d.type, note: d.note };
        if (!c._last || ms > c._last.ms) c._last = { ms: ms, type: d.type };
      });
      c._month = c.start.slice(0, 7);
      c._hay = [c.acronym, c.name, c.city, c.placeText, c.year, countryName(c.country),
        data.countries[c.country] ? data.countries[c.country].en : "", fieldOf(c)].join(" ").toLowerCase();
    });
  }

  /* ---------- filtering ---------- */
  function matches(c, skip) {
    if (skip !== "status") {
      if (state.status === "active" && c._status === "past") return false;
      if (state.status === "live" && c._status !== "live") return false;
      if (state.status === "upcoming" && c._status !== "upcoming") return false;
    }
    if (skip !== "country" && state.country) {
      if (state.country === "_none" ? c.country : c.country !== state.country) return false;
    }
    if (skip !== "field" && state.field) {
      var p = state.field.split(":");
      if (c.field !== p[0]) return false;
      if (p[1] && c.sub !== p[1]) return false;
    }
    if (skip !== "rank" && state.rank) {
      var r = state.rank.split(":");
      if (!c.rank || c.rank[r[0]] !== r[1]) return false;
    }
    if (skip !== "open" && state.open && !c._next) return false;
    if (skip !== "month" && state.month && c._month !== state.month) return false;
    if (skip !== "q" && state.q) {
      var words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      for (var i = 0; i < words.length; i++) if (c._hay.indexOf(words[i]) < 0) return false;
    }
    return true;
  }
  function filtered(skip) { return confs.filter(function (c) { return matches(c, skip); }); }
  function countBy(list, key) {
    var m = {};
    list.forEach(function (c) { var k = key(c); if (k != null) m[k] = (m[k] || 0) + 1; });
    return m;
  }

  /* ---------- controls ---------- */
  function opt(value, label, count, selected) {
    var txt = label + (count != null ? " (" + count + ")" : "");
    return '<option value="' + esc(value) + '"' + (selected ? " selected" : "") + ">" + esc(txt) + "</option>";
  }

  function renderCountry() {
    var base = filtered("country");
    var counts = countBy(base, function (c) { return c.country || "_none"; });
    var byCont = {};
    Object.keys(data.countries).forEach(function (code) {
      var cont = data.countries[code].continent;
      (byCont[cont] = byCont[cont] || []).push(code);
    });
    var html = opt("", t("allCountries"), base.length, !state.country);
    Object.keys(data.continents).forEach(function (cont) {
      var codes = (byCont[cont] || []).filter(function (c) { return counts[c] || c === state.country; });
      if (!codes.length) return;
      codes.sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0) || countryName(a).localeCompare(countryName(b)); });
      html += '<optgroup label="' + esc(name(data.continents[cont])) + '">';
      codes.forEach(function (code) { html += opt(code, countryName(code), counts[code] || 0, state.country === code); });
      html += "</optgroup>";
    });
    if (counts._none || state.country === "_none") html += opt("_none", t("online"), counts._none || 0, state.country === "_none");
    $("country").innerHTML = html;
  }

  function renderField() {
    var base = filtered("field");
    var fc = countBy(base, function (c) { return c.field; });
    var sc = countBy(base, function (c) { return c.field + ":" + c.sub; });
    var html = opt("", t("allFields"), base.length, !state.field);
    data.fields.forEach(function (f) {
      if (f.subs.length) {
        html += '<optgroup label="' + esc(name(f)) + '">';
        html += opt(f.id, t("allOf") + " " + name(f), fc[f.id] || 0, state.field === f.id);
        f.subs.forEach(function (s) {
          var k = f.id + ":" + s.id;
          html += opt(k, name(s), sc[k] || 0, state.field === k);
        });
        html += "</optgroup>";
      } else {
        html += opt(f.id, name(f), fc[f.id] || 0, state.field === f.id);
      }
    });
    $("field").innerHTML = html;
  }

  function renderStatic() {
    $("status").innerHTML = [["active", "stActive"], ["live", "stLive"], ["upcoming", "stUpcoming"], ["all", "stAll"]]
      .map(function (s) { return opt(s[0], t(s[1]), null, state.status === s[0]); }).join("");
    var base = filtered("rank");
    var rc = countBy([].concat.apply([], base.map(function (c) {
      return Object.keys(c.rank || {}).map(function (k) { return k + ":" + c.rank[k]; });
    })), function (x) { return x; });
    $("rank").innerHTML = opt("", t("rkAll"), null, !state.rank) + RANKS.map(function (r) {
      return opt(r.id, r.label, rc[r.id] || 0, state.rank === r.id);
    }).join("");
    $("sort").innerHTML = [["date", "sortDate"], ["deadline", "sortDeadline"]]
      .map(function (s) { return opt(s[0], t(s[1]), null, state.sort === s[0]); }).join("");
    $("q").value = state.q;
    $("open").checked = state.open;
  }

  function monthKeys() {
    var d = new Date(), out = [];
    d.setDate(1);
    for (var i = 0; i < MONTHS_SHOWN; i++) {
      out.push(d.getFullYear() + "-" + pad(d.getMonth() + 1));
      d.setMonth(d.getMonth() + 1);
    }
    if (state.month && out.indexOf(state.month) < 0) out.unshift(state.month);
    return out;
  }

  function renderMonths() {
    var base = filtered("month");
    var mc = countBy(base, function (c) { return c._month; });
    var keys = monthKeys();
    var max = Math.max.apply(null, keys.map(function (k) { return mc[k] || 0; }).concat([1]));
    $("months").innerHTML = keys.map(function (k, i) {
      var y = +k.slice(0, 4), m = +k.slice(5, 7), n = mc[k] || 0;
      var showYear = i === 0 || m === 1;
      var h = Math.round((n / max) * 100);
      return '<button type="button" class="month" data-month="' + k + '" aria-pressed="' + (state.month === k) + '"' +
        (n || state.month === k ? "" : " disabled") + ' aria-label="' + esc(T[lang].monthFmt(y, m)) + ", " + n + '">' +
        '<span class="col" style="height:' + Math.max(h, 3) + '%"></span>' +
        '<span class="n">' + n + "</span>" +
        '<span class="m' + (showYear ? " y" : "") + '">' + (showYear ? esc(T[lang].monthFmt(y, m)) : esc(T[lang].monthShort(m))) + "</span>" +
        "</button>";
    }).join("");
    $("month-clear").hidden = !state.month;
  }

  function renderPulse() {
    var live = confs.filter(function (c) { return c._status === "live"; }).length;
    var in7 = confs.filter(function (c) { var d = dayDiff(todayStr, c.start); return d >= 0 && d <= 7; }).length;
    var dl30 = confs.filter(function (c) { return c._next && c._next.ms - nowMs <= 30 * 864e5; }).length;
    var countries = Object.keys(countBy(confs.filter(function (c) { return c._status !== "past"; }), function (c) { return c.country; })).length;
    var liveOn = state.status === "live";
    var dlOn = state.open && state.sort === "deadline";
    $("pulse").innerHTML =
      '<button type="button" class="stat live" data-pulse="live" aria-pressed="' + liveOn + '"><b>' + live + "</b><span>" + esc(t("liveNow")) + "</span></button>" +
      '<button type="button" class="stat" data-pulse="week" aria-pressed="false"><b>' + in7 + "</b><span>" + esc(t("next7")) + "</span></button>" +
      '<button type="button" class="stat warn" data-pulse="deadline" aria-pressed="' + dlOn + '"><b>' + dl30 + "</b><span>" + esc(t("dl30")) + "</span></button>" +
      '<button type="button" class="stat" data-pulse="countries" aria-pressed="false"><b>' + countries + "</b><span>" + esc(t("countriesN")) + "</span></button>";
  }

  /* ---------- list ---------- */
  function fmtRange(c) {
    var s = parseDay(c.start), e = parseDay(c.end);
    var sm = s.getMonth() + 1, em = e.getMonth() + 1, sd = s.getDate(), ed = e.getDate();
    if (lang === "zh") {
      if (c.start === c.end) return sm + "月" + sd + "日";
      return sm + "月" + sd + "日–" + (em !== sm ? em + "月" : "") + ed + "日";
    }
    if (c.start === c.end) return MON[sm - 1] + " " + sd;
    return MON[sm - 1] + " " + sd + "–" + (em !== sm ? MON[em - 1] + " " : "") + ed;
  }
  function fmtDeadline(ms) {
    var d = new Date(ms);
    var hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
    return lang === "zh"
      ? d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm
      : MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear() + " " + hm;
  }

  var PIN = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0a4.5 4.5 0 0 0-4.5 4.5C1.5 8 6 12 6 12s4.5-4 4.5-7.5A4.5 4.5 0 0 0 6 0Zm0 6.2a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z"/></svg>';

  function row(c) {
    var link = safeUrl(c.link);
    var title = esc(c.acronym) + " " + c.year;
    var ranks = Object.keys(c.rank || {}).map(function (k) {
      var v = c.rank[k];
      var top = (k === "ccf" && v === "A") || (k === "core" && (v === "A*" || v === "A")) || (k === "thcpl" && v === "A");
      var lbl = { ccf: "CCF", core: "CORE", thcpl: "TH-CPL" }[k] || k.toUpperCase();
      return '<span class="chip' + (top ? " rank-top" : "") + '">' + esc(lbl + " " + v) + "</span>";
    }).join("");
    var status = "";
    if (c._status === "live") status = '<span class="chip live">' + esc(t("live")) + "</span>";
    else if (c._status === "past") status = '<span class="chip past">' + esc(t("ended")) + "</span>";
    var len = dayDiff(c.start, c.end) + 1;
    var until = dayDiff(todayStr, c.start);
    var sub = c._status === "upcoming" ? (until === 0 ? t("today") : T[lang].startsIn(until)) : T[lang].days(len);

    var place;
    if (c.mode === "online") place = esc(t("virtual"));
    else if (c.mode === "tbd" || (!c.city && !c.country)) place = esc(t("tbd"));
    else {
      var cn = countryName(c.country);
      var city = c.city && c.city !== cn ? esc(c.city) : "";
      place = PIN + city + (city && cn ? " · " : "") +
        (c.country ? '<button type="button" class="place-btn" data-country="' + esc(c.country) + '">' + esc(cn) + "</button>" : "");
    }
    var mode = c.mode === "hybrid" ? '<span class="chip mode">' + esc(t("hybrid")) + "</span>" : "";

    var cfp;
    if (c._next) {
      var left = Math.floor((c._next.ms - nowMs) / 864e5);
      cfp = '<div class="dl' + (left < SOON_DAYS ? " soon" : "") + '">' +
        '<span class="k">' + esc(c._next.type === "abstract" ? t("abstract") : t("deadline")) + "</span>" +
        '<span class="v">' + esc(T[lang].dlLeft(left)) + "</span>" +
        '<span class="t">' + esc(fmtDeadline(c._next.ms)) + "</span></div>";
    } else {
      cfp = '<div class="dl closed"><span class="v">' + esc(c._last ? t("closed") : t("noDl")) + "</span></div>";
    }
    var acts = '<div class="acts">' +
      (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(t("site")) + "</a>" : "") +
      (embedded ? "" : '<button type="button" data-ics="' + esc(c.id) + '">' + esc(t("ics")) + "</button>") +
      "</div>";

    return '<article class="conf' + (c._status === "live" ? " is-live" : "") + (c._status === "past" ? " is-past" : "") + '">' +
      '<div class="when"><span class="d">' + esc(fmtRange(c)) + '</span><span class="len">' + esc(sub) + "</span>" + status + "</div>" +
      '<div class="what"><h3>' + (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + title + "</a>" : title) + ranks + "</h3>" +
      '<p class="fullname">' + esc(c.name) + "</p>" +
      '<p class="meta"><span class="place">' + place + "</span>" + mode + '<span class="field-tag">' + esc(fieldOf(c)) + "</span></p></div>" +
      '<div class="cfp">' + cfp + acts + "</div>" +
      "</article>";
  }

  function renderList() {
    var list = filtered();
    if (state.sort === "deadline") {
      list.sort(function (a, b) {
        var x = a._next ? a._next.ms : Infinity, y = b._next ? b._next.ms : Infinity;
        return x - y || a.start.localeCompare(b.start);
      });
    }
    var monthLabel = "";
    if (state.month) monthLabel = T[lang].inMonth(T[lang].monthFmt(+state.month.slice(0, 4), +state.month.slice(5, 7)));
    $("summary").innerHTML = T[lang].found(list.length) + esc(monthLabel);

    if (!list.length) {
      var f = state.field && data.fields.find(function (x) { return x.id === state.field.split(":")[0]; });
      var fieldEmpty = f && !confs.some(function (c) { return c.field === f.id; });
      $("list").innerHTML = '<div class="empty"><h3>' + esc(fieldEmpty ? t("emptyField") : t("emptyT")) + "</h3><p>" + esc(t("emptyP")) + "</p>" +
        '<div class="acts"><button type="button" data-reset="1">' + esc(t("reset")) + '</button><a href="' + SUBMIT_URL + '" target="_blank" rel="noopener">' + esc(t("submit")) + "</a></div></div>";
      return;
    }
    var html = "", cur = null, page = list.slice(0, shown);
    if (state.sort === "date") {
      var groupCounts = countBy(list, function (c) { return c._month; });
      page.forEach(function (c) {
        if (c._month !== cur) {
          if (cur) html += "</section>";
          cur = c._month;
          html += '<section class="group"><h2 class="group-h">' + esc(T[lang].monthFmt(+cur.slice(0, 4), +cur.slice(5, 7))) +
            "<small>" + groupCounts[cur] + "</small></h2>";
        }
        html += row(c);
      });
      if (cur) html += "</section>";
    } else {
      html = page.map(row).join("");
    }
    if (list.length > shown) html += '<button type="button" class="more" data-more="1">' + esc(t("more")) + " (" + (list.length - shown) + ")</button>";
    $("list").innerHTML = html;
  }

  function renderBars() {
    var base = filtered("country");
    var counts = countBy(base, function (c) { return c.country; });
    var top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 12);
    var max = top.length ? counts[top[0]] : 1;
    $("bars").innerHTML = top.map(function (code) {
      return '<li><button type="button" data-country="' + esc(code) + '" aria-pressed="' + (state.country === code) + '">' +
        '<span class="nm">' + esc(countryName(code)) + '</span><span class="tr"><span class="fl" style="width:' +
        Math.round((counts[code] / max) * 100) + '%"></span></span><span class="ct">' + counts[code] + "</span></button></li>";
    }).join("");
  }

  function renderAbout() {
    var d = new Date(data.generated);
    var ds = isNaN(d) ? data.generated : localDateStr(d);
    $("about").innerHTML = "<p>" + esc(T[lang].aboutP1(confs.length, ds)) + "</p><p>" + esc(t("aboutP2")) + "</p><p>" + esc(t("aboutP3")) + "</p>";
    $("submit-link").href = SUBMIT_URL;
    $("foot").innerHTML = "<p>" + esc(t("footNote")) + "</p><p>" + esc(t("footSrc")) + ': <a href="https://github.com/ccfddl/ccf-deadlines" target="_blank" rel="noopener">CCF Deadlines</a> (MIT) · <a href="' +
      REPO + '" target="_blank" rel="noopener">GitHub</a></p>';
  }

  function applyI18n() {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.querySelectorAll("[data-i18n]").forEach(function (el) { el.textContent = t(el.getAttribute("data-i18n")); });
    document.querySelectorAll("[data-i18n-ph]").forEach(function (el) { el.placeholder = t(el.getAttribute("data-i18n-ph")); });
    $("lang").textContent = lang === "zh" ? "EN" : "中文";
    document.title = lang === "zh" ? "会议此刻 ConfNow" : "ConfNow — academic conferences worldwide";
  }

  function tick() {
    var d = new Date();
    var off = -d.getTimezoneOffset() / 60;
    $("clock").textContent = t("clock") + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) +
      " · UTC" + (off >= 0 ? "+" : "") + off;
    if (localDateStr(d) !== todayStr && data) { prepare(); render(); }
  }

  function render() {
    renderPulse(); renderCountry(); renderField(); renderStatic(); renderMonths(); renderList(); renderBars(); renderAbout();
    writeHash();
  }

  /* ---------- URL state (shareable links) ---------- */
  function writeHash() {
    if (embedded) return;
    var p = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) { if (state[k] !== DEFAULTS[k]) p.set(k, state[k] === true ? "1" : state[k]); });
    var h = p.toString();
    if (("#" + h) !== location.hash && (h || location.hash)) history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }
  function readHash() {
    if (embedded || !location.hash) return;
    var p = new URLSearchParams(location.hash.slice(1));
    Object.keys(DEFAULTS).forEach(function (k) {
      if (!p.has(k)) return;
      state[k] = typeof DEFAULTS[k] === "boolean" ? p.get(k) === "1" : p.get(k);
    });
  }

  /* ---------- calendar export ---------- */
  function icsDate(s) { return s.replace(/-/g, ""); }
  function icsEsc(s) { return String(s || "").replace(/[\\;,]/g, function (c) { return "\\" + c; }).replace(/\n/g, "\\n"); }
  function downloadIcs(c) {
    var end = parseDay(c.end); end.setDate(end.getDate() + 1);
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ConfNow//EN", "BEGIN:VEVENT",
      "UID:" + c.id + "@confnow", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z",
      "DTSTART;VALUE=DATE:" + icsDate(c.start), "DTEND;VALUE=DATE:" + icsDate(localDateStr(end)),
      "SUMMARY:" + icsEsc(c.acronym + " " + c.year), "DESCRIPTION:" + icsEsc(c.name + (c.link ? "\n" + c.link : "")),
      "LOCATION:" + icsEsc(c.placeText), c.link ? "URL:" + c.link : null, "END:VEVENT"];
    if (c._next) {
      var dl = new Date(c._next.ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
      lines.push("BEGIN:VEVENT", "UID:" + c.id + "-deadline@confnow", "DTSTAMP:" + dl, "DTSTART:" + dl, "DTEND:" + dl,
        "SUMMARY:" + icsEsc(c.acronym + " " + c.year + " deadline"), "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    var blob = new Blob([lines.filter(Boolean).join("\r\n")], { type: "text/calendar" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = c.id + ".ics";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  /* ---------- events ---------- */
  function set(patch) { Object.assign(state, patch); shown = PAGE; render(); }

  function bind() {
    var qTimer;
    $("q").addEventListener("input", function (e) { clearTimeout(qTimer); qTimer = setTimeout(function () { set({ q: e.target.value.trim() }); }, 150); });
    ["country", "field", "status", "rank", "sort"].forEach(function (id) {
      $(id).addEventListener("change", function (e) { var p = {}; p[id] = e.target.value; set(p); });
    });
    $("open").addEventListener("change", function (e) { set({ open: e.target.checked }); });
    $("month-clear").addEventListener("click", function () { set({ month: "" }); });
    $("months").addEventListener("click", function (e) {
      var b = e.target.closest("[data-month]"); if (!b) return;
      var m = b.getAttribute("data-month");
      set({ month: state.month === m ? "" : m, status: state.status === "live" ? "active" : state.status });
    });
    $("pulse").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pulse]"); if (!b) return;
      var k = b.getAttribute("data-pulse");
      if (k === "live") set(state.status === "live" ? { status: "active" } : { status: "live", month: "" });
      else if (k === "deadline") set(state.open && state.sort === "deadline" ? { open: false, sort: "date" } : { open: true, sort: "deadline", status: "active" });
      else if (k === "week") set({ status: "upcoming", month: "", sort: "date" });
      else if (k === "countries") { var s = $("bars"); if (s.scrollIntoView) s.scrollIntoView({ behavior: "smooth", block: "center" }); }
    });
    document.addEventListener("click", function (e) {
      var c = e.target.closest("[data-country]");
      if (c) { var code = c.getAttribute("data-country"); set({ country: state.country === code && c.closest("#bars") ? "" : code }); return; }
      if (e.target.closest("[data-more]")) { shown += PAGE * 2; renderList(); return; }
      if (e.target.closest("[data-reset]")) { set(Object.assign({}, DEFAULTS)); return; }
      var ics = e.target.closest("[data-ics]");
      if (ics) { var conf = confs.find(function (x) { return x.id === ics.getAttribute("data-ics"); }); if (conf) downloadIcs(conf); }
    });
    $("lang").addEventListener("click", function () {
      lang = lang === "zh" ? "en" : "zh"; store("confnow.lang", lang); applyI18n(); prepare(); render(); tick();
    });
    window.addEventListener("hashchange", function () { state = Object.assign({}, DEFAULTS); readHash(); render(); });
  }

  function start() {
    applyI18n();
    fetch("data/conferences.json")
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        data = d; confs = d.conferences;
        readHash(); prepare(); bind(); render(); tick();
        setInterval(tick, 30000);
      })
      .catch(function () {
        $("list").innerHTML = '<div class="empty"><h3>' + esc(t("loadErr")) + "</h3></div>";
      });
  }
  start();
})();
