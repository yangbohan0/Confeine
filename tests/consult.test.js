"use strict";
// Paid expert consultations: expert set-up, public booking page, booking life cycle with payment held until
// completion, tiered fees, manual and online (fake Stripe) payment, disputes and refunds. Run: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server/index.js");
const { feeFor, loadConfig, slugify } = require("../server/consult.js");
const { createStripe } = require("../server/payments.js");

let server, base, app, clock = Date.parse("2026-12-02T01:00:00Z");
const jar = {}, ids = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "confeine-consult-"));
const calls = [];
let online = false;
const fakePay = {
  name: "stripe",
  enabled: () => online,
  createAccount: async (x) => { calls.push(["account", x.userId]); return { id: "acct_" + x.userId }; },
  onboardingLink: async (a) => ({ url: "https://connect.stripe.test/" + a }),
  dashboardLink: async (a) => ({ url: "https://dash.stripe.test/" + a }),
  accountStatus: async () => ({ payouts_enabled: true, details_submitted: true }),
  checkout: async (x) => { calls.push(["checkout", x.consultId, x.amount, x.currency]); return { id: "cs_" + x.consultId, url: "https://checkout.stripe.test/cs_" + x.consultId }; },
  checkoutStatus: async (id) => ({ paid: true, payment_intent: "pi_" + id, charge: "ch_" + id }),
  transfer: async (x) => { calls.push(["transfer", x.consultId, x.amount, x.destination]); return { id: "tr_" + x.consultId }; },
  refund: async (x) => { calls.push(["refund", x.consultId, x.paymentIntent]); return { id: "re_" + x.consultId }; },
  verifyWebhook: () => null,
};

