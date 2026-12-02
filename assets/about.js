/* About Confeine (#/about) and Send feedback (#/feedback?kind=problem|suggestion|question|other).
   Feedback goes to the data center ("Feedback" tab, server/feedback.js) and is emailed to the team.
   The page a person came from, their browser and screen size are attached so that problems can be reproduced.
   The public contact address comes from CONTACT_EMAIL (/api/config "contact"); without one only the form is shown. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  // The page someone was on before opening the feedback form ("Page" in the report).
  var lastPage = "";
  function remember(h) { if (h && !/^#\/(feedback|about)\b/.test(h)) lastPage = h; }
  remember(location.hash);
  window.addEventListener("hashchange", function (e) { var i = String(e.oldURL || "").indexOf("#"); remember(i >= 0 ? e.oldURL.slice(i) : ""); });

  var KINDS = function () {
    return [["problem", L("报告问题", "Report a problem"), L("页面出错、功能无法使用或信息有误", "Something is broken, not working or incorrect")],
      ["suggestion", L("改进建议", "Suggest an improvement"), L("希望增加或改进的功能", "A feature you would like added or improved")],
      ["question", L("使用咨询", "Ask a question"), L("关于账号或功能的疑问", "A question about your account or a feature")],
      ["other", L("其他", "Something else"), L("合作或其他事宜", "Partnerships and other matters")]];
  };
  CN.feedbackHref = function (kind) { return "#/feedback" + (kind ? "?kind=" + kind : ""); };

  /* ================================================================ About */
  CN.views.about = function (view) {
    var contact = (CN.config && CN.config.contact) || "";
    if (CN.APP && CN.appBar) CN.appBar(L("关于 Confeine", "About Confeine"));
    var item = function (t, d) { return '<div class="org-benefit"><h3>' + esc(t) + "</h3><p>" + esc(d) + "</p></div>"; };
    var stage = function (k, t, d) { return '<div class="org-card"><span class="org-num">' + k + "</span><h3>" + esc(t) + "</h3><p>" + esc(d) + "</p></div>"; };
    var way = function (href, t, d) { return '<a class="ab-way" href="' + href + '"><b>' + esc(t) + "</b><span>" + esc(d) + '</span><i aria-hidden="true">→</i></a>'; };
    // Live figures from the conference data (never the number of users).
    var h = CN.highlights || {}, fields = (CN.data && CN.data.fields) || [], subs = 0;
    fields.forEach(function (f) { subs += (f.subs || []).length; });
    var fig = function (n, label) { return n ? "<li><b>" + esc(CN.num ? CN.num(n) : String(n)) + "</b><span>" + esc(label) + "</span></li>" : ""; };
    var glance = '<aside class="ab-glance"><p class="org-sample-tag">' + esc(L("Confeine 概览", "Confeine at a glance")) + '</p><ul>' +
      fig(h.upcoming, L("场即将举办的学术会议", "upcoming academic conferences")) + fig(h.countries, L("个国家和地区", "countries and regions")) +
      fig(fields.length, L("个学科领域", "disciplines")) + fig(subs, L("个细分研究方向", "research areas")) + "</ul>" +
      '<p class="ab-glance-foot">' + esc(L("会议信息每周更新", "Listings are updated weekly")) + "</p></aside>";
    view.innerHTML = '<section class="org-hero ab-hero"><div class="wrap org-hero-grid"><div><p class="eyebrow">' + esc(L("关于 CONFEINE", "ABOUT CONFEINE")) + "</p>" +
      "<h1>" + esc(L("让思想相遇，让学术连接。", "Where great minds meet.")) + "</h1>" +
      '<p class="org-lead">' + esc(L("Confeine 是面向全球学术群体的社交网络。我们汇集全球各学科的学术会议，帮助学者查找值得参加的会议、跟踪投稿截止日期，了解同行与同门的参会安排，并在会前、会中和会后保持学术交流。",
        "Confeine is the social network for the global academic community. It brings together academic conferences across every discipline worldwide and helps scholars find the meetings worth attending, keep track of submission deadlines, see which colleagues and lab-mates are going, and stay in conversation before, during and after each conference.")) + "</p>" +
      '<div class="row-actions"><a class="btn sun" href="#/">' + esc(L("浏览会议", "Browse conferences")) + '</a><a class="btn ghost" href="#ab-contact">' + esc(L("联系我们", "Contact us")) + "</a></div></div>" + glance + "</div></section>" +
      '<div class="wrap page ab-page">' +
      '<section class="org-steps"><h2>' + esc(L("贯穿参会的每个阶段", "Through every stage of a conference")) + '</h2><div class="org-step-row four">' +
        stage("1", L("发现", "Discover"), L("按学科、国家和月份查找会议，关注感兴趣的会议和研究方向，投稿开放与截止前收到提醒。", "Search by discipline, country and month. Follow conferences and research areas, and receive reminders when submissions open and before each deadline.")) +
        stage("2", L("准备", "Prepare"), L("查看同行与同门的参会计划，结伴出行；签证、预算与住宿信息集中在会议页面。", "See which colleagues and lab-mates plan to attend and travel together. Visa, budget and accommodation guidance sits on each conference page.")) +
        stage("3", L("参会", "Attend"), L("收藏报告生成个人日程，日程变更即时通知；与在场学者约见，并以电子名片交换联系方式。", "Save talks to a personal schedule and be notified of changes. Arrange meetings with scholars on site and exchange digital business cards.")) +
        stage("4", L("延续", "Continue"), L("每个报告都有独立的讨论区，报告人可分享讲稿、回答提问，参会档案与合照长期保留。", "Each talk has its own discussion thread where speakers can share slides and answer questions. Your conference record and photos remain in one place.")) +
      "</div></section>" +
      '<section class="org-benefits ab-principles">' +
        item(L("学者免费使用", "Free for scholars"), L("查找会议、截稿提醒、参会工具与学术社交，均向学者免费开放。", "Conference search, deadline reminders, conference tools and the scholarly network are all free for scholars.")) +
        item(L("经本人确认才公开", "Nothing about you without your consent"), L("照片标记、导师与学生关系等涉及他人的信息，须经本人确认后才会公开。我们不使用人脸识别，也不出售任何用户数据。",
          "Photo tags and advisor–student relations appear only after the person concerned confirms them. We do not use facial recognition and we never sell user data.")) +
        item(L("独立维护的会议信息", "Independently maintained listings"), L("会议信息由我们对照官网核实并持续更新，主办方也可以登记和更正会议。掠夺性会议不予收录。",
          "We verify listings against official websites and keep them current, and organizers can submit or correct their conferences. Predatory conferences are not listed.")) +
      "</section>" +
      '<section class="ab-contact" id="ab-contact"><div class="ab-contact-head"><h2>' + esc(L("联系我们", "Contact us")) + "</h2><p class=\"muted\">" +
        esc(L("您的反馈将直接送达 Confeine 团队。无论是发现问题、提出建议，还是会议信息需要更正，我们都会认真阅读每一条留言。",
          "Your message goes directly to the Confeine team. Whether you have found a problem, have a suggestion or notice a conference detail that needs correcting, we read every message.")) + "</p>" +
        (contact ? '<p class="ab-mail">' + esc(L("邮箱：", "Email: ")) + '<a href="mailto:' + esc(contact) + '">' + esc(contact) + "</a></p>" : "") + "</div>" +
        '<div class="ab-ways">' +
          way(CN.feedbackHref("problem"), L("报告问题", "Report a problem"), L("页面出错、功能无法使用，或会议信息有误", "A page error, a feature that does not work, or incorrect conference details")) +
          way(CN.feedbackHref("suggestion"), L("提出建议", "Suggest an improvement"), L("告诉我们您希望 Confeine 增加或改进什么", "Tell us what you would like Confeine to add or improve")) +
          way("#/organizers", L("会议主办方", "Conference organizers"), L("登记会议、发布日程或更新会议信息", "List a conference, publish its programme or update its details")) +
          way("#/support", L("帮助与常见问题", "Help and common questions"), L("账号、隐私、举报与拉黑等常见问题", "Accounts, privacy, reporting and blocking")) +
        "</div></section></div>";
  };

  /* ================================================================ Feedback */
  // Screenshots are scaled down in the browser (longest side 1600 px, JPEG) so that the upload stays small.
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(png|jpeg|webp|gif|heic|heif)$/i.test(file.type || "")) { reject(new Error("not_an_image")); return; }
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("not_an_image")); };
      img.src = url;
    });
  }
  function techInfo() {
    var ua = navigator.userAgent || "";
    return { page: (lastPage || "#/").slice(0, 500), agent: ua.slice(0, 400), screen: (window.innerWidth + "×" + window.innerHeight + " @" + (window.devicePixelRatio || 1) + "x" + (CN.APP ? " · app" : "")).slice(0, 40) };
  }

  CN.views.feedback = function (view, query) {
    var me = CN.me, kind = query.get("kind");
    if (!KINDS().some(function (k) { return k[0] === kind; })) kind = "problem";
    var shot = "", t = techInfo();
    if (CN.APP && CN.appBar) CN.appBar(L("意见反馈", "Send feedback"));
    view.innerHTML = '<div class="wrap page narrow fb-page"><div class="page-head"><p class="eyebrow">' + esc(L("意见反馈", "FEEDBACK")) + "</p><h1>" +
      esc(L("告诉我们您的想法", "Tell us what you think")) + '</h1><p class="muted">' +
      esc(L("每条反馈都会送达 Confeine 团队。如需回复，我们将通过邮件与您联系。", "Every message reaches the Confeine team. If a reply is needed, we will contact you by email.")) + "</p></div>" +
      '<form class="panel fb-form" id="fb-form" novalidate>' +
      '<fieldset class="fb-kinds"><legend>' + esc(L("反馈类型", "What is this about?")) + "</legend>" + KINDS().map(function (k) {
        return '<label class="fb-kind"><input type="radio" name="kind" value="' + k[0] + '"' + (k[0] === kind ? " checked" : "") + "><span><b>" + esc(k[1]) + "</b><small>" + esc(k[2]) + "</small></span></label>";
      }).join("") + "</fieldset>" +
      '<label class="f"><span id="fb-msg-label"></span><textarea name="message" rows="6" maxlength="4000" required></textarea></label>' +
      '<div class="fb-shot"><span class="fb-shot-label">' + esc(L("截图（选填）", "Screenshot (optional)")) + '</span><div class="fb-shot-row" id="fb-shot-row">' +
        '<label class="btn ghost small">' + esc(L("选择图片", "Choose an image")) + '<input type="file" id="fb-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>' +
        '<span class="muted small">' + esc(L("也可以直接粘贴截图", "You can also paste a screenshot")) + "</span></div>" +
        '<div class="fb-preview" id="fb-preview" hidden><img alt=""><button type="button" class="linkbtn small" id="fb-shot-x">' + esc(L("移除", "Remove")) + "</button></div></div>" +
      (me ? '<p class="small muted fb-reply">' + esc(L("如需回复，我们将发送至您的账号邮箱 ", "If a reply is needed, we will write to your account email, ")) + "<b>" + esc(me.email || "") + "</b>" + esc(L("。", ".")) + "</p>" :
        '<div class="fb-guest"><label class="f"><span>' + esc(L("姓名（选填）", "Name (optional)")) + '</span><input name="name" maxlength="80" autocomplete="name"></label>' +
        '<label class="f"><span>' + esc(L("邮箱（选填，用于回复）", "Email (optional, for a reply)")) + '</span><input name="email" type="email" maxlength="200" autocomplete="email"></label></div>') +
      '<details class="fb-tech"><summary class="small">' + esc(L("将附带的技术信息", "Technical details included")) + '</summary><dl class="small">' +
        "<dt>" + esc(L("页面", "Page")) + "</dt><dd>" + esc(t.page) + "</dd><dt>" + esc(L("浏览器", "Browser")) + "</dt><dd>" + esc(t.agent) + "</dd><dt>" + esc(L("屏幕", "Screen")) + "</dt><dd>" + esc(t.screen) + "</dd></dl>" +
        '<p class="muted small">' + esc(L("这些信息仅用于排查问题。", "Used only to investigate the problem.")) + "</p></details>" +
      '<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<div class="row-actions"><button class="btn sun" type="submit">' + esc(L("发送反馈", "Send feedback")) + '</button><span class="muted small">' +
        L('提交即表示您同意我们按照<a href="#/privacy">隐私政策</a>处理此反馈。', 'By sending, you agree that we handle this message under our <a href="#/privacy">Privacy Policy</a>.') + "</span></div></form></div>";

    var f = view.querySelector("#fb-form"), pv = view.querySelector("#fb-preview"), row = view.querySelector("#fb-shot-row");
    function label() {
      var k = (f.querySelector("[name=kind]:checked") || {}).value;
      view.querySelector("#fb-msg-label").textContent = k === "problem" ? L("发生了什么？请说明您当时的操作和看到的结果", "What happened? Please describe what you did and what you saw")
        : k === "suggestion" ? L("您的建议", "Your suggestion") : k === "question" ? L("您的问题", "Your question") : L("您的留言", "Your message");
    }
    label();
    f.addEventListener("change", function (e) { if (e.target.name === "kind") label(); });
    function setShot(file) {
      if (!file) return;
      shrink(file).then(function (d) { shot = d; pv.querySelector("img").src = d; pv.hidden = false; row.hidden = true; })
        .catch(function () { CN.toast(L("请选择 PNG、JPEG 或 WebP 图片", "Please choose a PNG, JPEG or WebP image"), "bad"); });
    }
    view.querySelector("#fb-file").addEventListener("change", function (e) { setShot(e.target.files[0]); e.target.value = ""; });
    view.querySelector("#fb-shot-x").addEventListener("click", function () { shot = ""; pv.hidden = true; row.hidden = false; });
    f.addEventListener("paste", function (e) {
      var items = (e.clipboardData && e.clipboardData.items) || [];
      for (var i = 0; i < items.length; i++) if (items[i].kind === "file" && /^image\//.test(items[i].type)) { e.preventDefault(); setShot(items[i].getAsFile()); return; }
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var msg = f.message.value.trim();
      if (msg.length < 3) { CN.toast(L("请填写反馈内容", "Please write your message"), "bad"); f.message.focus(); return; }
      if (f.email && f.email.value && !f.email.checkValidity()) { CN.toast(L("邮箱格式不正确", "Please enter a valid email address"), "bad"); return; }
      var btn = f.querySelector("[type=submit]"); btn.disabled = true;
      var body = Object.assign({ kind: (f.querySelector("[name=kind]:checked") || {}).value, message: msg, name: f.elements.name ? f.elements.name.value : "",
        email: f.email ? f.email.value : "", screenshot: shot || undefined, website: f.website.value, lang: CN.lang }, t);
      CN.api("POST", "/api/feedback", body).then(function () {
        var reply = me ? me.email : (f.email && f.email.value);
        view.querySelector(".fb-page").innerHTML = '<div class="panel fb-done"><span class="coach-check" aria-hidden="true">✓</span><h1>' + esc(L("感谢您的反馈", "Thank you for your feedback")) + "</h1><p>" +
          esc(reply ? L("我们已收到您的留言，如需回复，将发送至 {reply}。", "We have received your message. If a reply is needed, we will write to {reply}.", { reply: reply })
            : L("我们已收到您的留言。", "We have received your message.")) + '</p><div class="row-actions"><a class="btn sun" href="' + esc(lastPage || "#/") + '">' +
          esc(L("返回", "Back to where I was")) + '</a><a class="btn ghost" href="#/feedback">' + esc(L("再写一条", "Send another")) + "</a></div></div>";
        window.scrollTo(0, 0);
      }).catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
  };
})();
