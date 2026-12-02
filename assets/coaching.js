/* Submission coaching: "Planning to submit here?" at the foot of a conference overview, and the inquiry form.
   Requests go to the data center (server: /api/conferences/<id>/coaching) and are emailed to the team. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  function STAGES() { return [["idea", L("构思阶段", "Idea or outline")], ["drafting", L("撰写中", "Drafting")], ["draft_ready", L("初稿已完成", "Full draft completed")],
    ["revising", L("修改或重新投稿", "Revising or resubmitting")], ["accepted", L("已录用，准备报告", "Accepted, preparing the presentation")]]; }
  function SERVICES() { return [["review", L("稿件评审（结构、论证与研究方法）", "Manuscript review (structure, argument and methodology)")],
    ["fit", L("会议契合度与选题定位", "Fit with the conference scope and positioning")],
    ["language", L("学术英语润色", "Academic English editing")],
    ["presentation", L("口头报告或学术海报辅导", "Oral presentation or poster coaching")],
    ["other", L("其他", "Something else")]]; }

  // The next deadline still open, for the line under the heading.
  function nextDeadline(c) {
    var now = CN.nowMs || Date.now();
    return (c.deadlines || []).map(function (d) { return { d: d, ms: Date.parse(d.utc) }; })
      .filter(function (x) { return x.ms > now; }).sort(function (a, b) { return a.ms - b.ms; })[0] || null;
  }

  CN.coachingPanel = function (c) {
    if (c._status === "past") return "";
    var nd = nextDeadline(c), days = nd ? Math.max(0, Math.floor((nd.ms - (CN.nowMs || Date.now())) / 864e5)) : 0;
    var when = nd ? CN.Lp(days, "{label}还有 {n} 天", "{label} in {n} day", "{label} in {n} days").replace("{label}", CN.dl ? CN.dl.label(nd.d.type) : L("截止", "Deadline")) : "";
    var tiles = [
      ["review", L("稿件评审", "Manuscript review"), L("由资深审稿人通读全文，就结构、论证及研究方法提出修改建议。", "An experienced reviewer assesses the structure, argument and methodology of your paper.")],
      ["language", L("语言润色", "Language editing"), L("学术英语编辑，提升摘要与引言的表达质量。", "Academic English editing to strengthen the abstract and introduction.")],
      ["presentation", L("报告辅导", "Presentation coaching"), L("论文录用后，协助准备口头报告、问答环节及学术海报。", "After acceptance, preparation for the oral presentation, Q&A and poster.")],
    ];
    return '<section class="panel coach-panel" id="coach-panel" data-sec="about" data-w="overview">' +
      '<div class="coach-head"><div><span class="eyebrow">' + esc(L("投稿辅导", "Submission support")) + "</span><h2>" +
      esc(L("计划投稿 {acronym}？我们提供投稿前辅导", "Planning to submit to {acronym}? Pre-submission support is available", { acronym: c.acronym })) + "</h2>" +
      (when ? '<p class="coach-when">' + esc(when) + "</p>" : "") + "</div></div>" +
      '<ul class="coach-tiles">' + tiles.map(function (t) {
        return '<li><span class="coach-ico ' + t[0] + '" aria-hidden="true"></span><b>' + esc(t[1]) + "</b><small>" + esc(t[2]) + "</small></li>";
      }).join("") + "</ul>" +
      '<div class="coach-foot"><button type="button" class="btn sun" data-coach-open>' + esc(L("预约投稿咨询", "Request a consultation")) + "</button>" +
      '<span class="muted small">' + esc(L("请简要说明稿件情况，我们将通过邮件与您联系。", "Briefly describe your paper and we will contact you by email.")) + "</span></div></section>";
  };

  CN.coachingOpen = function (c) {
    var me = CN.me || {};
    var d = document.createElement("dialog");
    d.className = "ask-dialog coach-dialog";
    d.innerHTML = '<form class="ask-box coach-form" novalidate><div class="coach-form-head"><span class="eyebrow">' + esc(c.acronym + " " + c.year) + "</span><h2>" +
      esc(L("预约投稿咨询", "Request a consultation")) + '</h2><p class="muted small">' + esc(L("无需上传稿件。请简要填写以下信息，我们将通过邮件回复。", "No manuscript upload is required. Please complete the form below and we will reply by email.")) + "</p></div>" +
      '<div class="coach-grid">' +
      '<label class="f"><span>' + esc(L("姓名", "Name")) + '</span><input name="name" required maxlength="80" autocomplete="name" value="' + esc(me.name || "") + '"></label>' +
      '<label class="f"><span>' + esc(L("邮箱", "Email")) + '</span><input name="email" type="email" required maxlength="200" autocomplete="email" value="' + esc(me.email || "") + '"></label>' +
      '<label class="f wide"><span>' + esc(L("学校 / 机构（选填）", "Institution (optional)")) + '</span><input name="institution" maxlength="120" autocomplete="organization" value="' + esc(me.institution || "") + '"></label>' +
      '<label class="f wide"><span>' + esc(L("稿件进展", "Manuscript stage")) + '</span><select name="stage"><option value="">—</option>' +
        STAGES().map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + "</option>"; }).join("") + "</select></label></div>" +
      '<fieldset class="coach-services"><legend>' + esc(L("所需服务（可多选）", "Services required (select all that apply)")) + "</legend>" +
        SERVICES().map(function (s) { return '<label class="f-check"><input type="checkbox" name="services" value="' + s[0] + '"><span>' + esc(s[1]) + "</span></label>"; }).join("") + "</fieldset>" +
      '<label class="f"><span>' + esc(L("补充说明（选填）", "Additional details (optional)")) + '</span><textarea name="message" rows="3" maxlength="2000" placeholder="' +
        esc(L("研究题目、拟投稿的分会场、希望重点关注的问题等", "Research topic, intended track, specific concerns, etc.")) + '"></textarea></label>' +
      '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<label class="f-check coach-consent"><input type="checkbox" name="consent" required><span>' +
        esc(L("本人同意 Confeine 就本次咨询通过邮件与我联系。", "I agree that Confeine may contact me by email regarding this request.")) + ' <a href="#/privacy" target="_blank">' + esc(L("隐私政策", "Privacy")) + "</a></span></label>" +
      '<div class="row-actions"><button class="btn sun" type="submit">' + esc(L("提交", "Submit")) + '</button><button class="btn ghost" type="button" data-close>' + esc(L("取消", "Cancel")) + "</button></div></form>";
    document.body.appendChild(d);
    var f = d.querySelector("form");
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
    d.addEventListener("close", function () { d.remove(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var services = [].slice.call(f.querySelectorAll("[name=services]:checked")).map(function (x) { return x.value; });
      if (!f.elements.name.value.trim() || !f.email.checkValidity() || !f.email.value) { CN.toast(L("请填写姓名和邮箱", "Please enter your name and email address"), "bad"); return; }
      if (!services.length && !f.message.value.trim()) { CN.toast(L("请至少选择一项服务，或填写补充说明", "Please select at least one service or add a short description"), "bad"); return; }
      if (!f.consent.checked) { CN.toast(L("请勾选同意通过邮件联系", "Please confirm that we may contact you by email"), "bad"); return; }
      var btn = f.querySelector("[type=submit]"); btn.disabled = true;
      CN.api("POST", "/api/conferences/" + encodeURIComponent(c.id) + "/coaching", {
        name: f.elements.name.value, email: f.email.value, institution: f.institution.value, stage: f.stage.value, services: services,
        message: f.message.value, consent: true, website: f.website.value, lang: CN.lang,
      }).then(function () {
        f.innerHTML = '<div class="coach-done"><span class="coach-check" aria-hidden="true">✓</span><h2>' + esc(L("咨询已提交", "Request submitted")) + "</h2><p>" +
          esc(L("我们将通过 {value} 与您联系。", "We will contact you at {value}.", { value: f.email.value })) + "</p>" +
          (CN.me ? "" : '<p class="muted small">' + esc(L("注册免费账号后，可接收 {acronym} 的截稿提醒。", "Create a free account to receive deadline reminders for {acronym}.", { acronym: c.acronym })) + "</p>") +
          '<div class="row-actions">' + (CN.me ? "" : '<a class="btn sun" href="#/register?next=' + encodeURIComponent(location.hash.slice(1) || "/") + '" data-close>' + esc(L("免费注册", "Create a free account")) + "</a>") +
          '<button class="btn ghost" type="button" data-close>' + esc(L("关闭", "Close")) + "</button></div></div>";
      }).catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    d.showModal();
  };
})();
