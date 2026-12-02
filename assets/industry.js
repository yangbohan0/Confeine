/* Industry collaboration (server/industry.js): verified organisations reach scholars who welcome it.
   #/industry  public introduction
   #/org       the organisation's account: application, verification, expert search, proposals
   #/collab    a scholar's settings and the proposals they have received */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  if (CN.addErrors) CN.addErrors({
    account_in_use: ["该账号已有参会或好友记录。企业账号需单独注册，请使用企业邮箱另行注册。", "This account already has conference or contact history. Please register a separate account with your organisation's email address."],
    missing_reg_no: ["请填写营业执照或公司注册号", "Please enter the company registration number"],
    invalid_country: ["请选择注册国家或地区", "Please choose the country of registration"],
    not_an_organisation: ["请先提交机构认证申请", "Please submit your organisation's application first"],
    organisation_not_verified: ["机构认证通过后即可使用", "This becomes available once your organisation is verified"],
    subscription_inactive: ["机构服务尚未开通或已到期，请联系我们续订", "Your organisation's subscription is not active. Please contact us to renew it."],
    expert_not_found: ["该学者暂不接受企业合作邀请", "This scholar is not accepting industry proposals at the moment"],
    invalid_kind: ["请选择合作类型", "Please choose the type of collaboration"],
    kind_not_welcome: ["该学者未开放此类合作", "This scholar has not opened this type of collaboration"],
    body_too_short: ["请详细说明合作内容（至少 40 个字符）", "Please describe the proposal in more detail (at least 40 characters)"],
    proposal_pending: ["您已向该学者发出邀请，请等待回复", "You have already sent this scholar a proposal. Please wait for a reply."],
    declined_before: ["该学者已两次婉拒贵机构的邀请", "This scholar has declined two of your proposals"],
    quota_reached: ["本月邀请次数已用完", "You have used this month's proposals"],
    already_answered: ["该邀请已处理", "This proposal has already been answered"],
    choose_kinds: ["请至少选择一种合作类型", "Please choose at least one type of collaboration"],
    organisation_account: ["机构账号不能设置此项", "Organisation accounts cannot use this setting"],
    organisation_contact: ["机构账号需通过合作邀请联系学者", "Organisation accounts contact scholars through collaboration proposals"],
  });

  var KINDS = {
    funding: L("科研资助", "Research funding"), consulting: L("咨询顾问", "Consulting"), licensing: L("技术转让与授权", "Technology licensing"),
    talk: L("讲座与培训", "Talks and training"), joint: L("联合研究", "Joint research"), other: L("其他", "Other"),
  };
  var STATUS = {
    pending: L("审核中", "Under review"), verified: L("已认证", "Verified"), rejected: L("需补充材料", "Changes requested"), suspended: L("已暂停", "Suspended"),
  };
  var PSTATUS = { pending: L("待回复", "Awaiting reply"), accepted: L("已接受", "Accepted"), declined: L("已婉拒", "Declined"), withdrawn: L("已撤回", "Withdrawn") };

  function fmtDay(d) {
    if (!d) return "";
    var x = new Date(d.length === 10 ? d + "T00:00:00Z" : d);
    return CN.lang === "zh" ? x.getUTCFullYear() + "年" + (x.getUTCMonth() + 1) + "月" + x.getUTCDate() + "日" : x.getUTCDate() + " " + CN.MON[x.getUTCMonth()] + " " + x.getUTCFullYear();
  }
  function countryOptions(sel) {
    var cs = CN.data.countries || {};
    return '<option value="">—</option>' + Object.keys(cs).map(function (k) { return [k, CN.name(cs[k])]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })
      .map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === sel ? " selected" : "") + ">" + esc(c[1]) + "</option>"; }).join("");
  }
  function fieldOptions() {
    return '<option value="">' + esc(L("全部领域", "All fields")) + "</option>" + (CN.data.fields || []).map(function (f) { return '<option value="' + esc(f.id) + '">' + esc(CN.fieldName(f.id)) + "</option>"; }).join("");
  }
  function kindChips(list) { return (list || []).map(function (k) { return '<span class="ind-kind">' + esc(KINDS[k] || k) + "</span>"; }).join(""); }

  /* ================================================================ #/industry */
  CN.views.industry = function (view) {
    var card = function (k, t, d) { return '<div class="org-card"><span class="org-num">' + k + "</span><h3>" + esc(t) + "</h3><p>" + esc(d) + "</p></div>"; };
    var start = CN.me ? "#/org" : "#/register?next=" + encodeURIComponent("/org");
    view.innerHTML = '<section class="org-hero ind-hero"><div class="wrap org-hero-grid"><div><p class="eyebrow">' + esc(L("面向企业与机构", "FOR INDUSTRY AND ORGANISATIONS")) + "</p>" +
      "<h1>" + esc(L("与研究前沿的学者建立联系", "Connect with researchers at the forefront of their fields")) + "</h1>" +
      '<p class="org-lead">' + esc(L("Confeine 汇集了活跃在全球学术会议上的学者。经认证的企业与机构可以找到愿意与产业界合作的专家，通过 Confeine 发出合作邀请，内容涵盖科研资助、咨询顾问、技术授权、讲座培训和联合研究。",
        "Confeine brings together scholars who are active at academic conferences worldwide. Verified companies and institutions can find experts who welcome collaboration with industry and send them proposals through Confeine, covering research funding, consulting, technology licensing, talks and training, and joint research.")) + "</p>" +
      '<div class="row-actions"><a class="btn sun" href="' + start + '">' + esc(L("申请机构账号", "Apply for an organisation account")) + "</a>" +
      (CN.me ? '<a class="btn ghost" href="#/collab">' + esc(L("我是学者：设置合作意向", "I am a scholar: set my preferences")) + "</a>" : "") + "</div></div>" +
      '<aside class="org-sample ind-sample" aria-label="' + esc(L("示例", "Example")) + '"><p class="org-sample-tag">' + esc(L("合作邀请示例", "Example of a proposal")) + "</p>" +
      '<div class="org-sample-card"><div class="org-sample-top"><b>' + esc(L("示例材料科技有限公司", "Example Materials Sdn Bhd")) + '</b><span class="org-badge">' + esc(L("已认证", "Verified")) + "</span></div>" +
      '<p class="ind-sample-kind">' + esc(KINDS.joint) + "</p><p><b>" + esc(L("可降解包装材料的联合研究", "Joint research on biodegradable packaging")) + "</b></p>" +
      '<p class="muted small">' + esc(L("我们希望与高分子材料方向的研究团队合作，开展为期 12 个月的中试研究，并提供实验经费与工厂测试条件……", "We would like to work with a polymer research group on a twelve-month pilot study, with funding for experiments and access to our plant for testing…")) + "</p>" +
      '<div class="ind-sample-act"><span class="btn small">' + esc(L("接受并回复", "Accept and reply")) + '</span><span class="btn ghost small">' + esc(L("婉拒", "Decline")) + "</span></div></div></aside></div></section>" +
      '<div class="wrap page"><section class="org-benefits">' +
      '<div class="org-benefit"><h3>' + esc(L("学者自主决定", "Scholars decide")) + "</h3><p>" + esc(L("只有主动开放合作意向的学者才会出现在机构的搜索结果中。学者可以选择欢迎的合作类型，随时关闭。",
        "Only scholars who choose to welcome industry collaboration appear in an organisation's search. They choose the kinds of collaboration they welcome and may withdraw at any time.")) + "</p></div>" +
      '<div class="org-benefit"><h3>' + esc(L("经过认证的机构", "Verified organisations")) + "</h3><p>" + esc(L("每家机构都需提交营业执照或注册证明，经人工核实后方可联系学者，学者收到的每一份邀请都来自真实的机构。",
        "Every organisation submits its business registration documents, which we verify by hand before it can contact anyone. Each proposal a scholar receives comes from a real organisation.")) + "</p></div>" +
      '<div class="org-benefit"><h3>' + esc(L("同意后才交换联系方式", "Contact details only with consent")) + "</h3><p>" + esc(L("学者接受邀请后，双方才开始对话，机构才能看到学者公开的工作邮箱。我们不出售、不导出任何用户数据。",
        "A conversation begins, and the scholar's work email is shared, only once the scholar accepts. We never sell or export user data.")) + "</p></div></section>" +
      '<section class="org-steps"><h2>' + esc(L("机构使用流程", "How it works for organisations")) + '</h2><div class="org-step-row four">' +
      card("1", L("注册并提交认证", "Register and apply"), L("使用机构邮箱注册独立账号，填写机构信息并上传营业执照或注册证明。", "Register a separate account with your organisation's email address, enter its details and upload its registration certificate.")) +
      card("2", L("审核与开通", "Verification and subscription"), L("我们核实机构信息并与您确认服务方案，开通后即可使用。", "We verify the organisation and agree a subscription plan with you, after which the service is activated.")) +
      card("3", L("寻找专家并发出邀请", "Find experts and send proposals"), L("按研究方向、国家和合作类型查找专家，说明合作内容、周期与预算。", "Search by field, country and type of collaboration, and describe the work, its duration and the budget.")) +
      card("4", L("学者回复", "The scholar replies"), L("学者接受后即可直接对话；婉拒时不会透露任何信息。", "If the scholar accepts, you can talk directly; if they decline, nothing is shared.")) +
      "</div></section>" +
      '<section class="panel cx-ind-note"><h2>' + esc(L("直接预约学者的付费咨询", "Book a paid consultation directly")) + "</h2><p>" + esc(L("许多学者在 Confeine 上开放了付费咨询，自行设定服务与价格。企业无需订阅，可在学者主页或其分享的预约链接中直接提交申请；付款由平台托管，咨询完成后才放款给学者。",
        "Many scholars on Confeine offer paid consultations at prices they set themselves. No subscription is needed: send a request from a scholar's profile or booking link. Your payment is held by Confeine and released to the scholar only after the consultation is completed.")) + "</p></section>" +
      '<p class="muted small org-policy">' + esc(L("机构服务为付费服务，费用在认证时与您确认。学者使用 Confeine 的全部功能均免费。机构账号仅用于真实的合作洽谈，不得用于招聘群发、广告推销或收集学者信息；违者将被停用。",
        "The organisation service is a paid subscription; the fee is agreed with you during verification. Every feature of Confeine is free for scholars. Organisation accounts may be used only for genuine collaboration enquiries, not for mass recruitment, advertising or collecting scholars' information; accounts that do so are suspended.")) + "</p></div>";
  };

  /* ================================================================ #/org */
  CN.views.org = function (view) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/org"); return; }
    view.innerHTML = '<div class="wrap page"><div class="boot"><span class="boot-sun"></span></div></div>';
    var state = { org: null, kinds: [], experts: [], more: false, page: 0, used: 0, quota: 0, proposals: [], filters: { q: "", field: "", country: "", kind: "" } };
    function load() {
      return CN.api("GET", "/api/org").then(function (j) {
        state.org = j.org; state.kinds = j.kinds;
        if (!j.org) return render();
        return CN.api("GET", "/api/org/proposals").then(function (p) { state.proposals = p.proposals; render(); if (j.org.active) search(0); });
      }).catch(function (e) { view.innerHTML = '<div class="wrap page"><p class="muted">' + esc(CN.errText(e)) + "</p></div>"; });
    }
    function form(o) {
      o = o || {};
      var inp = function (n, label, v, attrs) { return '<label class="f"><span>' + esc(label) + '</span><input name="' + n + '" value="' + esc(v || "") + '" ' + (attrs || "") + "></label>"; };
      return '<form class="panel form-grid" id="org-form"><h2 class="wide">' + esc(o.id ? L("机构信息", "Organisation details") : L("申请机构账号", "Apply for an organisation account")) + "</h2>" +
        inp("name", L("机构名称（与营业执照一致）", "Registered name"), o.name, 'required maxlength="160"') +
        inp("reg_no", L("营业执照或注册号", "Registration number"), o.reg_no, 'required maxlength="60"') +
        '<label class="f"><span>' + esc(L("注册国家或地区", "Country of registration")) + '</span><select name="country" required>' + countryOptions(o.country) + "</select></label>" +
        inp("website", L("官网", "Website"), o.website, 'type="url" placeholder="https://"') +
        inp("industry", L("所属行业", "Industry"), o.industry, 'maxlength="120"') +
        inp("contact_name", L("联系人姓名", "Contact person"), o.contact_name, 'maxlength="120"') +
        inp("contact_role", L("联系人职务", "Position"), o.contact_role, 'maxlength="120"') +
        '<label class="f wide"><span>' + esc(L("机构简介（学者收到邀请时可见）", "About the organisation (shown to scholars with your proposals)")) + '</span><textarea name="about" rows="4" maxlength="1500">' + esc(o.about || "") + "</textarea></label>" +
        '<div class="row-actions wide"><button class="btn" type="submit">' + esc(o.id ? L("保存", "Save") : L("提交申请", "Submit application")) + "</button>" +
        (o.id ? "" : '<span class="muted small">' + esc(L("提交后请上传营业执照或注册证明。", "After submitting, please upload the registration certificate.")) + "</span>") + "</div></form>";
    }
    function statusCard(o) {
      var steps = [
        [L("提交机构信息", "Details submitted"), true],
        [L("上传营业执照", "Certificate uploaded"), o.has_licence],
        [L("人工核实", "Verified"), o.status === "verified"],
        [L("开通服务", "Subscription active"), o.active],
      ];
      return '<section class="panel ind-status"><div class="panel-head"><h2>' + esc(o.name) + '</h2><span class="ind-badge s-' + esc(o.status) + '">' + esc(STATUS[o.status] || o.status) + "</span></div>" +
        '<ol class="ind-steps">' + steps.map(function (s) { return '<li class="' + (s[1] ? "done" : "") + '">' + esc(s[0]) + "</li>"; }).join("") + "</ol>" +
        (o.review_note ? '<p class="notice-line">' + esc(L("审核意见：", "Reviewer's note: ") + o.review_note) + "</p>" : "") +
        (o.status === "pending" && !o.has_licence ? '<p class="small">' + esc(L("请上传营业执照或公司注册证明（PDF 或照片）。文件仅供审核使用，不会公开。", "Please upload the business licence or certificate of incorporation (PDF or photo). It is used for verification only and is never published.")) + "</p>" : "") +
        (o.status === "verified" && !o.active ? '<p class="small">' + esc(L("机构已通过认证。我们将通过邮件与您确认服务方案，开通后即可查找专家并发出邀请。",
          "Your organisation is verified. We will contact you by email to agree a subscription plan; once it is active, you can search for experts and send proposals.")) + "</p>" : "") +
        (o.active ? '<p class="small">' + esc(L("服务有效期至 " + fmtDay(o.paid_until) + "；本月已发出 " + o.used + " / " + o.quota + " 份邀请。", "Subscription active until " + fmtDay(o.paid_until) + ". Proposals this month: " + o.used + " of " + o.quota + ".")) + "</p>" : "") +
        '<div class="row-actions"><button type="button" class="btn ghost small" id="org-licence">' + esc(o.has_licence ? L("重新上传执照", "Replace certificate") : L("上传营业执照", "Upload certificate")) + "</button>" +
        '<button type="button" class="linkbtn small" id="org-edit">' + esc(L("修改机构信息", "Edit details")) + "</button></div></section>";
    }
    function expertsBox() {
      var f = state.filters;
      return '<section class="panel"><div class="panel-head"><h2>' + esc(L("查找专家", "Find experts")) + '</h2><span class="muted small">' + esc(L("仅显示开放企业合作的学者", "Only scholars who welcome industry collaboration are shown")) + "</span></div>" +
        '<form class="ind-filters" id="ind-filters"><input type="search" name="q" value="' + esc(f.q) + '" placeholder="' + esc(L("研究方向、姓名或机构", "Research topic, name or institution")) + '">' +
        '<select name="field">' + fieldOptions() + '</select><select name="country"><option value="">' + esc(L("全部国家", "All countries")) + "</option>" + countryOptions("").replace('<option value="">—</option>', "") + "</select>" +
        '<select name="kind"><option value="">' + esc(L("全部合作类型", "Any collaboration")) + "</option>" + state.kinds.map(function (k) { return '<option value="' + k + '">' + esc(KINDS[k]) + "</option>"; }).join("") + "</select>" +
        '<button class="btn small" type="submit">' + esc(L("搜索", "Search")) + '</button></form><ul class="ind-experts" id="ind-experts"><li class="muted">…</li></ul><div id="ind-more"></div></section>';
    }
    function expertItem(u) {
      var p = u.proposal;
      return '<li class="ind-expert">' + CN.avatar(u, 48) + '<div class="ind-expert-main"><a href="#/u/' + u.id + '"><b>' + esc(u.name) + "</b></a><small>" + esc(CN.userLine ? CN.userLine(u) : u.institution || "") + "</small>" +
        '<p class="ind-kinds">' + kindChips(u.industry.kinds) + "</p>" + (u.industry.note ? '<p class="small ind-note">' + esc(u.industry.note) + "</p>" : "") + "</div>" +
        '<div class="ind-expert-act">' + (p === "pending" ? '<span class="muted small">' + esc(PSTATUS.pending) + "</span>" : p === "accepted" ? '<span class="small ok">' + esc(PSTATUS.accepted) + "</span>" :
          '<button type="button" class="btn small" data-propose="' + u.id + '">' + esc(L("发出邀请", "Send a proposal")) + "</button>") + "</div></li>";
    }
    function search(page) {
      state.page = page;
      var f = state.filters, qs = "?page=" + page + ["q", "field", "country", "kind"].map(function (k) { return f[k] ? "&" + k + "=" + encodeURIComponent(f[k]) : ""; }).join("");
      CN.api("GET", "/api/org/experts" + qs).then(function (j) {
        state.experts = page ? state.experts.concat(j.experts) : j.experts; state.more = j.more;
        var ul = $("#ind-experts"); if (!ul) return;
        ul.innerHTML = state.experts.length ? state.experts.map(expertItem).join("") : '<li class="muted">' + esc(L("暂无符合条件的专家。可尝试放宽筛选条件。", "No experts match these filters. Try broadening the search.")) + "</li>";
        $("#ind-more").innerHTML = state.more ? '<button type="button" class="btn ghost small" id="ind-next">' + esc(L("加载更多", "Load more")) + "</button>" : "";
      }).catch(function (e) { var ul = $("#ind-experts"); if (ul) ul.innerHTML = '<li class="muted">' + esc(CN.errText(e)) + "</li>"; });
    }
    function proposalsBox() {
      if (!state.proposals.length) return "";
      return '<section class="panel"><h2>' + esc(L("已发出的邀请", "Proposals sent")) + '</h2><ul class="ind-props">' + state.proposals.map(function (p) {
        var s = p.scholar || {};
        return '<li class="ind-prop s-' + p.status + '"><div class="ind-prop-head">' + CN.avatar(s, 36) + '<span><a href="#/u/' + s.id + '"><b>' + esc(s.name || "") + "</b></a><small>" + esc(KINDS[p.kind] + " · " + fmtDay(p.created_at)) + '</small></span><span class="ind-badge s-' + p.status + '">' + esc(PSTATUS[p.status]) + "</span></div>" +
          "<h3>" + esc(p.title) + "</h3>" + (p.reply ? '<p class="small ind-reply">' + esc(L("回复：", "Reply: ") + p.reply) + "</p>" : "") +
          '<div class="row-actions">' + (p.status === "accepted" && p.room ? '<a class="btn small" href="#/messages/' + encodeURIComponent(p.room) + '">' + esc(L("进入对话", "Open conversation")) + "</a>" : "") +
          (p.status === "accepted" && s.contact ? '<span class="small">' + esc(s.contact.work_email) + "</span>" : "") +
          (p.status === "pending" ? '<button type="button" class="linkbtn small muted" data-withdraw="' + p.id + '">' + esc(L("撤回", "Withdraw")) + "</button>" : "") + "</div></li>";
      }).join("") + "</ul></section>";
    }
    function render(editing) {
      var o = state.org;
      var head = '<div class="page-head"><h1>' + esc(L("机构账号", "Organisation account")) + '</h1><p class="muted">' + esc(L("经认证的机构可以查找愿意与产业界合作的学者，并通过 Confeine 发出合作邀请。", "Verified organisations can find scholars who welcome collaboration with industry and send them proposals through Confeine.")) +
        ' <a href="#/industry">' + esc(L("了解详情", "Learn more")) + "</a></p></div>";
      view.innerHTML = '<div class="wrap page ind-page">' + head + (!o ? form() : editing ? form(o) : statusCard(o) + (o.active ? expertsBox() : "") + proposalsBox()) + "</div>";
      var fm = $("#org-form");
      if (fm) fm.addEventListener("submit", function (e) { e.preventDefault(); save(fm, false); });
    }
    function save(fm, convert) {
      var body = {}; ["name", "reg_no", "country", "website", "industry", "about", "contact_name", "contact_role"].forEach(function (k) { body[k] = fm[k].value.trim(); });
      if (convert) body.confirm_convert = true;
      CN.api("POST", "/api/org", body).then(function (j) {
        state.org = j.org; CN.toast(L("已保存", "Saved")); render();
      }).catch(function (e) {
        if (e.code === "account_in_use" && !convert) {
          if (confirm(L("该账号已有参会或好友记录。建议使用机构邮箱另行注册。仍要将本账号用作机构账号吗？转为机构账号后，您将不再出现在学者列表中。",
            "This account already has conference or contact history. We recommend registering a separate account with your organisation's email. Do you still want to use this account for your organisation? It will no longer appear in scholar lists."))) save(fm, true);
          return;
        }
        CN.toast(CN.errText(e), "bad");
      });
    }
    view.addEventListener("click", function (e) {
      if (e.target.closest("#org-edit")) { render(true); return; }
      if (e.target.closest("#org-licence")) {
        var i = document.createElement("input"); i.type = "file"; i.accept = "application/pdf,image/png,image/jpeg,image/webp";
        i.addEventListener("change", function () {
          if (!i.files[0]) return;
          CN.api("POST", "/api/org/licence", undefined, i.files[0]).then(function (j) { state.org = j.org; CN.toast(L("已上传，我们将尽快审核", "Uploaded. We will review it shortly.")); render(); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        });
        i.click(); return;
      }
      if (e.target.closest("#ind-next")) { search(state.page + 1); return; }
      var w = e.target.closest("[data-withdraw]");
      if (w) { CN.api("POST", "/api/org/proposals/" + w.dataset.withdraw + "/withdraw").then(load).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return; }
      var pr = e.target.closest("[data-propose]");
      if (pr) propose(state.experts.filter(function (u) { return u.id === +pr.dataset.propose; })[0]);
    });
    view.addEventListener("submit", function (e) {
      if (e.target.id !== "ind-filters") return;
      e.preventDefault();
      var f = e.target; state.filters = { q: f.q.value.trim(), field: f.field.value, country: f.country.value, kind: f.kind.value };
      search(0);
    });
    function propose(u) {
      if (!u) return;
      var ks = u.industry.kinds.length ? u.industry.kinds.concat(u.industry.kinds.indexOf("other") < 0 ? ["other"] : []) : state.kinds;
      var d = document.createElement("dialog");
      d.className = "report-dialog rec-dialog";
      d.innerHTML = '<form method="dialog" class="report-form"><h2>' + esc(L("向 " + u.name + " 发出合作邀请", "Proposal to " + u.name)) + '</h2><p class="muted small">' +
        esc(L("请清楚说明合作内容、周期和预算。对方接受后，双方即可直接对话；本月剩余 " + Math.max(0, state.org.quota - state.org.used) + " 份邀请。",
          "Please set out the work, its duration and the budget clearly. If the scholar accepts, you can talk directly. Proposals remaining this month: " + Math.max(0, state.org.quota - state.org.used) + ".")) + "</p>" +
        '<label class="f"><span>' + esc(L("合作类型", "Type of collaboration")) + '</span><select name="kind">' + ks.map(function (k) { return '<option value="' + k + '">' + esc(KINDS[k]) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f"><span>' + esc(L("标题", "Title")) + '</span><input name="title" required maxlength="160"></label>' +
        '<label class="f"><span>' + esc(L("合作内容", "The proposal")) + '</span><textarea name="body" rows="7" required minlength="40" maxlength="3000"></textarea></label>' +
        '<label class="f"><span>' + esc(L("预算或报酬（选填）", "Budget or fee (optional)")) + '</span><input name="budget" maxlength="120" placeholder="' + esc(L("例如：12 个月，约 RM 80,000", "e.g. 12 months, about RM 80,000")) + '"></label>' +
        '<div class="row-actions"><button class="btn" value="send">' + esc(L("发送", "Send")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div></form>";
      document.body.appendChild(d);
      d.addEventListener("close", function () {
        var f = d.querySelector("form");
        if (d.returnValue === "send") {
          CN.api("POST", "/api/org/proposals", { to: u.id, kind: f.kind.value, title: f.title.value.trim(), body: f.body.value.trim(), budget: f.budget.value.trim() })
            .then(function () { CN.toast(L("邀请已发送", "Proposal sent")); load(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        }
        d.remove();
      });
      d.showModal();
    }
    load();
  };

  /* ================================================================ #/collab */
  CN.views.collab = function (view) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/collab"); return; }
    view.innerHTML = '<div class="wrap page narrow"><div class="boot"><span class="boot-sun"></span></div></div>';
    var set = null, props = [];
    function load() {
      return Promise.all([CN.api("GET", "/api/me/industry"), CN.api("GET", "/api/me/proposals")]).then(function (r) {
        set = r[0]; props = r[1].proposals; render();
        CN.pending.collab = props.filter(function (p) { return p.status === "pending"; }).length; if (CN.renderBadge) CN.renderBadge();
      }).catch(function (e) { view.innerHTML = '<div class="wrap page narrow"><p class="muted">' + esc(CN.errText(e)) + "</p></div>"; });
    }
    function propItem(p) {
      var o = p.org || {};
      return '<li class="ind-prop s-' + p.status + '"><div class="ind-prop-head"><span class="ind-org-mark">' + esc((o.name || "?").slice(0, 1)) + '</span><span><b>' + esc(o.name) + "</b>" +
        (o.verified ? ' <i class="verified" title="' + esc(L("已认证机构", "Verified organisation")) + '">✓</i>' : "") + "<small>" + esc([o.industry, CN.countryName(o.country)].filter(Boolean).join(" · ")) + "</small></span>" +
        '<span class="ind-badge s-' + p.status + '">' + esc(PSTATUS[p.status]) + "</span></div>" +
        '<p class="ind-sample-kind">' + esc(KINDS[p.kind] + " · " + fmtDay(p.created_at)) + "</p><h3>" + esc(p.title) + "</h3>" +
        '<p class="ind-body">' + esc(p.body) + "</p>" + (p.budget ? '<p class="small"><b>' + esc(L("预算：", "Budget: ")) + "</b>" + esc(p.budget) + "</p>" : "") +
        (o.about ? '<details class="small"><summary>' + esc(L("关于该机构", "About this organisation")) + "</summary><p>" + esc(o.about) + "</p>" + (o.website && CN.safeUrl(o.website) ? '<p><a href="' + esc(o.website) + '" target="_blank" rel="noopener">' + esc(o.website) + "</a></p>" : "") + "</details>" : "") +
        (p.status === "pending" ? '<div class="ind-answer"><textarea rows="2" maxlength="1000" id="reply-' + p.id + '" placeholder="' + esc(L("回复（选填）", "Reply (optional)")) + '"></textarea><div class="row-actions">' +
          '<button type="button" class="btn small" data-answer="' + p.id + ':accept">' + esc(L("接受并开始对话", "Accept and start a conversation")) + '</button><button type="button" class="btn ghost small" data-answer="' + p.id + ':decline">' + esc(L("婉拒", "Decline")) + "</button></div>" +
          '<p class="muted small">' + esc(L("接受后，该机构可以与您私信，并看到您公开的工作邮箱；婉拒不会透露任何信息。", "If you accept, the organisation can message you and see your public work email. Declining shares nothing.")) + "</p></div>"
          : p.status === "accepted" && p.room ? '<div class="row-actions"><a class="btn small ghost" href="#/messages/' + encodeURIComponent(p.room) + '">' + esc(L("进入对话", "Open conversation")) + "</a></div>" : "") + "</li>";
    }
    function render() {
      if (set.is_org) { location.hash = "#/org"; return; }
      view.innerHTML = '<div class="wrap page narrow ind-page"><div class="page-head"><h1>' + esc(L("企业合作邀请", "Industry collaboration")) + '</h1><p class="muted">' +
        esc(L("开放后，经认证的企业与机构可以通过 Confeine 向您发出合作邀请。是否接受由您决定，接受前对方看不到您的联系方式。", "When you welcome industry collaboration, verified companies and institutions can send you proposals through Confeine. You decide whether to accept, and they cannot see your contact details unless you do.")) + "</p></div>" +
        '<form class="panel" id="collab-form"><label class="f-check ind-open"><input type="checkbox" name="open"' + (set.open ? " checked" : "") + "><span><b>" + esc(L("接受企业与机构的合作邀请", "Welcome proposals from industry")) + "</b></span></label>" +
        '<fieldset class="ind-kinds-set"' + (set.open ? "" : " disabled") + "><legend>" + esc(L("欢迎的合作类型", "Types of collaboration you welcome")) + "</legend>" +
        set.all.map(function (k) { return '<label class="f-check"><input type="checkbox" name="kind" value="' + k + '"' + (set.kinds.indexOf(k) >= 0 ? " checked" : "") + "><span>" + esc(KINDS[k]) + "</span></label>"; }).join("") +
        '<label class="f"><span>' + esc(L("补充说明（选填，对机构可见）", "A note for organisations (optional)")) + '</span><textarea name="note" rows="3" maxlength="500" placeholder="' +
        esc(L("例如：可提供材料表征方面的咨询，每年接受一至两项产业合作", "e.g. Available for consulting on materials characterisation; one or two industry projects a year")) + '">' + esc(set.note || "") + "</textarea></label></fieldset>" +
        '<div class="row-actions"><button class="btn" type="submit">' + esc(L("保存", "Save")) + "</button></div></form>" +
        '<section class="panel"><h2>' + esc(L("收到的邀请", "Proposals received")) + "</h2>" + (props.length ? '<ul class="ind-props">' + props.map(propItem).join("") + "</ul>" :
          '<p class="muted small">' + esc(set.open ? L("暂未收到邀请。", "No proposals yet.") : L("开放合作意向后，收到的邀请将显示在此处。", "Proposals will appear here once you welcome industry collaboration.")) + "</p>") + "</section></div>";
    }
    view.addEventListener("change", function (e) {
      if (e.target.name === "open") { var fs = view.querySelector(".ind-kinds-set"); if (fs) fs.disabled = !e.target.checked; }
    });
    view.addEventListener("submit", function (e) {
      if (e.target.id !== "collab-form") return;
      e.preventDefault();
      var f = e.target, kinds = Array.prototype.filter.call(f.querySelectorAll('[name="kind"]'), function (x) { return x.checked; }).map(function (x) { return x.value; });
      CN.api("PUT", "/api/me/industry", { open: f.open.checked, kinds: kinds, note: f.note.value.trim() }).then(function (j) {
        set.open = j.open; set.kinds = j.kinds; set.note = j.note;
        CN.toast(j.open ? L("已开放合作意向", "You now welcome industry proposals") : L("已关闭合作意向", "You no longer receive industry proposals")); render();
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    view.addEventListener("click", function (e) {
      var a = e.target.closest("[data-answer]");
      if (!a) return;
      var parts = a.dataset.answer.split(":"), r = $("#reply-" + parts[0]);
      CN.api("POST", "/api/me/proposals/" + parts[0] + "/" + parts[1], { reply: r ? r.value.trim() : "" }).then(function (j) {
        CN.toast(j.status === "accepted" ? L("已接受，对话已开启", "Accepted. The conversation has started.") : L("已婉拒", "Declined"));
        if (j.room) location.hash = "#/messages/" + encodeURIComponent(j.room); else load();
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    load();
  };
})();
