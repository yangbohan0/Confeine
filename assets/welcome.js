/* Welcome steps after sign-up (#/welcome, ?step=1..4).
 *   1. Research fields   subscribes to new conferences in those fields (PUT /api/me/cfp)
 *   2. Conferences       follow a few suggested conferences ("interested"), so Home and Deadlines have content
 *   3. Colleagues        advisor, lab-mates and scholars in the same fields; requests need their confirmation
 *   4. What Confeine does  a short tour of the main tools, before, during and after a conference, each a link
 * Every step can be skipped; "Skip for now" ends the steps (POST /api/me/onboarding).
 * The same page serves the website, phone browsers and the app (layout by CSS).
 */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;
  var MAX_FIELDS = 8;

  function finish(next) {
    return CN.api("POST", "/api/me/onboarding").catch(function () {}).then(function () {
      if (CN.me) CN.me.onboarding = false;
      location.hash = "#" + (next || "/");
    });
  }

  CN.views.welcome = function (view, query) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/welcome"); return; }
    var step = Math.min(4, Math.max(1, parseInt(query.get("step"), 10) || 1));
    var next = query.get("next") || "";
    if (next.charAt(0) !== "/" || next.indexOf("/welcome") === 0) next = "/";
    var steps = [L("研究方向", "Research fields"), L("关注会议", "Conferences"), L("同行", "Colleagues"), L("功能一览", "What you can do")];
    function go(n) {
      var p = new URLSearchParams(); p.set("step", n); if (next !== "/") p.set("next", next);
      location.hash = "#/welcome?" + p.toString();
    }
    var title = [
      [L("您的研究方向", "Your research fields"), L("请选择一个或多个方向。我们将据此推荐会议，并在这些方向有新会议发布时通知您。", "Select one or more fields. We will recommend conferences accordingly and let you know when new conferences in these fields are announced.")],
      [L("关注几场会议", "Follow a few conferences"), L("建议关注两至三场。关注的会议将显示在首页，其投稿截止日期将进入您的截稿日历。", "We suggest two or three. Conferences you follow appear on your home page, and their submission deadlines are added to your deadline calendar.")],
      [L("与同行建立联系", "Connect with colleagues"), L("找到您的导师、同门及研究方向相近的学者。所有好友请求与关系标注均需对方确认。", "Find your advisor, lab-mates and scholars in your field. Every friend request and relationship label requires the other person's confirmation.")],
      [L("Confeine 能为您做什么", "What you can do on Confeine"), L("从投稿到会后交流，参会的每个环节都可以在这里完成。点击任意一项即可开始使用。", "From submission to the discussion after the event, every stage of attending a conference can be handled here. Select any item to begin.")],
    ][step - 1];
    view.innerHTML = '<section class="welcome"><div class="sunrays" aria-hidden="true"></div><div class="wl-card">' +
      '<div class="wl-top"><ol class="wl-steps" aria-label="' + esc(L("步骤", "Steps")) + '">' + steps.map(function (s, i) {
        var n = i + 1;
        return '<li class="' + (n < step ? "done" : n === step ? "on" : "") + '"' + (n === step ? ' aria-current="step"' : "") + "><span>" + (n < step ? "✓" : n) + "</span><b>" + esc(s) + "</b></li>";
      }).join("") + '</ol><button type="button" class="linkbtn wl-later" data-wl-later="1">' + esc(L("稍后再说", "Skip for now")) + "</button></div>" +
      '<header class="wl-head"><p class="eyebrow">' + esc(L("第 {step} 步，共 4 步", "Step {step} of 4", { step: step })) + "</p><h1>" + esc(title[0]) + '</h1><p class="muted">' + esc(title[1]) + "</p></header>" +
      '<div class="wl-body" id="wl-body"><div class="boot small"><span class="boot-sun"></span></div></div>' +
      '<footer class="wl-foot">' + (step > 1 ? '<button type="button" class="btn ghost" data-wl-back="1">' + esc(L("上一步", "Back")) + "</button>" : "<span></span>") +
      '<span class="wl-note" id="wl-note"></span>' +
      '<span class="wl-actions">' + (step < 4 ? '<button type="button" class="linkbtn" data-wl-skip="1">' + esc(L("跳过此步", "Skip this step")) + "</button>" : "") +
      '<button type="button" class="btn sun" id="wl-next">' + esc(step < 4 ? L("继续", "Continue") : L("开始使用", "Get started")) + "</button></span></footer>" +
      "</div></section>";
    document.body.classList.add("wl-open");
    CN.cleanup.push(function () { document.body.classList.remove("wl-open"); });

    var save = [fieldsStep, confsStep, peopleStep, tourStep][step - 1](view);
    view.addEventListener("click", function (e) {
      if (e.target.closest("[data-wl-later]")) { finish(next); return; }
      var t = e.target.closest("[data-wl-go]");
      if (t) { e.preventDefault(); finish(t.dataset.wlGo); return; }
      if (e.target.closest("[data-wl-back]")) { go(step - 1); return; }
      if (e.target.closest("[data-wl-skip]")) { go(step + 1); return; }
      if (e.target.closest("#wl-next")) {
        var b = $("#wl-next"); b.disabled = true;
        Promise.resolve(save()).then(function () {
          if (step < 4) go(step + 1);
          else { CN.toast(L("设置完成。以下是为您推荐的会议。", "All set. Here are the conferences recommended for you.")); finish(next); }
        }).catch(function (err) { b.disabled = false; CN.toast(CN.errText(err), "bad"); });
      }
    });
  };

  /* ---------- 1. research fields ---------- */
  function fieldsStep(view) {
    var picked = {}; // field id -> { all: true } or { subs: { subId: true } }
    var counts = {};
    function list() {
      var out = [];
      CN.data.fields.forEach(function (f) {
        var p = picked[f.id]; if (!p) return;
        var subs = Object.keys(p.subs || {});
        if (subs.length) subs.forEach(function (s) { out.push({ field: f.id, sub: s }); });
        else out.push({ field: f.id, sub: "" });
      });
      return out;
    }
    function render() {
      var n = list().length;
      var tiles = CN.data.fields.map(function (f) {
        var on = !!picked[f.id], c = counts[f.id];
        return '<button type="button" class="wl-field' + (on ? " on" : "") + '" data-wl-field="' + esc(f.id) + '" aria-pressed="' + on + '"><b>' + esc(CN.name(f)) + "</b>" +
          (c ? "<small>" + esc(L("{c} 场即将召开", "{c} upcoming", { c: c })) + "</small>" : "<small>&nbsp;</small>") + '<i aria-hidden="true">' + (on ? "✓" : "+") + "</i></button>";
      }).join("");
      var narrow = CN.data.fields.filter(function (f) { return picked[f.id] && f.subs.length; }).map(function (f) {
        var p = picked[f.id], subs = p.subs || {}, any = Object.keys(subs).length;
        return '<div class="wl-subs"><p><b>' + esc(CN.name(f)) + '</b> <span class="muted small">' + esc(L("可选择细分方向", "Narrow it down if you wish")) + "</span></p><div class=\"wl-chips\">" +
          '<button type="button" class="wl-chip' + (!any ? " on" : "") + '" data-wl-sub="' + esc(f.id) + ':">' + esc(L("全部方向", "All areas")) + "</button>" +
          f.subs.map(function (s) {
            return '<button type="button" class="wl-chip' + (subs[s.id] ? " on" : "") + '" data-wl-sub="' + esc(f.id + ":" + s.id) + '">' + esc(CN.name(s)) + "</button>";
          }).join("") + "</div></div>";
      }).join("");
      $("#wl-body").innerHTML = orcidBox() + '<div class="wl-fields">' + tiles + "</div>" + narrow;
      $("#wl-note").textContent = n ? CN.Lp(n, "已选择 {n} 个方向", "{n} field selected", "{n} fields selected") : L("尚未选择", "None selected");
    }
    function total() { return list().length; }
    // No ORCID iD yet: one line to add it. It fills in empty profile details, imports publications and suggests fields.
    var orcidState = CN.me.orcid ? "has" : "";
    function orcidBox() {
      if (orcidState === "has") return "";
      if (orcidState === "done") return '<div class="wl-orcid ok"><b>' + esc(L("已关联 ORCID", "ORCID linked")) + "</b><span>" + esc(L("您的论文与引用数据正在导入，已根据您的发表记录预选研究方向，请核对。", "Your publications and citations are being imported. Fields have been preselected from your publication record; please review them.")) + "</span></div>";
      return '<form class="wl-orcid" id="wl-orcid"><div><b>' + esc(L("添加您的 ORCID", "Add your ORCID iD")) + "</b><span>" +
        esc(L("自动完善资料并导入论文与引用数据，用于学者主页、排行榜和同行推荐。", "Completes your profile and imports your publications and citations, for your profile, the leaderboard and colleague suggestions.")) + "</span></div>" +
        '<input name="orcid" placeholder="0000-0000-0000-0000" autocomplete="off" spellcheck="false" aria-label="ORCID iD"><button class="btn small" type="submit">' + esc(L("添加", "Add")) + "</button></form>";
    }
    view.addEventListener("submit", function (e) {
      if (e.target.id !== "wl-orcid") return;
      e.preventDefault();
      var input = e.target.orcid, btn = e.target.querySelector("button");
      if (!input.value.trim()) { input.focus(); return; }
      btn.disabled = true;
      CN.lookupProfile(input.value).then(function (j) {
        var f = j.found || {};
        if (!f.orcid) throw { code: "invalid_orcid" };
        // Only fill what the scholar has not filled in.
        var patch = { orcid: f.orcid };
        ["institution", "title", "country", "interests", "homepage"].forEach(function (k) { if (f[k] && !CN.me[k]) patch[k] = f[k]; });
        return CN.api("PUT", "/api/me", patch).then(function (r) {
          if (r && r.user) Object.assign(CN.me, r.user);
          CN.api("POST", "/api/me/openalex", { orcid: f.orcid }).then(function (r2) { if (r2 && r2.user) Object.assign(CN.me, r2.user); }).catch(function () {});
          if (f.field && !picked[f.field] && total() < MAX_FIELDS) {
            picked[f.field] = {};
            if (f.sub) { picked[f.field].subs = {}; picked[f.field].subs[f.sub] = true; }
          }
          orcidState = "done"; render();
        });
      }).catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    Promise.all([
      CN.api("GET", "/api/me/cfp").catch(function () { return { fields: [] }; }),
      CN.api("GET", "/api/search?status=active").catch(function () { return { facets: { field: {} } }; }),
    ]).then(function (r) {
      (r[0].fields || []).forEach(function (f) {
        var p = picked[f.field] = picked[f.field] || {};
        if (f.sub) (p.subs = p.subs || {})[f.sub] = true;
      });
      if (!Object.keys(picked).length && CN.me.field) {
        picked[CN.me.field] = {};
        if (CN.me.sub) { picked[CN.me.field].subs = {}; picked[CN.me.field].subs[CN.me.sub] = true; }
      }
      counts = (r[1].facets && r[1].facets.field) || {};
      render();
    });
    view.addEventListener("click", function (e) {
      var t = e.target.closest("[data-wl-field]");
      if (t) {
        var id = t.dataset.wlField;
        if (picked[id]) delete picked[id];
        else if (total() >= MAX_FIELDS) { CN.toast(L("最多可选择 {MAX_FIELDS} 个方向", "You can select up to {MAX_FIELDS} fields", { MAX_FIELDS: MAX_FIELDS }), "bad"); return; }
        else picked[id] = {};
        render(); return;
      }
      var s = e.target.closest("[data-wl-sub]");
      if (s) {
        var a = s.dataset.wlSub.split(":"), p = picked[a[0]];
        if (!p) return;
        if (!a[1]) p.subs = {};
        else {
          p.subs = p.subs || {};
          if (p.subs[a[1]]) delete p.subs[a[1]];
          else if (total() >= MAX_FIELDS && Object.keys(p.subs).length) { CN.toast(L("最多可选择 {MAX_FIELDS} 个方向", "You can select up to {MAX_FIELDS} fields", { MAX_FIELDS: MAX_FIELDS }), "bad"); return; }
          else p.subs[a[1]] = true;
        }
        render();
      }
    });
    return function () {
      var fields = list();
      if (!fields.length) return null;
      var calls = [CN.api("PUT", "/api/me/cfp", { fields: fields })];
      // A scholar without a field on their profile gets the first one chosen.
      if (!CN.me.field) calls.push(CN.api("PUT", "/api/me", { field: fields[0].field, sub: fields[0].sub }).then(function (j) { if (j && j.user) CN.me = Object.assign(CN.me, j.user); }));
      return Promise.all(calls);
    };
  }

  /* ---------- 2. conferences ---------- */
  function confsStep(view) {
    var items = [], fields = [];
    function followed() { return items.filter(function (c) { return CN.myAttendance[c.id]; }).length; }
    function why(c) {
      if (c.why === "field") return L("您的方向：", "Your field: ") + CN.fieldName(c.field, c.sub);
      if (c.why === "near") return L("距离您较近", "Close to you");
      return L("受到众多学者关注", "Followed by many scholars");
    }
    function card(c) {
      var mine = CN.myAttendance[c.id], dl = "";
      if (c._next) {
        var left = Math.floor((c._next.ms - CN.nowMs) / 864e5);
        dl = '<span class="wl-dl' + (left < 14 ? " soon" : "") + '">' + esc(left <= 0 ? L("今天截稿", "Closes today") : L("截稿还剩 {left} 天", "{left} days to deadline", { left: left })) + "</span>";
      }
      var label = mine === "going" ? L("✓ 会参加", "✓ Attending") : mine ? L("✓ 已关注", "✓ Following") : L("+ 关注", "+ Follow");
      return '<article class="wl-conf' + (mine ? " on" : "") + '"><a class="wl-cover" href="#/c/' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">' + CN.coverHtml(c) + "</a>" +
        '<div class="wl-conf-body"><h3>' + esc(c.acronym + " " + c.year) + ' <span class="chips">' + CN.rankChips(c) + "</span></h3>" +
        '<p class="wl-conf-name">' + esc(c.name) + '</p><p class="wl-conf-place">' + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</p>" +
        '<p class="wl-why">' + esc(why(c)) + dl + "</p></div>" +
        '<button type="button" class="wl-follow' + (mine ? " on" : "") + '" data-wl-follow="' + esc(c.id) + '" aria-pressed="' + !!mine + '"' + (mine === "going" ? " disabled" : "") + ">" + esc(label) + "</button></article>";
    }
    function render() {
      var n = followed();
      $("#wl-body").innerHTML = items.length ? '<div class="wl-confs">' + items.map(card).join("") + "</div>" +
        '<p class="muted small center wl-more">' + esc(L("您也可以随时在会议列表中点击星标关注其他会议。", "You can follow other conferences at any time with the star in the conference list.")) + "</p>"
        : '<div class="empty"><h3>' + esc(L("您的方向暂无即将召开的会议", "No upcoming conferences in your fields yet")) + "</h3><p>" + esc(L("我们正在持续收录。新会议发布时将通知您。", "We are adding more all the time and will let you know when new ones are announced.")) + "</p></div>";
      $("#wl-note").textContent = n ? L("已关注 {n} 场", "{n} following", { n: n }) : L("建议关注两至三场", "We suggest two or three");
      $("#wl-note").classList.toggle("ok", n >= 2);
    }
    CN.api("GET", "/api/me/recommended?limit=12").then(function (j) {
      items = CN.remember(j.items); fields = j.fields || [];
      render();
    }).catch(function (err) { $("#wl-body").innerHTML = '<p class="muted">' + esc(CN.errText(err)) + "</p>"; });
    view.addEventListener("click", function (e) {
      var b = e.target.closest("[data-wl-follow]"); if (!b) return;
      var id = b.dataset.wlFollow, cur = CN.myAttendance[id];
      if (cur === "going") return;
      b.disabled = true;
      CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: cur ? null : "interested" }).then(function (j) {
        if (j.status) CN.myAttendance[id] = j.status; else delete CN.myAttendance[id];
        render();
      }).catch(function (err) { b.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    return function () { return CN.refreshStats ? CN.refreshStats() : null; };
  }

  /* ---------- 4. what Confeine does ---------- */
  // Links into the real pages; conference tools open on the first conference the scholar follows.
  var TI = {
    flag: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>',
    plane: '<path d="M3 13.5 21 6l-4.5 14-4-6-6 3 1-4.5z"/><path d="m12.5 14 4-5"/>',
    group: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="16.8" cy="9.5" r="2.5"/><path d="M15.8 14.2c2.4-.2 4.3 1.3 4.8 4.3"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4M8 14h3"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.8 15.6c.6-1.4 1.6-2 2.7-2s2.1.6 2.7 2M14 10h4M14 13.5h3"/>',
    talk: '<path d="M4 5.5h16v10H9l-4.5 3.5V15.5H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    photo: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><circle cx="9" cy="10.5" r="1.8"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
    chart: '<path d="M5 20V10M10 20V5M15 20v-7M20 20v-4M3.5 20h18"/>',
    tree: '<circle cx="12" cy="5.5" r="2.3"/><circle cx="6" cy="18.5" r="2.3"/><circle cx="18" cy="18.5" r="2.3"/><path d="M12 8v4M6 16v-2h12v2"/>',
    pen: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 7 4 4"/>',
    people: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.8 3.6-5.8 7-5.8s6.2 2 7 5.8"/>',
  };
  function tourStep() {
    var ids = Object.keys(CN.myAttendance || {}).map(function (id) { return CN.byId[id]; })
      .filter(function (c) { return c && c.end >= CN.today; }).sort(function (a, b) { return a.start.localeCompare(b.start); });
    var c = ids[0], conf = c ? "/c/" + encodeURIComponent(c.id) : "", cname = c ? c.acronym + " " + c.year : "";
    function at(tab) { return conf ? conf + (tab ? "?tab=" + tab : "") : "/"; }
    var groups = [
      [L("会前", "Before"), [
        ["flag", L("截稿日历与提醒", "Deadline calendar"), L("关注会议的投稿截止提前 7 天和 1 天提醒，可同步到 Google、Apple、Outlook 日历。", "Reminders 7 days and 1 day before each deadline, synced to Google, Apple or Outlook Calendar."), "/deadlines"],
        ["plane", L("出行准备", "Travel planning"), L("签证办理入口与时间线、邀请函申请邮件、预算估算、会场位置与周边住宿参考价。", "Visa guidance and timeline, invitation-letter requests, budget estimates, venue location and nearby hotel prices."), at("trip")],
        ["group", L("结伴参会", "Travel together"), L("查看同行、导师和同门要去哪些会议，组建结伴小组，或邀请同事一同参会。", "See where colleagues, advisors and lab-mates are going, form a travel group or invite colleagues."), conf || "/"],
      ]],
      [L("会中", "During"), [
        ["cal", L("我的日程", "My schedule"), L("收藏要听的报告，开始前提醒；换会场或改时间时即时通知。", "Save the talks you want to attend, with reminders and notice of any room or time change."), at("schedule")],
        ["pin", L("在场学者与约见", "Who is here and meetings"), L("查看正在会场的学者，发起约见并商定时间地点。", "See which scholars are at the venue and arrange to meet."), at("people")],
        ["card", L("电子名片", "Digital business card"), L("现场扫码即可互换名片并添加好友，无需纸质名片。", "Exchange cards and connect by scanning a QR code, without paper cards."), "/card"],
      ]],
      [L("会后", "After"), [
        ["talk", L("报告讨论区", "Talk discussions"), L("每个报告有独立讨论帖：下载讲稿、提问，报告人可亲自回答。", "Each talk has its own thread: download slides and ask questions the speaker can answer."), conf ? "/discuss/" + encodeURIComponent(c.id) : "/"],
        ["photo", L("现场相册", "Conference photos"), L("上传会场照片与海报，标记照片中的同行，经本人确认后显示。", "Share venue photos and posters, and tag colleagues once they confirm."), conf || "/"],
      ]],
      [L("学术身份", "Your academic profile"), [
        ["chart", L("学者主页与影响力", "Profile and impact"), L("从 OpenAlex 导入论文与引用，进入学者排行榜，查找研究方向相近的同行。", "Import publications and citations from OpenAlex, join the leaderboard and find scholars with similar work."), "/me?part=import"],
        ["tree", L("学术谱系", "Academic Lineage"), L("导师与学生关系经双方确认后形成谱系，可分享为图片。", "Advisor and student links confirmed by both sides form your lineage, which you can share as an image."), "/tree/" + CN.me.id],
        ["pen", L("投稿辅导", "Submission support"), L("在会议页提交咨询，获取论文投稿方面的建议。", "Ask for advice on preparing your submission from the conference page."), conf || "/"],
      ]],
    ];
    $("#wl-body").innerHTML = (c ? '<p class="wl-tour-note muted small">' + esc(L("会议相关功能将以您关注的 {cname} 为例打开。", "Conference tools will open with {cname}, which you follow, as an example.", { cname: cname })) + "</p>" : "") +
      groups.map(function (g) {
        return '<section class="wl-tour"><h2>' + esc(g[0]) + '</h2><div class="wl-tour-grid">' + g[1].map(function (f) {
          return '<a class="wl-feat" href="#' + esc(f[3]) + '" data-wl-go="' + esc(f[3]) + '"><span class="wl-ico"><svg viewBox="0 0 24 24" aria-hidden="true">' + TI[f[0]] + "</svg></span>" +
            "<span><b>" + esc(f[1]) + "</b><small>" + esc(f[2]) + '</small></span><i aria-hidden="true">›</i></a>';
        }).join("") + "</div></section>";
      }).join("");
    $("#wl-note").textContent = "";
    return function () { return null; };
  }

  /* ---------- 3. colleagues ---------- */
  function peopleStep(view) {
    var sent = {};
    function row(u, note, action) {
      return '<li class="wl-person">' + CN.avatar(u, 44) + '<div class="wl-person-main"><b><a href="#/u/' + u.id + '" target="_blank" rel="noopener">' + esc(u.name) + "</a></b>" +
        "<small>" + esc(CN.userLine(u) || CN.fieldName(u.field, u.sub) || "") + "</small>" + (note ? '<span class="wl-tag">' + esc(note) + "</span>" : "") + "</div>" + action + "</li>";
    }
    function btn(key, label, primary) {
      return sent[key] ? '<span class="wl-sent">' + esc(L("已发送", "Sent")) + "</span>" : '<button type="button" class="btn small' + (primary ? " sun" : "") + '" data-wl-p="' + esc(key) + '">' + esc(label) + "</button>";
    }
    function load() {
      Promise.all([
        CN.api("GET", "/api/me/suggestions").catch(function () { return { advisors: [], named: [], classmates: [], has_advisor: false }; }),
        CN.api("GET", "/api/me/colleagues").catch(function () { return { people: [] }; }),
      ]).then(function (r) {
        var s = r[0], html = "", shown = {};
        var mine = [];
        s.advisors.forEach(function (a) { shown[a.user.id] = 1; mine.push(row(a.user, L("您的导师？", "Your advisor?"), btn("advisor:" + a.user.id + ":" + (a.cohort || "") + ":" + (a.degree || ""), L("是，发送确认", "Yes, ask to confirm"), true))); });
        s.named.forEach(function (p) { shown[p.by.id] = 1; mine.push(row(p.by, p.role === "advisor" ? L("表示您是其导师", "Lists you as their advisor") : L("表示您是其学生", "Lists you as their student"), btn("claim:" + p.pid, L("是我本人", "This is me"), true))); });
        s.classmates.slice(0, 8).forEach(function (c) { shown[c.user.id] = 1; mine.push(row(c.user, c.same_cohort ? L("同届同门", "Same cohort") : L("同门", "Lab-mate"), btn("add:" + c.user.id, L("加好友", "Add friend")))); });
        if (mine.length) html += '<section class="wl-group"><h2>' + esc(L("导师与同门", "Advisor and lab-mates")) + '</h2><ul class="wl-people">' + mine.join("") + "</ul></section>";
        if (!s.has_advisor) {
          html += '<section class="wl-group wl-adv"><h2>' + esc(L("您的导师（选填）", "Your advisor (optional)")) + '</h2><p class="muted small">' +
            esc(L("填写后，导师或同门注册时您将收到提示。导师在您的谱系中显示为“待确认”，确认后方可生效。", "Once added, you will be told when your advisor or lab-mates join. Your advisor appears as unconfirmed in your lineage until they confirm.")) + "</p>" +
            '<form id="wl-adv-form" class="wl-adv-form"><input name="name" required maxlength="80" placeholder="' + esc(L("导师姓名", "Advisor's name")) + '">' +
            '<input name="institution" maxlength="120" placeholder="' + esc(L("所在学校或机构", "Institution")) + '"><button class="btn" type="submit">' + esc(L("添加", "Add")) + "</button></form></section>";
        }
        var others = r[1].people.filter(function (p) { return !shown[p.user.id]; }).slice(0, 8);
        if (others.length) html += '<section class="wl-group"><h2>' + esc(L("相同方向的学者", "Scholars in your field")) + '</h2><ul class="wl-people">' + others.map(function (p) {
          var note = p.why === "conference" && p.conf ? L("同样关注 ", "Also following ") + p.conf.acronym + " " + p.conf.year : CN.fieldName(p.user.field, p.user.sub);
          return row(p.user, note, btn("add:" + p.user.id, L("加好友", "Add friend")));
        }).join("") + "</ul></section>";
        else if (!mine.length) html += '<section class="wl-group"><p class="muted">' + esc(L("您所在方向的学者注册后，将显示在“学者”页面。", "Scholars in your field will appear on the Scholars page as they join.")) + "</p></section>";
        $("#wl-body").innerHTML = html;
        var n = Object.keys(sent).length;
        $("#wl-note").textContent = n ? CN.Lp(n, "已发送 {n} 个请求", "{n} request sent", "{n} requests sent") : "";
        var form = $("#wl-adv-form");
        if (form) form.addEventListener("submit", function (e) {
          e.preventDefault();
          CN.api("POST", "/api/placeholders", { role: "advisor", name: form.name.value, institution: form.institution.value })
            .then(function () { CN.toast(L("已添加至您的谱系，等待导师确认", "Added to your lineage, awaiting your advisor's confirmation")); load(); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        });
      });
    }
    load();
    view.addEventListener("click", function (e) {
      var b = e.target.closest("[data-wl-p]"); if (!b) return;
      var key = b.dataset.wlP, a = key.split(":"), call;
      if (a[0] === "advisor") call = CN.api("POST", "/api/friends/" + a[1], { relation: "advisor", cohort: Number(a[2]) || null, degree: a[3] || "" });
      else if (a[0] === "claim") call = CN.api("POST", "/api/placeholders/" + a[1] + "/claim");
      else call = CN.api("POST", "/api/friends/" + a[1], {});
      b.disabled = true;
      call.then(function () { sent[key] = 1; load(); }).catch(function (err) { b.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    return function () { return null; };
  }
})();
