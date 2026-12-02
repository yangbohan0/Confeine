/* Data center: the admin console, loaded only by admin.html. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  function fieldSubLabel(f, s) { return CN.fieldName(f, s) || f; }
  function dateRange(p) { return p.start + (p.end && p.end !== p.start ? " → " + p.end : ""); }
  function placeOf(p) { return [p.city, CN.countryName(p.country)].filter(Boolean).join(" · "); }
  function pct(x) { return Math.round((x || 0) * 100) + "%"; }

  /* ============================================================= admin */
  CN.views.admin = function (view, query) {
    if (!CN.me || !CN.me.is_admin) {
      view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("只有管理员可以进入数据中心", "Only admins can open the data center")) + "</h3></div></div>";
      return;
    }
    var tab = query.get("tab") || "review";
    // Organisation accounts and paid consultations are hidden from the public site until the switch on the Analytics tab is on.
    var off = CN.feature("enterprise") ? "" : L("（未开放）", " (off)");
    var TABS = [["analytics", L("运营看板", "Analytics")], ["review", L("审核队列", "Review queue")], ["submissions", L("会议提交", "Submissions")], ["feedback", L("用户反馈", "Feedback")], ["reports", L("举报处理", "Reports")], ["coaching", L("投稿咨询", "Coaching")], ["claims", L("报告认领", "Talk claims")], ["orgs", L("企业机构", "Organisations") + off], ["consults", L("付费咨询", "Consultations") + off], ["series", L("会议系列", "Series")],
      ["new", L("新建系列", "New series")], ["sources", L("发现来源", "Discovery sources")], ["programme", L("会议日程", "Programme")], ["coverage", L("学科覆盖", "Coverage")]];
    view.innerHTML = '<div class="wrap page"><div class="page-head admin-head"><div><p class="eyebrow">Confeine</p><h1>' + esc(L("数据中心", "Data center")) +
      '</h1><p class="muted">' + esc(L("核心会议数据库：追踪程序的发现、学者投稿和会议系列都在这里管理。", "The core conference database: tracker findings, submissions and series.")) + "</p></div>" +
      '<button class="btn sun" id="run-tracker">' + esc(L("立即运行一轮追踪", "Run the tracker now")) + "</button></div>" +
      '<div class="stat-row" id="ov"></div>' +
      '<div class="tabs">' + TABS.map(function (t) { return '<a class="' + (tab === t[0] ? "on" : "") + '" href="#/?tab=' + t[0] + '">' + esc(t[1]) + "</a>"; }).join("") + "</div>" +
      '<div id="admin-body"><p class="muted">…</p></div></div>';

    function overview() {
      CN.api("GET", "/api/admin/overview").then(function (o) {
        function st(n, label, warn) { return '<div class="ov' + (warn && n ? " warn" : "") + '"><b>' + n + "</b><span>" + esc(label) + "</span></div>"; }
        $("#ov").innerHTML = st(o.series, L("会议系列", "series")) + st(o.tracked, L("自动追踪中", "tracked")) + st(o.upcoming, L("即将举办的届次", "upcoming editions")) +
          st(o.verified30, L("30 天内官网核实", "verified in 30 days")) + st(o.reviews, L("待审核发现", "findings to review"), true) +
          st(o.submissions, L("待审会议提交", "submissions to review"), true) + st(o.feedback || 0, L("新的用户反馈", "new feedback"), true) + st(o.reports, L("待处理举报", "open reports"), true) + st(o.coaching || 0, L("新的投稿咨询", "new coaching requests"), true) + st(o.claims || 0, L("待审报告认领与日程", "talk claims and programmes"), true) + st(o.orgs || 0, L("待审企业机构", "organisations to verify"), true) + st(o.checks24h, L("24 小时内检查网页", "pages checked in 24h")) + st(o.sources, L("发现来源", "discovery sources"));
        if (tab === "coverage") coverage(o);
      });
    }
    overview();
    $("#run-tracker").addEventListener("click", function () {
      CN.api("POST", "/api/admin/tracker/run").then(function () { CN.toast(L("追踪已开始，几分钟后刷新查看结果", "Tracker started. Refresh in a few minutes.")); });
    });

    var body = $("#admin-body");
    if (tab === "review") review();
    else if (tab === "submissions") submissions();
    else if (tab === "series") seriesList(query.get("id"));
    else if (tab === "new") newSeries();
    else if (tab === "sources") sources();
    else if (tab === "reports") reports();
    else if (tab === "coaching") coaching(query.get("status") || "new");
    else if (tab === "feedback") feedback(query.get("status") || "new");
    else if (tab === "programme") programme(query.get("conf"));
    else if (tab === "analytics") CN.adminAnalytics(body, query);
    else if (tab === "claims" && CN.adminClaims) CN.adminClaims(body, overview);
    else if (tab === "orgs" && CN.adminOrgs) CN.adminOrgs(body, overview);
    else if (tab === "consults" && CN.adminConsults) CN.adminConsults(body, query);

    /* ---------------- review queue ---------------- */
    function review(source) {
      var SRC = { tracker: L("追踪器", "Tracker"), discovery: L("学会日历发现", "Society calendars"), inspire: "INSPIRE-HEP (CC0)" };
      CN.api("GET", "/api/admin/review" + (source ? "?source=" + encodeURIComponent(source) : "")).then(function (j) {
        var bar = j.sources.length > 1 || source ? '<div class="review-src"><button class="chip' + (source ? "" : " chip-top") + '" data-src="">' + esc(L("全部", "All")) + "</button>" +
          j.sources.map(function (s) { return '<button class="chip' + (s.source === source ? " chip-top" : "") + '" data-src="' + esc(s.source) + '">' + esc((SRC[s.source] || s.source) + " · " + s.n) + "</button>"; }).join("") +
          (source && j.items.length ? '<span></span><button class="btn small" data-bulk="approve">' + esc(L("全部通过（" + j.items.length + " 条）", "Approve all " + j.items.length)) +
            '</button><button class="btn ghost small" data-bulk="reject">' + esc(L("全部拒绝", "Reject all")) + "</button>" : "") + "</div>" : "";
        if (!j.items.length) { body.innerHTML = bar + '<div class="empty"><h3>' + esc(L("没有待审核的发现", "Nothing to review")) + "</h3><p>" + esc(L("追踪程序发现新届次或日期变动时，会出现在这里。", "New editions and date changes found by the tracker appear here.")) + "</p></div>"; return; }
        body.innerHTML = bar + '<div class="review-list">' + j.items.map(function (it) {
          var p = it.proposal, cur = it.current, isNew = it.kind === "new_series";
          var dl = (p.deadlines || []).map(function (d) { return d.type + " " + d.utc.slice(0, 10); }).join(" · ");
          var from = it.evidence.source ? '<span class="chip">' + esc(SRC[it.evidence.source] || it.evidence.source) + "</span>" : "";
          var kind = isNew ? L("发现新会议系列", "New conference series") : it.kind === "new_edition" ? L("发现新届次", "New edition") : L("日期可能变了", "Dates may have changed");
          var title = isNew ? (p.acronym || "?") + " " + (p.year || "") : it.series.acronym + " " + (p.year || "");
          var sub = isNew ? p.name + (p.organizer ? " · " + p.organizer : "") + (p.field ? " · " + fieldSubLabel(p.field, p.sub) : "") : it.series.name + " · " + fieldSubLabel(it.series.field, it.series.sub);
          return '<article class="review" data-id="' + it.id + '" data-kind="' + it.kind + '"><div class="review-top"><span class="chip ' + (it.kind === "changed_edition" ? "warn-chip" : "chip-top") + '">' + esc(kind) +
            '</span><b>' + esc(title) + '</b><span class="muted small">' + esc(sub) +
            '</span><span class="conf-meter" title="' + esc(L("识别可信度", "Confidence")) + '">' + pct(it.confidence) + "</span></div>" +
            '<div class="review-body">' + (cur ? '<div><small class="muted">' + esc(L("现在", "Now")) + "</small><p>" + esc(dateRange(cur) + " · " + placeOf(cur)) + "</p></div>" : "") +
            '<div><small class="muted">' + esc(cur ? L("官网显示", "Website says") : L("识别结果", "Found")) + "</small><p><b>" + esc(dateRange(p)) + "</b> · " + esc(placeOf(p) || L("城市未识别", "city not found")) + "</p>" +
              (dl ? '<p class="small">' + esc(L("截止：", "Deadlines: ") + dl) + "</p>" : "") + "</div>" +
            '<blockquote>“…' + esc(it.evidence.snippet || "") + '…”</blockquote><p class="review-links">' + from + '<a href="' + esc(CN.safeUrl(it.evidence.url) || "#") + '" target="_blank" rel="noopener" class="small">' + esc(it.evidence.source ? L("打开来源记录 ↗", "Open the source record ↗") : L("打开官网核对 ↗", "Check the official page ↗")) + "</a>" +
            (it.evidence.source && p.link && p.link !== it.evidence.url ? '<a href="' + esc(CN.safeUrl(p.link) || "#") + '" target="_blank" rel="noopener" class="small">' + esc(L("会议官网 ↗", "Conference website ↗")) + "</a>" : "") + "</p></div>" +
            '<form class="review-edit" hidden>' + (isNew ? '<input name="acronym" value="' + esc(p.acronym || "") + '" placeholder="' + esc(L("简称", "Acronym")) + '">' +
              '<input name="name" class="wide-in" value="' + esc(p.name || "") + '" placeholder="' + esc(L("会议全称（不含年份）", "Name (no year)")) + '">' +
              CN.fieldPicker(p.field ? (p.sub ? p.field + ":" + p.sub : p.field) : "") : "") +
            '<input name="start" type="date" value="' + esc(p.start) + '"><input name="end" type="date" value="' + esc(p.end) + '">' +
            '<input name="city" value="' + esc(p.city || "") + '" placeholder="' + esc(L("城市", "City")) + '"><select name="country"><option value="">—</option>' + CN.countryOptions(p.country || "") + "</select>" +
            '<input name="link" value="' + esc(p.link || "") + '"></form>' +
            '<div class="row-actions"><button class="btn small" data-act="approve">' + esc(L("通过", "Approve")) + '</button><button class="btn ghost small" data-act="edit">' + esc(L("修改", "Edit")) +
            '</button><button class="btn ghost small" data-act="reject">' + esc(L("拒绝", "Reject")) + "</button></div></article>";
        }).join("") + "</div>";
      });
      body.onclick = function (e) {
        var sb = e.target.closest("[data-src]");
        if (sb) { review(sb.dataset.src || undefined); return; }
        var bb = e.target.closest("[data-bulk]");
        if (bb) {
          var ids = [].map.call(body.querySelectorAll(".review"), function (c) { return +c.dataset.id; });
          var verb = bb.dataset.bulk === "approve" ? L("通过", "approve") : L("拒绝", "reject");
          if (!window.confirm(L("确定" + verb + "这 " + ids.length + " 条吗？通过后会直接显示在网站上。", "Really " + verb + " these " + ids.length + " items? Approved items appear on the site right away."))) return;
          bb.disabled = true;
          CN.api("POST", "/api/admin/review/bulk", { action: bb.dataset.bulk, ids: ids }).then(function (r) {
            CN.toast(L("已处理 " + r.done + " 条" + (r.failed.length ? "，" + r.failed.length + " 条需要逐条处理（缺简称等）" : ""), r.done + " done" + (r.failed.length ? ", " + r.failed.length + " need a closer look (no acronym, etc.)" : "")));
            overview(); CN.reloadData(); review(source);
          }).catch(function (err) { bb.disabled = false; CN.toast(CN.errText(err), "bad"); });
          return;
        }
        var b = e.target.closest("[data-act]"); if (!b) return;
        var card = b.closest(".review"), id = card.dataset.id, form = $(".review-edit", card), act = b.dataset.act;
        if (act === "edit") { form.hidden = !form.hidden; b.textContent = form.hidden ? L("修改", "Edit") : L("收起", "Close"); return; }
        var payload = { action: act };
        if (act === "approve" && !form.hidden) {
          payload.edits = { start: form.start.value, end: form.end.value, city: form.city.value, country: form.country.value, link: form.link.value };
          if (form.acronym) { var fs = form.fieldsub.value.split(":"); Object.assign(payload.edits, { acronym: form.acronym.value, name: form.name.value, field: fs[0], sub: fs[1] || "" }); }
        } else if (act === "approve" && card.dataset.kind === "new_series" && !/^[A-Za-z]/.test(($(".review-top b", card).textContent || "").trim())) {
          form.hidden = false; CN.toast(L("请先补上简称和名称", "Add an acronym and name first"), "bad"); return;
        }
        CN.api("POST", "/api/admin/review/" + id, payload).then(function () {
          card.remove(); CN.toast(act === "approve" ? L("已更新到数据库", "Saved to the database") : L("已拒绝", "Rejected")); overview(); CN.reloadData();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
    }

    /* ---------------- submissions: new listings and updates from organizers ---------------- */
    function submissions(status) {
      status = status || query.get("status") || "pending";
      var ROLE = { chair: L("大会/程序主席", "Chair"), committee: L("委员会成员", "Committee member"), secretariat: L("秘书处", "Secretariat"), society: L("主办机构人员", "Society staff"), other: L("其他主办方人员", "Other organizer") };
      var DLN = { "submission-open": L("投稿开放", "Submissions open"), abstract: L("摘要截止", "Abstract"), paper: L("论文截止", "Paper"), notification: L("录用通知", "Notification"), "camera-ready": L("终稿", "Camera-ready"), registration: L("注册截止", "Registration") };
      var FIELD = { name: L("全称", "Full name"), organizer: L("主办单位", "Organizer"), start: L("开幕", "Start"), end: L("闭幕", "End"), city: L("城市", "City"), country: L("国家", "Country"), mode: L("形式", "Format"),
        venue: L("会场", "Venue"), link: L("官网", "Website"), cfp_link: L("征稿页", "Call for papers"), reg_link: L("注册页", "Registration"), about: L("简介", "Overview"), programme: L("日程条数", "Programme items"), image: L("图片", "Image"), fees: L("注册费", "Registration fees") };
      var sub = '<div class="subtabs">' + [["pending", L("待审核", "Pending")], ["approved", L("已通过", "Approved")], ["rejected", L("未通过", "Rejected")], ["organizers", L("主办方账号", "Organizer accounts")]].map(function (t) {
        return '<a class="' + (status === t[0] ? "on" : "") + '" href="#/?tab=submissions&status=' + t[0] + '">' + esc(t[1]) + "</a>"; }).join("") + "</div>";
      if (status === "organizers") return organizerAccounts(sub);
      CN.api("GET", "/api/admin/submissions?status=" + status).then(function (j) {
        if (!j.submissions.length) { body.innerHTML = sub + '<div class="empty"><h3>' + esc(status === "pending" ? L("没有待审核的提交", "No submissions waiting") : L("暂无记录", "Nothing here yet")) + "</h3></div>"; return; }
        var link = function (u, t) { return CN.safeUrl(u) ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(t || u) + " ↗</a>" : "—"; };
        body.innerHTML = sub + '<div class="review-list">' + j.submissions.map(function (s) {
          var d = s.data, dls = Object.keys(d.deadlines || {});
          var who = (s.user ? s.user.name : "?") + (d.role ? " · " + (ROLE[d.role] || d.role) : s.manager ? "" : " · " + L("非主办方", "not an organizer")) + (s.manager ? " · " + L("已确认的主办方", "confirmed organizer") : "");
          var facts = '<dl class="sub-facts">' +
            "<div><dt>" + esc(L("日期", "Dates")) + "</dt><dd>" + esc(dateRange(d)) + "</dd></div>" +
            "<div><dt>" + esc(L("地点", "Place")) + "</dt><dd>" + esc([d.venue, placeOf(d)].filter(Boolean).join(" · ") || "—") + " · " + esc(d.mode) + "</dd></div>" +
            "<div><dt>" + esc(L("主办", "Organizer")) + "</dt><dd>" + esc(d.organizer || "—") + "</dd></div>" +
            "<div><dt>" + esc(L("官网", "Website")) + "</dt><dd>" + link(d.link) + "</dd></div>" +
            (d.cfp_link ? "<div><dt>" + esc(L("征稿页", "CFP")) + "</dt><dd>" + link(d.cfp_link) + "</dd></div>" : "") +
            (d.reg_link ? "<div><dt>" + esc(L("注册页", "Registration")) + "</dt><dd>" + link(d.reg_link) + "</dd></div>" : "") +
            (d.fees ? "<div><dt>" + esc(L("注册费", "Fees")) + "</dt><dd>" + d.fees.items.map(function (x) { return esc(x.label + ": " + d.fees.currency + " " + x.amount + (x.tags.length ? " (" + x.tags.join(", ") + ")" : "")); }).join("<br>") + "</dd></div>" : "") +
            "<div><dt>" + esc(L("投稿时间线", "Timeline")) + "</dt><dd>" + (dls.length ? dls.map(function (k) { return esc((DLN[k] || k) + " " + d.deadlines[k]); }).join("<br>") + "<br><small>" + esc(d.dl_tz ? "UTC" + d.dl_tz : L("按 AoE（UTC−12）", "AoE (UTC−12)")) + "</small>" : "—") + "</dd></div>" +
            (s.docs && s.docs.length ? "<div><dt>" + esc(L("随附材料", "Documents")) + "</dt><dd>" + s.docs.map(function (x) {
              return '<a href="/api/submission-docs/' + x.id + '" target="_blank" rel="noopener">' + esc(x.name) + " ↗</a>"; }).join("<br>") + "</dd></div>" : "") +
            "<div><dt>" + esc(L("日程", "Programme")) + "</dt><dd>" + (Array.isArray(d.talks) ? esc(L(d.talks.length + " 条", d.talks.length + " items") + (d.tz ? " · " + d.tz : "")) : "—") + "</dd></div>" +
            "<div><dt>" + esc(L("提交人", "Sent by")) + "</dt><dd>" + esc(who) + (d.contact_email ? '<br><a href="mailto:' + esc(d.contact_email) + '">' + esc((d.contact_name ? d.contact_name + " · " : "") + d.contact_email) + "</a>" : "") + "</dd></div></dl>";
          var changes = s.changes ? '<div class="sub-diff"><b>' + esc(L("改动", "Changes")) + "</b>" + (s.changes.length ? "<table>" + s.changes.map(function (c) {
            var k = c.field.indexOf("deadline:") === 0 ? DLN[c.field.slice(9)] || c.field : FIELD[c.field] || c.field;
            var cut = function (x) { return x.length > 160 ? x.slice(0, 157) + "…" : x; };
            if (c.field === "programme") return "<tr><th>" + esc(L("日程", "Programme")) + '</th><td colspan="2">' + esc(L(c.from + " → " + c.to + " 条：修改 " + c.changed + "、新增 " + c.added + "、删除 " + c.removed,
              c.from + " → " + c.to + " items: " + c.changed + " changed, " + c.added + " added, " + c.removed + " removed")) + '<br><small class="muted">' + esc(L("通过后，收藏了被修改或取消报告的学者会收到通知。", "On approval, scholars who saved a changed or cancelled talk are notified.")) + "</small></td></tr>";
            return "<tr><th>" + esc(k) + '</th><td class="was">' + esc(cut(c.from) || "—") + '</td><td class="now">' + esc(cut(c.to) || "—") + "</td></tr>"; }).join("") + "</table>"
            : '<p class="muted small">' + esc(L("与当前信息相同", "No differences from the listing")) + "</p>") + "</div>" : "";
          var prog = Array.isArray(d.talks) && d.talks.length ? '<details class="sub-prog"><summary>' + esc(L("查看日程（前 8 条）", "Programme (first 8 rows)")) + '</summary><table class="stable">' + d.talks.slice(0, 8).map(function (t) {
            return "<tr><td>" + esc(t.start.replace("T", " ")) + "</td><td>" + esc(t.room) + "</td><td>" + esc(t.kind) + "</td><td>" + esc(t.title) + '<br><small class="muted">' + esc(t.speakers) + "</small></td></tr>"; }).join("") + "</table></details>" : "";
          return '<article class="review" data-sid="' + s.id + '"><div class="review-top"><span class="chip' + (s.kind === "edit" ? " chip-top" : "") + '">' + esc(s.kind === "edit" ? L("信息更新", "Update") : L("新会议", "New listing")) + "</span><b>" + esc(d.acronym + " " + d.start.slice(0, 4)) +
            '</b><span class="muted small">' + esc(d.name + " · " + fieldSubLabel(d.field, d.sub)) + "</span>" + (s.conf ? ' <a class="small" href="/#/c/' + encodeURIComponent(s.conf.id) + '" target="_blank" rel="noopener">' + esc(L("会议页", "Conference page")) + " ↗</a>" : "") + "</div>" +
            (s.duplicate ? '<p class="sub-warn">' + esc(L("可能与已收录的会议重复：", "May duplicate a listed conference: ") + s.duplicate.acronym + " " + s.duplicate.year) + "</p>" : "") +
            '<div class="review-body">' + facts + changes + (d.about && !s.changes ? '<p class="sub-about">' + esc(d.about) + "</p>" : "") + prog +
            (d.note ? '<p class="small"><b>' + esc(L("备注：", "Note: ")) + "</b>" + esc(d.note) + "</p>" : "") +
            (d.image ? '<img class="sub-poster" src="' + esc(CN.asset ? CN.asset(d.image) : d.image) + '" alt="">' : "") + "</div>" +
            (s.status === "pending" ? '<div class="row-actions">' + (d.role ? '<label class="f-check"><input type="checkbox" class="grant" checked><span>' + esc(L("确认其主办方身份（之后可直接维护该会议）", "Confirm as an organizer of this conference")) + "</span></label>" : "") +
              '<input class="note" placeholder="' + esc(L("审核意见（可选，提交人可见）", "Note to the sender (optional)")) + '"><button class="btn small" data-sact="approve">' + esc(L("通过并发布", "Approve and publish")) +
              '</button><button class="btn ghost small" data-sact="reject">' + esc(L("不通过", "Reject")) + "</button></div>"
              : '<p class="muted small">' + esc(STATUSN(s.status) + (s.reviewed_at ? " · " + s.reviewed_at.slice(0, 10) : "") + (s.review_note ? " · " + s.review_note : "")) + "</p>") + "</article>";
        }).join("") + "</div>";
      });
      function STATUSN(x) { return x === "approved" ? L("已通过", "Approved") : L("未通过", "Rejected"); }
      body.onclick = function (e) {
        var b = e.target.closest("[data-sact]"); if (!b) return;
        var card = b.closest(".review"), grant = $(".grant", card);
        b.disabled = true;
        CN.api("POST", "/api/admin/submissions/" + card.dataset.sid + "/review", { action: b.dataset.sact, note: $(".note", card).value, grant: !!(grant && grant.checked) }).then(function () {
          card.remove(); CN.toast(b.dataset.sact === "approve" ? L("已发布", "Published") : L("已处理", "Done")); overview(); CN.reloadData();
        }).catch(function (err) { b.disabled = false; CN.toast(CN.errText(err), "bad"); });
      };
    }
    function organizerAccounts(sub) {
      CN.api("GET", "/api/admin/organizers").then(function (j) {
        body.innerHTML = sub + (j.organizers.length ? '<div class="table-scroll"><table class="stable"><thead><tr><th>' + esc(L("会议", "Conference")) + "</th><th>" + esc(L("主办方", "Organizer")) + "</th><th>" + esc(L("身份", "Role")) + "</th><th>" + esc(L("联系邮箱", "Contact")) + "</th><th>" + esc(L("确认时间", "Since")) + "</th><th></th></tr></thead><tbody>" +
          j.organizers.map(function (o) {
            return "<tr><td>" + esc(o.conf.acronym ? o.conf.acronym + " " + o.conf.year : o.conf.id) + "</td><td>" + esc(o.user ? o.user.name : "?") + "</td><td>" + esc(o.role) + "</td><td>" + esc(o.contact_email) + "</td><td>" + esc((o.created_at || "").slice(0, 10)) +
              '</td><td><button class="linkbtn small muted" data-revoke="' + esc(o.conf.id) + "/" + (o.user ? o.user.id : 0) + '">' + esc(L("取消身份", "Revoke")) + "</button></td></tr>";
          }).join("") + "</tbody></table></div>" : '<div class="empty"><h3>' + esc(L("还没有确认的主办方", "No confirmed organizers yet")) + "</h3></div>");
      });
      body.onclick = function (e) {
        var b = e.target.closest("[data-revoke]"); if (!b) return;
        var parts = b.dataset.revoke.split("/");
        CN.api("DELETE", "/api/admin/organizers/" + encodeURIComponent(parts[0]) + "/" + parts[1]).then(function () { b.closest("tr").remove(); CN.toast(L("已取消", "Revoked")); });
      };
    }

    /* ---------------- series ---------------- */
    function seriesList(openId) {
      body.innerHTML = '<div class="toolbar"><input id="sq" type="search" placeholder="' + esc(L("搜索简称、全称或主办方", "Search acronym, name or organizer")) + '"><select id="sf"><option value="">' +
        esc(L("全部领域", "All fields")) + "</option>" + CN.fieldOptions("") + '</select><span></span></div><div class="series-wrap"><div id="slist"></div><aside id="sdetail" class="panel" hidden></aside></div>';
      var t;
      function load() {
        var p = new URLSearchParams();
        if ($("#sq").value) p.set("q", $("#sq").value);
        if ($("#sf").value) p.set("field", $("#sf").value);
        CN.api("GET", "/api/admin/series?" + p).then(function (j) {
          $("#slist").innerHTML = '<div class="table-scroll"><table class="stable"><thead><tr><th>' + esc(L("系列", "Series")) + "</th><th>" + esc(L("领域", "Field")) + "</th><th>" +
            esc(L("下一届", "Next")) + "</th><th>" + esc(L("上次检查", "Last check")) + "</th><th>" + esc(L("追踪", "Tracking")) + "</th></tr></thead><tbody>" +
            j.series.map(function (s) {
              return '<tr data-sid="' + s.id + '"><td><b>' + esc(s.acronym) + "</b><small>" + esc(s.name) + "</small></td><td>" + esc(fieldSubLabel(s.field, s.sub)) + "</td><td>" + esc(s.next_start || "—") +
                "</td><td>" + esc(s.last_checked_at ? s.last_checked_at.slice(0, 10) : L("未检查", "never")) + (s.check_failures ? ' <span class="chip warn-chip">' + esc(L("访问失败 ", "failed ") + s.check_failures) + "</span>" : "") +
                "</td><td>" + (s.tracking ? "✓" : "—") + "</td></tr>";
            }).join("") + "</tbody></table></div>" + (j.series.length >= 500 ? '<p class="muted small">' + esc(L("只显示前 500 个，请用搜索缩小范围", "Showing the first 500; search to narrow down")) + "</p>" : "");
        });
      }
      $("#sq").addEventListener("input", function () { clearTimeout(t); t = setTimeout(load, 250); });
      $("#sf").addEventListener("change", load);
      $("#slist").addEventListener("click", function (e) { var tr = e.target.closest("[data-sid]"); if (tr) detail(tr.dataset.sid); });
      load();
      if (openId) detail(openId);
    }

    function detail(id) {
      var box = $("#sdetail");
      box.hidden = false;
      box.innerHTML = '<p class="muted">…</p>';
      CN.api("GET", "/api/admin/series/" + id).then(function (j) {
        var s = j.series;
        box.innerHTML = '<div class="panel-head"><h2>' + esc(s.acronym) + '</h2><button class="linkbtn" id="sclose">✕</button></div>' +
          '<form id="sform" class="form-grid one">' +
          inp("name", L("全称", "Name"), s.name) + inp("organizer", L("主办方", "Organizer"), s.organizer) + inp("website", L("系列官网（追踪起点）", "Series website (tracker start page)"), s.website) +
          '<div class="f"><span>' + esc(L("主标签：领域", "Primary: field")) + "</span>" + CN.fieldPicker(s.sub ? s.field + ":" + s.sub : s.field, { required: true }) + "</div>" +
          inp("tags", L("副标签（逗号分隔：相关学科或关键词）", "Secondary tags (comma separated)"), (s.tags || []).join(", ")) +
          '<label class="f"><span>' + esc(L("举办频率", "Frequency")) + '</span><select name="frequency">' + opt("annual", L("每年", "Annual"), s.frequency) + opt("biennial", L("两年一届", "Biennial"), s.frequency) + opt("irregular", L("不定期", "Irregular"), s.frequency) + "</select></label>" +
          '<label class="f"><span>' + esc(L("等级", "Tier")) + '</span><select name="tier">' + opt("flagship", L("旗舰", "Flagship"), s.tier) + opt("major", L("重要", "Major"), s.tier) + opt("regional", L("区域性", "Regional"), s.tier) + "</select></label>" +
          '<label class="f-check"><input type="checkbox" name="tracking"' + (s.tracking ? " checked" : "") + "><span>" + esc(L("自动追踪这个系列", "Track this series automatically")) + "</span></label>" +
          '<div class="row-actions"><button class="btn small" type="submit">' + esc(L("保存", "Save")) + '</button><button class="btn ghost small" type="button" id="check-now">' + esc(L("立即检查官网", "Check website now")) + "</button></div></form>" +
          '<div id="check-result"></div>' +
          '<h3 class="sub-h">' + esc(L("届次", "Editions")) + '</h3><ul class="admin-list">' + j.editions.map(function (e) {
            return "<li><span><b>" + esc(e.year) + "</b> " + esc(dateRange(e)) + "<small>" + esc(placeOf(e)) + " · " + esc(e.origin) + (e.verified_at ? " · " + L("核实于 ", "verified ") + e.verified_at.slice(0, 10) : "") + "</small></span>" +
              (e.status === "cancelled" ? '<span class="chip">' + esc(L("已取消", "cancelled")) + "</span>" : "") +
              '<button type="button" class="linkbtn small" data-dl-edit="' + esc(e.id) + '">' + esc(L("截止日期", "Deadlines") + " (" + (e.deadlines || []).length + ")") + "</button>" +
              '<div class="dl-admin" data-dl-box="' + esc(e.id) + '" hidden></div></li>';
          }).join("") + "</ul>" +
          '<form id="eform" class="form-grid one"><h3 class="sub-h">' + esc(L("添加 / 修改一届", "Add or update an edition")) + "</h3>" +
          '<div class="inline-form wrapy"><input name="start" type="date" required><input name="end" type="date" required><input name="city" placeholder="' + esc(L("城市", "City")) + '">' +
          '<select name="country"><option value="">—</option>' + CN.countryOptions("") + '</select><input name="link" placeholder="https://"><input name="deadline" type="date" title="' + esc(L("投稿截止", "Paper deadline")) + '"></div>' +
          // Conferences without an official website (often university-run): where the facts come from and how to reach the organizers.
          '<details class="ed-notice"><summary>' + esc(L("没有官网？填写信息来源", "No official website? Say where the facts come from")) + "</summary>" +
          '<div class="inline-form wrapy"><select name="source_kind"><option value="">' + esc(L("信息来源类型", "Source type")) + "</option>" +
          [["news", L("学校/学院新闻或活动页", "University news or events page")], ["poster", L("征稿海报或 PDF", "Call-for-papers poster or PDF")], ["email", L("主办方通知邮件", "Announcement email")],
            ["social", L("社交媒体帖子", "Social media post")], ["form", L("报名表单", "Registration form")], ["organizer", L("主办方提供的材料", "Documents from the organizers")]].map(function (k) {
            return '<option value="' + k[0] + '">' + esc(k[1]) + "</option>"; }).join("") + "</select>" +
          '<input name="source" placeholder="' + esc(L("来源链接（可公开时填写）", "Source link, if public")) + '">' +
          '<input name="source_note" maxlength="200" placeholder="' + esc(L("来源说明（公开显示，英文）", "Public note, e.g. Call-for-papers poster, Nov 2026")) + '">' +
          '<input name="contact" placeholder="' + esc(L("报名链接或主办方公开邮箱", "Registration link or organizers' public email")) + '"></div>' +
          '<div class="inline-form wrapy"><span class="muted small">' + esc(L("待确认：", "Still to be confirmed: ")) + "</span>" +
          [["dates", L("日期", "Dates")], ["venue", L("地点", "Venue")], ["deadlines", L("截止日期", "Deadlines")], ["fees", L("费用", "Fees")]].map(function (k) {
            return '<label class="f-check"><input type="checkbox" name="unconfirmed" value="' + k[0] + '"><span>' + esc(k[1]) + "</span></label>"; }).join("") + "</div></details>" +
          '<div class="row-actions"><button class="btn small" type="submit">' + esc(L("保存这一届", "Save edition")) + "</button></div></form>" +
          '<h3 class="sub-h">' + esc(L("最近的追踪记录", "Recent tracker checks")) + '</h3><ul class="admin-list small">' + (j.checks.length ? j.checks.map(function (c) {
            return "<li><span>" + esc(c.fetched_at.slice(0, 16).replace("T", " ")) + " · " + esc(c.outcome) + "<small>" + esc(c.url) + "</small></span></li>";
          }).join("") : '<li class="muted">' + esc(L("还没有检查过", "Not checked yet")) + "</li>") + "</ul>";
        $("#sclose").onclick = function () { box.hidden = true; };
        // Every deadline of one edition, by kind. Date-only entries mean the end of that day, Anywhere on Earth.
        var DL_KINDS = [["submission-open", L("投稿开放", "Submissions open")], ["abstract", L("摘要截止", "Abstract")], ["paper", L("论文截止", "Paper")], ["notification", L("录用通知", "Notification")],
          ["camera-ready", L("终稿截止", "Camera-ready")], ["registration", L("注册截止（早鸟）", "Registration (early)")]];
        box.querySelectorAll("[data-dl-edit]").forEach(function (b) {
          b.onclick = function () {
            var eid = b.dataset.dlEdit, ed = j.editions.filter(function (x) { return x.id === eid; })[0], dbox = box.querySelector('[data-dl-box="' + eid + '"]');
            if (!dbox.hidden) { dbox.hidden = true; return; }
            var aoeDay = function (utc) { return new Date(Date.parse(utc) - 12 * 3600e3).toISOString().slice(0, 10); };
            var known = {}, others = [];
            (ed.deadlines || []).forEach(function (d) { var k = DL_KINDS.some(function (x) { return x[0] === d.type; }) ? d.type : null; if (k && !known[k]) known[k] = d; else others.push(d); });
            dbox.innerHTML = '<form class="inline-form wrapy">' + DL_KINDS.map(function (k) {
              return '<label class="f"><span>' + esc(k[1]) + '</span><input type="date" name="' + k[0] + '" value="' + (known[k[0]] ? aoeDay(known[k[0]].utc) : "") + '"></label>';
            }).join("") + (others.length ? '<p class="muted small">' + esc(L("另有 " + others.length + " 个其他截止会保留：", "Kept as they are: ")) + esc(others.map(function (d) { return d.type + " " + d.utc.slice(0, 10); }).join(", ")) + "</p>" : "") +
              '<p class="muted small">' + esc(L("截止日期按“地球上任何地方”（AoE）当天 23:59 计算，投稿开放按当天 0:00 计算。", "Deadlines count until 23:59 Anywhere on Earth; opening dates from 00:00.")) + '</p><button class="btn small" type="submit">' + esc(L("保存截止日期", "Save deadlines")) + "</button></form>";
            dbox.hidden = false;
            dbox.querySelector("form").onsubmit = function (ev) {
              ev.preventDefault();
              var fm = ev.target, list = others.map(function (d) { return { type: d.type, utc: d.utc, note: d.note || "" }; });
              DL_KINDS.forEach(function (k) {
                var v = fm[k[0]].value; if (!v) return;
                // Unchanged dates keep their exact time (some deadlines aren't at AoE midnight).
                if (known[k[0]] && aoeDay(known[k[0]].utc) === v) list.push({ type: k[0], utc: known[k[0]].utc, note: known[k[0]].note || "" });
                else list.push({ type: k[0], day: v });
              });
              CN.api("PUT", "/api/admin/editions/" + encodeURIComponent(eid) + "/deadlines", { deadlines: list })
                .then(function () { CN.toast(L("截止日期已保存", "Deadlines saved")); CN.reloadData(); detail(id); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
            };
          };
        });
        $("#sform").onsubmit = function (e) {
          e.preventDefault();
          var fm = e.target, fs = fm.fieldsub.value.split(":");
          CN.api("PUT", "/api/admin/series/" + id, { name: fm.name.value, organizer: fm.organizer.value, website: fm.website.value, field: fs[0], sub: fs[1] || "",
            tags: fm.tags.value, frequency: fm.frequency.value, tier: fm.tier.value, tracking: fm.tracking.checked })
            .then(function () { CN.toast(L("已保存", "Saved")); CN.reloadData(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        };
        $("#eform").onsubmit = function (e) {
          e.preventDefault();
          var fm = e.target;
          var body = { start: fm.start.value, end: fm.end.value, city: fm.city.value, country: fm.country.value, link: fm.link.value, deadline: fm.deadline.value };
          var un = Array.prototype.filter.call(fm.querySelectorAll('[name="unconfirmed"]'), function (x) { return x.checked; }).map(function (x) { return x.value; });
          if (fm.source_kind.value || fm.contact.value.trim() || un.length) body.notice = { kind: fm.source_kind.value, note: fm.source_note.value, contact: fm.contact.value.trim(), unconfirmed: un };
          if (fm.source.value.trim()) body.source = fm.source.value.trim();
          CN.api("POST", "/api/admin/series/" + id + "/editions", body)
            .then(function () { CN.toast(L("已保存这一届", "Edition saved")); CN.reloadData(); detail(id); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        };
        $("#check-now").onclick = function () {
          $("#check-result").innerHTML = '<p class="muted small">' + esc(L("正在访问官网…", "Reading the website…")) + "</p>";
          CN.api("POST", "/api/admin/series/" + id + "/check").then(function (r) {
            $("#check-result").innerHTML = '<div class="check-box"><b>' + esc(r.outcome) + "</b>" + r.actions.map(function (a) {
              return "<p>" + esc(a.type + ": " + (a.to ? a.from.join("→") + " ⇒ " + a.to.join("→") : (a.start || "") + (a.end ? "→" + a.end : "") + " " + (a.city || ""))) + "</p>";
            }).join("") + r.pages.map(function (p) { return '<p class="muted small">' + esc((p.ok ? "✓ " : "✗ " + (p.reason || "") + " ") + p.url) + "</p>"; }).join("") + "</div>";
            overview();
          }).catch(function (err) { $("#check-result").innerHTML = '<p class="muted">' + esc(CN.errText(err)) + "</p>"; });
        };
      });
    }
    function inp(name, label, val) { return '<label class="f"><span>' + esc(label) + '</span><input name="' + name + '" value="' + esc(val || "") + '"></label>'; }
    function opt(v, label, cur) { return '<option value="' + v + '"' + (v === cur ? " selected" : "") + ">" + esc(label) + "</option>"; }

    /* ---------------- new series ---------------- */
    function newSeries() {
      body.innerHTML = '<form id="nform" class="panel form-grid"><h2 class="wide">' + esc(L("新建会议系列", "New conference series")) + '</h2><p class="muted small wide">' +
        esc(L("一个系列收录一次，以后每一届都由追踪程序自动跟进。系列官网填学会的会议页或会议主页。", "Add a series once; the tracker follows every future edition. Use the society's meetings page or the conference home page as the website.")) + "</p>" +
        inp("acronym", L("简称", "Acronym"), "") + inp("name", L("全称（不含年份）", "Name (without year)"), "") + inp("organizer", L("主办学会 / 机构", "Organizer"), "") + inp("website", L("系列官网", "Series website"), "") +
        '<div class="f"><span>' + esc(L("主标签：领域", "Primary: field")) + "</span>" + CN.fieldPicker("", { required: true }) + "</div>" +
        inp("tags", L("副标签（逗号分隔）", "Secondary tags (comma separated)"), "") +
        '<label class="f"><span>' + esc(L("举办频率", "Frequency")) + '</span><select name="frequency">' + opt("annual", L("每年", "Annual"), "annual") + opt("biennial", L("两年一届", "Biennial")) + opt("irregular", L("不定期", "Irregular")) + "</select></label>" +
        '<label class="f"><span>' + esc(L("等级", "Tier")) + '</span><select name="tier">' + opt("flagship", L("旗舰", "Flagship")) + opt("major", L("重要", "Major"), "major") + opt("regional", L("区域性", "Regional")) + "</select></label>" +
        '<h3 class="wide sub-h">' + esc(L("最近一届（可选）", "Latest edition (optional)")) + "</h3>" +
        '<label class="f"><span>' + esc(L("开始", "Start")) + '</span><input name="start" type="date"></label><label class="f"><span>' + esc(L("结束", "End")) + '</span><input name="end" type="date"></label>' +
        inp("city", L("城市", "City"), "") + '<label class="f"><span>' + esc(L("国家 / 地区", "Country")) + '</span><select name="country"><option value="">—</option>' + CN.countryOptions("") + "</select></label>" +
        inp("link", L("这一届的网页", "Edition page"), "") + '<label class="f"><span>' + esc(L("投稿截止", "Paper deadline")) + '</span><input name="deadline" type="date"></label>' +
        '<div class="row-actions wide"><button class="btn sun" type="submit">' + esc(L("创建", "Create")) + "</button></div></form>";
      $("#nform").onsubmit = function (e) {
        e.preventDefault();
        var fm = e.target, fs = fm.fieldsub.value.split(":");
        var payload = { acronym: fm.acronym.value, name: fm.name.value, organizer: fm.organizer.value, website: fm.website.value, field: fs[0], sub: fs[1] || "",
          tags: fm.tags.value, frequency: fm.frequency.value, tier: fm.tier.value };
        if (fm.start.value) payload.edition = { start: fm.start.value, end: fm.end.value || fm.start.value, city: fm.city.value, country: fm.country.value, link: fm.link.value, deadline: fm.deadline.value };
        CN.api("POST", "/api/admin/series", payload).then(function (j) {
          CN.toast(L("系列已创建", "Series created")); CN.reloadData(); location.hash = "#/?tab=series&id=" + j.id;
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
    }

    /* ---------------- reports ---------------- */
    /* ---------------- feedback and problem reports (#/feedback on the public site, server/feedback.js) ---------------- */
    function feedback(status) {
      var KIND = { problem: L("问题", "Problem"), suggestion: L("建议", "Suggestion"), question: L("咨询", "Question"), other: L("其他", "Other") };
      var ST = [["new", L("新的", "New")], ["read", L("处理中", "In progress")], ["closed", L("已处理", "Done")], ["all", L("全部", "All")]];
      CN.api("GET", "/api/admin/feedback" + (status === "all" ? "" : "?status=" + status)).then(function (j) {
        var head = '<div class="chips coach-filter">' + ST.map(function (s) { var n = s[0] === "all" ? "" : (j.counts[s[0]] || 0); return '<a class="chip' + (s[0] === status ? " chip-top" : "") + '" href="#/?tab=feedback&status=' + s[0] + '">' + esc(s[1]) + (n !== "" ? " " + n : "") + "</a>"; }).join("") + "</div>";
        if (!j.items.length) { body.innerHTML = head + '<div class="empty"><h3>' + esc(L("没有反馈", "No feedback")) + "</h3><p>" + esc(L("用户在网站或 App 的“意见反馈”页提交的内容会出现在这里，同时发邮件到 FEEDBACK_EMAIL（未设置时发给 ADMIN_EMAILS）。", "Messages sent from \u201cSend feedback\u201d on the site or in the app show up here and are emailed to FEEDBACK_EMAIL (or ADMIN_EMAILS).")) + "</p></div>"; return; }
        body.innerHTML = head + '<div class="review-list">' + j.items.map(function (r) {
          var days = Math.floor((Date.now() - Date.parse(r.created_at.replace(" ", "T") + "Z")) / 864e5);
          var who = r.user ? '<a href="/#/u/' + r.user.id + '" target="_blank" rel="noopener">' + esc(r.user.name) + "</a>" : esc(r.name || L("未登录访客", "Guest"));
          var subject = encodeURIComponent("Re: your feedback to Confeine (#" + r.id + ")");
          return '<article class="review fb-item" data-fid="' + r.id + '"><div class="review-top"><span class="chip ' + (r.status === "new" ? "warn-chip" : "") + '">' + esc(KIND[r.kind] || r.kind) + "</span>" +
            "<b>" + who + '</b><span class="muted small">#' + r.id + " · " + esc(r.lang === "zh" ? "中文" : "English") + "</span>" +
            '<span class="conf-meter">' + esc(days ? L(days + " 天前", days + "d ago") : L("今天", "today")) + "</span></div>" +
            '<div class="review-body"><blockquote>' + esc(r.message) + "</blockquote>" +
            (r.screenshot ? '<a class="fb-shot-thumb" href="/api/admin/feedback/' + r.id + '/screenshot" target="_blank" rel="noopener"><img src="/api/admin/feedback/' + r.id + '/screenshot" alt="' + esc(L("截图", "Screenshot")) + '" loading="lazy"></a>' : "") +
            '<p class="muted small fb-meta">' + esc(L("页面：", "Page: ")) + (/^#\//.test(r.page) ? '<a href="/' + esc(r.page) + '" target="_blank" rel="noopener">' + esc(r.page) + "</a>" : esc(r.page || "—")) + " · " + esc(r.screen || "") + "<br>" + esc(r.agent || "") + "</p>" +
            (r.email ? '<p><a href="mailto:' + esc(r.email) + "?subject=" + subject + '">' + esc(r.email) + "</a></p>" : '<p class="muted small">' + esc(L("未留下邮箱", "No reply address")) + "</p>") +
            '<label class="f"><span>' + esc(L("内部备注", "Internal note")) + '</span><input data-fnote maxlength="1000" value="' + esc(r.admin_note || "") + '"></label></div>' +
            '<div class="row-actions">' + (r.status === "new" ? '<button class="btn small" data-fact="read">' + esc(L("标为处理中", "Mark in progress")) + "</button>" : "") +
            (r.status !== "closed" ? '<button class="btn ghost small" data-fact="closed">' + esc(L("标为已处理", "Mark done")) + "</button>" : '<button class="btn ghost small" data-fact="new">' + esc(L("重新打开", "Reopen")) + "</button>") +
            '<button class="btn ghost small" data-fact="note">' + esc(L("保存备注", "Save note")) + "</button></div></article>";
        }).join("") + "</div>";
      }).catch(function (err) { body.innerHTML = '<p class="muted">' + esc(CN.errText(err)) + "</p>"; });
      body.onclick = function (e) {
        var b = e.target.closest("[data-fact]"); if (!b) return;
        var card = b.closest(".review"), act = b.dataset.fact, note = card.querySelector("[data-fnote]").value;
        CN.api("POST", "/api/admin/feedback/" + card.dataset.fid, act === "note" ? { note: note } : { status: act, note: note }).then(function () {
          CN.toast(L("已保存", "Saved")); overview(); if (act !== "note") feedback(status);
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
    }

    /* ---------------- submission coaching inquiries (from conference pages) ---------------- */
    function coaching(status) {
      var STAGE = { idea: L("还在构思", "Idea or outline"), drafting: L("正在写", "Writing"), draft_ready: L("初稿已完成", "Draft ready"), revising: L("修改或重投", "Revising"), accepted: L("已录用，准备报告", "Accepted, preparing talk") };
      var SERV = { review: L("稿件评审", "Manuscript review"), fit: L("会议定位", "Fit for the conference"), language: L("英语润色", "English editing"), presentation: L("报告辅导", "Talk coaching"), other: L("其他", "Other") };
      var ST = [["new", L("新的", "New")], ["contacted", L("已联系", "Contacted")], ["closed", L("已结束", "Closed")], ["all", L("全部", "All")]];
      CN.api("GET", "/api/admin/coaching" + (status === "all" ? "" : "?status=" + status)).then(function (j) {
        var head = '<div class="chips coach-filter">' + ST.map(function (s) { return '<a class="chip' + (s[0] === status ? " chip-top" : "") + '" href="#/?tab=coaching&status=' + s[0] + '">' + esc(s[1]) + "</a>"; }).join("") + "</div>";
        if (!j.requests.length) { body.innerHTML = head + '<div class="empty"><h3>' + esc(L("没有咨询", "No requests")) + "</h3><p>" + esc(L("学者在会议页点“预约投稿咨询”后，会出现在这里，同时发邮件到 COACHING_EMAIL（未设置时发给 ADMIN_EMAILS）。", "Requests from \u201cRequest a consultation\u201d on conference pages show up here and are emailed to COACHING_EMAIL (or ADMIN_EMAILS).")) + "</p></div>"; return; }
        body.innerHTML = head + '<div class="review-list">' + j.requests.map(function (r) {
          var c = r.conf || {}, days = Math.floor((Date.now() - Date.parse(r.created_at)) / 864e5);
          var nd = (c.deadlines || []).map(function (d) { return Date.parse(d.utc); }).filter(function (ms) { return ms > Date.now(); }).sort()[0];
          var subject = encodeURIComponent("Confeine: your " + (c.acronym ? c.acronym + " " + c.year + " " : "") + "submission");
          return '<article class="review" data-cid="' + r.id + '"><div class="review-top"><span class="chip ' + (r.status === "new" ? "warn-chip" : "") + '">' + esc((ST.filter(function (s) { return s[0] === r.status; })[0] || [0, r.status])[1]) + "</span>" +
            "<b>" + esc(r.name) + '</b><span class="muted small">' + esc([r.institution, r.lang === "zh" ? "中文" : "English", r.user_id ? L("已注册用户 #" + r.user_id, "member #" + r.user_id) : L("未注册访客", "guest")].filter(Boolean).join(" · ")) + "</span>" +
            '<span class="conf-meter">' + esc(days ? L(days + " 天前", days + "d ago") : L("今天", "today")) + "</span></div>" +
            '<div class="review-body"><p><a href="/#/c/' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener"><b>' + esc(c.acronym ? c.acronym + " " + c.year : c.id) + "</b></a> " + esc(c.name || "") +
            (nd ? ' <span class="muted small">' + esc(L("最近截止 ", "next deadline ") + new Date(nd).toISOString().slice(0, 10)) + "</span>" : "") + "</p>" +
            "<p>" + esc(L("进展：", "Stage: ") + (STAGE[r.stage] || "—") + " · " + L("需要：", "Wants: ") + (r.services.map(function (x) { return SERV[x] || x; }).join(", ") || "—")) + "</p>" +
            (r.message ? "<blockquote>" + esc(r.message) + "</blockquote>" : "") +
            '<p><a href="mailto:' + esc(r.email) + "?subject=" + subject + '">' + esc(r.email) + "</a></p>" +
            '<label class="f"><span>' + esc(L("内部备注", "Internal note")) + '</span><input data-cnote maxlength="1000" value="' + esc(r.admin_note || "") + '"></label></div>' +
            '<div class="row-actions">' + (r.status !== "contacted" ? '<button class="btn small" data-cact="contacted">' + esc(L("标为已联系", "Mark contacted")) + "</button>" : "") +
            (r.status !== "closed" ? '<button class="btn ghost small" data-cact="closed">' + esc(L("结束", "Close")) + "</button>" : '<button class="btn ghost small" data-cact="new">' + esc(L("重新打开", "Reopen")) + "</button>") +
            '<button class="btn ghost small" data-cact="note">' + esc(L("保存备注", "Save note")) + "</button></div></article>";
        }).join("") + "</div>";
      });
      body.onclick = function (e) {
        var b = e.target.closest("[data-cact]"); if (!b) return;
        var card = b.closest(".review"), act = b.dataset.cact, note = card.querySelector("[data-cnote]").value;
        CN.api("POST", "/api/admin/coaching/" + card.dataset.cid, act === "note" ? { note: note } : { status: act, note: note }).then(function () {
          CN.toast(L("已保存", "Saved")); overview(); if (act !== "note") coaching(status);
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
    }
    function reports() {
      var REASON = { spam: L("垃圾信息", "Spam"), harassment: L("骚扰", "Harassment"), hate: L("仇恨", "Hate"), sexual: L("色情", "Sexual"), violence: L("暴力", "Violence"),
        impersonation: L("冒充", "Impersonation"), fake: L("虚假信息", "False info"), other: L("其他", "Other") };
      var KIND = { user: L("用户", "User"), message: L("消息", "Message"), photo: L("照片", "Photo"), group: L("结伴小组", "Travel group"), topic: L("讨论话题", "Forum topic"), post: L("讨论帖子", "Forum post") };
      CN.api("GET", "/api/admin/reports").then(function (j) {
        if (!j.reports.length) { body.innerHTML = '<div class="empty"><h3>' + esc(L("没有待处理的举报", "No open reports")) + "</h3><p>" + esc(L("应用商店要求在 24 小时内处理举报。", "App stores expect reports to be handled within 24 hours.")) + "</p></div>"; return; }
        body.innerHTML = '<div class="review-list">' + j.reports.map(function (r) {
          var sn = r.snapshot || {}, content;
          if (r.kind === "message") content = "<blockquote>" + esc(sn.body || "") + "</blockquote>";
          else if (r.kind === "photo") content = (sn.file ? '<img class="sub-poster" src="' + esc(sn.file) + '" alt="">' : "") + "<p>" + esc(sn.caption || "") + "</p>";
          else if (r.kind === "topic" || r.kind === "post") content = '<p class="muted small">' + esc(sn.title || "") + ' · <a href="/#/topic/' + esc(sn.topic_id) + '" target="_blank" rel="noopener">' + esc(L("打开", "Open")) + "</a></p><blockquote>" + esc(sn.body || "") + "</blockquote>";
          else if (r.kind === "group") content = "<p><b>" + esc(sn.title || "") + "</b></p><p>" + esc(sn.note || "") + "</p>";
          else content = "<p><b>" + esc(sn.name || "") + "</b> · " + esc(sn.institution || "") + "</p><p>" + esc(sn.bio || "") + "</p>";
          var hours = Math.floor((Date.now() - Date.parse(r.created_at)) / 36e5);
          return '<article class="review" data-rid="' + r.id + '"><div class="review-top"><span class="chip warn-chip">' + esc(KIND[r.kind] + " · " + (REASON[r.reason] || r.reason)) + "</span>" +
            '<span class="muted small">' + esc(L("被举报人：", "Reported: ") + (r.author ? r.author.name : "?") + " · " + L("举报人：", "By: ") + (r.reporter ? r.reporter.name : L("已注销", "deleted account"))) + "</span>" +
            '<span class="conf-meter' + (hours >= 20 ? " late" : "") + '">' + esc(L(hours + " 小时前", hours + "h ago")) + "</span></div>" +
            '<div class="review-body">' + content + (r.details ? '<p class="muted small">' + esc(L("说明：", "Details: ") + r.details) + "</p>" : "") + "</div>" +
            '<div class="row-actions">' + (r.kind !== "user" ? '<button class="btn small" data-ract="remove">' + esc(L("删除内容", "Remove content")) + '</button><button class="btn small danger" data-ract="remove,ban">' +
              esc(L("删除并停用账号", "Remove and suspend")) + "</button>" : '<button class="btn small danger" data-ract="ban">' + esc(L("停用账号", "Suspend account")) + "</button>") +
            '<button class="btn ghost small" data-ract="dismiss">' + esc(L("没有问题，忽略", "No problem, dismiss")) + "</button></div></article>";
        }).join("") + "</div>";
      });
      body.onclick = function (e) {
        var b = e.target.closest("[data-ract]"); if (!b) return;
        var card = b.closest(".review"), act = b.dataset.ract;
        CN.api("POST", "/api/admin/reports/" + card.dataset.rid, { remove: act.indexOf("remove") >= 0, ban: act.indexOf("ban") >= 0 }).then(function () {
          card.remove(); CN.toast(L("已处理", "Done")); overview();
        }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
    }

    /* ---------------- discovery sources ---------------- */
    function sources() {
      body.innerHTML = '<div class="panel"><div class="panel-head"><h2>' + esc(L("发现来源", "Discovery sources")) + '</h2><button class="btn small" id="run-discover">' + esc(L("立即运行一轮发现", "Run discovery now")) + "</button></div>" +
        '<p class="muted small">' + esc(L("这些页面会被定期读取（每 6 小时一批，每个来源约每周一次），从中找出数据库里还没有的会议，作为“新会议系列”进入审核队列。最好添加学会的“会议日历 / Events”页面。",
          "These pages are read regularly (a batch every 6 hours, each source about weekly) to find conferences we don't have yet; they arrive in the review queue as new series. A society's meetings or events page works best.")) + "</p>" +
        '<form id="srcform" class="inline-form wrapy"><input name="url" type="url" required placeholder="https://society.org/events"><input name="name" placeholder="' + esc(L("学会 / 机构名", "Society or institution")) + '">' +
        CN.fieldPicker("", { any: L("领域（可选）", "Field (optional)") }) + '<button class="btn small" type="submit">' + esc(L("添加来源", "Add source")) + "</button></form></div>" +
        '<div class="table-scroll"><table class="stable"><thead><tr><th>' + esc(L("来源", "Source")) + "</th><th>" + esc(L("领域", "Field")) + "</th><th>" + esc(L("上次读取", "Last read")) + "</th><th>" +
        esc(L("结果", "Result")) + "</th><th>" + esc(L("累计发现", "Found")) + "</th><th></th></tr></thead><tbody id=\"srows\"></tbody></table></div><div id=\"src-result\"></div>";
      function load() {
        CN.api("GET", "/api/admin/sources").then(function (j) {
          $("#srows").innerHTML = j.sources.map(function (r) {
            return '<tr data-src="' + r.id + '"><td><b>' + esc(r.name || "—") + '</b><small><a href="' + esc(CN.safeUrl(r.url) || "#") + '" target="_blank" rel="noopener">' + esc(r.url) + "</a></small></td><td>" +
              esc(r.field ? fieldSubLabel(r.field, r.sub) : "—") + "</td><td>" + esc(r.last_checked_at ? r.last_checked_at.slice(0, 10) : L("未读取", "never")) + "</td><td><small>" + esc(r.last_outcome || "") + "</small></td><td>" + r.found_total +
              '</td><td class="nowrap"><button class="linkbtn small" data-check="' + r.id + '">' + esc(L("立即读取", "Read now")) + '</button> <label class="small"><input type="checkbox" data-active="' + r.id + '"' + (r.active ? " checked" : "") + "> " + esc(L("启用", "On")) + "</label></td></tr>";
          }).join("");
        });
      }
      load();
      $("#srcform").onsubmit = function (e) {
        e.preventDefault();
        var fm = e.target, fs = fm.fieldsub.value.split(":");
        CN.api("POST", "/api/admin/sources", { url: fm.url.value, name: fm.name.value, field: fs[0] || "", sub: fs[1] || "" })
          .then(function () { fm.reset(); CN.toast(L("已添加", "Added")); load(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      };
      $("#run-discover").onclick = function () { CN.api("POST", "/api/admin/discover/run").then(function () { CN.toast(L("发现任务已开始，结果会进入审核队列", "Discovery started; results go to the review queue")); }); };
      body.onclick = function (e) {
        var c = e.target.closest("[data-check]");
        if (c) {
          $("#src-result").innerHTML = '<p class="muted small">' + esc(L("正在读取…", "Reading…")) + "</p>";
          CN.api("POST", "/api/admin/sources/" + c.dataset.check + "/check").then(function (r) {
            $("#src-result").innerHTML = '<div class="check-box"><b>' + esc(r.ok ? L("读到 " + r.events + " 条会议，新的 " + r.found.length + " 条，已提交审核 " + r.proposed + " 条", r.events + " events, " + r.found.length + " new, " + r.proposed + " sent to review") : L("读取失败：", "Failed: ") + r.reason) +
              "</b>" + r.found.map(function (f) { return "<p>" + esc(f.start + " " + f.name + (f.city ? " · " + f.city : "")) + "</p>"; }).join("") + "</div>";
            load(); overview();
          }).catch(function (err) { $("#src-result").innerHTML = '<p class="muted">' + esc(CN.errText(err)) + "</p>"; });
        }
      };
      body.onchange = function (e) {
        var a = e.target.closest("[data-active]");
        if (a) CN.api("PUT", "/api/admin/sources/" + a.dataset.active, { active: a.checked });
      };
    }

    /* ---------------- programme: talks for one conference ----------------
       Paste one talk per line (tab or comma separated): date, start, end, room, kind, session, title, speakers.
       Times are the conference's local time. Editing a talk's room, time or status tells everyone who saved it. */
    function programme(confId) {
      if (!confId) {
        body.innerHTML = '<div class="prog-find"><p class="muted">' + esc(L("选择一场会议来录入或修改日程。", "Pick a conference to enter or edit its programme.")) + '</p><input type="search" id="prog-q" placeholder="' + esc(L("会议简称或名称，例如 SIGGRAPH Asia", "Acronym or name, e.g. SIGGRAPH Asia")) + '"><ul class="prog-results" id="prog-results"></ul></div>';
        var t = null;
        $("#prog-q").addEventListener("input", function (e) {
          clearTimeout(t);
          var qv = e.target.value.trim();
          t = setTimeout(function () {
            if (qv.length < 2) { $("#prog-results").innerHTML = ""; return; }
            CN.api("GET", "/api/search?q=" + encodeURIComponent(qv)).then(function (j) {
              $("#prog-results").innerHTML = j.items.slice(0, 12).map(function (c) {
                return '<li><a href="#/?tab=programme&conf=' + encodeURIComponent(c.id) + '"><b>' + esc(c.acronym + " " + c.year) + "</b> " + esc(c.name) + ' <span class="muted small">' + esc(dateRange(c) + " · " + placeOf(c)) + "</span></a></li>";
              }).join("") || '<li class="muted">' + esc(L("没有找到", "Nothing found")) + "</li>";
            });
          }, 250);
        });
        return;
      }
      CN.api("GET", "/api/admin/programme/" + encodeURIComponent(confId)).then(function (j) {
        var c = j.conf;
        body.innerHTML = '<div class="prog-head"><div><h2>' + esc(c.acronym + " " + c.year) + '</h2><p class="muted small">' + esc(c.name + " · " + dateRange(c) + " · " + placeOf(c)) +
          ' · <a href="/#/c/' + encodeURIComponent(c.id) + '?tab=schedule" target="_blank" rel="noopener">' + esc(L("在网站上查看", "View on the site")) + " ↗</a></p></div>" +
          '<form class="inline-form" id="tz-form"><label>' + esc(L("时区", "Time zone")) + ' <input name="tz" value="' + esc(j.tz_set ? j.tz : j.tz_guess || "") + '" placeholder="Asia/Kuala_Lumpur" required></label><button class="btn ghost small">' + esc(L("保存时区", "Save time zone")) + "</button>" +
          (j.tz_set ? "" : '<span class="muted small">' + esc(j.tz_guess ? L("按国家推测，确认后保存", "Guessed from the country; save to confirm") : L("这个国家有多个时区，请填写", "This country has several time zones; please enter one")) + "</span>") + "</form></div>" +
          '<details class="prog-import"' + (j.talks.length ? "" : " open") + "><summary><b>" + esc(L("粘贴导入", "Paste to import")) + "</b></summary>" +
          '<p class="muted small">' + esc(L("每行一个报告，用 Tab 或逗号分隔：日期, 开始, 结束, 会场, 类型, 分会场, 标题, 讲者。时间按会议当地时间。可以直接从 Excel 复制。类型：talk keynote panel poster workshop tutorial break social。",
            "One talk per line, tab or comma separated: date, start, end, room, kind, session, title, speakers. Local conference time. You can copy straight from Excel. Kinds: talk keynote panel poster workshop tutorial break social.")) + "</p>" +
          '<textarea id="prog-paste" rows="8" placeholder="2026-12-02, 09:00, 10:00, Hall A, keynote, Opening, The Future of Neural Rendering, Jane Doe"></textarea>' +
          '<div class="row-actions"><label class="f-check"><input type="checkbox" id="prog-replace"><span>' + esc(L("替换现有全部日程（已收藏的人会失去收藏）", "Replace the whole programme (saved talks are lost)")) + '</span></label><button class="btn" id="prog-import">' + esc(L("导入", "Import")) + '</button><span class="muted small" id="prog-preview"></span></div></details>' +
          '<div class="table-scroll"><table class="stable prog-table"><thead><tr><th>' + esc(L("开始", "Start")) + "</th><th>" + esc(L("结束", "End")) + "</th><th>" + esc(L("会场", "Room")) + "</th><th>" + esc(L("类型", "Kind")) + "</th><th>" + esc(L("标题 / 讲者", "Title / speakers")) + "</th><th>" + esc(L("状态", "Status")) + "</th><th>" + esc(L("收藏", "Saves")) + "</th><th></th></tr></thead><tbody>" +
          (j.talks.length ? j.talks.map(function (t) {
            return '<tr data-id="' + t.id + '"><td><input type="datetime-local" name="start" value="' + esc(t.start_local) + '"></td><td><input type="datetime-local" name="end" value="' + esc(t.end_local) + '"></td>' +
              '<td><input name="room" value="' + esc(t.room) + '" size="10"></td><td><select name="kind">' + ["talk", "keynote", "panel", "poster", "workshop", "tutorial", "session", "break", "social"].map(function (k) { return "<option" + (k === t.kind ? " selected" : "") + ">" + k + "</option>"; }).join("") + "</select></td>" +
              '<td><input name="title" value="' + esc(t.title) + '" class="wide-in"><input name="speakers" value="' + esc(t.speakers) + '" class="wide-in muted" placeholder="' + esc(L("讲者", "Speakers")) + '"></td>' +
              '<td><select name="status"><option value="scheduled"' + (t.status === "scheduled" ? " selected" : "") + ">" + esc(L("正常", "Scheduled")) + '</option><option value="cancelled"' + (t.status === "cancelled" ? " selected" : "") + ">" + esc(L("取消", "Cancelled")) + "</option></select></td>" +
              "<td>" + t.saves + '</td><td class="nowrap"><button class="btn small" data-save-talk="' + t.id + '">' + esc(L("保存", "Save")) + '</button> <button class="linkbtn small muted" data-del-talk="' + t.id + '">' + esc(L("删除", "Delete")) + "</button></td></tr>";
          }).join("") : '<tr><td colspan="8" class="muted">' + esc(L("还没有日程", "No programme yet")) + "</td></tr>") + "</tbody></table></div>" +
          '<p class="muted small">' + esc(L("改会场、改时间或取消后保存，收藏了这个报告的人会立刻收到通知。", "Changing a room, a time or cancelling notifies everyone who saved the talk as soon as you save.")) + "</p>";

        function parse() {
          return $("#prog-paste").value.split(/\r?\n/).map(function (line) {
            if (!line.trim()) return null;
            var cells = line.indexOf("\t") >= 0 ? line.split("\t") : csv(line);
            cells = cells.map(function (x) { return x.trim(); });
            var date = cells[0], st = cells[1], en = cells[2];
            return { start: date + "T" + pad(st), end: en ? date + "T" + pad(en) : "", room: cells[3] || "", kind: (cells[4] || "talk").toLowerCase(), session: cells[5] || "", title: cells[6] || "", speakers: cells.slice(7).join(", ") };
          }).filter(Boolean);
        }
        function pad(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? CN.pad(+m[1]) + ":" + m[2] : t; }
        function csv(line) {
          var out = [], cur = "", inQ = false;
          for (var i = 0; i < line.length; i++) {
            var ch = line[i];
            if (ch === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
            else if (ch === "," && !inQ) { out.push(cur); cur = ""; }
            else cur += ch;
          }
          out.push(cur);
          return out;
        }
        $("#prog-paste").addEventListener("input", function () { var n = parse().length; $("#prog-preview").textContent = n ? L(n + " 条", n + " rows") : ""; });
        $("#prog-import").addEventListener("click", function () {
          var rows = parse();
          if (!rows.length) return;
          CN.api("POST", "/api/admin/programme/" + encodeURIComponent(confId) + "/talks", { talks: rows, replace: $("#prog-replace").checked, tz: $("#tz-form").tz.value })
            .then(function (r) { CN.toast(L("已导入 " + r.added + " 条", r.added + " imported")); programme(confId); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        });
        $("#tz-form").addEventListener("submit", function (e) {
          e.preventDefault();
          CN.api("PUT", "/api/admin/programme/" + encodeURIComponent(confId), { tz: e.target.tz.value.trim() }).then(function () { CN.toast(L("时区已保存", "Time zone saved")); programme(confId); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        });
        body.querySelector(".prog-table").addEventListener("click", function (e) {
          var sv = e.target.closest("[data-save-talk]"), dl = e.target.closest("[data-del-talk]");
          if (sv) {
            var tr = sv.closest("tr"), v = function (n) { return tr.querySelector("[name=" + n + "]").value; };
            CN.api("PUT", "/api/admin/talks/" + sv.dataset.saveTalk, { start: v("start"), end: v("end"), room: v("room"), kind: v("kind"), title: v("title"), speakers: v("speakers"), status: v("status") })
              .then(function (r) { CN.toast(r.notified ? L("已保存，已通知 " + r.notified + " 位收藏者", "Saved. " + r.notified + " people who saved it were notified.") : L("已保存", "Saved")); })
              .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
          }
          if (dl) CN.api("DELETE", "/api/admin/talks/" + dl.dataset.delTalk).then(function () { dl.closest("tr").remove(); });
        });
      }).catch(function (e) { body.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }

    /* ---------------- coverage ---------------- */
    function coverage(o) {
      var by = {};
      o.byField.forEach(function (r) { by[r.field] = r; });
      body.innerHTML = '<div class="table-scroll"><table class="stable"><thead><tr><th>' + esc(L("学科", "Field")) + "</th><th>" + esc(L("会议系列", "Series")) + "</th><th>" + esc(L("即将举办", "Upcoming")) +
        "</th><th></th></tr></thead><tbody>" + CN.data.fields.map(function (f) {
          var r = by[f.id] || { series: 0, editions: 0 };
          var w = Math.min(100, r.series);
          return "<tr><td><b>" + esc(CN.name(f)) + "</b></td><td>" + r.series + "</td><td>" + r.editions + '</td><td class="cov"><span style="width:' + w + '%"></span></td></tr>';
        }).join("") + '</tbody></table></div><p class="muted small">' + esc(L("条形长度按 100 个系列为满格。系列少的学科是下一步重点补充的方向。", "Bars are full at 100 series. Fields with few series are where to add next.")) + "</p>";
    }
  };
})();
