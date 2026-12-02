"use strict";
/*
 * Payments for paid expert consultations (server/consult.js), without dependencies.
 *
 * Provider: Stripe Connect, "separate charges and transfers".
 *   - The client pays Confeine through Stripe Checkout (a page hosted by Stripe: card details never reach us).
 *   - The money stays in the platform's Stripe balance while the consultation takes place (payment protection).
 *   - When the client confirms completion (or the release period passes), Confeine transfers the expert's share
 *     to the expert's Stripe Express account; Stripe pays it out to their bank. Experts enter their bank details
 *     in Stripe's hosted onboarding, never on Confeine.
 *
 * Configuration (environment):
 *   STRIPE_SECRET_KEY       sk_live_… or sk_test_…; without it, online payment is off and bookings use manual
 *                           bank transfer handled in the data center.
 *   STRIPE_WEBHOOK_SECRET   whsec_…, to verify webhook calls to /api/pay/stripe/webhook (optional: the client's
 *                           return to the site also checks the payment).
 *
 * Every function returns plain objects; failures throw an Error with .code = "payment_provider".
 */
const crypto = require("node:crypto");

function form(obj, prefix, out) {
  out = out || [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out;
}

function createStripe(env = process.env, fetchImpl = globalThis.fetch) {
  const key = env.STRIPE_SECRET_KEY || "";
  const hookSecret = env.STRIPE_WEBHOOK_SECRET || "";
  async function call(method, path, params, idem) {
    const headers = { Authorization: "Bearer " + key, "Stripe-Version": "2024-06-20" };
    let body;
    if (params && method !== "GET") { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = form(params).join("&"); }
    if (idem) headers["Idempotency-Key"] = idem;
    const qs = params && method === "GET" ? "?" + form(params).join("&") : "";
    const r = await fetchImpl("https://api.stripe.com/v1" + path + qs, { method, headers, body, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error((j.error && j.error.message) || "Stripe error " + r.status);
      e.code = "payment_provider";
      throw e;
    }
    return j;
  }
  return {
    name: "stripe",
    enabled: () => !!key,
    // An Express account for an expert: Stripe collects identity and bank details on its own pages.
    async createAccount({ email, country, userId }) {
      const a = await call("POST", "/accounts", { type: "express", email, country: country || undefined,
        capabilities: { transfers: { requested: true } }, metadata: { confeine_user: userId } }, "acct-" + userId);
      return { id: a.id };
    },
    async onboardingLink(accountId, refreshUrl, returnUrl) {
      const l = await call("POST", "/account_links", { account: accountId, refresh_url: refreshUrl, return_url: returnUrl, type: "account_onboarding" });
      return { url: l.url };
    },
    async dashboardLink(accountId) {
      const l = await call("POST", `/accounts/${accountId}/login_links`, {});
      return { url: l.url };
    },
    async accountStatus(accountId) {
      const a = await call("GET", "/accounts/" + accountId);
      return { payouts_enabled: !!a.payouts_enabled, details_submitted: !!a.details_submitted };
    },
    async checkout({ amount, currency, title, consultId, ref, email, successUrl, cancelUrl }) {
      const s = await call("POST", "/checkout/sessions", {
        mode: "payment", success_url: successUrl, cancel_url: cancelUrl, customer_email: email || undefined, client_reference_id: String(consultId),
        line_items: { 0: { quantity: 1, price_data: { currency: currency.toLowerCase(), unit_amount: amount, product_data: { name: title.slice(0, 250), description: "Confeine consultation " + ref } } } },
        payment_intent_data: { transfer_group: "consult_" + consultId, description: "Confeine consultation " + ref, metadata: { consult: consultId } },
        metadata: { consult: consultId },
      }, `checkout-${consultId}-${amount}-${currency}`);
      return { id: s.id, url: s.url };
    },
    // Whether a Checkout session has been paid, and the charge the transfer will be drawn from.
    async checkoutStatus(sessionId) {
      const s = await call("GET", "/checkout/sessions/" + sessionId, { expand: { 0: "payment_intent" } });
      const pi = s.payment_intent && typeof s.payment_intent === "object" ? s.payment_intent : null;
      return { paid: s.payment_status === "paid", payment_intent: pi ? pi.id : s.payment_intent || "", charge: pi ? pi.latest_charge || "" : "" };
    },
    async transfer({ amount, currency, destination, consultId, charge }) {
      const t = await call("POST", "/transfers", { amount, currency: currency.toLowerCase(), destination, transfer_group: "consult_" + consultId,
        source_transaction: charge || undefined, metadata: { consult: consultId } }, "transfer-" + consultId);
      return { id: t.id };
    },
    async refund({ paymentIntent, consultId }) {
      const r = await call("POST", "/refunds", { payment_intent: paymentIntent, metadata: { consult: consultId } }, "refund-" + consultId);
      return { id: r.id };
    },
    // Stripe-Signature: t=<time>,v1=<hmac>. Returns the parsed event, or null when the signature is wrong.
    verifyWebhook(raw, header, toleranceSec = 300) {
      if (!hookSecret || !header) return null;
      const parts = Object.fromEntries(String(header).split(",").map((p) => p.split("=")).filter((p) => p.length === 2));
      const t = parseInt(parts.t, 10);
      if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return null;
      const want = crypto.createHmac("sha256", hookSecret).update(t + "." + raw.toString("utf8")).digest("hex");
      const got = String(header).split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
      if (!got.some((g) => g.length === want.length && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(want)))) return null;
      try { return JSON.parse(raw.toString("utf8")); } catch { return null; }
    },
  };
}

module.exports = { createStripe };
