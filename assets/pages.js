/* Pages: conference, chat, scholars, leaderboard, profile, editor, messages, auth. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$, $$ = CN.$$;

  function notFound(view, msg) {
    view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(msg || L("页面不存在", "Page not found")) +
      '</h3><div class="row-actions"><a class="btn" href="#/">' + esc(L("返回会议列表", "Back to conferences")) + "</a></div></div></div>";
  }
  function simBadge(s, big) {
    if (!s || s.score == null) return "";
    var lvl = s.score >= 60 ? "hi" : s.score >= 30 ? "mid" : "lo";
    return '<span class="sim sim-' + lvl + (big ? " big" : "") + '" title="' + esc(L("研究方向相似度", "Research similarity")) + '">' +
      esc(L("相似度 {n}%", "{n}% match", { n: s.score })) + "</span>";
  }
  CN.simBadge = simBadge;
  function metricLine(u) {
    if (!u.metrics_verified) return "";
    return '<span class="metric-mini">' + esc(L("被引 {n}", "{n} cites", { n: CN.num(u.citations) }) + " · h " + u.h_index) + "</span>";
  }

  /* =================================================================== chat */
  CN.chat = function (box, room, opts) {
    opts = opts || {};
    var oldest = null, alive = true, lastDay = "";
    box.innerHTML = '<div class="chat"><div class="chat-log" aria-live="polite"><p class="muted center">…</p></div>' +
      '<form class="chat-form"><textarea rows="1" maxlength="2000" placeholder="' + esc(opts.placeholder || L("输入消息…", "Type a message…")) + '"></textarea>' +
      '<button class="btn" type="submit">' + esc(L("发送", "Send")) + "</button></form></div>";
    var log = $(".chat-log", box), form = $(".chat-form", box), ta = $("textarea", box);

    function bubble(m) {
      var mine = CN.me && m.user && m.user.id === CN.me.id;
      var day = CN.localDateStr(new Date(m.created_at)), sep = "";
      if (day !== lastDay) { lastDay = day; sep = '<div class="chat-day">' + esc(CN.fmtTime(m.created_at).replace(/\s?\d\d:\d\d$/, "") || L("今天", "Today")) + "</div>"; }
      return sep + '<div class="msg' + (mine ? " mine" : "") + '" data-id="' + m.id + '">' +
        (mine ? "" : '<a href="#/u/' + m.user.id + '" class="msg-av">' + CN.avatar(m.user, 34) + "</a>") +
        '<div class="msg-main">' + (mine ? "" : '<a class="msg-name" href="#/u/' + m.user.id + '">' + esc(m.user.name) +
          (m.user.institution ? "<small>" + esc(m.user.institution) + "</small>" : "") + "</a>") +
        '<div class="msg-body">' + esc(m.body).replace(/\n/g, "<br>") + '</div><time>' + esc(CN.fmtTime(m.created_at).slice(-5)) + "</time>" +
        (mine || !CN.me ? "" : '<button type="button" class="msg-report" data-report-msg="' + m.id + '">' + esc(L("举报", "Report")) + "</button>") + "</div></div>";
    }
    function load() {
      return CN.api("GET", "/api/rooms/" + encodeURIComponent(room) + "/messages").then(function (j) {
        if (!alive) return;
        lastDay = "";
        log.innerHTML = j.messages.length ? j.messages.map(bubble).join("") :
          '<p class="muted center empty-chat">' + esc(opts.empty || L("暂无消息", "No messages yet")) + "</p>";
        oldest = j.messages.length ? j.messages[0].id : null;
        if (CN.me && j.canWrite === false) form.outerHTML = '<p class="chat-closed muted small">' + esc(L("由于存在拉黑关系，无法发送消息。", "Messages cannot be sent because one of you has blocked the other.")) + "</p>";
        log.scrollTop = log.scrollHeight;
        if (opts.onInfo) opts.onInfo(j);
      }).catch(function (e) { log.innerHTML = '<p class="muted center">' + esc(CN.errText(e)) + "</p>"; });
    }
    var off = CN.onMessage(function (m) {
      if (m.room !== room || !alive || $('[data-id="' + m.id + '"]', log) || (m.user && CN.blocked[m.user.id])) return;
      var near = log.scrollHeight - log.scrollTop - log.clientHeight < 120;
      var empty = $(".empty-chat", log); if (empty) empty.remove();
      log.insertAdjacentHTML("beforeend", bubble(m));
      if (near || (CN.me && m.user.id === CN.me.id)) log.scrollTop = log.scrollHeight;
      if (CN.me) CN.api("POST", "/api/rooms/" + encodeURIComponent(room) + "/read").then(function () { CN.refreshUnread(); if (opts.onRead) opts.onRead(); }).catch(function () {});
    });
    log.addEventListener("click", function (e) {
      var r = e.target.closest("[data-report-msg]");
      if (r) CN.report("message", r.dataset.reportMsg, L("消息", "message"));
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!CN.requireLogin()) return;
      var body = ta.value.trim(); if (!body) return;
      ta.value = ""; ta.style.height = "";
      CN.api("POST", "/api/rooms/" + encodeURIComponent(room) + "/messages", { body: body }).then(function (j) {
        if (!$('[data-id="' + j.message.id + '"]', log)) { var empty = $(".empty-chat", log); if (empty) empty.remove(); log.insertAdjacentHTML("beforeend", bubble(j.message)); }
        log.scrollTop = log.scrollHeight;
        if (opts.onSent) opts.onSent();
      }).catch(function (err) { ta.value = body; CN.toast(CN.errText(err), "bad"); });
    });
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    ta.addEventListener("input", function () { ta.style.height = ""; ta.style.height = Math.min(140, ta.scrollHeight) + "px"; });
    load();
    return function () { alive = false; off(); };
  };

  /* ============================================================ conference */
  function icsDownload(c) {
    var end = CN.parseDay(c.end); end.setDate(end.getDate() + 1);
    var e = function (s) { return String(s || "").replace(/[\\;,]/g, function (x) { return "\\" + x; }).replace(/\n/g, "\\n"); };
    var stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Confeine//EN", "BEGIN:VEVENT", "UID:" + c.id + "@confeine", "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + c.start.replace(/-/g, ""), "DTEND;VALUE=DATE:" + CN.localDateStr(end).replace(/-/g, ""),
      "SUMMARY:" + e(c.acronym + " " + c.year), "DESCRIPTION:" + e(c.name + (c.link ? "\n" + c.link : "")), "LOCATION:" + e(c.placeText), "END:VEVENT"];
    if (c._next) {
      var dl = new Date(c._next.ms).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
      lines.push("BEGIN:VEVENT", "UID:" + c.id + "-dl@confeine", "DTSTAMP:" + stamp, "DTSTART:" + dl, "DTEND:" + dl, "SUMMARY:" + e(c.acronym + " " + c.year + " deadline"), "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/calendar" }));
    a.download = c.id + ".ics"; document.body.appendChild(a); a.click(); a.remove();
  }

  // `tag`: already-escaped HTML after the name, e.g. how this person relates to me.
  function personRow(u, extra, tag) {
    return '<li class="person"><a href="#/u/' + u.id + '">' + CN.avatar(u, 40) + '<span class="person-who"><b>' + esc(u.name) + (tag || "") +
      (u.work_domain ? ' <i class="verified" title="' + esc(L("已验证工作邮箱", "Verified work email")) + '">✓</i>' : "") + "</b><small>" +
      esc(CN.userLine(u) || CN.fieldName(u.field, u.sub) || "") + "</small></span></a>" + '<span class="person-meta">' + metricLine(u) + simBadge(u.similarity) + (extra || "") + "</span></li>";
  }

  // A person tagged in a photo; pending tags (visible only to the two people involved) are marked.
  function tagChip(photo, t) {
    var canRemove = CN.me && (t.user.id === CN.me.id || t.by_me || (photo.user && photo.user.id === CN.me.id));
    return '<span class="tag-chip' + (t.status === "pending" ? " pending" : "") + '"><a href="#/u/' + t.user.id + '">' + esc(t.user.name) + "</a>" +
      (t.status === "pending" ? "<em>" + esc(L("待确认", "pending")) + "</em>" : "") +
      (canRemove ? '<button type="button" data-untag="' + photo.id + ":" + t.user.id + '" title="' + esc(L("移除标记", "Remove tag")) + '">×</button>' : "") + "</span>";
  }
  // Friend button(s) on someone's profile, by where our friendship stands.
  function friendButtons(f, uid) {
    if (!f || !CN.me) return "";
    if (f.status === "none") return '<button class="btn ghost" data-friend="add">' + esc(L("＋ 加好友", "+ Add friend")) + "</button>";
    if (f.status === "outgoing") return '<button class="btn ghost" data-friend="cancel">' + esc(L("已发送请求 · 撤回", "Request sent · Withdraw")) + "</button>";
    if (f.status === "incoming") return '<button class="btn" data-friend="accept">' + esc(L("接受好友请求", "Accept friend request")) + '</button><button class="linkbtn small muted" data-friend="decline">' + esc(L("忽略", "Ignore")) + "</button>";
    return '<div class="friend-box"><span class="chip ok">' + esc(L("✓ 好友", "✓ Friends")) + "</span>" + relBadge(f, uid) +
      (f.relation && !f.relation_ok && !f.relation_by_me ? '<button class="btn small" data-friend="confirm">' + esc(L("确认：TA 是{relText}", "Confirm: {relText}", { relText: relText(f) })) + "</button>" : "") +
      '<button class="linkbtn small muted" data-friend="remove">' + esc(L("删除好友", "Remove friend")) + "</button>" + relPicker(uid, f.relation, f) + "</div>";
  }
  // On a profile: a way into the academic family tree instead of listing every student here.
  function lineageLink(r, u, self) {
    var a = r ? r.advisors.length : 0, st = r ? r.students.length : 0;
    if (!a && !st && !self) return "";
    var parts = [a ? CN.Lp(a, "导师 {n}", "{n} advisor", "{n} advisors") : "", st ? CN.Lp(st, "学生 {n}", "{n} student", "{n} students") : ""].filter(Boolean).join(" · ");
    return '<p class="profile-line"><a class="lineage-link" href="#/tree/' + u.id + '">' + TREE_ICON + esc(L("学术谱系", "Academic Lineage")) + "</a>" +
      (parts ? ' <span class="muted">' + esc(parts) + "</span>" : "") + "</p>";
  }
  var TREE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2.4"/><circle cx="5.5" cy="19" r="2.4"/><circle cx="12" cy="19" r="2.4"/><circle cx="18.5" cy="19" r="2.4"/><path d="M12 7.4v4.1M5.5 16.6v-2.6h13v2.6M12 11.5v5.1"/></svg>';

  // How two scholars know each other, from my side ("advisor" = they are my advisor).
  function relLabel(r) {
    return { colleague: L("同事", "Colleague"), friend: L("朋友", "Friend"), partner: L("伴侣", "Partner"), coauthor: L("合作者", "Co-author"),
      classmate: L("同学", "Classmate"), advisor: L("我的导师", "My advisor"), student: L("我的学生", "My student") }[r] || "";
  }
  // "2021级 · 博士": which cohort a student was, so an advisor's many students can be told apart.
  var DEGREES = [["phd", L("博士", "PhD")], ["master", L("硕士", "Master's")], ["bachelor", L("本科", "Bachelor's")], ["postdoc", L("博士后", "Postdoc")]];
  function degreeText(d) { var x = DEGREES.filter(function (o) { return o[0] === d; })[0]; return x ? x[1] : ""; }
  function cohortText(cohort, degree) {
    return [cohort ? L("{cohort}级", "Class of {cohort}", { cohort: cohort }) : "", degreeText(degree)].filter(Boolean).join(L(" · ", " · "));
  }
  CN.cohortText = cohortText;
  function relText(f) {
    var c = (f.relation === "student" || f.relation === "advisor") ? cohortText(f.cohort, f.degree) : "";
    return relLabel(f.relation) + (c ? " · " + c : "");
  }
  // Year and degree choices for an advisor/student link.
  function cohortSelects(cohort, degree) {
    var y = new Date().getFullYear() + 1, years = "";
    for (var i = y; i >= 1960; i--) years += '<option value="' + i + '"' + (i === cohort ? " selected" : "") + ">" + esc(L(i + "级", String(i))) + "</option>";
    return '<select name="cohort"><option value="">' + esc(L("入学年份", "Year started")) + "</option>" + years + "</select>" +
      '<select name="degree"><option value="">' + esc(L("学位", "Degree")) + "</option>" + DEGREES.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === degree ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>";
  }
  CN.cohortSelects = cohortSelects;
  // The label next to a friend's name: one colour per kind of relation, the cohort in its own half
  // ("学生 | 23级博士"), dashed while waiting for confirmation. Clicking it opens the picker.
  function shortCohort(f) {
    if (f.relation !== "student" && f.relation !== "advisor") return "";
    var y = f.cohort ? String(f.cohort).slice(2) : "";
    return (y ? L("{y}级", "'{y} ", { y: y }) : "") + degreeText(f.degree);
  }
  function relPill(f, note) {
    var kind = { colleague: L("同事", "Colleague"), friend: L("朋友", "Friend"), partner: L("伴侣", "Partner"), coauthor: L("合作者", "Co-author"),
      classmate: L("同学", "Classmate"), advisor: L("导师", "Advisor"), student: L("学生", "Student") }[f.relation] || "";
    var c = shortCohort(f);
    return '<span class="rk">' + esc(kind) + "</span>" + (c ? '<span class="rc">' + esc(c.trim()) + "</span>" : "") + (note ? "<em>" + esc(note) + "</em>" : "");
  }
  function relBadge(f, uid) {
    if (!f.relation) return '<button type="button" class="rel-badge add" data-relpick="' + uid + '">' + esc(L("＋ 关系", "+ Relation")) + "</button>";
    var cls = "rel-badge r-" + f.relation + (f.relation_ok ? "" : " pending"), title = ' title="' + esc(relText(f)) + '"';
    if (f.relation_ok) return '<button type="button" class="' + cls + '" data-relpick="' + uid + '"' + title + ">" + relPill(f) + "</button>";
    if (f.relation_by_me) return '<button type="button" class="' + cls + '" data-relpick="' + uid + '"' + title + ">" + relPill(f, L("待确认", "pending")) + "</button>";
    return '<span class="' + cls + '"' + title + ">" + relPill(f, L("待您确认", "awaiting your confirmation")) + "</span>";
  }
  // "They are my: colleague / friend / student / …" as a row of choices, hidden until the badge is clicked.
  function relPicker(uid, cur, f) {
    var opts = [["colleague", L("同事", "Colleague")], ["friend", L("朋友", "Friend")], ["student", L("学生", "Student")], ["advisor", L("导师", "Advisor")],
      ["partner", L("伴侣", "Partner")], ["coauthor", L("合作者", "Co-author")], ["classmate", L("同学", "Classmate")]];
    return '<div class="rel-picker" data-relfor="' + uid + '" hidden><span class="muted small">' + esc(L("对方是我的", "This person is my")) + "</span>" +
      opts.map(function (o) { return '<button type="button" class="rel-opt' + (o[0] === cur ? " on" : "") + '" data-relset="' + uid + ":" + o[0] + '">' + esc(o[1]) + "</button>"; }).join("") +
      (cur ? '<button type="button" class="linkbtn small muted" data-relset="' + uid + ':">' + esc(L("清除", "Clear")) + "</button>" : "") +
      '<span class="muted small rel-hint">' + esc(L("对方确认后生效", "Takes effect once confirmed")) + "</span></div>";
  }
  // Clicks on badges and choices inside a view; reload() redraws after a change.
  function bindRelPicker(view, reload) {
    view.addEventListener("click", function (e) {
      var pk = e.target.closest("[data-relpick]");
      if (pk) {
        var p = view.querySelector('[data-relfor="' + pk.dataset.relpick + '"]');
        if (p) p.hidden = !p.hidden;
        return;
      }
      var st = e.target.closest("[data-relset]");
      if (!st) return;
      var a = st.dataset.relset.split(":");
      setRelation(a[0], a[1]).then(reload).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
  }
  function setRelation(uid, relation, extra) {
    return CN.api("PUT", "/api/friends/" + uid + "/relation", Object.assign({ relation: relation }, extra || {}))
      .then(function () { CN.toast(relation ? L("已发送，对方确认后生效", "Request sent. It will take effect once confirmed.") : L("已清除关系", "Relation cleared")); });
  }

  // On someone else's profile: the conferences we both went to (or will both attend) and our photos together.
  function togetherPanel(t, u, friends) {
    if (!t || (!t.conferences.length && !t.photos.length && !friends)) return "";
    var confs = CN.remember(t.conferences.slice());
    var past = confs.filter(function (c) { return c._status === "past"; }), next = confs.filter(function (c) { return c._status !== "past"; });
    var list = function (cs) {
      return '<ul class="mini-confs">' + cs.map(function (c) {
        return '<li><a href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c, "mini") + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span></a></li>";
      }).join("") + "</ul>";
    };
    return '<section class="panel together"><h2>' + esc(L("您与 {name} 的交集", "You and {name}", { name: u.name })) + "</h2>" +
      (past.length ? '<p class="together-count">' + esc(L("共同参加过 {past} 场会议", "Conferences attended together: {past}", { past: past.length })) + "</p>" + list(past) : "") +
      (next.length ? '<p class="together-count">' + esc(L("双方都将参加", "You will both attend")) + "</p>" + list(next) : "") +
      (t.photos.length ? '<p class="together-count">' + esc(L("合影", "Photos together")) + " <small class=\"muted\">" + t.photos.length + "</small></p>" + photoGrid(t.photos) : "") +
      (friends ? '<label class="btn ghost small upload-btn">' + esc(L("＋ 上传合影", "+ Add a photo together")) + '<input type="file" id="friend-photo" accept="image/png,image/jpeg,image/webp" hidden></label>' +
        '<p class="muted small">' + esc(L("对方确认后，照片将显示在双方的主页上。", "Once confirmed, the photo will appear on both profiles.")) + "</p>" : "") +
      "</section>";
  }

  // Grid of conference photos for profiles: each links to its conference.
  function photoGrid(list) {
    return '<div class="photo-grid">' + list.map(function (p) {
      return '<figure class="photo"><a href="' + (p.conf_id ? "#/c/" + encodeURIComponent(p.conf_id) : esc(CN.asset(p.file))) + '"' + (p.conf_id ? "" : ' target="_blank" rel="noopener"') + '><img src="' + esc(CN.asset(p.file)) + '" alt="' + esc(p.caption) + '" loading="lazy"></a>' +
        "<figcaption>" + (p.conf ? '<a href="#/c/' + encodeURIComponent(p.conf.id) + '">' + esc(p.conf.acronym + " " + p.conf.year) + "</a> " : "") +
        '<span class="muted">' + esc(p.tags.filter(function (t) { return t.status === "approved"; }).map(function (t) { return t.user.name; }).join("、")) + "</span></figcaption></figure>";
    }).join("") + "</div>";
  }

  // Host-city photo: the conference has no official image, so say whose photo it is.
  function creditLine(cr) {
    var link = function (u, t) { return CN.safeUrl(u) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : esc(t); };
    return '<p class="credit">' + esc(L("封面为举办城市照片（会议官网暂无宣传图片）：", "Cover image shows the host city (the conference website provides no image): ")) +
      link(cr.page, cr.city) + (cr.author ? " · " + esc(cr.author) : "") + (cr.license ? " · " + link(cr.licenseUrl, cr.license) : "") + " · Wikimedia Commons</p>";
  }

  /* ---------------- conference overview: what the conference is ---------------- */
  var MODE = function (m) { return m === "online" ? L("线上", "Online") : m === "hybrid" ? L("线上 + 线下", "Hybrid (in person and online)") : m === "tbd" ? L("待定", "To be announced") : L("线下", "In person"); };
  function rankText(c) {
    var r = c.rank || {}, out = [];
    if (r.core) out.push(L("CORE {core} 类", "CORE {core}", { core: r.core }));
    if (r.ccf) out.push(L("CCF {ccf} 类", "CCF {ccf}", { ccf: r.ccf }));
    if (r.thcpl) out.push(L("清华 {thcpl} 类", "TH-CPL {thcpl}", { thcpl: r.thcpl }));
    return out;
  }
  // The overview's first lines, in sentences each language can translate whole (English and Chinese use the forms below).
  function leadText(c, field, ranks, where) {
    var v = { name: c.name, acronym: c.acronym, field: field, ranks: ranks.join(", "), year: c.year, dates: CN.fmtRange(c) + " " + c.start.slice(0, 4), place: where.replace(" · ", ", "), organizer: c.organizer };
    var past = c._status === "past";
    return [ranks.length ? L("{name}（{acronym}）是{field}方向的学术会议，评级为 {ranks}。", "{name} ({acronym}) is a conference in {field}, rated {ranks}.", v) : L("{name}（{acronym}）是{field}方向的学术会议。", "{name} ({acronym}) is a conference in {field}.", v),
      c.mode === "online" ? (past ? L("{year} 年这一届于 {dates} 在线上举行。", "The {year} edition took place online, {dates}.", v) : L("{year} 年这一届将于 {dates} 在线上举行。", "The {year} edition takes place online, {dates}.", v)) :
        (past ? L("{year} 年这一届于 {dates} 在 {place} 举行。", "The {year} edition took place in {place}, {dates}.", v) : L("{year} 年这一届将于 {dates} 在 {place} 举行。", "The {year} edition takes place in {place}, {dates}.", v)),
      c.organizer ? L("主办方：{organizer}。", "Organized by {organizer}.", v) : ""].filter(Boolean).join(" ");
  }
  function aboutHtml(c, link) {
    var days = Math.round((Date.parse(c.end || c.start) - Date.parse(c.start)) / 864e5) + 1;
    var field = CN.fieldName(c.field, c.sub), ranks = rankText(c), where = CN.placeText(c);
    var host = ""; try { host = link ? new URL(link).hostname.replace(/^www\./, "") : ""; } catch (e) { host = ""; }
    var lead = CN.ui !== "en" && CN.ui !== "zh" ? leadText(c, field, ranks, where) : L(
      c.name + "（" + c.acronym + "）是" + field + "方向的学术会议" + (ranks.length ? "，评级为 " + ranks.join("、") : "") + "。" + c.year + " 年这一届于 " + CN.fmtRange(c) + (c.mode === "online" ? "在线上举行" : "在" + [CN.countryName(c.country), c.city && c.city !== CN.countryName(c.country) ? c.city : ""].filter(Boolean).join(" ") + " 举行") + (c.organizer ? "，由 " + c.organizer + " 主办" : "") + "。",
      c.name + " (" + c.acronym + ") is a conference in " + field + (ranks.length ? ", rated " + ranks.join(", ").replace(/, ([^,]*)$/, " and $1") : "") + ". The " + c.year + " edition " + (c._status === "past" ? "ran" : "runs") + " " + CN.fmtRange(c) + ", " + c.start.slice(0, 4) + (c.mode === "online" ? " online" : " in " + where.replace(" · ", ", ")) + (c.organizer ? ", organized by " + c.organizer : "") + ".");
    var map = c.mode !== "online" && (c.city || c.country) ? "https://www.google.com/maps/search/" + encodeURIComponent(c.placeText || where) : null;
    var fact = function (k, v) { return v ? "<div><dt>" + esc(k) + "</dt><dd>" + v + "</dd></div>" : ""; };
    return '<section class="panel about-panel" data-sec="about" data-w="overview"><div class="panel-head"><h2>' + esc(L("会议简介", "About this conference")) + '</h2><span id="about-badge"></span></div>' +
      '<p class="about-lead">' + esc(lead) + '</p><div id="about-more"></div>' +
      '<dl class="about-facts">' +
      fact(L("日期", "Dates"), esc(CN.fmtRange(c) + ", " + c.start.slice(0, 4)) + ' <span class="muted">' + esc(CN.Lp(days, "共 {n} 天", "{n} day", "{n} days")) + "</span>" + tbc(c, "dates")) +
      fact(L("地点", "Location"), esc(where) + tbc(c, "venue") + (map ? ' <a class="muted" href="' + esc(map) + '" target="_blank" rel="noopener">' + esc(L("地图 ↗", "Map ↗")) + "</a>" : "")) +
      fact(L("形式", "Format"), esc(MODE(c.mode))) +
      fact(L("领域", "Field"), esc(field)) +
      fact(L("评级", "Ranking"), ranks.length ? CN.rankChips(c) : "") +
      fact(L("主办方", "Organizer"), c.organizer ? esc(c.organizer) : "") +
      fact(L("官网", "Website"), host ? '<a class="gate-link" href="' + esc(link) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(host) + " ↗</a>" : "") +
      fact(L("报名 / 联系", "Registration or enquiries"), !host && contactHref(c) ? '<a class="gate-link" href="' + esc(contactHref(c)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" +
        esc(/^mailto:/.test(contactHref(c)) ? noticeOf(c).contact : L("报名表单 ↗", "Registration form ↗")) + "</a>" : "") +
      '</dl><div id="about-org"></div></section>';
  }
  // What the organizers wrote about their conference (server/organizers.js), filled in once the page's details arrive.
  function aboutDetails(view, c, det) {
    var more = view.querySelector("#about-more"), org = view.querySelector("#about-org"), badge = view.querySelector("#about-badge");
    if (!more || !det) return;
    var ext = function (u, label) { return CN.safeUrl(u) ? '<a class="gate-link" href="' + esc(u) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(label) + " ↗</a>" : ""; };
    // The organizers' own description replaces the generated summary sentence, which the facts below already cover.
    var pr = CN.prose(det.about), panel = more.closest(".about-panel");
    if (panel) panel.classList.toggle("has-text", !!pr.blocks.length);
    var fold = pr.blocks.length > 2; // phones show the opening and a "Read more" button
    more.innerHTML = pr.blocks.length || pr.theme ? '<div class="about-text prose' + (fold ? " folds" : "") + '">' +
      (pr.theme ? '<div class="prose-theme"><span>' + esc(L("会议主题", "Conference theme")) + "</span><p>" + esc(pr.theme) + "</p></div>" : "") +
      pr.blocks.map(function (b, i) { return '<div class="prose-block' + (i >= 1 ? " later" : "") + '">' + b + "</div>"; }).join("") +
      (fold ? '<button type="button" class="linkbtn prose-more">' + esc(L("展开全文", "Read more")) + "</button>" : "") + "</div>" : "";
    var moreBtn = more.querySelector(".prose-more");
    if (moreBtn) moreBtn.addEventListener("click", function () { moreBtn.parentNode.classList.add("open"); });
    var facts = view.querySelector(".about-facts");
    if (facts) Array.prototype.forEach.call(facts.querySelectorAll(".org-fact"), function (x) { x.remove(); });
    var add = function (k, v) { if (v && facts) facts.insertAdjacentHTML("beforeend", '<div class="org-fact"><dt>' + esc(k) + "</dt><dd>" + v + "</dd></div>"); };
    add(L("会场", "Venue"), det.venue ? esc(det.venue) : "");
    add(L("征稿启事", "Call for papers"), ext(det.cfp_link, L("查看征稿要求", "View the call")));
    add(L("注册", "Registration"), ext(det.reg_link, L("前往注册", "Register")));
    if (badge && det.by_organizers) badge.innerHTML = '<span class="org-badge" title="' + esc(L("本页信息由会议主办方提供并经 Confeine 审核", "Details on this page are provided by the organizers and reviewed by Confeine")) + '">' + esc(L("主办方提供", "From the organizers")) + "</span>";
    if (org && c._status !== "past") {
      org.innerHTML = det.can_update
        ? '<p class="about-org"><span>' + esc(L("您是本会议的主办方。信息有变化时，请及时更新。", "You are listed as an organizer of this conference. Please keep these details up to date.")) + '</span><a class="btn ghost small" href="#/submit?conf=' + encodeURIComponent(c.id) + '">' + esc(L("更新会议信息", "Update this listing")) + "</a></p>"
        : '<p class="about-org muted small">' + esc(L("您是本会议的主办方？", "Are you an organizer of this conference? ")) + '<a href="#/submit?conf=' + encodeURIComponent(c.id) + '">' + esc(L("补充或更正会议信息", "Add or correct its details")) + "</a></p>";
    }
  }
  function tripTeaser(c) {
    var href = "#/c/" + encodeURIComponent(c.id) + "?tab=trip";
    return '<a class="panel trip-teaser" data-sec="about" data-w="overview" href="' + href + '"><span class="eyebrow">' + esc(L("行前准备", "Before you travel")) + "</span><b>" +
      esc(L("出行准备", "Travel planning")) + "</b><small>" + esc(L("签证与邀请函、费用预算、住宿与合住、结伴出行", "Visa and invitation letter, budget, accommodation and room sharing, group travel")) + '</small><span class="trip-teaser-go">' + esc(L("开始准备 →", "Start planning →")) + "</span></a>";
  }
  // A glimpse of the programme on the overview; the full schedule lives on its own tab.
  function programmePeek(box, c, link) {
    if (!box) return;
    var empty = function () {
      box.innerHTML = '<p class="muted">' + esc(c._status === "past" ? L("该会议未在 Confeine 发布日程。", "The programme was not published on Confeine.") :
        L("主办方尚未公布日程。日程公布后将在此显示，您可收藏感兴趣的报告，报告时间或会场变更时将收到提醒。", "The organizers have not yet published the programme. Once available, it will appear here; you can save talks and will be notified of any changes to time or room.")) + "</p>" +
        (link ? '<a class="linkbtn small" href="' + esc(link) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("前往官网查看最新安排 ↗", "Visit the official website for updates ↗")) + "</a>" : "");
    };
    CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/programme").then(function (p) {
      var talks = (p.talks || []).filter(function (t) { return t.kind !== "break"; });
      if (!talks.length) return empty();
      var tz = p.tz || undefined;
      var dayOf = function (iso) { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)); } catch (e) { return iso.slice(0, 10); } };
      var time = function (iso, o) { try { return new Intl.DateTimeFormat(CN.dateLocale(), Object.assign({ timeZone: tz }, o)).format(new Date(iso)); } catch (e) { return iso.slice(11, 16); } };
      var byDay = {}; talks.forEach(function (t) { (byDay[dayOf(t.start)] = byDay[dayOf(t.start)] || []).push(t); });
      var dayKeys = Object.keys(byDay).sort();
      var keynotes = talks.filter(function (t) { return t.kind === "keynote"; });
      var picks = (keynotes.length ? keynotes : talks).slice(0, 4);
      var href = "#/c/" + encodeURIComponent(c.id) + "?tab=schedule";
      box.innerHTML = '<p class="prog-stats">' + esc([CN.Lp(dayKeys.length, "{n} 天", "{n} day", "{n} days"), CN.Lp(talks.length, "{n} 个报告", "{n} talk", "{n} talks")].concat(p.rooms.length ? [CN.Lp(p.rooms.length, "{n} 个会场", "{n} room", "{n} rooms")] : []).join(" · ")) + "</p>" +
        '<div class="prog-days">' + dayKeys.map(function (k, i) {
          var list = byDay[k], first = list[0].start, last = list[list.length - 1].end || list[list.length - 1].start;
          return '<div class="prog-day"><b>' + esc(L("第 {x1} 天", "Day {x1}", { x1: (i + 1) })) + "</b><span>" + esc(time(first, { weekday: "short", day: "numeric", month: "short" })) + "</span><small>" +
            esc(time(first, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) + "–" + time(last, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) + " · " + L("{list} 个报告", "{list} talks", { list: list.length })) + "</small></div>";
        }).join("") + "</div>" +
        '<h3 class="sub-h">' + esc(keynotes.length ? L("主旨报告", "Keynotes") : L("开场报告", "Opening sessions")) + "</h3>" +
        '<ul class="prog-picks">' + picks.map(function (t) {
          return '<li><span class="prog-when">' + esc(time(t.start, { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })) + "</span><span><b>" + esc(t.title) + "</b>" +
            (t.speakers ? "<small>" + esc(t.speakers) + "</small>" : "") + "</span></li>";
        }).join("") + "</ul>" +
        '<a class="btn ghost small" href="' + href + '">' + esc(L("查看完整日程并收藏报告 →", "View the full programme and save talks →")) + "</a>";
    }).catch(empty);
  }

  // The submission deadline that decides whether you can present: the first abstract, paper or proposal deadline still ahead.
  function nextSubmission(c) {
    return (c.deadlines || []).filter(function (d) { var k = CN.dl.category(d.type); return (k === "abstract" || k === "paper" || k === "proposal") && Date.parse(d.utc) > CN.nowMs; })
      .sort(function (a, b) { return Date.parse(a.utc) - Date.parse(b.utc); })[0] || null;
  }
  function shortDay(ms) { var d = new Date(ms); return CN.intl ? CN.dateStr(d, "ymd") : CN.lang === "zh" ? d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日" : d.getDate() + " " + CN.MON[d.getMonth()] + " " + d.getFullYear(); }
  // In the header, under the conference dates: the submission deadline, so nobody mistakes one for the other.
  /* Conferences without an official website (often university-run): the facts come from a poster, an email or a news page,
     some may still be unconfirmed, and a registration form or the organizers' email stands in for the website. */
  function noticeOf(c) { return c.notice || {}; }
  function unconfirmed(c, what) { return (noticeOf(c).unconfirmed || []).indexOf(what) >= 0; }
  function tbc(c, what) { return unconfirmed(c, what) ? ' <span class="tbc" title="' + esc(L("该信息尚待主办方确认", "Not yet confirmed by the organizers")) + '">' + esc(L("待确认", "to be confirmed")) + "</span>" : ""; }
  function contactHref(c) {
    var x = noticeOf(c).contact || "";
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) ? "mailto:" + x : CN.safeUrl(x) || "";
  }
  function contactLabel(c) {
    return /^mailto:/.test(contactHref(c)) ? L("联系主办方", "Contact the organizers") : L("报名 / 联系 ↗", "Register or enquire ↗");
  }
  function sourceLine(c) {
    var n = noticeOf(c), src = c.verifiedAt && CN.safeUrl(c.verifiedAt);
    var by = { news: L("日期已与学校发布的会议消息核对", "Dates checked against the university's announcement"), poster: L("日期已与主办方征稿海报核对", "Dates checked against the organizers' call-for-papers poster"),
      email: L("日期已与主办方通知邮件核对", "Dates checked against the organizers' announcement email"), social: L("日期已与主办方发布的消息核对", "Dates checked against the organizers' post"),
      form: L("日期已与主办方报名表单核对", "Dates checked against the organizers' registration form"), organizer: L("日期已与主办方提供的材料核对", "Dates checked against documents from the organizers") }[n.kind];
    if (!by && !src) return "";
    return '<p class="ok-line small">✓ ' + esc(by || L("日期已与官网核对", "Dates verified against the official website")) + (c.verifiedOn ? esc(L("（{date}）", " ({date})", { date: c.verifiedOn.slice(0, 10) })) : "") +
      (src ? ' <a href="' + esc(src) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("来源", "source")) + "</a>" : "") + "</p>" +
      (n.note ? '<p class="small">' + esc(n.note) + "</p>" : "") +
      ((n.unconfirmed || []).length ? '<p class="small">' + esc(L("标有“待确认”的信息尚待主办方确认，请留意更新。", "Details marked “to be confirmed” have not yet been confirmed by the organizers.")) + "</p>" : "");
  }
  function submissionLine(c) {
    var d = nextSubmission(c);
    var open = (c.deadlines || []).filter(function (x) { return CN.dl.category(x.type) === "open" && Date.parse(x.utc) > CN.nowMs; })[0];
    if (!d && !open) return "";
        return '<p class="conf-due">' + (open ? "<span>" + esc(L("投稿开放 ", "Submissions open ") + shortDay(Date.parse(open.utc))) + "</span>" : "") +
      (d ? "<span><b>" + esc(CN.dl.label(d.type) + L("：", ": ") + shortDay(Date.parse(d.utc))) + "</b>" + esc(" · " + CN.dl.leftText(Date.parse(d.utc))) + tbc(c, "deadlines") + "</span>" : "") + "</p>";
  }

  CN.views.conf = function (view, query, id) {
    view.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    CN.getConf(id).then(function (c) { if (view.isConnected) confPage(view, c, id, query); })
      .catch(function () { notFound(view, L("未找到该会议", "Conference not found")); });
  };
  function confPage(view, c, id, query) {
    var link = CN.safeUrl(c.link);
    // Search engines and link previews know this page as /conferences/<id> (server/seo.js): show that address and title.
    if (!CN.APP && (!query || !query.toString()) && /^(#\/c\/[^?]*)?$/.test(location.hash)) {
      if (location.pathname !== "/conferences/" + encodeURIComponent(id)) history.replaceState(history.state, "", "/conferences/" + encodeURIComponent(id));
      document.title = c.acronym + " " + c.year + (c.name && c.name !== c.acronym ? ": " + c.name : "") + " | Confeine";
    }
    // At the conference: the programme / my schedule and who's here / meetups have their own tabs (assets/onsite.js).
    var tab = query && CN.onsite && CN.onsite.TABS.indexOf(query.get("tab")) > 0 ? query.get("tab") : "overview";
    // "Plan your trip" is its own tab on the web: the overview is about the conference itself.
    var canTrip = c._status !== "past" && c.mode !== "online" && !!CN.tripPanel;
    // Phones (the app, and narrow browsers) split the page into sub-tabs instead of one long scroll (assets/today.js).
    var phone = !!CN.confTabs && (CN.APP || (window.matchMedia && window.matchMedia("(max-width: 640px)").matches));
    if (tab === "trip" && !canTrip) tab = "overview";
    if (tab !== "overview" && tab !== "trip" && tab !== "discuss" && !phone) { // the app shows these as sub-tabs of the full page
      view.innerHTML = '<section class="conf-hero slim">' + CN.coverHtml(c, "hero-cover") + '<div class="conf-hero-shade"></div><div class="wrap conf-hero-inner">' +
        '<a class="back" href="#/c/' + encodeURIComponent(id) + '">← ' + esc(c.acronym + " " + c.year) + "</a><h1>" + esc(c.acronym + " " + c.year) + '</h1><p class="conf-when">' +
        esc(CN.fmtRange(c) + ", " + c.start.slice(0, 4)) + '<span class="sep">·</span>' + CN.PIN + esc(CN.placeText(c)) + "</p></div></section>" +
        CN.onsite.tabStrip(c, tab) + '<div class="wrap onsite-body" id="onsite"></div>';
      if (tab === "schedule") CN.onsite.schedule($("#onsite"), c, { mine: query.get("view") === "mine" });
      else if (tab === "record") { if (CN.records) CN.records.conf($("#onsite"), c); }
      else CN.onsite.people($("#onsite"), c);
      return;
    }
    view.innerHTML =
      '<section class="conf-hero">' + CN.coverHtml(c, "hero-cover") + '<div class="conf-hero-shade"></div>' +
      '<div class="wrap conf-hero-inner"><a class="back" href="#/">← ' + esc(L("全部会议", "All conferences")) + "</a>" +
      '<div class="chips">' + CN.rankChips(c) + '<span class="chip light">' + esc(CN.fieldName(c.field, c.sub)) + "</span>" +
      (c._status === "live" ? '<span class="live-pill">' + esc(L("正在召开", "In session")) + "</span>" : c._status === "past" ? '<span class="chip light">' + esc(L("已结束", "Ended")) + "</span>" : "") + "</div>" +
      "<h1>" + esc(c.acronym + " " + c.year) + '</h1><p class="conf-full">' + esc(c.name) + "</p>" +
      (c.organizer ? '<p class="conf-org">' + esc(L("主办方：", "Organized by ") + c.organizer) + "</p>" : "") +
      '<p class="conf-when">' + esc(CN.fmtRange(c) + ", " + c.start.slice(0, 4)) + tbc(c, "dates") + '<span class="sep">·</span>' + CN.PIN + esc(CN.placeText(c)) + tbc(c, "venue") +
      (c.mode === "hybrid" ? '<span class="sep">·</span>' + esc(L("线上线下结合", "Hybrid")) : "") + "</p>" +
      submissionLine(c) +
      '<div class="conf-actions" id="att-actions"></div><p class="att-note" id="att-note" hidden></p></div></section>' +
      (CN.onsite && !phone ? CN.onsite.tabStrip(c, tab, canTrip) : "") +
      '<div class="wrap conf-grid"><div class="conf-main">' +
      '<section class="panel invite-panel" id="invite-panel" hidden></section>' +
      aboutHtml(c, link) +
      '<section class="panel" data-sec="about prepare" data-w="overview"><div class="panel-head"><h2>' + esc(L("重要日期", "Key dates")) + '</h2></div>' +
      (nextSubmission(c) ? '<p class="muted small kd-note">' + esc(L("想在会上报告，先要在投稿截止前提交摘要或论文；会议本身在 {fmtRange} 举行。", "To present, you submit an abstract or paper by the deadline first. The conference itself runs {fmtRange}.", { fmtRange: CN.fmtRange(c) })) + "</p>" : "") +
      '<ul class="deadlines key-dates" id="deadlines"></ul><div id="cfp-follow"></div></section>' +
      '<section class="panel" id="programme-panel" data-sec="about" data-w="overview"><div class="panel-head"><h2>' + esc(L("会议日程", "Programme")) + '</h2></div><div id="programme-peek"><div class="boot small"><span class="boot-sun"></span></div></div></section>' +
      (canTrip ? '<section class="panel trip-panel" id="trip-panel" data-sec="prepare" data-w="trip"></section>' : "") +
      '<section class="panel" id="groups-panel" data-sec="prepare" data-w="trip"><div class="panel-head"><h2>' + esc(L("结伴出行", "Group travel")) + "</h2>" +
      '<button class="btn sun small" type="button" id="new-group-btn">' + esc(L("发起结伴", "Create a group")) + "</button></div>" +
      '<p class="muted small">' + esc(L("与同城或同领域的学者结伴前往：协调行程、合住及会场会面。每个小组均设有群聊。", "Travel with scholars from your city or field: coordinate itineraries, shared accommodation and on-site meetings. Each group has its own chat.")) + "</p>" +
      '<form id="group-form" class="group-form" hidden>' +
      '<label class="f wide"><span>' + esc(L("小组名称", "Group name")) + '</span><input name="title" required maxlength="80" placeholder="' + esc(L("例：北京出发，12 月 8 日同一航班", "e.g. Departing Beijing on 8 December, same flight")) + '"></label>' +
      '<label class="f"><span>' + esc(L("出发城市", "Departing from")) + '</span><input name="from_city" maxlength="60"></label>' +
      '<label class="f"><span>' + esc(L("出发日期", "Departure date")) + '</span><input name="depart_date" type="date"></label>' +
      '<label class="f"><span>' + esc(L("人数上限", "Maximum members")) + '</span><input name="capacity" type="number" min="2" max="50" value="6"></label>' +
      '<label class="f wide"><span>' + esc(L("补充说明", "Notes")) + '</span><textarea name="note" rows="2" maxlength="400" placeholder="' + esc(L("行程、住宿安排、希望结识的研究方向等", "Itinerary, accommodation, research interests you would like to connect with, etc.")) + '"></textarea></label>' +
      '<div class="row-actions"><button class="btn" type="submit">' + esc(L("创建小组", "Create group")) + '</button><button class="btn ghost" type="button" id="group-cancel">' + esc(L("取消", "Cancel")) + "</button></div></form>" +
      '<div id="groups"></div></section>' +
      // Discuss: a thread per talk (slides, Q&A) and general topics, with the live chat as a tab.
      '<section class="panel forum-panel" id="discuss" data-sec="discuss" data-w="discuss"><div class="panel-head"><h2>' + esc(L("讨论", "Discussion")) + '</h2><span class="muted small">' +
        esc(c._status === "upcoming" ? L("每个报告设有独立讨论区：讲稿、提问及会后交流", "A dedicated thread for each talk: slides, questions and follow-up discussion") : L("各报告的讲稿、提问与回答", "Slides, questions and answers for each talk")) + "</span></div>" +
      '<div id="conf-forum"></div></section>' +
      '<section class="panel" data-sec="photos" data-w="overview"><div class="panel-head"><h2>' + esc(L("现场相册", "Photos and posters")) + '</h2><label class="btn ghost small upload-btn">' + esc(L("上传照片", "Upload photo")) +
      '<input type="file" id="photo-input" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label></div><div class="photo-grid" id="photos"></div></section>' +
      (CN.coachingPanel ? CN.coachingPanel(c) : "") +
      "</div>" +
      '<aside class="conf-side">' +
      '<section class="panel" data-sec="people" data-w="overview trip discuss"><div class="panel-head"><h2>' + esc(L("参会学者", "Attendees")) + '</h2><span class="muted small" id="going-count"></span></div><div id="attendees"></div></section>' +
      '<section class="panel muted small" data-sec="about" data-w="overview">' + sourceLine(c) +
      (c.imageCredit ? creditLine(c.imageCredit) : "") +
      (c.source === "inspire" ? "<p>" + esc(L("来自 INSPIRE-HEP 公开会议库（CC0），经 Confeine 审核后收录。", "Listed in the INSPIRE-HEP conference database (CC0) and reviewed by Confeine.")) + "</p>" : "") +
      (c.source === "submission" ? "<p>" + esc(L("由学者或主办方提交，经 Confeine 审核后收录。", "Submitted by a scholar or organizer and reviewed by Confeine.")) + "</p>" : "") +
      "<p>" + esc(link || !noticeOf(c).kind ? L("日期及截止时间请以官网为准；截止时间已按您所在时区显示。", "Please confirm dates on the official website. Deadlines are shown in your local time zone.") :
        L("日期及截止时间请以主办方通知为准；截止时间已按您所在时区显示。", "Please confirm dates with the organizers. Deadlines are shown in your local time zone.")) + "</p>" +
      (CN.APP ? "" : '<p><button type="button" class="linkbtn" id="ics"' + CN.gate("calendar") + ">" + esc(L("添加到我的日历", "Add to my calendar")) + "</button></p>") + "</section>" +
      (canTrip ? tripTeaser(c) : "") +
      "</aside></div>";

    // deadlines
    var now = CN.nowMs, nextSub = nextSubmission(c);
    var startMs = Date.parse(c.start + "T00:00:00"), toGo = Math.ceil((startMs - now) / 864e5);
    $("#deadlines").innerHTML = (c.deadlines || []).map(function (d) {
      var ms = Date.parse(d.utc), left = Math.floor((ms - now) / 864e5), past = ms < now, cat = CN.dl.category(d.type);
      if (cat === "open") return '<li class="kd-open"><span>' + esc(CN.dl.label(d.type)) + (d.note ? " · " + esc(d.note) : "") + "</span><b>" + esc(CN.fmtDateTime(ms)) + "</b><small>" + esc(CN.dl.leftFor(ms, cat)) + "</small></li>";
      var key = nextSub && nextSub.utc === d.utc && nextSub.type === d.type;
      return '<li class="' + (past ? "past" : left < 14 ? "soon" : "") + (key ? " kd-key" : "") + '"><span>' + esc(CN.dl.label(d.type)) +
        (d.note ? " · " + esc(d.note) : "") + (key ? ' <i class="kd-flag">' + esc(L("下一个截止", "Next due")) + "</i>" : "") + "</span><b>" + esc(CN.fmtDateTime(ms)) + "</b><small>" +
        esc(CN.dl.leftText(ms)) + "</small></li>";
    }).join("") + (c.deadlines && c.deadlines.length ? "" : '<li class="muted">' + esc(L("官网尚未公布截止日期", "No deadlines announced yet")) + "</li>") +
      '<li class="kd-conf' + (c._status === "past" ? " past" : "") + '"><span>' + esc(L("会议举办", "Conference dates")) + "</span><b>" + esc(CN.fmtRange(c) + ", " + c.start.slice(0, 4)) + "</b><small>" +
      esc(c._status === "live" ? L("正在进行", "In progress") : c._status === "past" ? L("已结束", "Ended") : L("还有 {toGo} 天", "in {toGo} days", { toGo: toGo })) + "</small></li>";
    if ($("#ics")) $("#ics").addEventListener("click", function () { icsDownload(c); });
    if ($("#coach-panel")) $("#coach-panel").addEventListener("click", function (e) { if (e.target.closest("[data-coach-open]")) CN.coachingOpen(c); });
    // Signed-out visitors on the website: one quiet line at the foot of the screen, dismissable (CN.guest.banner).
    if (!CN.me && CN.guest.banner && !CN.APP && CN.store("confeine.guestbar") !== "off") {
      var bar = document.createElement("div");
      bar.className = "guest-bar";
      bar.innerHTML = '<div class="wrap guest-bar-row"><p><b>' + esc(L("Confeine 面向学者免费开放", "Free for scholars")) + "</b> " +
        esc(L("注册后可访问会议官网、接收截稿提醒并查看参会学者。", "Register to access official websites, receive deadline reminders and view attendees.")) + "</p>" +
        '<a class="btn sun small" href="#/register?next=' + encodeURIComponent(CN.here()) + '">' + esc(L("免费注册", "Create a free account")) + "</a>" +
        '<button type="button" class="guest-bar-x" aria-label="' + esc(L("关闭", "Close")) + '">×</button></div>';
      view.appendChild(bar);
      bar.querySelector(".guest-bar-x").addEventListener("click", function () { CN.store("confeine.guestbar", "off"); bar.remove(); });
    }
    // Follow this conference series: reminders before each deadline, this year and next (assets/deadlines.js).
    var following = false;
    function renderFollow() {
      var due = nextSub ? CN.dl.label(nextSub.type) + " " + shortDay(Date.parse(nextSub.utc)) : "";
      $("#cfp-follow").innerHTML = '<button type="button" class="btn ' + (following ? "ghost" : "sun") + ' small block dl-follow-btn" id="cfp-follow-btn" aria-pressed="' + following + '">' + CN.dl.BELL +
        esc(following ? L("已开启投稿提醒", "Following submission dates") : due ? L("提醒我投稿（{due}）", "Remind me to submit ({due})", { due: due }) : L("投稿开放和截止前提醒我", "Remind me when submissions open and close")) + "</button>" +
        '<p class="muted small">' + esc(following ? L("投稿开放当天、截止前 7 天和 1 天将通过消息和邮件提醒您，下一届也会继续提醒。", "We will message and email you when submissions open and 7 days and 1 day before each deadline, and will continue for the next edition.") + " "
          : L("点“感兴趣”或“我要参加”也会收到这些提醒。", "Marking yourself Interested or Going turns these on too.") + " ") +
        '<a href="#/deadlines">' + esc(L("查看投稿日历", "View the deadline calendar")) + "</a></p>";
    }
    renderFollow();
    if (CN.me) CN.api("GET", "/api/me/cfp").then(function (s) { following = s.series.some(function (x) { return x.series === c.series; }); if (view.isConnected) renderFollow(); }).catch(function () {});
    $("#cfp-follow").addEventListener("click", function (e) {
      if (!e.target.closest("#cfp-follow-btn") || !CN.requireLogin()) return;
      CN.dl.setFollow(c.series, !following).then(function () { following = !following; renderFollow(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });

    var detail = null;
    function renderAttend() {
      var mine = detail && detail.status;
      $("#att-actions").innerHTML =
        '<button class="btn sun' + (mine === "going" ? " on" : "") + '" data-attend="going">' + esc(mine === "going" ? L("✓ 我会参加", "✓ Attending") : L("我会参加", "I will attend")) + "</button>" +
        // "I'm going" includes "interested".
        '<button class="btn glass' + (mine ? " on" : "") + '" data-attend="interested">' + esc(mine ? L("✓ 感兴趣", "✓ Interested") : L("感兴趣", "Interested")) + "</button>" +
        (link ? '<a class="btn glass" href="' + esc(link) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("官网 ↗", "Website ↗")) + "</a>" :
          contactHref(c) ? '<a class="btn glass" href="' + esc(contactHref(c)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(contactLabel(c)) + "</a>" : "") +
        (c._status !== "past" ? '<button class="btn glass" data-invite-open>' + esc(L("＋ 邀请同行", "+ Invite colleagues")) + "</button>" : "");
      // "I will attend" is a plan shared on Confeine, not a registration with the organizers: say so where it is set.
      var note = $("#att-note");
      note.hidden = mine !== "going" || c._status === "past";
      note.innerHTML = note.hidden ? "" : esc(L("这表示您计划参加，仅在 Confeine 上显示，并非主办方的正式注册。", "This shows colleagues on Confeine that you plan to attend. It is not a registration with the organizers.")) +
        (link ? ' <a href="' + esc(link) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("前往官网注册 ↗", "Register on the official website ↗")) + "</a>" :
          contactHref(c) ? ' <a href="' + esc(contactHref(c)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(contactLabel(c)) + "</a>" : "");
    }
    // My 师门 (advisors, students, 同门) and friends who are going or interested, shown above the list,
    // with a one-tap "I'll go too" and a way into their travel group.
    var circle = null, near = { people: {} };
    if (CN.me) {
      CN.api("GET", "/api/me/circle").then(function (c) { circle = c; if (detail) { renderPeople(); renderGroups(); } }).catch(function () {});
      CN.circleConfs(true).then(function (j) { near = j; if (detail) { renderPeople(); renderGroups(); } });
    }
    function circleRole(uid) {
      var has = function (l) { return l.some(function (x) { return x.id === uid; }); };
      if (circle && has(circle.advisors)) return L("我的导师", "My advisor");
      if (circle && has(circle.students)) return L("我的学生", "My student");
      if (circle && has(circle.siblings)) return L("同门", "Lab-mate");
      var p = near.people[uid];
      return p ? (p.relation ? relLabel(p.relation) : CN.circleRoleName(p.role)) : "";
    }
    // How each attendee relates to me (导师 / 学生 / 同门 / 好友 or the confirmed relation), as a small tag by
    // the name. My people come first in each list; there's no separate box, the list itself tells me.
    function relTag(u) {
      var r = circleRole(u.id);
      return r ? '<span class="me-rel r-' + ((near.people[u.id] || {}).role || "sibling") + '">' + esc(r) + "</span>" : "";
    }
    function minesFirst(list) {
      return list.filter(function (u) { return circleRole(u.id); }).concat(list.filter(function (u) { return !circleRole(u.id); }));
    }
    function renderPeople() {
      var g = minesFirst(detail.going), i = detail.interested;
      var nGoing = detail.guest ? detail.counts.going : g.length;
      var fans = detail.guest ? detail.counts.going + detail.counts.interested : g.length + i.length; // everyone going is interested too
      var iMine = i.filter(function (u) { return circleRole(u.id); }), iRest = i.filter(function (u) { return !circleRole(u.id); });
      $("#going-count").textContent = L("{nGoing} 人参加 · {fans} 人感兴趣", "{nGoing} going · {fans} interested", { nGoing: nGoing, fans: fans });
      // Guests see how many are coming, not who: names are for members (the server sends guests counts only).
      if (detail.guest) {
        $("#attendees").innerHTML = !fans ? '<p class="muted">' + esc(L("暂无学者表示参加。", "No attendees yet.")) + "</p>" :
          '<div class="guest-people"><div class="avatar-row blurred" aria-hidden="true">' +
          Array.apply(null, Array(Math.min(fans, 8))).map(function (x, k) { return '<span class="ghost-av g' + (k % 4) + '"></span>'; }).join("") + "</div>" +
          "<p>" + esc(nGoing ? CN.Lp(nGoing, "已有 {n} 位学者确认参会。注册后可查看参会名单并预约会面。", "{n} researcher has confirmed attendance. Register to view the list and arrange meetings.", "{n} researchers have confirmed attendance. Register to view the list and arrange meetings.")
            : CN.Lp(fans, "已有 {n} 位学者关注本次会议。注册后可查看名单。", "{n} researcher is following this conference. Register to view the list.", "{n} researchers are following this conference. Register to view the list.")) + "</p>" +
          '<button type="button" class="btn ghost small block"' + CN.gate("people") + ">" + esc(L("注册以查看参会学者", "Register to view attendees")) + "</button></div>";
        return;
      }
      $("#attendees").innerHTML = (g.length ? '<ul class="people">' + g.map(function (u) { return personRow(u, "", relTag(u)); }).join("") + "</ul>" :
        '<p class="muted">' + esc(L("暂无学者表示参加。点击“我会参加”，让同行了解您的行程。", "No attendees yet. Select “I will attend” to let colleagues know you will be there.")) + "</p>") +
        (i.length ? '<h3 class="sub-h">' + esc(g.length ? L("其他感兴趣的学者", "Also interested") : L("感兴趣", "Interested")) + "</h3>" +
          (iMine.length ? '<ul class="people">' + iMine.map(function (u) { return personRow(u, "", relTag(u)); }).join("") + "</ul>" : "") +
          (iRest.length ? '<div class="avatar-row">' + iRest.map(function (u) { return '<a href="#/u/' + u.id + '" title="' + esc(u.name) + '">' + CN.avatar(u, 32) + "</a>"; }).join("") + "</div>" : "") : "");
    }
    function renderGroups() {
      var gs = detail.groups;
      $("#groups").innerHTML = gs.length ? gs.map(function (g) {
        var count = g.member_count != null ? g.member_count : g.members.length, full = count >= g.capacity;
        var btn = g.joined ? '<a class="btn small" href="#/messages/' + encodeURIComponent("group:" + g.id) + '">' + esc(L("进入群聊", "Open group chat")) + '</a><button class="btn ghost small" data-leave="' + g.id + '">' + esc(L("退出", "Leave group")) + "</button>"
          : full ? '<span class="chip">' + esc(L("已满员", "Full")) + "</span>" : '<button class="btn sun small" data-join="' + g.id + '">' + esc(L("加入小组", "Join group")) + "</button>";
        var mine = g.members.filter(function (u) { return circleRole(u.id); })[0];
        var tag = mine ? '<span class="group-circle r-' + ((near.people[mine.id] || {}).role || "sibling") + '">' + esc(L("{circleRole}在这个组", "{circleRole} is in this group", { circleRole: circleRole(mine.id) })) + "</span>" : "";
        return '<article class="group' + (mine ? " has-circle" : "") + '"><div class="group-top"><h3>' + esc(g.title) + tag + "</h3><span class=\"group-cap\">" + count + "/" + g.capacity + "</span></div>" +
          '<p class="group-meta">' + (g.from_city ? esc(L("出发地：", "From ") + g.from_city) : "") + (g.from_city && g.depart_date ? " · " : "") +
          (g.depart_date ? esc(L("{depart_date} 出发", "leaves {depart_date}", { depart_date: g.depart_date })) : "") + "</p>" +
          (g.note ? '<p class="group-note">' + esc(g.note) + "</p>" : "") +
          '<div class="group-foot"><div class="avatar-row">' + g.members.map(function (u) { return '<a href="#/u/' + u.id + '" title="' + esc(u.name) + '">' + CN.avatar(u, 30) + "</a>"; }).join("") +
          '</div><div class="row-actions">' + btn + (CN.me && CN.me.id !== g.owner_id ? '<button class="linkbtn small muted" data-report="group:' + g.id + '">' + esc(L("举报", "Report")) + "</button>" : "") + "</div></div></article>";
      }).join("") : '<p class="muted empty-groups">' + esc(L("暂无结伴小组。您可以发起第一个小组。", "No travel groups yet. You can create the first one.")) + "</p>";
    }
    function renderPhotos() {
      $("#photos").innerHTML = detail.photos.length ? detail.photos.map(function (p) {
        var meIn = CN.me && p.tags.some(function (t) { return t.user.id === CN.me.id; });
        return '<figure class="photo"><a href="' + esc(CN.asset(p.file)) + '" target="_blank" rel="noopener"><img src="' + esc(CN.asset(p.file)) + '" alt="' + esc(p.caption) + '" loading="lazy"></a>' +
          "<figcaption>" + esc(p.caption || "") + ' <span class="muted">' + esc(L("上传者：", "Uploaded by ")) + '</span><a href="#/u/' + p.user.id + '">' + esc(p.user.name) + "</a>" +
          (CN.me && CN.me.id === p.user.id ? ' <button class="linkbtn" data-delphoto="' + p.id + '">' + esc(L("删除", "Delete")) + "</button>" :
            CN.me ? ' <button class="linkbtn muted" data-report="photo:' + p.id + '">' + esc(L("举报", "Report")) + "</button>" : "") + "</figcaption>" +
          '<div class="photo-tags">' + (p.tags.length ? '<span class="muted small">' + esc(L("照片中的学者：", "In this photo: ")) + "</span>" : "") +
            p.tags.map(function (t) { return tagChip(p, t); }).join("") +
            (CN.me ? (meIn ? "" : '<button class="linkbtn small" data-tagme="' + p.id + '">' + esc(L("＋ 标记本人", "+ Tag myself")) + "</button>") +
              '<button class="linkbtn small" data-tagpeer="' + p.id + '">' + esc(L("＋ 标记同行", "+ Tag a colleague")) + "</button>" : "") + "</div></figure>";
      }).join("") : '<p class="muted">' + esc(L("暂无照片。欢迎上传会场照片与同行分享。", "No photos yet. Photos from the venue are welcome.")) + "</p>";
    }
    // People a photo can be tagged with: scholars who follow this conference.
    function tagPicker(photo) {
      var tagged = {}; photo.tags.forEach(function (t) { tagged[t.user.id] = true; });
      var people = detail.going.concat(detail.interested).filter(function (u) { return !tagged[u.id] && (!CN.me || u.id !== CN.me.id); });
      if (!people.length) return '<span class="muted small">' + esc(L("仅可标记关注该会议的学者，目前暂无其他可标记的学者。", "Only scholars following this conference can be tagged. There is no one else to tag at present.")) + "</span>";
      return '<select data-tagselect="' + photo.id + '"><option value="">' + esc(L("选择照片中的同行…", "Select a colleague in the photo…")) + "</option>" +
        people.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name + (u.institution ? " · " + u.institution : "")) + "</option>"; }).join("") + "</select>";
    }
    function load() {
      return CN.api("GET", "/api/conferences/" + encodeURIComponent(id)).then(function (j) {
        detail = j; renderAttend(); renderPeople(); renderGroups(); renderPhotos(); aboutDetails(view, c, j.details);
      }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    }
    load();
    if ($("#trip-panel")) CN.tripPanel($("#trip-panel"), c);
    programmePeek($("#programme-peek"), c, link);
    // Web: show only the sections of the current tab (the app splits the page with its own sub-tabs).
    if (!phone) Array.prototype.forEach.call(view.querySelectorAll("[data-w]"), function (el) { el.hidden = el.dataset.w.split(" ").indexOf(tab) < 0; });
    if (!phone && tab === "trip") view.querySelector(".conf-grid").classList.add("trip-grid");
    CN.cleanup.push(CN.forum($("#conf-forum"), id));
    // During and after the conference the discussion matters more than travel plans: put it first.
    if (c._status === "live" || c._status === "past") { var dp = $("#discuss"), gp = $("#groups-panel"); gp.parentNode.insertBefore(dp, gp); }
    // In the app the page is split into sub-tabs: Prepare · Schedule · People · Discuss · Photos (assets/today.js).
    if (phone) { if (!CN.APP) view.classList.add("conf-phone"); CN.confTabs(view, c); }

    view.addEventListener("click", function (e) {
      var a = e.target.closest("[data-attend]");
      if (a) {
        if (!CN.requireLogin()) return;
        var cur = detail.status, st;
        // Going includes interested: un-going keeps "interested"; un-interested removes both.
        if (a.dataset.attend === "going") st = cur === "going" ? "interested" : "going";
        else {
          if (cur === "going" && !confirm(L("取消“感兴趣”将同时取消“我会参加”，是否继续？", "Removing “Interested” will also remove “Attending”. Continue?"))) return;
          st = cur ? null : "interested";
        }
        CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/attend", { status: st }).then(function (j) {
          if (j.status) CN.myAttendance[id] = j.status; else delete CN.myAttendance[id];
          CN.toast(j.status === "going" ? L("已标记为“我会参加”，您将显示在参会学者名单中。正式注册请在主办方网站完成。", "Marked as attending; you now appear in the attendee list. Please register with the organizers separately.") :
            j.status ? (cur === "going" ? L("已取消“我会参加”，保留“感兴趣”", "No longer marked as attending; still marked as interested") : L("已标记感兴趣", "Marked as interested")) : L("已取消", "Cancelled"));
          CN.refreshStats(); CN.circleConfs(true);
          if ($("#trip-panel")) $("#trip-panel").dispatchEvent(new CustomEvent("cn:attend"));
          return load();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var jn = e.target.closest("[data-join]");
      if (jn) {
        if (!CN.requireLogin()) return;
        CN.api("POST", "/api/groups/" + jn.dataset.join + "/join").then(function (j) { CN.toast(L("已加入小组", "You have joined the group")); location.hash = "#/messages/" + encodeURIComponent(j.room); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var lv = e.target.closest("[data-leave]");
      if (lv) { CN.api("POST", "/api/groups/" + lv.dataset.leave + "/leave").then(load).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return; }
      var dp = e.target.closest("[data-delphoto]");
      if (dp) { CN.api("DELETE", "/api/photos/" + dp.dataset.delphoto).then(load); return; }
      var tm = e.target.closest("[data-tagme]");
      if (tm) {
        CN.api("POST", "/api/photos/" + tm.dataset.tagme + "/tags", { user_id: CN.me.id })
          .then(function () { CN.toast(L("已标记，该照片将显示在您的主页上", "Tagged. This photo now appears on your profile.")); return load(); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var tp = e.target.closest("[data-tagpeer]");
      if (tp) {
        var photo = detail.photos.filter(function (x) { return String(x.id) === tp.dataset.tagpeer; })[0];
        if (photo) { tp.outerHTML = tagPicker(photo); var sel = view.querySelector('[data-tagselect="' + photo.id + '"]'); if (sel) sel.focus(); }
        return;
      }
      var ut = e.target.closest("[data-untag]");
      if (ut) {
        var pu = ut.dataset.untag.split(":");
        CN.api("DELETE", "/api/photos/" + pu[0] + "/tags/" + pu[1]).then(load).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var rp = e.target.closest("[data-report]");
      if (rp) { var parts = rp.dataset.report.split(":"); CN.report(parts[0], parts[1], parts[0] === "photo" ? L("照片", "photo") : L("结伴小组", "travel group")); }
    });
    // Invite peers: scholars found by name, my friends, or anyone through a link. They join my travel group.
    var picked = {};
    function openInvite() {
      if (!CN.requireLogin()) return;
      var box = $("#invite-panel"); box.hidden = false;
      var myGroup = detail && detail.groups.filter(function (g) { return g.joined; })[0];
      box.innerHTML = '<div class="panel-head"><h2>' + esc(L("邀请同行参会", "Invite colleagues to attend")) + '</h2><button class="linkbtn small" data-invite-close>' + esc(L("收起", "Close")) + "</button></div>" +
        '<div class="invite-group"><label class="f"><span>' + esc(L("以小组形式参会", "Attend as a group")) + "</span>" +
        (myGroup ? '<select name="group"><option value="mine">' + esc(L("邀请加入我的结伴小组「{title}」", "Join my travel group “{title}”", { title: myGroup.title })) + '</option><option value="none">' + esc(L("仅邀请参会，不加入小组", "Invite only, without a group")) + "</option></select>"
          : '<select name="group"><option value="new">' + esc(L("新建结伴小组，接受邀请者将自动加入", "Create a travel group; invitees who accept will join it automatically")) + '</option><option value="none">' + esc(L("仅邀请参会，不建小组", "Invite only, without a group")) + "</option></select>") +
        "</label></div>" +
        '<h3 class="sub-h">' + esc(L("站内邀请", "Invite on Confeine")) + "</h3>" +
        '<input type="search" id="invite-search" placeholder="' + esc(L("按姓名或单位搜索学者", "Search scholars by name or institution")) + '" autocomplete="off">' +
        '<ul class="pick-list" id="invite-results"></ul><p class="muted small" id="invite-circle-h" hidden>' + esc(L("我的师门", "My academic family")) + ' <button type="button" class="linkbtn small" data-pick-circle>' + esc(L("全选", "Select all")) + '</button></p><ul class="pick-list" id="invite-circle"></ul>' +
        '<p class="muted small" id="invite-friends-h">' + esc(L("我的好友", "My friends")) + '</p><ul class="pick-list" id="invite-friends"><li class="muted small">…</li></ul>' +
        '<div class="row-actions"><button class="btn sun" data-invite-send>' + esc(L("发送邀请", "Send invitations")) + '</button><span class="muted small" id="invite-count"></span></div>' +
        '<h3 class="sub-h">' + esc(L("链接邀请", "Invite by link")) + "</h3>" +
        '<p class="muted small">' + esc(L("适用于尚未注册的同事或学生：对方通过链接注册后，将自动标记为会参加该会议、加入同一小组，并与您成为好友。", "For colleagues or students not yet on Confeine: after registering through the link, they will be marked as attending this conference, join your group and be added as your friend.")) + "</p>" +
        '<div class="row-actions" id="invite-link-box"><button class="btn ghost" data-invite-link>' + esc(L("生成邀请链接", "Create invitation link")) + "</button></div>";
      picked = {};
      var cl = circle ? circle.advisors.concat(circle.students, circle.siblings) : [];
      if (cl.length) { $("#invite-circle-h").hidden = false; $("#invite-circle").innerHTML = cl.map(function (x) { return pickRow(x, circleRole(x.id)); }).join(""); }
      CN.api("GET", "/api/friends").then(function (j) {
        $("#invite-friends").innerHTML = j.friends.length ? j.friends.map(function (f) { return pickRow(f.user, relLabel(f.relation_ok ? f.relation : "")); }).join("")
          : '<li class="muted small">' + esc(L("暂无好友。可在学者主页点击“加好友”。", "No friends yet. Use “Add friend” on a scholar's profile.")) + "</li>";
      });
      $("#invite-search").focus();
      var timer;
      $("#invite-search").addEventListener("input", function (e) {
        clearTimeout(timer);
        var qv = e.target.value.trim();
        if (qv.length < 2) { $("#invite-results").innerHTML = ""; return; }
        timer = setTimeout(function () {
          CN.api("GET", "/api/users?q=" + encodeURIComponent(qv)).then(function (j) {
            $("#invite-results").innerHTML = j.users.filter(function (u) { return u.id !== CN.me.id; }).slice(0, 8).map(function (u) { return pickRow(u, ""); }).join("") ||
              '<li class="muted small">' + esc(L("未找到相关学者。未注册的同行可通过下方链接邀请。", "No results. Colleagues who are not yet registered can be invited using the link below.")) + "</li>";
          });
        }, 250);
      });
    }
    function selectCircle() {
      view.querySelectorAll("#invite-circle [data-pick]").forEach(function (x) { if (!x.disabled) { x.checked = true; picked[x.dataset.pick] = true; } });
      var n = Object.keys(picked).filter(function (k) { return picked[k]; }).length;
      $("#invite-count").textContent = n ? L("已选 {n} 人", "{n} selected", { n: n }) : "";
    }
    function pickRow(u, note) {
      var going = detail && detail.going.concat(detail.interested).some(function (x) { return x.id === u.id; });
      return '<li><label><input type="checkbox" data-pick="' + u.id + '"' + (picked[u.id] ? " checked" : "") + (going ? " disabled" : "") + ">" + CN.avatar(u, 30) +
        "<span><b>" + esc(u.name) + "</b><small>" + esc([note, u.institution].filter(Boolean).join(" · ") + (going ? L(" · 已关注该会议", " · already following") : "")) + "</small></span></label></li>";
    }
    view.addEventListener("click", function (e) {
      if (e.target.closest("[data-invite-circle]")) { openInvite(); selectCircle(); $("#invite-panel").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (e.target.closest("[data-pick-circle]")) { selectCircle(); return; }
      if (e.target.closest("[data-invite-open]")) { openInvite(); $("#invite-panel").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (e.target.closest("[data-invite-close]")) { $("#invite-panel").hidden = true; return; }
      var groupSel = view.querySelector('#invite-panel [name=group]');
      if (e.target.closest("[data-invite-send]")) {
        var ids = Object.keys(picked).filter(function (k) { return picked[k]; }).map(Number);
        if (!ids.length) { CN.toast(L("请先选择邀请对象", "Please select the people to invite"), "bad"); return; }
        CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/invites", { user_ids: ids, group: groupSel.value, group_title: L("{name} 的同行小组", "{name}'s group", { name: CN.me.name }) })
          .then(function (j) { CN.toast(L("已邀请 {sent} 人，对方接受后将加入", "{sent} invited. They will join once they accept.", { sent: j.sent })); $("#invite-panel").hidden = true; load(); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      if (e.target.closest("[data-invite-link]")) {
        CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/invite-link", { group: groupSel.value, group_title: L("{name} 的同行小组", "{name}'s group", { name: CN.me.name }) }).then(function (j) {
          var url = CN.PUBLIC_URL.replace(/\/$/, "") + "/j/" + j.token;
          var msg = L("诚邀您一同参加 {acronym} {year}，请通过 Confeine 加入：", "You are invited to attend {acronym} {year} with me. Join on Confeine: ", { acronym: c.acronym, year: c.year }) + url;
          $("#invite-link-box").innerHTML = '<input class="link-input" readonly value="' + esc(url) + '"><button class="btn small" data-copy="' + esc(url) + '">' + esc(L("复制", "Copy")) + "</button>" +
            '<a class="btn ghost small" href="https://wa.me/?text=' + encodeURIComponent(msg) + '" target="_blank" rel="noopener">WhatsApp</a>' +
            '<a class="btn ghost small" href="mailto:?subject=' + encodeURIComponent(c.acronym + " " + c.year) + "&body=" + encodeURIComponent(msg) + '">' + esc(L("邮件", "Email")) + "</a>";
          load();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var cpy = e.target.closest("[data-copy]");
      if (cpy) { (navigator.clipboard ? navigator.clipboard.writeText(cpy.dataset.copy) : Promise.reject()).then(function () { CN.toast(L("链接已复制", "Link copied")); }).catch(function () { CN.toast(cpy.dataset.copy); }); }
    });
    view.addEventListener("change", function (e) {
      var pk = e.target.closest && e.target.closest("[data-pick]");
      if (pk) {
        picked[pk.dataset.pick] = pk.checked;
        view.querySelectorAll('[data-pick="' + pk.dataset.pick + '"]').forEach(function (x) { x.checked = pk.checked; });
        var n = Object.keys(picked).filter(function (k) { return picked[k]; }).length;
        $("#invite-count").textContent = n ? L("已选 {n} 人", "{n} selected", { n: n }) : "";
        return;
      }
      var sel = e.target.closest && e.target.closest("[data-tagselect]");
      if (!sel || !sel.value) return;
      CN.api("POST", "/api/photos/" + sel.dataset.tagselect + "/tags", { user_id: +sel.value })
        .then(function () { CN.toast(L("已发送，对方确认后将显示在照片中", "Request sent. The tag will appear once confirmed.")); return load(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    $("#new-group-btn").addEventListener("click", function () { if (!CN.requireLogin()) return; $("#group-form").hidden = false; $("#group-form [name=title]").focus(); });
    $("#group-cancel").addEventListener("click", function () { $("#group-form").hidden = true; });
    $("#group-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, body = {};
      ["title", "from_city", "depart_date", "capacity", "note"].forEach(function (k) { body[k] = f[k].value; });
      CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/groups", body).then(function () {
        f.reset(); f.hidden = true; CN.toast(L("小组已创建，同行现在可以加入", "Group created. Colleagues can now join.")); CN.refreshStats(); load();
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    $("#photo-input").addEventListener("change", function (e) {
      var file = e.target.files[0]; e.target.value = "";
      if (!file || !CN.requireLogin()) return;
      var cap = "";
      CN.api("POST", "/api/conferences/" + encodeURIComponent(id) + "/photos?caption=" + encodeURIComponent(cap), undefined, file)
        .then(function () { CN.toast(L("照片已上传", "Photo uploaded")); CN.refreshStats(); load(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
  }

  /* ============================================================== scholars */
  function scholarCard(u) {
    var going = CN.remember(u.going || []).filter(function (c) { return c._status !== "past"; }).slice(0, 2);
    return '<article class="scholar">' +
      '<a class="scholar-top" href="#/u/' + u.id + '">' + CN.avatar(u, 56) + '<span><b>' + esc(u.name) +
      (u.work_domain ? ' <i class="verified" title="' + esc(L("已验证工作邮箱", "Verified work email")) + '">✓</i>' : "") +
      "</b><small>" + esc(CN.userLine(u)) + "</small><small>" + esc([CN.countryName(u.country), CN.fieldName(u.field, u.sub)].filter(Boolean).join(" · ")) + "</small></span></a>" +
      (u.metrics_verified ? '<div class="scholar-metrics"><span><b>' + CN.num(u.citations) + "</b>" + esc(L("被引", "citations")) + "</span><span><b>" + u.h_index + "</b>h-index</span><span><b>" + CN.num(u.works) + "</b>" + esc(L("论文", "papers")) + "</span></div>" : "") +
      (u.similarity && u.similarity.score != null ? '<div class="scholar-sim">' + simBadge(u.similarity) + (u.similarity.shared.length ? "<small>" + esc(L("共同研究方向：", "Shared topics: ") + u.similarity.shared.slice(0, 2).join(", ")) + "</small>" : "") + "</div>" : "") +
      ((u.topics && u.topics.length) || u.interests ? '<div class="tags">' + (u.topics.length ? u.topics.slice(0, 3) : u.interests.split(/[,，;；、]/).slice(0, 3)).map(function (t) { return "<span>" + esc(t.trim()) + "</span>"; }).join("") + "</div>" : "") +
      (going.length ? '<p class="scholar-going">' + esc(L("将参加 ", "Attending ")) + going.map(function (c) { return '<a href="#/c/' + encodeURIComponent(c.id) + '">' + esc(c.acronym + " " + c.year) + "</a>"; }).join(", ") + "</p>" : "") +
      '<div class="row-actions">' + (CN.me && CN.me.id === u.id ? '<a class="btn ghost small" href="#/me">' + esc(L("编辑资料", "Edit profile")) + "</a>" :
        '<button class="btn small" data-dm="' + u.id + '">' + esc(L("发消息", "Message")) + '</button><a class="btn ghost small" href="#/u/' + u.id + '">' + esc(L("查看主页", "View profile")) + "</a>") + "</div></article>";
  }
  CN.openDm = function (userId) {
    if (!CN.requireLogin()) return;
    CN.api("POST", "/api/dm/" + userId).then(function (j) { location.hash = "#/messages/" + encodeURIComponent(j.room); }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
  };
  document.addEventListener("click", function (e) { var b = e.target.closest("[data-dm]"); if (b) CN.openDm(b.dataset.dm); });

  var fieldOptions = CN.fieldOptions, countryOptions = CN.countryOptions;

  CN.views.scholars = function (view, query) {
    var mode = query.get("tab") === "similar" && CN.me ? "similar" : "all";
    view.innerHTML = '<div class="wrap page"><div class="page-head"><h1>' + esc(L("学者", "Scholars")) + "</h1><p class=\"muted\">" +
      esc(L("查找同领域学者，了解其研究方向与参会计划，并可直接发送消息。", "Find scholars in your field, learn about their work and conference plans, and contact them directly.")) + "</p></div>" +
      '<div class="tabs"><a href="#/scholars" class="' + (mode === "all" ? "on" : "") + '">' + esc(L("全部学者", "All scholars")) + '</a><a href="#/scholars?tab=similar" class="' + (mode === "similar" ? "on" : "") + '">' + esc(L("研究方向相近", "Similar research")) + "</a></div>" +
      '<div class="toolbar"><input id="s-q" type="search" placeholder="' + esc(L("姓名、单位或研究方向", "Name, institution or research topic")) + '">' +
      '<select id="s-field"><option value="">' + esc(L("全部领域", "All fields")) + "</option>" + fieldOptions("") + "</select>" +
      '<select id="s-country"><option value="">' + esc(L("全部国家和地区", "All countries")) + "</option>" + countryOptions("") + "</select></div>" +
      '<div class="scholar-grid" id="s-list"><p class="muted">…</p></div></div>';
    if (query.get("tab") === "similar" && !CN.me) CN.toast(L("登录并完善研究方向后，可查找研究方向相近的学者", "Sign in and add your research interests to find scholars with similar work"));
    function load() {
      var p = new URLSearchParams();
      if ($("#s-q").value.trim()) p.set("q", $("#s-q").value.trim());
      if ($("#s-field").value) p.set("field", $("#s-field").value);
      if ($("#s-country").value) p.set("country", $("#s-country").value);
      if (mode === "similar") p.set("sort", "similar");
      CN.api("GET", "/api/users?" + p).then(function (j) {
        $("#s-list").innerHTML = j.users.length ? j.users.map(scholarCard).join("") :
          '<div class="empty"><h3>' + esc(mode === "similar" ? L("暂未找到研究方向相近的学者", "No scholars with similar interests found yet") : L("没有符合条件的学者", "No matching scholars")) + "</h3><p>" +
          esc(mode === "similar" ? L("在个人资料中填写研究兴趣并导入论文，可提高匹配准确度。", "Add research interests and import your publications to improve matching.") : L("欢迎邀请同事加入。", "You are welcome to invite your colleagues.")) + "</p></div>";
      }).catch(function (e) { $("#s-list").innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    var t;
    $("#s-q").addEventListener("input", function () { clearTimeout(t); t = setTimeout(load, 250); });
    $("#s-field").addEventListener("change", load);
    $("#s-country").addEventListener("change", load);
    load();
  };

  /* =========================================================== leaderboard */
  CN.views.rank = function (view, query) {
    var metric = query.get("metric") || "citations", field = query.get("field") || "", country = query.get("country") || "";
    var METRICS = [["citations", L("总被引", "Citations")], ["h_index", "h-index"], ["i10_index", "i10-index"], ["works", L("论文数", "Papers")]];
    view.innerHTML = '<div class="wrap page"><div class="rank-hero"><div><p class="eyebrow">' + esc(L("学者排行", "Leading scholars")) + "</p><h1>" + esc(L("学者影响力排行榜", "Scholar impact leaderboard")) + "</h1>" +
      '<p class="muted">' + esc(L("排名仅依据从 OpenAlex 开放学术数据库导入的数据，任何人均无法手动修改。导入您的学术成果，即可查看在本领域中的排名。", "Rankings use only data imported from the OpenAlex open database and cannot be edited manually. Import your publications to see your position in your field.")) + "</p></div>" +
      (CN.me ? '<a class="btn sun" href="#/me#import">' + esc(L("导入学术成果", "Import my publications")) + "</a>" : '<a class="btn sun" href="#/register">' + esc(L("加入排行榜", "Join the leaderboard")) + "</a>") + "</div>" +
      '<div class="tabs">' + METRICS.map(function (m) { return '<a class="' + (metric === m[0] ? "on" : "") + '" href="#/rank?metric=' + m[0] + (field ? "&field=" + encodeURIComponent(field) : "") + (country ? "&country=" + country : "") + '">' + esc(m[1]) + "</a>"; }).join("") + "</div>" +
      '<div class="toolbar">' + CN.fieldPicker(field, { id: "r-field", name: "field", any: L("全部领域", "All fields") }) +
      '<select id="r-country"><option value="">' + esc(L("全球", "Worldwide")) + "</option>" + countryOptions(country) + "</select></div>" +
      '<ol class="board" id="board"><li class="muted">…</li></ol></div>';
    function go() {
      var p = new URLSearchParams({ metric: metric });
      var fv = $("#r-field input").value; if (fv) p.set("field", fv);
      if ($("#r-country").value) p.set("country", $("#r-country").value);
      location.hash = "#/rank?" + p;
    }
    $("#r-field").addEventListener("change", go);
    $("#r-country").addEventListener("change", go);
    var p = new URLSearchParams({ metric: metric });
    if (field) { var fp = field.split(":"); p.set("field", fp[0]); if (fp[1]) p.set("sub", fp[1]); }
    if (country) p.set("country", country);
    CN.api("GET", "/api/leaderboard?" + p).then(function (j) {
      var label = METRICS.find(function (m) { return m[0] === metric; })[1];
      $("#board").innerHTML = j.users.length ? j.users.map(function (u) {
        var going = CN.remember(u.going || []).filter(function (c) { return c._status !== "past"; })[0];
        return '<li class="board-row' + (u.rank <= 3 ? " medal m" + u.rank : "") + (CN.me && CN.me.id === u.id ? " me" : "") + '"><span class="board-rank">' + u.rank + "</span>" +
          '<a class="board-who" href="#/u/' + u.id + '">' + CN.avatar(u, 48) + "<span><b>" + esc(u.name) + (u.work_domain ? ' <i class="verified">✓</i>' : "") + "</b><small>" +
          esc([CN.userLine(u), CN.countryName(u.country)].filter(Boolean).join(" · ")) + "</small>" +
          (going ? '<small class="board-going">' + esc(L("即将参加 ", "Attending ")) + esc(going.acronym + " " + going.year) + "</small>" : "") + "</span></a>" +
          '<span class="board-num"><b>' + esc(metric === "citations" || metric === "works" ? CN.num(u[metric]) : u[metric]) + "</b><small>" + esc(label) + "</small></span></li>";
      }).join("") : '<li class="empty"><h3>' + esc(L("该榜单暂无数据", "No entries yet")) + "</h3><p>" + esc(L("欢迎成为第一位导入学术成果的学者。", "Be the first to import your publications.")) + "</p></li>";
    }).catch(function (e) { $("#board").innerHTML = '<li class="muted">' + esc(CN.errText(e)) + "</li>"; });
  };

  /* =============================================================== profile */
  var SOCIAL = [
    ["scholar_url", "Google Scholar"], ["orcid", "ORCID"], ["researchgate", "ResearchGate"], ["homepage", L("个人主页", "Homepage")],
    ["linkedin", "LinkedIn"], ["twitter", "X"], ["facebook", "Facebook"], ["instagram", "Instagram"],
  ];
  CN.views.user = function (view, query, id) {
    view.innerHTML = '<div class="wrap page"><p class="muted">…</p></div>';
    CN.api("GET", "/api/users/" + id).then(function (j) {
      var u = j.user, self = CN.me && CN.me.id === u.id;
      var links = SOCIAL.map(function (s) {
        var v = u[s[0]]; if (!v) return "";
        var href = s[0] === "orcid" ? "https://orcid.org/" + v : CN.safeUrl(v);
        return href ? '<a class="social" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(SOCIAL_LABEL(s)) + "</a>" : "";
      }).join("") + (u.wechat ? '<span class="social">' + esc(L("微信 ", "WeChat ") + u.wechat) + "</span>" : "");
      var shareUrl = CN.PUBLIC_URL.replace(/\/$/, "") + "/#/u/" + u.id;
      var shareText = L("{name} 在 Confeine 的学术主页", "{name} on Confeine", { name: u.name });
      var upcoming = CN.remember(j.attendance.map(function (a) { return a.conf; }).filter(Boolean)).filter(function (c) { return c._status !== "past"; });
      upcoming.sort(function (a, b) { return a.start.localeCompare(b.start); });
      view.innerHTML = '<div class="profile-band"><div class="wrap profile-head">' + CN.avatar(u, 112) +
        '<div class="profile-id"><h1>' + esc(u.name) + (u.is_demo ? ' <span class="chip">' + esc(L("示例账号", "Demo account")) + "</span>" : "") + "</h1>" +
        '<p class="profile-line">' + esc(CN.userLine(u)) + "</p>" +
        '<p class="profile-line muted">' + esc([u.city, CN.countryName(u.country), CN.fieldName(u.field, u.sub),
          j.friend_count ? CN.Lp(j.friend_count, "{n} 位好友", "{n} friend", "{n} friends") : ""].filter(Boolean).join(" · ")) + "</p>" +
        lineageLink(j.relations, u, self) +
        (u.work_domain ? '<p class="verified-line"><i class="verified">✓</i> ' + esc(L("已验证工作邮箱 @{work_domain}", "Verified work email @{work_domain}", { work_domain: u.work_domain })) + "</p>" : "") +
        '<div class="socials">' + links + "</div></div>" +
        '<div class="profile-actions">' + (self ? '<a class="btn" href="#/me">' + esc(L("编辑资料", "Edit profile")) + '</a><a class="btn ghost" href="#/friends">' + esc(L("我的好友", "My friends")) + '</a><a class="btn ghost" href="#/card">' + esc(L("我的名片", "My card")) + "</a>" + (CN.feature("enterprise") ? '<a class="btn ghost" href="#/consulting">' + esc(L("付费咨询", "Paid consultations")) + "</a>" : "") :
          (CN.blocked[u.id] ? "" : '<button class="btn sun" data-dm="' + u.id + '">' + esc(L("发消息", "Message")) + "</button>" + friendButtons(j.friendship, u.id))) +
        '<div class="share"><span class="muted small">' + esc(L("分享主页", "Share profile")) + '</span>' +
        '<a href="https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(shareUrl) + '" target="_blank" rel="noopener">Facebook</a>' +
        '<a href="https://x.com/intent/post?url=' + encodeURIComponent(shareUrl) + "&text=" + encodeURIComponent(shareText) + '" target="_blank" rel="noopener">X</a>' +
        '<a href="https://www.linkedin.com/sharing/share-offsite/?url=' + encodeURIComponent(shareUrl) + '" target="_blank" rel="noopener">LinkedIn</a>' +
        '<button type="button" class="linkbtn" id="copy-link">' + esc(L("复制链接", "Copy link")) + "</button></div>" +
        (!self && CN.me ? '<div class="share"><button type="button" class="linkbtn small muted" id="block-btn">' + esc(CN.blocked[u.id] ? L("取消拉黑", "Unblock") : L("拉黑", "Block")) +
          '</button><button type="button" class="linkbtn small muted" id="report-user">' + esc(L("举报", "Report")) + "</button></div>" : "") + "</div>" +
        "</div></div>" +
        '<div class="wrap profile-grid"><div class="profile-main">' +
        '<section class="panel metrics-panel">' + (u.metrics_verified ?
          '<div class="metrics"><div><b>' + CN.num(u.citations) + "</b><span>" + esc(L("总被引", "Citations")) + "</span></div><div><b>" + u.h_index + "</b><span>h-index</span></div>" +
          "<div><b>" + u.i10_index + "</b><span>i10-index</span></div><div><b>" + CN.num(u.works) + "</b><span>" + esc(L("论文", "Papers")) + "</span></div></div>" +
          '<p class="muted small">' + (u.rank && u.rank.overall ? esc(L("全站第 {overall} 名", "#{overall} overall", { overall: u.rank.overall })) + (u.rank.field ? esc(L(" · {fieldName}第 {field} 名", " · #{field} in {fieldName}", { field: u.rank.field, fieldName: CN.fieldName(u.field) })) : "") + " · " : "") +
          esc(L("数据来源：OpenAlex", "Data from OpenAlex")) + (u.metrics_updated ? esc(L("，更新于 ", ", updated ") + u.metrics_updated.slice(0, 10)) : "") + "</p>"
          : '<p class="muted">' + esc(self ? L("尚未导入学术成果。导入后将显示被引次数与 h 指数，并可进入排行榜。", "No publications imported yet. Once imported, citations and h-index will be shown and you will appear on the leaderboard.") : L("该学者尚未导入学术成果。", "This scholar has not yet imported publications.")) + "</p>" +
          (self ? '<a class="btn sun" href="#/me#import">' + esc(L("导入学术成果", "Import publications")) + "</a>" : "")) + "</section>" +
        (u.similarity && u.similarity.score != null ? '<section class="panel sim-panel"><div class="sim-ring" style="--p:' + u.similarity.score + '"><b>' + u.similarity.score + '%</b></div><div><h2>' +
          esc(L("研究方向相似度", "Research similarity")) + "</h2>" + (u.similarity.shared.length ? '<p class="muted small">' + esc(L("共同方向", "Shared topics")) + '</p><div class="tags">' + u.similarity.shared.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>" :
          '<p class="muted small">' + esc(L("暂无明显的共同研究方向。", "No significant shared topics.")) + "</p>") + "</div></section>" : "") +
        (u.bio || u.interests || u.topics.length ? '<section class="panel"><h2>' + esc(L("研究方向", "Research interests")) + "</h2>" + (u.bio ? '<p class="bio">' + esc(u.bio) + "</p>" : "") +
          '<div class="tags">' + u.topics.concat(u.interests ? u.interests.split(/[,，;；、]/) : []).filter(function (x, i, all) {
            x = (x || "").trim().toLowerCase();
            return x && all.findIndex(function (y) { return (y || "").trim().toLowerCase() === x; }) === i;
          }).slice(0, 14).map(function (t) { return "<span>" + esc(t.trim()) + "</span>"; }).join("") + "</div></section>" : "") +
        togetherPanel(j.together, u, j.friendship && j.friendship.status === "friends") +
        (j.photos.length ? '<section class="panel"><h2>' + esc(self ? L("我的参会照片", "My conference photos") : L("参会照片", "Conference photos")) + ' <small class="muted">' + j.photos.length + "</small></h2>" + photoGrid(j.photos) + "</section>" : "") +
        '<div id="profile-talks"></div>' +
        '<section class="panel"><h2>' + esc(L("学术成果", "Publications")) + ' <small class="muted">' + j.publications.length + "</small></h2>" +
        (j.publications.length ? '<ol class="pubs">' + j.publications.map(function (p) {
          var href = CN.safeUrl(p.url);
          return "<li>" + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(p.title) + "</a>" : "<span>" + esc(p.title) + "</span>") +
            "<small>" + esc([p.venue, p.year].filter(Boolean).join(" · ")) + (p.citations ? '<em>' + esc(L("被引 {n}", "{n} citations", { n: CN.num(p.citations) })) + "</em>" : "") + "</small></li>";
        }).join("") + "</ol>" : '<p class="muted">' + esc(L("暂无", "None")) + "</p>") + "</section></div>" +
        '<aside class="profile-side">' +
        (u.contact ? '<section class="panel"><h2>' + esc(L("联系方式", "Contact")) + '</h2><p class="copyable">' + esc(u.contact.work_email) + (u.contact.verified ? ' <i class="verified">✓</i>' : "") + "</p></section>" :
          !CN.me ? '<section class="panel muted small"><p>' + esc(L("登录后可查看学者的工作邮箱。", "Sign in to view scholars' work email addresses.")) + "</p></section>" : "") +
        '<section class="panel"><h2>' + esc(L("将要参加的会议", "Upcoming conferences")) + "</h2>" + (upcoming.length ? '<ul class="mini-confs">' + upcoming.map(function (c) {
          return '<li><a href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c, "mini") + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span></a></li>";
        }).join("") + "</ul>" : '<p class="muted small">' + esc(L("暂无参会计划", "No conferences yet")) + "</p>") + "</section></aside></div>";
      if (CN.records) CN.records.profileTalks($("#profile-talks"), u);
      if (!self && CN.consultButton && CN.feature("enterprise") && !CN.blocked[u.id]) CN.consultButton(view.querySelector(".profile-actions"), u.id);
      var bb = $("#block-btn");
      if (bb) bb.addEventListener("click", function () {
        var on = !CN.blocked[u.id];
        CN.api(on ? "POST" : "DELETE", "/api/blocks/" + u.id).then(function () {
          CN.toast(on ? L("已拉黑。对方将无法向您发送消息，您也将不再看到对方。", "Blocked. This person can no longer message you, and you will no longer see them.") : L("已取消拉黑", "Unblocked"));
          return CN.refreshUnread();
        }).then(function () { if (on) location.hash = "#/scholars"; else CN.views.user(view, query, id); });
      });
      var ru = $("#report-user");
      if (ru) ru.addEventListener("click", function () { CN.report("user", u.id, u.name); });
      var reload = function () { CN.views.user(view, query, id); };
      view.addEventListener("click", function (e) {
        var fb = e.target.closest("[data-friend]");
        if (!fb) return;
        var act = fb.dataset.friend;
        if (act === "remove" && !confirm(L("确定删除该好友吗？", "Remove this friend?"))) return;
        var call = act === "add" || act === "accept" ? CN.api("POST", "/api/friends/" + u.id, {})
          : act === "confirm" ? CN.api("POST", "/api/friends/" + u.id + "/relation/confirm") : CN.api("DELETE", "/api/friends/" + u.id);
        call.then(function () {
          CN.toast({ add: L("好友请求已发送", "Friend request sent"), accept: L("已成为好友", "You are now friends"), confirm: L("已确认", "Confirmed"),
            cancel: L("已撤回", "Request withdrawn"), decline: L("已忽略", "Ignored"), remove: L("已删除好友", "Friend removed") }[act]);
          CN.refreshUnread(); reload();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      });
      bindRelPicker(view, reload);
      var fp = $("#friend-photo");
      if (fp) fp.addEventListener("change", function (e) {
        var file = e.target.files[0]; e.target.value = "";
        if (!file) return;
        CN.api("POST", "/api/friends/" + u.id + "/photos", undefined, file)
          .then(function () { CN.toast(L("已上传，等待对方确认", "Uploaded. Awaiting confirmation.")); reload(); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      });
      var cp = $("#copy-link");
      if (cp) cp.addEventListener("click", function () {
        (navigator.clipboard ? navigator.clipboard.writeText(shareUrl) : Promise.reject()).then(function () { CN.toast(L("链接已复制", "Link copied")); })
          .catch(function () { CN.toast(shareUrl); });
      });
    }).catch(function (e) { notFound(view, e.status === 404 ? L("未找到该学者", "Scholar not found") : CN.errText(e)); });
  };
  function SOCIAL_LABEL(s) { return s[1]; }

  /* ================================================================ editor */
  // Phone browsers: "Me" is a grouped menu; each settings group opens as its own short page (#/me?part=…).
  var ME_PARTS = {
    profile: ["个人资料", "Profile"], import: ["学术成果", "Publications"], contact: ["联系方式", "Contact"],
    email: ["邮件提醒", "Email reminders"], lineage: ["谱系可见性", "Lineage visibility"], privacy: ["密码、拉黑与注销", "Password, blocking and account"] };
  function phoneMe(view, u, query) {
    if (!(CN.phoneWeb && CN.phoneWeb())) return "";
    var part = query.get("part") || (query.get("section") === "import" ? "import" : "");
    if (!ME_PARTS[part]) {
      var pend = CN.pending || {};
      var item = function (href, label, extra, attr) {
        return '<a class="m-li" href="' + href + '"' + (attr || "") + "><span>" + esc(label) + "</span>" + (extra ? "<em>" + esc(extra) + "</em>" : "") + '<i aria-hidden="true">›</i></a>';
      };
      var grp = function (title, items) { return '<section class="m-group">' + (title ? "<h2>" + esc(title) + "</h2>" : "") + items.join("") + "</section>"; };
      view.innerHTML = '<div class="m-me">' +
        '<a class="m-me-head" href="#/u/' + u.id + '">' + CN.avatar(u, 60) + '<span><b>' + esc(u.name) + "</b><small>" + esc(CN.userLine(u) || L("完善资料，让同行找到您", "Complete your profile so peers can find you")) + "</small></span><em>" + esc(L("主页", "Profile")) + " ›</em></a>" +
        grp(L("我的学术圈", "My circle"), [item("#/card", L("电子名片", "Digital card")), item("#/friends", L("好友", "Friends"), pend.friends ? L("{friends} 个请求", "{friends} requests", { friends: pend.friends }) : ""),
          item("#/tree/" + u.id, L("学术谱系", "Academic Lineage")), item("#/suggest", L("可能认识的人", "People you may know"))]) +
        grp(CN.feature("enterprise") ? L("参会与合作", "Conferences and collaboration") : L("参会", "Conferences"), [item("#/records", L("参会档案", "Conference records"))].concat(CN.feature("enterprise") ? [
          item("#/collab", L("企业合作邀请", "Industry collaboration"), pend.collab ? L("{collab} 项待回复", "{collab} to answer", { collab: pend.collab }) : ""),
          item("#/consulting", L("付费咨询", "Paid consultations"), pend.consult ? L("{consult} 项待处理", "{consult} to handle", { consult: pend.consult }) : ""), item("#/consults", L("我预约的咨询", "My bookings"))] : [])) +
        grp(L("设置", "Settings"), Object.keys(ME_PARTS).map(function (k) { return item("#/me?part=" + k, L(ME_PARTS[k][0], ME_PARTS[k][1])); })) +
        grp("", [item("#/rank", L("学者排行榜", "Leaderboard")), item("#/organizers", L("主办方登记会议", "For organizers")), item("#/support", L("帮助与支持", "Help & support")), item("#/feedback", L("意见反馈", "Send feedback")), item("#/about", L("关于 Confeine", "About Confeine")),
          '<button type="button" class="m-li" data-mlang="1"><span>' + esc(L("语言", "Language")) + "</span><em>" + esc(CN.langInfo().name) + '</em><i aria-hidden="true">›</i></button>',
          '<button type="button" class="m-li danger" data-mout="1"><span>' + esc(L("退出登录", "Sign out")) + "</span></button>"]) + "</div>";
      view.addEventListener("click", function (e) {
        if (e.target.closest("[data-mlang]")) CN.openLangPicker(CN.langChanged);
        if (e.target.closest("[data-mout]")) { var o = $("#logout"); if (o) o.click(); }
      });
      return null;
    }
    var page = view.querySelector(".page");
    page.classList.add("m-me-part");
    page.querySelector(".page-head").innerHTML = '<a class="m-back" href="#/me">‹ ' + esc(L("我", "Me")) + "</a><h1>" + esc(L(ME_PARTS[part][0], ME_PARTS[part][1])) + "</h1>";
    view.querySelectorAll(".me-part").forEach(function (el) { el.classList.toggle("off", el.dataset.part !== part); });
    var form = $("#profile-form");
    form.hidden = !form.querySelector('.me-part[data-part="' + part + '"]');
    return part;
  }

  CN.views.me = function (view, query) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/me"); return; }
    var u = CN.me;
    if (query.get("verified") === "1") CN.toast(L("工作邮箱已验证", "Work email verified"));
    if (query.get("verified") === "0") CN.toast(L("验证链接无效或已过期", "This verification link is invalid or has expired"), "bad");
    function input(name, label, val, attrs, hint) {
      return '<label class="f' + (attrs && attrs.indexOf("wide") >= 0 ? " wide" : "") + '"><span>' + esc(label) + '</span><input name="' + name + '" value="' + esc(val || "") + '" ' + (attrs || "").replace("wide", "") + ">" +
        (hint ? "<small>" + esc(hint) + "</small>" : "") + "</label>";
    }
    var fieldSel = u.field ? (u.sub ? u.field + ":" + u.sub : u.field) : "";
    view.innerHTML = '<div class="wrap page narrow"><div class="page-head"><h1>' + esc(L("我的学术名片", "My academic profile")) + '</h1><p class="muted">' +
      esc(L("资料越完整，越便于同行找到您，研究方向匹配也越准确。", "A complete profile helps colleagues find you and improves research matching.")) +
      '</p><a class="linkbtn" href="#/u/' + u.id + '">' + esc(L("查看我的公开主页 →", "View my public profile →")) + "</a></div>" +

      '<form id="profile-form" class="panel form-grid">' +
      '<div class="me-part" data-part="profile"><div class="avatar-edit wide">' + CN.avatar(u, 88) + '<label class="btn ghost small">' + esc(L("上传头像", "Upload photo")) + '<input type="file" id="avatar-input" accept="image/png,image/jpeg,image/webp" hidden></label>' +
      '<small class="muted">' + esc(L("建议使用清晰的正面照片", "A clear, front-facing photo is recommended")) + "</small></div>" +
      '<div class="wide">' + CN.autofillBox("me-autofill", u.orcid || u.homepage) + "</div>" +
      '<h2 class="wide">' + esc(L("基本信息", "Basic information")) + "</h2>" +
      input("name", L("真实姓名", "Full name"), u.name, 'required maxlength="80"') +
      input("title", L("职位", "Position"), u.title, 'maxlength="60" placeholder="' + esc(L("教授、副教授、博士后、博士生…", "Professor, Postdoc, PhD student…")) + '"') +
      input("institution", L("任职学校 / 机构", "Institution"), u.institution, 'maxlength="120"') +
      '<label class="f"><span>' + esc(L("所在国家 / 地区", "Country / region")) + '</span><select name="country"><option value="">—</option>' + countryOptions(u.country) + "</select></label>" +
      input("city", L("城市", "City"), u.city, 'maxlength="60"') +
      '<div class="f"><span>' + esc(L("研究领域", "Field")) + "</span>" + CN.fieldPicker(fieldSel) + "</div>" +
      '<h2 class="wide">' + esc(L("研究方向", "Research interests")) + "</h2>" +
      input("interests", L("研究兴趣（用逗号分隔）", "Research interests (comma separated)"), u.interests, 'wide maxlength="200" placeholder="' + esc(L("例：计算机视觉, 联邦学习, 医学影像", "e.g. computer vision, federated learning, medical imaging")) + '"', L("用于为您匹配研究方向相近的学者。中英文均可，使用英文术语可更准确地匹配国际学者。", "Used to match you with scholars working on similar topics. English terms give the best results with international colleagues.")) +
      '<label class="f wide"><span>' + esc(L("个人简介", "Bio")) + '</span><textarea name="bio" rows="3" maxlength="600">' + esc(u.bio) + "</textarea></label>" +
      '</div><div class="me-part" data-part="contact"><h2 class="wide">' + esc(L("联系方式", "Contact")) + "</h2>" +
      '<label class="f"><span>' + esc(L("登录邮箱", "Sign-in email")) + '</span><input value="' + esc(u.email) + '" disabled></label>' +
      '<label class="f"><span>' + esc(L("工作邮箱", "Work email")) + '</span><input name="work_email" type="email" value="' + esc(u.work_email) + '" maxlength="200" placeholder="name@university.edu">' +
      '<small id="we-status">' + (u.work_email ? (u.work_email_verified ? '<i class="verified">✓</i> ' + esc(L("已验证", "Verified")) : esc(L("未验证 · ", "Not verified · ")) + '<button type="button" class="linkbtn" id="verify-btn">' + esc(L("发送验证邮件", "Send verification email")) + "</button>") : esc(L("验证后，主页将显示“已验证 @单位域名”", "Once verified, your profile will display your institution's domain"))) + "</small></label>" +
      '<label class="f-check wide"><input type="checkbox" name="show_email"' + (u.show_email ? " checked" : "") + "><span>" + esc(L("允许已登录的学者查看我的工作邮箱", "Allow signed-in scholars to see my work email")) + "</span></label>" +
      input("wechat", L("微信号", "WeChat ID"), u.wechat, 'maxlength="40"') +
      '</div><div class="me-part" data-part="email"><h2 class="wide">' + esc(L("邮件提醒", "Email reminders")) + "</h2>" +
      '<p class="muted small wide">' + esc(L("当有人邀请您参会、添加好友或请求确认，而您尚未在网站上处理时，我们将向您的登录邮箱发送提醒。多条提醒将合并发送，每 6 小时最多一封。", "If you receive an invitation, a friend request or a confirmation request and have not yet responded on the site, a reminder will be sent to your sign-in email. Reminders are combined, with at most one email every 6 hours.")) +
        (u.email_enabled === false ? " " + esc(L("（网站邮件服务开通后生效。）", "(Emails will be sent once the mail service is configured.)")) : "") + "</p>" +
      [["invite", L("参会邀请", "Conference invitations")], ["friend", L("好友请求", "Friend requests")],
        ["relation", L("关系确认（导师、学生、同事等，以及学术谱系认领）", "Relationship confirmations (advisor, student, colleague…, and lineage claims)")], ["photo", L("照片标记", "Photo tags")],
        ["deadline", L("投稿开放和截止提醒（关注、要参加或感兴趣的会议）", "Submission opening and deadline reminders (conferences you follow, attend or are interested in)")],
        ["newconf", L("我订阅的研究方向有新会议（在“截稿日历”里选择方向）", "New conferences in my fields (choose fields on the Deadlines page)")],
        ["forum", L("讨论区：他人回复我、@我、报告人回答我的提问、请求我确认报告人身份", "Discussions: replies, mentions, answers from speakers, and requests to confirm me as a speaker")], ["meet", L("会场约见请求", "Meeting requests at conferences")]].map(function (k) {
        return '<label class="f-check wide"><input type="checkbox" name="email_' + k[0] + '"' + (!u.email_prefs || u.email_prefs[k[0]] ? " checked" : "") + "><span>" + esc(k[1]) + "</span></label>";
      }).join("") +
      '</div><div class="me-part" data-part="lineage"><h2 class="wide">' + esc(L("学术谱系", "Academic Lineage")) + "</h2>" +
      '<p class="muted small wide">' + esc(L("经双方确认的导师与学生将显示在您的学术谱系中，您可设置其他人是否可见。", "Advisors and students confirmed by both sides appear in your academic lineage. You can choose what others see.")) + "</p>" +
      '<div class="f wide"><span>' + esc(L("我的届次（研究生或博士入学年份及学位）", "My cohort (year I began my graduate degree)")) + '</span><div class="reg-cohort">' + cohortSelects(u.cohort, u.degree) + "</div></div>" +
      '<label class="f-check wide"><input type="checkbox" name="show_advisors"' + (u.show_advisors ? " checked" : "") + "><span>" + esc(L("允许他人查看我的导师", "Allow others to see my advisors")) + "</span></label>" +
      '<label class="f-check wide"><input type="checkbox" name="show_students"' + (u.show_students ? " checked" : "") + "><span>" + esc(L("允许他人查看我的学生", "Allow others to see my students")) + "</span></label>" +
      '</div><div class="me-part" data-part="profile"><h2 class="wide">' + esc(L("学术主页与社交账号", "Academic and social links")) + "</h2>" +
      input("scholar_url", "Google Scholar", u.scholar_url, 'placeholder="https://scholar.google.com/citations?user=…"') +
      input("orcid", "ORCID", u.orcid, 'placeholder="0000-0000-0000-0000"') +
      input("researchgate", "ResearchGate", u.researchgate, 'placeholder="https://www.researchgate.net/profile/…"') +
      input("homepage", L("个人主页", "Homepage"), u.homepage, 'placeholder="https://"') +
      input("linkedin", "LinkedIn", u.linkedin, 'placeholder="https://www.linkedin.com/in/…"') +
      input("twitter", "X / Twitter", u.twitter, 'placeholder="https://x.com/…"') +
      input("facebook", "Facebook", u.facebook, 'placeholder="https://www.facebook.com/…"') +
      input("instagram", "Instagram", u.instagram, 'placeholder="https://www.instagram.com/…"') +
      '</div><div class="row-actions wide sticky-save"><button class="btn sun" type="submit">' + esc(L("保存资料", "Save profile")) + "</button></div></form>" +

      '<div class="me-part" data-part="import"><section class="panel" id="import"><h2>' + esc(L("导入学术成果", "Import publications")) + '</h2><p class="muted small">' +
      esc(L("Google Scholar 未提供公开接口，我们从 OpenAlex（收录逾 2.5 亿篇论文的开放学术数据库）导入您的论文、被引次数和 h 指数。仅导入的数据计入排行榜。", "Google Scholar does not offer a public API, so publications, citations and h-index are imported from OpenAlex, an open database of more than 250 million works. Only imported metrics count towards the leaderboard.")) + "</p>" +
      (u.openalex_id ? '<p class="ok-line">✓ ' + esc(L("已关联 OpenAlex 作者 {openalex_id}：被引 {num}，h 指数 {h_index}", "Linked to OpenAlex author {openalex_id}: {num} citations, h-index {h_index}", { openalex_id: u.openalex_id, num: CN.num(u.citations), h_index: u.h_index })) +
        ' <button class="linkbtn" type="button" id="refresh-oa">' + esc(L("重新同步", "Sync again")) + "</button></p>" : "") +
      '<form id="oa-form" class="inline-form"><input id="oa-q" type="search" value="' + esc(u.name) + '" placeholder="' + esc(L("请输入您发表论文时使用的英文姓名", "Your name as it appears on your publications")) + '"><button class="btn" type="submit">' + esc(L("查找", "Find")) + "</button></form>" +
      '<ul class="oa-results" id="oa-results"></ul></section>' +

      '<section class="panel"><h2>' + esc(L("我的论文", "My publications")) + '</h2><ul class="my-pubs" id="my-pubs"></ul>' +
      '<form id="pub-form" class="inline-form wrapy"><input name="title" required maxlength="300" placeholder="' + esc(L("手动添加：论文标题", "Add manually: title")) + '"><input name="venue" maxlength="200" placeholder="' + esc(L("期刊 / 会议", "Venue")) + '">' +
      '<input name="year" type="number" min="1900" max="2100" placeholder="' + esc(L("年份", "Year")) + '"><input name="url" maxlength="500" placeholder="https://"><button class="btn ghost" type="submit">' + esc(L("添加", "Add")) + "</button></form></section>" +
      '</div><div class="me-part" data-part="privacy"><section class="panel"><h2>' + esc(L("已拉黑的学者", "Blocked scholars")) + '</h2><ul class="admin-list" id="blocked-list">' + ((CN.blockedList || []).length ? CN.blockedList.map(function (b) {
        return "<li><span><b>" + esc(b.name) + "</b><small>" + esc(CN.userLine(b)) + '</small></span><button class="linkbtn" data-unblock="' + b.id + '">' + esc(L("取消拉黑", "Unblock")) + "</button></li>";
      }).join("") : '<li class="muted">' + esc(L("暂未拉黑任何人", "You have not blocked anyone")) + "</li>") + "</ul></section>" +
      '<section class="panel"><h2>' + esc(L("修改密码", "Change password")) + '</h2><p class="muted small">' + esc(L("修改后，其他设备上的登录将会退出。", "Other devices will be signed out after the change.")) + "</p>" +
      '<form id="password-form" class="inline-form wrapy"><input name="current" type="password" required autocomplete="current-password" placeholder="' + esc(L("当前密码", "Current password")) + '">' +
      '<input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="' + esc(L("新密码（至少 8 位）", "New password (at least 8 characters)")) + '">' +
      '<button class="btn ghost" type="submit">' + esc(L("保存新密码", "Save new password")) + "</button></form></section>" +
      '<section class="panel danger-zone"><h2>' + esc(L("注销账号", "Delete account")) + '</h2><p class="muted small">' +
      esc(L("注销后，您的资料、论文、关注记录、结伴小组、消息和照片将被永久删除，且无法恢复。", "Your profile, publications, followed conferences, travel groups, messages and photos will be permanently deleted. This cannot be undone.")) + "</p>" +
      '<form id="delete-form" class="inline-form wrapy"><input name="password" type="password" required autocomplete="current-password" placeholder="' + esc(L("请输入密码确认", "Enter your password to confirm")) + '">' +
      '<button class="btn danger" type="submit">' + esc(L("永久注销我的账号", "Permanently delete my account")) + "</button></form></section></div></div>";
    var part = phoneMe(view, u, query);
    if (part === null) return;

    function loadPubs() {
      CN.api("GET", "/api/users/" + u.id).then(function (j) {
        $("#my-pubs").innerHTML = j.publications.length ? j.publications.map(function (p) {
          return "<li><span>" + esc(p.title) + "<small>" + esc([p.venue, p.year, p.source === "openalex" ? "OpenAlex" : L("手动添加", "added manually")].filter(Boolean).join(" · ")) + "</small></span>" +
            (p.source === "manual" ? '<button class="linkbtn" data-delpub="' + p.id + '">' + esc(L("删除", "Delete")) + "</button>" : "") + "</li>";
        }).join("") : '<li class="muted">' + esc(L("暂无论文", "No publications yet")) + "</li>";
      });
    }
    loadPubs();
    if (location.hash.indexOf("#import") > 0 || query.get("section") === "import") setTimeout(function () { $("#import").scrollIntoView({ behavior: "smooth" }); }, 50);

    // Only empty boxes are filled here, so nothing already typed is lost; save to keep the rest.
    CN.wireAutofill("me-autofill", $("#profile-form"), true);
    $("#profile-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, body = {};
      ["name", "title", "institution", "country", "city", "interests", "bio", "work_email", "wechat", "scholar_url", "orcid", "researchgate", "homepage", "linkedin", "twitter", "facebook", "instagram"]
        .forEach(function (k) { body[k] = f[k].value; });
      var fs = f.fieldsub.value.split(":"); body.field = fs[0] || ""; body.sub = fs[1] || "";
      body.show_email = f.show_email.checked;
      body.show_advisors = f.show_advisors.checked;
      body.show_students = f.show_students.checked;
      body.email_prefs = { invite: f.email_invite.checked, friend: f.email_friend.checked, relation: f.email_relation.checked, photo: f.email_photo.checked, deadline: f.email_deadline.checked, newconf: f.email_newconf.checked, forum: f.email_forum.checked, meet: f.email_meet.checked };
      body.cohort = Number(f.cohort.value) || null; body.degree = f.degree.value;
      CN.api("PUT", "/api/me", body).then(function (j) { CN.me = j.user; CN.toast(L("资料已保存", "Profile saved")); CN.renderNav(); CN.views.me(view, query); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    $("#avatar-input").addEventListener("change", function (e) {
      var file = e.target.files[0]; if (!file) return;
      CN.api("POST", "/api/me/avatar", undefined, file).then(function (j) { CN.me.avatar = j.avatar; CN.toast(L("头像已更新", "Photo updated")); CN.renderNav(); CN.views.me(view, query); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    var vb = $("#verify-btn");
    if (vb) vb.addEventListener("click", function () {
      CN.api("POST", "/api/me/verify-email").then(function (j) {
        if (j.sent) CN.toast(L("验证邮件已发送到 {work_email}", "Verification email sent to {work_email}", { work_email: u.work_email }));
        else if (j.devLink) { $("#we-status").innerHTML = esc(L("开发模式（未配置邮件服务）：", "Development mode (no mail service): ")) + '<a href="' + esc(j.devLink) + '">' + esc(L("点击此处完成验证", "click here to verify")) + "</a>"; }
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    function importAuthor(idv) {
      $("#oa-results").innerHTML = '<li class="muted">' + esc(L("正在导入…", "Importing…")) + "</li>";
      CN.api("POST", "/api/me/openalex", { id: idv }).then(function (j) {
        CN.me = j.user; CN.toast(L("已导入 {imported} 篇论文", "Imported {imported} papers", { imported: j.imported })); CN.views.me(view, new URLSearchParams(part ? "part=import" : "section=import"));
      }).catch(function (err) { $("#oa-results").innerHTML = ""; CN.toast(CN.errText(err), "bad"); });
    }
    $("#oa-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var qv = $("#oa-q").value.trim(); if (!qv) return;
      $("#oa-results").innerHTML = '<li class="muted">' + esc(L("正在查找…", "Searching…")) + "</li>";
      CN.api("GET", "/api/openalex/authors?q=" + encodeURIComponent(qv)).then(function (j) {
        $("#oa-results").innerHTML = j.results.length ? j.results.map(function (a) {
          return '<li><span><b>' + esc(a.name) + "</b><small>" + esc([a.institution, L("{works} 篇论文", "{works} works", { works: a.works }), L("被引 {num}", "{num} citations", { num: CN.num(a.citations) }), "h " + a.h_index].filter(Boolean).join(" · ")) +
            "</small><small>" + esc(a.topics.join(" · ")) + '</small></span><button class="btn small" data-import="' + esc(a.id) + '">' + esc(L("这是我本人", "This is me")) + "</button></li>";
        }).join("") : '<li class="muted">' + esc(L("未找到匹配结果，请尝试使用论文中的英文署名。", "No match found. Please try the name used on your publications.")) + "</li>";
      }).catch(function (err) { $("#oa-results").innerHTML = '<li class="muted">' + esc(CN.errText(err)) + "</li>"; });
    });
    view.addEventListener("click", function (e) {
      var im = e.target.closest("[data-import]"); if (im) { importAuthor(im.dataset.import); return; }
      if (e.target.id === "refresh-oa") { importAuthor(u.openalex_id); return; }
      var dp = e.target.closest("[data-delpub]"); if (dp) CN.api("DELETE", "/api/me/publications/" + dp.dataset.delpub).then(loadPubs);
    });
    $("#password-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      CN.api("PUT", "/api/me/password", { current: f.current.value, password: f.password.value }).then(function () {
        f.reset(); CN.toast(L("密码已更新", "Your password has been changed"));
      }).catch(function (err) { CN.toast(err && err.code === "wrong_credentials" ? L("当前密码不正确", "The current password is incorrect") : CN.errText(err), "bad"); });
    });
    $("#delete-form").addEventListener("submit", function (e) {
      e.preventDefault();
      CN.api("DELETE", "/api/me", { password: e.target.password.value }).then(function () {
        CN.me = null; CN.myAttendance = {}; CN.toast(L("账号已注销", "Your account has been deleted")); location.hash = "#/";
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    $("#blocked-list").addEventListener("click", function (e) {
      var ub = e.target.closest("[data-unblock]");
      if (ub) CN.api("DELETE", "/api/blocks/" + ub.dataset.unblock).then(CN.refreshUnread).then(function () { ub.closest("li").remove(); CN.toast(L("已取消拉黑", "Unblocked")); });
    });
    $("#pub-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      CN.api("POST", "/api/me/publications", { title: f.title.value, venue: f.venue.value, year: f.year.value, url: f.url.value })
        .then(function () { f.reset(); loadPubs(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
  };

  /* ============================================================== messages */
  var UPD_BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0"/></svg>';
  CN.views.messages = function (view, query, room) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/messages"); return; }
    // Things waiting for an answer (requests, invitations, tags, reminders, discussions) have their own pane, "Updates":
    // it fills the right side when no conversation is open, and is the first row of the list otherwise.
    var updates = room === "updates";
    if (updates) room = null;
    var wide = !(window.matchMedia && window.matchMedia("(max-width: 860px)").matches);
    var showUpdates = updates || (!room && wide);
    view.innerHTML = '<div class="wrap page"><div class="inbox' + (room || updates ? " has-room" : "") + '"><aside class="inbox-list"><div class="inbox-head"><h1>' + esc(L("消息", "Messages")) + '</h1><a class="btn ghost small" href="#/friends">' + esc(L("好友", "Friends")) + "</a></div>" +
      '<a class="updates-row' + (showUpdates ? " on" : "") + '" href="#/messages/updates"><span class="room-ico upd">' + UPD_BELL + '</span><span class="room-txt"><b>' + esc(L("待处理", "Updates")) + "</b><small id=\"updates-sub\">" +
      esc(L("请求、邀请、照片标记及讨论", "Requests, invitations, photo tags and discussions")) + '</small></span><span class="badge" id="updates-count" hidden></span></a>' +
      '<ul id="rooms"><li class="muted">…</li></ul></aside>' +
      '<section class="inbox-room" id="room">' + (showUpdates ? '<header class="room-head updates-head"><a class="back-mobile" href="#/messages">←</a><div><h2>' + esc(L("待处理", "Updates")) + "</h2><small>" +
        esc(L("待您回复或确认的事项，以及讨论区的最新动态。", "Items awaiting your reply or confirmation, and recent activity in discussions.")) + '</small></div></header><div class="updates-body" id="tag-requests"><p class="muted">…</p></div>' :
        room ? "" : '<div class="empty"><h3>' + esc(L("请选择一个对话", "Select a conversation")) + "</h3><p>" +
        esc(L("可在“学者”页查找研究方向相近的同行，或在会议页加入结伴小组。", "Find scholars with similar interests on the Scholars page, or join a travel group on a conference page.")) + '</p><div class="row-actions"><a class="btn" href="#/scholars?tab=similar">' + esc(L("找相似的学者", "Find similar scholars")) + "</a></div></div>") + "</section></div></div>";
    function updatesCount() {
      var p = CN.pending || {}, n = 0;
      ["invites", "tags", "friends", "meetings", "deadlines", "forum", "collab", "consult"].forEach(function (k) { n += +p[k] || 0; });
      var b = $("#updates-count"); if (b) { b.textContent = n; b.hidden = !n; }
    }
    function loadRooms() {
      CN.api("GET", "/api/inbox").then(function (j) {
        $("#rooms").innerHTML = j.rooms.length ? j.rooms.map(function (r) {
          var kind = r.room.split(":")[0];
          var icon = kind === "dm" ? CN.avatar(r.user, 44) : kind === "group" ? '<span class="room-ico grp">' + esc(L("伴", "G")) + "</span>" : '<span class="room-ico conf">' + esc((r.title || "?").slice(0, 2)) + "</span>";
          return '<li><a class="' + (r.room === room ? "on" : "") + '" href="#/messages/' + encodeURIComponent(r.room) + '">' + icon +
            '<span class="room-txt"><b>' + esc(r.title) + "</b><small>" + esc(r.sub || (kind === "conf" ? L("会议讨论区", "Conference discussion") : "")) +
            (r.last ? esc((r.sub || kind === "conf" ? " · " : "") + (r.last.user ? r.last.user.name + ": " : "") + r.last.body.slice(0, 40)) : "") + "</small></span>" +
            (r.unread ? '<span class="badge">' + r.unread + "</span>" : r.last ? "<time>" + esc(CN.fmtTime(r.last.created_at)) + "</time>" : "") + "</a></li>";
        }).join("") : '<li class="muted small">' + esc(L("暂无对话", "No conversations yet")) + "</li>";
      });
    }
    loadRooms();
    // Things waiting for my answer: invitations, friend requests, photo tags.
    function loadNotices() {
      Promise.all([CN.api("GET", "/api/invites"), CN.api("GET", "/api/me/tags"), CN.dl.notices(), CN.onsite ? CN.onsite.meetingNotices() : ""]).then(function (r) {
        var invites = r[0].invites, tags = r[1].pending;
        CN.pending.invites = invites.length; CN.pending.tags = tags.length; if (CN.renderBadge) CN.renderBadge();
        updatesCount();
        var box = $("#tag-requests"); if (!box) { CN.api("GET", "/api/forum/notes").then(function (j) { CN.pending.forum = j.unread; updatesCount(); }).catch(function () {}); return; }
        var html = (r[3] || "") + (r[2] || "");
        if (invites.length) html += '<section class="tag-requests"><h2>' + esc(L("会议邀请", "Conference invitations")) + "</h2>" + invites.map(function (v) {
          var c = v.conf ? CN.remember([v.conf])[0] : null;
          return '<div class="tag-req">' + (c ? '<a href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c, "mini") + "</a>" : "<span></span>") + '<div><p class="small">' +
            esc((c ? L("{name} 邀请您参加 {conf}", "{name} invites you to {conf}", { name: v.from.name, conf: c.acronym + " " + c.year }) : L("{name} 邀请您参加会议", "{name} invites you to a conference", { name: v.from.name }))) +
            (c ? '<br><span class="muted">' + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</span>" : "") +
            (v.group ? '<br><span class="muted">' + esc(L("并加入结伴小组「{title}」（{members}/{capacity}）", "and join the travel group “{title}” ({members}/{capacity})", { title: v.group.title, members: v.group.members, capacity: v.group.capacity })) + "</span>" : "") +
            '</p><div class="row-actions"><button class="btn sun small" data-inv="' + v.id + ':going">' + esc(L("接受", "Accept")) + '</button><button class="btn ghost small" data-inv="' + v.id + ':interested">' + esc(L("感兴趣", "Interested")) +
            '</button><button class="linkbtn small muted" data-inv="' + v.id + ':decline">' + esc(L("婉拒", "Decline")) + "</button></div></div></div>";
        }).join("") + "</section>";
        if (CN.pending.consult && CN.feature("enterprise")) html += '<a class="tag-requests notice-link" href="#/consulting">' + esc(L(CN.pending.consult + " 项付费咨询待处理 →", CN.pending.consult + " paid consultation" + (CN.pending.consult > 1 ? "s" : "") + " awaiting your action →")) + "</a>";
        if (CN.pending.collab && CN.feature("enterprise")) html += '<a class="tag-requests notice-link" href="#/collab">' + esc(L(CN.pending.collab + " 项来自企业与机构的合作邀请待回复 →", CN.pending.collab + " collaboration proposal" + (CN.pending.collab > 1 ? "s" : "") + " from industry awaiting your reply →")) + "</a>";
        if (CN.pending.friends) html += '<a class="tag-requests notice-link" href="#/friends">' + esc(CN.Lp(CN.pending.friends, "{n} 个好友请求或关系确认待处理 →", "{n} friend request to answer →", "{n} friend requests to answer →")) + "</a>";
        if (tags.length) html += '<section class="tag-requests"><h2>' + esc(L("您在照片中被标记", "You have been tagged in photos")) + "</h2>" + tags.map(function (p) {
          return '<div class="tag-req"><a href="' + (p.conf ? "#/c/" + encodeURIComponent(p.conf_id) : esc(CN.asset(p.file))) + '"><img src="' + esc(CN.asset(p.file)) + '" alt=""></a><div><p class="small">' +
            esc(p.conf ? L("{name} 在 {conf} 的照片中标记了您", "{name} tagged you in a photo from {conf}", { name: p.tagged_by ? p.tagged_by.name : L("有人", "Someone"), conf: p.conf.acronym + " " + p.conf.year })
              : L("{name} 上传了您与其的合影", "{name} shared a photo of you together", { name: p.tagged_by ? p.tagged_by.name : L("有人", "Someone") })) + '</p><div class="row-actions">' +
            '<button class="btn sun small" data-approve="' + p.id + '">' + esc(L("是我本人", "This is me")) + '</button><button class="btn ghost small" data-reject="' + p.id + '">' + esc(L("不是我 / 不显示", "Not me / hide")) + "</button></div></div></div>";
        }).join("") + '<p class="muted small">' + esc(L("确认后，照片将显示在您的主页及双方的合影中。", "Once confirmed, the photo will appear on your profile and among your photos together.")) + "</p></section>";
        box.innerHTML = '<div class="updates-grid">' + html + '<div id="forum-notes"></div></div>';
        CN.forumNotes($("#forum-notes"), function () { if (CN.renderBadge) CN.renderBadge(); updatesCount(); }).then(function () {
          if (!box.querySelector(".tag-requests")) box.innerHTML = '<div class="empty updates-empty"><h3>' + esc(L("暂无待处理事项", "Nothing awaiting your attention")) + "</h3><p>" +
            esc(L("新的好友请求、会议邀请、照片标记及讨论回复将显示在此处。", "New friend requests, invitations, photo tags and discussion replies will appear here.")) + "</p></div>";
        });
      }).catch(function () {});
    }
    loadNotices();
    CN.onPending = loadNotices;
    CN.cleanup.push(function () { CN.onPending = null; });
    view.addEventListener("click", function (e) {
      var inv = e.target.closest("[data-inv]");
      if (inv) {
        var iv = inv.dataset.inv.split(":");
        CN.api("POST", "/api/invites/" + iv[0] + "/" + (iv[1] === "decline" ? "decline" : "accept"), iv[1] === "decline" ? {} : { status: iv[1] }).then(function (j) {
          CN.toast(iv[1] === "decline" ? L("已婉拒", "Declined") : j.room ? L("已标记为会参加，并加入结伴小组", "Marked as attending; you have joined the travel group") : L("已添加至您的会议", "Added to your conferences"));
          CN.refreshUnread(); loadNotices(); loadRooms();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var ap = e.target.closest("[data-approve]"), rj = e.target.closest("[data-reject]");
      if (!ap && !rj) return;
      var pid = (ap || rj).dataset[ap ? "approve" : "reject"];
      CN.api(ap ? "POST" : "DELETE", "/api/photos/" + pid + "/tags/" + CN.me.id + (ap ? "/approve" : ""))
        .then(function () { CN.toast(ap ? L("已确认", "Confirmed") : L("已移除标记", "Tag removed")); loadNotices(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    // The open conversation refreshes the list itself once it has marked the message read.
    var offList = CN.onMessage(function (m) { if (m.room !== room) loadRooms(); });
    CN.cleanup.push(offList);
    if (!room) { CN.watchRooms([]); return; }
    var kind = room.split(":")[0];
    $("#room").innerHTML = '<header class="room-head"><a class="back-mobile" href="#/messages">←</a><div id="room-title"></div></header><div id="room-chat"></div>';
    CN.watchRooms(kind === "conf" ? [room] : []);
    CN.cleanup.push(CN.chat($("#room-chat"), room, {
      onRead: loadRooms,
      onSent: loadRooms,
      onInfo: function (j) {
        var i = j.info, h;
        if (kind === "dm" && i.user) {
          h = '<a href="#/u/' + i.user.id + '" class="room-who">' + CN.avatar(i.user, 40) + "<span><b>" + esc(i.user.name) + "</b><small>" + esc(CN.userLine(i.user)) + "</small></span></a>" +
            (i.similarity && i.similarity.score != null ? '<div class="room-sim">' + simBadge(i.similarity, true) + (i.similarity.shared.length ? "<small>" + esc(L("共同研究方向：", "Shared topics: ") + i.similarity.shared.slice(0, 3).join(", ")) + "</small>" : "") + "</div>" : "");
        } else if (kind === "group") {
          h = '<span class="room-ico grp">' + esc(L("伴", "G")) + '</span><span><b>' + esc(i.title) + "</b><small>" + (i.confId ? '<a href="#/c/' + encodeURIComponent(i.confId) + '">' + esc(i.sub) + "</a>" : "") + "</small></span>";
        } else {
          h = '<span><b>' + esc(i.title) + "</b><small>" + (i.confId ? '<a href="#/c/' + encodeURIComponent(i.confId) + '">' + esc(L("查看会议", "View conference")) + "</a>" : "") + "</small></span>";
        }
        $("#room-title").innerHTML = h;
        loadRooms(); CN.refreshUnread();
      },
    }));
  };

  /* ================================================================== auth */
  function authShell(view, title, sub, form) {
    view.innerHTML = '<section class="auth"><div class="sunrays" aria-hidden="true"></div><div class="auth-card"><h1>' + esc(title) + '</h1><p class="muted">' + esc(sub) + "</p>" + form + "</div></section>";
  }
  // Sign-in and sign-up: one request at a time, and any error stays visible in the form (a toast is easy to miss).
  function authSubmit(form, run) {
    if (form.dataset.busy) return;
    var btn = form.querySelector('button[type="submit"]'), box = form.querySelector(".auth-error");
    if (box) box.hidden = true;
    form.dataset.busy = "1"; btn.disabled = true; btn.setAttribute("aria-busy", "true");
    run().catch(function (err) {
      if (!box) { box = document.createElement("p"); box.className = "auth-error"; box.setAttribute("role", "alert"); btn.parentNode.insertBefore(box, btn); }
      box.textContent = CN.errText(err); box.hidden = false;
    }).then(function () { delete form.dataset.busy; btn.disabled = false; btn.removeAttribute("aria-busy"); });
  }
  function afterAuth(query, j, fallback) {
    CN.me = j.user;
    CN.boot().then(function () { if (CN.mobile) CN.mobile.registerPush(); location.hash = "#" + (query.get("next") || fallback); });
  }
  CN.views.login = function (view, query) {
    authShell(view, L("欢迎回来", "Welcome back"), L("登录后可标记参会、结伴出行并与学者交流。", "Sign in to plan your conferences, travel with colleagues and contact scholars."),
      '<form id="auth-form" class="auth-form"><label class="f"><span>' + esc(L("邮箱", "Email")) + '</span><input name="email" type="email" required autocomplete="email"></label>' +
      '<label class="f"><span>' + esc(L("密码", "Password")) + '</span><input name="password" type="password" required autocomplete="current-password"></label>' +
      '<p class="small auth-forgot"><a href="#/forgot">' + esc(L("忘记密码？", "Forgot your password?")) + "</a></p>" +
      '<button class="btn sun block" type="submit">' + esc(L("登录", "Sign in")) + '</button><p class="muted small center">' + esc(L("还没有账号？", "Not registered yet? ")) +
      '<a href="#/register' + (query.toString() ? "?" + query.toString() : "") + '">' + esc(L("免费注册", "Create a free account")) + "</a></p></form>");
    $("#auth-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      authSubmit(f, function () { return CN.api("POST", "/api/login", { email: f.email.value, password: f.password.value })
        .then(function (j) {
          // Signed in from an invitation link: say yes to it.
          if (!query.get("invite")) return afterAuth(query, j, "/");
          return CN.api("POST", "/api/join/" + encodeURIComponent(query.get("invite")), { status: "going" })
            .then(function () { CN.toast(L("已加入邀请您的会议及小组", "You have joined the conference and group you were invited to")); })
            .catch(function () {}).then(function () { afterAuth(query, j, "/"); });
        }); });
    });
  };
  CN.views.forgot = function (view) {
    authShell(view, L("重置密码", "Reset your password"), L("请输入注册时使用的邮箱，我们将向该邮箱发送重置密码的链接。", "Enter the email address you registered with and we will send you a link to choose a new password."),
      '<form id="auth-form" class="auth-form"><label class="f"><span>' + esc(L("邮箱", "Email")) + '</span><input name="email" type="email" required autocomplete="email"></label>' +
      '<button class="btn sun block" type="submit">' + esc(L("发送重置链接", "Send reset link")) + '</button><p class="muted small center"><a href="#/login">' + esc(L("返回登录", "Back to sign in")) + "</a></p></form>");
    $("#auth-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var btn = e.target.querySelector("button"); btn.disabled = true;
      CN.api("POST", "/api/password/forgot", { email: e.target.email.value }).then(function (j) {
        var card = $(".auth-card", view);
        card.innerHTML = j.mail === false
          ? "<h1>" + esc(L("暂时无法发送邮件", "Email is not available yet")) + '</h1><p class="muted">' + esc(L("目前无法通过邮件重置密码。请发送邮件至 support@confeine.com，我们将协助您恢复账号。", "Passwords cannot be reset by email at the moment. Please write to support@confeine.com and we will help you recover your account.")) + '</p><p><a class="btn ghost" href="#/login">' + esc(L("返回登录", "Back to sign in")) + "</a></p>"
          : "<h1>" + esc(L("请查收邮件", "Check your email")) + '</h1><p class="muted">' + esc(L("如果该邮箱已注册 Confeine，您将在几分钟内收到重置密码的链接，链接一小时内有效。如未收到，请检查垃圾邮件文件夹。", "If this address is registered with Confeine, a link to reset your password will arrive within a few minutes. The link is valid for one hour. Please also check your spam folder.")) + '</p><p><a class="btn ghost" href="#/login">' + esc(L("返回登录", "Back to sign in")) + "</a></p>";
      }).catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
  };
  CN.views.reset = function (view, query) {
    var token = query.get("token") || "";
    authShell(view, L("设置新密码", "Choose a new password"), L("设置后，您将自动登录，其他设备上的登录将会退出。", "You will be signed in once it is saved, and other devices will be signed out."),
      '<form id="auth-form" class="auth-form"><label class="f"><span>' + esc(L("新密码（至少 8 位）", "New password (at least 8 characters)")) + '</span><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>' +
      '<label class="f"><span>' + esc(L("再次输入新密码", "Repeat the new password")) + '</span><input name="again" type="password" required minlength="8" autocomplete="new-password"></label>' +
      '<button class="btn sun block" type="submit">' + esc(L("保存并登录", "Save and sign in")) + "</button></form>");
    $("#auth-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      if (f.password.value !== f.again.value) { CN.toast(L("两次输入的密码不一致", "The two passwords do not match"), "bad"); return; }
      CN.api("POST", "/api/password/reset", { token: token, password: f.password.value }).then(function (j) {
        if (j.token) CN.setToken(j.token);
        CN.toast(L("密码已更新", "Your password has been changed"));
        afterAuth(new URLSearchParams(), j, "/");
      }).catch(function (err) {
        if (err && err.code === "invalid_token") {
          $(".auth-card", view).innerHTML = "<h1>" + esc(L("链接已失效", "This link has expired")) + '</h1><p class="muted">' + esc(L("重置链接一小时内有效，且只能使用一次。请重新申请。", "Reset links are valid for one hour and can be used once. Please request a new one.")) + '</p><p><a class="btn sun" href="#/forgot">' + esc(L("重新发送链接", "Send a new link")) + "</a></p>";
        } else CN.toast(CN.errText(err), "bad");
      });
    });
  };
  /* Auto-fill from ORCID or a profile page (sign-up and settings). Nothing is saved until the form is. */
  // What someone typed: an ORCID iD (or orcid.org link), or a link to their university profile page.
  function lookupBody(text) {
    var t = String(text || "").trim();
    if (/\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{3}[\dXx]/.test(t) && (!/^https?:/i.test(t) || /orcid\.org/i.test(t))) return { orcid: t };
    if (/^https?:\/\//i.test(t)) return { url: t };
    if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(t)) return { url: "https://" + t };
    return null;
  }
  CN.lookupProfile = function (text) {
    var body = lookupBody(text);
    if (!body) return Promise.reject({ code: "invalid_orcid" });
    return CN.api("POST", "/api/profile/lookup", body);
  };
  // Put a suggestion into a form. onlyEmpty: keep what's already typed (settings page).
  // Returns the labels of what was filled, for the summary.
  CN.applyProfile = function (form, f, onlyEmpty) {
    var done = [];
    function put(name, value, label) {
      var el = form.elements[name];
      if (!el || value == null || value === "") return;
      if (onlyEmpty && el.value) return;
      el.value = value;
      if (el.value !== String(value)) return; // a <select> without that option
      el.classList.add("autofilled");
      if (label) done.push(label);
    }
    put("name", f.name, L("姓名", "name"));
    put("institution", f.institution, L("学校", "institution"));
    put("title", f.title, L("职位", "position"));
    put("country", f.country, L("国家", "country"));
    put("interests", f.interests, L("研究兴趣", "interests"));
    put("homepage", f.homepage, L("主页", "homepage"));
    put("orcid", f.orcid);
    if (f.field) {
      var box = form.querySelector(".fieldpick"), hidden = box && box.querySelector('input[type="hidden"]');
      if (box && !(onlyEmpty && hidden.value)) {
        var main = box.querySelector(".fp-field"), sub = box.querySelector(".fp-sub");
        main.value = f.field; main.dispatchEvent(new Event("change", { bubbles: true }));
        if (f.sub) { sub.value = f.sub; sub.dispatchEvent(new Event("change", { bubbles: true })); }
        main.classList.add("autofilled"); if (f.sub) sub.classList.add("autofilled");
        done.push(L("研究领域", "field"));
      }
    }
    if (f.cohort || f.degree) {
      var before = done.length;
      put("cohort", f.cohort); put("degree", f.degree);
      if (form.elements.cohort && (form.elements.cohort.classList.contains("autofilled") || form.elements.degree.classList.contains("autofilled"))) done.splice(before, 0, L("届次", "cohort"));
    }
    if (f.advisor && form.elements.adv_name && !(onlyEmpty && form.elements.adv_name.value)) {
      put("adv_name", f.advisor.name); put("adv_inst", f.advisor.institution);
      var d = form.querySelector(".reg-advisor"); if (d) d.open = true;
      done.push(L("导师", "advisor"));
    }
    return done;
  };
  function sourceText(sources) {
    return sources.map(function (s) { return { orcid: "ORCID", openalex: "OpenAlex", page: L("您的主页", "your profile page") }[s]; }).filter(Boolean).join(L("、", ", "));
  }
  // signup: the sign-up form, where the box is recommended and says what an ORCID iD brings.
  CN.autofillBox = function (id, value, signup) {
    return '<div class="autofill' + (signup ? " signup" : "") + '" id="' + id + '"><b>' + (signup ? '<span class="af-rec">' + esc(L("推荐", "Recommended")) + "</span>" : "") + esc(L("通过 ORCID 自动填写", "Fill in from ORCID")) + "</b>" +
      '<small class="muted">' + esc(signup
        ? L("填写 ORCID 编号，系统将自动填写单位、领域、届次及导师信息，并在注册后导入您的论文与引用数据，用于学者主页、排行榜和同行推荐。没有 ORCID 也可填写学校个人主页链接。",
          "Enter your ORCID iD to fill in your institution, field, cohort and advisor, and to import your publications and citations once you register, for your profile, the leaderboard and colleague suggestions. A university profile link also works.")
        : L("填写 ORCID 编号或学校个人主页链接，系统将读取单位、领域、届次及导师信息，请核对后提交。", "Enter your ORCID iD or university profile link. Your institution, field, cohort and advisor will be filled in for you to review before saving.")) + "</small>" +
      '<div class="autofill-row"><input class="af-input" value="' + esc(value || "") + '" placeholder="' + esc(L("0000-0000-0000-0000 或 https://…", "0000-0000-0000-0000 or https://…")) + '" autocomplete="off" spellcheck="false">' +
      '<button type="button" class="btn af-go">' + esc(L("读取", "Retrieve")) + "</button></div>" +
      '<p class="af-result" hidden></p></div>';
  };
  // Wires an autofill box to a form; onFilled(found, labels) runs after a successful fill.
  CN.wireAutofill = function (boxId, form, onlyEmpty, onFilled) {
    var box = $("#" + boxId), input = box.querySelector(".af-input"), btn = box.querySelector(".af-go"), out = box.querySelector(".af-result");
    function go() {
      if (!input.value.trim()) { input.focus(); return; }
      btn.disabled = true; btn.textContent = L("读取中…", "Retrieving…"); out.hidden = true;
      CN.lookupProfile(input.value).then(function (j) {
        var labels = CN.applyProfile(form, j.found, onlyEmpty);
        out.className = "af-result ok"; out.hidden = false;
        out.textContent = labels.length
          ? L("已从 " + sourceText(j.sources) + " 填好：" + labels.join("、") + "。请核对，有不对的直接改" + (onlyEmpty ? "，然后点“保存资料”。" : "。"), "Filled from " + sourceText(j.sources) + ": " + labels.join(", ") + ". Check them and edit anything that's wrong" + (onlyEmpty ? ", then save." : "."))
          : L("已找到您的记录，但没有可补充的新信息。", "Your record was found, but there is no new information to add.");
        if (onFilled) onFilled(j.found, labels);
      }).catch(function (err) {
        out.className = "af-result bad"; out.hidden = false; out.textContent = CN.errText(err);
      }).then(function () { btn.disabled = false; btn.textContent = L("读取", "Retrieve"); });
    }
    btn.addEventListener("click", go);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); } });
  };

  CN.views.register = function (view, query) {
    authShell(view, L("加入学者社区", "Join the research community"), L("请使用真实姓名注册，以便同行识别。", "Please register with your real name so that colleagues can recognise you."),
      '<form id="auth-form" class="auth-form">' + CN.autofillBox("reg-autofill", "", true) +
      '<label class="f"><span>' + esc(L("真实姓名", "Full name")) + '</span><input name="name" required maxlength="80" autocomplete="name"></label>' +
      '<label class="f"><span>' + esc(L("任职学校 / 机构", "Institution")) + '</span><input name="institution" maxlength="120" autocomplete="organization"></label>' +
      '<div class="f"><span>' + esc(L("研究领域", "Field")) + "</span>" + CN.fieldPicker("") + "</div>" +
      // Shown once something was read from ORCID or a profile page, so it can be checked and edited.
      '<div class="reg-extra" hidden>' +
      '<label class="f"><span>' + esc(L("职位", "Position")) + '</span><input name="title" maxlength="60"></label>' +
      '<label class="f"><span>' + esc(L("所在国家 / 地区", "Country / region")) + '</span><select name="country"><option value="">—</option>' + countryOptions("") + "</select></label>" +
      '<label class="f"><span>' + esc(L("研究兴趣", "Research interests")) + '</span><input name="interests" maxlength="200"></label>' +
      '<label class="f"><span>' + esc(L("个人主页", "Homepage")) + '</span><input name="homepage" maxlength="500"></label>' +
      '<input type="hidden" name="orcid"></div>' +
      '<label class="f"><span>' + esc(L("邮箱", "Email")) + '</span><input name="email" type="email" required autocomplete="email"></label>' +
      '<label class="f"><span>' + esc(L("密码（至少 8 位）", "Password (at least 8 characters)")) + '</span><input name="password" type="password" required minlength="8" autocomplete="new-password"></label>' +
      '<div class="f"><span>' + esc(L("您的届次（研究生或博士入学年份及学位）", "Your cohort (year you began your graduate degree)")) + '</span><div class="reg-cohort">' + cohortSelects() + "</div>" +
      '<small class="muted">' + esc(L("学生请填写。日后与导师、同门建立关系时将自动使用，无需重复填写。", "For students. It will be used automatically when you are linked with your advisor.")) + "</small></div>" +
      '<details class="reg-advisor"><summary>' + esc(L("我的导师（选填）", "My advisor (optional)")) + '<small class="muted">' + esc(L("填写后可立即找到同门及同届同学", "Helps you find your advisor's other students straight away")) + "</small></summary>" +
      '<label class="f"><span>' + esc(L("导师姓名", "Advisor's name")) + '</span><input name="adv_name" maxlength="80"></label>' +
      '<label class="f"><span>' + esc(L("导师所在学校", "Advisor's institution")) + '</span><input name="adv_inst" maxlength="120"></label>' +
      '<p class="muted small">' + esc(L("仅用于帮助您查找相关学者。导师在您的谱系中显示为“待确认”，导师确认后方可生效；可在个人设置中隐藏。", "Used only to help you find people. Your advisor appears as unconfirmed in your lineage until they confirm, and can be hidden in settings.")) + "</p></details>" +
      '<label class="f-check terms-check"><input type="checkbox" name="terms" required><span>' + L('我已阅读并同意 <a href="#/terms" target="_blank">用户协议</a> 和 <a href="#/privacy" target="_blank">隐私政策</a>',
        'I agree to the <a href="#/terms" target="_blank">Terms of Use</a> and <a href="#/privacy" target="_blank">Privacy Policy</a>') + "</span></label>" +
      '<button class="btn sun block" type="submit">' + esc(L("注册", "Create account")) + '</button><p class="muted small center">' + esc(L("已有账号？", "Already registered? ")) +
      '<a href="#/login' + (query.toString() ? "?" + query.toString() : "") + '">' + esc(L("登录", "Sign in")) + "</a></p></form>");
    CN.wireAutofill("reg-autofill", $("#auth-form"), false, function () { $("#auth-form .reg-extra").hidden = false; });
    $("#auth-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target, fs = f.fieldsub.value.split(":");
      authSubmit(f, function () { return CN.api("POST", "/api/register", { name: f.name.value, institution: f.institution.value, field: fs[0] || "", sub: fs[1] || "", email: f.email.value, password: f.password.value, accept_terms: f.terms.checked, cohort: Number(f.cohort.value) || null, degree: f.degree.value,
        title: f.title.value, country: f.country.value, interests: f.interests.value, homepage: f.homepage.value, orcid: f.orcid.value || undefined,
        invite: query.get("invite") || undefined, via: CN.signupSource().via, src: CN.signupSource().src,
        advisor: f.adv_name.value.trim() ? { name: f.adv_name.value, institution: f.adv_inst.value } : undefined })
        .then(function (j) {
          // With an ORCID iD: import publications and citations from OpenAlex in the background.
          if (j.user && j.user.orcid) CN.api("POST", "/api/me/openalex", { orcid: j.user.orcid }).catch(function () {});
          if (j.joined) CN.toast(L("欢迎加入。您已标记为会参加该会议，并与邀请人成为好友。", "Welcome. You are marked as attending the conference and are now connected with the person who invited you."));
          // A few short welcome steps first (fields, conferences, colleagues); then wherever they were heading.
          var to = query.get("next"), q2 = new URLSearchParams();
          if (to && to !== "/") q2.set("next", to);
          query.delete("next");
          afterAuth(query, j, "/welcome" + (q2.toString() ? "?" + q2.toString() : ""));
        }); });
    });
  };

  /* ============================================================== family tree */
  // One generation at a time: advisors above, the scholar, students below. Tap anyone to move the tree to them.
  CN.views.tree = function (view, query, id) {
    view.innerHTML = '<div class="wrap page narrow"><p class="muted">…</p></div>';
    function reload() { CN.views.tree(view, query, id); }
    CN.api("GET", "/api/lineage/" + id).then(function (j) {
      var u = j.user, self = CN.me && CN.me.id === u.id;
      function card(p, big) {
        if (p.placeholder) return phCard(p);
        var counts = big ? "" : [p.advisor_count ? L("导师 {advisor_count}", "{advisor_count} up", { advisor_count: p.advisor_count }) : "", p.student_count ? L("学生 {student_count}", "{student_count} down", { student_count: p.student_count }) : ""].filter(Boolean).join(" · ");
        return '<a class="tree-card' + (big ? " me" : "") + '" href="' + (big ? "#/u/" + p.id : "#/tree/" + p.id) + '">' + CN.avatar(p, big ? 72 : 48) +
          "<b>" + esc(p.name) + "</b><small>" + esc(CN.userLine(p) || "") + "</small>" + (counts ? '<em>' + esc(counts) + "</em>" : "") +
          (!big && p.degree && !p.cohort ? '<span class="tree-deg">' + esc(degreeText(p.degree)) + "</span>" : "") + "</a>";
      }
      // Someone added by name who isn't on Confeine yet. The real person can say "that's me"; the creator confirms.
      function phCard(p) {
        var mine = CN.me && CN.me.id === p.created_by, act = "";
        if (mine && p.claim) act = '<p class="small">' + esc(L("{name} 说 TA 就是这位", "{name} says this is them", { name: p.claim.user.name })) + '</p><div class="row-actions center">' +
          '<button class="btn sun small" data-ph-approve="' + p.pid + '">' + esc(L("是", "Yes")) + '</button><button class="btn ghost small" data-ph-reject="' + p.pid + '">' + esc(L("不是", "No")) + "</button></div>";
        else if (mine) act = '<button class="linkbtn small muted" data-ph-delete="' + p.pid + '">' + esc(L("删除", "Remove")) + "</button>";
        else if (p.claim && p.claim.by_me) act = '<span class="muted small">' + esc(L("已认领，等待确认", "Claimed, awaiting confirmation")) + '</span> <button class="linkbtn small" data-ph-reject="' + p.pid + '">' + esc(L("撤回", "Withdraw")) + "</button>";
        else if (CN.me) act = '<button class="btn ghost small" data-ph-claim="' + p.pid + '">' + esc(L("这是我本人", "This is me")) + "</button>";
        return '<div class="tree-card ph">' + CN.avatar({ name: p.name, id: 0 }, 48) + "<b>" + esc(p.name) + "</b><small>" + esc(p.institution || "") + "</small>" +
          (p.role === "advisor" && (p.cohort || p.degree) ? '<span class="tree-deg">' + esc(cohortText(p.cohort, p.degree)) + "</span>" : "") +
          '<em class="ph-tag">' + esc(L("尚未注册", "Not yet registered")) + "</em>" + act + "</div>";
      }
      // Students come in cohorts ("2021级"), newest first, each with the degree when it's the same for all.
      function cohorts(list) {
        var groups = [], at = {};
        list.forEach(function (p) { var k = p.cohort || 0; if (!(k in at)) { at[k] = groups.length; groups.push({ cohort: k, people: [] }); } groups[at[k]].people.push(p); });
        groups.sort(function (a, b) { return (b.cohort || -1) - (a.cohort || -1); });
        if (groups.length === 1 && !groups[0].cohort) return '<div class="tree-row">' + list.map(function (p) { return card(p); }).join("") + "</div>";
        return groups.map(function (g) {
          return '<div class="cohort"><h3 class="cohort-head"><span>' + esc(g.cohort ? L("{cohort}级", "Class of {cohort}", { cohort: g.cohort }) : L("未填写届次", "Cohort not specified")) + '</span><small class="muted">' +
            esc(L("{people} 人", "{people}", { people: g.people.length })) + "</small></h3>" + '<div class="tree-row">' + g.people.map(function (p) { return card(p); }).join("") + "</div></div>";
        }).join("");
      }
      function tier(title, list, hiddenFlag, emptyText, grouped) {
        return '<section class="tree-tier"><h2>' + esc(title) + (list.length ? ' <small class="muted">' + list.length + "</small>" : "") + "</h2>" +
          (list.length ? (grouped ? cohorts(list) : '<div class="tree-row">' + list.map(function (p) { return card(p); }).join("") + "</div>") :
            '<p class="muted small center">' + esc(hiddenFlag ? L("{name} 选择不公开", "{name} keeps this private", { name: u.name }) : emptyText) + "</p>") + "</section>";
      }
      var sibs = j.siblings || [];
      var siblings = sibs.length ? '<section class="tree-sibs"><h3>' + esc(L("同门", "Academic siblings")) + ' <small class="muted">' + sibs.length + "</small></h3>" +
        '<div class="sib-row">' + sibs.map(function (x) { return '<a href="#/tree/' + x.id + '" class="sib">' + CN.avatar(x, 28) + "<span>" + esc(x.name) + (x.cohort ? " <small>" + esc(L("{slice}级", "'{slice}", { slice: String(x.cohort).slice(2) })) + "</small>" : "") + "</span></a>"; }).join("") + "</div></section>" : "";
      var addForm = self ? '<section class="panel tree-add"><h2>' + esc(L("添加尚未注册的导师或学生", "Add an advisor or student who is not yet registered")) + "</h2>" +
        '<form id="ph-form" class="ph-form"><select name="role"><option value="advisor">' + esc(L("对方是我的导师", "This person is my advisor")) + '</option><option value="student">' + esc(L("对方是我的学生", "This person is my student")) + "</option></select>" +
        '<input name="name" required maxlength="80" placeholder="' + esc(L("姓名", "Name")) + '"><input name="institution" maxlength="120" placeholder="' + esc(L("学校或机构（选填）", "Institution (optional)")) + '">' + cohortSelects() +
        '<button class="btn small" type="submit">' + esc(L("添加", "Add")) + "</button></form>" +
        '<p class="muted small">' + esc(L("对方日后注册后，可在您的谱系中点击“这是我本人”进行认领，经您确认后即成为正式的导师/学生关系。", "If they register later, they can select “This is me” in your lineage; once you confirm, the advisor/student link becomes official.")) + "</p></section>" : "";
      view.innerHTML = '<div class="wrap page narrow tree"><div class="page-head"><h1>' + esc(L("学术谱系", "Academic Lineage")) + '</h1><p class="muted">' +
        esc(L("经双方确认的导师与学生关系。点击任意一位学者，可继续向上查看其导师、向下查看其学生。", "Advisor and student links confirmed by both sides. Select anyone to follow the lineage up to their advisors or down to their students.")) + "</p>" +
        '<button class="btn sun small tree-share" data-share-tree="' + u.id + '">' + esc(self ? L("分享我的学术谱系", "Share my lineage") : L("分享为图片", "Share as image")) + "</button></div>" +
        tier(L("导师", "Advisors"), j.advisors, j.hidden.advisors, self ? L("暂无已确认的导师", "No confirmed advisors yet") : L("暂无", "None")) +
        '<div class="tree-line" aria-hidden="true"></div><div class="tree-center">' + card(u, true) + "</div>" + siblings + '<div class="tree-line" aria-hidden="true"></div>' +
        tier(L("学生", "Students"), j.students, j.hidden.students, self ? L("暂无已确认的学生", "No confirmed students yet") : L("暂无", "None"), true) +
        (self ? '<p class="muted small center">' + esc(L("在好友页点击姓名旁的标签，选择“导师”或“学生”，对方确认后将显示在此处。", "On the Friends page, select the label next to a name and choose Advisor or Student. It will appear here once confirmed.")) +
          ' <a href="#/friends">' + esc(L("前往好友页", "Go to Friends")) + '</a> · <a href="#/me">' + esc(L("可见范围", "Visibility")) + "</a></p>" : "") + addForm + "</div>";
      var form = $("#ph-form");
      if (form) form.addEventListener("submit", function (e) {
        e.preventDefault();
        CN.api("POST", "/api/placeholders", { role: form.role.value, name: form.name.value, institution: form.institution.value, cohort: Number(form.cohort.value) || null, degree: form.degree.value })
          .then(function () { CN.toast(L("已添加至您的谱系", "Added to your lineage")); reload(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      });
    }).catch(function (e) { notFound(view, e.status === 404 ? L("未找到该学者", "Scholar not found") : CN.errText(e)); });
    view.addEventListener("click", function (e) {
      var sh = e.target.closest("[data-share-tree]");
      if (sh) { CN.shareTree(+sh.dataset.shareTree); return; }
      var b = e.target.closest("[data-ph-claim],[data-ph-approve],[data-ph-reject],[data-ph-delete]"); if (!b) return;
      if (!CN.requireLogin()) return;
      var d = b.dataset, call;
      if (d.phClaim) call = CN.api("POST", "/api/placeholders/" + d.phClaim + "/claim").then(function () { CN.toast(L("已认领，等待对方确认", "Claimed. Awaiting confirmation.")); });
      else if (d.phApprove) call = CN.api("POST", "/api/placeholders/" + d.phApprove + "/claim/approve").then(function () { CN.toast(L("已确认", "Confirmed")); });
      else if (d.phReject) call = CN.api("DELETE", "/api/placeholders/" + d.phReject + "/claim");
      else { if (!confirm(L("确定从谱系中删除该学者吗？", "Remove this person from your lineage?"))) return; call = CN.api("DELETE", "/api/placeholders/" + d.phDelete); }
      call.then(function () { CN.refreshUnread(); reload(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    }, { once: false });
  };

  /* ============================================================== people you may know */
  // Right after sign-up (and from the Friends page): my advisor if they're here, people who put me in
  // their tree, and my advisor's other students, same cohort first.
  CN.views.suggest = function (view, query) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/suggest"); return; }
    var welcome = query.get("welcome");
    view.innerHTML = '<div class="wrap page narrow"><div class="page-head"><h1>' + esc(welcome ? L("欢迎加入。以下学者您可能认识", "Welcome. You may know these scholars") : L("可能认识的人", "People you may know")) + '</h1><p class="muted">' +
      esc(L("根据您填写的导师和届次推荐。添加好友和标注关系均需对方确认。", "Based on the advisor and cohort you provided. Friend requests and relationship labels require confirmation.")) + '</p></div><div id="sg-body"><p class="muted">…</p></div></div>';
    function person(u, note, actions) {
      return '<li class="friend-row"><a href="#/u/' + u.id + '">' + CN.avatar(u, 44) + '</a><div><div class="friend-name"><b><a href="#/u/' + u.id + '">' + esc(u.name) + "</a></b>" +
        (note ? '<span class="rel-badge soft">' + esc(note) + "</span>" : "") + "</div><small>" + esc(CN.userLine(u)) + '</small></div><div class="row-actions">' + actions + "</div></li>";
    }
    function load() {
      CN.api("GET", "/api/me/suggestions").then(function (j) {
        var html = "";
        if (j.advisors.length) html += '<section class="panel"><h2>' + esc(L("这是您的导师吗？", "Is this your advisor?")) + '</h2><ul class="friend-list">' + j.advisors.map(function (a) {
          return person(a.user, L("导师", "Advisor") + (a.cohort || a.degree ? " · " + L("您：", "you: ") + cohortText(a.cohort, a.degree) : ""),
            '<button class="btn sun small" data-sg="advisor:' + a.user.id + ":" + (a.cohort || "") + ":" + (a.degree || "") + '">' + esc(L("是，加入其学术谱系", "Yes, join their lineage")) + "</button>");
        }).join("") + '</ul><p class="muted small">' + esc(L("将发送好友请求并标注“对方是我的导师”，导师确认后您将显示在其谱系中。", "A friend request labelled “my advisor” will be sent. You will appear in their lineage once they confirm.")) + "</p></section>";
        if (j.named.length) html += '<section class="panel"><h2>' + esc(L("有学者将您添加至其谱系", "Someone has added you to their lineage")) + '</h2><ul class="friend-list">' + j.named.map(function (p) {
          var what = p.role === "advisor" ? L("表示您是其导师", "lists you as their advisor") : L("表示您是其学生", "lists you as their student");
          return person(p.by, what + (p.cohort ? " · " + cohortText(p.cohort, p.degree) : ""), '<button class="btn sun small" data-sg="claim:' + p.pid + '">' + esc(L("是我本人", "This is me")) + "</button>");
        }).join("") + "</ul></section>";
        if (j.classmates.length) {
          var same = j.classmates.filter(function (c) { return c.same_cohort; }), other = j.classmates.filter(function (c) { return !c.same_cohort; });
          var li = function (c) { return person(c.user, cohortText(c.cohort, c.degree), '<button class="btn small" data-sg="add:' + c.user.id + '">' + esc(L("加好友", "Add friend")) + "</button>"); };
          if (same.length) html += '<section class="panel"><h2>' + esc(L("同一届的同学", "Same cohort")) + ' <small class="muted">' + same.length + '</small></h2><ul class="friend-list">' + same.map(li).join("") + "</ul></section>";
          if (other.length) html += '<section class="panel"><h2>' + esc(L("同门", "Academic siblings")) + ' <small class="muted">' + other.length + '</small></h2><ul class="friend-list">' + other.map(li).join("") + "</ul></section>";
        }
        if (!html) html = '<section class="panel"><p class="muted">' + esc(j.has_advisor ? L("暂未找到。您的导师或同门注册后将显示在此处。", "No one yet. Your advisor and lab-mates will appear here once they register.")
          : L("填写导师信息后，可找到同门及同届同学。", "Add your advisor to find their other students.")) + '</p><a class="btn" href="#/tree/' + CN.me.id + '">' + esc(L("在我的谱系中添加导师", "Add your advisor to your lineage")) + "</a></section>";
        html += '<p class="center"><a class="btn ghost" href="#/me">' + esc(welcome ? L("下一步：完善资料", "Next: complete your profile") : L("我的主页", "My profile")) + '</a> <a class="btn ghost" href="#/tree/' + CN.me.id + '">' + esc(L("我的谱系", "My lineage")) + "</a></p>";
        $("#sg-body").innerHTML = html;
      }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    }
    load();
    view.addEventListener("click", function (e) {
      var b = e.target.closest("[data-sg]"); if (!b) return;
      var a = b.dataset.sg.split(":"), call;
      if (a[0] === "advisor") call = CN.api("POST", "/api/friends/" + a[1], { relation: "advisor", cohort: Number(a[2]) || null, degree: a[3] || "" });
      else if (a[0] === "claim") call = CN.api("POST", "/api/placeholders/" + a[1] + "/claim");
      else call = CN.api("POST", "/api/friends/" + a[1], {});
      b.disabled = true;
      call.then(function () { CN.toast(L("已发送，等待对方确认", "Request sent. Awaiting confirmation.")); load(); }).catch(function (err) { b.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
  };

  /* ============================================================== friends */
  CN.views.friends = function (view) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/friends"); return; }
    view.innerHTML = '<div class="wrap page narrow"><div class="page-head"><h1>' + esc(L("好友", "Friends")) + '</h1><p class="muted">' +
      esc(L("添加好友后，可点击姓名旁的标签注明关系：同事、朋友、学生、伴侣等。关系经对方确认后生效，已确认的导师和学生将显示在双方主页上。", "After adding a friend, select the label next to their name to describe your relationship: colleague, friend, student, partner and so on. Relationships take effect once confirmed; confirmed advisors and students appear on both profiles.")) +
      '</p><p class="row-actions"><button type="button" class="btn sun small" id="my-qr">' + esc(L("扫码加好友", "Add by QR code")) + '</button><a class="btn ghost small" href="#/suggest">' + esc(L("可能认识的人", "People you may know")) + '</a></p></div><div id="friends-body"><p class="muted">…</p></div></div>';
    $("#my-qr").addEventListener("click", function () { if (CN.onsite) CN.onsite.qrDialog(); });
    // note: a line under the name saying what's being asked ("对方标注：…"), so buttons stay on their own.
    function row(f, actions, mine, note) {
      return '<li class="friend-row' + (mine ? " slim" : "") + '"><a href="#/u/' + f.user.id + '">' + CN.avatar(f.user, 44) + '</a><div><div class="friend-name"><b><a href="#/u/' + f.user.id + '">' + esc(f.user.name) + "</a></b>" +
        (mine ? relBadge(f, f.user.id) : "") + "</div><small>" + esc(CN.userLine(f.user)) + "</small>" + (note ? '<p class="friend-note">' + esc(note) + "</p>" : "") + (mine ? relPicker(f.user.id, f.relation, f) : "") +
        '</div><div class="row-actions">' + actions + "</div></li>";
    }
    function load() {
      CN.api("GET", "/api/friends").then(function (j) {
        var confirmations = j.friends.filter(function (f) { return f.relation && !f.relation_ok && !f.relation_by_me; });
        var html = "";
        if ((j.claims || []).length) html += '<section class="panel"><h2>' + esc(L("有学者认领了您谱系中的成员", "Someone has claimed a person in your lineage")) + '</h2><ul class="friend-list">' + j.claims.map(function (p) {
          return row({ user: p.claim.user }, '<button class="btn sun small" data-f="phok:' + p.pid + '">' + esc(L("是", "Yes")) + '</button><button class="btn ghost small" data-f="phno:' + p.pid + '">' + esc(L("不是", "No")) + "</button>", false,
            L("表示其为您添加的" + (p.role === "advisor" ? "导师" : "学生") + "“" + p.name + "”", "states that they are your " + p.role + " “" + p.name + "”"));
        }).join("") + "</ul></section>";
        if (j.incoming.length) html += '<section class="panel"><h2>' + esc(L("好友请求", "Friend requests")) + '</h2><ul class="friend-list">' + j.incoming.map(function (f) {
          return row(f, '<button class="btn sun small" data-f="accept:' + f.user.id + '">' + esc(L("通过", "Accept")) + '</button><button class="btn ghost small" data-f="remove:' + f.user.id + '">' + esc(L("忽略", "Ignore")) + "</button>");
        }).join("") + "</ul></section>";
        if (confirmations.length) html += '<section class="panel"><h2>' + esc(L("待确认的关系", "Relationships awaiting confirmation")) + '</h2><ul class="friend-list">' + confirmations.map(function (f) {
          return row(f, '<button class="btn sun small" data-f="confirm:' + f.user.id + '">' + esc(L("确认", "Confirm")) +
            '</button><button class="btn ghost small" data-f="unrel:' + f.user.id + '">' + esc(L("不正确", "Incorrect")) + "</button>", false, L("对方标注：TA 是{relText}", "They say: {relText}", { relText: relText(f) }));
        }).join("") + "</ul></section>";
        html += '<section class="panel"><h2>' + esc(L("我的好友", "My friends")) + ' <small class="muted">' + j.friends.length + "</small></h2>" + (j.friends.length ? '<ul class="friend-list">' + j.friends.map(function (f) {
          return row(f, '<button class="linkbtn small muted" data-f="remove:' + f.user.id + '">' + esc(L("删除", "Remove")) + "</button>", true);
        }).join("") + "</ul>" : '<p class="muted">' + esc(L("暂无好友。可在“学者”页查找同行，并在其主页点击“加好友”。", "No friends yet. Find colleagues on the Scholars page and use “Add friend” on their profile.")) + '</p><a class="btn" href="#/scholars">' + esc(L("查找学者", "Find scholars")) + "</a>") + "</section>";
        if (j.outgoing.length) html += '<section class="panel"><h2>' + esc(L("等待对方确认", "Awaiting confirmation")) + '</h2><ul class="friend-list">' + j.outgoing.map(function (f) {
          return row(f, '<button class="linkbtn small" data-f="remove:' + f.user.id + '">' + esc(L("撤回", "Withdraw")) + "</button>");
        }).join("") + "</ul></section>";
        $("#friends-body").innerHTML = html;
      }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    }
    load();
    view.addEventListener("click", function (e) {
      var b = e.target.closest("[data-f]"); if (!b) return;
      var a = b.dataset.f.split(":"), uid = a[1];
      if (a[0] === "remove" && b.textContent === L("删除", "Remove") && !confirm(L("确定删除该好友吗？", "Remove this friend?"))) return;
      var call = a[0] === "phok" ? CN.api("POST", "/api/placeholders/" + uid + "/claim/approve") : a[0] === "phno" ? CN.api("DELETE", "/api/placeholders/" + uid + "/claim")
        : a[0] === "accept" ? CN.api("POST", "/api/friends/" + uid, {}) : a[0] === "confirm" ? CN.api("POST", "/api/friends/" + uid + "/relation/confirm")
        : a[0] === "unrel" ? CN.api("PUT", "/api/friends/" + uid + "/relation", { relation: "" }) : CN.api("DELETE", "/api/friends/" + uid);
      call.then(function () { CN.refreshUnread(); load(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    bindRelPicker(view, load);
  };

  /* ============================================================== invitation link */
  CN.views.join = function (view, query, token) {
    view.innerHTML = '<div class="wrap page narrow"><p class="muted">…</p></div>';
    CN.api("GET", "/api/join/" + encodeURIComponent(token)).then(function (j) {
      var v = j.invite, c = v.conf ? CN.remember([v.conf])[0] : null;
      if (!c) throw { status: 404 };
      var next = "/c/" + encodeURIComponent(c.id);
      var auth = "?invite=" + encodeURIComponent(token) + "&next=" + encodeURIComponent(next);
      view.innerHTML = '<div class="wrap page narrow"><section class="panel invite-card">' + CN.coverHtml(c, "hero-cover") +
        '<div class="invite-body"><div class="invite-from">' + CN.avatar(v.from, 48) + "<p>" + esc(L("{name} 邀请您参加", "{name} invites you to", { name: v.from.name })) + "</p></div>" +
        "<h1>" + esc(c.acronym + " " + c.year) + '</h1><p class="muted">' + esc(c.name) + "</p><p>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</p>" +
        (v.group ? '<p class="muted small">' + esc(L("接受后将加入结伴小组「{title}」（{members} 人）。", "You will join the travel group “{title}” ({members} people).", { title: v.group.title, members: v.group.members })) + "</p>" : "") +
        '<div class="row-actions">' + (CN.me ? '<button class="btn sun" data-join="going">' + esc(L("接受", "Accept")) + '</button><button class="btn ghost" data-join="interested">' + esc(L("暂时关注", "Follow only")) + "</button>"
          : '<a class="btn sun" href="#/register' + auth + '">' + esc(L("注册并加入", "Register and join")) + '</a><a class="btn ghost" href="#/login' + auth + '">' + esc(L("已有账号，登录", "Sign in to my account")) + "</a>") +
        '</div><p class="muted small">' + esc(L("Confeine 是面向学者的学术会议社区：查询全球学术会议，了解同行参会计划，并结伴参会。", "Confeine is an academic conference community: find conferences worldwide, see where colleagues are going and travel together.")) + "</p></div></section></div>";
      view.addEventListener("click", function (e) {
        var b = e.target.closest("[data-join]"); if (!b) return;
        CN.api("POST", "/api/join/" + encodeURIComponent(token), { status: b.dataset.join }).then(function () {
          CN.toast(L("已加入", "You have joined")); location.hash = "#" + next;
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      });
    }).catch(function (e) { notFound(view, e && e.status === 404 ? L("该邀请链接无效或已过期", "This invitation link is invalid or has expired") : CN.errText(e)); });
  };
})();
