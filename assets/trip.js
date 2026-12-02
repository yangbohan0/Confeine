/* Confeine: "Plan your trip" on a conference page.
 * Three tabs: entry (visa pointers, a timeline, an invitation-letter request email), a budget estimate
 * the scholar can edit (with a map of where the venue is once the departure country is known), and where to stay
 * (a rough hotel price range near the venue and hotel search links). Data comes from /api/conferences/<id>/trip;
 * everything is an estimate and says so.
 * Confeine never issues invitation letters, and the passport number typed into the letter form stays in the browser. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;
  var $ = function (s, r) { return (r || document).querySelector(s); };

  var regionNames = null;
  function regionName(cc) {
    if (!cc) return "";
    if (CN.countryName(cc)) return CN.countryName(cc);
    try {
      regionNames = regionNames || new Intl.DisplayNames([CN.lang === "zh" ? "zh-Hans" : "en"], { type: "region" });
      return regionNames.of(cc) || cc;
    } catch (e) { return cc; }
  }
  function dayText(d) {
    if (!d) return "";
    var p = d.split("-"), m = +p[1], day = +p[2];
    return CN.intl ? CN.dateStr(new Date(+p[0], m - 1, day), "ymd") : CN.lang === "zh" ? p[0] + "年" + m + "月" + day + "日" : CN.MON[m - 1] + " " + day + ", " + p[0];
  }
  function shortDay(d) {
    var p = d.split("-"), m = +p[1], day = +p[2];
    return CN.intl ? CN.dateStr(new Date(2000, m - 1, day), "md") : CN.lang === "zh" ? m + "月" + day + "日" : CN.MON[m - 1] + " " + day;
  }
  // The trip to-do list, in order (also used by the app's Today screen).
  function tripSteps(conf, v) {
    function offset(days) { return new Date(Date.parse(conf.start + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10); }
    var needVisa = v.kind === "check" || v.kind === "unknown";
    return [
      needVisa && { k: "letter", t: L("向主办方申请邀请函", "Request an invitation letter from the organizers"), by: v.letterBy },
      needVisa && { k: "visa", t: L("递交签证申请", "Submit the visa application"), by: v.applyBy },
      { k: "register", t: L("完成会议注册（注意早鸟截止日期）", "Register for the conference (note the early-bird deadline)"), by: null },
      { k: "flight", t: L("订机票", "Book flights"), by: offset(-56) },
      { k: "hotel", t: L("预订住宿", "Book accommodation"), by: offset(-42) },
      { k: "insurance", t: L("购买旅行保险", "Purchase travel insurance"), by: offset(-14) },
    ].filter(Boolean);
  }
  CN.tripSteps = tripSteps;
  function daysFrom(d) { return Math.round((Date.parse(d + "T00:00:00Z") - CN.nowMs) / 864e5); }
  var SYMBOL = { USD: "US$", EUR: "€", GBP: "£", JPY: "¥", CNY: "CN¥", HKD: "HK$", TWD: "NT$", KRW: "₩", SGD: "S$", MYR: "RM", INR: "₹", AUD: "A$", NZD: "NZ$", CAD: "C$", BRL: "R$", THB: "฿", PHP: "₱", VND: "₫" };
  function money(n, cur) {
    if (n === null || n === undefined || isNaN(n)) return "—";
        var s = Math.round(n).toLocaleString(CN.lang === "zh" ? "zh-CN" : "en-US", { maximumFractionDigits: 0 });
    return (SYMBOL[cur] || cur + " ") + s;
  }
  function round(n, cur) {
    var step = ["JPY", "KRW", "IDR", "VND"].indexOf(cur) >= 0 ? 1000 : ["INR", "THB", "PHP", "TWD", "CZK", "TRY", "MXN", "ZAR"].indexOf(cur) >= 0 ? 50 : 5;
    return Math.round(n / step) * step;
  }

  CN.tripPanel = function (root, conf) {
    var id = conf.id, data = null, tab = "entry", plan = {}, saveTimer = null;
    var store = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
    tab = store("confeine.tripTab") || "entry";
    if (["entry", "budget", "stay"].indexOf(tab) < 0) tab = "entry";

    root.innerHTML =
      '<div class="panel-head"><div><h2>' + esc(L("出行准备", "Travel planning")) + '</h2><p class="muted small trip-sub">' +
      esc(L("出发前一并办理签证、预算与住宿事宜。", "Visa, budget and accommodation, all arranged before departure.")) + "</p></div>" +
      '<div class="trip-tabs" role="tablist">' +
      [["entry", L("签证与邀请函", "Visa and invitation letter")], ["budget", L("预算", "Budget")], ["stay", L("住宿", "Accommodation")]].map(function (t) {
        return '<button type="button" role="tab" data-trip-tab="' + t[0] + '">' + esc(t[1]) + "</button>";
      }).join("") + "</div></div>" +
      '<div class="trip-body" id="trip-body"><div class="boot small"><span class="boot-sun"></span></div></div>';

    function load(params) {
      var qs = params ? "?" + Object.keys(params).map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&") : "";
      return CN.api("GET", "/api/conferences/" + encodeURIComponent(id) + "/trip" + qs).then(function (j) {
        data = j;
        plan = Object.assign({}, j.plan || {});
        if (!plan.passport && j.passport) plan.passport = j.passport;
        render();
      }).catch(function (e) { $("#trip-body", root).innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    function save() {
      if (!CN.me) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        CN.api("PUT", "/api/conferences/" + encodeURIComponent(id) + "/trip", plan).then(function () {
          var s = $(".trip-saved", root); if (s) { s.textContent = L("已保存", "Saved"); s.classList.add("on"); setTimeout(function () { s.classList.remove("on"); }, 1400); }
        }).catch(function () {});
      }, 500);
    }
    function render() {
      root.querySelectorAll("[data-trip-tab]").forEach(function (b) { b.classList.toggle("on", b.dataset.tripTab === tab); b.setAttribute("aria-selected", b.dataset.tripTab === tab); });
      var body = $("#trip-body", root);
      if (tab === "entry") body.innerHTML = entryHtml();
      else if (tab === "budget") body.innerHTML = budgetHtml();
      else body.innerHTML = stayHtml();
    }

    /* ---------- entry: visa + timeline + letter ---------- */
    function passportSelect() {
      var list = data.passports.slice().sort(function (a, b) { return regionName(a).localeCompare(regionName(b), CN.lang === "zh" ? "zh" : "en"); });
      return '<select id="trip-passport"><option value="">' + esc(L("请选择护照签发国…", "Select your passport country…")) + "</option>" +
        list.map(function (c) { return '<option value="' + c + '"' + (plan.passport === c ? " selected" : "") + ">" + esc(regionName(c)) + "</option>"; }).join("") + "</select>";
    }
    function ext(url, text) { return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + " ↗</a>" : ""; }
    function entryHtml() {
      var v = data.visa, host = regionName(v.host), status;
      if (v.kind === "domestic") status = '<div class="visa-status ok"><b>' + esc(L("国内出行，无需签证", "Domestic travel: no visa required")) + "</b><span>" + esc(L("请携带有效身份证件。", "Please bring valid identification.")) + "</span></div>";
      else if (v.kind === "free_movement") status = '<div class="visa-status ok"><b>' + esc(L("欧盟/欧洲经济区/瑞士公民享有自由流动权，无需签证", "EU/EEA/Swiss free movement: no visa required")) + "</b><span>" + esc(L("请携带护照或身份证。", "Please bring your passport or national identity card.")) + "</span></div>";
      else if (v.kind === "unknown") status = '<div class="visa-status"><b>' + esc(L("请选择护照签发国，查看前往{host}的入境要求", "Select your passport to see the entry requirements for {host}", { host: host })) + "</b></div>";
      else status = '<div class="visa-status check"><b>' + esc(L("请前往官方网站确认是否需要签证", "Please check the official website to confirm whether a visa is required")) + "</b><span>" +
        esc(L("去{host}的入境要求因国籍而异，规则也常变，请以官方信息为准。下面是官方入口。", "Entry rules depend on your nationality and change often, so rely on the official sources below.", { host: host })) + "</span></div>";

      var facts = [];
      if (v.official) facts.push(ext(v.official, L("{host}官方签证信息", "{host} official visa information", { host: host })));
      if (v.schengen) facts.push('<span>' + esc(L("{host}属于申根区：一份申根签证可去所有申根国家，向主要停留国（这里是{host}）申请。", "{host} is in the Schengen Area: one Schengen visa covers all member states; apply to {host} as your main destination.", { host: host })) + " " + ext(v.schengenUrl, L("申根签证规则", "Schengen visa rules")) + "</span>");
      if (v.schengen && v.kind === "check") facts.push('<span>' + esc(L("免签旅客亦请留意欧盟正在实施的 ETIAS 电子旅行许可。", "Visa-exempt travellers should note the ETIAS travel authorisation being introduced by the EU.")) + " " + ext(v.etias, "ETIAS") + "</span>");
      if (v.eta && v.kind === "check") facts.push('<span>' + esc(L("免签国家的旅客通常仍需提前在网上申请 {name} 电子旅行许可。", "Visa-exempt travellers usually still need an {name} online before flying.", { name: v.eta.name })) + " " + ext(v.eta.url, v.eta.name) + "</span>");
      if (v.arrival && v.kind !== "domestic") facts.push('<span>' + esc(L("入境前需在网上填写 {name}（电子入境卡）。", "Fill in the {name} (digital arrival card) shortly before arriving.", { name: v.arrival.name })) + " " + ext(v.arrival.url, v.arrival.name) + "</span>");
      if (v.waitTimes && v.kind === "check") facts.push('<span>' + esc(L("美国签证面谈可能需要排队数月，建议尽早预约。", "US visa interview waiting times can extend to several months; early booking is recommended.")) + " " + ext(v.waitTimes, L("各使领馆排期", "Waiting times by embassy")) + "</span>");
      if (v.conferenceVisa && v.kind === "check") facts.push('<span>' + esc(L("赴印度参加国际会议通常需办理会议签证（e-Conference visa），并需主办方提供政府批文。", "International conferences in India usually require an e-Conference visa supported by the organizer's government clearance.")) + "</span>");
      if (v.policy && v.kind === "check") facts.push(ext(v.policy, L("各国护照免签一览（维基百科，仅供参考）", "Visa policy by nationality (Wikipedia, for reference)")));

      var needVisa = v.kind === "check" || v.kind === "unknown", steps = tripSteps(conf, v);
      var checks = plan.checks || {};
      var timeline = '<ol class="trip-steps">' + steps.map(function (s) {
        var left = s.by ? daysFrom(s.by) : null, late = left !== null && left < 0 && !checks[s.k];
        return '<li class="' + (checks[s.k] ? "done" : late ? "late" : "") + '"><label><input type="checkbox" data-check="' + s.k + '"' + (checks[s.k] ? " checked" : "") + (CN.me ? "" : " disabled") + "><span>" + esc(s.t) + "</span></label>" +
          '<small>' + (s.by ? esc(late ? L("建议 {shortDay} 前，已经晚了，尽快", "Aim for {shortDay}: overdue, do it now", { shortDay: shortDay(s.by) }) : L("{shortDay} 前", "by {shortDay}", { shortDay: shortDay(s.by) })) : esc(L("请参阅官网", "see the official website"))) + "</small></li>";
      }).join("") + "</ol>";

      return '<div class="trip-entry"><div class="trip-col">' +
        '<label class="f"><span>' + esc(L("我的护照", "My passport")) + "</span>" + passportSelect() + "</label>" + status +
        (facts.length ? '<ul class="visa-facts">' + facts.map(function (f) { return "<li>" + f + "</li>"; }).join("") + "</ul>" : "") +
        "</div>" +
        '<div class="trip-col"><h3 class="trip-h">' + esc(L("我的出行时间线", "My travel timeline")) + (CN.me ? ' <span class="trip-saved"></span>' : "") + "</h3>" + timeline +
        (CN.me ? "" : '<p class="muted small">' + esc(L("登录后可勾选并保存进度。", "Sign in to track and save your progress.")) + "</p>") + "</div></div>" +
        (needVisa ? letterHtml() : "") +
        '<p class="trip-fine">' + esc(L("签证信息仅供参考，请以目的地政府官网为准。", "Visa information is provided for guidance only. Please refer to the destination government's official website.")) + "</p>";
    }

    function letterHtml() {
      var me = CN.me || {};
      return '<details class="letter"><summary><span><b>' + esc(L("需要邀请函？我们可协助草拟申请邮件", "Need an invitation letter? We can draft the request email")) + "</b><small>" +
        esc(L("邀请函仅能由会议主办方出具，Confeine 无法代为开具。多数会议需先完成注册，再通过注册系统或签证联系人申请。", "Invitation letters can only be issued by the organizers; Confeine cannot issue them. Most conferences provide one after registration, through the registration system or a visa contact.")) + "</small></span></summary>" +
        '<form class="letter-form" id="letter-form">' +
        field("name", L("护照上的姓名", "Full name as on passport"), me.name || "", "wide") +
        field("nationality", L("国籍", "Nationality"), regionName(plan.passport) || "") +
        field("passport_no", L("护照号码（选填）", "Passport number (optional)"), "", "", L("仅保存在您的浏览器中，不会发送至 Confeine", "Stored only in your browser and never sent to Confeine")) +
        field("dob", L("出生日期（选填）", "Date of birth (optional)"), "", "", "", "date") +
        field("affiliation", L("单位", "Affiliation"), me.institution || "") +
        field("position", L("职位", "Position"), me.title || "") +
        '<label class="f"><span>' + esc(L("参会身份", "Role")) + '</span><select name="role">' +
        [["author", L("论文作者（报告）", "Presenting author")], ["speaker", L("受邀报告人", "Invited speaker")], ["attendee", L("参会者", "Attendee")]].map(function (r) { return '<option value="' + r[0] + '">' + esc(r[1]) + "</option>"; }).join("") + "</select></label>" +
        field("paper", L("论文标题或编号（选填）", "Paper title or ID (optional)"), "", "wide") +
        field("registration", L("注册编号（选填）", "Registration number (optional)"), "") +
        field("consulate", L("递签使领馆（选填）", "Embassy or consulate (optional)"), "") +
        '<div class="row-actions wide"><button class="btn" type="submit">' + esc(L("生成邮件", "Generate email")) + "</button></div></form>" +
        '<div class="letter-out" id="letter-out" hidden><textarea id="letter-text" rows="14" spellcheck="false"></textarea><div class="row-actions">' +
        '<button class="btn small" type="button" id="letter-copy">' + esc(L("复制", "Copy")) + '</button><a class="btn ghost small" id="letter-mail" href="#">' + esc(L("在邮件客户端中打开", "Open in email client")) + "</a>" +
        (data.conf.link ? '<a class="btn ghost small" href="' + esc(CN.safeUrl(data.conf.link)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("在官网查找联系人 ↗", "Find the contact on the official website ↗")) + "</a>" : "") +
        "</div></div></details>";
    }
    function field(name, label, value, cls, hint, type) {
      return '<label class="f' + (cls ? " " + cls : "") + '"><span>' + esc(label) + '</span><input name="' + name + '" type="' + (type || "text") + '" maxlength="200" value="' + esc(value) + '">' +
        (hint ? "<small>" + esc(hint) + "</small>" : "") + "</label>";
    }
    function letterText(f) {
      var c = data.conf, title = (conf.acronym ? conf.acronym + " " + conf.year : "") + (conf.name ? " (" + conf.name + ")" : "");
      var role = { author: "as a presenting author", speaker: "as an invited speaker", attendee: "as a participant" }[f.role];
      var lines = [
        "Dear " + (conf.acronym || "Conference") + " Organizing Committee,", "",
        "I am writing to request an official letter of invitation to " + title + ", to be held in " + (c.placeText || c.city) + " from " + dayText(c.start) + " to " + dayText(c.end) + ". " +
        "I plan to attend " + role + " and need the letter to support my visa application" + (f.consulate ? " at the " + f.consulate : "") + ".", "",
        "My details are as follows:",
        "  Full name (as on passport): " + f.name,
        f.nationality ? "  Nationality: " + f.nationality : null,
        f.passport_no ? "  Passport number: " + f.passport_no : null,
        f.dob ? "  Date of birth: " + dayText(f.dob) : null,
        f.affiliation ? "  Affiliation: " + f.affiliation : null,
        f.position ? "  Position: " + f.position : null,
        f.paper ? "  Paper: " + f.paper : null,
        f.registration ? "  Registration number: " + f.registration : null,
        "  Intended stay: " + dayText(data.links.checkIn) + " to " + dayText(data.links.checkOut), "",
        "I understand the letter is for visa purposes only and does not imply financial support. Please let me know if you need any further documents.", "",
        "Thank you very much for your help.", "",
        "Kind regards,", f.name, [f.position, f.affiliation].filter(Boolean).join(", "),
      ];
      return lines.filter(function (x) { return typeof x === "string"; }).join("\n");
    }

    /* ---------- budget ---------- */
    function rate(cur) { return data.rates[cur] || 1; }
    function amounts() {
      // Saved amounts are in the saved currency; defaults come in USD.
      var cur = plan.currency || data.currency, r = rate(cur), u = data.budget.usd, a = plan.amounts || {};
      var pick = function (k) { return a[k] !== undefined ? a[k] : u[k] === null ? null : round(u[k] * r, cur); };
      var f = data.budget.fees;
      // A published rate in the currency shown is used exactly as published.
      if (a.registration === undefined && f && f.currency === cur) a = Object.assign({}, a, { registration: f.items[data.budget.fee].amount });
      return { cur: cur, registration: pick("registration"), flight: pick("flight"), hotel: pick("hotel"), daily: pick("daily"), visa: pick("visa"), other: pick("other"),
        nights: plan.nights !== undefined ? plan.nights : data.budget.nights, days: plan.days !== undefined ? plan.days : data.budget.days };
    }
    function total(a) {
      var hotel = (a.hotel || 0) * (a.nights || 0);
      return { hotel: hotel, meals: (a.daily || 0) * (a.days || 0), sum: (a.registration || 0) + (a.flight || 0) + hotel + (a.daily || 0) * (a.days || 0) + (a.visa || 0) + (a.other || 0) };
    }
    function feeLabel(x) { return CN.lang === "zh" && x.label_zh ? x.label_zh : x.label; }
    // Registration: the organizers' published rates to choose from, or a blank field and a pointer to their page.
    function regRow(a, b, cur) {
      var f = b.fees, page = data.conf.reg_link || data.conf.link;
      var link = page ? '<a class="b-link" href="' + esc(CN.safeUrl(page)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("查看注册页面 ↗", "View registration page ↗")) + "</a>" : "";
      if (!f) return row("registration", L("注册费", "Registration fee"),
        L("主办方尚未在 Confeine 公布注册费，请参阅会议注册页面后填写。", "The organizers' rates are not yet listed on Confeine. Please refer to the registration page and enter the amount."), link, "—");
      var student = f.items.some(function (x) { return x.tags.indexOf("student") >= 0; });
      var sel = '<label class="b-fee"><span class="sr-only">' + esc(L("注册类别", "Registration category")) + '</span><select id="trip-fee">' + f.items.map(function (x, i) {
        return '<option value="' + i + '"' + (i === b.fee ? " selected" : "") + ">" + esc(feeLabel(x) + " · " + money(x.amount, f.currency)) + "</option>";
      }).join("") + "</select></label>";
      var src = L("按主办方公布的标准", "Rates published by the organizers") + (f.checked ? L("（{dayText}核对）", " (checked {dayText})", { dayText: dayText(f.checked) }) : "");
      return row("registration", L("注册费", "Registration fee"), src, sel +
        (student ? '<label class="b-toggle"><input type="checkbox" id="trip-student"' + (b.student ? " checked" : "") + "> " + esc(L("学生价", "Student rate")) + "</label>" : ""));
    }
    function row(k, label, hint, extra, placeholder) {
      var a = amounts(), cur = a.cur;
      return '<div class="b-row' + (k === "registration" ? " b-reg" : "") + '"><div class="b-label"><b>' + esc(label) + "</b><small>" + esc(hint) + "</small></div>" + (extra || "") +
        '<label class="b-input"><span>' + esc(SYMBOL[cur] || cur) + '</span><input type="number" min="0" step="any" inputmode="decimal" data-amount="' + k + '" value="' + (a[k] === null ? "" : a[k]) + '"' +
        (placeholder ? ' placeholder="' + esc(placeholder) + '"' : "") + "></label></div>";
    }
    function budgetHtml() {
      var a = amounts(), t = total(a), b = data.budget, cur = a.cur;
      var curs = Object.keys(data.rates);
      var flightHint = b.local ? L("您在会议举办城市，无需机票", "Not needed: you are based in the host city") :
        b.km === null || b.km === undefined ? L("填写出发城市后可进行估算", "Enter your departure city to see an estimate") :
        L("按约 {toLocaleString} 公里直线距离估算的经济舱往返", "Economy round trip, estimated from ~{toLocaleString} km", { toLocaleString: b.km.toLocaleString() }) + (b.basis === "country" ? L("（按两国主要城市估算）", " (between main cities)") : "");
      function count(k, v, unit) { return '<label class="b-count"><input type="number" min="0" max="60" data-count="' + k + '" value="' + v + '"><span>' + esc(unit) + "</span></label>"; }
      return '<div class="trip-budget"><div class="b-table">' +
        '<div class="b-top"><label class="f"><span>' + esc(L("出发地", "Departing from")) + '</span><input id="trip-home" maxlength="80" value="' + esc(data.home.city || "") + '" placeholder="' + esc(L("城市", "City")) + '"></label>' +
        '<label class="f"><span>' + esc(L("国家/地区", "Country")) + '</span><select id="trip-home-country"><option value="">—</option>' + CN.countryOptions(data.home.country) + "</select></label>" +
        '<label class="f"><span>' + esc(L("币种", "Currency")) + '</span><select id="trip-cur">' + curs.map(function (c) { return '<option' + (c === cur ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></label></div>" + routeHtml() +
        regRow(a, b, cur) +
        row("flight", L("机票", "Flights"), flightHint, data.links.flights && !b.local ? '<a class="b-link" href="' + esc(data.links.flights) + '" target="_blank" rel="noopener">' + esc(L("查询实时票价 ↗", "Check current fares ↗")) + "</a>" : "") +
        row("hotel", L("住宿（每晚）", "Accommodation (per night)"), b.local ? L("您在会议举办城市，默认不计住宿", "Not included: you are based in the host city") : L("会场周边中档酒店约 {range}／晚（粗略估算）", "Mid-range hotels near the venue: about {range} a night (rough estimate)", { range: hotelRange(cur) }),
          count("nights", a.nights, L("晚", "nights"))) +
        row("daily", L("餐饮及市内交通（每天）", "Meals and local transport (per day)"), b.local ? L("会议期间的餐饮及往返交通", "Meals and travel to the venue on conference days") : L("当地中等消费水平参考", "Typical local spending"), count("days", a.days, L("天", "days"))) +
        row("visa", L("签证费", "Visa fee"), L("如需签证，请按官网金额填写", "If required, enter the fee from the official website")) +
        row("other", L("其他", "Other"), L("保险、会议晚宴、海报印刷等", "Insurance, conference dinner, poster printing, etc.")) +
        "</div>" +
        '<aside class="b-sum"><span class="eyebrow">' + esc(a.registration === null ? L("预计总费用（不含注册费）", "Estimated total, excluding registration") : L("预计总费用", "Estimated total")) + '</span><b class="b-total">' + esc(money(t.sum, cur)) + "</b>" +
        '<ul><li><span>' + esc(L("注册", "Registration")) + "</span><b>" + esc(a.registration === null ? L("待填写", "Not entered") : money(a.registration, cur)) + "</b></li>" +
        (a.flight ? "<li><span>" + esc(L("机票", "Flights")) + "</span><b>" + esc(money(a.flight, cur)) + "</b></li>" : "") +
        (a.nights && a.hotel ? "<li><span>" + esc(CN.Lp(a.nights, "住宿 {n} 晚", "Accommodation, {n} night", "Accommodation, {n} nights")) + "</span><b>" + esc(money(t.hotel, cur)) + "</b></li>" : "") +
        "<li><span>" + esc(CN.Lp(a.days, "餐饮及交通 {n} 天", "Meals and transport, {n} day", "Meals and transport, {n} days")) + "</span><b>" + esc(money(t.meals, cur)) + "</b></li>" +
        (a.visa || a.other ? "<li><span>" + esc(L("签证及其他", "Visa and other")) + "</span><b>" + esc(money((a.visa || 0) + (a.other || 0), cur)) + "</b></li>" : "") + "</ul>" +
        '<p class="muted small">' + esc(L("以上均为粗略估算，可直接修改数值。", "These are rough estimates; any figure can be edited.")) + (CN.me ? ' <span class="trip-saved"></span>' : "") + "</p>" +
        (CN.me ? "" : '<p class="muted small">' + esc(L("登录后将保存您的预算。", "Sign in to save your budget.")) + "</p>") +
        '<button class="linkbtn small" type="button" id="trip-reset">' + esc(L("恢复估算值", "Restore estimates")) + "</button>" +
        '<p class="trip-fine">' + esc(L("汇率为近似值（{ratesUpdated}）。", "Exchange rates are approximate ({ratesUpdated}).", { ratesUpdated: data.ratesUpdated })) + "</p></aside></div>";
    }
    function refreshSum() {
      // Re-render the summary only, so the field being typed in keeps focus.
      var holder = document.createElement("div"); holder.innerHTML = budgetHtml();
      var fresh = $(".b-sum", holder), old = $(".b-sum", root);
      if (fresh && old) old.replaceWith(fresh);
    }

    /* ---------- where the venue is ---------- */
    // An OpenStreetMap view framing the given box, with a pin on the venue. Only the coordinates are sent.
    function osm(box, pin, title) {
      var src = "https://www.openstreetmap.org/export/embed.html?bbox=" + box.map(function (x) { return x.toFixed(3); }).join("%2C") +
        "&layer=mapnik&marker=" + pin.lat.toFixed(4) + "%2C" + pin.lon.toFixed(4);
      return '<div class="trip-map"><iframe title="' + esc(title) + '" src="' + esc(src) + '" loading="lazy" referrerpolicy="no-referrer"></iframe></div>';
    }
    function venueText() {
      var c = data.conf, p = data.place || {};
      return [p.venue_name, c.placeText || [c.city, regionName(c.country)].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
    }
    function venueSearch() {
      var c = data.conf, p = data.place || {};
      return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([p.venue_name, c.placeText || c.city].filter(Boolean).join(", "));
    }
    function venueHead(eyebrow, line) {
      var rough = data.place.venue.basis === "country";
      return '<div class="route-text"><span class="eyebrow">' + esc(eyebrow) + "</span><b>" + esc(venueText()) + "</b>" + (line ? "<span>" + esc(line) + "</span>" : "") +
        '<a class="b-link" href="' + esc(venueSearch()) + '" target="_blank" rel="noopener">' + esc(L("在 Google 地图中查看 ↗", "Open in Google Maps ↗")) + "</a>" +
        (rough ? '<small class="muted">' + esc(L("暂无会场城市坐标，地图显示的是该国主要城市，仅供参考。", "The venue city is not on our map yet, so the pin shows the country's main city. For reference only.")) + "</small>" : "") + "</div>";
    }
    // Budget tab: once the departure country is known, where the venue is and how far.
    function routeHtml() {
      var p = data.place || {}, v = p.venue, b = data.budget;
      if (!v) return "";
      if (!data.home.country) return '<p class="route-hint">' + esc(L("选择出发国家/地区后，可在地图上查看会场位置及距离。", "Choose the country you are departing from to see on a map where the venue is and how far it is.")) + "</p>";
      var f = p.from, from = data.home.city || regionName(data.home.country), line = "";
      if (b.local) line = L("会场在您所在的城市", "The venue is in your city");
      else if (p.km !== null && p.km !== undefined && p.hours === null) line = L("距 {from} 约 {km} 公里（直线），可乘车或火车前往", "About {km} km from {from} in a straight line, reachable by road or rail", { from: from, km: p.km.toLocaleString() });
      else if (p.km !== null && p.km !== undefined) line = L("距 {from} 约 {km} 公里（直线），直飞约 {hours} 小时", "About {km} km from {from} in a straight line; roughly {hours} h by direct flight", { from: from, km: p.km.toLocaleString(), hours: p.hours });
      var box;
      if (f && !b.local && Math.abs(f.lon - v.lon) <= 180) {
        var padLat = Math.max(0.3, Math.abs(f.lat - v.lat) * 0.25), padLon = Math.max(0.4, Math.abs(f.lon - v.lon) * 0.25);
        box = [Math.min(f.lon, v.lon) - padLon, Math.max(-80, Math.min(f.lat, v.lat) - padLat), Math.max(f.lon, v.lon) + padLon, Math.min(80, Math.max(f.lat, v.lat) + padLat)];
      } else if (f && !b.local) box = [v.lon - 40, Math.max(-80, v.lat - 25), v.lon + 40, Math.min(80, v.lat + 25)];
      else box = [v.lon - 0.12, v.lat - 0.08, v.lon + 0.12, v.lat + 0.08];
      return '<div class="trip-route">' + venueHead(L("会场位置", "Where the venue is"), line) + osm(box, v, L("会场位置地图", "Map of the venue location")) + "</div>";
    }
    // The hotel range in the currency shown, e.g. "RM 210–500".
    function hotelRange(cur) {
      var h = data.budget.hotels, r = rate(cur);
      if (!h) return "—";
      return money(round(h.lo * r, cur), cur) + "–" + money(round(h.hi * r, cur), cur).replace(/^[^0-9]*/, "");
    }

    /* ---------- stay: price range, the area and search links ---------- */
    function stayHtml() {
      var k = data.links, h = data.budget.hotels, cur = plan.currency || data.currency, v = data.place && data.place.venue;
      var price = h ? '<div class="stay-price"><span class="eyebrow">' + esc(L("会场周边住宿参考价", "Hotels near the venue")) + "</span><b>" +
        esc(L("约 {range}／晚", "About {range} a night", { range: hotelRange(cur) })) + "</b><small>" +
        esc(h.basis === "city" ? L("中档酒店的大致平均区间，仅为粗略估算；实际价格随日期和会议期间需求浮动。", "A rough average range for mid-range hotels. Actual prices vary with dates and demand during the conference.")
          : L("按{country}中档酒店的一般水平粗略估算；实际价格随日期和会议期间需求浮动。", "A rough estimate from typical mid-range hotel rates in {country}. Actual prices vary with dates and demand during the conference.", { country: regionName(data.conf.country) })) +
        "</small></div>" : "";
      return '<div class="trip-stay"><div class="stay-top">' + price + '<div class="stay-dates"><div><small>' + esc(L("入住", "Check in")) + "</small><b>" + esc(dayText(k.checkIn)) + '</b></div><span class="stay-arrow">→</span><div><small>' +
        esc(L("退房", "Check out")) + "</small><b>" + esc(dayText(k.checkOut)) + '</b></div><p class="muted small">' + esc(L("按会议前一天抵达、会议后一天离开计算。", "Assumes arrival the day before and departure the day after the conference.")) + "</p></div></div>" +
        (v ? '<div class="trip-route">' + venueHead(L("会场周边", "Around the venue"), "") + osm([v.lon - 0.06, v.lat - 0.04, v.lon + 0.06, v.lat + 0.04], v, L("会场周边地图", "Map of the area around the venue")) + "</div>" : "") +
        '<div class="stay-links">' +
        [[k.booking, "Booking.com", L("酒店", "Hotels")], [k.airbnb, "Airbnb", L("民宿及公寓", "Homes and apartments")], [k.google, "Google Hotels", L("比价", "Compare prices")], [k.maps, "Google Maps", L("查看会场周边", "View the area around the venue")]].map(function (x) {
          return '<a class="stay-link" href="' + esc(x[0]) + '" target="_blank" rel="noopener"><b>' + esc(x[1]) + " ↗</b><small>" + esc(x[2]) + "</small></a>";
        }).join("") + "</div>" +
        '<p class="muted small">' + esc(L("提示：许多会议在官网的 Venue / Accommodation 页面提供协议酒店及优惠价格，建议优先查看。Confeine 与以上网站均无佣金合作。", "Note: many conferences list partner hotels with discounted rates on the Venue or Accommodation page of their website. Confeine has no commercial arrangements with these sites.")) + "</p></div>";
    }

    /* ---------- events ---------- */
    root.addEventListener("click", function (e) {
      var t = e.target.closest("[data-trip-tab]");
      if (t) { tab = t.dataset.tripTab; store("confeine.tripTab", tab); render(); return; }
      if (e.target.id === "trip-reset") { delete plan.amounts; delete plan.nights; delete plan.days; delete plan.student; delete plan.fee; save(); load(); return; }
      if (e.target.id === "letter-copy") {
        var ta = $("#letter-text", root); ta.select();
        (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(function () { CN.toast(L("已复制", "Copied")); }, function () { document.execCommand("copy"); CN.toast(L("已复制", "Copied")); });
        return;
      }
    });
    root.addEventListener("change", function (e) {
      var el = e.target;
      if (el.id === "trip-passport") { plan.passport = el.value; save(); load({ passport: el.value }); return; }
      if (el.dataset.check) { plan.checks = plan.checks || {}; if (el.checked) plan.checks[el.dataset.check] = true; else delete plan.checks[el.dataset.check]; save(); el.closest("li").classList.toggle("done", el.checked); return; }
      if (el.id === "trip-cur") {
        // Convert what's been typed so far into the new currency.
        var a = amounts(), from = a.cur, to = el.value, f = rate(to) / rate(from);
        if (plan.amounts) Object.keys(plan.amounts).forEach(function (k) { plan.amounts[k] = round(plan.amounts[k] * f, to); });
        plan.currency = to; save(); render(); return;
      }
      if (el.id === "trip-home" || el.id === "trip-home-country") {
        plan.home_city = $("#trip-home", root).value.trim(); plan.home_country = $("#trip-home-country", root).value;
        if (plan.amounts) delete plan.amounts.flight;
        save(); load({ home_city: plan.home_city, home_country: plan.home_country }); return;
      }
      if (el.id === "trip-fee") { plan.fee = +el.value; if (plan.amounts) delete plan.amounts.registration; save(); load({ fee: el.value }); return; }
      if (el.id === "trip-student") { delete plan.fee; plan.student = el.checked; if (plan.amounts) delete plan.amounts.registration; save(); load({ student: el.checked ? "1" : "0", fee: "" }); }
    });
    root.addEventListener("input", function (e) {
      var el = e.target;
      if (el.dataset.amount) { plan.amounts = plan.amounts || {}; if (el.value === "") delete plan.amounts[el.dataset.amount]; else plan.amounts[el.dataset.amount] = +el.value; save(); refreshSum(); }
      if (el.dataset.count) { if (el.value === "") delete plan[el.dataset.count]; else plan[el.dataset.count] = Math.min(60, Math.max(0, Math.round(+el.value))); save(); refreshSum(); }
    });
    root.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = e.target;
      if (f.id === "letter-form") {
        var v = {}; new FormData(f).forEach(function (val, k) { v[k] = String(val).trim(); });
        if (!v.name) { CN.toast(L("请填写姓名", "Please enter your name"), "bad"); return; }
        var text = letterText(v);
        $("#letter-out", root).hidden = false;
        $("#letter-text", root).value = text;
        $("#letter-mail", root).href = "mailto:?subject=" + encodeURIComponent("Request for a visa invitation letter: " + (conf.acronym || "") + " " + conf.year + " (" + v.name + ")") + "&body=" + encodeURIComponent(text);
        return;
      }
    });

    load();
  };
})();
