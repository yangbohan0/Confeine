/* For organizers: the introduction page (#/organizers) and the conference form (#/submit).
   #/submit            a new listing
   #/submit?conf=<id>  propose changes to a listed conference (starts from what is listed)
   #/submit?sid=<n>    keep editing my own submission while it waits for review
   Everything is reviewed in the data center before it goes live (server/organizers.js). */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  var DL = [["submission-open", L("投稿开放", "Submissions open")], ["abstract", L("摘要截止", "Abstract deadline")], ["paper", L("论文截止", "Full paper deadline")],
    ["notification", L("录用通知", "Notification of acceptance")], ["camera-ready", L("终稿截止", "Camera-ready deadline")], ["registration", L("注册截止", "Registration deadline")]];
  var ROLES = [["", L("我不是主办方，仅推荐该会议", "I am not an organizer; I am suggesting this conference")], ["chair", L("大会主席 / 程序委员会主席", "General chair or programme chair")],
    ["committee", L("组委会或程序委员会成员", "Member of the organizing or programme committee")], ["secretariat", L("会务秘书处", "Conference secretariat")],
    ["society", L("主办学会或机构的工作人员", "Staff of the organizing society or institution")], ["other", L("其他主办方人员", "Other organizing role")]];
  // Registration rates, shown as published in the conference page's budget (server/travel.js cleanFees).
  var FEE_CURS = ["USD", "EUR", "GBP", "CHF", "JPY", "CNY", "HKD", "TWD", "KRW", "SGD", "MYR", "IDR", "THB", "VND", "PHP", "INR", "AUD", "NZD", "CAD", "BRL", "MXN", "ZAR", "AED", "SAR", "TRY", "SEK", "NOK", "DKK", "PLN", "CZK"];
  var FEE_FOR = function () { return [["", L("所有参会者", "Everyone")], ["local", L("举办国境内参会者", "Participants based in the host country")], ["intl", L("国际参会者", "International participants")],
    ["student", L("学生", "Students")], ["member", L("主办单位或学会会员", "Host institution or society members")], ["attendee", L("仅参会，不作报告", "Attendees not presenting")]]; };
  var KINDS = ["talk", "keynote", "panel", "poster", "workshop", "tutorial", "session", "break", "social"];
  // Deadline time zones as UTC offsets ("" = Anywhere on Earth, the default for calls that state none).
  var OFFSETS = ["-11:00", "-10:00", "-09:00", "-08:00", "-07:00", "-06:00", "-05:00", "-04:00", "-03:00", "-02:00", "-01:00", "+00:00", "+01:00", "+02:00", "+03:00", "+03:30",
    "+04:00", "+04:30", "+05:00", "+05:30", "+05:45", "+06:00", "+06:30", "+07:00", "+08:00", "+09:00", "+09:30", "+10:00", "+10:30", "+11:00", "+12:00", "+13:00", "+14:00"];
  function tzOptions(cur) {
    var list = OFFSETS.indexOf(cur) < 0 && cur ? OFFSETS.concat([cur]) : OFFSETS;
    return '<option value="">' + esc(L("AoE（全球任何地区，UTC−12）", "AoE (Anywhere on Earth, UTC−12)")) + "</option>" + list.map(function (o) {
      return '<option value="' + o + '"' + (o === cur ? " selected" : "") + ">UTC" + o.replace("-", "−") + (o === "+00:00" ? " (GMT)" : o === "+01:00" ? " (CET)" : o === "+02:00" ? " (CEST)" : o === "+08:00" ? " (MYT, SGT)" : "") + "</option>";
    }).join("");
  }
  var STATUS = function (s) { return { pending: L("审核中", "Under review"), approved: L("已发布", "Published"), rejected: L("未通过", "Not approved") }[s] || s; };

  function dateRange(p) { return p.start + (p.end && p.end !== p.start ? " – " + p.end : ""); }

  /* ============================================================ programme rows */
  // One talk per line: date, start, end, room, kind, session, title, speakers (tab or comma separated, as copied from a spreadsheet).
  function csvCells(line) {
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
  function hhmm(t) { var m = /^(\d{1,2})[:.](\d{2})/.exec(String(t || "").trim()); return m && +m[1] < 24 ? CN.pad(+m[1]) + ":" + m[2] : null; }
  function parseProgramme(text) {
    var rows = [], errors = [];
    String(text || "").split(/\r?\n/).forEach(function (line, i) {
      if (!line.trim()) return;
      var cells = (line.indexOf("\t") >= 0 ? line.split("\t") : csvCells(line)).map(function (x) { return x.trim(); });
      if (/^(date|日期)$/i.test(cells[0])) return; // header row
      var date = (cells[0] || "").replace(/[/.]/g, "-"), st = hhmm(cells[1]), en = cells[2] ? hhmm(cells[2]) : "";
      var dm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date);
      if (!dm || !st || en === null || !cells[6]) { errors.push(i + 1); return; }
      date = dm[1] + "-" + CN.pad(+dm[2]) + "-" + CN.pad(+dm[3]);
      var kind = (cells[4] || "talk").toLowerCase();
      rows.push({ start: date + "T" + st, end: en ? date + "T" + en : "", room: cells[3] || "", kind: KINDS.indexOf(kind) >= 0 ? kind : "talk",
        session: cells[5] || "", title: cells[6], speakers: cells.slice(7).filter(Boolean).join(", ") });
    });
    return { rows: rows, errors: errors };
  }
  function programmeText(rows) {
    return (rows || []).map(function (t) {
      return [t.start.slice(0, 10), t.start.slice(11, 16), (t.end || "").slice(11, 16), t.room, t.kind, t.session, t.title, t.speakers].map(function (x) { return String(x || "").replace(/[\t\n]/g, " "); }).join("\t");
    }).join("\n");
  }
  var TEMPLATE = "date,start,end,room,kind,session,title,speakers\n" +
    "2027-03-02,09:00,09:30,Main Hall,session,Opening,Opening remarks,Conference Chair\n" +
    "2027-03-02,09:30,10:30,Main Hall,keynote,Keynote 1,\"Title of the keynote lecture\",Speaker Name (University)\n" +
    "2027-03-02,10:30,11:00,Foyer,break,,Coffee break,\n" +
    "2027-03-02,11:00,11:20,Room 2,talk,Session A,Title of a contributed talk,\"Author One, Author Two\"\n";

  /* ============================================================ #/organizers */
  CN.views.organizers = function (view) {
    var card = function (k, t, d) { return '<div class="org-card"><span class="org-num">' + k + "</span><h3>" + esc(t) + "</h3><p>" + esc(d) + "</p></div>"; };
    var tl = function (when, what, cls) { return '<li class="' + (cls || "") + '"><span>' + esc(when) + "</span><b>" + esc(what) + "</b></li>"; };
    var sample = '<aside class="org-sample" aria-label="' + esc(L("示例", "Example")) + '"><p class="org-sample-tag">' + esc(L("会议页面示例", "Example of a listing")) + "</p>" +
      '<div class="org-sample-card"><div class="org-sample-top"><b>ICXS 2027</b><span class="org-badge">' + esc(L("主办方提供", "From the organizers")) + "</span></div>" +
      "<p>" + esc(L("国际示例科学大会", "International Conference on Example Science")) + '</p><p class="muted small">' + esc(L("2027 年 8 月 10–12 日 · 吉隆坡", "10–12 August 2027 · Kuala Lumpur")) + "</p>" +
      '<ol class="org-sample-tl">' + tl(L("2 月 1 日", "1 Feb"), L("投稿开放", "Submissions open")) + tl(L("4 月 30 日", "30 Apr"), L("摘要截止", "Abstract deadline"), "due") +
      tl(L("5 月 31 日", "31 May"), L("录用通知", "Notification")) + tl(L("8 月 10 日", "10 Aug"), L("会议开幕", "Conference opens"), "event") + "</ol>" +
      '<p class="org-sample-foot">' + esc(L("128 位学者关注 · 日程 46 个报告", "128 scholars following · 46 talks in the programme")) + "</p></div></aside>";
    view.innerHTML = '<section class="org-hero"><div class="wrap org-hero-grid"><div><p class="eyebrow">' + esc(L("面向会议主办方", "FOR CONFERENCE ORGANIZERS")) + "</p>" +
      "<h1>" + (CN.lang === "zh" ? "在 Confeine<br>发布您的学术会议" : esc(L("在 Confeine 发布您的学术会议", "Present your conference on Confeine"))) + "</h1>" +
      '<p class="org-lead">' + esc(L("Confeine 帮助学者查找学术会议、跟踪投稿截止日期并安排参会。主办方可以在此登记会议、发布日程，并随时更新信息，让相关领域的学者及时获知。登记会议和学者使用均免费。",
        "Confeine helps scholars discover academic conferences, keep track of submission deadlines and plan their attendance. Organizers can list their conference, publish the programme and keep the details current, so that scholars in the field are informed in good time. Listing a conference is free of charge, as is Confeine for scholars.")) + "</p>" +
      '<div class="row-actions"><a class="btn sun" href="#/submit">' + esc(L("登记会议", "Submit a conference")) + '</a><a class="btn ghost" href="#org-find">' + esc(L("更新已收录的会议", "Update an existing listing")) + "</a></div></div>" + sample + "</div></section>" +
      '<div class="wrap page"><section class="org-benefits">' +
      '<div class="org-benefit"><h3>' + esc(L("触达相关领域的学者", "Reach scholars in your field")) + "</h3><p>" + esc(L("会议按学科、地区和月份展示。关注该会议或该研究方向的学者，会在投稿开放时和截止日期前收到提醒。",
        "Conferences are listed by discipline, region and month. Scholars who follow the conference or its field are reminded when submissions open and before each deadline.")) + "</p></div>" +
      '<div class="org-benefit"><h3>' + esc(L("日程与变更通知", "Programme and change notices")) + "</h3><p>" + esc(L("发布日程后，参会者可以收藏报告、生成个人日程；报告时间或会场调整时，收藏者会立即收到通知。",
        "Once the programme is published, attendees can save talks to a personal schedule. When a talk changes time or room, everyone who saved it is notified at once.")) + "</p></div>" +
      '<div class="org-benefit"><h3>' + esc(L("会后的学术讨论", "Discussion after each talk")) + "</h3><p>" + esc(L("每个报告都有独立的讨论区，报告人确认身份后可以上传讲稿、回答提问，讨论在会后延续。",
        "Each talk has its own discussion thread. Speakers can confirm their talk, share slides and answer questions, so the exchange continues after the conference.")) + "</p></div></section>" +
      '<section class="org-steps"><h2>' + esc(L("登记流程", "How it works")) + '</h2><div class="org-step-row">' +
      card("1", L("上传会议材料", "Upload your documents"), L("上传征稿启事、会议手册或日程，或提供会议官网。我们将据此整理出会议信息，您只需核对。", "Upload the call for papers, brochure or programme, or give the conference website. We prepare the listing from them; you only need to check it.")) +
      card("2", L("人工审核", "Review"), L("我们将对照会议官网核实信息，审核结果会通过站内通知和邮件告知您。", "We verify the details against the official website and inform you of the outcome by notification and email.")) +
      card("3", L("发布与更新", "Publication and updates"), L("审核通过后会议即在 Confeine 展示。主办方身份经确认后，您可随时提交更新。", "Once approved, the conference appears on Confeine. When your organizing role is confirmed, you may submit updates at any time.")) +
      '</div></section><section class="panel org-find" id="org-find"><h2>' + esc(L("会议已经收录？", "Already listed?")) + '</h2><p class="muted">' +
      esc(L("搜索您的会议，补充简介、投稿时间线和日程，或更正有误的信息。", "Search for your conference to add an overview, the submission timeline and the programme, or to correct any details.")) + "</p>" +
      '<input type="search" id="org-q" placeholder="' + esc(L("会议简称或全称", "Conference acronym or full name")) + '"><ul class="prog-results" id="org-results"></ul></section>' +
      '<p class="muted small org-policy">' + esc(L("我们仅收录由学会、大学及正规学术机构主办的会议，商业办会公司及掠夺性会议不予收录。主办方的联系邮箱仅用于审核，不会在网站上公开。",
        "We list conferences organized by learned societies, universities and recognised academic institutions. Commercial and predatory conferences are not accepted. The contact email you provide is used for verification only and is never shown on the site.")) + "</p></div>";
    var t = null;
    $("#org-q").addEventListener("input", function (e) {
      clearTimeout(t);
      var qv = e.target.value.trim();
      t = setTimeout(function () {
        if (qv.length < 2) { $("#org-results").innerHTML = ""; return; }
        CN.api("GET", "/api/search?q=" + encodeURIComponent(qv)).then(function (j) {
          $("#org-results").innerHTML = j.items.filter(function (c) { return c._status !== "past"; }).slice(0, 8).map(function (c) {
            return '<li><a href="#/submit?conf=' + encodeURIComponent(c.id) + '"><b>' + esc(c.acronym + " " + c.year) + "</b> " + esc(c.name) + ' <span class="muted small">' + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</span></a></li>";
          }).join("") || '<li class="muted">' + esc(L("未找到该会议，您可以直接登记。", "No match found. You are welcome to submit it as a new conference.")) + "</li>";
        });
      }, 250);
    });
    var hashLink = view.querySelector('a[href="#org-find"]');
    hashLink.addEventListener("click", function (e) { e.preventDefault(); $("#org-find").scrollIntoView({ behavior: "smooth" }); setTimeout(function () { $("#org-q").focus(); }, 300); });
  };

  /* ============================================================ #/submit */
  CN.views.submit = function (view, query) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/submit" + (query.toString() ? "?" + query.toString() : "")); return; }
    var confId = query.get("conf"), sid = query.get("sid");
    view.innerHTML = '<div class="wrap page"><div class="boot"><span class="boot-sun"></span></div></div>';
    var loading = confId ? CN.api("GET", "/api/submissions/listed/" + encodeURIComponent(confId)).then(function (j) { return { mode: "update", data: j.data, listed: j.listed, conf: j.conf, pendingId: j.pending_id, manager: j.manager }; })
      : sid ? CN.api("GET", "/api/submissions/" + encodeURIComponent(sid)).then(function (s) {
        if (s.status !== "pending") { location.hash = "#/submit"; throw new Error("reviewed"); }
        return { mode: s.kind === "edit" ? "update" : "new", data: s.data, conf: s.conf, pendingId: s.id, sid: s.id, docs: s.docs || [] };
      })
      : query.get("manual") ? Promise.resolve({ mode: "new", data: {} })
      : CN.api("GET", "/api/submissions/mine").then(function (j) { return { mode: "new", data: {}, start: j.ai }; });
    loading.then(function (st) { if (st.start) start(view); else render(view, st); }).catch(function (e) { if (e.message !== "reviewed") view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(CN.errText(e)) + "</h3></div></div>"; });
  };

  var KIND = { pdf: "PDF", docx: "Word", pptx: "PowerPoint", image: L("图片", "Image"), text: L("文本", "Text") };
  // The note above a form that was filled in from the organizer's documents.
  function aiBanner(ai, docs) {
    if (!ai) return "";
    var failed = (ai.sources || []).filter(function (x) { return !x.ok; });
    var n = docs.length, site = (ai.sources || []).some(function (x) { return x.ok && x.pages; });
    var from = L((n ? n + " 份材料" : "") + (n && site ? "和" : "") + (site ? "会议官网" : "") || "您提供的文字",
      (n ? n + (n === 1 ? " document" : " documents") : "") + (n && site ? " and " : "") + (site ? "the conference website" : "") || "the text you provided");
    return '<section class="ai-banner"><span class="ai-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg></span><div>' +
      "<b>" + esc(L("已根据{from}整理出初稿", "Draft prepared from {from}", { from: from })) + "</b>" +
      "<p>" + esc(L("请逐项核对。标有“请核对”的内容在材料中不够明确，请特别留意；材料中没有的内容留空即可，审核通过后仍可补充。", "Please check each section. Items marked \u201cPlease check\u201d were unclear in the material and need particular attention. Anything the material does not cover can be left blank and added after approval.")) + "</p>" +
      (failed.length ? '<p class="ai-failed">' + esc(L("以下内容未能读取：", "Could not be read: ") + failed.map(function (x) { return x.name; }).join(", ")) + "</p>" : "") +
      (ai.already ? '<p class="ai-failed">' + esc(L("该会议可能已经收录：", "This conference may already be listed: ") + ai.already.acronym + " " + ai.already.year) + ' <a href="#/submit?conf=' + encodeURIComponent(ai.already.id) + '">' + esc(L("改为更新已收录的会议", "Update the existing listing instead")) + "</a></p>" : "") +
      "</div></section>";
  }
  // Highlight the fields the reader was unsure about.
  function markUnsure(fm, unsure) {
    var CHECK = L("请核对", "Please check");
    unsure.forEach(function (k) {
      var el = k === "deadlines" ? fm.querySelector('[name="dl-abstract"]') : k === "fees" ? fm.querySelector(".fee-block") : k === "talks" ? fm.programme
        : k === "field" ? fm.querySelector(".fieldpick") : fm.querySelector('[name="' + k + '"]');
      if (!el) return;
      var box = k === "deadlines" || k === "talks" ? el.closest(".sub-sec") : k === "fees" ? el : el.closest(".f");
      if (!box || box.classList.contains("ai-check")) return;
      box.classList.add("ai-check");
      var tag = '<em class="ai-tag">' + esc(CHECK) + "</em>";
      var head = k === "deadlines" || k === "talks" ? box.querySelector(".sub-sec-head h2") : box.querySelector("span");
      if (head) head.insertAdjacentHTML("beforeend", " " + tag);
    });
  }

  /* ============================================================ #/submit: start from documents */
  var MAX_FILES = 8, MAX_BYTES = 20 * 1024 * 1024;
  var DOC_ACCEPT = ".pdf,.docx,.pptx,.jpg,.jpeg,.png,.webp,.heic,.txt,application/pdf,image/*";
  function fileKind(f) {
    var n = (f.name || "").toLowerCase();
    if (/\.pdf$/.test(n) || f.type === "application/pdf") return "PDF";
    if (/\.docx$/.test(n)) return "Word";
    if (/\.pptx$/.test(n)) return "PowerPoint";
    if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/.test(n)) return L("图片", "Image");
    if (/\.(txt|csv|md)$/.test(n)) return L("文本", "Text");
    if (/\.(doc|ppt)$/.test(n)) return "old";
    return "";
  }
  function sizeText(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  // Phone photos are large: send at most 2400 px on the long side as JPEG (the reader does not need more).
  function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || (file.size < 2.5 * 1048576 && !/png/.test(file.type))) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var img = new Image(), u = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
        if (k === 1 && file.size < 2.5 * 1048576) { URL.revokeObjectURL(u); resolve(file); return; }
        var c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(function (b) { resolve(b ? new File([b], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file); }, "image/jpeg", 0.86);
      };
      img.onerror = function () { URL.revokeObjectURL(u); resolve(file); };
      img.src = u;
    });
  }

  function start(view) {
    var files = []; // { file, kind, state: "up" | "ok" | "bad", id, err }
    var step = function (n, t, d) { return '<li><span class="sub-n">' + n + "</span><div><b>" + esc(t) + "</b><p>" + esc(d) + "</p></div></li>"; };
    view.innerHTML = '<div class="wrap page sub-page sub-start"><div class="page-head"><p class="eyebrow">' + esc(L("面向会议主办方", "FOR ORGANIZERS")) + "</p><h1>" + esc(L("登记会议", "Submit a conference")) + '</h1><p class="muted">' +
      esc(L("无需逐项填写。请上传您已有的会议材料，我们将据此整理出完整的会议信息，供您核对后提交。", "There is no need to fill in a long form. Upload the material you already have, and we will prepare the listing for you to check and submit.")) + "</p></div>" +
      '<div class="sub-layout"><div class="sub-form" id="start-main"><section class="panel start-card" id="start-card">' +
      '<label class="drop" id="drop"><input type="file" id="docs-in" multiple accept="' + DOC_ACCEPT + '" hidden>' +
      '<span class="drop-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 17v-6"/><path d="m9.5 13.5 2.5-2.5 2.5 2.5"/></svg></span>' +
      "<b>" + esc(L("上传会议材料", "Upload your conference documents")) + "</b>" +
      '<span class="muted">' + esc(L("征稿启事、会议手册、海报或会议日程均可。将文件拖到此处，或点击选择。", "A call for papers, brochure, poster or programme. Drag the files here or click to choose them.")) + "</span>" +
      '<span class="drop-types">PDF · Word · PowerPoint · ' + esc(L("图片或照片", "images or photos")) + " · " + esc(L("最多 8 个文件", "up to 8 files")) + "</span></label>" +
      '<ul class="doc-list" id="doc-list"></ul>' +
      '<label class="f wide start-link"><span>' + esc(L("会议官网（选填）", "Conference website (optional)")) + '</span><input type="url" id="start-link" placeholder="https://" autocomplete="url"><small>' +
      esc(L("如有官网，我们也会读取其中的征稿、重要日期和注册页面。", "If there is a website, we will also read its call for papers, important dates and registration pages.")) + "</small></label>" +
      '<details class="start-paste"><summary>' + esc(L("或粘贴文字，例如邮件中的会议通知", "Or paste text, for example a conference announcement from an email")) + '</summary><textarea id="start-text" rows="6" maxlength="20000"></textarea></details>' +
      '<div class="sub-alert" id="start-alert" hidden></div>' +
      '<div class="start-go"><button class="btn sun" id="start-go" type="button" disabled>' + esc(L("整理会议信息", "Prepare my listing")) + '</button><a class="linkbtn" href="#/submit?manual=1">' + esc(L("我想自己填写表格", "I prefer to fill in the form myself")) + "</a></div>" +
      "</section></div>" +
      '<aside class="sub-aside"><div class="panel sub-help"><h3>' + esc(L("登记流程", "How it works")) + '</h3><ol class="start-steps">' +
      step("1", L("上传已有材料", "Upload what you have"), L("任何格式、任何语言的会议材料均可，无需另行整理。", "Documents in any common format or language; there is nothing to prepare.")) +
      step("2", L("核对整理结果", "Check the draft"), L("约一至两分钟后，表格将自动填好。投稿截止与会议日期分开列出，请核对并修改。", "In a minute or two the form is filled in for you, with submission deadlines kept apart from the conference dates. Correct anything as needed.")) +
      step("3", L("提交审核", "Submit for review"), L("我们核实后发布，并通过站内通知和邮件告知您。", "We verify the details, publish the listing and inform you by notification and email.")) + "</ol>" +
      '<p class="muted small">' + esc(L("您上传的材料仅用于整理会议信息和审核，不会公开。登记会议免费。", "Your documents are used only to prepare the listing and for our review; they are not published. Listing a conference is free of charge.")) + "</p></div>" +
      '<div class="panel" id="my-subs-box"><h3>' + esc(L("我的提交", "My submissions")) + '</h3><ul class="sub-mine" id="my-subs"><li class="muted">…</li></ul></div></aside></div></div>';
    mySubmissions();

    var list = $("#doc-list"), go = $("#start-go");
    function draw() {
      list.innerHTML = files.map(function (x, i) {
        return '<li class="doc ' + x.state + '"><span class="doc-kind">' + esc(x.kind) + '</span><span class="doc-name">' + esc(x.file.name) + '<small>' +
          esc(x.state === "up" ? L("正在上传…", "Uploading…") : x.state === "bad" ? x.err : sizeText(x.file.size)) + '</small></span><button type="button" class="linkbtn small muted" data-rm="' + i + '" aria-label="' + esc(L("移除", "Remove")) + '">✕</button></li>';
      }).join("");
      var busy = files.some(function (x) { return x.state === "up"; });
      go.disabled = busy || !(files.some(function (x) { return x.state === "ok"; }) || $("#start-link").value.trim() || $("#start-text").value.trim());
    }
    function add(fl) {
      Array.prototype.forEach.call(fl, function (f) {
        if (files.length >= MAX_FILES) { CN.toast(L("最多上传 8 个文件", "You can upload up to 8 files"), "bad"); return; }
        var kind = fileKind(f), x = { file: f, kind: kind || "?", state: "up" };
        files.push(x);
        if (kind === "old") { x.kind = f.name.split(".").pop().toUpperCase(); x.state = "bad"; x.err = L("请另存为 PDF、.docx 或 .pptx 后上传", "Please save it as PDF, .docx or .pptx first"); return; }
        if (!kind) { x.state = "bad"; x.err = L("不支持此文件类型", "This file type is not supported"); return; }
        if (f.size > MAX_BYTES) { x.state = "bad"; x.err = L("文件超过 20 MB", "The file exceeds 20 MB"); return; }
        shrink(f).then(function (small) {
          x.sent = small;
          return CN.api("POST", "/api/submissions/docs?name=" + encodeURIComponent(f.name), undefined, small);
        }).then(function (j) { x.state = "ok"; x.id = j.id; draw(); })
          .catch(function (err) { x.state = "bad"; x.err = err.code === "unsupported_document" ? L("无法读取此文件", "This file could not be read") : CN.errText(err); draw(); });
      });
      draw();
    }
    $("#docs-in").addEventListener("change", function (e) { add(e.target.files); e.target.value = ""; });
    var drop = $("#drop");
    ["dragenter", "dragover"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { if (e.dataTransfer && e.dataTransfer.files) add(e.dataTransfer.files); });
    list.addEventListener("click", function (e) { var b = e.target.closest("[data-rm]"); if (b) { files.splice(+b.dataset.rm, 1); draw(); } });
    $("#start-link").addEventListener("input", draw);
    $("#start-text").addEventListener("input", draw);

    go.addEventListener("click", function () {
      var link = $("#start-link").value.trim();
      if (link && !/^https?:\/\//i.test(link)) link = "https://" + link;
      var ok = files.filter(function (x) { return x.state === "ok"; });
      var card = $("#start-card");
      var stages = [L("正在读取材料", "Reading your documents"), L("识别会议日期、地点与投稿截止", "Finding the dates, venue and deadlines"), L("撰写会议简介", "Writing the overview"), L("填写登记表", "Filling in the form")];
      $("#start-alert").hidden = true;
      card.hidden = true;
      card.insertAdjacentHTML("afterend", '<section class="panel start-reading" id="start-reading"><span class="boot-sun" aria-hidden="true"></span><h2>' + esc(L("正在整理会议信息", "Preparing your listing")) + '</h2><p class="muted">' +
        esc(L("通常需要一至两分钟，请勿关闭此页面。", "This usually takes one to two minutes. Please keep this page open.")) + '</p><ol class="reading-steps">' +
        stages.map(function (t, i) { return '<li class="' + (i ? "" : "on") + '">' + esc(t) + "</li>"; }).join("") + "</ol></section>");
      var n = 0, timer = setInterval(function () {
        var li = document.querySelectorAll("#start-reading .reading-steps li");
        if (li.length && n < li.length - 1) { li[n].className = "done"; n++; li[n].className = "on"; }
      }, 14000);
      CN.api("POST", "/api/submissions/draft", { docs: ok.map(function (x) { return x.id; }), link: link, text: $("#start-text").value }).then(function (j) {
        clearInterval(timer);
        if (!document.body.contains(card)) return; // the person has left the page
        var image = ok.filter(function (x) { return x.kind === L("图片", "Image"); })[0];
        render(view, { mode: "new", data: j.draft, ai: { unsure: j.unsure, sources: j.sources, summary: j.summary, already: j.already_listed, image: image ? image.sent || image.file : null }, docs: j.docs });
        window.scrollTo(0, 0);
      }).catch(function (err) {
        clearInterval(timer);
        var r = $("#start-reading"); if (r) r.remove();
        card.hidden = false;
        var a = $("#start-alert");
        a.innerHTML = "<p>" + esc(err.code === "nothing_readable" ? L("未能读取所提供的材料或网站。请上传会议文件，或直接填写表格。", "We could not read the documents or the website provided. Please upload the conference documents, or fill in the form yourself.")
          : err.code === "ai_unavailable" ? L("自动整理功能暂不可用，请直接填写表格。", "Automatic preparation is not available at the moment. Please fill in the form yourself.")
          : L("整理未能完成，请稍后重试，或直接填写表格。", "The listing could not be prepared. Please try again shortly, or fill in the form yourself.")) +
          '</p><a class="btn small" href="#/submit?manual=1">' + esc(L("填写表格", "Fill in the form")) + "</a>";
        a.hidden = false;
      });
    });
  }

  function render(view, st) {
    var d = st.data || {}, dl = d.deadlines || {}, upd = st.mode === "update";
    if (!d.deadlines && d.deadline) dl = { paper: d.deadline };
    var origText = programmeText(d.talks);
    var title = upd ? L("更新会议信息", "Update a conference listing") : st.sid ? L("修改提交内容", "Edit your submission") : L("登记会议", "Submit a conference");
    var ai = st.ai || null, docs = st.docs || [];
    var intro = ai ? L("我们已根据您提供的材料填好下列信息。请逐项核对，修改有误之处后提交审核。", "We have filled in the details below from the material you provided. Please check each section, correct anything that is not right, and submit it for review.")
      : upd ? L("以下为目前展示的信息。请修改或补充后提交，审核通过后将更新到会议页面。", "The form shows the details currently listed. Please revise or complete them and submit; the conference page is updated once the changes are approved.")
      : L("请填写会议的基本信息。带 * 的为必填项，其余内容可在审核通过后继续补充。", "Please provide the details of the conference. Fields marked * are required; everything else can be added after approval.");
    function inp(name, label, attrs, opts) {
      opts = opts || {};
      return '<label class="f' + (opts.wide ? " wide" : "") + '"><span>' + esc(label) + "</span><input name=\"" + name + '" ' + (attrs || "") + ' value="' + esc(d[name] || opts.value || "") + '">' + (opts.hint ? "<small>" + esc(opts.hint) + "</small>" : "") + "</label>";
    }
    function sec(n, h, p, body) {
      return '<section class="panel sub-sec"><header class="sub-sec-head"><span class="sub-n">' + n + "</span><div><h2>" + esc(h) + "</h2>" + (p ? '<p class="muted small">' + esc(p) + "</p>" : "") + "</div></header>" +
        '<div class="form-grid">' + body + "</div></section>";
    }
    function feeRow(x) {
      x = x || { label: "", amount: "", tags: [] };
      return '<div class="fee-row"><input name="fee-label" maxlength="120" value="' + esc(x.label) + '" placeholder="' + esc(L("类别名称，例如：国际报告人（每篇论文）", "Category, e.g. International presenter (per paper)")) + '" aria-label="' + esc(L("类别", "Category")) + '">' +
        '<select name="fee-for" aria-label="' + esc(L("适用对象", "Applies to")) + '">' + FEE_FOR().map(function (t) { return '<option value="' + t[0] + '"' + ((x.tags[0] || "") === t[0] ? " selected" : "") + ">" + esc(t[1]) + "</option>"; }).join("") + "</select>" +
        '<input name="fee-amount" type="number" min="0" step="any" value="' + esc(x.amount === "" ? "" : String(x.amount)) + '" placeholder="' + esc(L("金额", "Amount")) + '" aria-label="' + esc(L("金额", "Amount")) + '"></div>';
    }
    var fees = d.fees || null, feeItems = fees ? fees.items.slice() : [];
    while (feeItems.length < 3) feeItems.push(null);
    var feeHtml = '<div class="f wide fee-block"><span>' + esc(L("注册费（选填）", "Registration fees (optional)")) + '</span><small class="muted">' +
      esc(L("请按官网公布的金额填写。参会者在“出行准备”中估算预算时将直接使用这些金额。", "Please enter the rates as published on the official website. Participants planning their trip will see these rates in their budget.")) + "</small>" +
      '<label class="fee-cur"><span>' + esc(L("币种", "Currency")) + '</span><select name="fee-currency">' + FEE_CURS.map(function (c) {
        return "<option" + (c === ((fees && fees.currency) || "USD") ? " selected" : "") + ">" + c + "</option>"; }).join("") + "</select></label>" +
      '<div id="fee-rows">' + feeItems.map(feeRow).join("") + '</div><button type="button" class="linkbtn small" id="fee-add">' + esc(L("添加一项", "Add a rate")) + "</button></div>";
    var tzList = []; try { tzList = Intl.supportedValuesOf("timeZone"); } catch (e) { tzList = []; }
    var tzSel = '<label class="f"><span>' + esc(L("日程时区", "Time zone of the programme")) + '</span><select name="tz"><option value="">' + esc(L("按举办国家确定", "Determined by the host country")) + "</option>" +
      tzList.map(function (z) { return '<option value="' + esc(z) + '"' + (z === d.tz ? " selected" : "") + ">" + esc(z.replace(/_/g, " ")) + "</option>"; }).join("") + "</select></label>";
    var aside = '<aside class="sub-aside"><div class="panel sub-help"><h3>' + esc(L("审核说明", "About the review")) + "</h3><ul>" +
      "<li>" + esc(L("我们将对照会议官网核实日期、地点和主办单位。", "We verify the dates, venue and organizing body against the official website.")) + "</li>" +
      "<li>" + esc(L("投稿时间线会与会议日期分开展示，关注者将在投稿开放和截止前收到提醒。", "The submission timeline is shown separately from the conference dates, and followers are reminded before each deadline.")) + "</li>" +
      "<li>" + esc(L("日程可在会议临近时再补充；调整后，收藏了相关报告的学者会收到通知。", "The programme may be added closer to the conference; when it changes, scholars who saved the affected talks are notified.")) + "</li>" +
      "<li>" + esc(L("联系邮箱仅用于审核，不会公开。", "Your contact email is used for verification only and is never published.")) + "</li></ul>" +
      '<a class="small" href="#/organizers">' + esc(L("了解主办方服务 →", "Information for organizers →")) + "</a></div>" +
      (docs.length ? '<div class="panel"><h3>' + esc(L("随附材料", "Your documents")) + '</h3><ul class="doc-list compact">' + docs.map(function (x) {
        return '<li class="doc ok"><span class="doc-kind">' + esc(KIND[x.kind] || x.kind) + '</span><span class="doc-name"><a href="/api/submission-docs/' + x.id + '" target="_blank" rel="noopener">' + esc(x.name) + "</a></span></li>"; }).join("") +
        '</ul><p class="muted small">' + esc(L("将随提交一并发送给审核人员，不会公开。", "Sent to the reviewers with your submission; not published.")) + "</p></div>" : "") +
      '<div class="panel" id="my-subs-box"><h3>' + esc(L("我的提交", "My submissions")) + '</h3><ul class="sub-mine" id="my-subs"><li class="muted">…</li></ul></div></aside>';

    view.innerHTML = '<div class="wrap page sub-page"><div class="page-head"><p class="eyebrow">' + esc(upd ? (st.conf ? st.conf.acronym + " " + st.conf.year : "") : L("面向会议主办方", "FOR ORGANIZERS")) + "</p><h1>" + esc(title) + '</h1><p class="muted">' + esc(intro) + "</p>" +
      (st.pendingId && upd ? '<p class="sub-note">' + esc(L("您已提交过修改，正在审核中。再次提交将替换之前的内容。", "You have already proposed changes, which are under review. Submitting again replaces them.")) + "</p>" : "") + "</div>" +
      '<div class="sub-layout"><form id="sub-form" class="sub-form" novalidate>' +
      '<div class="sub-alert" id="sub-alert" hidden></div>' + aiBanner(ai, docs) +
      sec("1", L("会议概况", "The conference"), "",
        inp("acronym", L("简称 *", "Acronym *"), 'required maxlength="30" placeholder="ICAFS"' + (upd ? " readonly" : ""), { hint: upd ? L("简称和学科由 Confeine 维护，如需更正请在备注中说明。", "The acronym and field are maintained by Confeine; please mention any correction in the note.") : L("不含年份", "Without the year") }) +
        '<div class="f"><span>' + esc(L("学科 *", "Field *")) + "</span>" + CN.fieldPicker(d.field ? d.field + (d.sub ? ":" + d.sub : "") : "", { required: true }) + "</div>" +
        inp("name", L("会议全称 *", "Full name *"), 'required maxlength="200"', { wide: true }) +
        inp("organizer", L("主办单位", "Organizing body"), 'maxlength="160" placeholder="' + esc(L("学会、大学或研究机构", "Society, university or research institution")) + '"', { wide: true }) +
        '<label class="f wide"><span>' + esc(L("会议简介", "Overview")) + '</span><textarea name="about" rows="6" maxlength="3000" placeholder="' +
        esc(L("会议的宗旨、主要议题、面向的研究者，以及往届规模等。", "The aims and main topics of the conference, who it is for, and the scale of past editions.")) + '">' + esc(d.about || "") + '</textarea><small class="muted">' + esc(L("段落之间空一行。以“- ”开头的行显示为列表；“主旨演讲嘉宾：姓名（单位）、姓名（单位）”这样的写法会自动排成名单。",
          "Leave a blank line between paragraphs. Lines starting with \u201c- \u201d appear as a list, and \u201cKeynote speakers: Name (Institution), Name (Institution)\u201d is laid out as a list of speakers.")) + '</small><small id="about-count"></small></label>' +
        '<label class="f wide"><span>' + esc(L("宣传图片", "Banner image")) + '</span><input type="file" name="poster" accept="image/png,image/jpeg,image/webp"><small>' +
        esc(L("横版图片效果最佳，不超过 6 MB。", "A landscape image works best, up to 6 MB.") + (d.image ? " " + L("已上传一张图片；如需更换，请重新选择。", "An image is already on file; choose a new one to replace it.") : "")) + "</small>" +
          (ai && ai.image ? '<label class="f-check"><input type="checkbox" id="use-doc-image" checked><span>' + esc(L("使用已上传的图片“{name}”", "Use the uploaded image “{name}”", { name: ai.image.name })) + "</span></label>" : "") + "</label>") +
      sec("2", L("日期与地点", "Dates and venue"), "",
        inp("start", L("开幕日期 *", "Opening day *"), 'type="date" required') + inp("end", L("闭幕日期 *", "Closing day *"), 'type="date" required') +
        '<label class="f"><span>' + esc(L("举办形式", "Format")) + '</span><select name="mode">' + [["in-person", L("线下", "In person")], ["hybrid", L("线上线下结合", "Hybrid")], ["online", L("线上", "Online")]].map(function (m) {
          return '<option value="' + m[0] + '"' + (d.mode === m[0] ? " selected" : "") + ">" + esc(m[1]) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f"><span>' + esc(L("国家 / 地区", "Country or region")) + '</span><select name="country"><option value="">—</option>' + CN.countryOptions(d.country || "") + "</select></label>" +
        inp("city", L("城市", "City"), 'maxlength="80"') +
        inp("venue", L("会场", "Venue"), 'maxlength="160" placeholder="' + esc(L("例如：吉隆坡会议中心", "e.g. Kuala Lumpur Convention Centre")) + '"')) +
      sec("3", L("投稿时间线", "Submission timeline"), L("这些日期将与会议日期分开展示。如尚未确定，可暂时留空。", "These dates are shown separately from the conference dates. Leave any that are not yet fixed blank."),
        DL.map(function (k) {
          var v = String(dl[k[0]] || ""), day = v.slice(0, 10), time = v.slice(11, 16);
          return '<div class="f"><span>' + esc(k[1]) + '</span><div class="dl-pair"><input type="date" name="dl-' + k[0] + '" value="' + esc(day) + '" aria-label="' + esc(k[1]) + '">' +
            '<input type="time" name="dlt-' + k[0] + '" value="' + esc(time) + '" aria-label="' + esc(L("时间（选填）", "Time (optional)")) + '"></div></div>';
        }).join("") +
        '<label class="f"><span>' + esc(L("截止时间所用时区", "Time zone of the deadlines")) + '</span><select name="dl_tz">' + tzOptions(d.dl_tz || "") + "</select></label>" +
        '<p class="muted small wide">' + esc(L("请按征稿启事填写时间和时区；只填日期时，按所选时区当天 23:59 截止。未注明时区的征稿通常采用 AoE（UTC−12）。",
          "Enter the time and time zone given in the call for papers. A date without a time closes at 23:59 in the chosen zone. Calls that state no zone usually use AoE (UTC−12).")) + "</p>") +
      sec("4", L("官方链接", "Official links"), "",
        inp("link", docs.length ? L("会议官网", "Official website") : L("会议官网 *", "Official website *"), 'type="url"' + (docs.length ? "" : " required") + ' placeholder="https://"',
          { wide: true, hint: docs.length ? L("如无官网可留空，审核时将以您提供的材料为准。", "If there is no website, leave this blank; we will review the listing against your documents.") : "" }) +
        inp("cfp_link", L("征稿启事页面", "Call for papers"), 'type="url" placeholder="https://"') + inp("reg_link", L("注册页面", "Registration page"), 'type="url" placeholder="https://"') + feeHtml) +
      sec("5", L("会议日程（选填）", "Programme (optional)"), L("日程常在会前甚至会议当天调整，可以先不填，确定后再补充，之后也可随时更新。可从 Excel 或 Google 表格直接复制粘贴，也可上传 CSV 文件，时间按会议当地时间填写。", "Programmes often change shortly before or even during a conference, so this section may be left blank and completed or updated later. Paste rows from Excel or Google Sheets, or upload a CSV file; times are in the conference's local time."),
        '<p class="prog-format wide"><span class="muted small">' + esc(L("每行一个报告，列依次为：", "One talk per row, with the columns: ")) + "</span><code>date, start, end, room, kind, session, title, speakers</code> " +
        '<a class="small" download="programme-template.csv" href="data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE) + '">' + esc(L("下载模板", "Download the template")) + "</a></p>" +
        '<label class="f wide"><textarea name="programme" rows="7" spellcheck="false" class="mono-in" placeholder="2027-03-02, 09:30, 10:30, Main Hall, keynote, Keynote 1, Title of the lecture, Speaker Name">' + esc(origText) + "</textarea></label>" +
        '<div class="prog-tools wide"><label class="btn ghost small upload-btn">' + esc(L("上传 CSV 文件", "Upload a CSV file")) + '<input type="file" id="prog-file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden></label><span class="muted small" id="prog-status"></span></div>' +
        '<div class="prog-preview wide" id="prog-preview"></div>' + tzSel +
        '<p class="muted small">' + esc(L("类型可填：talk、keynote、panel、poster、workshop、tutorial、session、break、social。", "Kinds: talk, keynote, panel, poster, workshop, tutorial, session, break, social.")) + "</p>") +
      sec("6", L("您与会议的关系", "Your role"), L("确认主办方身份后，您可以直接更新该会议的信息。", "Once your organizing role is confirmed, you can keep this conference up to date yourself."),
        '<label class="f wide"><span>' + esc(L("身份", "Role")) + '</span><select name="role">' + ROLES.map(function (r) { return '<option value="' + r[0] + '"' + ((d.role || "") === r[0] ? " selected" : "") + ">" + esc(r[1]) + "</option>"; }).join("") + "</select></label>" +
        '<div class="wide form-grid sub-contact" id="sub-contact">' +
        inp("contact_name", L("联系人姓名", "Contact name"), 'maxlength="120"', { value: CN.me.name }) +
        inp("contact_email", L("机构邮箱 *", "Institutional email *"), 'type="email" maxlength="200"', { value: CN.me.work_email || "", hint: L("建议使用主办单位邮箱，便于核实身份；不会公开。", "Preferably an address at the organizing institution, to help us verify your role. It is not published.") }) + "</div>" +
        '<label class="f wide"><span>' + esc(L("给审核人员的备注", "Note to the reviewers")) + '</span><textarea name="note" rows="2" maxlength="1000">' + esc(d.note || "") + "</textarea></label>") +
      '<div class="sub-submit"><p class="muted small">' + esc(L("提交即表示您确认所填信息真实准确，并有权代表主办方发布。", "By submitting, you confirm that the information is accurate and that you may publish it on behalf of the organizers.")) + "</p>" +
      '<button class="btn sun" type="submit">' + esc(upd ? L("提交修改，等待审核", "Submit changes for review") : st.sid ? L("保存修改", "Save changes") : L("提交审核", "Submit for review")) + "</button></div>" +
      "</form>" + aside + "</div></div>";

    var fm = $("#sub-form");
    if (ai) markUnsure(fm, ai.unsure || []);
    if (upd) Array.prototype.forEach.call(fm.querySelectorAll(".fieldpick select"), function (s) { s.disabled = true; });
    var count = function () { var n = fm.about.value.length; $("#about-count").textContent = n ? n + " / 3000" : ""; };
    fm.about.addEventListener("input", count); count();
    var roleChange = function () { $("#sub-contact").hidden = !fm.role.value; };
    fm.role.addEventListener("change", roleChange); roleChange();

    // Programme preview
    var parsed = { rows: [], errors: [] };
    function preview() {
      parsed = parseProgramme(fm.programme.value);
      var p = parsed, box = $("#prog-preview");
      if (!p.rows.length && !p.errors.length) { $("#prog-status").textContent = ""; box.innerHTML = ""; return; }
      var days = {}; p.rows.forEach(function (r) { days[r.start.slice(0, 10)] = 1; });
      $("#prog-status").textContent = CN.Lp(p.rows.length, "{n} 个报告", "{n} item", "{n} items") + " · " + CN.Lp(Object.keys(days).length, "{n} 天", "{n} day", "{n} days");
      box.innerHTML = (p.errors.length ? '<p class="sub-err">' + esc(L("第 {lines} 行无法识别（需要日期、开始时间和标题）。", "Line {lines} could not be read: each row needs a date, a start time and a title.", { lines: p.errors.slice(0, 8).join(CN.lang === "zh" ? "、" : ", ") + (p.errors.length > 8 ? "…" : "") })) + "</p>" : "") +
        (p.rows.length ? '<div class="table-scroll"><table class="stable prog-mini"><thead><tr><th>' + esc(L("日期", "Date")) + "</th><th>" + esc(L("时间", "Time")) + "</th><th>" + esc(L("会场", "Room")) + "</th><th>" + esc(L("标题", "Title")) + "</th></tr></thead><tbody>" +
          p.rows.slice(0, 6).map(function (r) {
            return "<tr><td>" + esc(r.start.slice(0, 10)) + "</td><td>" + esc(r.start.slice(11) + (r.end ? "–" + r.end.slice(11) : "")) + "</td><td>" + esc(r.room) + '</td><td><b>' + esc(r.title) + "</b>" +
              (r.kind !== "talk" ? ' <span class="chip">' + esc(r.kind) + "</span>" : "") + (r.speakers ? "<br><small class=\"muted\">" + esc(r.speakers) + "</small>" : "") + "</td></tr>";
          }).join("") + "</tbody></table></div>" + (p.rows.length > 6 ? '<p class="muted small">' + esc(L("另有 {x1} 条", "and {x1} more", { x1: (p.rows.length - 6) })) + "</p>" : "") : "");
    }
    fm.programme.addEventListener("input", preview); preview();
    $("#prog-file").addEventListener("change", function (e) {
      var file = e.target.files[0]; if (!file) return;
      if (file.size > 1024 * 1024) { CN.toast(L("文件不能超过 1 MB", "The file must not exceed 1 MB"), "bad"); return; }
      var r = new FileReader();
      r.onload = function () { fm.programme.value = String(r.result || "").replace(/^﻿/, ""); preview(); };
      r.readAsText(file);
    });

    function alertBox(html) { var a = $("#sub-alert"); a.innerHTML = html; a.hidden = !html; if (html) a.scrollIntoView({ behavior: "smooth", block: "center" }); }

    $("#fee-add").addEventListener("click", function () { if ($("#fee-rows").children.length < 12) $("#fee-rows").insertAdjacentHTML("beforeend", feeRow()); });
    function feeBody() {
      var items = [];
      Array.prototype.forEach.call($("#fee-rows").children, function (r) {
        var label = r.querySelector('[name="fee-label"]').value.trim(), amount = r.querySelector('[name="fee-amount"]').value, t = r.querySelector('[name="fee-for"]').value;
        if (label && amount !== "") {
          var old = (fees ? fees.items : []).filter(function (x) { return x.label === label; })[0];
          items.push(Object.assign({ label: label, amount: +amount, tags: t ? [t] : [] }, old && old.label_zh ? { label_zh: old.label_zh } : {}));
        }
      });
      return items.length ? { currency: fm["fee-currency"].value, items: items } : null;
    }

    fm.addEventListener("submit", function (e) {
      e.preventDefault();
      alertBox("");
      var fs = (fm.fieldsub.value || "").split(":"), poster = fm.poster.files[0];
      if (!poster && $("#use-doc-image") && $("#use-doc-image").checked) poster = ai.image;
      if (!fm.acronym.value.trim() || !fm.name.value.trim() || !fs[0] || !fm.start.value || (!fm.link.value.trim() && !docs.length && !upd)) {
        alertBox("<p>" + esc(docs.length || upd ? L("请填写简称、全称、学科和开幕日期。", "Please complete the acronym, full name, field and opening day.")
          : L("请填写简称、全称、学科、开幕日期和会议官网。", "Please complete the acronym, full name, field, opening day and official website.")) + "</p>"); return;
      }
      if (fm.role.value && !fm.contact_email.value.trim()) { alertBox("<p>" + esc(L("请填写机构邮箱，以便核实主办方身份。", "Please provide your institutional email so that we can verify your role.")) + "</p>"); return; }
      if (parsed.errors.length) { alertBox("<p>" + esc(L("日程中有无法识别的行，请修改后再提交。", "Some programme rows could not be read. Please correct them before submitting.")) + "</p>"); return; }
      var deadlines = {}; DL.forEach(function (k) { var v = fm["dl-" + k[0]].value, t = fm["dlt-" + k[0]].value; if (v) deadlines[k[0]] = v + (t ? " " + t.slice(0, 5) : ""); });
      var body = { acronym: fm.acronym.value, name: fm.name.value, organizer: fm.organizer.value, field: fs[0], sub: fs[1] || "", mode: fm.mode.value,
        start: fm.start.value, end: fm.end.value || fm.start.value, city: fm.city.value, country: fm.country.value, venue: fm.venue.value, about: fm.about.value,
        link: fm.link.value, cfp_link: fm.cfp_link.value, reg_link: fm.reg_link.value, deadlines: deadlines, dl_tz: fm.dl_tz.value, role: fm.role.value,
        contact_name: fm.role.value ? fm.contact_name.value : "", contact_email: fm.role.value ? fm.contact_email.value : "", note: fm.note.value, tz: fm.tz.value, fees: feeBody() };
      // Send the programme only when it was changed here, so an update leaves the listed programme alone otherwise.
      if (fm.programme.value.trim() !== origText.trim() || ((st.sid || ai) && parsed.rows.length)) body.talks = parsed.rows;
      if (st.mode === "update" && st.conf) body.conf_id = st.conf.id;
      if (docs.length && !st.sid) body.docs = docs.map(function (x) { return x.id; });
      var btn = fm.querySelector('button[type="submit"]'); btn.disabled = true;
      var send = st.sid ? CN.api("PUT", "/api/submissions/" + st.sid, body) : CN.api("POST", "/api/submissions", body);
      send.then(function (s) {
        return poster ? CN.api("POST", "/api/submissions/" + s.id + "/poster", undefined, poster).then(function () { return s; }) : s;
      }).then(function (s) {
        if (s.status === "approved") { CN.reloadData(); CN.toast(L("已发布", "Published")); location.hash = "#/c/" + encodeURIComponent(s.conf_id); return; }
        done(view, s, upd);
      }).catch(function (err) {
        btn.disabled = false;
        var info = err.info || {};
        if (err.code === "already_listed" && info.conf_id) {
          alertBox("<p>" + esc(L("该会议已收录。您可以直接补充或更正它的信息。", "This conference is already listed. You can add to or correct its details instead.")) + '</p><a class="btn small" href="#/submit?conf=' + encodeURIComponent(info.conf_id) + '">' + esc(L("更新已收录的会议", "Update the existing listing")) + "</a>");
        } else if (err.code === "invalid_programme_row" && info.row) {
          alertBox("<p>" + esc(L("日程第 {row} 行有误：请检查日期和时间是否在会议期间，结束时间是否晚于开始时间。", "Programme row {row} is not valid: please check that the times are correct and that the end follows the start.", { row: info.row })) + "</p>");
        } else alertBox("<p>" + esc(CN.errText(err)) + "</p>");
      });
    });

    mySubmissions();
  }

  // My submissions and the conferences I organize (the side panel of #/submit).
  function mySubmissions() {
    CN.api("GET", "/api/submissions/mine").then(function (j) {
      var managed = j.managed.map(function (c) {
        return '<li class="sub-managed"><span><b>' + esc(c.acronym + " " + c.year) + "</b><small>" + esc(L("我是主办方", "You organize this conference")) + '</small></span><a class="linkbtn small" href="#/submit?conf=' + encodeURIComponent(c.id) + '">' + esc(L("更新", "Update")) + "</a></li>";
      }).join("");
      var subs = j.submissions.map(function (s) {
        var d = s.data;
        return '<li><span><b>' + esc(d.acronym + " " + d.start.slice(0, 4)) + '</b><small>' + esc((s.kind === "edit" ? L("信息更新", "Update") : L("新会议", "New listing")) + " · " + dateRange(d)) + "</small>" +
          (s.review_note ? '<small class="sub-review-note">' + esc(L("审核意见：", "Reviewer's note: ") + s.review_note) + "</small>" : "") + '</span><span class="sub-acts"><span class="chip st-' + s.status + '">' + esc(STATUS(s.status)) + "</span>" +
          (s.status === "pending" ? '<a class="linkbtn small" href="#/submit?sid=' + s.id + '">' + esc(L("修改", "Edit")) + '</a><button class="linkbtn small muted" data-withdraw="' + s.id + '">' + esc(L("撤回", "Withdraw")) + "</button>" : "") +
          (s.status === "approved" && s.conf_id ? '<a class="linkbtn small" href="#/c/' + encodeURIComponent(s.conf_id) + '">' + esc(L("查看", "View")) + "</a>" : "") + "</span></li>";
      }).join("");
      $("#my-subs").innerHTML = managed + subs || '<li class="muted small">' + esc(L("暂无提交记录", "You have not submitted anything yet.")) + "</li>";
    });
    $("#my-subs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-withdraw]"); if (!b) return;
      CN.api("DELETE", "/api/submissions/" + b.dataset.withdraw).then(function () { b.closest("li").remove(); CN.toast(L("已撤回", "Withdrawn")); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    });
  }

  function done(view, s, upd) {
    var d = s.data;
    view.innerHTML = '<div class="wrap page narrow"><section class="panel sub-done"><span class="sub-done-mark">✓</span><h1>' + esc(upd ? L("修改已提交", "Your changes have been submitted") : L("感谢您的提交", "Thank you for your submission")) + "</h1>" +
      '<p class="lead">' + esc(L("“{acronym} {slice}”已进入审核。我们将对照会议官网核实信息，审核结果会通过站内通知和邮件告知您。", "{acronym} {slice} is now under review. We will verify the details against the official website and let you know the outcome by notification and email.", { acronym: d.acronym, slice: d.start.slice(0, 4) })) + "</p>" +
      (s.talks ? '<p class="muted">' + esc(L("随附日程 {talks} 条，将在审核通过后一并发布。", "The programme you provided ({talks} items) will be published together with the listing.", { talks: s.talks })) + "</p>" : "") +
      '<div class="row-actions"><a class="btn" href="#/submit?sid=' + s.id + '">' + esc(L("继续修改", "Continue editing")) + '</a><a class="btn ghost" href="#/submit">' + esc(L("登记另一场会议", "Submit another conference")) + '</a><a class="btn ghost" href="#/">' + esc(L("返回会议列表", "Back to conferences")) + "</a></div></section></div>";
    window.scrollTo(0, 0);
  }
})();
