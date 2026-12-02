/* Home: sunny hero, filter deck, conference wall, hall of fame, photo stream. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  var DEFAULTS = { q: "", country: "", field: "", status: "active", rank: "", open: false, month: "", sort: "date" };
  var RANKS = [["ccf:A", "CCF A"], ["ccf:B", "CCF B"], ["ccf:C", "CCF C"], ["core:A*", "CORE A*"], ["core:A", "CORE A"], ["core:B", "CORE B"], ["thcpl:A", "TH-CPL A"]];
  var PAGE = 24;
  var state = Object.assign({}, DEFAULTS);

  var results = { items: [], total: 0, page: 0, pages: 0, facets: { country: {}, field: {}, rank: {}, month: {} }, locked: false };
  var ticket = 0;
  var phone = false;

  function opt(v, label, n, sel) { return '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(label + (n != null ? " (" + n + ")" : "")) + "</option>"; }
  function sum(o, pred) { var n = 0; Object.keys(o || {}).forEach(function (k) { if (!pred || pred(k)) n += o[k]; }); return n; }

  // Ask the server for one page of results (and the filter counts). Older answers are ignored.
  function runSearch(append) {
    var my = ++ticket;
    var p = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) { if (state[k] !== DEFAULTS[k]) p.set(k, state[k] === true ? "1" : state[k]); });
    if (state.sort === "nearby") p.set("loc", CN.location());
    p.set("page", append ? results.page + 1 : 1);
    if (!append && $("#wall")) $("#wall").classList.add("loading");
    return CN.api("GET", "/api/search?" + p).then(function (j) {
      if (my !== ticket || !$("#wall")) return;
      var items = CN.remember(j.items);
      results = { items: append ? results.items.concat(items) : items, total: j.total, page: j.page, pages: j.pages, facets: j.facets, locked: j.locked };
      renderFilters(); renderWall();
    }).catch(function (err) {
      if (my !== ticket || !$("#wall")) return;
      $("#wall").classList.remove("loading");
      $("#wall").innerHTML = '<div class="empty"><h3>' + esc(CN.errText(err)) + "</h3></div>";
    });
  }

  /* ---------- hero ---------- */
  function heroCards() {
    // Postcards: upcoming conferences with real promotional images, prestige first (chosen by the server).
    return (CN.highlights.postcards || []).map(function (c, i) {
      return '<a class="postcard pc' + i + '" href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c) +
        '<span class="pc-label"><b>' + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span></a>";
    }).join("");
  }

  function heroStats() {
    var h = CN.highlights;
    function stat(k, n, label, cls) {
      return '<button type="button" class="hstat ' + (cls || "") + '" data-hstat="' + k + '"><b>' + n + "</b><span>" + esc(label) + "</span></button>";
    }
    return stat("live", h.live, L("场正在召开", "in session"), "live") +
      stat("month", h.next30, L("场 30 天内开幕", "opening within 30 days")) +
      stat("deadline", h.deadlines30, L("个投稿即将截止", "deadlines within 30 days"), "warn") +
      stat("countries", h.countries, L("个国家和地区", "countries & regions")) +
      stat("scholars", CN.stats.scholars || CN.data.scholars || 0, L("位学者已加入", "scholars registered"), "sun");
  }

  /* ---------- filters (counts come from the server) ---------- */
  function renderFilters() {
    var f = results.facets;
    var counts = f.country, byCont = {};
    Object.keys(CN.data.countries).forEach(function (code) { var ct = CN.data.countries[code].continent; (byCont[ct] = byCont[ct] || []).push(code); });
    var h = opt("", L("全部国家和地区", "All countries"), sum(counts), !state.country);
    Object.keys(CN.data.continents).forEach(function (ct) {
      var codes = (byCont[ct] || []).filter(function (c) { return counts[c] || c === state.country; });
      if (!codes.length) return;
      codes.sort(function (a, b) { return (counts[b] || 0) - (counts[a] || 0); });
      h += '<optgroup label="' + esc(CN.name(CN.data.continents[ct])) + '">' + codes.map(function (c) { return opt(c, CN.countryName(c), counts[c] || 0, state.country === c); }).join("") + "</optgroup>";
    });
    if (counts._none) h += opt("_none", L("线上 / 待定", "Online / TBD"), counts._none, state.country === "_none");
    $("#f-country").innerHTML = h;

    var fc = f.field;
    h = opt("", L("全部领域", "All fields"), sum(fc, function (k) { return k.indexOf(":") < 0; }), !state.field);
    CN.data.fields.forEach(function (fd) {
      if (fd.subs.length) {
        h += '<optgroup label="' + esc(CN.name(fd)) + '">' + opt(fd.id, L("全部", "All ") + CN.name(fd), fc[fd.id] || 0, state.field === fd.id) +
          fd.subs.map(function (s) { var k = fd.id + ":" + s.id; return opt(k, CN.name(s), fc[k] || 0, state.field === k); }).join("") + "</optgroup>";
      } else h += opt(fd.id, CN.name(fd), fc[fd.id] || 0, state.field === fd.id);
    });
    $("#f-field").innerHTML = h;

    $("#f-status").innerHTML = [["active", L("正在召开及即将召开", "In session and upcoming")], ["live", L("正在召开", "In session")],
      ["week", L("未来 7 天", "Next 7 days")], ["upcoming", L("即将召开", "Upcoming")], ["popular", L("已有学者报名", "With registered attendees")], ["all", L("全部（包括已结束）", "All, including past")]]
      .map(function (s) { return opt(s[0], s[1], null, state.status === s[0]); }).join("");
    $("#f-rank").innerHTML = opt("", L("全部评级", "Any ranking"), null, !state.rank) + RANKS.map(function (r) { return opt(r[0], r[1], f.rank[r[0]] || 0, state.rank === r[0]); }).join("");
    $("#f-sort").innerHTML = [["date", L("按开幕日期", "By date")], ["hot", L("最受关注", "Most followed")], ["nearby", L("距离最近", "Nearest")],
      ["deadline", L("按投稿截止", "By deadline")], ["popular", L("按参会学者学术影响力", "By attendee academic impact")]]
      .map(function (s) { return opt(s[0], s[1], null, state.sort === s[0]); }).join("");
    $("#f-open").checked = state.open;
    if (document.activeElement !== $("#f-q")) $("#f-q").value = state.q;

    // Month strip
    var mc = f.month;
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
    if (phone) renderQuick();
  }
  // Phone: quick filter chips above the list; the rest live in a bottom sheet.
  function activeCount() {
    return ["country", "field", "rank", "month"].filter(function (k) { return state[k]; }).length + (state.status !== DEFAULTS.status ? 1 : 0);
  }
  function renderQuick() {
    var n = activeCount(), box = $("#m-quick"); if (!box) return;
    function chip(attr, label, on) { return '<button type="button" class="m-chip' + (on ? " on" : "") + '" ' + attr + ">" + esc(label) + "</button>"; }
    box.innerHTML = chip('data-sheet="1"', L("筛选", "Filters") + (n ? " · " + n : "") + " ▾", n > 0) +
      chip('data-quick="open"', L("仍可投稿", "Open for papers"), state.open) +
      chip('data-quick="hot"', L("最热门", "Popular"), state.sort === "hot") +
      chip('data-quick="nearby"', L("我附近", "Near me"), state.sort === "nearby") +
      chip('data-quick="live"', L("正在召开", "Live now"), state.status === "live");
    var go = $("#m-sheet-go");
    if (go) go.textContent = L("查看 {total} 场会议", "Show {total} conferences", { total: results.total });
  }
  function openSheet(open) {
    var sh = $("#m-sheet"); if (!sh) return;
    sh.hidden = !open; document.body.classList.toggle("sheet-open", open);
  }

  /* ---------- wall ---------- */
  function avatarsStack(c) {
    var st = CN.stats.conferences[c.id] || {};
    if (!st.going && !st.interested) return '<span class="be-first">' + esc(L("成为第一位关注的学者", "Be the first scholar to follow")) + "</span>";
    var heat = (st.going || 0) + (st.interested || 0);
    var parts = [];
    if (st.going) parts.push(L("{going} 人参加", "{going} going", { going: st.going }));
    if (st.groups) parts.push(CN.Lp(st.groups, "{n} 个结伴小组", "{n} travel group", "{n} travel groups"));
    if (!st.going && st.interested) parts.push(L("{interested} 人感兴趣", "{interested} interested", { interested: st.interested })); // going already counts as interested
    return '<span class="who">' + (st.hot >= 3 ? CN.FLAME : "") + esc(parts.join(" · ")) + (st.week ? '<em class="week-up">' + esc(L(" 本周 +{week}", " +{week} this week", { week: st.week })) + "</em>" : "") + "</span>";
  }
  function card(c) {
    var st = CN.stats.conferences[c.id] || {};
    var s = CN.parseDay(c.start);
    var badge = '<span class="datebadge"><small>' + esc(CN.lang === "zh" ? (s.getMonth() + 1) + "月" : CN.monthShort(s.getMonth() + 1)) + "</small><b>" + s.getDate() + "</b></span>";
    var status = c._status === "live" ? '<span class="live-pill">' + esc(L("正在召开", "In session")) + "</span>" : "";
    var mine = CN.myAttendance[c.id];
    var followBtn = c._status !== "past" ? '<button type="button" class="follow' + (mine ? " on" : "") + '" data-follow="' + esc(c.id) + '" aria-pressed="' + !!mine + '">' +
      esc(mine === "going" ? L("✓ 会参加", "✓ Going") : mine ? L("★ 已关注", "★ Following") : L("☆ 感兴趣", "☆ Interested")) + "</button>" : "";
    var top = st.top ? '<a class="star" href="#/u/' + st.top.id + '" title="' + esc(st.top.institution || "") + '">' + CN.avatar(st.top, 22) +
      "<span>" + esc((st.going > 1 ? L("{name} 等 {n} 位学者参加", "{name} + {more} more going", { name: st.top.name, n: st.going, more: st.going - 1 }) : L("{name} 参加", "{name} is going", { name: st.top.name }))) +
      '</span><em>' + esc(L("被引 {n}", "{n} citations", { n: CN.num(st.top.citations) })) + "</em></a>" : "";
    var dl = "";
    if (c._next) {
      var left = Math.floor((c._next.ms - CN.nowMs) / 864e5);
      dl = '<span class="dl-chip' + (left < 14 ? " soon" : "") + '">' + esc(left <= 0 ? L("今天截稿", "Closes today") : L("截稿还剩 {left} 天", "{left}d to deadline", { left: left })) + "</span>";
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
  // Phone browsers: one compact row per conference (date, name, place, how many are going, follow star).
  function row(c) {
    var st = CN.stats.conferences[c.id] || {};
    var s = CN.parseDay(c.start), mine = CN.myAttendance[c.id], href = "#/c/" + encodeURIComponent(c.id);
    var social = st.going ? L("{going} 人参加", "{going} going", { going: st.going }) : (st.interested ? L("{interested} 人关注", "{interested} following", { interested: st.interested }) : "");
    var dl = "";
    if (c._next) {
      var left = Math.floor((c._next.ms - CN.nowMs) / 864e5);
      dl = '<span class="dl-chip' + (left < 14 ? " soon" : "") + '">' + esc(left <= 0 ? L("今天截稿", "Closes today") : L("截稿 {left} 天", "{left}d to deadline", { left: left })) + "</span>";
    }
    var star = c._status !== "past" ? '<button type="button" class="m-star' + (mine ? " on" : "") + '" data-follow="' + esc(c.id) + '" aria-pressed="' + !!mine + '" aria-label="' +
      esc(mine ? L("已关注", "Following") : L("感兴趣", "Interested")) + '">' + (mine === "going" ? "✓" : mine ? "★" : "☆") + "</button>" : "";
    return '<article class="m-row' + (c._status === "live" ? " live" : "") + '"><a class="m-date" href="' + href + '"><small>' + esc(CN.lang === "zh" ? (s.getMonth() + 1) + "月" : CN.monthShort(s.getMonth() + 1)) +
      "</small><b>" + s.getDate() + '</b></a><a class="m-main" href="' + href + '"><h3>' + esc(c.acronym + " " + c.year) + '<span class="chips">' + CN.rankChips(c) + "</span></h3>" +
      '<p class="m-place">' + esc(CN.placeText(c) + " · " + CN.fmtRange(c)) + "</p>" +
      (social || dl || c._status === "live" ? '<p class="m-meta">' + (c._status === "live" ? '<span class="live-pill">' + esc(L("正在召开", "Live now")) + "</span>" : "") +
        (social ? "<span>" + esc(social) + "</span>" : "") + dl + "</p>" : "") + "</a>" + star + "</article>";
  }
  var PIN = '<svg class="pin" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0a4.5 4.5 0 0 0-4.5 4.5C1.5 8 6 12 6 12s4.5-4 4.5-7.5A4.5 4.5 0 0 0 6 0Zm0 6.2a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z"/></svg>';
  CN.PIN = PIN;
  CN.confCard = card;

  function renderWall() {
    var wall = $("#wall");
    wall.classList.remove("loading");
    var list = results.items;
    var ml = state.month ? L("，{x1}开幕", " opening in {x1}", { x1: CN.monthName(+state.month.slice(0, 4), +state.month.slice(5)) }) : "";
    $("#wall-summary").innerHTML = L("找到 <b>{total}</b> 场会议", "<b>{total}</b> conferences", { total: results.total }) + esc(ml);
    if (!results.total) {
      var fid = state.field && state.field.split(":")[0];
      var fieldEmpty = fid && !results.facets.field[fid];
      wall.innerHTML = '<div class="empty"><h3>' + esc(fieldEmpty ? L("该领域的会议正在收录中", "Conferences in this field are being added") : L("没有符合条件的会议", "No matching conferences")) +
        "</h3><p>" + esc(L("请尝试放宽筛选条件；如您了解该领域的会议，欢迎提交。", "Try broadening the filters, or submit a conference in this field.")) +
        '</p><div class="row-actions"><button type="button" class="btn ghost" data-reset="1">' + esc(L("清除筛选", "Clear filters")) +
        '</button><a class="btn" href="' + CN.SUBMIT_URL + '">' + esc(L("提交会议", "Submit a conference")) + "</a></div></div>";
      return;
    }
    var rest = results.total - list.length, more = "";
    if (results.locked) {
      more = '<div class="more-wrap locked-more"><p>' + esc(L("还有 {rest} 场会议，注册后即可查看全部，并关注、结伴、和学者交流。", "{rest} more conferences. Join free to see them all, follow conferences and meet scholars.", { rest: rest })) +
        '</p><a class="btn sun" href="#/register?next=' + encodeURIComponent(CN.here()) + '">' + esc(L("免费注册", "Create a free account")) + '</a><a class="btn ghost" href="#/login">' + esc(L("登录", "Sign in")) + "</a></div>";
    } else if (results.page < results.pages) {
      more = '<div class="more-wrap"><button type="button" class="btn ghost" data-more="1">' + esc(L("再看 {min} 场", "Show {min} more", { min: Math.min(PAGE, rest) })) + "</button></div>";
    }
    wall.innerHTML = list.map(phone ? row : card).join("") + more;
  }

  function writeQuery() {
    var p = new URLSearchParams();
    Object.keys(DEFAULTS).forEach(function (k) { if (state[k] !== DEFAULTS[k]) p.set(k, state[k] === true ? "1" : state[k]); });
    var h = "#/" + (p.toString() ? "?" + p.toString() : "");
    // On a listing address such as /conferences/country/malaysia the filters already match it: keep that address.
    var cur = location.hash || "#" + (CN.pathRoute() || "/");
    if (cur !== h && !(h === "#/" && !location.hash)) history.replaceState(null, "", (CN.APP || location.pathname === "/" ? "" : "/") + h);
  }
  function set(patch) { Object.assign(state, patch); writeQuery(); return runSearch(false); }

  /* ---------- side sections ---------- */
  function loadExtras() {
    CN.api("GET", "/api/leaderboard?metric=citations").then(function (j) {
      var box = $("#fame"); if (!box) return;
      if (!j.users.length) { box.innerHTML = '<p class="muted">' + esc(L("暂无学者导入学术成果。登录后可在个人资料中导入，即可进入排行榜。", "No scholars have imported their publications yet. Import yours from your profile to be listed.")) + "</p>"; return; }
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
        var c = p.conf;
        return '<a class="moment" href="#/c/' + encodeURIComponent(p.conf_id) + '"><img src="' + esc(CN.asset(p.file)) + '" alt="' + esc(p.caption) + '" loading="lazy">' +
          '<span>' + esc((c ? c.acronym + " " + c.year : "") + (p.caption ? " · " + p.caption : "")) + "</span></a>";
      }).join("");
    }).catch(function () {});
  }

  /* ---------- view ---------- */
  function mini(c) {
    var st = CN.stats.conferences[c.id] || {};
    var follow = (st.going || 0) + (st.interested || 0);
    return '<a class="mini-card" href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c) + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" +
      esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small>" + (follow ? '<small class="heat">' + CN.FLAME + esc(L("{follow} 人关注", "{follow} following", { follow: follow })) + "</small>" : "") + "</span></a>";
  }
  function renderStrips() {
    var box = $("#strips"); if (!box) return;
    var hot = CN.highlights.hot || [], near = CN.highlights.near || [], here = CN.location();
    var html = "";
    if (hot.length) html += '<div class="strip"><div class="strip-head"><h2>' + CN.FLAME + esc(L("热门会议", "Most followed conferences")) + '</h2><span class="muted small">' +
      esc(L("按学者关注和报名人数排序，近期关注权重更高", "Ranked by followers and registered attendees, with recent interest weighted higher")) + '</span><button type="button" class="linkbtn small" data-hotall="1">' + esc(L("查看全部", "View all")) + '</button></div><div class="strip-row">' + hot.map(mini).join("") + "</div></div>";
    if (near.length && here) html += '<div class="strip"><div class="strip-head"><h2>' + esc(L("您附近的会议 · ", "Near you · ") + CN.countryName(here)) + '</h2><button type="button" class="linkbtn small" data-nearall="1">' +
      esc(L("查看全部", "View all")) + '</button></div><div class="strip-row">' + near.map(mini).join("") + "</div></div>";
    box.innerHTML = html;
    box.hidden = !html;
  }
  function renderLoc() {
    var here = CN.location();
    var codes = Object.keys(CN.data.countries).sort(function (a, b) { return CN.countryName(a).localeCompare(CN.countryName(b), CN.lang === "zh" ? "zh" : "en"); });
    $("#f-loc").innerHTML = '<option value="">' + esc(L("未设置", "Not set")) + "</option>" + codes.map(function (c) { return '<option value="' + c + '"' + (c === here ? " selected" : "") + ">" + esc(CN.countryName(c)) + "</option>"; }).join("");
  }

  function sel(id, label) { return '<label class="f"><span>' + esc(label) + '</span><select id="' + id + '"></select></label>'; }
  function phoneHome(view) {
    view.innerHTML =
      '<div class="m-home">' +
      '<form class="m-search" id="hero-search" role="search"><input id="f-q" type="search" autocomplete="off" placeholder="' + esc(L("搜索会议、城市或领域", "Search conferences, cities, fields")) + '"></form>' +
      '<div class="m-quick" id="m-quick"></div>' +
      '<div class="m-foryou" id="foryou" hidden></div>' +
      '<div class="m-head"><p id="wall-summary"></p><label class="m-sort"><span class="sr-only">' + esc(L("排序", "Sort")) + '</span><select id="f-sort"></select></label></div>' +
      '<div class="m-list" id="wall"></div></div>' +
      '<div class="m-sheet" id="m-sheet" hidden><div class="m-dim" data-sheet-close="1"></div><div class="m-panel" role="dialog" aria-modal="true" aria-labelledby="m-sheet-t">' +
      '<div class="m-grab"></div><div class="m-sheet-head"><h2 id="m-sheet-t">' + esc(L("筛选会议", "Filter conferences")) + '</h2><button type="button" class="linkbtn" data-reset="1">' + esc(L("清除", "Clear")) + "</button></div>" +
      sel("f-field", L("研究领域", "Field")) + sel("f-country", L("国家 / 地区", "Country / region")) + sel("f-status", L("状态", "Status")) + sel("f-rank", L("评级", "Ranking")) +
      '<label class="f f-check"><input id="f-open" type="checkbox"><span>' + esc(L("仍可投稿", "Still open for papers")) + "</span></label>" +
      '<div class="months-head"><span class="label">' + esc(L("开幕月份", "Opening month")) + '</span><button type="button" class="linkbtn" id="month-clear" hidden>' + esc(L("全部月份", "All months")) + "</button></div>" +
      '<div class="months-scroll"><div class="months" id="months"></div></div>' +
      '<label class="f"><span>' + esc(L("我在（用于“我附近”）", "I'm in (for “Near me”)")) + '</span><select id="f-loc"></select></label>' +
      '<button type="button" class="btn sun block" id="m-sheet-go" data-sheet-close="1"></button></div></div>';
    renderFilters(); runSearch(false); renderLoc(); loadForYou();
    wire(view);
    CN.cleanup.push(function () { openSheet(false); });
    view.addEventListener("click", function (e) {
      if (e.target.closest("[data-sheet]")) { openSheet(true); return; }
      if (e.target.closest("[data-sheet-close]")) { openSheet(false); return; }
      var q = e.target.closest("[data-quick]");
      if (q) {
        var k = q.dataset.quick;
        if (k === "open") set({ open: !state.open });
        else if (k === "live") set({ status: state.status === "live" ? DEFAULTS.status : "live" });
        else if (k === "nearby" && !CN.location()) { openSheet(true); $("#f-loc").focus(); }
        else set({ sort: state.sort === k ? "date" : k });
      }
    });
  }

  CN.views.home = function (view, query) {
    state = Object.assign({}, DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) { if (query.has(k)) state[k] = typeof DEFAULTS[k] === "boolean" ? query.get(k) === "1" : query.get(k); });
    results = { items: [], total: 0, page: 0, pages: 0, facets: { country: {}, field: {}, rank: {}, month: {} }, locked: false };
    var d = new Date();
    phone = !!(CN.phoneWeb && CN.phoneWeb());
    if (phone) return phoneHome(view);
    view.innerHTML =
      '<section class="hero"><div class="sunrays" aria-hidden="true"></div><div class="wrap hero-grid">' +
      '<div class="hero-copy"><p class="eyebrow">' + esc(L("正在进行 · ", "In session · ") + (CN.intl ? CN.dateStr(d, "ymd") : CN.lang === "zh" ? d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日" : CN.MON[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear())) + "</p>" +
      "<h1>" + L("让思想相遇，<br>让学术连接。", "Where great minds meet.") + "</h1>" +
      '<p class="lede">' + esc(L("面向全球学术群体的社交网络。一站式查询全球学术会议，了解值得参加的会议及参会学者，并与研究方向相近的同行结伴前往。", "The social network for the global academic community. Find the conferences worth attending, see which scholars will be there, and travel with colleagues in your field.")) + "</p>" +
      '<form class="hero-search" id="hero-search" role="search"><input id="f-q" type="search" autocomplete="off" placeholder="' + esc(L("搜索会议、城市或领域，如 CVPR、东京、网络安全", "Search by conference, city or field, e.g. CVPR, Tokyo, security")) + '">' +
      '<button class="btn sun" type="submit">' + esc(L("搜索", "Search")) + "</button></form>" +
      '<div class="hero-stats">' + heroStats() + "</div></div>" +
      '<div class="postcards" aria-label="' + esc(L("近期会议", "Upcoming conferences")) + '">' + heroCards() + "</div>" +
      "</div></section>" +

      '<section class="deck"><div class="wrap">' +
      '<div class="filters">' +
      '<label class="f"><span>' + esc(L("国家 / 地区", "Country / region")) + '</span><select id="f-country"></select></label>' +
      '<label class="f"><span>' + esc(L("研究领域", "Field")) + '</span><select id="f-field"></select></label>' +
      '<label class="f"><span>' + esc(L("状态", "Status")) + '</span><select id="f-status"></select></label>' +
      '<label class="f"><span>' + esc(L("评级", "Ranking")) + '</span><select id="f-rank"></select></label>' +
      '<label class="f f-check"><input id="f-open" type="checkbox"><span>' + esc(L("征稿中", "Accepting submissions")) + "</span></label></div>" +
      '<div class="loc-row"><span class="label">' + esc(L("所在地", "My location")) + '</span><select id="f-loc" aria-label="' + esc(L("所在地", "Location")) + '"></select>' +
      '<span class="muted small">' + esc(L("用于推荐您附近的会议", "Used to recommend conferences near you")) + "</span></div>" +
      '<div class="months-head"><span class="label">' + esc(L("按月份查看", "Browse by month")) + '</span><button type="button" class="linkbtn" id="month-clear" hidden>' + esc(L("全部月份", "All months")) + "</button></div>" +
      '<div class="months-scroll"><div class="months" id="months"></div></div>' +
      "</div></section>" +

      '<section class="wrap foryou" id="foryou" hidden></section>' +
      '<section class="wrap strips" id="strips"></section>' +
      '<div class="wrap home-grid">' +
      '<section class="wall-section"><div class="section-head"><h2>' + esc(L("全部会议", "All conferences")) + '</h2><p id="wall-summary" class="muted"></p>' +
      '<label class="sort"><span>' + esc(L("排序", "Sort")) + '</span><select id="f-sort"></select></label></div><div class="wall" id="wall"></div></section>' +
      '<aside class="home-side">' +
      '<section class="panel fame"><div class="panel-head"><h2>' + esc(L("学者排行", "Leading scholars")) + '</h2><a href="#/rank">' + esc(L("完整排行榜", "Full leaderboard")) + "</a></div>" +
      '<p class="muted small">' + esc(L("按总被引次数排名，数据来源于 OpenAlex 开放学术数据库", "Ranked by total citations, based on the OpenAlex open database")) + '</p><div id="fame"><p class="muted">…</p></div></section>' +
      '<section class="panel invite"><h2>' + esc(L("您的学术名片", "Your academic profile")) + "</h2><p>" +
      esc(L("导入论文与引用数据，并标注计划参加的会议，便于同行了解您的研究与行程。", "Import your publications and citations, and mark the conferences you plan to attend, so that colleagues can follow your work.")) + "</p>" +
      (CN.me ? '<a class="btn sun block" href="#/me">' + esc(L("完善我的资料", "Complete my profile")) + "</a>" : '<a class="btn sun block" href="#/register">' + esc(L("免费注册", "Create a free account")) + "</a>") + "</section>" +
      "</aside></div>" +

      '<section class="wrap moments" id="moments" hidden><div class="section-head"><h2>' + esc(L("会议现场", "At the venue")) + '</h2><p class="muted">' + esc(L("学者上传的会场照片与海报", "Venue photos and posters shared by scholars")) + '</p></div><div class="moments-grid" id="moments-grid"></div></section>';

    renderFilters(); runSearch(false); loadExtras(); renderStrips(); renderLoc(); loadForYou();
    wire(view);
  };

  /* ---------- for signed-in scholars: unfinished welcome steps, my conferences, recommendations ---------- */
  function loadForYou() {
    var box = $("#foryou"); if (!box || !CN.me) return;
    Promise.all([
      CN.api("GET", "/api/me/recommended?limit=8").catch(function () { return { items: [], fields: [] }; }),
      CN.api("GET", "/api/users/" + CN.me.id).catch(function () { return { attendance: [] }; }),
    ]).then(function (r) {
      box = $("#foryou"); if (!box) return;
      var mineList = (r[1].attendance || []).filter(function (a) { return a.conf && a.conf.end >= CN.today; })
        .map(function (a) { return CN.remember([a.conf])[0]; }).sort(function (a, b) { return a.start.localeCompare(b.start); });
      var mineIds = {}; mineList.forEach(function (c) { mineIds[c.id] = 1; });
      var recs = CN.remember(r[0].items).filter(function (c) { return !mineIds[c.id]; });
      var html = "";
      if (CN.me.onboarding) html += '<div class="foryou-setup"><div><b>' + esc(L("完成账户设置", "Finish setting up your account")) + "</b><span class=\"muted\">" +
        esc(L("选择研究方向并关注几场会议，首页将为您推荐相关会议。", "Choose your research fields and follow a few conferences, and your home page will recommend conferences for you.")) +
        '</span></div><a class="btn sun small" href="#/welcome">' + esc(L("继续设置", "Continue")) + "</a></div>";
      if (mineList.length) html += '<div class="strip"><div class="strip-head"><h2>' + esc(L("我关注的会议", "Conferences you follow")) + '</h2><a class="linkbtn small" href="#/deadlines">' +
        esc(L("截稿日历", "Deadline calendar")) + '</a></div><div class="strip-row">' + mineList.slice(0, 8).map(mini).join("") + "</div></div>";
      if (recs.length) {
        var names = (r[0].fields || []).slice(0, 3).map(function (f) { return CN.fieldName(f.field, f.sub); }).filter(Boolean);
        html += '<div class="strip"><div class="strip-head"><h2>' + esc(L("为您推荐", "Recommended for you")) + "</h2>" +
          (names.length ? '<span class="muted small">' + esc(L("根据您的研究方向：", "Based on your fields: ") + names.join(L("、", ", "))) + "</span>" : "") +
          '<a class="linkbtn small" href="#/welcome?step=1">' + esc(L("调整研究方向", "Change fields")) + '</a></div><div class="strip-row">' + recs.slice(0, 8).map(mini).join("") + "</div></div>";
      }
      if (phone) html = phoneForYou(mineList, recs);
      box.innerHTML = html;
      box.hidden = !html;
    });
  }
  // Phone browsers: one short line to finish the welcome steps, or one swipeable row of recommendations.
  function phoneForYou(mineList, recs) {
    if (CN.me.onboarding) return '<a class="m-setup" href="#/welcome"><b>' + esc(L("完成账户设置", "Finish setting up")) + "</b><span>" + esc(L("选择研究方向，获取会议推荐", "Choose fields to get recommendations")) + "</span><i>›</i></a>";
    if (!recs.length) return "";
    return '<p class="m-foryou-h">' + esc(L("为您推荐", "Recommended for you")) + '</p><div class="m-foryou-row">' + recs.slice(0, 6).map(function (c) {
      return '<a class="m-rec" href="#/c/' + encodeURIComponent(c.id) + '"><b>' + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c)) + "</small><small>" + esc(CN.placeText(c)) + "</small></a>";
    }).join("") + "</div>";
  }

  function wire(view) {
    $("#f-loc").addEventListener("change", function (e) {
      CN.setLocation(e.target.value);
      if (CN.me && CN.me.country !== e.target.value) { CN.me.country = e.target.value; CN.api("PUT", "/api/me", { country: e.target.value }).catch(function () {}); }
      CN.reloadData().then(function () { renderStrips(); if (state.sort === "nearby") runSearch(false); });
    });

    $("#hero-search").addEventListener("submit", function (e) { e.preventDefault(); set({ q: $("#f-q").value.trim() }); if (!phone) $("#wall").scrollIntoView({ behavior: "smooth", block: "start" }); else $("#f-q").blur(); });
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
        if (cur === "going" && !confirm(L("您已报名参加该会议。取消关注将同时取消报名，是否继续？", "You are registered as attending this conference. Unfollowing will also remove your attendance. Continue?"))) return;
        CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: cur ? null : "interested" }).then(function (j) {
          if (j.status) CN.myAttendance[id] = j.status; else delete CN.myAttendance[id];
          CN.toast(j.status ? L("已关注该会议", "You are now following this conference") : L("已取消关注", "Unfollowed"));
          return CN.refreshStats();
        }).then(function () { renderWall(); renderStrips(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      if (e.target.closest("[data-more]")) { e.target.closest("[data-more]").disabled = true; runSearch(true); return; }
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
  }
})();
