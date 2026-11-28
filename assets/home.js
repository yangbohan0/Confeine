/* Home: sunny hero, filter deck, conference wall, hall of fame, photo stream. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  var DEFAULTS = { q: "", country: "", field: "", status: "active", rank: "", open: false, month: "", sort: "date" };
  var RANKS = [["ccf:A", "CCF A"], ["ccf:B", "CCF B"], ["ccf:C", "CCF C"], ["core:A*", "CORE A*"], ["core:A", "CORE A"], ["core:B", "CORE B"], ["thcpl:A", "TH-CPL A"]];
  var PAGE = 24;
  var state = Object.assign({}, DEFAULTS), shown = PAGE;

  function matches(c, skip) {
    if (skip !== "status") {
      if (state.status === "active" && c._status === "past") return false;
      if (state.status === "live" && c._status !== "live") return false;
      if (state.status === "upcoming" && c._status !== "upcoming") return false;
      if (state.status === "popular" && !(CN.stats.conferences[c.id] || {}).going) return false;
      if (state.status === "week" && !(c._status === "live" || (c._status === "upcoming" && CN.dayDiff(CN.today, c.start) <= 7))) return false;
    }
    if (skip !== "country" && state.country && (state.country === "_none" ? c.country : c.country !== state.country)) return false;
    if (skip !== "field" && state.field) {
      var p = state.field.split(":");
      if (c.field !== p[0] || (p[1] && c.sub !== p[1])) return false;
    }
    if (skip !== "rank" && state.rank) { var r = state.rank.split(":"); if (!c.rank || c.rank[r[0]] !== r[1]) return false; }
    if (skip !== "open" && state.open && !c._next) return false;
    if (skip !== "month" && state.month && c._month !== state.month) return false;
    if (skip !== "q" && state.q) {
      var words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      for (var i = 0; i < words.length; i++) if (c._hay.indexOf(words[i]) < 0) return false;
    }
    return true;
  }
  function filtered(skip) { return CN.confs.filter(function (c) { return matches(c, skip); }); }
  function countBy(list, key) { var m = {}; list.forEach(function (c) { var k = key(c); if (k != null) m[k] = (m[k] || 0) + 1; }); return m; }
  function opt(v, label, n, sel) { return '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(label + (n != null ? " (" + n + ")" : "")) + "</option>"; }

  /* ---------- hero ---------- */
  function heroCards() {
    // Postcards: upcoming conferences that have real promotional images, prestige first.
    var withImg = CN.confs.filter(function (c) { return c._status !== "past" && c.image; });
    withImg.sort(function (a, b) {
      var sa = (CN.stats.conferences[a.id] || {}).impact || 0, sb = (CN.stats.conferences[b.id] || {}).impact || 0;
      var ra = a.rank && (a.rank.ccf === "A" || a.rank.core === "A*") ? 1 : 0, rb = b.rank && (b.rank.ccf === "A" || b.rank.core === "A*") ? 1 : 0;
      return sb - sa || rb - ra || a.start.localeCompare(b.start);
    });
    return withImg.slice(0, 4).map(function (c, i) {
      return '<a class="postcard pc' + i + '" href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c) +
        '<span class="pc-label"><b>' + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span></a>";
    }).join("");
  }

  function heroStats() {
    var live = CN.confs.filter(function (c) { return c._status === "live"; }).length;
    var in30 = CN.confs.filter(function (c) { var d = CN.dayDiff(CN.today, c.start); return d >= 0 && d <= 30; }).length;
    var dl = CN.confs.filter(function (c) { return c._next && c._next.ms - CN.nowMs <= 30 * 864e5; }).length;
    var countries = Object.keys(countBy(CN.confs.filter(function (c) { return c._status !== "past"; }), function (c) { return c.country; })).length;
    function stat(k, n, label, cls) {
      return '<button type="button" class="hstat ' + (cls || "") + '" data-hstat="' + k + '"><b>' + n + "</b><span>" + esc(label) + "</span></button>";
    }
    return stat("live", live, L("场正在召开", "happening now"), "live") +
      stat("month", in30, L("场 30 天内开幕", "opening within 30 days")) +
      stat("deadline", dl, L("个投稿即将截止", "deadlines within 30 days"), "warn") +
      stat("countries", countries, L("个国家和地区", "countries & regions")) +
      stat("scholars", CN.stats.scholars || 0, L("位学者已加入", "scholars joined"), "sun");
  }

  /* ---------- filters ---------- */
  function renderFilters() {
    var base = filtered("country"), counts = countBy(base, function (c) { return c.country || "_none"; });
    var byCont = {};
    Object.keys(CN.data.countries).forEach(function (code) { var ct = CN.data.countries[code].continent; (byCont[ct] = byCont[ct] || []).push(code); });
    var h = opt("", L("全部国家和地区", "All countries"), base.length, !state.country);
    Object.keys(CN.data.continents).forEach(function (ct) {
      var codes = (byCont[ct] || []).filter(function (c) { return counts[c] || c === state.country; });
      if (!codes.length) return;
      codes.sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0); });
      h += '<optgroup label="' + esc(CN.name(CN.data.continents[ct])) + '">' + codes.map(function (c) { return opt(c, CN.countryName(c), counts[c] || 0, state.country === c); }).join("") + "</optgroup>";
    });
    if (counts._none) h += opt("_none", L("线上 / 待定", "Online / TBD"), counts._none, state.country === "_none");
    $("#f-country").innerHTML = h;

    base = filtered("field");
    var fc = countBy(base, function (c) { return c.field; }), sc = countBy(base, function (c) { return c.field + ":" + c.sub; });
    h = opt("", L("全部领域", "All fields"), base.length, !state.field);
    CN.data.fields.forEach(function (f) {
      if (f.subs.length) {
        h += '<optgroup label="' + esc(CN.name(f)) + '">' + opt(f.id, L("全部", "All of ") + CN.name(f), fc[f.id] || 0, state.field === f.id) +
          f.subs.map(function (s) { var k = f.id + ":" + s.id; return opt(k, CN.name(s), sc[k] || 0, state.field === k); }).join("") + "</optgroup>";
      } else h += opt(f.id, CN.name(f), fc[f.id] || 0, state.field === f.id);
    });
    $("#f-field").innerHTML = h;

    $("#f-status").innerHTML = [["active", L("正在召开和即将召开", "Now & upcoming")], ["live", L("正在召开", "Happening now")],
      ["week", L("未来 7 天", "Next 7 days")], ["upcoming", L("即将召开", "Upcoming")], ["popular", L("有学者报名", "Scholars signed up")], ["all", L("全部（含已结束）", "All, including past")]]
      .map(function (s) { return opt(s[0], s[1], null, state.status === s[0]); }).join("");
    base = filtered("rank");
    var rc = {};
    base.forEach(function (c) { Object.keys(c.rank || {}).forEach(function (k) { var key = k + ":" + c.rank[k]; rc[key] = (rc[key] || 0) + 1; }); });
    $("#f-rank").innerHTML = opt("", L("全部评级", "Any ranking"), null, !state.rank) + RANKS.map(function (r) { return opt(r[0], r[1], rc[r[0]] || 0, state.rank === r[0]); }).join("");
    $("#f-sort").innerHTML = [["date", L("按开幕日期", "By date")], ["hot", L("最热门", "Most popular")], ["nearby", L("离我最近", "Nearest to me")],
      ["deadline", L("按投稿截止", "By deadline")], ["popular", L("按参会学者影响力", "By attendee prestige")]]
      .map(function (s) { return opt(s[0], s[1], null, state.sort === s[0]); }).join("");
    $("#f-open").checked = state.open;
    if (document.activeElement !== $("#f-q")) $("#f-q").value = state.q;

    // Month strip
    base = filtered("month");
    var mc = countBy(base, function (c) { return c._month; });
    var d = new Date(), keys = [];
    d.setDate(1);
    for (var i = 0; i < 15; i++) { keys.push(d.getFullYear() + "-" + CN.pad(d.getMonth() + 1)); d.setMonth(d.getMonth() + 1); }
    if (state.month && keys.indexOf(state.month) < 0) keys.unshift(state.month);
    var max = Math.max.apply(null, keys.map(function (k) { return mc[k] || 0; }).concat([1]));
    $("#months").innerHTML = keys.map(function (k, i) {
      var y = +k.slice(0, 4), m = +k.slice(5, 7), n = mc[k] || 0, showY = i === 0 || m === 1;
      return '<button type="button" class="month" data-month="' + k + '" aria-pressed="' + (state.month === k) + '"' + (n || state.month === k ? "" : " disabled") +
        ' aria-label="' + esc(CN.monthName(y, m) + ", " + n) + '"><span class="mcol" style="height:' + Math.max(4, Math.round(n / max * 100)) + '%"></span>' +
        '<span class="mn">' + n + '</span><span class="ml' + (showY ? " y" : "") + '">' + esc(showY ? CN.monthName(y, m) : CN.monthShort(m)) + "</span></button>";
    }).join("");
    $("#month-clear").hidden = !state.month;
  }

  /* ---------- wall ---------- */
  function avatarsStack(c) {
    var st = CN.stats.conferences[c.id] || {};
    if (!st.going && !st.interested) return '<span class="be-first">' + esc(L("成为第一个关注的学者", "Be the first scholar to follow")) + "</span>";
    var heat = (st.going || 0) + (st.interested || 0);
    var parts = [];
    if (st.going) parts.push(L(st.going + " 人参加", st.going + " going"));
    if (st.groups) parts.push(L(st.groups + " 个结伴小组", st.groups + " travel group" + (st.groups > 1 ? "s" : "")));
    if (!st.going && st.interested) parts.push(L(st.interested + " 人感兴趣", st.interested + " interested"));
    return '<span class="who">' + (st.hot >= 3 ? CN.FLAME : "") + esc(parts.join(" · ")) + (st.week ? '<em class="week-up">' + esc(L(" 本周 +" + st.week, " +" + st.week + " this week")) + "</em>" : "") + "</span>";
  }
  function card(c) {
    var st = CN.stats.conferences[c.id] || {};
    var s = CN.parseDay(c.start);
    var badge = '<span class="datebadge"><small>' + esc(CN.lang === "zh" ? (s.getMonth() + 1) + "月" : CN.MON[s.getMonth()]) + "</small><b>" + s.getDate() + "</b></span>";
    var status = c._status === "live" ? '<span class="live-pill">' + esc(L("正在召开", "Live now")) + "</span>" : "";
    var mine = CN.myAttendance[c.id];
    var followBtn = c._status !== "past" ? '<button type="button" class="follow' + (mine ? " on" : "") + '" data-follow="' + esc(c.id) + '" aria-pressed="' + !!mine + '">' +
      esc(mine === "going" ? L("✓ 会参加", "✓ Going") : mine ? L("★ 已关注", "★ Following") : L("☆ 感兴趣", "☆ Interested")) + "</button>" : "";
    var top = st.top ? '<a class="star" href="#/u/' + st.top.id + '" title="' + esc(st.top.institution || "") + '">' + CN.avatar(st.top, 22) +
      "<span>" + esc(L(st.top.name + (st.going > 1 ? " 等 " + st.going + " 位学者参加" : " 参加"), st.top.name + (st.going > 1 ? " + " + (st.going - 1) + " more going" : " is going"))) +
      '</span><em>' + esc(L("被引 ", "") + CN.num(st.top.citations) + L("", " citations")) + "</em></a>" : "";
    var dl = "";
    if (c._next) {
      var left = Math.floor((c._next.ms - CN.nowMs) / 864e5);
      dl = '<span class="dl-chip' + (left < 14 ? " soon" : "") + '">' + esc(left <= 0 ? L("今天截稿", "Closes today") : L("截稿还剩 " + left + " 天", left + "d to deadline")) + "</span>";
    }
    return '<article class="card' + (st.top ? " has-star" : "") + '">' +
      '<div class="card-cover"><a href="#/c/' + encodeURIComponent(c.id) + '" aria-label="' + esc(c.acronym + " " + c.year) + '">' + CN.coverHtml(c) + badge + status + "</a>" + followBtn + "</div>" +
      '<div class="card-body">' +
      '<h3><a href="#/c/' + encodeURIComponent(c.id) + '">' + esc(c.acronym + " " + c.year) + "</a></h3>" +
      '<div class="chips">' + CN.rankChips(c) + "</div>" +
      '<p class="card-name">' + esc(c.name) + "</p>" +
      '<p class="card-place">' + PIN + esc(CN.placeText(c)) + '<span class="sep">·</span>' + esc(CN.fmtRange(c)) + "</p>" +
      top +
      '<div class="card-foot">' + avatarsStack(c) + dl + "</div>" +
      "</div></article>";
  }
  var PIN = '<svg class="pin" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0a4.5 4.5 0 0 0-4.5 4.5C1.5 8 6 12 6 12s4.5-4 4.5-7.5A4.5 4.5 0 0 0 6 0Zm0 6.2a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z"/></svg>';
  CN.PIN = PIN;
  CN.confCard = card;

  function renderWall() {
    var list = filtered();
    if (state.sort === "deadline") list.sort(function (a, b) { return (a._next ? a._next.ms : Infinity) - (b._next ? b._next.ms : Infinity) || a.start.localeCompare(b.start); });
    if (state.sort === "hot") list.sort(function (a, b) {
      var x = CN.stats.conferences[a.id] || {}, y = CN.stats.conferences[b.id] || {};
      return (y.hot || 0) - (x.hot || 0) || a.start.localeCompare(b.start);
    });
    if (state.sort === "nearby") { var here = CN.location(); list.sort(function (a, b) { return CN.distanceRank(a, here) - CN.distanceRank(b, here) || a.start.localeCompare(b.start); }); }
    if (state.sort === "popular") list.sort(function (a, b) {
      var x = CN.stats.conferences[a.id] || {}, y = CN.stats.conferences[b.id] || {};
      return (y.impact || 0) - (x.impact || 0) || (y.going || 0) - (x.going || 0) || a.start.localeCompare(b.start);
    });
    var ml = state.month ? L("，" + CN.monthName(+state.month.slice(0, 4), +state.month.slice(5)) + "开幕", " opening in " + CN.monthName(+state.month.slice(0, 4), +state.month.slice(5))) : "";
    $("#wall-summary").innerHTML = L("找到 <b>" + list.length + "</b> 场会议", "<b>" + list.length + "</b> conferences") + esc(ml);
    if (!list.length) {
      var f = state.field && CN.data.fields.find(function (x) { return x.id === state.field.split(":")[0]; });
      var fieldEmpty = f && !CN.confs.some(function (c) { return c.field === f.id; });
      $("#wall").innerHTML = '<div class="empty"><h3>' + esc(fieldEmpty ? L("这个领域的会议正在收录中", "Conferences in this field are being added") : L("没有符合条件的会议", "No conferences match")) +
        "</h3><p>" + esc(L("放宽筛选条件试试；如果你知道这个领域的会议，欢迎提交。", "Try loosening the filters, or submit a conference you know.")) +
        '</p><div class="row-actions"><button type="button" class="btn ghost" data-reset="1">' + esc(L("清除筛选", "Clear filters")) +
        '</button><a class="btn" href="' + CN.SUBMIT_URL + '">' + esc(L("提交会议", "Submit a conference")) + "</a></div></div>";
      return;
    }
    $("#wall").innerHTML = list.slice(0, shown).map(card).join("") +
      (list.length > shown ? '<div class="more-wrap"><button type="button" class="btn ghost" data-more="1">' + esc(L("再看 " + Math.min(PAGE, list.length - shown) + " 场", "Show " + Math.min(PAGE, list.length - shown) + " more")) + "</button></div>" : "");
  }

  function writeQuery() {
    var p = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) { if (state[k] !== DEFAULTS[k]) p.set(k, state[k] === true ? "1" : state[k]); });
    var h = "#/" + (p.toString() ? "?" + p.toString() : "");
    if (location.hash !== h && !(h === "#/" && !location.hash)) history.replaceState(null, "", h);
  }
  function set(patch) { Object.assign(state, patch); shown = PAGE; renderFilters(); renderWall(); writeQuery(); }

  /* ---------- side sections ---------- */
  function loadExtras() {
    CN.api("GET", "/api/leaderboard?metric=citations").then(function (j) {
      var box = $("#fame"); if (!box) return;
      if (!j.users.length) { box.innerHTML = '<p class="muted">' + esc(L("还没有学者导入学术成果。登录后在个人资料里一键导入，即可上榜。", "No one has imported their publications yet. Import yours from your profile to appear here.")) + "</p>"; return; }
      box.innerHTML = '<ol class="fame-list">' + j.users.slice(0, 6).map(function (u) {
        return '<li><a href="#/u/' + u.id + '"><span class="fame-rank">' + u.rank + "</span>" + CN.avatar(u, 40) +
          '<span class="fame-who"><b>' + esc(u.name) + "</b><small>" + esc(CN.userLine(u) || CN.fieldName(u.field, u.sub)) + "</small></span>" +
          '<span class="fame-num"><b>' + CN.num(u.citations) + "</b><small>" + esc(L("被引", "citations")) + "</small></span></a></li>";
      }).join("") + "</ol>";
    }).catch(function () {});
    CN.api("GET", "/api/photos?limit=12").then(function (j) {
      var sec = $("#moments"); if (!sec) return;
      sec.hidden = !j.photos.length;
      $("#moments-grid").innerHTML = j.photos.map(function (p) {
        var c = CN.byId[p.conf_id];
        return '<a class="moment" href="#/c/' + encodeURIComponent(p.conf_id) + '"><img src="' + esc(p.file) + '" alt="' + esc(p.caption) + '" loading="lazy">' +
          '<span>' + esc((c ? c.acronym + " " + c.year : "") + (p.caption ? " · " + p.caption : "")) + "</span></a>";
      }).join("");
    }).catch(function () {});
  }

  /* ---------- view ---------- */
  function mini(c) {
    var st = CN.stats.conferences[c.id] || {};
    var follow = (st.going || 0) + (st.interested || 0);
    return '<a class="mini-card" href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c) + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" +
      esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small>" + (follow ? '<small class="heat">' + CN.FLAME + esc(L(follow + " 人关注", follow + " following")) + "</small>" : "") + "</span></a>";
  }
  function renderStrips() {
    var box = $("#strips"); if (!box) return;
    var upcoming = CN.confs.filter(function (c) { return c._status !== "past"; });
    var hot = upcoming.filter(function (c) { return (CN.stats.conferences[c.id] || {}).hot; })
      .sort(function (a, b) { return CN.stats.conferences[b.id].hot - CN.stats.conferences[a.id].hot; }).slice(0, 8);
    var here = CN.location(), near = [];
    if (here) {
      near = upcoming.filter(function (c) { return c.country === here; }).slice(0, 8);
      if (near.length < 4) near = near.concat(upcoming.filter(function (c) { return CN.distanceRank(c, here) === 1; }).slice(0, 8 - near.length));
    }
    var html = "";
    if (hot.length) html += '<div class="strip"><div class="strip-head"><h2>' + CN.FLAME + esc(L("热门会议", "Popular right now")) + '</h2><span class="muted small">' +
      esc(L("按学者的关注和报名人数，最近的关注权重更高", "By scholars following and going, recent interest counts more")) + '</span><button type="button" class="linkbtn small" data-hotall="1">' + esc(L("查看全部", "See all")) + '</button></div><div class="strip-row">' + hot.map(mini).join("") + "</div></div>";
    if (near.length) html += '<div class="strip"><div class="strip-head"><h2>' + esc(L("你附近的会议 · ", "Near you · ") + CN.countryName(here)) + '</h2><button type="button" class="linkbtn small" data-nearall="1">' +
      esc(L("查看全部", "See all")) + '</button></div><div class="strip-row">' + near.map(mini).join("") + "</div></div>";
    box.innerHTML = html;
    box.hidden = !html;
  }
  function renderLoc() {
    var here = CN.location();
    var codes = Object.keys(CN.data.countries).sort(function (a, b) { return CN.countryName(a).localeCompare(CN.countryName(b), CN.lang === "zh" ? "zh" : "en"); });
    $("#f-loc").innerHTML = '<option value="">' + esc(L("未设置", "Not set")) + "</option>" + codes.map(function (c) { return '<option value="' + c + '"' + (c === here ? " selected" : "") + ">" + esc(CN.countryName(c)) + "</option>"; }).join("");
  }

  CN.views.home = function (view, query) {
    state = Object.assign({}, DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) { if (query.has(k)) state[k] = typeof DEFAULTS[k] === "boolean" ? query.get(k) === "1" : query.get(k); });
    shown = PAGE;
    var d = new Date();
    view.innerHTML =
      '<section class="hero"><div class="sunrays" aria-hidden="true"></div><div class="wrap hero-grid">' +
      '<div class="hero-copy"><p class="eyebrow">' + esc(L("此时此刻 · ", "Right now · ") + (CN.lang === "zh" ? d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日" : CN.MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear())) + "</p>" +
      "<h1>" + L("让每一场学术会议，<br>都遇见同行的人", "Every conference,<br>better with your peers") + "</h1>" +
      '<p class="lede">' + esc(L("全球学术会议一站查看。找到值得去的会议，看看哪些学者也会去，再约上研究方向相近的人一起出发。",
        "Every academic conference in one place. Find the ones worth attending, see which scholars are going, and travel with people who share your research.")) + "</p>" +
      '<form class="hero-search" id="hero-search" role="search"><input id="f-q" type="search" autocomplete="off" placeholder="' + esc(L("搜索会议、城市或领域，如 CVPR、东京、安全", "Search conferences, cities or fields, e.g. CVPR, Tokyo, security")) + '">' +
      '<button class="btn sun" type="submit">' + esc(L("找会议", "Search")) + "</button></form>" +
      '<div class="hero-stats">' + heroStats() + "</div></div>" +
      '<div class="postcards" aria-label="' + esc(L("近期会议", "Upcoming conferences")) + '">' + heroCards() + "</div>" +
      "</div></section>" +

      '<section class="deck"><div class="wrap">' +
      '<div class="filters">' +
      '<label class="f"><span>' + esc(L("国家 / 地区", "Country / region")) + '</span><select id="f-country"></select></label>' +
      '<label class="f"><span>' + esc(L("研究领域", "Field")) + '</span><select id="f-field"></select></label>' +
      '<label class="f"><span>' + esc(L("状态", "Status")) + '</span><select id="f-status"></select></label>' +
      '<label class="f"><span>' + esc(L("评级", "Ranking")) + '</span><select id="f-rank"></select></label>' +
      '<label class="f f-check"><input id="f-open" type="checkbox"><span>' + esc(L("仍可投稿", "Still open for papers")) + "</span></label></div>" +
      '<div class="loc-row"><span class="label">' + esc(L("我在", "I'm in")) + '</span><select id="f-loc" aria-label="' + esc(L("所在地", "Location")) + '"></select>' +
      '<span class="muted small">' + esc(L("用来推荐你附近的会议", "Used to show conferences near you")) + "</span></div>" +
      '<div class="months-head"><span class="label">' + esc(L("按月份查看", "Browse by month")) + '</span><button type="button" class="linkbtn" id="month-clear" hidden>' + esc(L("全部月份", "All months")) + "</button></div>" +
      '<div class="months-scroll"><div class="months" id="months"></div></div>' +
      "</div></section>" +

      '<section class="wrap strips" id="strips"></section>' +
      '<div class="wrap home-grid">' +
      '<section class="wall-section"><div class="section-head"><h2>' + esc(L("会议墙", "Conference wall")) + '</h2><p id="wall-summary" class="muted"></p>' +
      '<label class="sort"><span>' + esc(L("排序", "Sort")) + '</span><select id="f-sort"></select></label></div><div class="wall" id="wall"></div></section>' +
      '<aside class="home-side">' +
      '<section class="panel fame"><div class="panel-head"><h2>' + esc(L("学术名人堂", "Hall of fame")) + '</h2><a href="#/rank">' + esc(L("完整排行榜", "Full leaderboard")) + "</a></div>" +
      '<p class="muted small">' + esc(L("按总被引次数排名，数据来自 OpenAlex 开放学术数据库", "Ranked by total citations from the OpenAlex open database")) + '</p><div id="fame"><p class="muted">…</p></div></section>' +
      '<section class="panel invite"><h2>' + esc(L("你的学术名片", "Your academic card")) + "</h2><p>" +
      esc(L("导入论文和引用，标记要去的会议。名气越大，越多同行会因为你而来。", "Import your papers and citations, and mark the conferences you'll attend. The more known you are, the more peers will follow.")) + "</p>" +
      (CN.me ? '<a class="btn sun block" href="#/me">' + esc(L("完善我的资料", "Complete my profile")) + "</a>" : '<a class="btn sun block" href="#/register">' + esc(L("免费注册", "Join free")) + "</a>") + "</section>" +
      "</aside></div>" +

      '<section class="wrap moments" id="moments" hidden><div class="section-head"><h2>' + esc(L("学术现场", "From the venues")) + '</h2><p class="muted">' + esc(L("学者们上传的会场照片和海报", "Photos and posters shared by scholars")) + '</p></div><div class="moments-grid" id="moments-grid"></div></section>';

    renderFilters(); renderWall(); loadExtras(); renderStrips(); renderLoc();
    $("#f-loc").addEventListener("change", function (e) {
      CN.setLocation(e.target.value);
      if (CN.me && CN.me.country !== e.target.value) CN.me.country = e.target.value, CN.api("PUT", "/api/me", { country: e.target.value }).catch(function () {});
      renderStrips(); if (state.sort === "nearby") renderWall();
    });

    $("#hero-search").addEventListener("submit", function (e) { e.preventDefault(); set({ q: $("#f-q").value.trim() }); $("#wall").scrollIntoView({ behavior: "smooth", block: "start" }); });
    var timer;
    $("#f-q").addEventListener("input", function (e) { clearTimeout(timer); timer = setTimeout(function () { set({ q: e.target.value.trim() }); }, 200); });
    ["country", "field", "status", "rank", "sort"].forEach(function (k) {
      $("#f-" + k).addEventListener("change", function (e) { var p = {}; p[k] = e.target.value; set(p); });
    });
    $("#f-open").addEventListener("change", function (e) { set({ open: e.target.checked }); });
    $("#month-clear").addEventListener("click", function () { set({ month: "" }); });
    $("#months").addEventListener("click", function (e) {
      var b = e.target.closest("[data-month]"); if (!b) return;
      set({ month: state.month === b.dataset.month ? "" : b.dataset.month });
    });
    view.addEventListener("click", function (e) {
      var fb = e.target.closest("[data-follow]");
      if (fb) {
        e.preventDefault();
        if (!CN.requireLogin()) return;
        var id = fb.dataset.follow, cur = CN.myAttendance[id];
        CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: cur ? null : "interested" }).then(function (j) {
          if (j.status) CN.myAttendance[id] = j.status; else delete CN.myAttendance[id];
          CN.toast(j.status ? L("已关注，这场会议的热度 +1", "Following. This conference just got hotter.") : L("已取消关注", "Unfollowed"));
          return CN.refreshStats();
        }).then(function () { renderWall(); renderStrips(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      if (e.target.closest("[data-more]")) { shown += PAGE; renderWall(); return; }
      if (e.target.closest("[data-hotall]")) { set({ sort: "hot", status: "active", month: "" }); $(".wall-section").scrollIntoView({ behavior: "smooth" }); return; }
      if (e.target.closest("[data-nearall]")) { set({ sort: "nearby", status: "active", month: "", country: CN.location() }); $(".wall-section").scrollIntoView({ behavior: "smooth" }); return; }
      if (e.target.closest("[data-reset]")) { set(Object.assign({}, DEFAULTS)); return; }
      var hs = e.target.closest("[data-hstat]");
      if (hs) {
        var k = hs.dataset.hstat;
        if (k === "live") set({ status: "live", month: "" });
        else if (k === "month") set({ status: "upcoming", month: "", sort: "date" });
        else if (k === "deadline") set({ open: true, sort: "deadline", status: "active" });
        else if (k === "scholars") { location.hash = "#/scholars"; return; }
        else set({ status: "active", sort: "date" });
        $(".wall-section").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  };
})();
