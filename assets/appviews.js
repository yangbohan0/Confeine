/* Confeine app: pages designed for the phone (loaded in the app and on the website, active only in the app).
 *
 * The website's pages are long columns of panels. In the app the same data gets phone layouts:
 *   Explore (#/)          search, field chips and short sections of compact rows; results as a list with filter chips
 *   Me (#/u/<my id>)      a hub: who I am, three numbers, shortcuts, settings rows
 *   Conference record     #/record: conferences I went to, by year
 *   Inbox (#/messages)    Chats and Activity (things to answer) as two segments
 * Other pages keep their logic and get app styling (.in-app rules in style.css) and a slim top bar with a back button.
 */
(function () {
  "use strict";
  var CN = window.CN;
  if (!CN || !CN.APP) return;
  var L = CN.L, esc = CN.esc, $ = CN.$;

  var ICON = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
    back: '<path d="M15 5 8 12l7 7"/>',
    share: '<path d="M12 4v11M7.5 8.5 12 4l4.5 4.5M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14"/>',
    qr: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><rect x="8" y="8" width="3" height="3"/><rect x="13" y="8" width="3" height="3"/><rect x="8" y="13" width="3" height="3"/><path d="M13 13h3v3"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.8 15.6c.6-1.4 1.6-2 2.7-2s2.1.6 2.7 2M14 10h4M14 13.5h3"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="16.8" cy="9.5" r="2.5"/><path d="M15.8 14.2c2.4-.2 4.3 1.3 4.8 4.3"/>',
    tree: '<circle cx="12" cy="5.5" r="2.3"/><circle cx="6" cy="18.5" r="2.3"/><circle cx="18" cy="18.5" r="2.3"/><path d="M12 8v4M6 16v-2h12v2"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/><path d="M12 8v4.5l3 2"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 7 4 4"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    lang: '<path d="M4 6h9M8.5 4v2M6 6c0 4 3 7 6 8M11 6c0 3-3 7-6 8"/><path d="m13 20 4-9 4 9M14.3 17h5.4"/>',
    help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.7-2.4 2-2.4 3.7M12 17v.2"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.8 2.5 14.2 0 17M12 3.5c-2.5 2.8-2.5 14.2 0 17"/>',
    out: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
    star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
  };
  function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + "</svg>"; }
  var CHEV = '<span class="a-chev" aria-hidden="true">›</span>';
  function title(c) { return c.acronym + " " + c.year; }
  function cityOf(c) { return c.mode === "online" ? L("线上", "Online") : c.city || CN.placeText(c); }
  function daysTo(ms) { return Math.ceil((ms - CN.nowMs) / 864e5); }
  function nextDeadline(c) {
    var best = null;
    (c.deadlines || []).forEach(function (d) { var ms = Date.parse(d.utc); if (ms > CN.nowMs && (!best || ms < best.ms)) best = { ms: ms, d: d }; });
    return best;
  }
  function thumb(c) { return '<span class="a-thumb">' + CN.coverHtml(c, "") + "</span>"; }
  function confRow(c, right, sub) {
    return '<a class="a-row" href="#/c/' + encodeURIComponent(c.id) + '">' + thumb(c) + '<span class="a-grow"><b>' + esc(title(c)) + "</b><small>" +
      esc(sub || cityOf(c) + " · " + CN.fmtRange(c)) + "</small></span>" + (right || CHEV) + "</a>";
  }
  function rankChip(c) {
    var r = c.rank || {}, k = r.ccf ? "CCF " + r.ccf : r.core ? "CORE " + r.core : "";
    return k ? '<span class="a-rank' + (/ A\*?$/.test(k) ? " top" : "") + '">' + esc(k) + "</span>" : CHEV;
  }

  /* ============================================================ app chrome
   * Tab roots draw their own large titles; every other page gets a slim bar with a back button. */
  var ROOTS = { today: 1, deadlines: 1, home: 1, messages: 1 };
  CN.afterNav = function () {
    var nav = $("#nav");
    var h = location.hash.replace(/^#/, "") || "/", name = h.split(/[/?]/).filter(Boolean)[0] || "home";
    var meRoot = CN.me && (h === "/u/" + CN.me.id);
    var room = name === "messages" && h.split("?")[0].split("/").length > 2;
    var root = (ROOTS[name] && !room) || meRoot || (name === "login" || name === "register" || name === "welcome");
    document.body.classList.toggle("app-root", !!root);
    if (!root) {
      var bar = document.createElement("div");
      bar.className = "app-bar";
      bar.innerHTML = '<button type="button" class="app-back" aria-label="' + esc(L("返回", "Back")) + '">' + svg("back") + '</button><span class="app-bar-title" id="app-bar-title"></span><span class="app-bar-side" id="app-bar-side"></span>';
      nav.appendChild(bar);
      bar.querySelector(".app-back").addEventListener("click", function () { if (history.length > 1) history.back(); else location.hash = "#/today"; });
    }
  };
  CN.appBar = function (text, side) {
    var t = $("#app-bar-title"); if (t) t.textContent = text || "";
    var s = $("#app-bar-side"); if (s) s.innerHTML = side || "";
  };

  /* ============================================================ Explore */
  var webHome = CN.views.home;
  CN.views.home = function (view, query) {
    var q = query.get("q") || "", field = query.get("field") || "", country = query.get("country") || "", rank = query.get("rank") || "",
      status = query.get("status") || "", sort = query.get("sort") || "", open = query.get("open") === "1";
    var searching = !!(q || country || rank || status || sort || open);
    var myField = CN.me && CN.me.field;
    var fields = CN.data.fields;
    function href(over) {
      var p = { q: q, field: field, country: country, rank: rank, status: status, sort: sort, open: open ? "1" : "" };
      Object.keys(over || {}).forEach(function (k) { p[k] = over[k]; });
      var s = Object.keys(p).filter(function (k) { return p[k]; }).map(function (k) { return k + "=" + encodeURIComponent(p[k]); }).join("&");
      return "#/" + (s ? "?" + s : "");
    }
    var chips = (myField ? [["", L("全部", "All")], [myField, L("我的领域", "My field")]] : [["", L("全部", "All")]])
      .concat(fields.filter(function (f) { return f.id !== myField; }).map(function (f) { return [f.id, CN.name(f)]; }));
    view.innerHTML = '<div class="wrap a-page">' +
      (searching ? "" : '<header class="a-head"><div><p class="a-kicker">' + esc(L("全球学术会议", "Conferences worldwide")) + "</p><h1>" + esc(L("发现", "Explore")) + "</h1></div></header>") +
      '<form class="a-search" id="a-search">' + svg("search") + '<input name="q" type="search" enterkeyhint="search" value="' + esc(q) + '" placeholder="' + esc(L("会议、城市或研究方向", "Conferences, cities or topics")) + '"></form>' +
      '<nav class="a-chips">' + chips.map(function (f) { return '<a class="' + (f[0] === field ? "on" : "") + '" href="' + href({ field: f[0] }) + '">' + esc(f[1]) + "</a>"; }).join("") + "</nav>" +
      '<div id="a-body"><div class="boot small"><span class="boot-sun"></span></div></div></div>';
    $("#a-search").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = e.target.q.value.trim();
      location.hash = href({ q: v });
      e.target.q.blur();
    });
    if (searching) return results(view, { q: q, field: field, country: country, rank: rank, status: status || "active", sort: sort || "date", open: open }, href);
    sections(view, field || "", href);
  };

  function search(p) {
    var s = Object.keys(p).filter(function (k) { return p[k]; }).map(function (k) { return k + "=" + encodeURIComponent(p[k] === true ? "1" : p[k]); }).join("&");
    return CN.api("GET", "/api/search?" + s).then(function (j) { j.items = CN.remember(j.items); return j; });
  }

  function sections(view, field, href) {
    var loc = CN.location ? CN.location() : "";
    var defs = [
      { key: "dl", t: L("截止临近", "Deadlines soon"), p: { open: true, sort: "deadline", field: field }, all: { open: "1", sort: "deadline" } },
      loc ? { key: "near", t: L("您附近", "Near you"), more: CN.countryName(loc), p: { sort: "nearby", loc: loc, field: field }, all: { sort: "nearby" } } : null,
      { key: "live", t: L("本周召开", "This week"), p: { status: "week", field: field }, all: { status: "week" } },
      { key: "pop", t: field ? L("这个领域热门", "Popular in this field") : L("热门会议", "Popular"), p: { sort: "popular", field: field }, all: { sort: "popular" } },
    ].filter(Boolean);
    Promise.all(defs.map(function (d) { return search(d.p).catch(function () { return { items: [] }; }); })).then(function (rs) {
      if (!view.isConnected) return;
      var seen = {};
      $("#a-body").innerHTML = defs.map(function (d, i) {
        var items = rs[i].items.filter(function (c) { return !seen[c.id]; }).slice(0, d.key === "pop" ? 4 : 3);
        items.forEach(function (c) { seen[c.id] = 1; });
        if (!items.length) return "";
        return '<h2 class="a-label"><span>' + esc(d.t) + '</span><a href="' + href(d.all) + '">' + esc(d.more || L("全部", "All")) + "</a></h2>" +
          '<div class="a-card a-list">' + items.map(function (c) {
            if (d.key === "dl") {
              var nd = nextDeadline(c), n = nd ? daysTo(nd.ms) : null;
              return confRow(c, n !== null ? '<span class="a-pill ' + (n <= 7 ? "warn" : "") + '">' + esc(L(n + " 天", n === 1 ? "1 day" : n + " days")) + "</span>" : CHEV,
                cityOf(c) + " · " + (nd ? CN.dl.label(nd.d.type) : CN.fmtRange(c)));
            }
            var going = c.stats && c.stats.going;
            return confRow(c, CHEV, cityOf(c) + " · " + CN.fmtRange(c) + (going ? " · " + L(going + " 人参加", going + " going") : ""));
          }).join("") + "</div>";
      }).join("") || '<div class="a-empty"><p>' + esc(L("该领域暂无会议。", "No conferences in this field yet.")) + "</p></div>";
    });
  }

  function results(view, p, href) {
    var page = 1, items = [];
    var countries = CN.data.countries, codes = Object.keys(countries).sort(function (a, b) { return CN.name(countries[a]).localeCompare(CN.name(countries[b])); });
    function sel(name, cur, opts) {
      var label = (opts.filter(function (o) { return o[0] === cur; })[0] || opts[0])[1];
      return '<label class="a-select' + (cur && cur !== opts[0][0] ? " on" : "") + '"><span>' + esc(label) + ' ▾</span><select data-f="' + name + '">' +
        opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>";
    }
    var filters =
      sel("status", p.status, [["active", L("所有时间", "Any time")], ["week", L("本周", "This week")], ["upcoming", L("即将召开", "Upcoming")], ["live", L("正在召开", "Happening now")], ["past", L("已结束", "Past")]]) +
      sel("country", p.country, [["", L("所有地区", "Anywhere")]].concat(codes.map(function (k) { return [k, CN.name(countries[k])]; }))) +
      sel("rank", p.rank, [["", L("所有等级", "Any rank")], ["ccf:A", "CCF A"], ["ccf:B", "CCF B"], ["ccf:C", "CCF C"], ["core:A*", "CORE A*"], ["core:A", "CORE A"], ["core:B", "CORE B"]]) +
      sel("open", p.open ? "1" : "", [["", L("截止不限", "Any deadline")], ["1", L("还能投稿", "Open for papers")]]);
    var sorts = [["date", L("最近召开", "Soonest")], ["deadline", L("截止最近", "Next deadline")], ["popular", L("最热门", "Most popular")], ["nearby", L("离我最近", "Nearest")]];
    $("#a-body").innerHTML = '<nav class="a-filters">' + filters + "</nav>" +
      '<div class="a-meta"><span id="a-total"></span>' + sel("sort", p.sort, sorts).replace("a-select", "a-select plain") + "</div>" +
      '<div class="a-card a-list" id="a-results"></div><div id="a-more"></div>';
    view.addEventListener("change", function (e) {
      var s = e.target.closest("select[data-f]"); if (!s) return;
      var o = {}; o[s.dataset.f] = s.value; location.hash = href(o);
    });
    function load() {
      var q = Object.assign({}, p, { page: page, loc: p.sort === "nearby" && CN.location ? CN.location() : "" });
      search(q).then(function (j) {
        if (!view.isConnected) return;
        items = items.concat(j.items);
        $("#a-total").textContent = L("共 " + j.total + " 场", j.total + (j.total === 1 ? " conference" : " conferences"));
        $("#a-results").innerHTML = items.length ? items.map(function (c) { return confRow(c, rankChip(c)); }).join("") :
          '<div class="a-empty"><p>' + esc(L("暂无符合条件的会议，请更换关键词或放宽筛选条件。", "No conferences match. Please try other keywords or fewer filters.")) + "</p></div>";
        $("#a-more").innerHTML = page < j.pages && !j.locked ? '<button type="button" class="btn ghost block" id="a-more-btn">' + esc(L("加载更多", "Load more")) + "</button>" :
          j.locked ? '<p class="muted small center">' + esc(L("请登录后查看全部结果。", "Please sign in to view all results.")) + ' <a href="#/login">' + esc(L("登录", "Sign in")) + "</a></p>" : "";
        var mb = $("#a-more-btn"); if (mb) mb.addEventListener("click", function () { page++; load(); });
      }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    }
    load();
  }

  /* ============================================================ Me */
  var webUser = CN.views.user;
  CN.views.user = function (view, query, id) {
    if (!CN.me || String(CN.me.id) !== String(id) || query.get("view") === "public") { view.classList.add("a-profile"); return webUser(view, query, id); }
    var u = CN.me;
    view.innerHTML = '<div class="wrap a-page a-me">' +
      '<div class="a-me-top"><button type="button" class="a-icon" id="a-qr" aria-label="' + esc(L("我的二维码", "My QR code")) + '">' + svg("qr") + "</button></div>" +
      '<header class="a-me-head">' + CN.avatar(u, 68) + '<div class="a-grow"><h1>' + esc(u.name) + "</h1><small>" + esc(CN.userLine ? CN.userLine(u) : [u.title, u.institution].filter(Boolean).join(" · ")) + "</small>" +
        "<small>" + esc([u.city, CN.fieldName(u.field, u.sub)].filter(Boolean).join(" · ")) + "</small></div></header>" +
      '<div class="a-card a-stats" id="a-stats"><div><b>' + (u.metrics_verified || u.citations ? CN.num(u.citations) : "—") + "</b><small>" + esc(L("被引", "Citations")) + "</small></div>" +
        "<div><b>" + (u.h_index || "—") + "</b><small>h-index</small></div><div><b id=\"a-confs\">…</b><small>" + esc(L("参加的会议", "Conferences")) + "</small></div></div>" +
      '<nav class="a-tiles">' +
        tile(CN.onsite ? "#/card" : "#/friends", "card", L("我的名片", "My card")) + tile("#/friends", "people", L("好友", "Friends"), "a-friends-badge") +
        tile("#/tree/" + u.id, "tree", L("学术谱系", "Lineage")) + tile("#/record", "history", L("参会记录", "Record")) + "</nav>" +
      '<h2 class="a-label"><span>' + esc(L("资料", "Profile")) + "</span></h2>" +
      '<div class="a-card a-group">' +
        row("#/me", "edit", "#5b6b85", L("编辑资料", "Edit profile"), u.orcid ? L("已关联 ORCID", "ORCID linked") : "") +
        row("#/u/" + u.id + "?view=public", "globe", "#2c6cd0", L("别人看到的主页", "My public profile"), "") + "</div>" +
      '<h2 class="a-label"><span>' + esc(L("设置", "Settings")) + "</span></h2>" +
      '<div class="a-card a-group">' +
        row("#/me?section=email", "bell", "#c98300", L("通知与邮件", "Notifications and email"), "") +
        row("#/me?section=blocked", "lock", "#11905c", L("隐私与拉黑", "Privacy and blocking"), "") +
        '<button type="button" class="a-row" id="a-lang">' + gi("lang", "#6a5ba8") + '<span class="a-grow"><b>' + esc(L("语言", "Language")) + '</b></span><span class="a-val">' + esc(CN.lang === "zh" ? "中文" : "English") + "</span>" + CHEV + "</button>" +
        row("#/support", "help", "#5b6b85", L("帮助与支持", "Help and support"), "") +
        row("#/feedback", "edit", "#c0570b", L("意见反馈", "Send feedback"), "") +
        row("#/about", "globe", "#1c4f9c", L("关于 Confeine", "About Confeine"), "") + "</div>" +
      '<div class="a-card a-group a-signout"><button type="button" class="a-row" id="a-out"><span class="a-grow"><b>' + esc(L("退出登录", "Sign out")) + "</b></span></button></div>" +
      '<p class="a-fine"><a href="#/terms">' + esc(L("用户协议", "Terms")) + '</a> · <a href="#/privacy">' + esc(L("隐私政策", "Privacy policy")) + "</a></p></div>";
    $("#a-qr").addEventListener("click", function () { if (CN.onsite && CN.onsite.qrDialog) CN.onsite.qrDialog(); else location.hash = "#/friends"; });
    $("#a-lang").addEventListener("click", function () { var b = $("#lang"); if (b) b.click(); });
    $("#a-out").addEventListener("click", function () { var b = $("#logout"); if (b) b.click(); });
    var fb = $("#a-friends-badge"); if (fb && CN.pending.friends) { fb.textContent = CN.pending.friends; fb.hidden = false; }
    CN.api("GET", "/api/users/" + u.id).then(function (j) {
      var went = (j.attendance || []).filter(function (a) { return a.conf && a.status === "going"; }).length;
      var el = $("#a-confs"); if (el) el.textContent = went;
    }).catch(function () {});
  };
  function tile(href, icon, label, badgeId) {
    return '<a class="a-tile" href="' + href + '">' + svg(icon) + "<span>" + esc(label) + "</span>" + (badgeId ? '<b class="badge" id="' + badgeId + '" hidden></b>' : "") + "</a>";
  }
  function gi(icon, bg) { return '<span class="a-gi" style="background:' + bg + '">' + svg(icon) + "</span>"; }
  function row(href, icon, bg, label, val) {
    return '<a class="a-row" href="' + href + '">' + gi(icon, bg) + '<span class="a-grow"><b>' + esc(label) + "</b></span>" + (val ? '<span class="a-val">' + esc(val) + "</span>" : "") + CHEV + "</a>";
  }

  // Settings (the website's form) opens at the part a Me row points to.
  var webMe = CN.views.me;
  CN.views.me = function (view, query) {
    webMe(view, query);
    CN.appBar(L("编辑资料", "Edit profile"));
    var sec = query.get("section"), re = sec === "email" ? /邮件提醒|Email reminders/ : null;
    var el = sec === "blocked" ? $("#blocked-list") : null;
    if (re) Array.prototype.forEach.call(view.querySelectorAll("h2"), function (h) { if (!el && re.test(h.textContent)) el = h; });
    if (el) { CN.appBar(sec === "email" ? L("通知与邮件", "Notifications and email") : L("隐私与拉黑", "Privacy and blocking")); setTimeout(function () { el.scrollIntoView({ block: "start" }); }, 60); }
  };

  /* ============================================================ Conference record */
  CN.views.record = function (view) {
    if (!CN.me) { location.hash = "#/login"; return; }
    CN.appBar(L("参会记录", "Conference record"));
    view.innerHTML = '<div class="wrap a-page"><div class="boot small"><span class="boot-sun"></span></div></div>';
    CN.api("GET", "/api/users/" + CN.me.id).then(function (j) {
      var went = CN.remember((j.attendance || []).filter(function (a) { return a.conf && a.status === "going"; }).map(function (a) { return a.conf; }))
        .filter(function (c) { return c._status === "past"; }).sort(function (a, b) { return b.start.localeCompare(a.start); });
      var countries = {}; went.forEach(function (c) { if (c.country) countries[c.country] = 1; });
      var photos = (j.photos || []).length;
      var byYear = {}; went.forEach(function (c) { (byYear[c.start.slice(0, 4)] = byYear[c.start.slice(0, 4)] || []).push(c); });
      view.querySelector(".a-page").innerHTML =
        '<div class="a-card a-stats"><div><b>' + went.length + "</b><small>" + esc(L("参加过", "Attended")) + "</small></div><div><b>" + Object.keys(countries).length + "</b><small>" + esc(L("国家和地区", "Countries")) + "</small></div><div><b>" + photos + "</b><small>" + esc(L("合照", "Photos")) + "</small></div></div>" +
        (went.length ? Object.keys(byYear).sort().reverse().map(function (y) {
          return '<h2 class="a-label"><span>' + esc(y) + '</span></h2><div class="a-card a-list">' + byYear[y].map(function (c) { return confRow(c, CHEV, cityOf(c) + " · " + CN.fmtRange(c)); }).join("") + "</div>";
        }).join("") : '<div class="a-empty"><p>' + esc(L("会议结束后，您“报名参加”的会议将显示在此处，成为您的参会履历。", "After a conference ends, the conferences you marked \u201cI will attend\u201d appear here as your record.")) + "</p></div>") +
        '<p class="a-fine">' + esc(L("此记录也将显示在您的主页上。", "This record also appears on your profile.")) + "</p>";
    });
  };

  /* ============================================================ Inbox: Chats and Activity */
  var webMessages = CN.views.messages;
  CN.views.messages = function (view, query, room) {
    webMessages(view, query, room);
    if (room || !CN.me) return;
    var box = view.querySelector(".inbox");
    if (!box) return;
    var seg = query.get("seg") === "activity" ? "activity" : "chats";
    var head = document.createElement("header");
    head.className = "a-head";
    head.innerHTML = "<div><h1>" + esc(L("消息", "Inbox")) + '</h1></div><a class="a-icon" href="#/friends" aria-label="' + esc(L("好友", "Friends")) + '">' + svg("people") + "</a>";
    var tabs = document.createElement("div");
    tabs.className = "a-seg";
    function count() { return (CN.pending.tags || 0) + (CN.pending.friends || 0) + (CN.pending.invites || 0) + (CN.pending.deadlines || 0) + (CN.pending.forum || 0) + (CN.pending.meetings || 0) + (CN.pending.collab || 0) + (CN.pending.consult || 0); }
    function draw() {
      var n = count();
      tabs.innerHTML = '<button type="button" data-seg="chats" class="' + (seg === "chats" ? "on" : "") + '">' + esc(L("聊天", "Chats")) + "</button>" +
        '<button type="button" data-seg="activity" class="' + (seg === "activity" ? "on" : "") + '">' + esc(L("动态", "Activity")) + (n ? " · " + n : "") + "</button>";
      box.dataset.seg = seg;
    }
    draw();
    var list = box.querySelector(".inbox-list");
    list.insertBefore(tabs, list.firstChild);
    list.insertBefore(head, list.firstChild);
    tabs.addEventListener("click", function (e) {
      var b = e.target.closest("[data-seg]"); if (!b) return;
      seg = b.dataset.seg; draw();
      history.replaceState(null, "", "#/messages" + (seg === "activity" ? "?seg=activity" : ""));
    });
    // The empty state when Activity has nothing.
    var tr = box.querySelector("#tag-requests");
    if (tr) {
      var empty = document.createElement("p");
      empty.className = "a-empty a-activity-empty";
      empty.textContent = L("暂无待处理事项。好友请求、邀请、照片标记和提醒将显示在此处。", "Nothing requires your attention. Friend requests, invitations, photo tags and reminders appear here.");
      tr.parentNode.insertBefore(empty, tr.nextSibling);
      new MutationObserver(function () { draw(); }).observe(tr, { childList: true, subtree: true });
    }
  };

  /* ============================================================ Friends: QR first, no intro */
  var webFriends = CN.views.friends;
  CN.views.friends = function (view, query, arg) {
    webFriends(view, query, arg);
    if (!CN.me) return;
    view.classList.add("a-friends");
    CN.appBar(L("好友", "Friends"));
    var head = view.querySelector(".page-head");
    if (!head) return;
    var qr = head.querySelector("#my-qr");
    if (qr) qr.textContent = L("我的二维码 · 扫码加好友", "My QR code \u00b7 scan to add");
  };
})();
