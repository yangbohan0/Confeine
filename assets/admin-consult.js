/* Data center: paid expert consultations (server/consult.js). Manual bank-transfer payments, payouts and disputes.
   Loaded only by admin.html. */
(function () {
  "use strict";
  var CN = window.CN, L = CN.L, esc = CN.esc;
  function money(m, c) { return m == null ? "—" : c + " " + (m / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function when(iso) { return iso ? iso.slice(0, 16).replace("T", " ") : ""; }
  var ST = { requested: "Requested", awaiting_payment: "Awaiting payment", funded: "Funded", delivered: "Delivered", released: "Released", declined: "Declined", cancelled: "Cancelled", disputed: "Disputed", refunded: "Refunded" };

  CN.adminConsults = function (body, query) {
    var filter = query.get("status") || "action";
    function load() {
      CN.api("GET", "/api/admin/consults?status=" + encodeURIComponent(filter === "all" ? "" : filter)).then(function (j) {
        var cfg = j.config;
        var tabs = [["action", L("待处理", "Needs action")], ["all", L("全部", "All")], ["funded", L("托管中", "Funded")], ["released", L("已放款", "Released")], ["disputed", L("争议", "Disputed")]];
        body.innerHTML = '<div class="subtabs">' + tabs.map(function (t) { return '<a class="' + (filter === t[0] ? "on" : "") + '" href="#/?tab=consults&status=' + t[0] + '">' + esc(t[1]) + "</a>"; }).join("") + "</div>" +
          '<p class="muted small">' + esc(L("支付方式：", "Payment: ") + (cfg.online ? "Stripe Connect" : L("银行转账（未设置 STRIPE_SECRET_KEY）", "bank transfer (STRIPE_SECRET_KEY not set)")) +
            L("；专家：", " · Experts: ") + j.experts.map(function (e) { return e.status + " " + e.n; }).join(", ") + L("；已完成交易：", " · Released: ") +
            (j.released.map(function (r) { return money(r.gross, r.currency) + " (fee " + money(r.fee, r.currency) + ")"; }).join(", ") || "—")) + "</p>" +
          (j.consults.length ? '<div class="review-list">' + j.consults.map(function (c) {
            var act = "";
            if (c.status === "awaiting_payment" && c.provider === "manual") act += '<button class="btn small" data-cact="funded">' + esc(L("已收到客户付款", "Payment received")) + "</button>";
            if (c.status === "released" && c.payout_status === "pending") act += '<button class="btn small" data-cact="payout_paid">' + esc(L("已向专家转账", "Payout sent")) + "</button>" +
              (c.provider !== "manual" && !c.payouts_ready ? '<span class="muted small">' + esc(L("专家尚未完成 Stripe 收款设置", "Expert has not finished Stripe payout set-up")) + "</span>" : "");
            if (["disputed", "funded", "delivered"].indexOf(c.status) >= 0) act += '<button class="btn ghost small" data-cact="release">' + esc(L("放款给专家", "Release to expert")) + '</button><button class="btn ghost small" data-cact="refund">' + esc(L("退款给客户", "Refund client")) + "</button>";
            return '<article class="review" data-cid="' + c.id + '"><div class="review-top"><span class="chip' + (c.status === "disputed" ? " warn-chip" : "") + '">' + esc(ST[c.status] || c.status) + "</span><b>" + esc(c.ref + " · " + c.title) + "</b>" +
              '<span class="muted small">' + esc(c.expert.name + " ← " + c.company + " (" + (c.client_email || "") + ")") + '</span><span class="conf-meter">' + esc(when(c.created_at)) + "</span></div>" +
              '<div class="review-body"><p class="small">' + esc(c.service_title + " · " + money(c.amount, c.currency) + " · fee " + money(c.fee, c.currency) + " · net " + money(c.payout, c.currency) +
                " · " + (c.provider || "—") + (c.invoice_no ? " · " + c.invoice_no : "") + (c.payment_ref ? " · pay " + c.payment_ref : "") + (c.payout_status ? " · payout " + c.payout_status + (c.payout_ref ? " " + c.payout_ref : "") : "")) + "</p>" +
              (c.billing_email || c.billing_address ? '<p class="small muted">' + esc(L("账单：", "Billing: ") + [c.billing_email, c.billing_address, c.tax_id].filter(Boolean).join(" · ")) + "</p>" : "") +
              (c.dispute_note ? "<blockquote>" + esc(c.dispute_note) + "</blockquote>" : "") + "</div>" +
              (act ? '<div class="row-actions"><input class="small" data-ref placeholder="' + esc(L("参考号（选填）", "Reference (optional)")) + '">' + act + "</div>" : "") + "</article>";
          }).join("") + "</div>" : '<div class="empty"><h3>' + esc(L("没有记录", "Nothing here")) + "</h3></div>");
      }).catch(function (e) { body.innerHTML = '<p class="muted">' + esc(CN.errText(e)) + "</p>"; });
    }
    body.onclick = function (e) {
      var b = e.target.closest("[data-cact]");
      if (!b) return;
      var card = b.closest("[data-cid]"), ref = card.querySelector("[data-ref]");
      if ((b.dataset.cact === "refund" || b.dataset.cact === "release") && !confirm(b.textContent + "?")) return;
      CN.api("POST", "/api/admin/consults/" + card.dataset.cid, { action: b.dataset.cact, ref: ref ? ref.value : "" }).then(function () { CN.toast(L("已更新", "Updated")); load(); })
        .catch(function (err) { CN.toast(CN.errText(err), "bad"); });
    };
    load();
  };
})();
