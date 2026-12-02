/* Terms of Use and Privacy Policy (#/terms, #/privacy).
   DRAFT: to be reviewed by a lawyer before launch. Bracketed items are filled in once the company is registered. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;
  var UPDATED = "2026-11-29";
  var OPERATOR = "[Company name], [registered address]";
  var CONTACT = "support@confeine.com"; // replaced by the configured address (CONTACT_EMAIL) when the pages render

  function contact() { return (CN.config && CN.config.contact) || CONTACT; }
  function page(view, title, sections) {
    view.innerHTML = '<div class="wrap page narrow legal"><div class="page-head"><h1>' + esc(title) + '</h1><p class="muted small">' +
      esc(L("最近更新：", "Last updated: ") + UPDATED) + "</p>" + CN.englishOnlyNote() + "</div>" + sections.map(function (s) {
        return '<section class="panel"' + (CN.intl ? ' lang="en" dir="ltr"' : "") + "><h2>" + esc(s[0]) + "</h2>" + s[1].map(function (p) { return "<p>" + esc(p) + "</p>"; }).join("") + "</section>";
      }).join("") + "</div>";
  }

  CN.views.terms = function (view) {
    page(view, L("用户协议", "Terms of Use"), [
      [L("1. 关于 Confeine", "1. About Confeine"), [
        L("Confeine 由 " + OPERATOR + " 运营，是一个帮助学者查找学术会议、结识同行和结伴参会的平台。使用 Confeine 即表示您同意本协议。",
          "Confeine is operated by " + OPERATOR + ". It helps researchers find academic conferences, meet peers and travel together. By using Confeine you agree to these terms."),
      ]],
      [L("2. 账号", "2. Your account"), [
        L("您需要年满 16 岁才能注册。请使用真实姓名和真实的学术信息，不得冒充他人或机构。您要对自己账号下的活动负责，并妥善保管密码。",
          "You must be at least 16 to register. Use your real name and accurate academic information, and do not impersonate other people or institutions. You are responsible for activity on your account and for keeping your password safe."),
      ]],
      [L("3. 社区规范", "3. Community rules"), [
        L("禁止：骚扰、欺凌、威胁或仇恨言论；色情内容；垃圾信息和广告；论文代写、代发或“包录用”之类的学术不端服务；推广掠夺性会议或期刊；发布虚假信息或冒充他人；侵犯他人隐私或知识产权。",
          "Not allowed: harassment, bullying, threats or hate speech; sexual content; spam and advertising; ghost-writing, paid authorship or \"guaranteed acceptance\" services; promoting predatory conferences or journals; false information or impersonation; violating others' privacy or intellectual property."),
        L("您可以举报违反规范的内容或用户，也可以拉黑任何人。我们会在 24 小时内处理举报，可能删除内容、停用账号，必要时向有关部门报告。",
          "You can report content or people that break these rules, and block anyone. We review reports within 24 hours and may remove content, suspend accounts and, where required, inform the authorities."),
      ]],
      [L("4. 您发布的内容", "4. What you post"), [
        L("您发布的消息、照片、个人资料和会议信息归您所有。为了运营平台，您授予我们在 Confeine 上存储、显示和传输这些内容的非独占许可。您删除内容或注销账号后，该许可终止（法律要求保留的除外）。",
          "Messages, photos, profile details and conference information you post remain yours. You give us a non-exclusive licence to store, display and transmit them on Confeine to run the service. The licence ends when you delete the content or your account, except where the law requires us to keep it."),
      ]],
      [L("5. 会议信息", "5. Conference information"), [
        L("会议日期、地点和截稿时间来自主办方官网、开放数据和用户投稿，我们尽力核实，但可能有误。报名、投稿或出行前，请以会议官网为准。Confeine 与所列会议的主办方没有关联，除非另有说明。",
          "Conference dates, places and deadlines come from organizers' websites, open data and user submissions. We check them carefully but they can be wrong. Always confirm on the official website before registering, submitting or travelling. Confeine is not affiliated with the organizers of listed conferences unless stated."),
      ]],
      [L("6. 结伴出行", "6. Travelling together"), [
        L("结伴小组由用户自行组织。Confeine 不提供旅行服务，也不对用户之间的线下约定负责。请注意人身和财物安全。",
          "Travel groups are organised by users. Confeine does not provide travel services and is not responsible for arrangements between users. Take care of your personal safety and belongings."),
      ]],
      [L("7. 停用与终止", "7. Suspension and termination"), [
        L("您可以随时在“我的资料”中注销账号。若您违反本协议，我们可以停用或删除您的账号。",
          "You can delete your account at any time from your profile settings. We may suspend or delete accounts that break these terms."),
      ]],
      [L("8. 免责与适用法律", "8. Liability and governing law"), [
        L("Confeine 按“现状”提供。在法律允许的范围内，我们不对因使用平台造成的间接损失负责。本协议适用 [适用法律] 法律。",
          "Confeine is provided as is. To the extent the law allows, we are not liable for indirect losses from using the service. These terms are governed by the laws of [jurisdiction]."),
        L("联系我们：" + contact(), "Contact: " + contact()),
      ]],
    ]);
  };

  CN.views.support = function (view) {
    page(view, L("帮助与支持", "Help & support"), [
      [L("常见问题", "Common questions"), [
        L("会议信息不准确？请在会议页面点“会议官网”核对后，通过“意见反馈”告知我们；主办方也可以在“主办方登记会议”中提交更正。", "Conference details incorrect? Please check the official website from the conference page and let us know through \u201cSend feedback\u201d. Organizers can also submit a correction under \u201cFor organizers\u201d."),
        L("怎么举报或拉黑？在对方的主页、消息、照片或结伴小组上点“举报”或“拉黑”。我们会在 24 小时内处理。", "To report or block, use \u201cReport\u201d or \u201cBlock\u201d on a profile, message, photo or travel group. We review reports within 24 hours."),
        L("怎么修改密码或注销账号？进入“我” → “密码、拉黑与注销”。忘记密码时，请在登录页选择“忘记密码？”。", "To change your password or delete your account, go to Me \u2192 \u201cPassword, blocking and account\u201d. If you have forgotten your password, select \u201cForgot your password?\u201d on the sign-in page."),
        L("学术指标从哪里来？从 OpenAlex 开放学术数据库导入，可在“编辑资料”中重新同步。", "Where do the metrics come from? They are imported from the OpenAlex open database; you can sync again from Edit profile."),
      ]],
    ]);
    // Contact first: the feedback form (and the public address once CONTACT_EMAIL is set).
    var contact = (CN.config && CN.config.contact) || "";
    var box = document.createElement("section");
    box.className = "panel support-contact";
    box.innerHTML = "<h2>" + esc(L("联系我们", "Contact us")) + "</h2><p>" + esc(L("遇到问题、有改进建议或其他事宜，请通过意见反馈告诉我们，可附上截图。我们会阅读每一条留言，如需回复将通过邮件联系您。",
      "If something does not work, you have a suggestion or anything else to raise, please send us feedback; you may attach a screenshot. We read every message and reply by email where needed.")) + "</p>" +
      (contact ? '<p class="small">' + esc(L("邮箱：", "Email: ")) + '<a href="mailto:' + esc(contact) + '">' + esc(contact) + "</a></p>" : "") +
      '<div class="row-actions"><a class="btn sun" href="#/feedback?kind=problem">' + esc(L("报告问题", "Report a problem")) + '</a><a class="btn ghost" href="#/feedback?kind=suggestion">' + esc(L("提出建议", "Suggest an improvement")) + '</a><a class="btn ghost" href="#/about">' + esc(L("关于 Confeine", "About Confeine")) + "</a></div>";
    var head = view.querySelector(".page-head");
    head.parentNode.insertBefore(box, head.nextSibling);
  };

  CN.views.privacy = function (view) {
    page(view, L("隐私政策", "Privacy Policy"), [
      [L("我们收集什么", "What we collect"), [
        L("账号信息：邮箱、密码（加密保存）、姓名。个人资料：您选择填写的职位、单位、国家、研究方向、简介、头像、工作邮箱和学术与社交主页。您的活动：关注和报名的会议、结伴小组、消息、上传的照片、投稿和举报。投稿咨询：您在会议页提交咨询时填写的姓名、邮箱、单位和需求，只用于回复这次咨询（未注册也可以提交）。技术信息：为安全和防滥用记录的 IP 地址和请求时间。",
          "Account: email, password (stored hashed) and name. Profile: the position, institution, country, research interests, bio, photo, work email and academic or social links you choose to add. Activity: conferences you follow or attend, travel groups, messages, photos you upload, submissions and reports. Coaching requests: the name, email, institution and needs you send from a conference page, used only to answer that request (guests can send one too). Technical: IP addresses and request times, kept for security and abuse prevention."),
      ]],
      [L("我们如何使用", "How we use it"), [
        L("用于提供服务（显示您的主页、匹配研究方向相近的学者、发送消息）、保障安全（防止垃圾信息和滥用、处理举报）以及改进平台。我们不出售您的个人数据，也不用于第三方广告。",
          "To run the service (show your profile, match you with scholars in similar fields, deliver messages), to keep it safe (prevent spam and abuse, handle reports) and to improve it. We do not sell your personal data or use it for third-party advertising."),
      ]],
      [L("谁能看到", "Who can see it"), [
        L("您的公开主页（姓名、职位、单位、研究方向、学术指标、要参加的会议）所有人可见。工作邮箱只在您允许时对已登录的学者显示。私信只有对话双方能看到；小组消息只有组员能看到；会议讨论区所有人可见。",
          "Your public profile (name, position, institution, research interests, metrics, conferences you are attending) is visible to everyone. Your work email is shown to signed-in scholars only if you allow it. Direct messages are visible only to the two people in them, group chats only to members, and conference discussions to everyone."),
        L("好友与关系：您的好友数量和双方都确认过的师生关系会显示在主页上；好友名单只有您自己能看到。邀请链接里只包含邀请人和会议，不包含您的联系方式。",
          "Friends and relations: your number of friends and advisor–student relations both sides confirmed show on your profile; your friend list is visible only to you. Invitation links show only who invited you and the conference, not your contact details."),
        L("照片标记：您可以在会议照片里标记自己；别人标记您时，要等您确认后才会显示，您也可以随时移除。确认后，照片会出现在您的主页上。我们不对照片做人脸识别。",
          "Photo tags: you can tag yourself in conference photos. When someone else tags you, the tag shows only after you confirm it, and you can remove it any time. Confirmed photos appear on your profile. We do not run face recognition on photos."),
        L("导入学术成果时，我们会用您的名字或 ORCID 查询 OpenAlex 开放学术数据库。我们使用的云服务商为我们存储数据，并受合同约束。",
          "When you import publications, we query the OpenAlex open database with your name or ORCID. Our cloud hosting provider stores data on our behalf under contract."),
        L("您选择自动识别上传的日程照片或票据时，文件会发送给我们的人工智能服务商（Anthropic）读取文字，结果只返回给您；参会档案中的文件和笔记仅您本人可见。" + (CN.feature("enterprise") ? "企业机构只有在您接受其合作邀请后，才能与您私信并看到您公开的工作邮箱。" : ""),
          "When you choose automatic reading for an uploaded programme or receipt, the file is sent to our AI provider (Anthropic) to read the text, and the result is returned only to you. Documents and notes in your conference record are visible only to you." + (CN.feature("enterprise") ? " An organisation can message you, and see your public work email, only after you accept one of its collaboration proposals." : "")),
      ]],
      [L("保存和删除", "Keeping and deleting"), [
        L("数据在您使用期间保存。您可以随时修改资料，或在“我的资料”中注销账号：您的资料、论文、关注、小组、私信和照片会被永久删除。为防滥用记录的安全日志最多保存 90 天。",
          "We keep your data while you use Confeine. You can edit it any time, or delete your account from your profile settings: your profile, publications, follows, groups, direct messages and photos are then permanently deleted. Security logs kept for abuse prevention are deleted after at most 90 days."),
      ]],
      [L("Cookie", "Cookies"), [
        L("我们只使用一个登录所必需的 Cookie，不使用广告或跟踪 Cookie。您的语言和所在地偏好保存在您自己的浏览器中。",
          "We use one cookie, needed to keep you signed in, and no advertising or tracking cookies. Your language and location preferences are stored in your own browser."),
        L("我们自行统计网站的使用情况，不使用第三方统计服务。访客按当天轮换的匿名标识去重，次日即删除；我们只保留每日汇总数字（例如访问人数、来源网站的域名、注册人数），不保留 IP 地址，也不用于识别个人。",
          "We measure use of the site ourselves, without third-party analytics. Visits are counted once a day using an anonymous identifier that changes daily and is deleted the next day. We keep only daily totals (such as the number of visitors, the domain of the referring site and the number of registrations), never IP addresses, and do not use them to identify anyone."),
      ]],
      [L("您的权利", "Your rights"), [
        L("根据马来西亚《个人数据保护法》、欧盟 GDPR 等适用法律，您有权访问、更正、导出和删除您的个人数据，也可以反对某些处理。请联系 " + contact() + "。",
          "Under applicable laws, including Malaysia's Personal Data Protection Act and the EU GDPR, you can access, correct, export and delete your personal data, and object to some processing. Contact " + contact() + "."),
        L("数据控制者：" + OPERATOR + "。", "Data controller: " + OPERATOR + "."),
      ]],
    ]);
  };
})();