async function call(who, method, p, body) {
  const headers = { "x-confeine": "1" };
  if (jar[who]) headers.cookie = jar[who];
  if (body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(body); }
  const r = await fetch(base + p, { method, headers, body, redirect: "manual" });
  const c = r.headers.get("set-cookie");
  if (c) jar[who] = c.split(";")[0];
  let json = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json, headers: r.headers };
}
async function register(who, name) {
  const r = await call(who, "POST", "/api/register", { email: who + "@test.org", password: "password123", name: name || who, accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  ids[who] = r.json.user.id;
}

before(async () => {
  app = createApp({ dataDir, imageProxy: false, tracker: false, emailTimer: false, onsiteTimer: false, recordsTimer: false, consultTimer: false, limitFactor: 100, enterprise: true,
    adminEmails: "boss@test.org", clock: () => clock, payments: fakePay, pusher: { enabled: {}, send: async () => [] } });
  server = app.server;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
  await register("boss");
  await register("prof", "Siti Aminah Abdullah");
  await register("co", "Daniel Tan");
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test("fees are marginal and fall as the amount grows", () => {
  const cfg = loadConfig();
  const at = (usd) => feeFor(cfg, usd * 100, "USD");
  assert.equal(at(500).fee, 10000);               // 20% of 500
  assert.equal(at(1000).rate, 0.2);
  assert.equal(at(2000).fee, 35000);              // 200 + 150
  assert.equal(at(10000).fee, 130000);            // 200 + 600 + 500
  assert.ok(at(50000).rate < 0.1 && at(50000).rate > 0.09);
  for (const usd of [100, 999, 1001, 5000, 20000, 100000]) assert.equal(at(usd).fee + at(usd).payout, usd * 100);
  // A higher price never leaves the expert with less.
  let last = 0;
  for (let usd = 50; usd < 30000; usd += 137) { const p = at(usd).payout; assert.ok(p >= last); last = p; }
  // Other currencies use the reference rate: MYR 4,500 ≈ USD 990, still in the first band.
  assert.equal(feeFor(cfg, 450000, "MYR").rate, 0.2);
  assert.equal(slugify("Siti Aminah Abdullah"), "siti-aminah-abdullah");
  assert.equal(slugify("Zoë Müller-Lüdenscheidt"), "zoe-muller-ludenscheidt");
});

test("an expert sets up a profile, services and terms before the page goes live", async () => {
  let r = await call("prof", "GET", "/api/me/expert");
  assert.equal(r.json.expert, null);
  assert.equal(r.json.suggested_slug, "siti-aminah-abdullah");
  r = await call("prof", "PUT", "/api/me/expert", { headline: "Polymer chemistry and sustainable packaging", expertise: "Biodegradable polymers; life-cycle assessment", languages: "English, Malay", currency: "MYR" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.expert.missing, ["services", "terms"]);
  r = await call("prof", "POST", "/api/me/expert/status", { status: "active" });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "setup_incomplete");
  // Not visible to the public while a draft.
  assert.equal((await call("co", "GET", "/api/experts/siti-aminah-abdullah")).status, 404);
  assert.equal((await call("prof", "GET", "/api/experts/siti-aminah-abdullah")).status, 200); // own preview
  r = await call("prof", "PUT", "/api/me/expert/services", { services: [{ kind: "hourly", title: "Advisory call", price: 0.5 }] });
  assert.equal(r.json.error, "amount_too_small");
  r = await call("prof", "PUT", "/api/me/expert/services", { services: [
    { kind: "hourly", title: "Advisory call", description: "Video call on materials selection.", price: 800, max_hours: 3 },
    { kind: "fixed", title: "Technical review of a report", price: 4500 },
    { kind: "quote", title: "Research project", price: 20000 },
  ] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.expert.services.length, 3);
  assert.equal(r.json.expert.services[0].price, 80000);
  ids.hourly = r.json.expert.services[0].id; ids.fixed = r.json.expert.services[1].id; ids.quote = r.json.expert.services[2].id;
  r = await call("prof", "POST", "/api/me/expert/terms", { accept: true });
  assert.equal(r.json.error, "policy_required");
  r = await call("prof", "POST", "/api/me/expert/terms", { accept: true, institution_policy: true });
  assert.deepEqual(r.json.expert.missing, []);
  r = await call("prof", "POST", "/api/me/expert/status", { status: "active" });
  assert.equal(r.json.expert.status, "active");
  // A custom slug, and the short link.
  assert.equal((await call("prof", "PUT", "/api/me/expert", { slug: "admin" })).json.error, "invalid_slug");
  r = await call("prof", "PUT", "/api/me/expert", { slug: "siti-polymers" });
  assert.equal(r.json.expert.slug, "siti-polymers");
  r = await call("co", "GET", "/x/siti-polymers");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/#/expert/siti-polymers");
  r = await fetch(base + "/api/experts/siti-polymers").then((x) => x.json());
  assert.equal(r.expert.user.name, "Siti Aminah Abdullah");
  assert.equal(r.expert.services.length, 3);
  assert.equal(r.expert.user.email, undefined);
  assert.equal((await call("co", "GET", "/api/users/" + ids.prof + "/expert")).json.expert.slug, "siti-polymers");
});

test("booking with manual bank transfer: request, accept, pay, deliver, confirm, payout", async () => {
  let r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.hourly, hours: 2, title: "Packaging film choice", brief: "x".repeat(10), company: "Acme" , accept_terms: true });
  assert.equal(r.json.error, "brief_too_short");
  r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.hourly, hours: 9, title: "Packaging film choice", company: "Acme Packaging Sdn Bhd",
    brief: "We are choosing between PLA and PBAT blends for a food packaging film and would like an expert view.", billing_email: "ap@acme.test", accept_terms: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const c = r.json.consult;
  assert.equal(c.hours, 3); // capped at the service's maximum
  assert.equal(c.amount, 240000);
  assert.equal(c.currency, "MYR");
  assert.equal(c.fee, undefined); // the client does not see the fee split
  assert.equal(c.status, "requested");
  assert.equal((await call("prof", "POST", "/api/experts/siti-polymers/book", { service_id: ids.hourly, title: "Self", brief: "y".repeat(50), company: "X", accept_terms: true })).json.error, "cannot_book_yourself");
  let me = await call("prof", "GET", "/api/me");
  assert.equal(me.json.pending.consult, 1);
  // Paying before acceptance is refused.
  assert.equal((await call("co", "POST", `/api/consults/${c.id}/pay`)).status, 409);
  r = await call("prof", "POST", `/api/consults/${c.id}/accept`, { note: "Happy to help. Shall we meet on Thursday?" });
  assert.equal(r.json.consult.status, "awaiting_payment");
  assert.equal(r.json.consult.fee, 48000); // MYR 2,400 ≈ USD 528: 20%
  assert.equal(r.json.consult.payout, 192000);
  assert.ok(r.json.consult.room);
  r = await call("co", "POST", `/api/consults/${c.id}/pay`);
  assert.equal(r.json.manual, true);
  assert.equal(r.json.consult.provider, "manual");
  // The data center records the bank transfer.
  assert.equal((await call("co", "POST", `/api/admin/consults/${c.id}`, { action: "funded" })).status, 403);
  r = await call("boss", "POST", `/api/admin/consults/${c.id}`, { action: "funded", ref: "BANK-0001" });
  assert.equal(r.json.consult.status, "funded");
  assert.match(r.json.consult.invoice_no, /^CF-2026-0+1$/);
  assert.equal((await call("co", "POST", `/api/consults/${c.id}/confirm`)).status, 409);
  r = await call("prof", "POST", `/api/consults/${c.id}/deliver`, { note: "Call held; summary sent." });
  assert.equal(r.json.consult.status, "delivered");
  r = await call("co", "POST", `/api/consults/${c.id}/confirm`);
  assert.equal(r.json.consult.status, "released");
  r = await call("prof", "GET", `/api/consults/${c.id}`);
  assert.equal(r.json.consult.payout_status, "pending"); // manual payout by the data center
  r = await call("boss", "POST", `/api/admin/consults/${c.id}`, { action: "payout_paid", ref: "PAYOUT-1" });
  assert.equal(r.json.consult.payout_status, "paid");
  const list = await call("boss", "GET", "/api/admin/consults");
  assert.equal(list.json.released[0].gross, 240000);
});

test("quotes, declines and cancellations", async () => {
  let r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.quote, title: "Six-month pilot study", company: "Acme Packaging Sdn Bhd", budget: "MYR 30,000–50,000",
    brief: "A six-month pilot study on compostable films, with monthly progress meetings and a final report.", accept_terms: true });
  const id = r.json.consult.id;
  assert.equal(r.json.consult.amount, null);
  assert.equal((await call("prof", "POST", `/api/consults/${id}/accept`, {})).json.error, "missing_amount");
  r = await call("prof", "POST", `/api/consults/${id}/accept`, { amount: 45000, schedule: "January to June 2027" });
  assert.equal(r.json.consult.amount, 4500000);
  assert.ok(r.json.consult.fee < 4500000 * 0.2); // MYR 45,000 ≈ USD 9,900: below 20%
  r = await call("co", "POST", `/api/consults/${id}/cancel`, { reason: "Budget moved" });
  assert.equal(r.json.consult.status, "cancelled");
  r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.fixed, title: "Report review", company: "Acme", brief: "Please review our 40-page technical report on film permeability.", accept_terms: true });
  r = await call("prof", "POST", `/api/consults/${r.json.consult.id}/decline`, { reason: "Outside my area" });
  assert.equal(r.json.consult.status, "declined");
});

