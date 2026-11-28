/* Boot for the data center (admin.html): sign-in, then the admin console. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  function nav() {
    $("#nav").innerHTML = '<div class="wrap nav-row"><span class="brand"><svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="var(--blue)" stroke-width="2.2" stroke-linejoin="round">' +
      '<path d="M11 10 17.06 13.5 17.06 20.5 11 24 4.94 20.5 4.94 13.5Z"/><path d="M17.06 13.5 23.72 11.34 27.83 17 23.72 22.66 17.06 20.5"/></g>' +
      '<circle cx="11" cy="10" r="3.1" fill="var(--sun)"/><circle cx="27.83" cy="17" r="2.3" fill="var(--sun)"/></svg><span class="brand-name">Confeine</span>' +
      '<span class="console-tag">' + esc(L("数据中心", "Data center")) + "</span></span>" +
      '<div class="nav-right"><a class="linkbtn small" href="/" target="_blank" rel="noopener">' + esc(L("打开网站 ↗", "Open the site ↗")) + "</a>" +
      '<button type="button" class="lang" id="lang">' + (CN.lang === "zh" ? "EN" : "中文") + "</button>" +
      (CN.me ? '<span class="small muted">' + esc(CN.me.email) + '</span><button type="button" class="linkbtn small" id="logout">' + esc(L("退出", "Sign out")) + "</button>" : "") + "</div></div>";
    $("#lang").onclick = function () { CN.lang = CN.lang === "zh" ? "en" : "zh"; CN.store("confeine.lang", CN.lang); route(); };
    var lo = $("#logout");
    if (lo) lo.onclick = function () { CN.api("POST", "/api/logout").then(function () { CN.me = null; route(); }); };
  }

  function login(view, msg) {
    view.innerHTML = '<section class="auth"><div class="auth-card"><h1>' + esc(L("数据中心登录", "Data center sign-in")) + '</h1><p class="muted">' +
      esc(msg || L("仅限管理员。", "Admins only.")) + '</p><form id="lf" class="auth-form"><label class="f"><span>' + esc(L("邮箱", "Email")) +
      '</span><input name="email" type="email" required autocomplete="username"></label><label class="f"><span>' + esc(L("密码", "Password")) +
      '</span><input name="password" type="password" required autocomplete="current-password"></label><button class="btn block" type="submit">' + esc(L("登录", "Sign in")) + "</button></form></div></section>";
    $("#lf").onsubmit = function (e) {
      e.preventDefault();
      CN.api("POST", "/api/login", { email: e.target.email.value, password: e.target.password.value })
        .then(function (j) { CN.me = j.user; route(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    };
  }

  function route() {
    document.documentElement.lang = CN.lang === "zh" ? "zh-CN" : "en";
    nav();
    var view = document.createElement("main");
    view.id = "view";
    $("#view").replaceWith(view);
    if (!CN.me) return login(view);
    if (!CN.me.is_admin) return login(view, L("这个账号没有管理员权限，请换一个账号登录。", "This account is not an admin. Sign in with an admin account."));
    var h = location.hash.replace(/^#\/?/, ""), qi = h.indexOf("?");
    CN.prepare();
    CN.views.admin(view, new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : ""));
    window.scrollTo(0, 0);
  }

  Promise.all([
    CN.api("GET", "/api/me").catch(function () { return {}; }),
    fetch("/data/conferences.json").then(function (r) { return r.json(); }),
    CN.api("GET", "/api/config").catch(function () { return {}; }),
  ]).then(function (r) {
    CN.me = r[0].user || null;
    CN.data = r[1]; CN.confs = r[1].conferences; CN.byId = {};
    CN.confs.forEach(function (c) { CN.byId[c.id] = c; });
    CN.config = Object.assign(CN.config, r[2]);
    route();
    window.addEventListener("hashchange", route);
  }).catch(function () {
    $("#view").innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("加载失败，请刷新页面重试。", "Couldn't load. Refresh the page to try again.")) + "</h3></div></div>";
  });
})();
