/* Paid expert consultations (server/consult.js).
   #/expert/<slug>       an expert's public booking page (short link /x/<slug>); three page styles: profile, menu, letter
   #/consulting          the expert's own area: introduction, set-up (?setup=1, layout ?layout=steps|single), requests, records
   #/consults            bookings I made as a client; #/consults/<id> one booking (?doc=invoice | ?doc=record prints a document) */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  if (CN.addErrors) CN.addErrors({
    setup_incomplete: ["请先完成个人简介、服务与价格、条款确认", "Please complete your profile, services and the terms first"],
    policy_required: ["请确认您已了解并遵守所在大学关于校外工作的规定", "Please confirm that you comply with your university's rules on outside work"],
    invalid_slug: ["链接名只能使用小写字母、数字和连字符（3–40 个字符）", "Page addresses may use lowercase letters, numbers and hyphens (3–40 characters)"],
    slug_taken: ["该链接名已被使用", "This page address is already taken"],
    currency_locked: ["您有进行中的咨询，暂时不能更改币种", "The currency cannot be changed while consultations are in progress"],
    amount_too_small: ["金额过低（不少于约 50 美元）", "The amount is too low (minimum about USD 50)"],
    amount_too_large: ["金额超出上限", "The amount exceeds the maximum"],
    invalid_price: ["请填写有效的价格", "Please enter a valid price"],
    invalid_amount: ["请填写有效的金额", "Please enter a valid amount"],
    missing_price: ["请为该服务填写价格", "Please enter a price for this service"],
    missing_amount: ["请填写报价金额", "Please enter the quoted amount"],
    expert_not_found: ["该页面不存在或暂不接受预约", "This page does not exist or is not accepting bookings"],
    expert_suspended: ["该咨询服务已被暂停，请联系我们", "This consultation service has been suspended. Please contact us."],
    cannot_book_yourself: ["不能预约自己的咨询", "You cannot book your own consultation"],
    invalid_service: ["请选择咨询服务", "Please choose a service"],
    brief_too_short: ["请详细说明咨询内容（至少 40 个字符）", "Please describe what you need in more detail (at least 40 characters)"],
    missing_company: ["请填写公司或机构名称", "Please enter your company or organisation"],
    invalid_billing_email: ["账单邮箱格式不正确", "Please enter a valid billing email address"],
    wrong_state: ["该咨询的状态已变化，请刷新页面", "This booking has changed. Please refresh the page."],
    reason_too_short: ["请说明具体问题（至少 20 个字符）", "Please describe the problem (at least 20 characters)"],
    payment_provider: ["支付服务暂时不可用，请稍后重试", "The payment service is unavailable at the moment. Please try again later."],
  });

  /* ---------------- helpers ---------------- */
  var CFG = null;
  function config() { return CFG ? Promise.resolve(CFG) : CN.api("GET", "/api/consult/config").then(function (c) { CFG = c; return c; }); }
  function money(minor, cur) {
    if (minor == null) return "—";
    var v = minor / 100;
    try { return new Intl.NumberFormat(CN.lang === "zh" ? "zh-CN" : "en-GB", { style: "currency", currency: cur, currencyDisplay: "code", maximumFractionDigits: v % 1 ? 2 : 0 }).format(v).replace(/ /g, " "); }
    catch (e) { return cur + " " + v.toFixed(2); }
  }
  // Same calculation as server/consult.js feeFor().
  function fee(cfg, minor, cur) {
    var per = cfg.usd_per_unit[cur];
    if (!per || !(minor > 0)) return { fee: 0, payout: minor || 0, rate: 0 };
    var usd = minor / 100 * per, left = usd, low = 0, f = 0;
    cfg.tiers.forEach(function (t) {
      if (left <= 0) return;
      var high = t.up_to_usd == null ? Infinity : t.up_to_usd, part = Math.max(0, Math.min(left, high - low));
      f += part * t.rate; left -= part; low = high;
    });
    var rate = f / usd, fe = Math.round(minor * rate);
    return { fee: fe, payout: minor - fe, rate: rate };
  }
  function pct(r) { return (Math.round(r * 1000) / 10).toString().replace(/\.0$/, "") + "%"; }
  function usd(n) { return "USD " + Number(n).toLocaleString("en-US"); }
  function day(isoStr) {
    if (!isoStr) return "";
    var x = new Date(isoStr);
    return CN.lang === "zh" ? x.getFullYear() + "年" + (x.getMonth() + 1) + "月" + x.getDate() + "日" : x.getDate() + " " + CN.MON[x.getMonth()] + " " + x.getFullYear();
  }
  function shortLink(slug) { return location.origin + "/x/" + slug; }
  var KIND = { hourly: L("按小时", "By the hour"), fixed: L("固定价格", "Fixed fee"), quote: L("项目报价", "Project quote") };
  function priceLabel(s, cur) {
    if (s.kind === "hourly") return money(s.price, cur) + L(" / 小时", " per hour");
    if (s.kind === "fixed") return money(s.price, cur);
    return s.price ? L(money(s.price, cur) + " 起", "From " + money(s.price, cur)) : L("按项目报价", "Quoted per project");
  }
  var STATUS = {
    requested: L("待专家回复", "Awaiting the expert"), awaiting_payment: L("待付款", "Awaiting payment"), funded: L("款项已托管", "Payment secured"),
    delivered: L("待客户确认", "Awaiting confirmation"), released: L("已完成", "Completed"), declined: L("已婉拒", "Declined"),
    cancelled: L("已取消", "Cancelled"), disputed: L("平台处理中", "Under review"), refunded: L("已退款", "Refunded"),
  };
  function badge(st) { return '<span class="cx-badge s-' + esc(st) + '">' + esc(STATUS[st] || st) + "</span>"; }
  function copy(text) {
    var done = function () { CN.toast(L("已复制", "Copied")); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { prompt("", text); });
    else prompt("", text);
  }
  function countryOptions(sel) {
    var cs = (CN.data && CN.data.countries) || {};
    return '<option value="">—</option>' + Object.keys(cs).map(function (k) { return [k, CN.name(cs[k])]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })
      .map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === sel ? " selected" : "") + ">" + esc(c[1]) + "</option>"; }).join("");
  }
  function boot(view) { view.innerHTML = '<div class="wrap page"><div class="boot"><span class="boot-sun"></span></div></div>'; }
  function failed(view, e) { view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(CN.errText(e)) + '</h3><div class="row-actions"><a class="btn" href="#/">' + esc(L("返回首页", "Back to the home page")) + "</a></div></div></div>"; }
  function paras(t) { return String(t || "").split(/\n{2,}|\n/).filter(Boolean).map(function (p) { return "<p>" + esc(p) + "</p>"; }).join(""); }

  // How payment protection works: used on booking pages and in the expert's area.
  function protectSteps(cfg) {
    var days = (cfg && cfg.release_days) || 7;
    return '<ol class="cx-protect">' +
      "<li><b>" + esc(L("提交需求，确认范围与价格", "Request and agree the scope")) + "</b><span>" + esc(L("专家确认内容、时间与费用后才需要付款。", "You pay only after the expert confirms the scope, timing and fee.")) + "</span></li>" +
      "<li><b>" + esc(L("付款由平台托管", "Payment held by Confeine")) + "</b><span>" + esc(L("款项由 Confeine 的支付合作方代为保管，咨询期间不会转给专家。", "Your payment is held by Confeine's payment partner and is not passed to the expert during the consultation.")) + "</span></li>" +
      "<li><b>" + esc(L("完成后放款", "Released on completion")) + "</b><span>" + esc(L("您确认完成后放款给专家；专家标记完成 " + days + " 天内如未提出问题，系统自动放款。", "Funds are released when you confirm completion, or automatically " + days + " days after the expert marks it complete unless you report a problem.")) + "</span></li></ol>";
  }

  /* ================================================================ #/expert/<slug> */
  CN.views.expert = function (view, query, slug) {
    boot(view);
    CN.api("GET", "/api/experts/" + encodeURIComponent(slug)).then(function (j) {
      var x = j.expert, cfg = j.config, u = x.user, cur = x.currency;
      var style = { profile: 1, menu: 1, letter: 1 }[query.get("style")] ? query.get("style") : x.page_style;
      var line = [u.title, u.institution].filter(Boolean).join(" · ");
      var verified = (u.work_domain ? '<span class="cx-verify">' + esc(L("工作邮箱已验证：", "Verified work email: ") + "@" + u.work_domain) + "</span>" : "") +
        (u.metrics_verified ? '<span class="cx-verify">' + esc(L("学术指标来自 OpenAlex", "Publication metrics from OpenAlex")) + "</span>" : "");
      var metrics = u.metrics_verified ? '<dl class="cx-metrics"><div><dt>' + esc(L("被引", "Citations")) + "</dt><dd>" + (u.citations || 0).toLocaleString("en-US") + "</dd></div><div><dt>h-index</dt><dd>" + (u.h_index || 0) +
        "</dd></div><div><dt>" + esc(L("论文", "Works")) + "</dt><dd>" + (u.works || 0).toLocaleString("en-US") + "</dd></div>" +
        (x.completed >= 3 ? "<div><dt>" + esc(L("已完成咨询", "Consultations")) + "</dt><dd>" + x.completed + "</dd></div>" : "") + "</dl>" : "";
      var facts = '<ul class="cx-facts">' + (x.languages ? "<li><span>" + esc(L("语言", "Languages")) + "</span>" + esc(x.languages) + "</li>" : "") +
        "<li><span>" + esc(L("回复时间", "Response")) + "</span>" + esc(L(x.response_days + " 个工作日内", "Within " + x.response_days + " working day" + (x.response_days > 1 ? "s" : ""))) + "</li>" +
        "<li><span>" + esc(L("结算币种", "Currency")) + "</span>" + esc(cur) + "</li></ul>";
      var reqBtn = function (s, cls) { return '<button type="button" class="btn ' + (cls || "") + '" data-book="' + s.id + '">' + esc(s.kind === "quote" ? L("申请报价", "Request a quote") : L("预约", "Request")) + "</button>"; };
      var owner = j.own ? '<div class="cx-owner"><div class="wrap"><span>' + esc(x.accepting ? L("这是您的公开预约页。", "This is your public booking page.") : L("预览：页面尚未公开。", "Preview: this page is not public yet.")) + "</span>" +
        '<code>' + esc(shortLink(x.slug)) + '</code><button type="button" class="btn small ghost" data-copy="' + esc(shortLink(x.slug)) + '">' + esc(L("复制链接", "Copy link")) + "</button>" +
        '<span class="cx-style-pick">' + ["profile", "menu", "letter"].map(function (s) { return '<a class="' + (s === style ? "on" : "") + '" href="#/expert/' + esc(x.slug) + "?style=" + s + '">' + esc({ profile: L("学者主页式", "Profile"), menu: L("服务目录式", "Service menu"), letter: L("信笺式", "Letterhead") }[s]) + "</a>"; }).join("") + "</span>" +
        '<a class="btn small" href="#/consulting">' + esc(L("管理", "Manage")) + "</a></div></div>" : "";
      var about = (x.expertise ? '<div class="cx-prose">' + paras(x.expertise) + "</div>" : "");
      var html;
      if (style === "menu") {
        html = '<section class="cx-menu-hero"><div class="wrap">' + CN.avatar(u, 88) + '<p class="eyebrow">' + esc(L("专家咨询", "EXPERT CONSULTATIONS")) + "</p><h1>" + esc(u.name) + '</h1><p class="cx-line">' + esc(line) + "</p>" +
          '<p class="cx-headline">' + esc(x.headline) + '</p><div class="cx-verifies">' + verified + "</div></div></section>" +
          '<div class="wrap page"><section class="cx-svc-grid">' + x.services.map(function (s) {
            return '<article class="cx-svc-card"><p class="cx-kind">' + esc(KIND[s.kind]) + "</p><h3>" + esc(s.title) + "</h3>" + (s.description ? '<p class="muted small">' + esc(s.description) + "</p>" : "") +
              '<div class="cx-svc-foot"><b>' + esc(priceLabel(s, cur)) + "</b>" + reqBtn(s) + "</div></article>";
          }).join("") + '</section><section class="cx-two"><div class="panel"><h2>' + esc(L("关于", "About")) + "</h2>" + about + facts + metrics + "</div>" +
          '<div class="panel cx-protect-panel"><h2>' + esc(L("付款保障", "Payment protection")) + "</h2>" + protectSteps(cfg) + "</div></section></div>";
      } else if (style === "letter") {
        html = '<div class="wrap page"><article class="cx-letter"><header><p class="cx-letter-mark">' + esc(L("专家咨询服务", "Consultation services")) + "</p><h1>" + esc(u.name) + "</h1><p>" + esc(line) + "</p>" +
          '<div class="cx-verifies">' + verified + "</div></header>" +
          '<p class="cx-letter-lead">' + esc(x.headline) + "</p>" + about +
          '<table class="cx-letter-table"><thead><tr><th>' + esc(L("服务", "Service")) + "</th><th>" + esc(L("费用", "Fee")) + "</th><th></th></tr></thead><tbody>" + x.services.map(function (s) {
            return "<tr><td><b>" + esc(s.title) + "</b>" + (s.description ? "<small>" + esc(s.description) + "</small>" : "") + '</td><td class="cx-fee">' + esc(priceLabel(s, cur)) + "</td><td>" + reqBtn(s, "small ghost") + "</td></tr>";
          }).join("") + "</tbody></table>" + facts +
          '<footer class="cx-letter-foot">' + esc(L("预约与付款由 Confeine 办理。款项在咨询完成后才会放给专家；专家未接受或取消时全额退款。", "Bookings and payment are handled by Confeine. Funds are released to the expert only after the consultation is completed, and refunded in full if the expert declines or cancels.")) + "</footer></article></div>";
      } else {
        html = '<div class="wrap page cx-profile"><div class="cx-profile-main"><header class="cx-head">' + CN.avatar(u, 96) + "<div><h1>" + esc(u.name) + '</h1><p class="cx-line">' + esc(line) + "</p>" +
          '<div class="cx-verifies">' + verified + '</div></div></header><p class="cx-headline">' + esc(x.headline) + "</p>" + metrics +
          '<section class="cx-block"><h2>' + esc(L("专长", "Expertise")) + "</h2>" + about + facts + "</section>" +
          '<section class="cx-block"><h2>' + esc(L("付款保障", "Payment protection")) + "</h2>" + protectSteps(cfg) + "</section>" +
          '<p class="small"><a href="#/u/' + u.id + '">' + esc(L("查看完整学者主页", "View full scholar profile")) + "</a></p></div>" +
          '<aside class="cx-book-card"><h2>' + esc(L("咨询服务", "Consultations")) + '</h2><ul class="cx-svc-list">' + x.services.map(function (s, i) {
            return '<li><label><input type="radio" name="svc" value="' + s.id + '"' + (i ? "" : " checked") + "><span><b>" + esc(s.title) + "</b><em>" + esc(priceLabel(s, cur)) + "</em><small>" + esc(KIND[s.kind]) + (s.description ? " · " + esc(s.description) : "") + "</small></span></label></li>";
          }).join("") + '</ul><button type="button" class="btn sun block" id="cx-book-sel">' + esc(L("提交咨询申请", "Request a consultation")) + "</button>" +
          '<p class="muted small cx-card-note">' + esc(L("专家确认后再付款，付款由平台托管至咨询完成。", "You pay only after the expert accepts; payment is held until the consultation is completed.")) + "</p></aside></div>";
      }
      view.innerHTML = owner + '<div class="cx-page cx-style-' + style + '">' + html + "</div>";
      view.addEventListener("click", function (e) {
        var c = e.target.closest("[data-copy]"); if (c) { copy(c.dataset.copy); return; }
        var b = e.target.closest("[data-book]"); if (b) { book(+b.dataset.book); return; }
        if (e.target.closest("#cx-book-sel")) { var r = view.querySelector('input[name="svc"]:checked'); if (r) book(+r.value); }
      });
      function book(id) {
        if (!CN.me) { location.hash = "#/register?next=" + encodeURIComponent("/expert/" + x.slug + "?book=" + id); return; }
        if (j.own) { CN.toast(L("这是您自己的页面", "This is your own page")); return; }
        bookingDialog(x, cfg, id);
      }
      if (query.get("book") && CN.me && !j.own) bookingDialog(x, cfg, +query.get("book"));
    }).catch(function (e) { failed(view, e); });
  };

  function bookingDialog(x, cfg, serviceId) {
    var s = x.services.filter(function (v) { return v.id === serviceId; })[0] || x.services[0], cur = x.currency;
    var d = document.createElement("dialog");
    d.className = "cx-dialog";
    var hours = s.kind === "hourly" ? '<label class="f"><span>' + esc(L("时长（小时）", "Duration (hours)")) + '</span><select name="hours">' +
      Array.from({ length: s.max_hours }, function (_, i) { return '<option value="' + (i + 1) + '">' + (i + 1) + "</option>"; }).join("") + "</select></label>" : "";
    d.innerHTML = '<form method="dialog" class="cx-book-form"><header><p class="eyebrow">' + esc(L("咨询申请", "CONSULTATION REQUEST")) + "</p><h2>" + esc(s.title) + '</h2><p class="muted small">' + esc(x.user.name + " · " + priceLabel(s, cur)) + "</p></header>" +
      '<div class="form-grid">' + hours +
      '<label class="f wide"><span>' + esc(L("项目名称", "Subject")) + '</span><input name="title" required maxlength="160" placeholder="' + esc(L("例：食品包装薄膜选材咨询", "e.g. Choosing a compostable film for food packaging")) + '"></label>' +
      '<label class="f wide"><span>' + esc(L("需求说明", "What you need")) + '</span><textarea name="brief" rows="5" required maxlength="4000" placeholder="' + esc(L("背景、希望解决的问题、交付形式（通话、书面意见、报告）和时间要求", "Background, the questions to answer, the form of advice (call, written opinion, report) and timing")) + '"></textarea></label>' +
      (s.kind === "quote" ? '<label class="f"><span>' + esc(L("预算（选填）", "Budget (optional)")) + '</span><input name="budget" maxlength="120" placeholder="' + esc(cur + " …") + '"></label>' : "") +
      '<label class="f"><span>' + esc(L("希望的时间（选填）", "Preferred timing (optional)")) + '</span><input name="preferred_times" maxlength="300" placeholder="' + esc(L("例：下周二或周四下午", "e.g. Tuesday or Thursday afternoon next week")) + '"></label>' +
      '<label class="f"><span>' + esc(L("公司或机构", "Company or organisation")) + '</span><input name="company" required maxlength="160"></label>' +
      '<label class="f"><span>' + esc(L("所在国家或地区", "Country")) + '</span><select name="company_country">' + countryOptions("") + "</select></label>" +
      '<details class="wide cx-billing"><summary>' + esc(L("发票信息（选填，可稍后填写）", "Invoice details (optional, can be added later)")) + '</summary><div class="form-grid">' +
      '<label class="f"><span>' + esc(L("账单邮箱", "Billing email")) + '</span><input name="billing_email" type="email" maxlength="200"></label>' +
      '<label class="f"><span>' + esc(L("税号", "Tax or VAT number")) + '</span><input name="tax_id" maxlength="60"></label>' +
      '<label class="f wide"><span>' + esc(L("开票地址", "Billing address")) + '</span><textarea name="billing_address" rows="2" maxlength="400"></textarea></label></div></details>' +
      '<p class="wide cx-total" id="cx-total"></p>' +
      '<label class="check wide"><input type="checkbox" name="accept"> <span>' + esc(L("我同意咨询服务条款：专家接受后付款，款项由平台托管至咨询完成；咨询意见为专家个人的专业意见，不代表其所在大学。", "I accept the consultation terms: payment is made after the expert accepts and is held until the consultation is completed; the advice is the expert's own professional opinion and does not represent their university.")) + "</span></label></div>" +
      '<footer class="row-actions"><button class="btn sun" value="send">' + esc(L("提交申请", "Send request")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></footer></form>";
    document.body.appendChild(d);
    var f = d.querySelector("form");
    function total() {
      var el = d.querySelector("#cx-total");
      if (s.kind === "quote") el.textContent = L("专家会根据需求给出报价，您确认后再付款。", "The expert will send a quote; you pay only once you accept it.");
      else { var h = f.hours ? +f.hours.value : 1; el.innerHTML = esc(L("合计 ", "Total ")) + "<b>" + esc(money(s.price * h, cur)) + "</b> · " + esc(L("专家接受后付款", "payable after the expert accepts")); }
    }
    if (f.hours) f.hours.addEventListener("change", total);
    total();
    d.addEventListener("close", function () { d.remove(); });
    f.addEventListener("submit", function (e) {
      if (e.submitter && e.submitter.value === "cancel") return;
      e.preventDefault();
      var body = { service_id: s.id, accept_terms: f.accept.checked };
      ["title", "brief", "budget", "preferred_times", "company", "company_country", "billing_email", "tax_id", "billing_address"].forEach(function (k) { if (f[k]) body[k] = f[k].value.trim(); });
      if (f.hours) body.hours = +f.hours.value;
      if (!f.accept.checked) { CN.toast(L("请阅读并同意咨询服务条款", "Please accept the consultation terms"), "bad"); return; }
      CN.api("POST", "/api/experts/" + encodeURIComponent(x.slug) + "/book", body).then(function (j) {
        d.close(); CN.toast(L("申请已发送", "Request sent")); location.hash = "#/consults/" + j.consult.id;
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
    d.showModal();
  }

  /* ================================================================ #/consulting */
  var TERMS = function (cfg) {
    var t = cfg.tiers, rates = t.map(function (x) { return pct(x.rate); });
    return [
      L("我以个人身份独立提供咨询服务；Confeine 不是我的雇主，也不代表我所在的大学。", "I provide consultations independently in my own capacity. Confeine is not my employer and does not act for my university."),
      L("我已了解并将遵守所在大学关于校外工作、兼职咨询、利益冲突和知识产权的规定，并在需要时事先取得批准或进行申报。", "I have read and will follow my university's rules on outside work, consultancy, conflicts of interest and intellectual property, and will obtain approval or declare the work where they require it."),
      L("我不会在咨询中披露所在单位或第三方的保密信息，也不会转让不属于我本人的知识产权。", "I will not disclose confidential information belonging to my institution or others, nor transfer intellectual property that is not mine."),
      L("我自行负责所得的申报与纳税。", "I am responsible for declaring and paying tax on my income."),
      L("平台服务费按金额分段计算：" + usd(t[0].up_to_usd) + " 以内 " + rates[0] + "，" + usd(t[0].up_to_usd) + "–" + usd(t[1].up_to_usd) + " 部分 " + rates[1] + "，" + usd(t[1].up_to_usd) + "–" + usd(t[2].up_to_usd) + " 部分 " + rates[2] + "，以上部分 " + rates[3] + "。服务费已包含支付手续费。",
        "The platform fee is charged in bands: " + rates[0] + " up to " + usd(t[0].up_to_usd) + ", " + rates[1] + " on the part from " + usd(t[0].up_to_usd) + " to " + usd(t[1].up_to_usd) + ", " + rates[2] + " from " + usd(t[1].up_to_usd) + " to " + usd(t[2].up_to_usd) + ", and " + rates[3] + " above. It includes card processing."),
      L("客户的款项由平台托管，在客户确认完成或标记完成 " + cfg.release_days + " 天后放款；若客户提出问题，由平台审核后放款或退款。", "Client payments are held by the platform and released when the client confirms completion, or " + cfg.release_days + " days after I mark it complete; if the client reports a problem, Confeine reviews it and releases or refunds the payment."),
      L("通过本页面发起的预约应在 Confeine 上完成付款；在平台外收付的款项不受付款保障。", "Bookings made through my page are paid on Confeine; payments made outside the platform are not protected."),
    ];
  };
  function feeTable(cfg) {
    var rows = cfg.tiers.map(function (t, i) {
      var low = i ? cfg.tiers[i - 1].up_to_usd : 0;
      return "<tr><td>" + esc(t.up_to_usd == null ? L(usd(low) + " 以上部分", "Above " + usd(low)) : low ? usd(low) + " – " + usd(t.up_to_usd) : L(usd(t.up_to_usd) + " 以内", "Up to " + usd(t.up_to_usd))) + "</td><td>" + pct(t.rate) + "</td></tr>";
    }).join("");
    var ex = [300, 2000, 10000, 50000].map(function (a) { var r = fee(cfg, a * 100, "USD"); return "<tr><td>" + usd(a) + "</td><td>" + pct(r.rate) + "</td><td>" + esc(money(r.payout, "USD")) + "</td></tr>"; }).join("");
    return '<div class="cx-fee-tables"><table class="cx-table"><thead><tr><th>' + esc(L("金额区间", "Band")) + "</th><th>" + esc(L("费率", "Rate")) + "</th></tr></thead><tbody>" + rows + "</tbody></table>" +
      '<table class="cx-table"><thead><tr><th>' + esc(L("咨询金额", "Amount")) + "</th><th>" + esc(L("实际费率", "Effective")) + "</th><th>" + esc(L("您收到", "You receive")) + "</th></tr></thead><tbody>" + ex + "</tbody></table></div>";
  }

  CN.views.consulting = function (view, query) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/consulting"); return; }
    boot(view);
    var st = { ex: null, cfg: null, list: [] };
    function load() {
      return Promise.all([CN.api("GET", "/api/me/expert"), CN.api("GET", "/api/consults")]).then(function (r) {
        st.ex = r[0].expert; st.cfg = r[0].config; st.slug = r[0].suggested_slug; st.list = r[1].expert; CFG = st.cfg;
        if (query.get("payouts") && st.ex && st.ex.payouts.connected) CN.api("POST", "/api/me/expert/payouts/refresh").then(function () { return CN.api("GET", "/api/me/expert"); }).then(function (j) { st.ex = j.expert; route(); });
        route();
      }).catch(function (e) { failed(view, e); });
    }
    function route() {
      if (query.get("setup") || (st.ex && st.ex.status === "draft" && query.get("setup") !== "0" && !query.get("intro"))) return setup(query.get("layout") === "single" ? "single" : "steps", +(query.get("step") || 0));
      if (!st.ex) return intro();
      dashboard();
    }

    function intro() {
      view.innerHTML = '<section class="org-hero cx-intro"><div class="wrap org-hero-grid"><div><p class="eyebrow">' + esc(L("面向学者", "FOR SCHOLARS")) + "</p><h1>" +
        esc(L("为企业提供付费咨询，款项有保障", "Offer paid consultations to industry, with payment protection")) + '</h1><p class="org-lead">' +
        esc(L("开通咨询服务后，您可以自主设定服务内容和价格，获得一个可放在邮件签名和学校主页上的预约页面。企业预约后先付款给平台托管，咨询完成后再放款给您。", "Set your own services and prices, and get a booking page you can link from your email signature or university profile. Companies pay Confeine when they book; the payment is held and released to you once the consultation is completed.")) + "</p>" +
        '<div class="row-actions"><a class="btn sun" href="#/consulting?setup=1">' + esc(L("开通咨询服务", "Set up consultations")) + "</a><span class=\"muted small\">" + esc(L("免费开通，约 5 分钟", "Free to set up · about five minutes")) + "</span></div></div>" +
        '<aside class="org-sample cx-intro-side"><p class="org-sample-tag">' + esc(L("您的预约链接", "Your booking link")) + '</p><div class="org-sample-card"><code class="cx-link-sample">' + esc(location.host + "/x/" + st.slug) + "</code>" +
        '<p class="small muted">' + esc(L("放在邮件签名、学校主页或 LinkedIn 上，企业可直接预约并付款。", "Add it to your email signature, university page or LinkedIn so companies can book and pay directly.")) + "</p></div></aside></div></section>" +
        '<div class="wrap page"><section class="org-benefits">' +
        '<div class="org-benefit"><h3>' + esc(L("自主定价", "Your prices")) + "</h3><p>" + esc(L("按小时、固定价格或按项目报价，每次接单前都可以调整金额。", "Charge by the hour, a fixed fee, or quote per project; you can adjust the amount before accepting each request.")) + "</p></div>" +
        '<div class="org-benefit"><h3>' + esc(L("先付款，后咨询", "Paid before you start")) + "</h3><p>" + esc(L("企业的款项先由平台托管，您确认到账后再开始工作，不必担心拖欠。", "The client's payment is secured before you begin, so you never chase an invoice.")) + "</p></div>" +
        '<div class="org-benefit"><h3>' + esc(L("便于向学校申报", "Ready for university reporting")) + "</h3><p>" + esc(L("每笔咨询都有完整记录：客户、时长、金额和服务费，可导出用于学校的校外工作申报。", "Every consultation has a complete record of client, hours, amount and fee, which you can export for your university's outside-work declarations.")) + "</p></div></section>" +
        '<section class="panel"><h2>' + esc(L("平台服务费：金额越高，费率越低", "Platform fee: the larger the project, the lower the rate")) + '</h2><p class="muted small">' + esc(L("按金额分段计算，类似累进税率的反向。服务费已包含支付手续费，开通和展示均免费。", "Charged in bands, so the effective rate falls smoothly as the amount grows. The fee includes card processing; listing is free.")) + "</p>" + feeTable(st.cfg) + "</section></div>";
    }

    /* ---------- set-up: two layouts (steps, or one page with a live preview) ---------- */
    function setup(layout, step) {
      var ex = st.ex || { headline: "", expertise: "", languages: "", response_days: 3, currency: "USD", page_style: "profile", slug: st.slug, services: [], missing: ["profile", "services", "terms"], payouts: {}, status: "draft" };
      var svcs = ex.services.length ? ex.services.map(function (s) { return Object.assign({}, s); }) : [{ kind: "hourly", title: L("专家咨询通话", "Advisory call"), description: "", price: null, max_hours: 4 }];
      var cfg = st.cfg;
      var STEPS = [L("个人简介", "Profile"), L("服务与价格", "Services and prices"), L("条款", "Terms"), L("收款与发布", "Payouts and publishing")];
      function sProfile() {
        return '<section class="cx-sec" data-sec="0"><h2>' + esc(L("面向企业的简介", "Profile for clients")) + '</h2><p class="muted small">' + esc(L("姓名、职称、单位和学术指标来自您的 Confeine 主页。", "Your name, title, institution and metrics come from your Confeine profile.")) + '</p><div class="form-grid">' +
          '<label class="f wide"><span>' + esc(L("一句话介绍（企业首先看到的内容）", "Headline (the first thing clients read)")) + '</span><input name="headline" maxlength="160" value="' + esc(ex.headline) + '" placeholder="' + esc(L("例：高分子材料与可持续包装", "e.g. Polymer chemistry and sustainable packaging")) + '"></label>' +
          '<label class="f wide"><span>' + esc(L("可以提供帮助的领域", "Where you can help")) + '</span><textarea name="expertise" rows="5" maxlength="2000" placeholder="' + esc(L("研究专长、可解决的问题、曾服务的行业", "Areas of expertise, the questions you can answer, industries you have worked with")) + '">' + esc(ex.expertise) + "</textarea></label>" +
          '<label class="f"><span>' + esc(L("咨询语言", "Languages")) + '</span><input name="languages" maxlength="120" value="' + esc(ex.languages) + '" placeholder="English, Bahasa Melayu"></label>' +
          '<label class="f"><span>' + esc(L("通常回复时间", "Usual response time")) + '</span><select name="response_days">' + [1, 2, 3, 5, 7].map(function (n) { return '<option value="' + n + '"' + (n === ex.response_days ? " selected" : "") + ">" + esc(L(n + " 个工作日内", "Within " + n + " working day" + (n > 1 ? "s" : ""))) + "</option>"; }).join("") + "</select></label>" +
          '<label class="f"><span>' + esc(L("结算币种", "Currency")) + '</span><select name="currency">' + cfg.currencies.map(function (c) { return '<option' + (c === ex.currency ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></label>" +
          '<label class="f"><span>' + esc(L("预约页链接", "Booking page address")) + '</span><div class="cx-slug"><em>' + esc(location.host) + '/x/</em><input name="slug" maxlength="40" value="' + esc(ex.slug) + '"></div></label></div></section>';
      }
      function svcRow(s, i) {
        var f = s.price != null && s.kind !== "quote" ? fee(cfg, s.kind === "hourly" ? s.price : s.price, cur()) : null;
        return '<div class="cx-svc-edit" data-i="' + i + '"><div class="cx-svc-row"><label class="f"><span>' + esc(L("计价方式", "Pricing")) + '</span><select data-k="kind">' + ["hourly", "fixed", "quote"].map(function (k) { return '<option value="' + k + '"' + (k === s.kind ? " selected" : "") + ">" + esc(KIND[k]) + "</option>"; }).join("") + "</select></label>" +
          '<label class="f grow"><span>' + esc(L("服务名称", "Service")) + '</span><input data-k="title" maxlength="120" value="' + esc(s.title) + '"></label>' +
          '<label class="f"><span>' + esc(s.kind === "hourly" ? L("每小时价格", "Price per hour") : s.kind === "fixed" ? L("价格", "Price") : L("起价（选填）", "From (optional)")) + '</span><div class="cx-price"><em>' + esc(cur()) + '</em><input data-k="price" inputmode="decimal" value="' + (s.price != null ? s.price / 100 : "") + '"></div></label>' +
          (s.kind === "hourly" ? '<label class="f"><span>' + esc(L("单次最长", "Max hours")) + '</span><input data-k="max_hours" type="number" min="1" max="40" value="' + (s.max_hours || 4) + '"></label>' : "") +
          '<button type="button" class="linkbtn small muted" data-del="' + i + '" aria-label="' + esc(L("删除", "Remove")) + '">✕</button></div>' +
          '<label class="f"><span>' + esc(L("说明（选填）", "Description (optional)")) + '</span><input data-k="description" maxlength="1000" value="' + esc(s.description || "") + '"></label>' +
          '<p class="cx-net small">' + (f ? esc(L("客户支付 " + money(s.price, cur()) + "，服务费 " + pct(f.rate) + "，您收到 " + money(f.payout, cur()), "Client pays " + money(s.price, cur()) + " · fee " + pct(f.rate) + " · you receive " + money(f.payout, cur()))) + (s.kind === "hourly" ? esc(L("（每小时）", " (per hour)")) : "") :
            esc(s.kind === "quote" ? L("收到申请后由您报价；金额越高，服务费率越低。", "You quote after reading each request; larger projects carry a lower fee rate.") : "")) + "</p></div>";
      }
      function cur() { var c = view.querySelector('[name="currency"]'); return c ? c.value : ex.currency; }
      function sServices() {
        return '<section class="cx-sec" data-sec="1"><h2>' + esc(L("服务与价格", "Services and prices")) + '</h2><p class="muted small">' + esc(L("最多 8 项。价格由您决定，接单时还可以按具体项目调整。", "Up to eight services. You set the prices, and can adjust the amount for each request before accepting it.")) + '</p><div id="cx-svcs">' +
          svcs.map(svcRow).join("") + '</div><button type="button" class="btn ghost small" id="cx-add">' + esc(L("添加服务", "Add a service")) + "</button>" +
          '<details class="cx-fee-details"><summary>' + esc(L("服务费如何计算", "How the fee is calculated")) + "</summary>" + feeTable(cfg) + "</details></section>";
      }
      function sTerms() {
        return '<section class="cx-sec" data-sec="2"><h2>' + esc(L("咨询服务条款", "Terms for experts")) + '</h2><ol class="cx-terms">' + TERMS(cfg).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ol>" +
          '<label class="check"><input type="checkbox" name="policy"' + (ex.policy_ok ? " checked" : "") + "> <span>" + esc(L("我确认已了解并遵守所在大学关于校外咨询的规定。", "I confirm that I comply with my university's rules on outside consultancy.")) + "</span></label>" +
          '<label class="check"><input type="checkbox" name="terms"' + (ex.terms_ok ? " checked" : "") + "> <span>" + esc(L("我已阅读并同意以上条款。", "I have read and accept these terms.")) + "</span></label></section>";
      }
      function sPayout() {
        var p = ex.payouts || {};
        var payout = cfg.online
          ? '<div class="cx-payout"><div><b>' + esc(L("通过 Stripe 收款", "Payouts with Stripe")) + "</b><p class=\"muted small\">" + esc(L("身份验证和银行账户在 Stripe 的安全页面填写，Confeine 不会看到或保存您的银行卡号。", "You verify your identity and add your bank account on Stripe's secure pages; Confeine never sees or stores your bank details.")) + "</p></div>" +
            (p.ready ? '<span class="cx-badge s-released">' + esc(L("已开通", "Ready")) + "</span>" : '<button type="button" class="btn small" id="cx-payout">' + esc(p.connected ? L("继续设置", "Continue set-up") : L("设置收款账户", "Set up payouts")) + "</button>") + "</div>"
          : '<div class="cx-payout"><div><b>' + esc(L("银行转账收款", "Payouts by bank transfer")) + "</b><p class=\"muted small\">" + esc(L("在线收款开通前，咨询完成后由 Confeine 团队通过邮件与您确认收款账户并转账。请勿在网站上填写银行卡号。", "Until online payouts are available, the Confeine team will contact you by email after each completed consultation to arrange the transfer. Please do not enter bank details on the site.")) + "</p></div></div>";
        var styles = [["profile", L("学者主页式", "Profile"), L("左侧学术简介，右侧预约卡片", "Academic profile with a booking card")], ["menu", L("服务目录式", "Service menu"), L("服务卡片并列，适合多项服务", "Service cards side by side")], ["letter", L("信笺式", "Letterhead"), L("正式信笺版式，适合邮件签名链接", "A formal letterhead, suited to email signatures")]];
        return '<section class="cx-sec" data-sec="3"><h2>' + esc(L("收款", "Payouts")) + "</h2>" + payout +
          "<h2>" + esc(L("预约页样式", "Booking page style")) + '</h2><div class="cx-style-choice">' + styles.map(function (s) {
            return '<label class="cx-style-opt"><input type="radio" name="page_style" value="' + s[0] + '"' + (s[0] === ex.page_style ? " checked" : "") + '><span class="cx-thumb t-' + s[0] + '"><i></i><i></i><i></i></span><b>' + esc(s[1]) + "</b><small>" + esc(s[2]) + "</small></label>";
          }).join("") + "</div></section>";
      }
      var secs = [sProfile, sServices, sTerms, sPayout];
      function preview() {
        var name = CN.me.name, hl = (view.querySelector('[name="headline"]') || {}).value || ex.headline;
        return '<div class="cx-preview"><p class="cx-prev-tag">' + esc(L("预约页预览", "Booking page preview")) + '</p><div class="cx-prev-card">' + CN.avatar(CN.me, 48) + "<b>" + esc(name) + "</b><small>" + esc([CN.me.title, CN.me.institution].filter(Boolean).join(" · ")) + "</small>" +
          '<p class="cx-prev-hl">' + esc(hl || L("（一句话介绍）", "(headline)")) + '</p><ul>' + svcs.filter(function (s) { return s.title; }).map(function (s) { return "<li><span>" + esc(s.title) + "</span><em>" + esc(s.price != null || s.kind === "quote" ? priceLabel(s, cur()) : "—") + "</em></li>"; }).join("") + "</ul>" +
          '<span class="btn sun small block">' + esc(L("提交咨询申请", "Request a consultation")) + '</span></div><p class="muted small"><code>' + esc(location.host + "/x/" + ((view.querySelector('[name="slug"]') || {}).value || ex.slug)) + "</code></p></div>";
      }
      function readSvcs() {
        view.querySelectorAll(".cx-svc-edit").forEach(function (row) {
          var s = svcs[+row.dataset.i]; if (!s) return;
          row.querySelectorAll("[data-k]").forEach(function (el) {
            var k = el.dataset.k, v = el.value;
            if (k === "price") { var n = parseFloat(String(v).replace(/[, ]/g, "")); s.price = isFinite(n) && n > 0 ? Math.round(n * 100) : null; }
            else if (k === "max_hours") s.max_hours = +v || 4; else s[k] = v;
          });
        });
      }
      function head() {
        return '<div class="page-head"><p class="eyebrow">' + esc(L("开通付费咨询", "SET UP PAID CONSULTATIONS")) + "</p><h1>" + esc(L("开通咨询服务", "Set up your consultation service")) + '</h1><p class="muted">' +
          esc(L("可随时修改或暂停。完成后，企业即可通过您的预约页提交申请。", "You can change or pause it at any time. Once published, companies can send requests from your booking page.")) + "</p></div>";
      }
      function draw() {
        if (layout === "single") {
          view.innerHTML = '<div class="wrap page cx-setup single">' + head() + '<div class="cx-single"><div class="cx-single-form">' + secs.map(function (f) { return f(); }).join("") +
            '<div class="row-actions"><button type="button" class="btn sun" id="cx-publish">' + esc(L("保存并发布", "Save and publish")) + '</button><button type="button" class="btn ghost" id="cx-save">' + esc(L("保存草稿", "Save draft")) + "</button></div></div>" +
            '<aside class="cx-single-side" id="cx-prev">' + preview() + "</aside></div></div>";
        } else {
          view.innerHTML = '<div class="wrap page cx-setup steps">' + head() + '<ol class="cx-stepper">' + STEPS.map(function (t, i) { return '<li class="' + (i === step ? "on" : i < step ? "done" : "") + '"><button type="button" data-step="' + i + '"><span>' + (i + 1) + "</span>" + esc(t) + "</button></li>"; }).join("") + "</ol>" +
            '<div class="cx-step-body panel">' + secs[step]() + '<div class="row-actions cx-step-nav">' + (step ? '<button type="button" class="btn ghost" data-step="' + (step - 1) + '">' + esc(L("上一步", "Back")) + "</button>" : "") +
            (step < 3 ? '<button type="button" class="btn" id="cx-next">' + esc(L("保存，下一步", "Save and continue")) + "</button>" : '<button type="button" class="btn sun" id="cx-publish">' + esc(L("发布预约页", "Publish booking page")) + "</button>") + "</div></div></div>";
        }
      }
      function saveSection(i) {
        if (i === 0) {
          var b = {}; ["headline", "expertise", "languages", "response_days", "currency", "slug"].forEach(function (k) { var el = view.querySelector('[name="' + k + '"]'); if (el) b[k] = el.value.trim(); });
          return CN.api("PUT", "/api/me/expert", b).then(function (j) { st.ex = ex = j.expert; });
        }
        if (i === 1) {
          readSvcs();
          return CN.api("PUT", "/api/me/expert/services", { services: svcs.map(function (s) { return { id: s.id, kind: s.kind, title: s.title, description: s.description, price: s.price != null ? s.price / 100 : null, max_hours: s.max_hours }; }) })
            .then(function (j) { st.ex = ex = j.expert; svcs = ex.services.map(function (s) { return Object.assign({}, s); }); });
        }
        if (i === 2) {
          var p = view.querySelector('[name="policy"]'), t = view.querySelector('[name="terms"]');
          if (ex.terms_ok && ex.policy_ok && p.checked && t.checked) return Promise.resolve();
          return CN.api("POST", "/api/me/expert/terms", { accept: t.checked, institution_policy: p.checked }).then(function (j) { st.ex = ex = j.expert; });
        }
        var sel = view.querySelector('[name="page_style"]:checked');
        return sel ? CN.api("PUT", "/api/me/expert", { page_style: sel.value }).then(function (j) { st.ex = ex = j.expert; }) : Promise.resolve();
      }
      function saveAll() {
        if (layout !== "single") return saveSection(step);
        return saveSection(0).then(function () { return saveSection(1); }).then(function () { return saveSection(2); }).then(function () { return saveSection(3); });
      }
      function publish() {
        saveAll().then(function () { return CN.api("POST", "/api/me/expert/status", { status: "active" }); }).then(function (j) {
          st.ex = j.expert; CN.toast(L("预约页已发布", "Your booking page is live")); location.hash = "#/consulting";
        }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
      }
      draw();
      view.onclick = function (e) {
        var s = e.target.closest("[data-step]");
        if (s) { readSvcs(); step = +s.dataset.step; draw(); return; }
        if (e.target.closest("#cx-next")) { saveSection(step).then(function () { step++; draw(); window.scrollTo(0, 0); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return; }
        if (e.target.closest("#cx-add")) { readSvcs(); if (svcs.length < 8) svcs.push({ kind: "fixed", title: "", description: "", price: null, max_hours: 4 }); draw(); return; }
        var del = e.target.closest("[data-del]");
        if (del) { readSvcs(); svcs.splice(+del.dataset.del, 1); draw(); return; }
        if (e.target.closest("#cx-publish")) { publish(); return; }
        if (e.target.closest("#cx-save")) { saveAll().then(function () { CN.toast(L("已保存", "Saved")); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return; }
        if (e.target.closest("#cx-payout")) {
          CN.api("POST", "/api/me/expert/payouts").then(function (j) { if (j.url) location.href = j.url; else CN.toast(L("在线收款尚未开通，我们将通过邮件与您联系", "Online payouts are not available yet; we will contact you by email")); })
            .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        }
      };
      view.oninput = function (e) {
        if (e.target.closest(".cx-svc-edit") || e.target.name === "currency") {
          readSvcs();
          if (e.target.dataset.k === "kind" || e.target.name === "currency") { draw(); return; }
          var row = e.target.closest(".cx-svc-edit");
          if (row) { var tmp = document.createElement("div"); tmp.innerHTML = svcRow(svcs[+row.dataset.i], +row.dataset.i); row.querySelector(".cx-net").innerHTML = tmp.querySelector(".cx-net").innerHTML; }
        }
        var pv = $("#cx-prev"); if (pv) pv.innerHTML = preview();
      };
    }

    /* ---------- the expert's dashboard ---------- */
    function dashboard() {
      var ex = st.ex, link = shortLink(ex.slug);
      var open = st.list.filter(function (c) { return ["requested", "awaiting_payment", "funded", "delivered", "disputed"].indexOf(c.status) >= 0; });
      var done = st.list.filter(function (c) { return c.status === "released"; });
      var closed = st.list.filter(function (c) { return ["declined", "cancelled", "refunded"].indexOf(c.status) >= 0; });
      var total = {}; done.forEach(function (c) { total[c.currency] = (total[c.currency] || 0) + c.payout; });
      var sig = ex.user.name + "\n" + [ex.user.title, ex.user.institution].filter(Boolean).join(", ") + "\n" + L("预约咨询：", "Book a consultation: ") + link;
      var payoutWarn = !ex.payouts.ready && st.cfg.online ? '<p class="notice-line">' + esc(L("您还没有设置收款账户。款项会在您设置完成后发放。", "You have not set up payouts yet. Released payments will be sent once you do.")) + ' <button type="button" class="linkbtn" id="cx-payout2">' + esc(L("立即设置", "Set up now")) + "</button></p>" : "";
      view.innerHTML = '<div class="wrap page cx-dash"><div class="page-head cx-dash-head"><div><p class="eyebrow">' + esc(L("付费咨询", "PAID CONSULTATIONS")) + "</p><h1>" + esc(L("我的咨询服务", "My consultation service")) + "</h1></div>" +
        '<div class="row-actions">' + badge(ex.status === "active" ? "released" : "requested").replace(/>[^<]*</, ">" + esc(ex.status === "active" ? L("接受预约中", "Accepting bookings") : ex.status === "paused" ? L("已暂停", "Paused") : ex.status === "suspended" ? L("已停用", "Suspended") : L("草稿", "Draft")) + "<") +
        '<button type="button" class="btn small ghost" id="cx-toggle">' + esc(ex.status === "active" ? L("暂停接单", "Pause bookings") : L("恢复接单", "Resume bookings")) + "</button>" +
        '<a class="btn small ghost" href="#/consulting?setup=1">' + esc(L("修改设置", "Edit set-up")) + '</a><a class="btn small" href="#/expert/' + esc(ex.slug) + '">' + esc(L("查看预约页", "View booking page")) + "</a></div></div>" + payoutWarn +
        '<section class="cx-share panel"><div><h2>' + esc(L("分享您的预约页", "Share your booking page")) + '</h2><p class="muted small">' + esc(L("放在邮件签名、学校主页、LinkedIn 或名片上。企业通过此链接预约，款项有平台保障。", "Add it to your email signature, university page, LinkedIn or business card. Companies who book through it pay with payment protection.")) + "</p>" +
        '<div class="cx-copyrow"><code>' + esc(link) + '</code><button type="button" class="btn small" data-copy="' + esc(link) + '">' + esc(L("复制链接", "Copy link")) + "</button></div></div>" +
        '<div class="cx-sig"><p class="small muted">' + esc(L("邮件签名示例", "Email signature")) + '</p><pre>' + esc(sig) + '</pre><button type="button" class="btn small ghost" data-copy="' + esc(sig) + '">' + esc(L("复制签名", "Copy signature")) + "</button></div></section>" +
        '<section class="cx-stats">' + [[L("待处理", "Open"), open.length], [L("已完成", "Completed"), done.length], [L("累计收入", "Earned"), Object.keys(total).map(function (k) { return money(total[k], k); }).join(" · ") || "—"]].map(function (s) { return "<div><span>" + esc(s[0]) + "</span><b>" + esc(String(s[1])) + "</b></div>"; }).join("") + "</section>" +
        '<section class="panel"><div class="panel-head"><h2>' + esc(L("咨询申请与进行中", "Requests and consultations in progress")) + "</h2></div>" + (open.length ? listHtml(open) : '<p class="muted">' + esc(L("暂无。企业提交申请后会通过消息和邮件通知您。", "Nothing yet. You will be notified by message and email when a company sends a request.")) + "</p>") + "</section>" +
        '<section class="panel"><div class="panel-head"><h2>' + esc(L("咨询记录（可用于学校申报）", "Consultation records (for university reporting)")) + "</h2>" + (done.length ? '<button type="button" class="btn small ghost" id="cx-csv">' + esc(L("导出 CSV", "Export CSV")) + "</button>" : "") + "</div>" +
        (done.length ? '<div class="table-scroll"><table class="cx-table wide"><thead><tr><th>' + esc(L("编号", "Ref")) + "</th><th>" + esc(L("客户", "Client")) + "</th><th>" + esc(L("内容", "Subject")) + "</th><th>" + esc(L("完成日期", "Completed")) + "</th><th>" + esc(L("金额", "Amount")) + "</th><th>" + esc(L("服务费", "Fee")) + "</th><th>" + esc(L("实收", "Net")) + "</th><th></th></tr></thead><tbody>" +
          done.map(function (c) { return "<tr><td>" + esc(c.ref) + "</td><td>" + esc(c.company) + "</td><td>" + esc(c.title) + "</td><td>" + esc(day(c.released_at)) + "</td><td>" + esc(money(c.amount, c.currency)) + "</td><td>" + esc(money(c.fee, c.currency)) + "</td><td>" + esc(money(c.payout, c.currency)) + '</td><td><a href="#/consults/' + c.id + '?doc=record">' + esc(L("记录单", "Record")) + "</a></td></tr>"; }).join("") + "</tbody></table></div>"
          : '<p class="muted small">' + esc(L("完成的咨询会出现在这里，每条都可以打印记录单。", "Completed consultations appear here, each with a printable record.")) + "</p>") + "</section>" +
        (closed.length ? '<details class="panel"><summary>' + esc(L("已结束的申请", "Closed requests")) + " (" + closed.length + ")</summary>" + listHtml(closed) + "</details>" : "") +
        '<details class="panel"><summary>' + esc(L("平台服务费", "Platform fee")) + "</summary>" + feeTable(st.cfg) + "</details>" +
        '<p class="small"><a href="#/consults">' + esc(L("我作为客户预约的咨询 →", "Consultations I have booked as a client →")) + "</a></p></div>";
      view.onclick = function (e) {
        var c = e.target.closest("[data-copy]"); if (c) { copy(c.dataset.copy); return; }
        if (e.target.closest("#cx-toggle")) {
          CN.api("POST", "/api/me/expert/status", { status: ex.status === "active" ? "paused" : "active" }).then(function (j) { st.ex = j.expert; dashboard(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
          return;
        }
        if (e.target.closest("#cx-payout2")) { CN.api("POST", "/api/me/expert/payouts").then(function (j) { if (j.url) location.href = j.url; }).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return; }
        if (e.target.closest("#cx-csv")) {
          var rows = [["Reference", "Invoice", "Client", "Client country", "Subject", "Service", "Hours", "Accepted", "Completed", "Currency", "Amount", "Platform fee", "Net"]].concat(done.map(function (x) {
            return [x.ref, x.invoice_no, x.company, x.company_country, x.title, x.service_title, x.hours || "", (x.accepted_at || "").slice(0, 10), (x.released_at || "").slice(0, 10), x.currency, (x.amount / 100).toFixed(2), (x.fee / 100).toFixed(2), (x.payout / 100).toFixed(2)];
          }));
          var csv = rows.map(function (r) { return r.map(function (v) { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(","); }).join("\r\n");
          var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = "confeine-consultations.csv"; a.click();
        }
      };
    }
    load();
  };

  function listHtml(list) {
    return '<ul class="cx-list">' + list.map(function (c) {
      var who = c.side === "expert" ? c.company + (c.client ? " · " + c.client.name : "") : (c.expert ? c.expert.name : "");
      return '<li><a href="#/consults/' + c.id + '"><span class="cx-list-main"><b>' + esc(c.title) + "</b><small>" + esc(who + " · " + c.service_title + " · " + day(c.created_at)) + "</small></span>" +
        '<span class="cx-list-amt">' + esc(c.amount != null ? money(c.amount, c.currency) : L("待报价", "To quote")) + "</span>" + badge(c.status) + "</a></li>";
    }).join("") + "</ul>";
  }

  /* ================================================================ #/consults and #/consults/<id> */
  CN.views.consults = function (view, query, arg) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/consults" + (arg ? "/" + arg : "")); return; }
    boot(view);
    if (!arg) {
      CN.api("GET", "/api/consults").then(function (j) {
        view.innerHTML = '<div class="wrap page"><div class="page-head"><p class="eyebrow">' + esc(L("专家咨询", "EXPERT CONSULTATIONS")) + "</p><h1>" + esc(L("我预约的咨询", "Consultations I have booked")) + "</h1>" +
          '<p class="muted">' + esc(L("付款由平台托管，咨询完成并经您确认后才会放款给专家。", "Payments are held by Confeine and released to the expert only after the consultation is completed.")) + "</p></div>" +
          '<section class="panel">' + (j.client.length ? listHtml(j.client) : '<p class="muted">' + esc(L("您还没有预约过咨询。可在学者主页或其分享的预约链接中提交申请。", "You have not booked a consultation yet. Requests can be sent from a scholar's profile or their booking link.")) + "</p>") + "</section>" +
          (j.expert.length ? '<p class="small"><a href="#/consulting">' + esc(L("我作为专家收到的咨询 →", "Consultations I provide as an expert →")) + "</a></p>" : "") + "</div>";
      }).catch(function (e) { failed(view, e); });
      return;
    }
    var id = +arg;
    function load(sync) {
      (sync ? CN.api("POST", "/api/consults/" + id + "/sync") : CN.api("GET", "/api/consults/" + id)).then(function (j) {
        if (sync) return CN.api("GET", "/api/consults/" + id).then(draw);
        draw(j);
      }).catch(function (e) { failed(view, e); });
    }
    function draw(j) {
      var c = j.consult, cfg = j.config;
      if (query.get("doc")) return docView(view, c, query.get("doc"));
      var exp = c.side === "expert", flow = ["requested", "awaiting_payment", "funded", "delivered", "released"], at = flow.indexOf(c.status);
      var labels = [L("提交申请", "Requested"), L("专家接受", "Accepted"), L("付款托管", "Payment secured"), L("专家完成", "Delivered"), L("放款", "Released")];
      var stepper = at >= 0 || c.status === "disputed" ? '<ol class="cx-flow">' + labels.map(function (t, i) { var on = c.status === "disputed" ? i < 3 : i <= at; return '<li class="' + (on ? "done" : "") + (i === at ? " now" : "") + '">' + esc(t) + "</li>"; }).join("") + "</ol>" : "";
      var f = c.amount != null ? fee(cfg, c.amount, c.currency) : null;
      var amounts = '<dl class="cx-dl">' +
        "<div><dt>" + esc(L("服务", "Service")) + "</dt><dd>" + esc(c.service_title + (c.hours ? L("，" + c.hours + " 小时", ", " + c.hours + " hour" + (c.hours > 1 ? "s" : "")) : "")) + "</dd></div>" +
        "<div><dt>" + esc(exp ? L("客户", "Client") : L("专家", "Expert")) + "</dt><dd>" + (exp ? esc(c.company + (c.client ? " · " + c.client.name : "")) : '<a href="#/expert/' + esc(c.expert_slug) + '">' + esc(c.expert.name) + "</a>") + "</dd></div>" +
        "<div><dt>" + esc(L("金额", "Amount")) + "</dt><dd>" + esc(c.amount != null ? money(c.amount, c.currency) : L("待专家报价", "Awaiting the expert's quote")) + "</dd></div>" +
        (exp && f ? "<div><dt>" + esc(L("服务费 / 您收到", "Fee / you receive")) + "</dt><dd>" + esc(money(c.fee != null ? c.fee : f.fee, c.currency) + " (" + pct(f.rate) + ") / " + money(c.payout != null ? c.payout : f.payout, c.currency)) + "</dd></div>" : "") +
        (c.budget ? "<div><dt>" + esc(L("客户预算", "Client's budget")) + "</dt><dd>" + esc(c.budget) + "</dd></div>" : "") +
        (c.preferred_times ? "<div><dt>" + esc(L("希望的时间", "Preferred timing")) + "</dt><dd>" + esc(c.preferred_times) + "</dd></div>" : "") +
        (c.schedule_note ? "<div><dt>" + esc(L("安排", "Schedule")) + "</dt><dd>" + esc(c.schedule_note) + "</dd></div>" : "") +
        (c.invoice_no ? "<div><dt>" + esc(L("发票编号", "Invoice")) + "</dt><dd>" + esc(c.invoice_no) + "</dd></div>" : "") +
        (exp && c.payout_status ? "<div><dt>" + esc(L("放款", "Payout")) + "</dt><dd>" + esc(c.payout_status === "paid" ? L("已转出 " + day(c.paid_out_at), "Sent " + day(c.paid_out_at)) : L("处理中", "Processing")) + "</dd></div>" : "") + "</dl>";
      var act = "", note = "";
      if (exp && c.status === "requested") {
        act = '<form class="cx-accept form-grid" id="cx-accept"><label class="f"><span>' + esc(c.kind === "quote" ? L("报价金额", "Quoted amount") : L("金额（可调整）", "Amount (you may adjust it)")) + '</span><div class="cx-price"><em>' + esc(c.currency) + '</em><input name="amount" inputmode="decimal" value="' + (c.amount != null ? c.amount / 100 : "") + '"' + (c.kind === "quote" ? " required" : "") + "></div><small id=\"cx-acc-net\"></small></label>" +
          '<label class="f"><span>' + esc(L("时间安排（选填）", "Schedule (optional)")) + '</span><input name="schedule" maxlength="300" placeholder="' + esc(L("例：12 月 10 日 15:00 视频会议", "e.g. Video call, 10 December at 15:00")) + '"></label>' +
          '<label class="f wide"><span>' + esc(L("给客户的回复（选填）", "Reply to the client (optional)")) + '</span><textarea name="note" rows="3" maxlength="1500"></textarea></label>' +
          '<div class="row-actions wide"><button class="btn sun">' + esc(L("接受并发送报价", "Accept and send the price")) + '</button><button type="button" class="btn ghost" id="cx-decline">' + esc(L("婉拒", "Decline")) + "</button></div></form>";
      } else if (!exp && c.status === "awaiting_payment") {
        act = '<div class="cx-pay"><div><b>' + esc(L("请付款以确认预约：", "Pay to confirm the booking: ") + money(c.amount, c.currency)) + "</b><p class=\"muted small\">" + esc(L("款项由平台托管，咨询完成后才放给专家。", "Your payment is held by Confeine and released to the expert only after the consultation.")) + "</p></div>" +
          '<button type="button" class="btn sun" id="cx-pay">' + esc(cfg.online ? L("在线付款", "Pay securely") : L("获取付款信息", "Get payment details")) + '</button><button type="button" class="linkbtn small muted" id="cx-cancel">' + esc(L("撤回申请", "Withdraw")) + "</button></div>";
        if (c.provider === "manual") note = '<p class="notice-line">' + esc(L("在线支付尚未开通。我们已收到您的付款请求，将在 1 个工作日内把银行转账发票发送到您的账单邮箱；到账后自动通知专家开始。", "Online payment is not yet available. We have your request and will email a bank-transfer invoice to your billing address within one working day; the expert is notified as soon as it is received.")) + "</p>";
      } else if (exp && c.status === "awaiting_payment") {
        note = '<p class="muted small">' + esc(L("等待客户付款。付款到账后会通知您开始咨询。", "Waiting for the client's payment. You will be told when it is secured.")) + '</p><button type="button" class="linkbtn small muted" id="cx-cancel">' + esc(L("取消", "Cancel")) + "</button>";
      } else if (!exp && c.status === "requested") {
        note = '<p class="muted small">' + esc(L("等待专家回复。专家接受后您才需要付款。", "Waiting for the expert's reply. You pay only after they accept.")) + '</p><button type="button" class="linkbtn small muted" id="cx-cancel">' + esc(L("撤回申请", "Withdraw")) + "</button>";
      } else if (exp && c.status === "funded") {
        act = '<form class="form-grid" id="cx-deliver"><p class="wide cx-ok">' + esc(L("款项已托管，可以开始咨询。完成后请标记完成。", "Payment is secured. You can proceed, and mark the consultation complete when done.")) + "</p>" +
          '<label class="f wide"><span>' + esc(L("完成说明（选填）", "Completion note (optional)")) + '</span><textarea name="note" rows="3" maxlength="2000" placeholder="' + esc(L("例：已完成 2 小时通话并发送书面意见", "e.g. Two-hour call held; written summary sent")) + '"></textarea></label>' +
          '<div class="row-actions wide"><button class="btn sun">' + esc(L("标记为已完成", "Mark as completed")) + '</button><button type="button" class="linkbtn small muted" id="cx-cancel">' + esc(L("无法履行，取消并退款", "Cannot proceed: cancel and refund")) + "</button></div></form>";
      } else if (!exp && c.status === "funded") {
        note = '<p class="cx-ok">' + esc(L("款项已托管。专家完成后会通知您确认。", "Your payment is secured. The expert will let you know when the consultation is complete.")) + '</p><button type="button" class="linkbtn small muted" id="cx-dispute">' + esc(L("报告问题", "Report a problem")) + "</button>";
      } else if (!exp && c.status === "delivered") {
        act = '<div class="cx-pay"><div><b>' + esc(L("专家已标记完成", "The expert has marked this complete")) + "</b><p class=\"muted small\">" + esc((c.delivery_note ? c.delivery_note + " · " : "") + L("请在 " + day(c.release_due_at) + " 前确认或报告问题，届时将自动放款。", "Please confirm or report a problem before " + day(c.release_due_at) + ", when payment is released automatically.")) + "</p></div>" +
          '<button type="button" class="btn sun" id="cx-confirm">' + esc(L("确认完成并放款", "Confirm and release payment")) + '</button><button type="button" class="btn ghost" id="cx-dispute">' + esc(L("报告问题", "Report a problem")) + "</button></div>";
      } else if (exp && c.status === "delivered") {
        note = '<p class="muted small">' + esc(L("等待客户确认；如无异议，将于 " + day(c.release_due_at) + " 自动放款。", "Waiting for the client to confirm; payment is released automatically on " + day(c.release_due_at) + " unless they report a problem.")) + "</p>";
      } else if (c.status === "disputed") {
        note = '<p class="notice-line">' + esc(L("客户提出了问题，平台正在审核，审核期间款项暂不发放。我们会联系双方。", "The client has reported a problem. Confeine is reviewing it and will contact you both; payment is on hold meanwhile.")) + "</p>" + (c.dispute_note ? '<p class="small">' + esc(c.dispute_note) + "</p>" : "");
      } else if (["declined", "cancelled", "refunded"].indexOf(c.status) >= 0 && c.close_reason) note = '<p class="muted small">' + esc(c.close_reason) + "</p>";
      var docs = (!exp && c.invoice_no ? '<a class="btn small ghost" href="#/consults/' + c.id + '?doc=invoice">' + esc(L("付款收据 / 发票", "Receipt and invoice")) + "</a>" : "") +
        (exp && c.status === "released" ? '<a class="btn small ghost" href="#/consults/' + c.id + '?doc=record">' + esc(L("咨询记录单（学校申报用）", "Consultation record (for your university)")) + "</a>" : "") +
        (c.room ? '<a class="btn small ghost" href="#/messages/' + encodeURIComponent(c.room) + '">' + esc(L("消息", "Messages")) + "</a>" : "");
      view.innerHTML = '<div class="wrap page cx-detail"><p class="small"><a href="' + (exp ? "#/consulting" : "#/consults") + '">← ' + esc(exp ? L("我的咨询服务", "My consultation service") : L("我预约的咨询", "My bookings")) + "</a></p>" +
        '<div class="page-head cx-detail-head"><div><p class="eyebrow">' + esc(c.ref) + "</p><h1>" + esc(c.title) + "</h1></div>" + badge(c.status) + "</div>" + stepper +
        '<div class="cx-detail-grid"><section class="panel"><h2>' + esc(L("需求说明", "Request")) + '</h2><div class="cx-prose">' + paras(c.brief) + "</div>" + (c.expert_note ? '<h2>' + esc(L("专家回复", "Expert's reply")) + '</h2><div class="cx-prose">' + paras(c.expert_note) + "</div>" : "") + "</section>" +
        '<aside class="panel">' + amounts + '<div class="row-actions">' + docs + "</div></aside></div>" + (act || note ? '<section class="panel cx-act">' + act + note + "</section>" : "") + "</div>";
      var acc = $("#cx-accept");
      if (acc) {
        var net = function () { var n = Math.round(parseFloat(String(acc.amount.value).replace(/[, ]/g, "")) * 100); var r = n > 0 ? fee(cfg, n, c.currency) : null; $("#cx-acc-net").textContent = r ? L("服务费 " + pct(r.rate) + "，您收到 " + money(r.payout, c.currency), "Fee " + pct(r.rate) + " · you receive " + money(r.payout, c.currency)) : ""; };
        acc.amount.addEventListener("input", net); net();
        acc.addEventListener("submit", function (e) { e.preventDefault(); post("accept", { amount: acc.amount.value.replace(/[, ]/g, ""), schedule: acc.schedule.value, note: acc.note.value }); });
      }
      var dl = $("#cx-deliver");
      if (dl) dl.addEventListener("submit", function (e) { e.preventDefault(); post("deliver", { note: dl.note.value }); });
      view.onclick = function (e) {
        if (e.target.closest("#cx-decline")) { var r = prompt(L("婉拒原因（选填，会告知客户）", "Reason (optional, shared with the client)")); if (r !== null) post("decline", { reason: r }); return; }
        if (e.target.closest("#cx-cancel")) { var r2 = prompt(L("取消原因（选填）", "Reason (optional)")); if (r2 !== null) post("cancel", { reason: r2 }); return; }
        if (e.target.closest("#cx-confirm")) { post("confirm", {}); return; }
        if (e.target.closest("#cx-dispute")) { var r3 = prompt(L("请说明问题（平台会联系双方）", "Please describe the problem (Confeine will contact you both)")); if (r3) post("dispute", { reason: r3 }); return; }
        if (e.target.closest("#cx-pay")) {
          CN.api("POST", "/api/consults/" + id + "/pay").then(function (r) { if (r.url) location.href = r.url; else draw({ consult: r.consult, config: cfg }); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        }
      };
    }
    function post(what, body) {
      CN.api("POST", "/api/consults/" + id + "/" + what, body).then(function (j) { CN.toast(L("已更新", "Updated")); draw({ consult: j.consult, config: CFG || {} }); load(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    }
    config().then(function () { load(!!query.get("paid")); });
  };

  // Printable documents: the client's receipt and invoice, and the expert's record for university reporting.
  function docView(view, c, kind) {
    var rec = kind === "record";
    var rows = [[L("编号", "Reference"), c.ref], [L("发票编号", "Invoice number"), c.invoice_no || "—"], [L("服务", "Service"), c.service_title + (c.hours ? " (" + c.hours + " h)" : "")], [L("内容", "Subject"), c.title],
      [L("专家", "Expert"), c.expert.name + (c.expert.institution ? ", " + c.expert.institution : "")], [L("客户", "Client"), c.company + (c.company_country ? " (" + c.company_country + ")" : "")],
      [L("接受日期", "Accepted"), day(c.accepted_at)], [L("付款日期", "Paid"), day(c.funded_at)], [L("完成日期", "Completed"), day(c.released_at || c.delivered_at)]];
    if (!rec) rows.push([L("开票地址", "Billing address"), c.billing_address || "—"], [L("税号", "Tax number"), c.tax_id || "—"]);
    var amount = rec ? [[L("咨询金额", "Consultation amount"), money(c.amount, c.currency)], [L("平台服务费", "Platform fee"), money(c.fee, c.currency)], [L("专家实收", "Net to expert"), money(c.payout, c.currency)]]
      : [[L("咨询费", "Consultation fee"), money(c.amount, c.currency)], [L("已付金额", "Amount paid"), money(c.amount, c.currency)]];
    view.innerHTML = '<div class="wrap page"><div class="row-actions no-print"><a class="btn small ghost" href="#/consults/' + c.id + '">← ' + esc(L("返回", "Back")) + '</a><button class="btn small" id="cx-print">' + esc(L("打印或存为 PDF", "Print or save as PDF")) + "</button></div>" +
      '<article class="cx-doc"><header><b class="cx-doc-brand">Confeine</b><div><h1>' + esc(rec ? L("咨询服务记录", "Consultation record") : L("付款收据", "Payment receipt")) + "</h1><p class=\"muted small\">" + esc(L("出具日期 ", "Issued ") + day(new Date().toISOString())) + "</p></div></header>" +
      '<table class="cx-doc-table">' + rows.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("") + "</table>" +
      '<table class="cx-doc-table amounts">' + amount.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("") + "</table>" +
      '<p class="small muted">' + esc(rec ? L("本记录由 Confeine 根据平台交易生成，供专家向所在单位申报校外咨询工作之用。咨询为专家个人提供，不代表其所在单位。", "Generated by Confeine from the platform transaction, for the expert's declaration of outside consultancy to their institution. The consultation was provided by the expert personally and not on behalf of their institution.")
        : L("款项由 Confeine 代收并托管，咨询完成后支付给专家。[公司名称、地址、注册号与税务信息待公司注册后补全。]", "Payment collected and held by Confeine and paid to the expert on completion. [Company name, address, registration and tax details to be completed once the company is registered.]")) + "</p></article></div>";
    view.querySelector("#cx-print").addEventListener("click", function () { window.print(); });
  }

  // On a scholar's profile: "Book a consultation" when they accept bookings.
  CN.consultButton = function (box, userId) {
    if (!box) return;
    CN.api("GET", "/api/users/" + userId + "/expert").then(function (j) {
      if (!j.expert) return;
      box.insertAdjacentHTML("afterbegin", '<a class="btn sun" href="#/expert/' + esc(j.expert.slug) + '">' + esc(L("预约咨询", "Book a consultation")) + "</a>");
    }).catch(function () { /* optional */ });
  };
})();