test("online payment holds the money until release, then transfers the expert's share", async () => {
  online = true;
  let r = await call("prof", "POST", "/api/me/expert/payouts");
  assert.equal(r.json.url, "https://connect.stripe.test/acct_" + ids.prof);
  r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.fixed, title: "Report review", company: "Acme", brief: "Please review our 40-page technical report on film permeability.", accept_terms: true });
  const id = r.json.consult.id;
  await call("prof", "POST", `/api/consults/${id}/accept`, {});
  r = await call("co", "POST", `/api/consults/${id}/pay`);
  assert.equal(r.json.url, "https://checkout.stripe.test/cs_" + id);
  r = await call("co", "POST", `/api/consults/${id}/sync`);
  assert.equal(r.json.consult.status, "funded");
  await call("prof", "POST", `/api/consults/${id}/deliver`, { note: "Review sent." });
  // Payouts not set up yet: released but waiting.
  clock += 8 * 864e5;
  await app.consultTick();
  r = await call("prof", "GET", `/api/consults/${id}`);
  assert.equal(r.json.consult.status, "released");
  assert.equal(r.json.consult.payout_status, "pending");
  assert.ok(!calls.some((c) => c[0] === "transfer"));
  r = await call("prof", "POST", "/api/me/expert/payouts/refresh");
  assert.equal(r.json.ready, true);
  await new Promise((res) => setTimeout(res, 50));
  r = await call("prof", "GET", `/api/consults/${id}`);
  assert.equal(r.json.consult.payout_status, "paid");
  const t = calls.find((c) => c[0] === "transfer");
  assert.deepEqual(t, ["transfer", id, 360000, "acct_" + ids.prof]); // MYR 4,500 less 20%
});

test("a dispute holds the payment and the data center can refund it", async () => {
  let r = await call("co", "POST", "/api/experts/siti-polymers/book", { service_id: ids.fixed, title: "Second review", company: "Acme", brief: "Please review the second version of our technical report on permeability.", accept_terms: true });
  const id = r.json.consult.id;
  await call("prof", "POST", `/api/consults/${id}/accept`, {});
  await call("co", "POST", `/api/consults/${id}/pay`);
  await call("co", "POST", `/api/consults/${id}/sync`);
  await call("prof", "POST", `/api/consults/${id}/deliver`, {});
  assert.equal((await call("co", "POST", `/api/consults/${id}/dispute`, { reason: "short" })).json.error, "reason_too_short");
  r = await call("co", "POST", `/api/consults/${id}/dispute`, { reason: "The review did not cover the sections we agreed on." });
  assert.equal(r.json.consult.status, "disputed");
  clock += 30 * 864e5;
  await app.consultTick(); // no automatic release while disputed
  assert.equal((await call("co", "GET", `/api/consults/${id}`)).json.consult.status, "disputed");
  r = await call("boss", "POST", `/api/admin/consults/${id}`, { action: "refund", reason: "Scope not delivered" });
  assert.equal(r.json.consult.status, "refunded");
  assert.ok(calls.some((c) => c[0] === "refund" && c[1] === id));
  online = false;
});

test("webhook needs a valid Stripe signature", async () => {
  const r = await fetch(base + "/api/pay/stripe/webhook", { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=00" } });
  assert.equal(r.status, 400);
  const s = createStripe({ STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec_x" });
  const raw = Buffer.from(JSON.stringify({ type: "account.updated" }));
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", "whsec_x").update(t + "." + raw).digest("hex");
  assert.equal(s.verifyWebhook(raw, `t=${t},v1=${sig}`).type, "account.updated");
  assert.equal(s.verifyWebhook(raw, `t=${t},v1=${sig.replace(/.$/, (c) => (c === "0" ? "1" : "0"))}`), null);
});
