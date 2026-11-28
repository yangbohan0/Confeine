/* Confeine app: boot, navigation, router. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  CN.refreshStats = function () {
    return CN.api("GET", "/api/stats").then(function (s) { CN.stats = s; }).catch(function () {});
  };
  CN.refreshUnread = function () {
    if (!CN.me) return Promise.resolve();
    return CN.api("GET", "/api/me").then(function (j) { CN.unread = j.unread || 0; CN.myAttendance = j.attendance || {}; renderBadge(); }).catch(function () {});
  };
  function renderBadge() {
    var b = $("#nav-unread");
    if (b) { b.textContent = CN.unread > 99 ? "99+" : CN.unread; b.hidden = !CN.unread; }
  }

  CN.renderNav = function () {
    var r = currentRoute().name;
    function link(href, name, label, extra) { return '<a href="' + href + '" class="' + (r === name ? "on" : "") + '">' + esc(label) + (extra || "") + "</a>"; }
    $("#nav").innerHTML =
      '<div class="wrap nav-row"><a class="brand" href="#/"><svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="var(--blue)" stroke-width="2.2" stroke-linejoin="round">' +
      '<path d="M11 10 17.06 13.5 17.06 20.5 11 24 4.94 20.5 4.94 13.5Z"/><path d="M17.06 13.5 23.72 11.34 27.83 17 23.72 22.66 17.06 20.5"/></g>' +
      '<circle cx="11" cy="10" r="3.1" fill="var(--sun)"/><circle cx="27.83" cy="17" r="2.3" fill="var(--sun)"/></svg>' +
      '<span class="brand-name">Confeine</span></a>' +
      '<nav class="nav-links">' + link("#/", "home", L("会议", "Conferences")) + link("#/scholars", "scholars", L("学者", "Scholars")) +
      link("#/rank", "rank", L("排行榜", "Leaderboard")) +
      (CN.me ? link("#/messages", "messages", L("消息", "Messages"), '<span class="badge" id="nav-unread" hidden></span>') : "") +
      (CN.me && CN.me.is_admin ? link("#/admin", "admin", L("数据中心", "Data center")) : "") + "</nav>" +
      '<div class="nav-right"><button type="button" class="lang" id="lang">' + (CN.lang === "zh" ? "EN" : "中文") + "</button>" +
      (CN.me ? '<a class="me-link" href="#/u/' + CN.me.id + '" title="' + esc(L("我的主页", "My profile")) + '">' + CN.avatar(CN.me, 34) + "</a>" +
        '<button type="button" class="linkbtn small" id="logout">' + esc(L("退出", "Sign out")) + "</button>" :
        '<a class="btn ghost small" href="#/login">' + esc(L("登录", "Sign in")) + '</a><a class="btn sun small" href="#/register">' + esc(L("注册", "Join")) + "</a>") +
      "</div></div>";
    renderBadge();
    $("#lang").addEventListener("click", function () {
      CN.lang = CN.lang === "zh" ? "en" : "zh"; CN.store("confeine.lang", CN.lang);
      document.documentElement.lang = CN.lang === "zh" ? "zh-CN" : "en";
      CN.prepare(); route(); renderFoot();
    });
    var lo = $("#logout");
    if (lo) lo.addEventListener("click", function () {
      CN.api("POST", "/api/logout").then(function () { CN.me = null; CN.unread = 0; CN.myAttendance = {}; CN.watchRooms([]); location.hash = "#/"; route(); });
    });
  };

  function renderFoot() {
    var gen = CN.data && CN.data.generated ? CN.data.generated.slice(0, 10) : "";
    $("#foot").innerHTML = '<div class="wrap foot-row"><p><b>Confeine</b> · ' + esc(L("每天一剂学术连接。查会议、找同行、结伴出发。", "Your daily dose of academic connection. Find conferences, meet peers, travel together.")) + "</p>" +
      "<p>" + esc(L("会议数据：", "Conference data: ")) + '<a href="https://github.com/ccfddl/ccf-deadlines" target="_blank" rel="noopener">CCF Deadlines</a> (MIT)' +
      esc(L("，每周更新" + (gen ? "，最近 " + gen : ""), ", updated weekly" + (gen ? ", last " + gen : ""))) + " · " + esc(L("学术指标：", "Metrics: ")) +
      '<a href="https://openalex.org" target="_blank" rel="noopener">OpenAlex</a> · <a href="' + CN.SUBMIT_URL + '">' + esc(L("提交会议", "Submit a conference")) + "</a></p></div>";
  }

  function currentRoute() {
    var h = location.hash.replace(/^#/, "") || "/";
    var qi = h.indexOf("?"), path = qi >= 0 ? h.slice(0, qi) : h, qs = qi >= 0 ? h.slice(qi + 1) : "";
    path = path.split("#")[0];
    var query = new URLSearchParams(qs.split("#")[0]);
    var parts = path.split("/").filter(Boolean).map(function (p) { try { return decodeURIComponent(p); } catch (e) { return p; } });
    var name = parts[0] || "home", arg = parts.slice(1).join("/");
    var map = { home: "home", c: "conf", scholars: "scholars", rank: "rank", u: "user", me: "me", messages: "messages", login: "login", register: "register", submit: "submit", admin: "admin" };
    return { name: map[name] || "missing", arg: arg, query: query, path: path };
  }

  var lastPath = null;
  function route() {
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
    else view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("页面不存在", "Page not found")) + '</h3><div class="row-actions"><a class="btn" href="#/">' + esc(L("回到会议墙", "Back to the wall")) + "</a></div></div></div>";
    if (lastPath !== r.path || r.name !== "home") window.scrollTo(0, 0);
    lastPath = r.name === "home" ? "home" : r.path;
  }

  // New messages for you anywhere on the site: badge + toast.
  CN.onMessage(function (m) {
    if (!CN.me || !m.user || m.user.id === CN.me.id || m.room.indexOf("conf:") === 0) return;
    var r = currentRoute();
    if (r.name === "messages" && r.arg === m.room) return;
    CN.unread++; renderBadge();
    CN.toast(L(m.user.name + "：", m.user.name + ": ") + m.body.slice(0, 60));
  });

  // Fetch the conference list again (after an admin change or a new submission).
  CN.reloadData = function () {
    return fetch("data/conferences.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      CN.data = d; CN.confs = d.conferences; CN.byId = {};
      CN.confs.forEach(function (c) { CN.byId[c.id] = c; });
      CN.prepare();
    }).catch(function () {});
  };

  CN.boot = function () {
    return Promise.all([
      CN.api("GET", "/api/me").catch(function () { return {}; }),
      CN.api("GET", "/api/stats").catch(function () { return { conferences: {}, scholars: 0 }; }),
      CN.api("GET", "/api/config").catch(function () { return {}; }),
    ]).then(function (r) {
      CN.me = r[0].user || null; CN.unread = r[0].unread || 0; CN.myAttendance = r[0].attendance || {};
      CN.stats = r[1]; CN.config = Object.assign(CN.config, r[2]);
      if (CN.me) CN.watchRooms([]);
    });
  };

  document.documentElement.lang = CN.lang === "zh" ? "zh-CN" : "en";
  Promise.all([
    fetch("data/conferences.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }),
    CN.boot(),
  ]).then(function (r) {
    CN.data = r[0]; CN.confs = r[0].conferences;
    CN.confs.forEach(function (c) { CN.byId[c.id] = c; });
    CN.prepare(); renderFoot(); route();
    window.addEventListener("hashchange", function () { route(); });
    setInterval(function () { var t = CN.today; CN.prepare(); if (t !== CN.today) route(); }, 60000);
  }).catch(function () {
    $("#view").innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("加载失败，请刷新页面重试。", "Couldn't load. Refresh the page to try again.")) + "</h3></div></div>";
  });
})();
