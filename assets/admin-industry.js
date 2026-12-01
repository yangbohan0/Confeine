/* Data center: talk claims, attendee-transcribed programmes, and organisation accounts. Loaded only by admin.html. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;

  function when(iso) { return iso ? iso.slice(0, 16).replace("T", " ") : ""; }

  /* ---------------- talk claims and programme contributions ---------------- */
  CN.adminClaims = function (body, overview) {
    function load() {
      Promise.all([CN.api("GET", "/api/admin/claims"), CN.api("GET", "/api/admin/programme-contribs")]).then(function (r) {
        var claims = r[0].claims, contribs = r[1].items;
        body.innerHTML = "<h2>" + esc(L("待审报告认领", "Talk claims awaiting review")) + "</h2>" +
          (claims.length ? '<div class="review-list">' + claims.map(function (c) {
            var t = c.talk, cf = t.conf || {};
            return '<article class="review" data-talk="' + t.id + '" data-user="' + c.user.id + '"><div class="review-top"><span class="chip' + (c.name_match ? "" : " warn-chip") + '">' +
              esc(c.name_match ? L("姓名一致", "Name matches") : L("姓名不一致", "Name differs")) + '</span><a href="/#/u/' + c.user.id + '" target="_blank" rel="noopener"><b>' + esc(c.user.name) + "</b></a>" +
              '<span class="muted small">' + esc([c.user.institution, c.user.openalex_id ? "OpenAlex" : "", c.user.work_email_verified ? L("工作邮箱已验证", "work email verified") : ""].filter(Boolean).join(" · ")) + "</span>" +
              '<span class="conf-meter">' + esc(when(c.created_at)) + "</span></div>" +
              '<div class="review-body"><p><b>' + esc(cf.acronym ? cf.acronym + " " + cf.year : t.conf_id) + "</b> · " + esc(t.title) + "</p><p class=\"muted small\">" + esc(L("日程中的报告人：", "Listed speakers: ") + (t.speakers || "—")) + "</p></div>" +
              '<div class="row-actions"><button class="btn small" data-claim-ok="1">' + esc(L("确认", "Approve")) + '</button><button class="btn ghost small" data-claim-ok="0">' + esc(L("拒绝", "Reject")) + "</button></div></article>";
          }).join("") + "</div>" : '<p class="muted">' + esc(L("没有待审的认领。姓名一致且账号已验证的认领会自动确认。", "No claims to review. Claims whose name matches and whose account is verified are confirmed automatically.")) + "</p>") +
          "<h2>" + esc(L("参会者整理的日程", "Programmes transcribed by attendees")) + "</h2>" +
          (contribs.length ? '<div class="review-list">' + contribs.map(function (p) {
            var cf = p.conf || {};
            return '<article class="review" data-contrib="' + p.id + '"><div class="review-top"><span class="chip' + (p.status === "pending" ? " warn-chip" : "") + '">' +
              esc({ pending: L("待核实", "To verify"), accepted: L("已核实", "Verified"), reverted: L("已撤下", "Removed") }[p.status] || p.status) + "</span>" +
              '<a href="/#/c/' + encodeURIComponent(p.conf_id) + '?tab=schedule" target="_blank" rel="noopener"><b>' + esc(cf.acronym ? cf.acronym + " " + cf.year : p.conf_id) + "</b></a>" +
              '<span class="muted small">' + esc(L(p.rows + " 项 · ", p.rows + " items · ") + (p.user ? p.user.name : "—")) + '</span><span class="conf-meter">' + esc(when(p.created_at)) + "</span></div>" +
              (p.status === "pending" ? '<div class="row-actions"><button class="btn small" data-contrib-act="accept">' + esc(L("核实无误", "Mark verified")) + '</button><button class="btn ghost small" data-contrib-act="revert">' +
                esc(L("撤下该日程", "Remove this programme")) + "</button></div>" : "") + "</article>";
          }).join("") + "</div>" : '<p class="muted">' + esc(L("暂无参会者整理的日程。", "No attendee-transcribed programmes.")) + "</p>");
      }).catch(function (e) { body.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    body.onclick = function (e) {
      var b = e.target.closest("[data-claim-ok]");
      if (b) {
        var card = b.closest("[data-talk]");
        CN.api("POST", "/api/admin/claims/" + card.dataset.talk + "/" + card.dataset.user, { approve: b.dataset.claimOk === "1" })
          .then(function () { CN.toast(L("已处理", "Done")); overview(); load(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
        return;
      }
      var a = e.target.closest("[data-contrib-act]");
      if (a) {
        if (a.dataset.contribAct === "revert" && !confirm(L("撤下后，该会议的日程以及参会者对报告的收藏都将删除。确定吗？", "Removing it deletes the conference's programme and attendees' saved talks. Continue?"))) return;
        CN.api("POST", "/api/admin/programme-contribs/" + a.closest("[data-contrib]").dataset.contrib, { action: a.dataset.contribAct })
          .then(function () { CN.toast(L("已处理", "Done")); overview(); load(); }).catch(function (err) { CN.toast(CN.errText(err), "bad"); });
      }
    };
    load();
  };

  /* ---------------- organisation accounts ---------------- */
  CN.adminOrgs = function (body, overview) {
    var ST = { pending: L("待审核", "Pending"), verified: L("已认证", "Verified"), rejected: L("需补充", "Changes requested"), suspended: L("已暂停", "Suspended") };
    function load() {
      CN.api("GET", "/api/admin/orgs").then(function (j) {
        body.innerHTML = '<p class="muted small">' + esc(L("开放企业合作的学者：" + j.experts + " 位。机构须认证通过且服务有效期未过，才能查找专家并发出邀请；每月邀请数由“配额”控制。",
          "Scholars open to industry collaboration: " + j.experts + ". An organisation can search and send proposals only when verified and within its paid period; the quota limits proposals per month.")) + "</p>" +
          (j.orgs.length ? '<div class="review-list">' + j.orgs.map(function (o) {
            return '<article class="review" data-org="' + o.id + '"><div class="review-top"><span class="chip' + (o.status === "pending" ? " warn-chip" : "") + '">' + esc(ST[o.status] || o.status) + "</span><b>" + esc(o.name) + "</b>" +
              '<span class="muted small">' + esc([o.reg_no, CN.countryName(o.country), o.industry].filter(Boolean).join(" · ")) + '</span><span class="conf-meter">' + esc(when(o.created_at)) + "</span></div>" +
              '<div class="review-body"><p>' + esc([o.contact_name, o.contact_role].filter(Boolean).join(", ")) + ' · <a href="mailto:' + esc(o.email) + '">' + esc(o.email) + "</a>" +
              (o.website && CN.safeUrl(o.website) ? ' · <a href="' + esc(o.website) + '" target="_blank" rel="noopener">' + esc(o.website) + "</a>" : "") + "</p>" +
              (o.about ? "<blockquote>" + esc(o.about) + "</blockquote>" : "") +
              "<p>" + (o.has_licence ? '<a href="/api/admin/orgs/' + o.id + '/licence" target="_blank" rel="noopener">' + esc(L("查看营业执照", "View the certificate")) + "</a>" : '<span class="muted">' + esc(L("尚未上传营业执照", "No certificate uploaded")) + "</span>") +
              ' · <span class="muted small">' + esc(L("邀请 " + o.proposals + "，已接受 " + o.accepted + "；本月 " + o.used + " / " + o.quota, "Proposals " + o.proposals + ", accepted " + o.accepted + "; this month " + o.used + " of " + o.quota)) + "</span></p>" +
              '<div class="form-grid"><label class="f"><span>' + esc(L("服务有效期至", "Paid until")) + '</span><input type="date" data-o="paid_until" value="' + esc(o.paid_until || "") + '"></label>' +
              '<label class="f"><span>' + esc(L("每月邀请配额", "Proposals per month")) + '</span><input type="number" min="0" max="1000" data-o="quota" value="' + esc(o.quota) + '"></label>' +
              '<label class="f wide"><span>' + esc(L("审核意见（机构可见）", "Note to the organisation")) + '</span><input data-o="note" maxlength="500" value="' + esc(o.review_note || "") + '"></label></div></div>' +
              '<div class="row-actions">' + (o.status !== "verified" ? '<button class="btn small" data-oact="verified">' + esc(L("认证通过", "Verify")) + "</button>" : "") +
              (o.status !== "rejected" && o.status !== "verified" ? '<button class="btn ghost small" data-oact="rejected">' + esc(L("要求补充", "Request changes")) + "</button>" : "") +
              (o.status === "verified" ? '<button class="btn ghost small" data-oact="suspended">' + esc(L("暂停", "Suspend")) + "</button>" : "") +
              '<button class="btn ghost small" data-oact="save">' + esc(L("保存", "Save")) + "</button></div></article>";
          }).join("") + "</div>" : '<div class="empty"><h3>' + esc(L("暂无机构申请", "No applications yet")) + "</h3><p>" + esc(L("机构在 #/industry 页面申请后会出现在这里。", "Applications made from the For industry page appear here.")) + "</p></div>");
      }).catch(function (e) { body.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    body.onclick = function (e) {
      var b = e.target.closest("[data-oact]");
      if (!b) return;
      var card = b.closest("[data-org]"), val = function (k) { return card.querySelector('[data-o="' + k + '"]').value; };
      var payload = { paid_until: val("paid_until"), quota: val("quota"), note: val("note") };
      if (b.dataset.oact !== "save") payload.status = b.dataset.oact;
      CN.api("POST", "/api/admin/orgs/" + card.dataset.org, payload).then(function () { CN.toast(L("已保存", "Saved")); overview(); load(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    };
    load();
  };
})();
