/* Discuss: each conference's forum. Talk threads (speaker, slides, Q&A) and general topics,
   with replies, upvotes and @mentions. Three entry points:
     CN.forum(box, confId, opts)   the forum of one conference, mounted into any element (conference page, app tab)
     #/discuss/<confId>            that forum on its own page
     #/topic/<topicId>             one topic: its speaker, materials and the conversation
   CN.forumNotes(box) lists what's new for me (Messages page). */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc, $ = CN.$;

  var KINDS = [["talk", L("报告讨论", "Talk discussions")], ["general", L("综合讨论", "General")]];
  var FILE_KIND = { slides: L("讲稿", "Slides"), paper: L("论文", "Paper"), poster: L("海报", "Poster"), other: L("附件", "File") };

  function ago(iso) {
    var s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return L("刚刚", "just now");
    if (s < 3600) return L("{n} 分钟前", "{n}m ago", { n: Math.floor(s / 60) });
    if (s < 86400) return L("{n} 小时前", "{n}h ago", { n: Math.floor(s / 3600) });
    if (s < 86400 * 7) return L("{n} 天前", "{n}d ago", { n: Math.floor(s / 86400) });
    return CN.fmtTime(iso).replace(/\s?\d\d:\d\d$/, "");
  }
  function size(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB"; }
  function day(s) {
    if (!s) return "";
    var d = CN.parseDay(s);
    return CN.intl ? CN.dateStr(d, "md") : CN.lang === "zh" ? (d.getMonth() + 1) + "月" + d.getDate() + "日" : CN.MON[d.getMonth()] + " " + d.getDate();
  }
  function fileIcon(name) {
    var ext = (/\.([a-z0-9]+)$/i.exec(name || "") || [])[1] || "";
    ext = ext.toLowerCase();
    var cls = ext === "pdf" ? "pdf" : /^pptx?$/.test(ext) ? "ppt" : /^docx?$/.test(ext) ? "doc" : "img";
    return '<span class="file-ico ' + cls + '">' + esc((ext || "file").toUpperCase().slice(0, 4)) + "</span>";
  }
  // Post text: escaped, with @mentions linked to the person and web links clickable.
  function rich(body, mentions) {
    var h = esc(body);
    (mentions || []).slice().sort(function (a, b) { return b.name.length - a.name.length; }).forEach(function (m) {
      h = h.split(esc("@" + m.name)).join('<a class="mention" href="#/u/' + m.id + '">@' + esc(m.name) + "</a>");
    });
    h = h.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, function (all, pre, u) {
      return pre + '<a href="' + u + '" target="_blank" rel="noopener nofollow ugc">' + u.replace(/^https?:\/\//, "").slice(0, 60) + (u.length > 68 ? "…" : "") + "</a>";
    });
    return h.replace(/\n/g, "<br>");
  }
  function errToast(e) { CN.toast(CN.errText(e), "bad"); }

  /* =================================================================== composer */
  // A text box that can @mention people taking part or following the conference.
  function composer(box, o) {
    var picked = {};
    box.innerHTML = '<form class="composer' + (o.compact ? " compact" : "") + '">' +
      (o.compact ? "" : CN.avatar(CN.me, 36)) +
      '<div class="composer-main"><textarea rows="' + (o.rows || 2) + '" maxlength="5000" placeholder="' + esc(o.placeholder) + '">' + esc(o.initial || "") + "</textarea>" +
      '<ul class="mention-pick" hidden></ul>' +
      '<div class="composer-foot"><span class="muted small">' + esc(L("输入 @ 可提及参会同行", "Type @ to mention a participant")) + "</span>" +
      '<span class="row-actions">' + (o.cancel ? '<button type="button" class="btn ghost small" data-cancel>' + esc(L("取消", "Cancel")) + "</button>" : "") +
      '<button class="btn small" type="submit">' + esc(o.submit || L("发布", "Post")) + "</button></span></div></div></form>";
    var form = $("form", box), ta = $("textarea", box), pick = $(".mention-pick", box), timer = null, people = [];
    (o.mentions || []).forEach(function (m) { picked[m.name] = m.id; });
    function query() {
      var before = ta.value.slice(0, ta.selectionStart), m = /(^|\s)@([^\s@]{0,30})$/.exec(before);
      if (!m) { pick.hidden = true; return; }
      clearTimeout(timer);
      timer = setTimeout(function () {
        CN.api("GET", "/api/forum/topics/" + o.topicId + "/people?q=" + encodeURIComponent(m[2])).then(function (j) {
          people = j.people;
          pick.innerHTML = people.map(function (u, i) {
            return '<li><button type="button" data-pick="' + i + '">' + CN.avatar(u, 26) + "<span><b>" + esc(u.name) + "</b><small>" + esc(CN.userLine(u)) + "</small></span></button></li>";
          }).join("");
          pick.hidden = !people.length;
        }).catch(function () { pick.hidden = true; });
      }, 150);
    }
    ta.addEventListener("input", function () { ta.style.height = ""; ta.style.height = Math.min(320, ta.scrollHeight + 2) + "px"; query(); });
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Escape") pick.hidden = true;
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
    });
    pick.addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]"); if (!b) return;
      var u = people[+b.dataset.pick], pos = ta.selectionStart, before = ta.value.slice(0, pos).replace(/@([^\s@]{0,30})$/, "@" + u.name + " ");
      ta.value = before + ta.value.slice(pos);
      picked[u.name] = u.id; pick.hidden = true; ta.focus(); ta.setSelectionRange(before.length, before.length);
    });
    box.addEventListener("click", function (e) { if (e.target.closest("[data-cancel]") && o.onCancel) o.onCancel(); });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!CN.requireLogin()) return;
      var body = ta.value.trim(); if (!body) return;
      var ids = Object.keys(picked).filter(function (n) { return body.indexOf("@" + n) >= 0; }).map(function (n) { return picked[n]; });
      var btn = $("[type=submit]", form); btn.disabled = true;
      o.send(body, ids).then(function () { ta.value = ""; picked = {}; ta.style.height = ""; }).catch(errToast).then(function () { btn.disabled = false; });
    });
    if (o.focus) setTimeout(function () { ta.focus(); }, 0);
  }

  /* =================================================================== one conference's forum */
  function topicRow(t) {
    var sp = t.speaker && t.speaker.confirmed ? t.speaker.user : null;
    var meta = [];
    if (t.session) meta.push('<span class="trow-session">' + esc(t.session) + "</span>");
    if (t.talk_date) meta.push("<span>" + esc(day(t.talk_date)) + "</span>");
    if (sp) meta.push('<span class="trow-speaker">' + CN.avatar(sp, 18) + "<span>" + esc(sp.name) + "</span></span>");
    else if (t.speaker_name) meta.push('<span class="trow-speaker"><span>' + esc(t.speaker_name) + "</span></span>");
    if (t.files) meta.push('<span class="trow-files">' + esc(CN.Lp(t.files, "讲稿 {n}", "{n} file", "{n} files")) + "</span>");
    if (t.kind === "general") meta.push('<span class="trow-by">' + esc(L("发起人：", "by ") + (t.author ? t.author.name : "")) + "</span>");
    return '<li class="trow"><a href="#/topic/' + t.id + '">' +
      '<span class="trow-votes' + (t.votes ? " has" : "") + '"><b>' + t.votes + "</b><small>" + esc((t.votes === 1 ? L("赞", "vote") : L("赞", "votes"))) + "</small></span>" +
      '<span class="trow-main"><b class="trow-title">' + esc(t.title) + "</b>" +
      (meta.length ? '<span class="trow-meta">' + meta.join('<i aria-hidden="true">·</i>') + "</span>" : "") +
      (t.excerpt ? '<span class="trow-excerpt">' + esc(t.excerpt) + "</span>" : "") + "</span>" +
      '<span class="trow-stats"><b>' + t.replies + "</b><small>" + esc((t.replies === 1 ? L("回复", "reply") : L("回复", "replies"))) + "</small><time>" + esc(ago(t.last_at)) + "</time></span></a></li>";
  }

  // New topic: a talk (title, session, date, speaker, paper link) or a general topic.
  function newTopicForm(kind) {
    var talk = kind === "talk";
    return '<form class="topic-form" data-kind="' + kind + '">' +
      '<div class="seg small">' + KINDS.map(function (k) { return '<button type="button" class="' + (k[0] === kind ? "on" : "") + '" data-newkind="' + k[0] + '">' + esc(k[1]) + "</button>"; }).join("") + "</div>" +
      '<label class="f wide"><span>' + esc(talk ? L("报告题目", "Talk title") : L("标题", "Title")) + '</span><input name="title" required minlength="3" maxlength="160" placeholder="' +
        esc(talk ? L("请与日程中的题目保持一致，便于查找", "Use the title from the programme so that others can find it") : L("例：周二晚餐聚会", "e.g. Dinner on Tuesday evening")) + '"></label>' +
      (talk ? '<label class="f"><span>' + esc(L("分会场 / 环节（选填）", "Session or track (optional)")) + '</span><input name="session" maxlength="120" placeholder="' + esc(L("例：Session 4B · 鲁棒性", "e.g. Session 4B · Robustness")) + '"></label>' +
        '<label class="f"><span>' + esc(L("报告日期（选填）", "Date (optional)")) + '</span><input name="talk_date" type="date"></label>' +
        '<fieldset class="f wide speaker-pick"><span>' + esc(L("报告人", "Speaker")) + "</span>" +
        '<div class="seg small">' + [["me", L("我是报告人", "I am the speaker")], ["site", L("Confeine 注册学者", "A registered scholar")], ["name", L("尚未注册", "Not registered")], ["", L("不确定", "Unknown")]].map(function (o, i) {
          return '<button type="button" data-sp="' + o[0] + '" class="' + (i === 0 ? "on" : "") + '">' + esc(o[1]) + "</button>";
        }).join("") + "</div>" +
        '<div class="sp-site" hidden><input name="speaker_q" placeholder="' + esc(L("搜索姓名", "Search by name")) + '" autocomplete="off"><ul class="mention-pick sp-results" hidden></ul><input type="hidden" name="speaker_id"><p class="muted small sp-chosen"></p></div>' +
        '<div class="sp-name" hidden><input name="speaker_name" maxlength="120" placeholder="' + esc(L("报告人姓名", "Speaker's name")) + '"></div>' +
        '<small class="muted sp-hint">' + esc(L("发布后，您可上传讲稿，并以报告人身份回答提问。", "You will be able to upload slides and answer questions as the speaker.")) + "</small></fieldset>" +
        '<label class="f wide"><span>' + esc(L("论文链接（选填）", "Paper link (optional)")) + '</span><input name="paper_url" type="url" maxlength="500" placeholder="https://arxiv.org/abs/…"></label>' : "") +
      '<label class="f wide"><span>' + esc(talk ? L("摘要或说明（选填）", "Abstract or notes (optional)") : L("内容", "Content")) + '</span><textarea name="body" rows="3" maxlength="5000"></textarea></label>' +
      '<div class="row-actions wide"><button class="btn" type="submit">' + esc(talk ? L("创建报告讨论", "Create talk thread") : L("发布话题", "Post topic")) + '</button><button class="btn ghost" type="button" data-closeform>' + esc(L("取消", "Cancel")) + "</button></div></form>";
  }

  CN.forum = function (box, confId, opts) {
    opts = opts || {};
    var state = { kind: opts.kind || "talk", sort: "", q: "", chat: null, alive: true };
    var cleanups = [];
    box.innerHTML = '<div class="forum">' +
      '<div class="forum-bar"><div class="seg" role="tablist">' +
        KINDS.map(function (k) { return '<button type="button" role="tab" data-tab="' + k[0] + '">' + esc(k[1]) + ' <small data-count="' + k[0] + '"></small></button>'; }).join("") +
        (opts.chat === false ? "" : '<button type="button" role="tab" data-tab="chat">' + esc(L("实时聊天", "Live chat")) + "</button>") + "</div>" +
        '<button class="btn sun small" type="button" data-newtopic>' + esc(L("＋ 新建话题", "+ New topic")) + "</button></div>" +
      '<div class="forum-new" hidden></div>' +
      '<div class="forum-tools"><input type="search" placeholder="' + esc(L("搜索题目、报告人或分会场", "Search titles, speakers or sessions")) + '" maxlength="80">' +
        '<select data-sort><option value="">' + esc(L("最近活跃", "Latest activity")) + '</option><option value="top">' + esc(L("点赞最多", "Most upvoted")) + '</option><option value="new">' + esc(L("最新发布", "Newest")) + '</option><option value="program">' + esc(L("按日程顺序", "Programme order")) + "</option></select></div>" +
      '<ul class="topic-list"><li class="muted small">…</li></ul><div class="forum-chat" hidden></div></div>';
    var list = $(".topic-list", box), tools = $(".forum-tools", box), chatBox = $(".forum-chat", box), newBox = $(".forum-new", box);

    function load() {
      var p = new URLSearchParams({ kind: state.kind });
      if (state.sort) p.set("sort", state.sort);
      if (state.q) p.set("q", state.q);
      return CN.api("GET", "/api/conferences/" + encodeURIComponent(confId) + "/forum?" + p).then(function (j) {
        if (!state.alive) return;
        KINDS.forEach(function (k) { var c = $('[data-count="' + k[0] + '"]', box); if (c) c.textContent = j.counts[k[0]] || ""; });
        list.innerHTML = j.topics.length ? j.topics.map(topicRow).join("") : '<li class="forum-empty">' + (state.q ? esc(L("未找到相关话题", "No matching topics")) :
          state.kind === "talk" ? "<b>" + esc(L("暂无报告讨论", "No talk threads yet")) + "</b><span>" + esc(L("如您作报告或听取了报告，可创建讨论：上传讲稿、收集提问，并在会后继续交流。", "If you presented or attended a talk, you can create a thread for it: share slides, collect questions and continue the discussion after the session.")) + "</span>"
            : "<b>" + esc(L("暂无话题", "No topics yet")) + "</b><span>" + esc(L("可在此讨论拼车、聚餐安排或会议相关话题。", "Use this space to arrange shared transport, plan dinners or discuss the conference.")) + "</span>") + "</li>";
      }).catch(function (e) { list.innerHTML = '<li class="muted small">' + esc(CN.errText(e)) + "</li>"; });
    }
    function setTab(kind) {
      state.kind = kind;
      Array.prototype.forEach.call(box.querySelectorAll("[data-tab]"), function (b) { b.classList.toggle("on", b.dataset.tab === kind); b.setAttribute("aria-selected", b.dataset.tab === kind); });
      var chat = kind === "chat";
      list.hidden = chat; tools.hidden = chat; chatBox.hidden = !chat; $("[data-newtopic]", box).hidden = chat;
      if (chat) {
        newBox.hidden = true;
        if (!state.chat) {
          state.chat = CN.chat(chatBox, "conf:" + confId, { empty: L("就本次会议进行实时交流：行程、会场及会面安排。篇幅较长的讨论建议发布为话题。", "Live chat about this conference: travel, the venue and meetings. Longer discussions are better posted as topics.") });
          CN.watchRooms(["conf:" + confId]);
        }
      } else load();
      if (opts.onTab) opts.onTab(kind);
    }
    function openForm(kind) {
      if (!CN.requireLogin()) return;
      newBox.hidden = false; newBox.innerHTML = newTopicForm(kind);
      $("input[name=title]", newBox).focus();
    }
    box.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tab]"); if (t) { setTab(t.dataset.tab); return; }
      if (e.target.closest("[data-newtopic]")) { openForm(state.kind === "general" ? "general" : "talk"); return; }
      var nk = e.target.closest("[data-newkind]"); if (nk) { var keep = $("input[name=title]", newBox).value; openForm(nk.dataset.newkind); $("input[name=title]", newBox).value = keep; return; }
      if (e.target.closest("[data-closeform]")) { newBox.hidden = true; newBox.innerHTML = ""; return; }
      var sp = e.target.closest("[data-sp]");
      if (sp) {
        Array.prototype.forEach.call(newBox.querySelectorAll("[data-sp]"), function (b) { b.classList.toggle("on", b === sp); });
        $(".sp-site", newBox).hidden = sp.dataset.sp !== "site"; $(".sp-name", newBox).hidden = sp.dataset.sp !== "name";
        $(".sp-hint", newBox).hidden = sp.dataset.sp !== "me" && sp.dataset.sp !== "site";
        $(".sp-hint", newBox).textContent = sp.dataset.sp === "site" ? L("对方确认后，其姓名旁将显示“报告人”，并可上传讲稿。", "Once confirmed, they will be shown as the speaker and can upload slides.")
          : L("发布后，您可上传讲稿，并以报告人身份回答提问。", "You will be able to upload slides and answer questions as the speaker.");
        return;
      }
      var pk = e.target.closest(".sp-results [data-uid]");
      if (pk) { newBox.querySelector("[name=speaker_id]").value = pk.dataset.uid; $(".sp-chosen", newBox).textContent = L("已选择：", "Selected: ") + pk.dataset.name; $(".sp-results", newBox).hidden = true; }
    });
    var searchTimer = null;
    box.addEventListener("input", function (e) {
      if (e.target.matches(".forum-tools input")) { clearTimeout(searchTimer); searchTimer = setTimeout(function () { state.q = e.target.value.trim(); load(); }, 250); }
      if (e.target.name === "speaker_q") {
        var v = e.target.value.trim(), res = $(".sp-results", newBox);
        if (v.length < 2) { res.hidden = true; return; }
        CN.api("GET", "/api/users?q=" + encodeURIComponent(v)).then(function (j) {
          res.innerHTML = j.users.slice(0, 6).map(function (u) {
            return '<li><button type="button" data-uid="' + u.id + '" data-name="' + esc(u.name) + '">' + CN.avatar(u, 26) + "<span><b>" + esc(u.name) + "</b><small>" + esc(CN.userLine(u)) + "</small></span></button></li>";
          }).join("");
          res.hidden = !j.users.length;
        });
      }
    });
    box.addEventListener("change", function (e) { if (e.target.matches("[data-sort]")) { state.sort = e.target.value; load(); } });
    box.addEventListener("submit", function (e) {
      var f = e.target.closest(".topic-form"); if (!f) return;
      e.preventDefault();
      var kind = f.dataset.kind, b = { kind: kind, title: f.title.value, body: f.body.value };
      if (kind === "talk") {
        var sp = (f.querySelector("[data-sp].on") || {}).dataset || {};
        Object.assign(b, { session: f.session.value, talk_date: f.talk_date.value, paper_url: f.paper_url.value });
        if (sp.sp === "me") b.speaker_me = true;
        if (sp.sp === "site") { if (!f.speaker_id.value) { CN.toast(L("请先搜索并选择报告人", "Please search for and select the speaker"), "bad"); return; } b.speaker_id = +f.speaker_id.value; }
        if (sp.sp === "name") b.speaker_name = f.speaker_name.value;
      }
      CN.api("POST", "/api/conferences/" + encodeURIComponent(confId) + "/forum", b).then(function (j) {
        location.hash = "#/topic/" + j.topic.id;
      }).catch(errToast);
    });
    setTab(state.kind);
    return function () { state.alive = false; cleanups.forEach(function (f) { f(); }); if (state.chat) state.chat(); };
  };

  /* =================================================================== #/discuss/<confId> */
  CN.views.discuss = function (view, query, confId) {
    view.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';
    CN.getConf(confId).then(function (c) {
      if (!view.isConnected) return;
      view.innerHTML = '<div class="wrap page narrow discuss-page"><a class="crumb" href="#/c/' + encodeURIComponent(c.id) + '">← ' + esc(c.acronym + " " + c.year) + "</a>" +
        '<header class="page-head"><h1>' + esc(L("讨论", "Discussion")) + '</h1><p class="muted">' + esc(L("每个报告设有独立讨论区：讲稿、提问与回答，会后可继续交流。", "A dedicated thread for each talk: slides, questions and answers, with discussion continuing after the session.")) + "</p></header>" +
        '<section class="panel" id="forum-box"></section></div>';
      CN.cleanup.push(CN.forum($("#forum-box"), c.id, { kind: query.get("tab") || "talk" }));
    }).catch(function () { view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(L("未找到该会议", "Conference not found")) + "</h3></div></div>"; });
  };

  /* =================================================================== #/topic/<id> */
  CN.views.topic = function (view, query, id) {
    var sort = query.get("sort") || "", data = null, replyTo = null, editing = null;
    view.innerHTML = '<div class="boot"><span class="boot-sun"></span></div>';

    function speakerPanel(t) {
      var sp = t.speaker;
      var inner = sp ? '<a class="speaker-card" href="#/u/' + sp.user.id + '">' + CN.avatar(sp.user, 52) + "<span><b>" + esc(sp.user.name) + "</b><small>" + esc(CN.userLine(sp.user)) + "</small>" +
          (sp.confirmed ? '<em class="role-tag speaker">' + esc(L("报告人", "Speaker")) + "</em>" : '<em class="role-tag wait">' + esc(L("等待对方确认", "Awaiting confirmation")) + "</em>") + "</span></a>"
        : t.speaker_name ? '<div class="speaker-card plain"><span class="avatar" style="width:52px;height:52px;font-size:22px;background:#9aa7bb">' + esc(t.speaker_name.trim().charAt(0).toUpperCase()) + "</span><span><b>" + esc(t.speaker_name) + "</b><small>" + esc(L("尚未注册 Confeine", "Not registered on Confeine")) + "</small></span></div>"
        : '<p class="muted small">' + esc(L("报告人信息暂未确定。", "The speaker has not been specified.")) + "</p>";
      return '<section class="panel"><h2>' + esc(L("报告人", "Speaker")) + "</h2>" + inner + "</section>";
    }
    function materials(t, files) {
      var can = t.can_manage;
      if (!files.length && !t.paper_url && !can) return "";
      return '<section class="panel materials"><h2>' + esc(L("资料", "Materials")) + "</h2>" +
        (files.length || t.paper_url ? '<ul class="files">' + files.map(function (f) {
          return '<li><a href="' + esc(CN.asset(f.url)) + '" download="' + esc(f.name) + '" target="_blank" rel="noopener"' + CN.gate("slides") + ">" + fileIcon(f.name) + '<span><b>' + esc(f.name) + "</b><small>" + esc(FILE_KIND[f.kind] + " · " + size(f.size)) + "</small></span></a>" +
            (f.can_delete ? '<button type="button" class="linkbtn small muted" data-delfile="' + f.id + '">' + esc(L("删除", "Remove")) + "</button>" : "") + "</li>";
        }).join("") + (t.paper_url && CN.safeUrl(t.paper_url) ? '<li><a href="' + esc(t.paper_url) + '" target="_blank" rel="noopener"><span class="file-ico link">URL</span><span><b>' + esc(L("论文", "Paper")) + "</b><small>" + esc(t.paper_url.replace(/^https?:\/\//, "").slice(0, 48)) + "</small></span></a></li>" : "") + "</ul>" : "") +
        (can ? '<div class="upload-row"><select data-filekind>' + Object.keys(FILE_KIND).map(function (k) { return '<option value="' + k + '">' + esc(FILE_KIND[k]) + "</option>"; }).join("") + "</select>" +
          '<label class="btn ghost small upload-btn">' + esc(L("上传文件", "Upload file")) + '<input type="file" id="topic-file" accept=".pdf,.ppt,.pptx,.doc,.docx,.png,.jpg,.jpeg,.webp" hidden></label></div>' +
          '<p class="muted small">' + esc(L("支持 PDF、PowerPoint、Word 或图片，单个文件不超过 30 MB。", "PDF, PowerPoint, Word or image files, up to 30 MB each.")) + "</p>" : "") + "</section>";
    }
    function confPanel(c) {
      if (!c) return "";
      c = CN.remember([c])[0];
      return '<section class="panel conf-mini-panel"><a class="mini-conf" href="#/c/' + encodeURIComponent(c.id) + '">' + CN.coverHtml(c, "mini") + "<span><b>" + esc(c.acronym + " " + c.year) + "</b><small>" + esc(CN.fmtRange(c) + " · " + CN.placeText(c)) + "</small></span></a>" +
        '<a class="btn ghost small block" href="#/discuss/' + encodeURIComponent(c.id) + '">' + esc(L("本次会议的全部讨论", "All discussions for this conference")) + "</a></section>";
    }
    function roleTag(p) {
      if (p.role === "speaker") return '<em class="role-tag speaker">' + esc(L("报告人", "Speaker")) + "</em>";
      if (p.role === "author") return '<em class="role-tag">' + esc(data.topic.kind === "talk" ? L("发起人", "Topic author") : L("楼主", "Author")) + "</em>";
      return "";
    }
    function postHtml(p, isReply) {
      if (p.deleted) return '<article class="post deleted" data-post="' + p.id + '"><p class="muted small">' + esc(L("该帖子已删除", "This post has been deleted")) + "</p>" + repliesHtml(p) + "</article>";
      var self = p.mine;
      var body = editing === p.id ? '<div class="post-edit" data-editbox="' + p.id + '"></div>' : '<div class="post-body">' + rich(p.body, p.mentions) + "</div>";
      return '<article class="post' + (isReply ? " reply" : "") + (p.role === "speaker" ? " by-speaker" : "") + '" data-post="' + p.id + '">' +
        '<a class="post-av" href="#/u/' + p.user.id + '">' + CN.avatar(p.user, isReply ? 30 : 38) + "</a>" +
        '<div class="post-main"><header><a class="post-name" href="#/u/' + p.user.id + '">' + esc(p.user.name) + "</a>" + roleTag(p) +
          '<span class="post-inst">' + esc(p.user.institution || "") + "</span><time title=\"" + esc(CN.fmtDateTime(Date.parse(p.created_at))) + '">' + esc(ago(p.created_at)) + (p.edited_at ? esc(L(" · 已编辑", " · edited")) : "") + "</time></header>" +
          body +
          '<footer class="post-actions"><button type="button" class="vote' + (p.voted ? " on" : "") + '" data-vote="post:' + p.id + '"' + (self ? " disabled" : "") + ' aria-label="' + esc(L("赞", "Upvote")) + '">▲ <span>' + (p.votes || "") + "</span></button>" +
            '<button type="button" class="linkbtn small" data-reply="' + (isReply ? p.parent_id : p.id) + '">' + esc(L("回复", "Reply")) + "</button>" +
            (self ? '<button type="button" class="linkbtn small muted" data-edit="' + p.id + '">' + esc(L("编辑", "Edit")) + '</button><button type="button" class="linkbtn small muted" data-delpost="' + p.id + '">' + esc(L("删除", "Delete")) + "</button>"
              : CN.me ? '<button type="button" class="linkbtn small muted" data-report="post:' + p.id + '">' + esc(L("举报", "Report")) + "</button>" : "") + "</footer>" +
          (isReply ? "" : repliesHtml(p)) + "</div></article>";
    }
    function repliesHtml(p) {
      var r = p.replies || [];
      return (r.length ? '<div class="replies">' + r.map(function (x) { return postHtml(x, true); }).join("") + "</div>" : "") +
        (replyTo === p.id ? '<div class="reply-box" data-replybox="' + p.id + '"></div>' : "");
    }
    function headHtml(t) {
      var chips = [];
      chips.push('<span class="kind-chip ' + t.kind + '">' + esc(t.kind === "talk" ? L("报告", "Talk") : L("综合", "General")) + "</span>");
      if (t.session) chips.push('<span class="chip">' + esc(t.session) + "</span>");
      if (t.talk_date) chips.push('<span class="chip">' + esc(day(t.talk_date)) + "</span>");
      var sp = t.speaker;
      var invite = sp && !sp.confirmed && CN.me && sp.user.id === CN.me.id ? '<div class="speaker-ask"><p>' + esc(t.author ? L("{name} 将您列为该报告的报告人。确认后，您的回复将标注“报告人”，并可上传讲稿。", "{name} listed you as the speaker of this talk. Confirm and your replies are marked as the speaker's, and you can add slides.", { name: t.author.name }) :
          L("您被列为该报告的报告人。确认后，您的回复将标注“报告人”，并可上传讲稿。", "You have been listed as the speaker of this talk. Confirm and your replies are marked as the speaker's, and you can add slides.")) +
        '</p><div class="row-actions"><button class="btn sun small" data-speaker="1">' + esc(L("是我本人", "Yes, this is me")) + '</button><button class="btn ghost small" data-speaker="0">' + esc(L("不是我", "Not me")) + "</button></div></div>" : "";
      return '<header class="panel topic-head">' + invite + '<div class="chips">' + chips.join("") + "</div>" +
        "<h1>" + esc(t.title) + "</h1>" +
        '<p class="topic-by muted small">' + (t.author ? '<a href="#/u/' + t.author.id + '">' + esc(t.author.name) + "</a> " : "") + esc(L("发起于 ", "created this ") + ago(t.created_at)) + (t.edited_at ? esc(L(" · 已编辑", " · edited")) : "") + "</p>" +
        (t.body ? '<div class="topic-body">' + rich(t.body, []) + "</div>" : "") +
        '<div class="topic-actions"><button type="button" class="vote big' + (t.voted ? " on" : "") + '" data-vote="topic:' + t.id + '"' + (t.mine ? " disabled" : "") + ">▲ <span>" + (t.votes || "") + "</span> " + esc(L("赞", "Upvote")) + "</button>" +
          (CN.me ? '<button type="button" class="btn ghost small" data-follow>' + esc(data.following ? L("✓ 已关注", "✓ Following") : L("关注", "Follow")) + "</button>" : "") +
          (t.can_manage ? '<button type="button" class="linkbtn small" data-edittopic>' + esc(L("编辑", "Edit")) + "</button>" : "") +
          (t.mine ? '<button type="button" class="linkbtn small muted" data-deltopic>' + esc(L("删除", "Delete")) + "</button>" : CN.me ? '<button type="button" class="linkbtn small muted" data-report="topic:' + t.id + '">' + esc(L("举报", "Report")) + "</button>" : "") +
          (CN.me ? '<span class="muted small follow-hint">' + esc(data.following ? L("新回复将显示在“消息”中", "New replies will appear in Messages") : "") + "</span>" : "") + "</div></header>";
    }
    function editTopicForm(t) {
      var talk = t.kind === "talk";
      return '<form class="panel topic-head topic-form" id="topic-edit"><label class="f wide"><span>' + esc(L("标题", "Title")) + '</span><input name="title" required minlength="3" maxlength="160" value="' + esc(t.title) + '"></label>' +
        (talk ? '<label class="f"><span>' + esc(L("分会场 / 环节", "Session or track")) + '</span><input name="session" maxlength="120" value="' + esc(t.session) + '"></label>' +
          '<label class="f"><span>' + esc(L("报告日期", "Date")) + '</span><input name="talk_date" type="date" value="' + esc(t.talk_date) + '"></label>' +
          (t.speaker ? "" : '<label class="f wide"><span>' + esc(L("报告人姓名（未注册）", "Speaker's name (not registered)")) + '</span><input name="speaker_name" maxlength="120" value="' + esc(t.speaker_name) + '"></label>') +
          '<label class="f wide"><span>' + esc(L("论文链接", "Paper link")) + '</span><input name="paper_url" type="url" maxlength="500" value="' + esc(t.paper_url) + '"></label>' : "") +
        '<label class="f wide"><span>' + esc(talk ? L("简介", "Abstract or notes") : L("内容", "Text")) + '</span><textarea name="body" rows="4" maxlength="5000">' + esc(t.body) + "</textarea></label>" +
        '<div class="row-actions wide"><button class="btn" type="submit">' + esc(L("保存", "Save")) + '</button><button class="btn ghost" type="button" data-canceledit>' + esc(L("取消", "Cancel")) + "</button></div></form>";
    }
    function render() {
      var t = data.topic, n = data.posts.reduce(function (s, p) { return s + (p.deleted ? 0 : 1) + (p.replies || []).length; }, 0);
      view.innerHTML = '<div class="wrap page topic-page">' +
        (data.conf ? '<a class="crumb" href="#/c/' + encodeURIComponent(data.conf.id) + '?tab=discuss">← ' + esc(data.conf.acronym + " " + data.conf.year + L(" · 讨论", " · Discussion")) + "</a>" : "") +
        '<div class="topic-grid"><div class="topic-main">' + (editing === "topic" ? editTopicForm(t) : headHtml(t)) +
        '<section class="panel"><div class="panel-head"><h2>' + esc(t.kind === "talk" ? L("提问与讨论", "Questions and discussion") : L("回复", "Replies")) + ' <small class="muted">' + (n || "") + "</small></h2>" +
          '<div class="seg small">' + [["", L("点赞最多", "Most upvoted")], ["new", L("最新", "Newest")], ["old", L("最早", "Oldest")]].map(function (s) { return '<button type="button" data-sort="' + s[0] + '" class="' + (sort === s[0] ? "on" : "") + '">' + esc(s[1]) + "</button>"; }).join("") + "</div></div>" +
          (CN.me ? '<div id="new-post"></div>' : '<p class="signin-line"><a class="btn small" href="#/login?next=' + encodeURIComponent("/topic/" + t.id) + '">' + esc(L("登录后可参与讨论", "Sign in to join the discussion")) + "</a></p>") +
          '<div class="posts">' + (data.posts.length ? data.posts.map(function (p) { return postHtml(p, false); }).join("") :
            '<p class="muted empty-posts">' + esc(t.kind === "talk" ? L("暂无提问。如有疑问，欢迎率先提问，报告人将收到通知。", "No questions yet. Questions are welcome; the speaker will be notified.") : L("暂无回复。", "No replies yet.")) + "</p>") + "</div></section></div>" +
        '<aside class="topic-side">' + (t.kind === "talk" ? speakerPanel(t) + materials(t, data.files) : materials(t, data.files)) + confPanel(data.conf) + "</aside></div></div>";
      if (CN.me && $("#new-post")) composer($("#new-post"), { topicId: t.id, placeholder: t.kind === "talk" ? L("向报告人提问或发表您的观点…", "Ask the speaker a question or share your view…") : L("请输入回复…", "Write a reply…"),
        submit: t.kind === "talk" ? L("提问", "Ask") : L("回复", "Reply"), send: function (body, mentions) { return send(body, mentions, null); } });
      var rb = $("[data-replybox]", view);
      if (rb) composer(rb, { topicId: t.id, compact: true, rows: 2, focus: true, cancel: true, onCancel: function () { replyTo = null; render(); },
        placeholder: L("回复…", "Reply…"), submit: L("回复", "Reply"), send: function (body, mentions) { return send(body, mentions, replyTo); } });
      var eb = $("[data-editbox]", view);
      if (eb) {
        var ep = findPost(editing);
        composer(eb, { topicId: t.id, compact: true, rows: 3, focus: true, cancel: true, initial: ep.body, mentions: ep.mentions, onCancel: function () { editing = null; render(); },
          placeholder: "", submit: L("保存", "Save"), send: function (body, mentions) {
            return CN.api("PUT", "/api/forum/posts/" + ep.id, { body: body, mentions: mentions }).then(function () { editing = null; return load(); });
          } });
      }
    }
    function findPost(pid) {
      for (var i = 0; i < data.posts.length; i++) {
        if (data.posts[i].id === pid) return data.posts[i];
        var r = (data.posts[i].replies || []).filter(function (x) { return x.id === pid; })[0];
        if (r) return r;
      }
      return null;
    }
    function send(body, mentions, parent) {
      return CN.api("POST", "/api/forum/topics/" + id + "/posts", { body: body, mentions: mentions, parent_id: parent || undefined }).then(function () {
        replyTo = null;
        if (!parent && sort === "") sort = "new";
        return load();
      });
    }
    function load() {
      return CN.api("GET", "/api/forum/topics/" + id + (sort ? "?sort=" + sort : "")).then(function (j) {
        if (!view.isConnected) return;
        data = j; render();
        if (CN.refreshUnread) CN.refreshUnread();
      }).catch(function (e) {
        view.innerHTML = '<div class="wrap page"><div class="empty"><h3>' + esc(e.status === 404 ? L("该话题不存在或已被删除", "This topic does not exist or has been removed") : CN.errText(e)) +
          '</h3><div class="row-actions"><a class="btn" href="#/">' + esc(L("返回会议列表", "Back to conferences")) + "</a></div></div></div>";
      });
    }
    load();

    view.addEventListener("click", function (e) {
      var el;
      if ((el = e.target.closest("[data-sort]"))) { sort = el.dataset.sort; load(); return; }
      if ((el = e.target.closest("[data-vote]"))) {
        if (!CN.requireLogin()) return;
        var v = el.dataset.vote.split(":"), on = !el.classList.contains("on");
        CN.api("POST", "/api/forum/" + (v[0] === "topic" ? "topics" : "posts") + "/" + v[1] + "/vote", { on: on }).then(function (j) {
          el.classList.toggle("on", j.voted); $("span", el).textContent = j.votes || "";
        }).catch(errToast);
        return;
      }
      if ((el = e.target.closest("[data-reply]"))) { if (!CN.requireLogin()) return; replyTo = +el.dataset.reply; editing = null; render(); return; }
      if ((el = e.target.closest("[data-edit]"))) { editing = +el.dataset.edit; replyTo = null; render(); return; }
      if ((el = e.target.closest("[data-delpost]"))) {
        if (!confirm(L("确定删除该帖子吗？", "Delete this post?"))) return;
        CN.api("DELETE", "/api/forum/posts/" + el.dataset.delpost).then(load).catch(errToast); return;
      }
      if ((el = e.target.closest("[data-report]"))) { var r = el.dataset.report.split(":"); CN.report(r[0], r[1], r[0] === "topic" ? L("话题", "topic") : L("帖子", "post")); return; }
      if (e.target.closest("[data-follow]")) {
        CN.api("POST", "/api/forum/topics/" + id + "/follow", { on: !data.following }).then(function (j) { data.following = j.following; render(); }).catch(errToast); return;
      }
      if ((el = e.target.closest("[data-speaker]"))) {
        CN.api("POST", "/api/forum/topics/" + id + "/speaker", { accept: el.dataset.speaker === "1" }).then(function () {
          CN.toast(el.dataset.speaker === "1" ? L("已确认，您已被列为该报告的报告人", "Confirmed. You are now listed as the speaker.") : L("已告知对方您不是该报告的报告人", "Noted. You are not listed as the speaker."));
          load();
        }).catch(errToast);
        return;
      }
      if (e.target.closest("[data-edittopic]")) { editing = "topic"; render(); return; }
      if (e.target.closest("[data-canceledit]")) { editing = null; render(); return; }
      if (e.target.closest("[data-deltopic]")) {
        if (!confirm(L("确定删除该话题吗？", "Delete this topic?"))) return;
        var cid = data.topic.conf_id;
        CN.api("DELETE", "/api/forum/topics/" + id).then(function () { location.hash = "#/c/" + encodeURIComponent(cid) + "?tab=discuss"; })
          .catch(function (err) { CN.toast(err.code === "topic_has_replies" ? L("该话题已有回复，无法删除。您可以编辑内容，或举报由管理员处理。", "This topic has replies and cannot be deleted. You may edit it, or report it to an administrator.") : CN.errText(err), "bad"); });
        return;
      }
      if ((el = e.target.closest("[data-delfile]"))) {
        if (!confirm(L("确定删除该文件吗？", "Remove this file?"))) return;
        CN.api("DELETE", "/api/forum/files/" + el.dataset.delfile).then(load).catch(errToast);
      }
    });
    view.addEventListener("submit", function (e) {
      if (e.target.id !== "topic-edit") return;
      e.preventDefault();
      var f = e.target, b = { title: f.title.value, body: f.body.value };
      ["session", "talk_date", "speaker_name", "paper_url"].forEach(function (k) { if (f[k]) b[k] = f[k].value; });
      CN.api("PUT", "/api/forum/topics/" + id, b).then(function () { editing = null; load(); }).catch(errToast);
    });
    view.addEventListener("change", function (e) {
      if (e.target.id !== "topic-file") return;
      var file = e.target.files[0]; e.target.value = "";
      if (!file) return;
      if (file.size > 30 * 1048576) { CN.toast(L("文件大小不能超过 30 MB", "Files must not exceed 30 MB"), "bad"); return; }
      var kind = ($("[data-filekind]", view) || {}).value || "slides";
      CN.toast(L("正在上传…", "Uploading…"));
      CN.api("POST", "/api/forum/topics/" + id + "/files?kind=" + kind + "&name=" + encodeURIComponent(file.name), undefined, file)
        .then(function () { CN.toast(L("已上传", "Uploaded")); load(); }).catch(errToast);
    });
  };

  /* =================================================================== notes in Messages */
  function noteText(n) {
    var who = n.actor ? n.actor.name : "";
    var v = { who: who, topic: n.topic.title, n: n.n };
    switch (n.kind) {
      case "mention": return L("{who} 在「{topic}」中提及了您", "{who} mentioned you in \u201c{topic}\u201d", v);
      case "answer": return L("报告人 {who} 回答了您在「{topic}」中的提问", "The speaker, {who}, answered your question in \u201c{topic}\u201d", v);
      case "speaker": return L("{who} 将您列为报告「{topic}」的报告人", "{who} listed you as the speaker of \u201c{topic}\u201d", v);
      case "reply": return n.post_id ? L("{who} 回复了您在「{topic}」中的帖子", "{who} replied to you in \u201c{topic}\u201d", v) : L("{who} 在「{topic}」中提出了问题", "{who} posted a question in \u201c{topic}\u201d", v);
      default: return n.n > 1 ? L("「{topic}」中有 {n} 条新回复，最新来自 {who}", "{n} new replies in \u201c{topic}\u201d, latest from {who}", v) : L("{who} 在「{topic}」中发布了新回复", "{who} posted in \u201c{topic}\u201d", v);
    }
  }
  CN.forumNotes = function (box, done) {
    return CN.api("GET", "/api/forum/notes").then(function (j) {
      CN.pending.forum = j.unread;
      var shown = j.notes.filter(function (n) { return !n.read || n.waiting; }).concat(j.notes.filter(function (n) { return n.read && !n.waiting; })).slice(0, j.unread > 6 ? j.unread : 6);
      if (!shown.length) { box.innerHTML = ""; return; }
      box.innerHTML = '<section class="tag-requests forum-notes"><div class="notes-head"><h2>' + esc(L("讨论", "Discussions")) + "</h2>" +
        (j.unread ? '<button type="button" class="linkbtn small" data-notes-read>' + esc(L("全部标为已读", "Mark all as read")) + "</button>" : "") + "</div><ul>" +
        shown.map(function (n) {
          var c = n.topic.conf;
          return '<li class="fnote' + (n.read ? "" : " unread") + '"><a href="#/topic/' + n.topic.id + '">' + CN.avatar(n.actor, 34) + "<span><b>" + esc(noteText(n)) + "</b><small>" +
            esc((c ? c.acronym + " " + c.year + " · " : "") + ago(n.created_at)) + "</small></span></a>" +
            (n.waiting ? '<div class="row-actions"><button class="btn sun small" data-spk="' + n.topic.id + ':1">' + esc(L("是我本人", "This is me")) + '</button><button class="btn ghost small" data-spk="' + n.topic.id + ':0">' + esc(L("不是我", "Not me")) + "</button></div>" : "") + "</li>";
        }).join("") + "</ul></section>";
      if (done) done();
    }).catch(function () {});
  };
  document.addEventListener("click", function (e) {
    var el = e.target.closest(".forum-notes [data-spk], .forum-notes [data-notes-read]");
    if (!el) return;
    var box = el.closest(".forum-notes").parentNode;
    var after = function () { CN.forumNotes(box); if (CN.refreshUnread) CN.refreshUnread(); };
    if (el.dataset.spk) {
      var a = el.dataset.spk.split(":");
      CN.api("POST", "/api/forum/topics/" + a[0] + "/speaker", { accept: a[1] === "1" }).then(function () { CN.toast(a[1] === "1" ? L("已确认", "Confirmed") : L("完成", "Done")); after(); }).catch(errToast);
    } else CN.api("POST", "/api/forum/notes/read", {}).then(after).catch(errToast);
  });
})();
