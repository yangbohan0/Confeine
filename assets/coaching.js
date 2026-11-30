/* Submission coaching: "Planning to submit here?" at the foot of a conference overview, and the inquiry form.
   Requests go to the data center (server: /api/conferences/<id>/coaching) and are emailed to the team. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  function STAGES() { return [["idea", L("还在构思", "Idea or outline")], ["drafting", L("正在写", "Writing the draft")], ["draft_ready", L("初稿已完成", "Full draft ready")],
    ["revising", L("修改或重投", "Revising or resubmitting")], ["accepted", L("已录用，准备报告", "Accepted, preparing the talk")]]; }
  function SERVICES() { return [["review", L("稿件评审：结构、论证和方法", "Manuscript review: structure, argument and methods")],
    ["fit", L("是否适合这场会议，怎么定位", "Fit and positioning for this conference")],
    ["language", L("学术英语润色", "Academic English editing")],
    ["presentation", L("报告或海报辅导", "Talk or poster coaching")],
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
    var when = nd ? L((CN.dl ? CN.dl.label(nd.d.type) : "截止") + "还有 " + days + " 天", (CN.dl ? CN.dl.label(nd.d.type) : "Deadline") + " in " + days + (days === 1 ? " day" : " days")) : "";
    var tiles = [
      ["review", L("稿件评审", "Manuscript review"), L("投稿前请有经验的审稿人通读，指出结构、论证和方法上的问题。", "An experienced reviewer reads it first and flags structure, argument and method issues.")],
      ["language", L("语言与表达", "Language and clarity"), L("学术英语润色，让摘要和引言一读就懂。", "Academic English editing, so the abstract and introduction land on first read.")],
      ["presentation", L("报告辅导", "Talk coaching"), L("录用后练习报告和答问，准备海报。", "Once accepted: rehearse the talk and the Q&A, or polish the poster.")],
    ];
    return '<section class="panel coach-panel" id="coach-panel" data-sec="about" data-w="overview">' +
      '<div class="coach-head"><div><span class="eyebrow">' + esc(L("投稿辅导", "Submission support")) + "</span><h2>" +
      esc(L("想投 " + c.acronym + "？先让稿子更有把握", "Planning to submit to " + c.acronym + "? Get your paper ready")) + "</h2>" +
      (when ? '<p class="coach-when">' + esc(when) + "</p>" : "") + "</div></div>" +
      '<ul class="coach-tiles">' + tiles.map(function (t) {
        return '<li><span class="coach-ico ' + t[0] + '" aria-hidden="true"></span><b>' + esc(t[1]) + "</b><small>" + esc(t[2]) + "</small></li>";
      }).join("") + "</ul>" +
      '<div class="coach-foot"><button type="button" class="btn sun" data-coach-open>' + esc(L("预约投稿咨询", "Request a consultation")) + "</button>" +
      '<span class="muted small">' + esc(L("说说你的稿子，我们会通过邮件联系你。", "Tell us about your paper and we'll reply by email.")) + "</span></div></section>";
  };

  CN.coachingOpen = function (c) {
    var me = CN.me || {};
    var d = document.createElement("dialog");
    d.className = "ask-dialog coach-dialog";
    d.innerHTML = '<form class="ask-box coach-form" novalidate><div class="coach-form-head"><span class="eyebrow">' + esc(c.acronym + " " + c.year) + "</span><h2>" +
      esc(L("预约投稿咨询", "Request a consultation")) + '</h2><p class="muted small">' + esc(L("不用上传稿件。先简单说说情况，我们会通过邮件回复你。", "No upload needed. Tell us a little and we'll reply by email.")) + "</p></div>" +
      '<div class="coach-grid">' +
      '<label class="f"><span>' + esc(L("姓名", "Name")) + '</span><input name="name" required maxlength="80" autocomplete="name" value="' + esc(me.name || "") + '"></label>' +
      '<label class="f"><span>' + esc(L("邮箱", "Email")) + '</span><input name="email" type="email" required maxlength="200" autocomplete="email" value="' + esc(me.email || "") + '"></label>' +
      '<label class="f wide"><span>' + esc(L("学校 / 机构（可选）", "Institution (optional)")) + '</span><input name="institution" maxlength="120" autocomplete="organization" value="' + esc(me.institution || "") + '"></label>' +
      '<label class="f wide"><span>' + esc(L("稿子进展到哪一步了", "Where is your paper now?")) + '</span><select name="stage"><option value="">—</option>' +
        STAGES().map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + "</option>"; }).join("") + "</select></label></div>" +
      '<fieldset class="coach-services"><legend>' + esc(L("需要哪些帮助（可多选）", "What would help? (pick any)")) + "</legend>" +
        SERVICES().map(function (s) { return '<label class="f-check"><input type="checkbox" name="services" value="' + s[0] + '"><span>' + esc(s[1]) + "</span></label>"; }).join("") + "</fieldset>" +
      '<label class="f"><span>' + esc(L("补充说明（可选）", "Anything else (optional)")) + '</span><textarea name="message" rows="3" maxlength="2000" placeholder="' +
        esc(L("题目或方向、投哪个分会场、最担心的地方…", "Your topic, the track you're aiming for, what worries you most…")) + '"></textarea></label>' +
      '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<label class="f-check coach-consent"><input type="checkbox" name="consent" required><span>' +
        esc(L("我同意 Confeine 就这次咨询通过邮件联系我。", "Confeine may email me about this request.")) + ' <a href="#/privacy" target="_blank">' + esc(L("隐私政策", "Privacy")) + "</a></span></label>" +
      '<div class="row-actions"><button class="btn sun" type="submit">' + esc(L("发送", "Send request")) + '</button><button class="btn ghost" type="button" data-close>' + esc(L("取消", "Cancel")) + "</button></div></form>";
    document.body.appendChild(d);
    var f = d.querySelector("form");
    d.addEventListener("click", function (e) { if (e.target === d || e.target.closest("[data-close]")) d.close(); });
    d.addEventListener("close", function () { d.remove(); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var services = [].slice.call(f.querySelectorAll("[name=services]:checked")).map(function (x) { return x.value; });
      if (!f.elements.name.value.trim() || !f.email.checkValidity() || !f.email.value) { CN.toast(L("请填写姓名和邮箱", "Please add your name and email"), "bad"); return; }
      if (!services.length && !f.message.value.trim()) { CN.toast(L("请选一项需要的帮助，或写几句说明", "Pick what would help, or add a line about your paper"), "bad"); return; }
      if (!f.consent.checked) { CN.toast(L("请勾选同意我们通过邮件联系你", "Please tick the box so we can email you"), "bad"); return; }
      var btn = f.querySelector("[type=submit]"); btn.disabled = true;
      CN.api("POST", "/api/conferences/" + encodeURIComponent(c.id) + "/coaching", {
        name: f.elements.name.value, email: f.email.value, institution: f.institution.value, stage: f.stage.value, services: services,
        message: f.message.value, consent: true, website: f.website.value, lang: CN.lang,
      }).then(function () {
        f.innerHTML = '<div class="coach-done"><span class="coach-check" aria-hidden="true">✓</span><h2>' + esc(L("已收到你的咨询", "Request received")) + "</h2><p>" +
          esc(L("我们会发邮件到 " + f.email.value + " 和你联系。", "We'll reply to " + f.email.value + ".")) + "</p>" +
          (CN.me ? "" : '<p class="muted small">' + esc(L("顺便注册一个免费账号，就能收到 " + c.acronym + " 的截稿提醒。", "Create a free account to get deadline reminders for " + c.acronym + ".")) + "</p>") +
          '<div class="row-actions">' + (CN.me ? "" : '<a class="btn sun" href="#/register?next=' + encodeURIComponent(location.hash.slice(1) || "/") + '" data-close>' + esc(L("免费注册", "Create a free account")) + "</a>") +
          '<button class="btn ghost" type="button" data-close>' + esc(L("关闭", "Close")) + "</button></div></div>";
      }).catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    d.showModal();
  };
})();
