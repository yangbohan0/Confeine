/* My conference record: my talks, documents for reimbursement, notes and ideas (server/records.js).
   CN.records.conf(el, c)        the "My record" tab of a conference page
   CN.records.profileTalks(el, u) talks on a scholar's profile
   CN.records.programmeTools     claim buttons and the printed-programme import used by the schedule (assets/onsite.js)
   CN.views.records              #/records, every conference I keep a record of */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;
  var R = CN.records = {};

  if (CN.addErrors) CN.addErrors({
    unsupported_file: ["仅支持 PDF、JPG、PNG 或 WebP 文件", "Only PDF, JPG, PNG and WebP files are supported"],
    ai_unavailable: ["自动识别暂未开通，请手动填写", "Automatic reading is not available at the moment. Please enter the details manually."],
    ai_busy: ["识别服务繁忙，请稍后重试", "The reading service is busy. Please try again shortly."],
    ai_failed: ["暂时无法识别该文件，请稍后重试", "The file could not be read at the moment. Please try again later."],
    ai_unreadable: ["未能识别文件内容，请换一张更清晰的照片", "The content could not be read. Please try a clearer photo."],
    nothing_read: ["未能从文件中识别出日程，请换一张更清晰的照片或上传 PDF", "No programme items could be read. Please try a clearer photo or upload the PDF."],
    programme_exists: ["该会议已有日程", "This conference already has a programme"],
    programme_outside_dates: ["有日程的日期不在本会议会期内，请确认上传的是本会议的日程，或修改日期", "Some items fall outside this conference's dates. Please check that this is the programme for this conference, or correct the dates."],
    missing_tz: ["请选择会议当地时区", "Please choose the conference's local time zone"],
    claim_rejected: ["该认领未通过审核", "This claim was not approved"],
    too_many_claims: ["待审核的认领过多，请等待审核", "You have too many claims awaiting review"],
    not_your_talk: ["只有已确认的报告人可以编辑", "Only the confirmed speaker can edit this talk"],
    invalid_amount: ["金额格式不正确，例如 450.00", "Please enter an amount such as 450.00"],
    invalid_currency: ["币种请使用三位字母代码，例如 MYR、USD", "Please use a three-letter currency code such as MYR or USD"],
    invalid_date: ["日期格式不正确", "Please enter a valid date"],
    empty_note: ["请填写内容", "Please enter some text"],
    no_documents: ["尚未上传文件", "No documents have been uploaded yet"],
    too_many_files: ["文件数量已达上限", "You have reached the maximum number of files"],
  });

  var KIND = {
    registration: L("注册确认", "Registration"), invoice: L("发票", "Invoice"), receipt: L("付款收据", "Receipt"), certificate: L("参会证明", "Certificate"),
    itinerary: L("行程单据", "Itinerary"), acceptance: L("录用通知", "Acceptance letter"), other: L("其他", "Other"),
  };
  var NOTE_KIND = { note: L("笔记", "Note"), reference: L("文献线索", "Literature"), idea: L("合作灵感", "Collaboration idea") };

  function fmtDay(d) {
    if (!d) return "";
    var x = new Date(d.length === 10 ? d + "T00:00:00Z" : d);
    return CN.intl ? CN.dateStr(x, "ymd", true) : CN.lang === "zh" ? x.getUTCFullYear() + "年" + (x.getUTCMonth() + 1) + "月" + x.getUTCDate() + "日" : x.getUTCDate() + " " + CN.MON[x.getUTCMonth()] + " " + x.getUTCFullYear();
  }
  function when(t) {
    try {
      var o = { timeZone: t.tz || "UTC" };
      var day = new Intl.DateTimeFormat(CN.dateLocale(), Object.assign({ weekday: "short", day: "numeric", month: "short" }, o)).format(new Date(t.start));
      var hm = function (s) { return new Intl.DateTimeFormat("en-GB", Object.assign({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, o)).format(new Date(s)); };
      return day + " " + hm(t.start) + "–" + hm(t.end);
    } catch (e) { return ""; }
  }
  function money(amount, cur) {
    if (!amount) return "";
    var n = Number(amount);
    return (cur ? cur + " " : "") + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function dialog(html, onClose) {
    var d = document.createElement("dialog");
    d.className = "report-dialog rec-dialog";
    d.innerHTML = '<form method="dialog" class="report-form">' + html + "</form>";
    document.body.appendChild(d);
    d.addEventListener("close", function () { var v = d.returnValue; if (onClose) onClose(v, d.querySelector("form")); d.remove(); });
    d.showModal();
    return d;
  }
  function pickFile(accept, cb) {
    var i = document.createElement("input");
    i.type = "file"; i.accept = accept || "application/pdf,image/png,image/jpeg,image/webp";
    i.addEventListener("change", function () { if (i.files[0]) cb(i.files[0]); });
    i.click();
  }

  /* ================================================================ talks */
  function talkRow(t, opts) {
    opts = opts || {};
    var c = t.conf ? CN.remember([t.conf])[0] : null;
    return '<li class="rec-talk">' + (opts.conf && c ? '<a href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c, "mini") + "</a>" : "") +
      "<div><p class=\"rec-talk-when\">" + esc((opts.conf && c ? c.acronym + " " + c.year + " · " : "") + when(t) + (t.room ? " · " + t.room : "")) + "</p>" +
      "<h3>" + esc(t.title) + "</h3>" +
      (t.claim === "pending" ? '<p class="muted small">' + esc(L("认领审核中：确认后将显示在您的主页上。", "Claim under review. Once confirmed, it will appear on your profile.")) + "</p>" : "") +
      '<p class="rec-talk-links">' + (t.topic_id ? '<a href="#/topic/' + t.topic_id + '">' + esc(L("讨论与讲稿", "Discussion and slides")) + "</a>" : "") +
      (t.link && CN.safeUrl(t.link) ? '<a href="' + esc(t.link) + '" target="_blank" rel="noopener">' + esc(L("论文", "Paper")) + " ↗</a>" : "") +
      (opts.edit && t.claim === "confirmed" ? '<button type="button" class="linkbtn small" data-edit-talk="' + t.id + '">' + esc(L("编辑摘要与论文链接", "Edit abstract and paper link")) + "</button>" : "") + "</p></div></li>";
  }
  function editTalk(t, done) {
    dialog("<h2>" + esc(L("编辑我的报告", "Edit my talk")) + '</h2><p class="muted small">' + esc(t.title) + "</p>" +
      '<label class="f"><span>' + esc(L("摘要", "Abstract")) + '</span><textarea name="abstract" rows="6" maxlength="4000">' + esc(t.abstract || "") + "</textarea></label>" +
      '<label class="f"><span>' + esc(L("论文或预印本链接", "Paper or preprint link")) + '</span><input name="link" type="url" value="' + esc(t.link || "") + '" placeholder="https://doi.org/…"></label>' +
      '<p class="muted small">' + esc(L("报告题目、时间和会场由主办方维护。讲稿可在报告的讨论区上传。", "The title, time and room are maintained by the organizers. Slides can be uploaded in the talk's discussion thread.")) + "</p>" +
      '<div class="row-actions"><button class="btn" value="save">' + esc(L("保存", "Save")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div>",
    function (v, f) {
      if (v !== "save") return;
      CN.api("PUT", "/api/talks/" + t.id + "/mine", { abstract: f.abstract.value, link: f.link.value.trim() })
        .then(function () { CN.toast(L("已保存", "Saved")); if (done) done(); }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
    });
  }

  R.profileTalks = function (el, u) {
    if (!el) return;
    CN.api("GET", "/api/users/" + u.id + "/talks").then(function (j) {
      if (!j.talks.length) { el.innerHTML = ""; return; }
      el.innerHTML = '<section class="panel"><h2>' + esc(L("会议报告", "Conference talks")) + ' <small class="muted">' + j.talks.length + "</small></h2>" +
        '<ul class="rec-talks">' + j.talks.map(function (t) { return talkRow(t, { conf: true }); }).join("") + "</ul></section>";
    }).catch(function () { el.innerHTML = ""; });
  };

  /* ================================================================ schedule add-ons */
  // Speaker chips, "This is my talk", the attendee-programme notice, and reading a printed programme.
  R.programmeTools = function (c) {
    var T = { extras: { speakers: {}, mine: {}, source: "", can_import: false }, claimAll: false };
    // "This is my talk" appears where the speakers line carries the viewer's name; "I am presenting" shows it on every talk.
    var fold = function (s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); };
    function nameIn(speakers) {
      if (!CN.me) return false;
      var sp = " " + fold(speakers).replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
      return fold(CN.me.name).split(/[^\p{L}\p{N}]+/u).filter(function (p) { return p.length >= 3 || /[\u3400-\u9fff]/.test(p); }).some(function (p) { return sp.indexOf(" " + p + " ") >= 0 || (/[\u3400-\u9fff]/.test(p) && sp.indexOf(p) >= 0); });
    }
    T.load = function () {
      return CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/extras").then(function (j) { T.extras = j; return j; }).catch(function () { return T.extras; });
    };
    T.talkBits = function (t) {
      if (t.kind === "break" || t.kind === "social") return "";
      var sp = T.extras.speakers[t.id] || [], mine = T.extras.mine[t.id];
      return (sp.length ? '<span class="talk-onc">' + sp.map(function (u) { return '<a href="#/u/' + u.id + '">' + CN.avatar(u, 20) + esc(u.name) + "</a>"; }).join("") + "</span>" : "") +
        (mine === "confirmed" ? '<button type="button" class="linkbtn small" data-mytalk="' + t.id + '">' + esc(L("我的报告 · 编辑", "My talk · Edit")) + "</button>"
          : mine === "pending" ? '<span class="muted small">' + esc(L("认领审核中", "Claim under review")) + "</span>"
          : mine === "rejected" || !(T.claimAll || nameIn(t.speakers)) ? "" : '<button type="button" class="linkbtn small" data-claim="' + t.id + '">' + esc(L("这是我的报告", "This is my talk")) + "</button>");
    };
    T.notice = function () {
      return (CN.me && !T.claimAll ? '<p class="muted small claim-hint">' + esc(L("在本次会议做报告？", "Presenting at this conference? ")) + '<button type="button" class="linkbtn small" data-claim-all="1">' +
        esc(L("认领我的报告", "Claim your talk")) + "</button></p>" : "") + (T.extras.source === "attendee" ? '<p class="notice-line attendee-prog">' + esc(L("此日程由参会者根据纸质日程整理，尚待核实；如有出入，请以会议官方日程为准。",
        "This programme was transcribed by an attendee from the printed programme and has not yet been verified. Where it differs, the official programme prevails.")) + "</p>" : "");
    };
    T.importBox = function () {
      if (!T.extras.can_import) return "";
      return '<div class="prog-import"><h3>' + esc(L("手中有纸质日程？", "Have the printed programme?")) + "</h3><p>" +
        esc(L("拍下日程页或上传 PDF，系统将自动识别报告时间、题目和会场。您核对后即可发布，所有参会者都能收藏报告并收到提醒。",
          "Photograph the programme pages or upload the PDF. The times, titles and rooms are read automatically; once you have checked them, you can publish the programme so that every attendee can save talks and receive reminders.")) +
        '</p><div class="row-actions"><button type="button" class="btn sun" data-prog-upload="1">' + esc(L("上传日程照片或 PDF", "Upload a photo or PDF")) + "</button></div></div>";
    };
    // Clicks inside the schedule; returns true when handled.
    T.click = function (e, reload, talks) {
      var cl = e.target.closest("[data-claim]");
      if (cl) {
        if (!CN.requireLogin()) return true;
        var t = talks.filter(function (x) { return x.id === +cl.dataset.claim; })[0];
        dialog("<h2>" + esc(L("认领报告", "Claim this talk")) + '</h2><p class="small">' + esc(t ? t.title : "") + '</p><p class="muted small">' +
          esc(L("确认后，此报告将显示在您的个人主页上，您将成为该报告讨论区的报告人，可上传讲稿、回答提问。若您的姓名与日程中的报告人一致且账号已验证（工作邮箱或 OpenAlex），将立即确认；否则由我们人工核实。",
            "Once confirmed, the talk appears on your profile and you become the speaker in its discussion thread, where you can share slides and answer questions. If your name matches the listed speaker and your account is verified (work email or OpenAlex), the claim is confirmed at once; otherwise we verify it manually.")) + "</p>" +
          '<div class="row-actions"><button class="btn" value="ok">' + esc(L("这是我的报告", "This is my talk")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div>",
        function (v) {
          if (v !== "ok") return;
          CN.api("POST", "/api/talks/" + cl.dataset.claim + "/claim").then(function (j) {
            CN.toast(j.status === "confirmed" ? L("已确认，报告已显示在您的主页上", "Confirmed. The talk now appears on your profile.") : L("已提交，我们核实后将通知您", "Submitted. We will notify you once it has been verified."));
            T.load().then(reload);
          }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        });
        return true;
      }
      if (e.target.closest("[data-claim-all]")) { T.claimAll = true; reload(); CN.toast(L("请在日程中找到您的报告，选择“这是我的报告”", "Find your talk in the programme and choose “This is my talk”")); return true; }
      var mt = e.target.closest("[data-mytalk]");
      if (mt) { var tt = talks.filter(function (x) { return x.id === +mt.dataset.mytalk; })[0]; if (tt) editTalk(tt, reload); return true; }
      if (e.target.closest("[data-prog-upload]")) { if (CN.requireLogin()) pickFile(null, function (f) { readProgramme(f, reload); }); return true; }
      return false;
    };
    function shiftDay(day, n) { var t = Date.parse(String(day) + "T00:00:00Z"); return isNaN(t) ? "" : new Date(t + n * 864e5).toISOString().slice(0, 10); }
    function readProgramme(file, reload) {
      var d = dialog('<h2>' + esc(L("正在识别日程…", "Reading the programme…")) + '</h2><p class="muted">' + esc(L("通常需要半分钟到一分钟，请勿关闭此窗口。", "This usually takes 30 to 60 seconds. Please keep this window open.")) +
        '</p><div class="boot small"><span class="boot-sun"></span></div>');
      CN.api("POST", "/api/conferences/" + encodeURIComponent(c.id) + "/programme/read", undefined, file).then(function (j) {
        d.close(); review(j, reload);
      }).catch(function (err) { d.close(); CN.toast(CN.errText(err), "bad"); });
    }
    var KINDS = ["talk", "keynote", "panel", "poster", "workshop", "tutorial", "break", "social", "session"];
    function review(j, reload) {
      var rows = j.rows, tz = j.tz_known === false ? "" : j.tz;
      // Items outside the conference days (a day either side allowed) usually mean the wrong event or a misread date.
      var lo = shiftDay(j.start || c.start, -1), hi = shiftDay(j.end || c.end || c.start, 1);
      function outside(r) { var day = String(r.start || "").slice(0, 10); return day && (day < lo || day > hi); }
      function tzSelect() {
        var zones = []; try { zones = Intl.supportedValuesOf("timeZone"); } catch (e) { zones = []; }
        return '<label class="f prog-tz"><span>' + esc(L("会议当地时区", "Conference time zone")) + '</span><select name="tz" required><option value="">' + esc(L("请选择", "Please choose")) + "</option>" +
          zones.map(function (z) { return "<option" + (z === tz ? " selected" : "") + ">" + esc(z) + "</option>"; }).join("") + "</select></label>";
      }
      var d = document.createElement("dialog");
      d.className = "report-dialog rec-dialog prog-review";
      function draw() {
        var bad = rows.filter(outside).length;
        d.innerHTML = '<form method="dialog" class="report-form"><h2>' + esc(L("核对识别结果", "Check what was read")) + '</h2><p class="muted small">' +
          esc(j.tz_known === false ? L("共识别 {rows} 项。请对照纸质日程核对时间、题目和会场，修改或删除有误的行。时间为会议当地时间，请在下方选择时区。", "{rows} items were read. Please check the times, titles and rooms against the printed programme, and correct or remove any row. Times are in the conference's local time; please choose the time zone below.", { rows: rows.length }) :
            L("共识别 {rows} 项。请对照纸质日程核对时间、题目和会场，修改或删除有误的行。时间为会议当地时间（{tz}）。", "{rows} items were read. Please check the times, titles and rooms against the printed programme, and correct or remove any row. Times are in the conference's local time ({tz}).", { rows: rows.length, tz: j.tz })) + "</p>" +
          (bad ? '<p class="prog-warn" role="alert">' + esc(L("有 {bad} 项的日期不在本会议会期（{from} 至 {to}）内，已用红色标出。请确认上传的是本会议的日程；修改或删除这些行后才能发布。",
            "{bad} items fall outside this conference's dates ({from} to {to}) and are marked in red. Please check that this is the programme for this conference; correct or remove those rows before publishing.",
            { bad: bad, from: j.start || c.start, to: j.end || c.end || c.start })) + "</p>" : "") +
          (j.tz_known === false ? tzSelect() : "") +
          '<div class="prog-rows"><table><thead><tr><th>' + esc(L("开始", "Start")) + "</th><th>" + esc(L("结束", "End")) + "</th><th>" + esc(L("题目", "Title")) + "</th><th>" + esc(L("报告人", "Speakers")) + "</th><th>" +
          esc(L("会场", "Room")) + "</th><th>" + esc(L("类型", "Type")) + "</th><th></th></tr></thead><tbody>" + rows.map(function (r, i) {
            return '<tr data-i="' + i + '"' + (outside(r) ? ' class="prog-out"' : "") + '><td><input type="datetime-local" data-k="start" value="' + esc(r.start) + '"></td><td><input type="datetime-local" data-k="end" value="' + esc(r.end) + '"></td>' +
              '<td><input data-k="title" value="' + esc(r.title) + '"></td><td><input data-k="speakers" value="' + esc(r.speakers) + '"></td><td><input data-k="room" value="' + esc(r.room) + '"></td>' +
              '<td><select data-k="kind">' + KINDS.map(function (k) { return "<option" + (k === r.kind ? " selected" : "") + ">" + k + "</option>"; }).join("") + "</select></td>" +
              '<td><button type="button" class="linkbtn small" data-del="' + i + '" aria-label="' + esc(L("删除", "Remove")) + '">✕</button></td></tr>';
          }).join("") + "</tbody></table></div>" +
          '<label class="f-check"><input type="checkbox" name="ok" required><span>' + esc(L("我已核对，内容与纸质日程一致。发布后将标注为“参会者整理”，直至核实。",
            "I have checked these rows against the printed programme. Once published, it is marked as transcribed by an attendee until verified.")) + "</span></label>" +
          '<div class="row-actions"><button class="btn" value="publish">' + esc(L("发布日程", "Publish the programme")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div></form>";
      }
      draw();
      d.addEventListener("input", function (e) { var tr = e.target.closest("tr[data-i]"); if (tr && e.target.dataset.k) rows[+tr.dataset.i][e.target.dataset.k] = e.target.value; });
      d.addEventListener("change", function (e) { var tr = e.target.closest("tr[data-i]"); if (tr && e.target.dataset.k) rows[+tr.dataset.i][e.target.dataset.k] = e.target.value; });
      d.addEventListener("click", function (e) { var x = e.target.closest("[data-del]"); if (x) { rows.splice(+x.dataset.del, 1); draw(); } });
      d.addEventListener("change", function (e) {
        if (e.target.name === "tz") { tz = e.target.value; return; }
        if (e.target.dataset.k === "start") { var tr = e.target.closest("tr[data-i]"); if (tr) tr.classList.toggle("prog-out", outside(rows[+tr.dataset.i])); }
      });
      // Keep the dialog open while something still needs fixing.
      d.addEventListener("submit", function (e) {
        if (e.submitter && e.submitter.value === "cancel") return;
        var msg = rows.some(outside) ? CN.errText({ code: "programme_outside_dates" }) : j.tz_known === false && !tz ? CN.errText({ code: "missing_tz" }) : "";
        if (msg) { e.preventDefault(); CN.toast(msg, "bad"); }
      });
      d.addEventListener("close", function () {
        if (d.returnValue === "publish" && rows.length) {
          CN.api("POST", "/api/conferences/" + encodeURIComponent(c.id) + "/programme/contribute", { tz: tz || j.tz, rows: rows }).then(function (r) {
            CN.toast(L("已发布 {added} 项日程，感谢您的整理", "{added} items published. Thank you for transcribing the programme.", { added: r.added }));
            T.load().then(reload);
          }).catch(function (err) { CN.toast(CN.errText(err) + (err.info && err.info.row ? " (" + L("第 {row} 行", "row {row}", { row: err.info.row }) + ")" : ""), "bad"); });
        }
        d.remove();
      });
      document.body.appendChild(d);
      d.showModal();
    }
    return T;
  };

  /* ================================================================ the conference record tab */
  R.conf = function (el, c) {
    if (!CN.me) {
      el.innerHTML = '<div class="empty"><h3>' + esc(L("登录后可使用参会档案", "Sign in to keep your conference record")) + "</h3><p>" +
        esc(L("集中保存报名凭证、发票和参会证明，一键导出报销材料；记录笔记、文献线索和合作灵感。仅您本人可见。",
          "Keep registration confirmations, invoices and certificates in one place and export them for reimbursement; record notes, literature leads and collaboration ideas. Visible only to you.")) +
        '</p><div class="row-actions"><a class="btn" href="#/login">' + esc(L("登录", "Sign in")) + "</a></div></div>";
      return;
    }
    var data = null, talks = [], noteKind = "note", filter = "all", person = null;
    el.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    function load() {
      return Promise.all([CN.api("GET", "/api/records/" + encodeURIComponent(c.id)), CN.api("GET", "/api/conferences/" + encodeURIComponent(c.id) + "/programme").catch(function () { return { talks: [] }; })])
        .then(function (r) { data = r[0]; talks = r[1].talks.filter(function (t) { return t.kind !== "break" && t.kind !== "social"; }); render(); })
        .catch(function (e) { el.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    function fileRow(f) {
      return '<tr><td><span class="doc-kind k-' + esc(f.kind) + '">' + esc(KIND[f.kind] || f.kind) + "</span>" + (f.sensitive ? '<span class="doc-warn" title="' +
        esc(L("该文件可能含有护照号、身份证号或完整银行卡号，建议遮盖后重新上传。", "This file may show a passport, ID or full card number. Consider covering it and uploading again.")) + '">!</span>' : "") + "</td>" +
        '<td><b>' + esc(f.title || f.name) + "</b><small>" + esc([f.issuer, fmtDay(f.date)].filter(Boolean).join(" · ")) + "</small>" + (f.note ? '<small class="muted">' + esc(f.note) + "</small>" : "") +
        '<span class="doc-act"><a href="' + esc(CN.asset ? CN.asset(f.url) : f.url) + '" target="_blank" rel="noopener">' + esc(L("查看", "View")) + '</a><button type="button" class="linkbtn small" data-fedit="' + f.id + '">' +
        esc(L("编辑", "Edit")) + '</button><button type="button" class="linkbtn small muted" data-fdel="' + f.id + '">' + esc(L("删除", "Delete")) + "</button></span></td>" +
        '<td class="num">' + esc(money(f.amount, f.currency)) + "</td></tr>";
    }
    function noteItem(n) {
      var ref = n.ref;
      return '<li class="rec-note k-' + n.kind + (n.done ? " done" : "") + '"><p class="rec-note-meta"><span class="note-kind">' + esc(NOTE_KIND[n.kind]) + "</span>" +
        (n.talk ? "<span>" + esc(n.talk.title) + "</span>" : "") + "<time>" + esc(fmtDay(n.created_at)) + "</time></p>" +
        (ref ? '<p class="rec-ref">' + (ref.url && CN.safeUrl(ref.url) ? '<a href="' + esc(ref.url) + '" target="_blank" rel="noopener">' + esc(ref.title) + "</a>" : "<b>" + esc(ref.title) + "</b>") +
          (ref.authors || ref.venue || ref.year ? "<small>" + esc([ref.authors, ref.venue, ref.year].filter(Boolean).join(" · ")) + "</small>" : "") + "</p>" : "") +
        (n.body ? '<p class="rec-note-body">' + esc(n.body) + "</p>" : "") +
        (n.person || n.follow_up ? '<p class="rec-note-foot">' + (n.person ? '<a href="#/u/' + n.person.id + '">' + CN.avatar(n.person, 22) + esc(n.person.name) + "</a>" : "") +
          (n.follow_up ? '<span class="rec-follow' + (!n.done && n.follow_up <= new Date().toISOString().slice(0, 10) ? " due" : "") + '">' + esc(L("跟进：", "Follow up: ") + fmtDay(n.follow_up)) + "</span>" : "") + "</p>" : "") +
        '<p class="rec-note-act">' + (n.follow_up ? '<button type="button" class="linkbtn small" data-ndone="' + n.id + '">' + esc(n.done ? L("标为未完成", "Mark as open") : L("标为已跟进", "Mark as done")) + "</button>" : "") +
        '<button type="button" class="linkbtn small muted" data-ndel="' + n.id + '">' + esc(L("删除", "Delete")) + "</button></p></li>";
    }
    function composer() {
      var tabs = ["note", "reference", "idea"].map(function (k) { return '<button type="button" class="' + (noteKind === k ? "on" : "") + '" data-nk="' + k + '">' + esc(NOTE_KIND[k]) + "</button>"; }).join("");
      return '<form class="rec-compose" id="rec-compose"><div class="seg-pill small">' + tabs + "</div>" +
        (noteKind === "reference" ? '<label class="f"><span>' + esc(L("DOI 或论文题目", "DOI or paper title")) + '</span><input name="ref" maxlength="500" placeholder="10.1145/… ' + esc(L("或题目", "or a title")) + '"></label>' : "") +
        '<label class="f"><span>' + esc(noteKind === "idea" ? L("合作设想", "The idea") : noteKind === "reference" ? L("备注（选填）", "Comment (optional)") : L("笔记", "Note")) + '</span><textarea name="body" rows="3" maxlength="4000" placeholder="' +
        esc(noteKind === "idea" ? L("例如：与对方合作整理多语种数据集，会后一周内发邮件联系", "e.g. Build a multilingual dataset together; email within a week of the conference") : noteKind === "reference" ? "" : L("记录报告中的要点、问题与启发", "Key points, questions and insights from the talks")) + '"></textarea></label>' +
        '<div class="rec-compose-row">' + (talks.length ? '<label class="f"><span>' + esc(L("关联报告（选填）", "Talk (optional)")) + '</span><select name="talk_id"><option value="">—</option>' +
          talks.map(function (t) { return '<option value="' + t.id + '">' + esc(t.title.length > 70 ? t.title.slice(0, 67) + "…" : t.title) + "</option>"; }).join("") + "</select></label>" : "") +
        (noteKind === "idea" ? '<label class="f rec-person"><span>' + esc(L("相关学者（选填，对方不会收到通知）", "Scholar (optional; they are not notified)")) + '</span><input name="person_q" autocomplete="off" value="' + esc(person ? person.name : "") + '" placeholder="' + esc(L("输入姓名搜索", "Search by name")) + '"><ul class="rec-person-list" id="rec-person-list"></ul></label>' +
          '<label class="f"><span>' + esc(L("跟进日期（选填）", "Follow-up date (optional)")) + '</span><input type="date" name="follow_up"></label>' : "") + "</div>" +
        '<div class="row-actions"><button class="btn small" type="submit">' + esc(L("保存", "Save")) + '</button><span class="muted small">' + esc(L("笔记仅您本人可见。", "Notes are visible only to you.")) + "</span></div></form>";
    }
    function render() {
      var files = data.files, notes = data.notes;
      var tot = Object.keys(data.totals).map(function (k) { return money(String(data.totals[k]), k); }).join(" · ");
      var shown = notes.filter(function (n) { return filter === "all" || n.kind === filter; });
      el.innerHTML = '<div class="rec-grid"><div class="rec-main">' +
        '<section class="panel"><div class="panel-head"><h2>' + esc(L("会议笔记", "Notes")) + '</h2><span class="muted small">' + esc(L("笔记、文献线索与合作灵感", "Notes, literature leads and collaboration ideas")) + "</span></div>" +
        composer() +
        (notes.length ? '<div class="rec-filter">' + ["all", "note", "reference", "idea"].map(function (k) {
          var n = k === "all" ? notes.length : notes.filter(function (x) { return x.kind === k; }).length;
          return '<button type="button" class="' + (filter === k ? "on" : "") + '" data-nf="' + k + '">' + esc(k === "all" ? L("全部", "All") : NOTE_KIND[k]) + " <b>" + n + "</b></button>";
        }).join("") + "</div>" + '<ul class="rec-notes">' + shown.map(noteItem).join("") + "</ul>" : '<p class="muted small">' + esc(L("会中随手记录，会后在此回顾。", "Take notes during the conference and review them here afterwards.")) + "</p>") +
        "</section></div>" +
        '<aside class="rec-side">' +
        '<section class="panel"><div class="panel-head"><h2>' + esc(L("我的报告", "My talks")) + "</h2></div>" +
        (data.talks.length ? '<ul class="rec-talks">' + data.talks.map(function (t) { return talkRow(t, { edit: true }); }).join("") + "</ul>" :
          '<p class="muted small">' + esc(L("在本次会议做报告？在“日程”中找到您的报告，选择“这是我的报告”，即可显示在您的主页上。", "Presenting at this conference? Find your talk in the Schedule and choose “This is my talk” to show it on your profile.")) +
          ' <a href="#/c/' + encodeURIComponent(c.id) + '?tab=schedule">' + esc(L("前往日程", "Open the schedule")) + "</a></p>") + "</section>" +
        '<section class="panel rec-docs"><div class="panel-head"><h2>' + esc(L("报销与归档", "Reimbursement and archive")) + '</h2><button type="button" class="btn sun small" id="doc-up">' + esc(L("上传文件", "Upload")) + "</button></div>" +
        '<p class="muted small">' + esc(L("注册确认、发票、收据、参会证明、行程单和录用通知。可拍照或上传 PDF" + (data.ai ? "，金额与日期将自动识别" : "") + "。仅您本人可见。",
          "Registration confirmations, invoices, receipts, certificates, itineraries and acceptance letters. Take a photo or upload a PDF" + (data.ai ? "; amounts and dates are read automatically" : "") + ". Visible only to you.")) + "</p>" +
        (files.length ? '<div class="doc-table"><table><tbody>' + files.map(fileRow).join("") + "</tbody></table></div>" +
          (tot ? '<p class="doc-total">' + esc(L("费用合计：", "Total expenses: ")) + "<b>" + esc(tot) + "</b></p>" : "") +
          '<div class="row-actions"><a class="btn ghost small" href="' + esc((CN.API || "") + "/api/records/" + encodeURIComponent(c.id) + "/export") + '">' + esc(L("下载全部（ZIP，含费用清单）", "Download all (ZIP with expense summary)")) + "</a></div>"
          : '<div class="doc-empty"><p>' + esc(L("尚未上传文件。建议在报名、付款和领取证明后随手上传，报销时一次导出。", "No documents yet. Upload each one as you register, pay and receive certificates, then export them together for your claim.")) + "</p></div>") +
        "</section></aside></div>";
    }
    function uploadDoc(file) {
      var t = CN.toast((data.ai ? L("正在上传并识别…", "Uploading and reading…") : L("正在上传…", "Uploading…")));
      CN.api("POST", "/api/records/" + encodeURIComponent(c.id) + "/files?name=" + encodeURIComponent(file.name), undefined, file).then(function (j) {
        if (j.ai_error) CN.toast(L("已上传，未能自动识别，请手动填写金额", "Uploaded. The details could not be read; please enter them manually."));
        else CN.toast(j.file.read_by_ai ? L("已上传并识别，请核对金额与日期", "Uploaded and read. Please check the amount and date.") : L("已上传", "Uploaded"));
        if (j.file.sensitive) CN.toast(L("该文件可能含有证件号或完整卡号，建议遮盖后重新上传", "This file may show an ID or full card number. Consider covering it and uploading again."), "bad");
        return load().then(function () { if (!j.file.read_by_ai) editFile(j.file); });
      }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    }
    function editFile(f) {
      dialog("<h2>" + esc(L("文件信息", "Document details")) + '</h2><p class="muted small">' + esc(f.name) + "</p>" +
        '<div class="form-grid two"><label class="f"><span>' + esc(L("类型", "Type")) + '</span><select name="kind">' + Object.keys(KIND).map(function (k) { return '<option value="' + k + '"' + (k === f.kind ? " selected" : "") + ">" + esc(KIND[k]) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f"><span>' + esc(L("日期", "Date")) + '</span><input type="date" name="date" value="' + esc(f.date) + '"></label>' +
        '<label class="f wide"><span>' + esc(L("说明", "Description")) + '</span><input name="title" maxlength="160" value="' + esc(f.title) + '" placeholder="' + esc(L("例如：会议注册费", "e.g. Conference registration fee")) + '"></label>' +
        '<label class="f wide"><span>' + esc(L("开具方", "Issued by")) + '</span><input name="issuer" maxlength="160" value="' + esc(f.issuer) + '"></label>' +
        '<label class="f"><span>' + esc(L("金额", "Amount")) + '</span><input name="amount" inputmode="decimal" value="' + esc(f.amount) + '" placeholder="450.00"></label>' +
        '<label class="f"><span>' + esc(L("币种", "Currency")) + '</span><input name="currency" maxlength="3" value="' + esc(f.currency) + '" placeholder="MYR"></label>' +
        '<label class="f wide"><span>' + esc(L("备注", "Note")) + '</span><input name="note" maxlength="500" value="' + esc(f.note) + '"></label></div>' +
        '<div class="row-actions"><button class="btn" value="save">' + esc(L("保存", "Save")) + '</button><button class="btn ghost" value="cancel" formnovalidate>' + esc(L("取消", "Cancel")) + "</button></div>",
      function (v, form) {
        if (v !== "save") return;
        CN.api("PUT", "/api/records/files/" + f.id, { kind: form.kind.value, date: form.date.value, title: form.title.value, issuer: form.issuer.value,
          amount: form.amount.value.trim(), currency: form.currency.value.trim(), note: form.note.value })
          .then(function () { CN.toast(L("已保存", "Saved")); load(); }).catch(function (e) { CN.toast(CN.errText(e), "bad"); });
      });
    }
    var searchT = null;
    el.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-nk]"))) { noteKind = b.dataset.nk; person = null; render(); return; }
      if ((b = e.target.closest("[data-nf]"))) { filter = b.dataset.nf; render(); return; }
      if (e.target.closest("#doc-up")) { pickFile(null, uploadDoc); return; }
      if ((b = e.target.closest("[data-fedit]"))) { editFile(data.files.filter(function (f) { return f.id === +b.dataset.fedit; })[0]); return; }
      if ((b = e.target.closest("[data-fdel]"))) {
        if (!confirm(L("确定删除该文件吗？", "Delete this document?"))) return;
        CN.api("DELETE", "/api/records/files/" + b.dataset.fdel).then(load).catch(function (err) { CN.toast(CN.errText(err), "bad"); }); return;
      }
      if ((b = e.target.closest("[data-ndel]"))) {
        if (!confirm(L("确定删除这条记录吗？", "Delete this entry?"))) return;
        CN.api("DELETE", "/api/records/notes/" + b.dataset.ndel).then(load); return;
      }
      if ((b = e.target.closest("[data-ndone]"))) {
        var n = data.notes.filter(function (x) { return x.id === +b.dataset.ndone; })[0];
        CN.api("PUT", "/api/records/notes/" + n.id, { done: !n.done }).then(load); return;
      }
      if ((b = e.target.closest("[data-pick]"))) {
        person = { id: +b.dataset.pick, name: b.dataset.name };
        var inp = el.querySelector("[name=person_q]"); if (inp) inp.value = person.name;
        $("#rec-person-list").innerHTML = ""; return;
      }
      if ((b = e.target.closest("[data-edit-talk]"))) { var t = data.talks.filter(function (x) { return x.id === +b.dataset.editTalk; })[0]; if (t) editTalk(t, load); }
    });
    el.addEventListener("input", function (e) {
      if (e.target.name !== "person_q") return;
      person = null;
      var v = e.target.value.trim();
      clearTimeout(searchT);
      searchT = setTimeout(function () {
        var box = $("#rec-person-list"); if (!box) return;
        if (v.length < 2) { box.innerHTML = ""; return; }
        CN.api("GET", "/api/users?q=" + encodeURIComponent(v)).then(function (j) {
          box.innerHTML = j.users.filter(function (u) { return u.id !== CN.me.id; }).slice(0, 6).map(function (u) {
            return '<li><button type="button" data-pick="' + u.id + '" data-name="' + esc(u.name) + '">' + CN.avatar(u, 24) + "<span>" + esc(u.name) + "<small>" + esc(u.institution || "") + "</small></span></button></li>";
          }).join("");
        });
      }, 250);
    });
    el.addEventListener("submit", function (e) {
      if (e.target.id !== "rec-compose") return;
      e.preventDefault();
      var f = e.target, body = { kind: noteKind, body: f.body.value.trim() };
      if (f.ref) body.ref = f.ref.value.trim();
      if (f.talk_id && f.talk_id.value) body.talk_id = +f.talk_id.value;
      if (f.follow_up && f.follow_up.value) body.follow_up = f.follow_up.value;
      if (person) body.person_id = person.id;
      var btn = f.querySelector("[type=submit]"); btn.disabled = true;
      CN.api("POST", "/api/records/" + encodeURIComponent(c.id) + "/notes", body).then(function () { person = null; return load(); })
        .catch(function (err) { btn.disabled = false; CN.toast(CN.errText(err), "bad"); });
    });
    load();
  };

  /* ================================================================ #/records */
  CN.views.records = function (view) {
    if (!CN.me) { location.hash = "#/login?next=" + encodeURIComponent("/records"); return; }
    view.innerHTML = '<div class="wrap page"><div class="page-head"><h1>' + esc(L("参会档案", "Conference records")) + '</h1><p class="muted">' +
      esc(L("每次会议的报告、笔记与报销文件，集中保存。仅您本人可见。", "Your talks, notes and reimbursement documents for each conference, kept in one place. Visible only to you.")) + '</p></div><div id="rec-list"><div class="boot"><span class="boot-sun"></span></div></div></div>';
    CN.api("GET", "/api/records").then(function (j) {
      var list = j.conferences;
      $("#rec-list").innerHTML = list.length ? '<ul class="rec-confs">' + list.map(function (r) {
        var c = CN.remember([r.conf])[0];
        var bits = [r.talks ? CN.Lp(r.talks, "{n} 个报告", "{n} talk", "{n} talks") : "", r.files ? CN.Lp(r.files, "{n} 份文件", "{n} document", "{n} documents") : "",
          r.notes ? CN.Lp(r.notes, "{n} 条笔记", "{n} note", "{n} notes") : ""].filter(Boolean);
        return '<li><a href="#/c/' + encodeURIComponent(c.id) + '?tab=record">' + CN.coverHtml(c, "mini") + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span>" +
          '<span class="rec-counts">' + esc(bits.join(" · ") || L("尚无记录", "Nothing recorded yet")) + (r.follow_ups ? '<em>' + esc(L("{follow_ups} 项待跟进", "{follow_ups} to follow up", { follow_ups: r.follow_ups })) + "</em>" : "") + "</span></a></li>";
      }).join("") + "</ul>" : '<div class="empty"><h3>' + esc(L("暂无参会档案", "No conference records yet")) + "</h3><p>" +
        esc(L("在会议页选择“我会参加”后，即可在“我的档案”中保存文件和笔记。", "Once you mark “I will attend” on a conference page, you can keep documents and notes under “My record”.")) + "</p></div>";
    }).catch(function (e) { $("#rec-list").innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
  };
})();
