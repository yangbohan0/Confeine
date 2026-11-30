/* Conference submission page (#/submit). */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  function fieldSubLabel(f, s) { return CN.fieldName(f, s) || f; }
  function dateRange(p) { return p.start + (p.end && p.end !== p.start ? " → " + p.end : ""); }
  function placeOf(p) { return [p.city, CN.countryName(p.country)].filter(Boolean).join(" · "); }
  function pct(x) { return Math.round((x || 0) * 100) + "%"; }

  /* ============================================================ submit */
  CN.views.submit = function (view) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/submit"); return; }
    view.innerHTML = '<div class="wrap page narrow"><div class="page-head"><h1>' + esc(L("提交会议", "Submit a conference")) + '</h1><p class="muted">' +
      esc(L("如有值得参加的学术会议尚未收录，请填写以下信息，审核通过后将在会议列表中展示。欢迎主办方提交本方会议。", "If a notable academic conference is missing, please submit the details below. It will be listed once reviewed. Organizers are welcome to submit their own conferences.")) + "</p></div>" +
      '<form id="sub-form" class="panel form-grid">' +
      f("acronym", L("简称", "Acronym"), 'required maxlength="30" placeholder="ICAFS"') +
      f("name", L("会议全称", "Full name"), 'required maxlength="200"') +
      f("organizer", L("主办学会 / 大学", "Organizing society or university"), 'maxlength="160"', true) +
      '<div class="f"><span>' + esc(L("研究领域", "Field")) + "</span>" + CN.fieldPicker("", { required: true }) + "</div>" +
      '<label class="f"><span>' + esc(L("形式", "Format")) + '</span><select name="mode"><option value="in-person">' + esc(L("线下", "In person")) + '</option><option value="hybrid">' +
      esc(L("线上线下结合", "Hybrid")) + '</option><option value="online">' + esc(L("线上", "Online")) + "</option></select></label>" +
      f("start", L("开始日期", "Start date"), 'type="date" required') + f("end", L("结束日期", "End date"), 'type="date" required') +
      f("city", L("城市", "City"), 'maxlength="80"') +
      '<label class="f"><span>' + esc(L("国家 / 地区", "Country / region")) + '</span><select name="country"><option value="">—</option>' + CN.countryOptions("") + "</select></label>" +
      f("link", L("会议官网", "Official website"), 'type="url" required placeholder="https://"', true) +
      f("deadline", L("投稿截止日期（选填）", "Paper deadline (optional)"), 'type="date"') +
      '<label class="f"><span>' + esc(L("宣传海报（选填）", "Poster (optional)")) + '</span><input type="file" name="poster" accept="image/png,image/jpeg,image/webp"></label>' +
      '<p class="muted small wide">' + esc(L("我们仅收录由学会、大学及正规学术机构主办的会议，商业办会公司及掠夺性会议不予收录。", "Only conferences organized by learned societies, universities and recognised academic institutions are listed. Commercial and predatory conferences are not accepted.")) + "</p>" +
      '<div class="row-actions wide"><button class="btn sun" type="submit">' + esc(L("提交审核", "Submit for review")) + "</button></div></form>" +
      '<section class="panel"><h2>' + esc(L("我提交的会议", "My submissions")) + '</h2><ul class="admin-list" id="my-subs"><li class="muted">…</li></ul></section></div>';

    function f(name, label, attrs, wide) { return '<label class="f' + (wide ? " wide" : "") + '"><span>' + esc(label) + '</span><input name="' + name + '" ' + attrs + "></label>"; }
    function loadMine() {
      CN.api("GET", "/api/submissions/mine").then(function (j) {
        var STATUS = { pending: L("审核中", "Under review"), approved: L("已上线", "Live"), rejected: L("未通过", "Not approved") };
        $("#my-subs").innerHTML = j.submissions.length ? j.submissions.map(function (s) {
          return '<li><span><b>' + esc(s.data.acronym + " " + s.data.start.slice(0, 4)) + "</b><small>" + esc(s.data.name) + " · " + esc(dateRange(s.data)) + "</small>" +
            (s.review_note ? "<small>" + esc(L("审核意见：", "Reviewer note: ") + s.review_note) + "</small>" : "") + '</span><span class="chip st-' + s.status + '">' + esc(STATUS[s.status]) + "</span>" +
            (s.conf_id ? ' <a class="linkbtn" href="#/c/' + encodeURIComponent(s.conf_id) + '">' + esc(L("查看", "View")) + "</a>" : "") + "</li>";
        }).join("") : '<li class="muted">' + esc(L("暂无提交记录", "No submissions yet")) + "</li>";
      });
    }
    loadMine();
    $("#sub-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var fm = e.target, fs = fm.fieldsub.value.split(":"), poster = fm.poster.files[0];
      var body = { acronym: fm.acronym.value, name: fm.name.value, organizer: fm.organizer.value, field: fs[0], sub: fs[1] || "", mode: fm.mode.value,
        start: fm.start.value, end: fm.end.value || fm.start.value, city: fm.city.value, country: fm.country.value, link: fm.link.value, deadline: fm.deadline.value };
      CN.api("POST", "/api/submissions", body).then(function (s) {
        return poster ? CN.api("POST", "/api/submissions/" + s.id + "/poster", undefined, poster).then(function () { return s; }) : s;
      }).then(function (s) {
        fm.reset();
        CN.toast(s.status === "approved" ? L("已上线", "Published") : L("已提交，审核通过后将在会议列表中展示", "Submitted. It will be listed once reviewed."));
        if (s.status === "approved") CN.reloadData();
        loadMine();
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
  };
})();
