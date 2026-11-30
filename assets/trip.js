/* Confeine: "Plan your trip" on a conference page.
 * Three tabs: entry (visa pointers, a timeline, an invitation-letter request email), a budget estimate
 * the scholar can edit, and where to stay (hotel search links and opt-in room sharing with other attendees).
 * Data comes from /api/conferences/<id>/trip and /roomshare; everything is an estimate and says so.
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
    return CN.lang === "zh" ? p[0] + "年" + m + "月" + day + "日" : CN.MON[m - 1] + " " + day + ", " + p[0];
  }
  function shortDay(d) {
    var p = d.split("-"), m = +p[1], day = +p[2];
    return CN.lang === "zh" ? m + "月" + day + "日" : CN.MON[m - 1] + " " + day;
  }
  // The trip to-do list, in order (also used by the app's Today screen).
  function tripSteps(conf, v) {
    function offset(days) { return new Date(Date.parse(conf.start + "T00:00:00Z") + days * 864e5).toISOString().slice(0, 10); }
    var needVisa = v.kind === "check" || v.kind === "unknown";
    return [
      needVisa && { k: "letter", t: L("向主办方申请邀请函", "Request an invitation letter"), by: v.letterBy },
      needVisa && { k: "visa", t: L("递交签证申请", "Apply for your visa"), by: v.applyBy },
      { k: "register", t: L("完成会议注册（留意早鸟截止）", "Register (watch the early-bird deadline)"), by: null },
      { k: "flight", t: L("订机票", "Book flights"), by: offset(-56) },
      { k: "hotel", t: L("订住宿或找室友", "Book a room or find a roommate"), by: offset(-42) },
      { k: "insurance", t: L("买旅行保险", "Get travel insurance"), by: offset(-14) },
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
    var id = conf.id, data = null, tab = "entry", plan = {}, saveTimer = null, rooms = null;
    var store = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
    tab = store("confeine.tripTab") || "entry";

    root.innerHTML =
      '<div class="panel-head"><div><h2>' + esc(L("出行准备", "Plan your trip")) + '</h2><p class="muted small trip-sub">' +
      esc(L("签证、预算、住宿和拼房，出发前一次理清。", "Visa, budget, lodging and roommates, sorted before you go.")) + "</p></div>" +
      '<div class="trip-tabs" role="tablist">' +
      [["entry", L("签证与邀请函", "Visa & letter")], ["budget", L("预算", "Budget")], ["stay", L("住宿与拼房", "Stay & roommates")]].map(function (t) {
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
      else { body.innerHTML = stayHtml(); loadRooms(); }
    }

    /* ---------- entry: visa + timeline + letter ---------- */
    function passportSelect() {
      var list = data.passports.slice().sort(function (a, b) { return regionName(a).localeCompare(regionName(b), CN.lang === "zh" ? "zh" : "en"); });
      return '<select id="trip-passport"><option value="">' + esc(L("选择护照国家…", "Choose your passport…")) + "</option>" +
        list.map(function (c) { return '<option value="' + c + '"' + (plan.passport === c ? " selected" : "") + ">" + esc(regionName(c)) + "</option>"; }).join("") + "</select>";
    }
    function ext(url, text) { return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + " ↗</a>" : ""; }
    function entryHtml() {
      var v = data.visa, host = regionName(v.host), status;
      if (v.kind === "domestic") status = '<div class="visa-status ok"><b>' + esc(L("国内出行，不需要签证", "Domestic trip: no visa needed")) + "</b><span>" + esc(L("带好身份证件即可。", "Just bring your ID.")) + "</span></div>";
      else if (v.kind === "free_movement") status = '<div class="visa-status ok"><b>' + esc(L("欧盟/欧洲经济区/瑞士公民自由往来，不需要签证", "EU/EEA/Swiss free movement: no visa needed")) + "</b><span>" + esc(L("带好护照或身份证。", "Bring your passport or national ID card.")) + "</span></div>";
      else if (v.kind === "unknown") status = '<div class="visa-status"><b>' + esc(L("选择你的护照，查看去" + host + "的入境要求", "Choose your passport to see what entering " + host + " takes")) + "</b></div>";
      else status = '<div class="visa-status check"><b>' + esc(L("请到官方网站确认是否需要签证", "Check on the official site whether you need a visa")) + "</b><span>" +
        esc(L("去" + host + "的入境要求因国籍而异，规则也常变，请以官方信息为准。下面是官方入口。", "Entry rules depend on your nationality and change often, so rely on the official sources below.")) + "</span></div>";

      var facts = [];
      if (v.official) facts.push(ext(v.official, L(host + "官方签证信息", host + " official visa information")));
      if (v.schengen) facts.push('<span>' + esc(L(host + "属于申根区：一份申根签证可去所有申根国家，向主要停留国（这里是" + host + "）申请。", host + " is in the Schengen Area: one Schengen visa covers all member states; apply to " + host + " as your main destination.")) + " " + ext(v.schengenUrl, L("申根签证规则", "Schengen visa rules")) + "</span>");
      if (v.schengen && v.kind === "check") facts.push('<span>' + esc(L("免签旅客也需留意欧盟正在推行的 ETIAS 电子旅行许可。", "Visa-free travellers: the EU is introducing the ETIAS travel authorisation.")) + " " + ext(v.etias, "ETIAS") + "</span>");
      if (v.eta && v.kind === "check") facts.push('<span>' + esc(L("免签国家的旅客通常仍需提前在网上申请 " + v.eta.name + " 电子旅行许可。", "Visa-exempt travellers usually still need an " + v.eta.name + " online before flying.")) + " " + ext(v.eta.url, v.eta.name) + "</span>");
      if (v.arrival && v.kind !== "domestic") facts.push('<span>' + esc(L("入境前需在网上填写 " + v.arrival.name + "（电子入境卡）。", "Fill in the " + v.arrival.name + " (digital arrival card) shortly before arriving.")) + " " + ext(v.arrival.url, v.arrival.name) + "</span>");
      if (v.waitTimes && v.kind === "check") facts.push('<span>' + esc(L("美国签证面签可能要排队几个月，越早预约越好。", "US visa interviews can have waits of several months; book early.")) + " " + ext(v.waitTimes, L("各使馆排期", "Wait times by embassy")) + "</span>");
      if (v.conferenceVisa && v.kind === "check") facts.push('<span>' + esc(L("去印度参加国际会议通常需要会议签证（e-Conference visa），主办方要提供政府批文。", "International conferences in India usually need an e-Conference visa, backed by the organizer's government clearance.")) + "</span>");
      if (v.policy && v.kind === "check") facts.push(ext(v.policy, L("各国护照免签一览（维基百科，仅供参考）", "Visa policy by nationality (Wikipedia, for reference)")));

      var needVisa = v.kind === "check" || v.kind === "unknown", steps = tripSteps(conf, v);
      var checks = plan.checks || {};
      var timeline = '<ol class="trip-steps">' + steps.map(function (s) {
        var left = s.by ? daysFrom(s.by) : null, late = left !== null && left < 0 && !checks[s.k];
        return '<li class="' + (checks[s.k] ? "done" : late ? "late" : "") + '"><label><input type="checkbox" data-check="' + s.k + '"' + (checks[s.k] ? " checked" : "") + (CN.me ? "" : " disabled") + "><span>" + esc(s.t) + "</span></label>" +
          '<small>' + (s.by ? esc(late ? L("建议 " + shortDay(s.by) + " 前，已经晚了，尽快", "Aim for " + shortDay(s.by) + ": overdue, do it now") : L(shortDay(s.by) + " 前", "by " + shortDay(s.by))) : esc(L("看官网", "see website"))) + "</small></li>";
      }).join("") + "</ol>";

      return '<div class="trip-entry"><div class="trip-col">' +
        '<label class="f"><span>' + esc(L("我的护照", "My passport")) + "</span>" + passportSelect() + "</label>" + status +
        (facts.length ? '<ul class="visa-facts">' + facts.map(function (f) { return "<li>" + f + "</li>"; }).join("") + "</ul>" : "") +
        "</div>" +
        '<div class="trip-col"><h3 class="trip-h">' + esc(L("我的出行时间线", "My timeline")) + (CN.me ? ' <span class="trip-saved"></span>' : "") + "</h3>" + timeline +
        (CN.me ? "" : '<p class="muted small">' + esc(L("登录后可以勾选并保存进度。", "Sign in to tick off and save your progress.")) + "</p>") + "</div></div>" +
        (needVisa ? letterHtml() : "") +
        '<p class="trip-fine">' + esc(L("签证信息仅供参考，以目的地政府官网为准。", "Visa information is for guidance only; the destination government's website is the authority.")) + "</p>";
    }

    function letterHtml() {
      var me = CN.me || {};
      return '<details class="letter"><summary><span><b>' + esc(L("需要邀请函？帮你写好申请邮件", "Need an invitation letter? We'll draft the request")) + "</b><small>" +
        esc(L("邀请函只能由会议主办方出具，Confeine 无法代开。多数会议要先完成注册，再通过注册系统或签证联系人申请。", "Only the organizers can issue an invitation letter; Confeine can't. Most conferences issue one after you register, through the registration system or their visa contact.")) + "</small></span></summary>" +
        '<form class="letter-form" id="letter-form">' +
        field("name", L("护照上的姓名", "Full name as on passport"), me.name || "", "wide") +
        field("nationality", L("国籍", "Nationality"), regionName(plan.passport) || "") +
        field("passport_no", L("护照号码（选填）", "Passport number (optional)"), "", "", L("只留在你的浏览器里，不会发送给 Confeine", "Stays in your browser; never sent to Confeine")) +
        field("dob", L("出生日期（选填）", "Date of birth (optional)"), "", "", "", "date") +
        field("affiliation", L("单位", "Affiliation"), me.institution || "") +
        field("position", L("职位", "Position"), me.title || "") +
        '<label class="f"><span>' + esc(L("参会身份", "Role")) + '</span><select name="role">' +
        [["author", L("论文作者（报告）", "Presenting author")], ["speaker", L("受邀报告人", "Invited speaker")], ["attendee", L("参会者", "Attendee")]].map(function (r) { return '<option value="' + r[0] + '">' + esc(r[1]) + "</option>"; }).join("") + "</select></label>" +
        field("paper", L("论文标题或编号（选填）", "Paper title or ID (optional)"), "", "wide") +
        field("registration", L("注册编号（选填）", "Registration number (optional)"), "") +
        field("consulate", L("递签的使馆/领事馆（选填）", "Embassy or consulate (optional)"), "") +
        '<div class="row-actions wide"><button class="btn" type="submit">' + esc(L("生成邮件", "Draft the email")) + "</button></div></form>" +
        '<div class="letter-out" id="letter-out" hidden><textarea id="letter-text" rows="14" spellcheck="false"></textarea><div class="row-actions">' +
        '<button class="btn small" type="button" id="letter-copy">' + esc(L("复制", "Copy")) + '</button><a class="btn ghost small" id="letter-mail" href="#">' + esc(L("用邮箱打开", "Open in email")) + "</a>" +
        (data.conf.link ? '<a class="btn ghost small" href="' + esc(CN.safeUrl(data.conf.link)) + '" target="_blank" rel="noopener"' + CN.gate("website") + ">" + esc(L("在官网找联系人 ↗", "Find the contact on the website ↗")) + "</a>" : "") +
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
      return { cur: cur, registration: pick("registration"), flight: pick("flight"), hotel: pick("hotel"), daily: pick("daily"), visa: pick("visa"), other: pick("other"),
        nights: plan.nights !== undefined ? plan.nights : data.budget.nights, days: plan.days !== undefined ? plan.days : data.budget.days };
    }
    function total(a) {
      var hotel = (a.hotel || 0) * (a.nights || 0) / (plan.share_room ? 2 : 1);
      return { hotel: hotel, meals: (a.daily || 0) * (a.days || 0), sum: (a.registration || 0) + (a.flight || 0) + hotel + (a.daily || 0) * (a.days || 0) + (a.visa || 0) + (a.other || 0) };
    }
    function budgetHtml() {
      var a = amounts(), t = total(a), b = data.budget, cur = a.cur;
      var curs = Object.keys(data.rates);
      var flightHint = b.flight === null ? L("填写出发城市后可估算", "Add where you're flying from to estimate") :
        L("按约 " + b.km.toLocaleString() + " 公里直线距离估算的经济舱往返", "Economy round trip, estimated from ~" + b.km.toLocaleString() + " km") + (b.basis === "country" ? L("（按国家主要城市）", " (between main cities)") : "");
      function row(k, label, hint, extra) {
        return '<div class="b-row"><div class="b-label"><b>' + esc(label) + "</b><small>" + esc(hint) + "</small></div>" + (extra || "") +
          '<label class="b-input"><span>' + esc(SYMBOL[cur] || cur) + '</span><input type="number" min="0" step="any" inputmode="decimal" data-amount="' + k + '" value="' + (a[k] === null ? "" : a[k]) + '"></label></div>';
      }
      function count(k, v, unit) { return '<label class="b-count"><input type="number" min="0" max="60" data-count="' + k + '" value="' + v + '"><span>' + esc(unit) + "</span></label>"; }
      return '<div class="trip-budget"><div class="b-table">' +
        '<div class="b-top"><label class="f"><span>' + esc(L("从哪里出发", "Flying from")) + '</span><input id="trip-home" maxlength="80" value="' + esc(data.home.city || "") + '" placeholder="' + esc(L("城市", "City")) + '"></label>' +
        '<label class="f"><span>' + esc(L("国家/地区", "Country")) + '</span><select id="trip-home-country"><option value="">—</option>' + CN.countryOptions(data.home.country) + "</select></label>" +
        '<label class="f"><span>' + esc(L("币种", "Currency")) + '</span><select id="trip-cur">' + curs.map(function (c) { return '<option' + (c === cur ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></label></div>" +
        row("registration", L("注册费", "Registration"), L("各会议差别很大，请按官网实际金额修改", "Varies a lot; replace with the fee on the official site"),
          '<label class="b-toggle"><input type="checkbox" id="trip-student"' + (b.student ? " checked" : "") + "> " + esc(L("学生价", "Student rate")) + "</label>") +
        row("flight", L("机票", "Flights"), flightHint, data.links.flights ? '<a class="b-link" href="' + esc(data.links.flights) + '" target="_blank" rel="noopener">' + esc(L("查真实票价 ↗", "Check real fares ↗")) + "</a>" : "") +
        row("hotel", L("住宿（每晚）", "Hotel (per night)"), L("市中心中档酒店参考价", "Typical mid-range rate in town"),
          count("nights", a.nights, L("晚", "nights")) + '<label class="b-toggle"><input type="checkbox" id="trip-share"' + (plan.share_room ? " checked" : "") + "> " + esc(L("拼房（÷2）", "Sharing (÷2)")) + "</label>") +
        row("daily", L("餐饮和市内交通（每天）", "Meals & local transport (per day)"), L("当地中等消费参考", "Typical local spend"), count("days", a.days, L("天", "days"))) +
        row("visa", L("签证费", "Visa fee"), L("如需签证，按官网填写", "If you need one, see the official site")) +
        row("other", L("其他", "Other"), L("保险、会议晚宴、海报打印等", "Insurance, banquet, poster printing…")) +
        "</div>" +
        '<aside class="b-sum"><span class="eyebrow">' + esc(L("预计总花费", "Estimated total")) + '</span><b class="b-total">' + esc(money(t.sum, cur)) + "</b>" +
        '<ul><li><span>' + esc(L("注册", "Registration")) + "</span><b>" + esc(money(a.registration || 0, cur)) + "</b></li>" +
        "<li><span>" + esc(L("机票", "Flights")) + "</span><b>" + esc(money(a.flight || 0, cur)) + "</b></li>" +
        "<li><span>" + esc(L("住宿 ", "Hotel ") + a.nights + L(" 晚", " nights")) + "</span><b>" + esc(money(t.hotel, cur)) + "</b></li>" +
        "<li><span>" + esc(L("餐饮交通 ", "Daily ") + a.days + L(" 天", " days")) + "</span><b>" + esc(money(t.meals, cur)) + "</b></li>" +
        (a.visa || a.other ? "<li><span>" + esc(L("签证和其他", "Visa & other")) + "</span><b>" + esc(money((a.visa || 0) + (a.other || 0), cur)) + "</b></li>" : "") + "</ul>" +
        '<p class="muted small">' + esc(L("都是粗略估算，可以直接改数字。", "Rough estimates; edit any number.")) + (CN.me ? ' <span class="trip-saved"></span>' : "") + "</p>" +
        (CN.me ? "" : '<p class="muted small">' + esc(L("登录后会保存你的预算。", "Sign in to keep your budget.")) + "</p>") +
        '<button class="linkbtn small" type="button" id="trip-reset">' + esc(L("恢复估算值", "Reset to estimates")) + "</button>" +
        '<p class="trip-fine">' + esc(L("汇率为近似值（" + data.ratesUpdated + "）。", "Exchange rates are approximate (" + data.ratesUpdated + ").")) + "</p></aside></div>";
    }
    function refreshSum() {
      // Re-render the summary only, so the field being typed in keeps focus.
      var holder = document.createElement("div"); holder.innerHTML = budgetHtml();
      var fresh = $(".b-sum", holder), old = $(".b-sum", root);
      if (fresh && old) old.replaceWith(fresh);
    }

    /* ---------- stay: links + room sharing ---------- */
    function stayHtml() {
      var k = data.links;
      return '<div class="trip-stay"><div class="stay-dates"><div><small>' + esc(L("入住", "Check in")) + "</small><b>" + esc(dayText(k.checkIn)) + '</b></div><span class="stay-arrow">→</span><div><small>' +
        esc(L("退房", "Check out")) + "</small><b>" + esc(dayText(k.checkOut)) + '</b></div><p class="muted small">' + esc(L("按会前一天到、会后一天走。", "Arrive the day before, leave the day after.")) + "</p></div>" +
        '<div class="stay-links">' +
        [[k.booking, "Booking.com", L("酒店", "Hotels")], [k.airbnb, "Airbnb", L("民宿和公寓", "Homes & apartments")], [k.google, "Google Hotels", L("比价", "Compare prices")], [k.maps, "Google Maps", L("看会场周边", "See the area")]].map(function (x) {
          return '<a class="stay-link" href="' + esc(x[0]) + '" target="_blank" rel="noopener"><b>' + esc(x[1]) + " ↗</b><small>" + esc(x[2]) + "</small></a>";
        }).join("") + "</div>" +
        '<p class="muted small">' + esc(L("小贴士：很多会议在官网的 Venue / Accommodation 页有协议酒店和优惠价，先去看看。Confeine 和这些网站没有任何佣金合作。", "Tip: many conferences list partner hotels with discounted rates on the Venue or Accommodation page of their website. Confeine has no affiliate deals with these sites.")) + "</p>" +
        '<div class="rooms" id="rooms"><div class="boot small"><span class="boot-sun"></span></div></div></div>';
    }
    function loadRooms() {
      var el = $("#rooms", root);
      if (!el) return;
      if (!CN.me) { el.innerHTML = roomsIntro() + '<p class="muted">' + esc(L("登录后可以找一起拼房的参会学者。", "Sign in to find attendees to share a room with.")) + '</p><button class="btn small" type="button" data-trip-login>' + esc(L("登录", "Sign in")) + "</button>"; return; }
      CN.api("GET", "/api/conferences/" + encodeURIComponent(id) + "/roomshare").then(function (j) { rooms = j; renderRooms(); })
        .catch(function (e) { el.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    function roomsIntro() {
      return '<div class="panel-head"><h3 class="trip-h">' + esc(L("找室友拼房", "Find a roommate")) + "</h3></div>" +
        '<p class="muted small">' + esc(L("自愿登记，只有同样关注这场会议的学者能看到；你拉黑的人和拉黑你的人互相看不到。", "Opt in to be listed. Only scholars following this conference see listings, and blocked people never see each other.")) + "</p>";
    }
    var GENDER = function () { return [["", L("不填", "Prefer not to say")], ["woman", L("女", "Woman")], ["man", L("男", "Man")], ["nonbinary", L("非二元", "Non-binary")]]; };
    function renderRooms() {
      var el = $("#rooms", root), r = rooms;
      if (!el) return;
      if (!r.attending) {
        el.innerHTML = roomsIntro() + '<p class="rooms-gate">' + esc(r.count ? L("已有 " + r.count + " 位学者在找室友。", r.count + (r.count === 1 ? " scholar is" : " scholars are") + " looking for a roommate. ") : "") +
          esc(L("先点上方的“我要参加”或“感兴趣”，就能看到并登记拼房。", "Mark yourself Going or Interested above to see listings and add yours.")) + "</p>";
        return;
      }
      var m = r.mine, s = m || { check_in: r.stay.checkIn, check_out: r.stay.checkOut, gender: "", same_gender: false, budget_usd: null, note: "" };
      var form = '<form class="room-form" id="room-form"' + (m ? " hidden" : "") + ">" +
        '<label class="f"><span>' + esc(L("入住", "Check in")) + '</span><input type="date" name="check_in" required value="' + esc(s.check_in) + '"></label>' +
        '<label class="f"><span>' + esc(L("退房", "Check out")) + '</span><input type="date" name="check_out" required value="' + esc(s.check_out) + '"></label>' +
        '<label class="f"><span>' + esc(L("每晚预算（美元，选填）", "Budget per night, USD (optional)")) + '</span><input type="number" name="budget_usd" min="0" max="5000" value="' + (s.budget_usd || "") + '"></label>' +
        '<label class="f"><span>' + esc(L("性别（选填）", "Gender (optional)")) + '</span><select name="gender">' + GENDER().map(function (g) { return '<option value="' + g[0] + '"' + (s.gender === g[0] ? " selected" : "") + ">" + esc(g[1]) + "</option>"; }).join("") + "</select>" +
        "<small>" + esc(L("只用来筛选，不会显示给任何人", "Only used for matching; never shown to anyone")) + "</small></label>" +
        '<label class="f check wide"><input type="checkbox" name="same_gender"' + (s.same_gender ? " checked" : "") + "><span>" + esc(L("只和同性别的人拼房", "Same-gender roommates only")) + "</span></label>" +
        '<label class="f wide"><span>' + esc(L("一句话介绍（选填）", "A line about you (optional)")) + '</span><input name="note" maxlength="300" value="' + esc(s.note || "") + '" placeholder="' + esc(L("例：不抽烟，早睡，想住会场步行范围内", "e.g. Non-smoker, early riser, prefer walking distance to the venue")) + '"></label>' +
        '<div class="row-actions wide"><button class="btn sun small" type="submit">' + esc(m ? L("保存", "Save") : L("登记找室友", "List me as looking")) + "</button>" +
        (m ? '<button class="btn ghost small" type="button" id="room-cancel">' + esc(L("取消", "Cancel")) + "</button>" : "") + "</div></form>";
      var mine = m ? '<div class="room-mine"><div><b>' + esc(L("你在找室友", "You're listed")) + "</b><small>" + esc(shortDay(m.check_in) + " – " + shortDay(m.check_out)) +
        (m.same_gender ? " · " + esc(L("只限同性别", "same-gender only")) : "") + (m.budget_usd ? " · " + esc(L("每晚 ≤ $" + m.budget_usd, "≤ $" + m.budget_usd + "/night")) : "") + "</small></div>" +
        '<div class="row-actions"><button class="btn ghost small" type="button" id="room-edit">' + esc(L("修改", "Edit")) + '</button><button class="linkbtn small muted" type="button" id="room-remove">' + esc(L("不找了", "Remove")) + "</button></div></div>" : "";
      var list = r.matches.length ? '<ul class="room-list">' + r.matches.map(function (x) {
        var u = x.user;
        return '<li class="room-match"><a href="#/u/' + u.id + '">' + CN.avatar(u, 40) + '</a><div class="rm-who"><a href="#/u/' + u.id + '"><b>' + esc(u.name) + "</b></a>" +
          '<small>' + esc(u.institution || "") + "</small>" +
          '<span class="room-meta">' + esc(shortDay(x.check_in) + " – " + shortDay(x.check_out)) + " · " + esc(L("重合 " + x.nights + " 晚", x.nights + (x.nights === 1 ? " night" : " nights") + " overlap")) +
          (x.budget_usd ? " · " + esc(L("每晚 ≤ $" + x.budget_usd, "≤ $" + x.budget_usd + "/night")) : "") + (x.same_gender ? " · " + esc(L("只限同性别", "same-gender only")) : "") + "</span>" +
          (x.note ? '<p class="room-note">' + esc(x.note) + "</p>" : "") + "</div>" +
          '<div class="row-actions"><button class="btn small" type="button" data-room-dm="' + u.id + '">' + esc(L("发消息", "Message")) + '</button><button class="linkbtn small muted" data-report="user:' + u.id + '">' + esc(L("举报", "Report")) + "</button></div></li>";
      }).join("") + "</ul>" : '<p class="muted small rooms-empty">' + esc(m ? L("还没有日期合适的人。有人登记时会出现在这里。", "No one with matching dates yet. New listings will show up here.") : L("还没有人登记。做第一个，日期重合的人会看到你。", "No listings yet. Be the first; people with overlapping dates will see you.")) + "</p>";
      el.innerHTML = roomsIntro() + mine + form + (m || r.matches.length ? '<h4 class="sub-h">' + esc(L("日期合适的人", "Good matches")) + (r.matches.length ? " · " + r.matches.length : "") + "</h4>" + list : list);
    }

    /* ---------- events ---------- */
    root.addEventListener("click", function (e) {
      var t = e.target.closest("[data-trip-tab]");
      if (t) { tab = t.dataset.tripTab; store("confeine.tripTab", tab); render(); return; }
      if (e.target.closest("[data-trip-login]")) { CN.requireLogin(); return; }
      if (e.target.id === "trip-reset") { delete plan.amounts; delete plan.nights; delete plan.days; delete plan.student; save(); load(); return; }
      if (e.target.id === "letter-copy") {
        var ta = $("#letter-text", root); ta.select();
        (navigator.clipboard ? navigator.clipboard.writeText(ta.value) : Promise.reject()).then(function () { CN.toast(L("已复制", "Copied")); }, function () { document.execCommand("copy"); CN.toast(L("已复制", "Copied")); });
        return;
      }
      if (e.target.id === "room-edit") { $("#room-form", root).hidden = false; $(".room-mine", root).hidden = true; return; }
      if (e.target.id === "room-cancel") { renderRooms(); return; }
      if (e.target.id === "room-remove") {
        CN.api("DELETE", "/api/conferences/" + encodeURIComponent(id) + "/roomshare").then(function () { CN.toast(L("已取消登记", "Listing removed")); loadRooms(); });
        return;
      }
      var dm = e.target.closest("[data-room-dm]");
      if (dm) { CN.api("POST", "/api/dm/" + dm.dataset.roomDm).then(function (j) { location.hash = "#/messages/" + encodeURIComponent(j.room); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); }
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
      if (el.id === "trip-student") { plan.student = el.checked; if (plan.amounts) delete plan.amounts.registration; save(); load({ student: el.checked ? "1" : "0" }); return; }
      if (el.id === "trip-share") { plan.share_room = el.checked; save(); refreshSum(); }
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
        if (!v.name) { CN.toast(L("请填写姓名", "Please add your name"), "bad"); return; }
        var text = letterText(v);
        $("#letter-out", root).hidden = false;
        $("#letter-text", root).value = text;
        $("#letter-mail", root).href = "mailto:?subject=" + encodeURIComponent("Request for a visa invitation letter: " + (conf.acronym || "") + " " + conf.year + " (" + v.name + ")") + "&body=" + encodeURIComponent(text);
        return;
      }
      if (f.id === "room-form") {
        var b = {}; new FormData(f).forEach(function (val, k) { b[k] = String(val); });
        b.same_gender = !!f.elements.same_gender.checked;
        if (b.same_gender && !b.gender) { CN.toast(L("选择“只和同性别的人拼房”时需要填写性别", "Choose your gender to limit matches to the same gender"), "bad"); return; }
        CN.api("PUT", "/api/conferences/" + encodeURIComponent(id) + "/roomshare", b).then(function () { CN.toast(L("已登记，日期重合的人能看到你", "You're listed; people with overlapping dates can see you")); loadRooms(); })
          .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      }
    });
    // Going / interested changed on the page: room sharing depends on it.
    root.addEventListener("cn:attend", function () { if (tab === "stay") loadRooms(); });

    load();
  };
})();
