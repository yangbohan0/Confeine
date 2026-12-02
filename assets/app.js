/* Confeine app: boot, navigation, router. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  CN.refreshStats = function () {
    return CN.api("GET", "/api/stats").then(function (s) { CN.stats = s; }).catch(function () {});
  };
  function setBlocked(list) { CN.blocked = {}; (list || []).forEach(function (u) { CN.blocked[u.id] = true; }); CN.blockedList = list || []; }
  CN.setBlocked = setBlocked;
  CN.refreshUnread = function () {
    if (!CN.me) return Promise.resolve();
    return CN.api("GET", "/api/me").then(function (j) { CN.unread = j.unread || 0; CN.pending = j.pending || CN.pending; CN.myAttendance = j.attendance || {}; setBlocked(j.blocked); renderBadge(); }).catch(function () {});
  };
  // In the mobile apps the main sections sit in a bottom tab bar, as in other phone apps.
  // App tabs: Today (adapts to before / during / after each conference), Deadlines, Explore (the conference
  // wall), Inbox and Me. The website keeps its top navigation.
  var TAB_ICONS = {
    today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    deadlines: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>',
    home: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    messages: '<path d="M4 5.5h16v10H9l-4.5 3.5V15.5H4z"/>',
    me: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.8 3.6-5.8 7-5.8s6.2 2 7 5.8"/>',
    conferences: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
    scholars: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.5" cy="8" r="2.6"/><path d="M16 13.2c2.4 0 4 1.5 4.5 4.3"/>',
  };
  // Phone-sized browsers (not the app) get their own bottom bar: Conferences, Deadlines, Scholars, Messages, Me.
  var phoneMq = window.matchMedia ? window.matchMedia("(max-width: 640px)") : null;
  CN.phoneWeb = function () { return !CN.APP && !!(phoneMq && phoneMq.matches); };
  var WEB_TAB_OF = { home: "conferences", conf: "conferences", discuss: "conferences", topic: "conferences", rank: "scholars", deadlines: "deadlines",
    scholars: "scholars", tree: "scholars", suggest: "scholars", messages: "messages", friends: "me", card: "me", me: "me", login: "me", register: "me", welcome: "me", about: "me", feedback: "me" };
  // Which tab a page belongs to.
  var TAB_OF = { today: "today", deadlines: "deadlines", home: "home", conf: "home", scholars: "home", rank: "home", discuss: "home", topic: "home",
    messages: "messages", friends: "me", card: "me", me: "me", tree: "me", suggest: "me", record: "me", login: "me", register: "me", welcome: "me", about: "me", feedback: "me", support: "me" };
  function renderTabbar(current) {
    document.body.classList.add("in-app");
    var bar = $("#tabbar");
    if (!bar) { bar = document.createElement("nav"); bar.id = "tabbar"; bar.className = "tabbar"; document.body.appendChild(bar); }
    var meHref = CN.me ? "#/u/" + CN.me.id : "#/login";
    var tabs = [["today", "#/today", L("今天", "Today")], ["deadlines", "#/deadlines", L("截止", "Deadlines")], ["home", "#/", L("发现", "Explore")],
      ["messages", CN.me ? "#/messages" : "#/login", L("消息", "Inbox")], ["me", meHref, CN.me ? L("我", "Me") : L("登录", "Sign in")]];
    var on = current === "user" ? (CN.me && location.hash === "#/u/" + CN.me.id ? "me" : "home") : TAB_OF[current] || "";
    bar.innerHTML = tabs.map(function (t) {
      return '<a href="' + t[1] + '" class="' + (on === t[0] ? "on" : "") + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + TAB_ICONS[t[0]] + "</svg><span>" + esc(t[2]) + "</span>" +
        (t[0] === "messages" ? '<b class="badge" id="tab-unread" hidden></b>' : t[0] === "deadlines" ? '<b class="badge" id="tab-deadlines" hidden></b>' : "") + "</a>";
    }).join("");
  }

  function renderWebTabbar(current) {
    var bar = $("#tabbar");
    if (!bar) { bar = document.createElement("nav"); bar.id = "tabbar"; bar.className = "tabbar web"; document.body.appendChild(bar); }
    var tabs = [["conferences", "#/", L("会议", "Conferences")], ["deadlines", "#/deadlines", L("截稿", "Deadlines")], ["scholars", "#/scholars", L("学者", "Scholars")],
      ["messages", CN.me ? "#/messages" : "#/login", L("消息", "Inbox")], ["me", CN.me ? "#/me" : "#/login", CN.me ? L("我", "Me") : L("登录", "Sign in")]];
    var on = current === "user" ? (CN.me && location.hash.indexOf("#/u/" + CN.me.id) === 0 ? "me" : "scholars") : WEB_TAB_OF[current] || "";
    bar.innerHTML = tabs.map(function (t) {
      return '<a href="' + t[1] + '" class="' + (on === t[0] ? "on" : "") + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + TAB_ICONS[t[0]] + "</svg><span>" + esc(t[2]) + "</span>" +
        (t[0] === "messages" ? '<b class="badge" id="tab-unread" hidden></b>' : t[0] === "deadlines" ? '<b class="badge" id="tab-deadlines" hidden></b>' : "") + "</a>";
    }).join("");
  }
  if (phoneMq && !CN.APP) {
    var syncPhone = function () { document.body.classList.toggle("m-web", phoneMq.matches); };
    syncPhone();
    if (phoneMq.addEventListener) phoneMq.addEventListener("change", function () { syncPhone(); CN.renderNav(); });
  }

  // Unread messages plus photo tags waiting for an answer.
  function renderBadge() {
    var n = (CN.unread || 0) + CN.pendingTotal(), txt = n > 99 ? "99+" : n;
    var b = $("#nav-unread");
    if (b) { b.textContent = txt; b.hidden = !n; }
    // In the app, deadline reminders sit on the Deadlines tab instead of the Inbox.
    var dl = (CN.pending && CN.pending.deadlines) || 0, inbox = n - dl;
    var t = $("#tab-unread");
    if (t) { t.textContent = inbox > 99 ? "99+" : inbox; t.hidden = !inbox; }
    var d = $("#tab-deadlines");
    if (d) { d.textContent = dl > 99 ? "99+" : dl; d.hidden = !dl; }
  }
  CN.renderBadge = renderBadge;

  // Short label beside the globe: "EN", "中文", "繁中", "DE", "日本語"…
  function langShort() {
    var x = CN.langInfo();
    return { zh: "中文", "zh-Hant": "繁中", ja: "日本語", ko: "한국어", ar: "عربي", th: "ไทย", ru: "РУ" }[x.code] || x.code.toUpperCase();
  }
  // After a new language is chosen: tell the server (emails use English or Chinese) and redraw everything.
  CN.langChanged = function () {
    if (CN.me && CN.me.lang !== CN.lang) { CN.me.lang = CN.lang; CN.api("PUT", "/api/me/lang", { lang: CN.lang }).catch(function () {}); }
    CN.prepare(); route(); renderFoot();
  };

  CN.renderNav = function () {
    var r = currentRoute().name;
    function link(href, name, label, extra) { return '<a href="' + href + '" class="' + (r === name ? "on" : "") + '">' + esc(label) + (extra || "") + "</a>"; }
    $("#nav").innerHTML =
      '<div class="wrap nav-row"><a class="brand" href="#/" aria-label="Confeine">' + CN.brandMark + CN.brandWord + '</a>' +
      '<nav class="nav-links">' + link("#/", "home", L("会议", "Conferences")) + link("#/deadlines", "deadlines", L("截稿日历", "Deadlines")) + link("#/scholars", "scholars", L("学者", "Scholars")) +
      link("#/rank", "rank", L("排行榜", "Leaderboard")) +
      (CN.me ? link("#/messages", "messages", L("消息", "Messages"), '<span class="badge" id="nav-unread" hidden></span>') : "") +
      "</nav>" +
      '<div class="nav-right"><button type="button" class="lang" id="lang" aria-haspopup="dialog" aria-label="' + esc(L("语言", "Language") + (CN.ui !== "en" ? " / Language" : "")) + '" title="' + esc(CN.langInfo().name) + '">' + CN.globe + '<span class="lang-cur">' + esc(langShort()) + "</span></button>" +
      (CN.me ? '<a class="me-link" href="#/u/' + CN.me.id + '" title="' + esc(L("我的主页", "My profile")) + '">' + CN.avatar(CN.me, 34) + "</a>" +
        '<button type="button" class="linkbtn small" id="logout">' + esc(L("退出", "Sign out")) + "</button>" :
        '<a class="btn ghost small" href="#/login">' + esc(L("登录", "Sign in")) + '</a><a class="btn sun small" href="#/register">' + esc(L("注册", "Register")) + "</a>") +
      "</div></div>";
    document.body.classList.toggle("is-guest", !CN.me); // members-only actions look locked (CN.gate)
    if (CN.APP) renderTabbar(r); else renderWebTabbar(r);
    if (CN.afterNav) CN.afterNav(); // the app's top bar (assets/appviews.js)
    renderBadge();
    $("#lang").addEventListener("click", function () { CN.openLangPicker(CN.langChanged); });
    var lo = $("#logout");
    if (lo) lo.addEventListener("click", function () {
      (CN.mobile ? CN.mobile.signOut() : Promise.resolve()).then(function () { return CN.api("POST", "/api/logout"); }).then(function () {
        if (CN.APP) CN.setToken(null);
        CN.me = null; CN.unread = 0; CN.pending = { tags: 0, friends: 0, invites: 0, deadlines: 0, forum: 0, meetings: 0, collab: 0, consult: 0 }; CN.myAttendance = {}; CN.watchRooms([]); location.hash = CN.APP ? "#/today" : "#/"; route();
      });
    });
  };

  function renderFoot() {
    var gen = CN.data && CN.data.generated ? CN.data.generated.slice(0, 10) : "";
    $("#foot").innerHTML = '<div class="wrap foot-row"><p><b>Confeine</b> · ' + esc(L("连接全球学术会议与参会学者。查询会议、结识同行、结伴出行。", "Academic conferences and the scholars attending them. Find conferences, meet colleagues and travel together.")) + "</p>" +
      "<p>" + esc(L("会议数据：", "Conference data: ")) + '<a href="https://github.com/ccfddl/ccf-deadlines" target="_blank" rel="noopener">CCF Deadlines</a> (MIT), <a href="https://inspirehep.net/conferences" target="_blank" rel="noopener">INSPIRE-HEP</a> (CC0)' +
      esc((gen ? L("，每周更新，最近 {date}", ", updated weekly, last {date}", { date: gen }) : L("，每周更新", ", updated weekly"))) + " · " + esc(L("学术指标：", "Metrics: ")) +
      '<a href="https://openalex.org" target="_blank" rel="noopener">OpenAlex</a> · <a href="#/organizers">' + esc(L("主办方登记会议", "For organizers")) + '</a>' + (CN.feature("enterprise") ? ' · <a href="#/industry">' + esc(L("企业与机构合作", "For industry")) + '</a> · <a href="#/consulting">' + esc(L("学者付费咨询", "Paid consultations")) + "</a>" : "") + "</p>" +
      // Real addresses (server/seo.js), so search engines can follow them from any page.
      (CN.APP ? "" : '<p><a href="/conferences">' + esc(L("全部会议", "All conferences")) + '</a> · <a href="/deadlines">' + esc(L("投稿截止日期", "Submission deadlines")) + "</a></p>") +
      '<p><a href="#/about">' + esc(L("关于我们", "About")) + '</a> · <a href="#/feedback">' + esc(L("意见反馈", "Send feedback")) + '</a> · <a href="#/support">' + esc(L("帮助与支持", "Help and support")) + '</a> · <a href="#/terms">' + esc(L("用户协议", "Terms of Use")) + '</a> · <a href="#/privacy">' + esc(L("隐私政策", "Privacy Policy")) + "</a></p></div>";
  }

  var ENTERPRISE_PAGES = { collab: 1, org: 1, industry: 1, expert: 1, consulting: 1, consults: 1 };
  function currentRoute() {
    var h = location.hash.replace(/^#/, "") || CN.pathRoute() || "/";
    var qi = h.indexOf("?"), path = qi >= 0 ? h.slice(0, qi) : h, qs = qi >= 0 ? h.slice(qi + 1) : "";
    path = path.split("#")[0];
    var query = new URLSearchParams(qs.split("#")[0]);
    var parts = path.split("/").filter(Boolean).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    var name = parts[0] || "home", arg = parts.slice(1).join("/");
    var map = { home: "home", c: "conf", scholars: "scholars", rank: "rank", u: "user", me: "me", messages: "messages", login: "login", register: "register", forgot: "forgot", reset: "reset", submit: "submit", organizers: "organizers", terms: "terms", privacy: "privacy", support: "support", about: "about", feedback: "feedback", friends: "friends", join: "join", tree: "tree", suggest: "suggest", deadlines: "deadlines", discuss: "discuss", topic: "topic", card: "card", today: "today", record: "record", welcome: "welcome", records: "records", collab: "collab", org: "org", industry: "industry", expert: "expert", consulting: "consulting", consults: "consults" };
    var n = map[name] || "missing";
    if (ENTERPRISE_PAGES[n] && !CN.feature("enterprise")) n = "missing"; // not open yet: same page as any unknown address
    return { name: n, arg: arg, query: query, path: path };
  }

  var lastPath = null, lastHref = null, firstRoute = true;
  // The page title from index.html; pages opened at a real address (server/seo.js) keep the title it gave them.
  var cnRoute = document.querySelector('meta[name="cn-route"]');
  var DEFAULT_TITLE = (cnRoute && cnRoute.getAttribute("data-title")) || document.title;
  function route() {
    // Moving on from a real address (/conferences/<id>) to a hash route: show the usual /#/… address.
    if (!CN.APP && location.hash.length > 1 && location.pathname !== "/") history.replaceState(history.state, "", "/" + location.hash);
    lastHref = location.href;
    if (!firstRoute || (location.pathname === "/" && location.hash.length > 1)) document.title = DEFAULT_TITLE;
    firstRoute = false;
    var r = currentRoute();
    CN.cleanup.splice(0).forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    if (CN.me) CN.watchRooms([]);
    CN.renderNav();
    var view = document.createElement("main");
    view.id = "view";
    $("#view").replaceWith(view);
    CN.prepare();
    var fn = CN.views[r.name];
    if (fn) fn(view, r.query, r.arg);
    else view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("页面不存在", "Page not found")) + '</h3><div class="row-actions"><a class="btn" href="#/">' + esc(L("返回会议列表", "Back to conferences")) + "</a></div></div></div>";
    if (lastPath !== r.path || r.name !== "home") window.scrollTo(0, 0);
    if (lastPath !== (r.name === "home" ? "home" : r.path)) CN.track("view", { page: r.name });
    lastPath = r.name === "home" ? "home" : r.path;
  }

  // New messages for you anywhere on the site: badge + toast.
  CN.onMessage(function (m) {
    if (!CN.me || !m.user || m.user.id === CN.me.id || m.room.indexOf("conf:") === 0 || CN.blocked[m.user.id]) return;
    var r = currentRoute();
    if (r.name === "messages" && r.arg === m.room) return;
    CN.unread++; renderBadge();
    CN.toast(L("{name}：", "{name}: ", { name: m.user.name }) + m.body.slice(0, 60));
  });

  CN.boot = function () {
    return Promise.all([
      CN.api("GET", "/api/me").catch(function () { return {}; }),
      CN.api("GET", "/api/stats").catch(function () { return { conferences: {}, scholars: 0 }; }),
      CN.api("GET", "/api/config").catch(function () { return {}; }),
    ]).then(function (r) {
      CN.me = r[0].user || null; CN.unread = r[0].unread || 0; CN.pending = r[0].pending || CN.pending; CN.myAttendance = r[0].attendance || {}; setBlocked(r[0].blocked);
      CN.stats = r[1]; CN.config = Object.assign(CN.config, r[2]);
      if (CN.me) CN.watchRooms([]);
      // Emails follow the language the site was last used in.
      if (CN.me && CN.me.lang !== CN.lang) { CN.me.lang = CN.lang; CN.api("PUT", "/api/me/lang", { lang: CN.lang }).catch(function () {}); }
    });
  };

  CN.loadToken().then(function () { return Promise.all([CN.boot(), CN.loadLang(CN.ui)]); }).then(function () { return CN.reloadData(); }).then(function () {
    if (CN.mobile) CN.mobile.start();
    if (!CN.data) throw new Error("no data");
    // The app opens on Today; the website on the conference wall.
    if (CN.APP && (!location.hash || location.hash === "#/" || location.hash === "#")) history.replaceState(null, "", "#/today");
    CN.prepare(); renderFoot(); route();
    // Hash links fire both events; the back button between /conferences/<id> and /#/… may fire only popstate.
    var onNav = function () { if (location.href !== lastHref) route(); };
    window.addEventListener("hashchange", onNav);
    window.addEventListener("popstate", onNav);
    setInterval(function () { var t = CN.today; CN.prepare(); if (t !== CN.today) route(); }, 60000);
  }).catch(function () {
    $("#view").innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("加载失败，请刷新页面后重试。", "Unable to load. Please refresh the page and try again.")) + "</h3></div></div>";
  });
})();
