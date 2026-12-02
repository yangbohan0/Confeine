"use strict";
/*
 * Paid expert consultations, built around the scholar.
 *
 * Experts
 *   Any scholar may opt in: a profile for clients (headline, expertise, languages, response time), services with
 *   their own prices (by the hour, a fixed fee, or a quote for a project), the terms (including that they follow
 *   their university's rules on outside work) and payouts with the payment provider. Each expert has a public
 *   booking page, #/expert/<slug>, with a short link /x/<slug> to put in an email signature or on a university page.
 *
 * Bookings (consults)
 *   requested ──expert accepts (sets or confirms the price)──▶ awaiting_payment ──client pays──▶ funded
 *   funded ──expert marks delivered──▶ delivered ──client confirms, or release_days pass──▶ released (payout)
 *   The client may cancel before paying; the expert may decline a request or cancel a funded booking (refund).
 *   While funded or delivered, the client may report a problem (disputed); the data center then releases or refunds.
 *   Payment is held by the platform (Stripe Connect, server/payments.js) and transferred to the expert only on
 *   release. Without a payment key, payment and payout are by bank transfer and recorded in the data center.
 *
 * Fees: tiered and marginal (data/consult.json): the larger the amount, the lower the platform's percentage.
 * Experts never pay to list; clients pay the price shown; the expert receives the price less the fee.
 */
const fs = require("node:fs");
const path = require("node:path");

const KINDS = ["hourly", "fixed", "quote"];
const STYLES = ["profile", "menu", "letter"];
const OPEN = ["requested", "awaiting_payment", "funded", "delivered", "disputed"];
const RESERVED = new Set(["admin", "api", "new", "edit", "me", "settings", "help", "support", "confeine", "x", "expert", "experts"]);
const DAY = 864e5;

function loadConfig(file) {
  const raw = JSON.parse(fs.readFileSync(file || path.join(__dirname, "..", "data", "consult.json"), "utf8"));
  const tiers = raw.tiers.map((t) => ({ up_to_usd: t.up_to_usd == null ? null : +t.up_to_usd, rate: +t.rate }));
  return { tiers, usd_per_unit: raw.usd_per_unit, currencies: Object.keys(raw.usd_per_unit), min_amount_usd: raw.min_amount_usd || 0,
    max_amount_usd: raw.max_amount_usd || 1e6, release_days: raw.release_days || 7, terms_version: raw.terms_version || "1" };
}

// Platform fee for an amount in minor units: marginal bands in US dollars.
function feeFor(cfg, amount, currency) {
  const per = cfg.usd_per_unit[currency];
  if (!per || !(amount > 0)) return { fee: 0, payout: amount || 0, rate: 0 };
  const usd = (amount / 100) * per;
  let left = usd, low = 0, feeUsd = 0;
  for (const t of cfg.tiers) {
    const high = t.up_to_usd == null ? Infinity : t.up_to_usd;
    const part = Math.max(0, Math.min(left, high - low));
    feeUsd += part * t.rate;
    left -= part; low = high;
    if (left <= 0) break;
  }
  const rate = feeUsd / usd;
  const fee = Math.round(amount * rate);
  return { fee, payout: amount - fee, rate: Math.round(rate * 10000) / 10000 };
}

function slugify(s) {
  return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

function install(h) {
  const { route, q, json, str, HttpError, limit, screen, publicUser, USER_COLS, nudge, readBody, blockedSet, dmRoom, postMessage, sendMail, siteBase, payments, clock } = h;
  const cfg = h.config || loadConfig();
  const nowMs = () => (clock ? clock() : Date.now());
  const iso = (ms) => (ms == null ? null : new Date(ms).toISOString().replace(/\.\d+Z$/, "Z"));
  const requireAdmin = (ctx) => { if (!ctx.user || !ctx.user.is_admin) throw new HttpError(403, "forbidden"); };
  const online = () => !!(payments && payments.enabled());
  const isOrg = h.isOrg || (() => false);
  const fail = (status, code, extra) => { const e = new HttpError(status, code); e.extra = extra; return e; };

  const expertOf = (userId) => q("SELECT * FROM experts WHERE user_id = ?").get(userId || 0);
  const servicesOf = (userId) => q("SELECT * FROM expert_services WHERE user_id = ? ORDER BY sort, id").all(userId);
  const svcOut = (s) => ({ id: s.id, kind: s.kind, title: s.title, description: s.description, price: s.price, max_hours: s.max_hours });
  const toUsd = (amount, cur) => (amount / 100) * (cfg.usd_per_unit[cur] || 0);
  function money(v, name, cur) {
    if (v === "" || v == null) return null;
    const n = Math.round(Number(v) * 100);
    if (!Number.isFinite(n) || n <= 0) throw new HttpError(400, "invalid_" + name);
    if (toUsd(n, cur) > cfg.max_amount_usd) throw new HttpError(400, "amount_too_large");
    return n;
  }
  function checkAmount(n, cur) {
    if (!(n > 0)) throw new HttpError(400, "invalid_amount");
    if (toUsd(n, cur) < cfg.min_amount_usd) throw fail(400, "amount_too_small", { min_usd: cfg.min_amount_usd });
    if (toUsd(n, cur) > cfg.max_amount_usd) throw new HttpError(400, "amount_too_large");
  }
  function uniqueSlug(base, userId) {
    let s = slugify(base) || "expert-" + userId;
    if (s.length < 3) s = s + "-" + userId;
    if (RESERVED.has(s)) s += "-" + userId;
    let x = s, n = 2;
    while (q("SELECT 1 FROM experts WHERE slug = ? AND user_id != ?").get(x, userId)) x = s + "-" + n++;
    return x;
  }
  function readiness(e, svcs) {
    const missing = [];
    if (!e || e.headline.length < 10) missing.push("profile");
    if (!svcs.length) missing.push("services");
    if (!e || !e.terms_at || e.terms_version !== cfg.terms_version || !e.policy_ok) missing.push("terms");
    return missing;
  }
  const completedCount = (userId) => q("SELECT COUNT(*) n FROM consults WHERE expert_id = ? AND status = 'released'").get(userId).n;
  function expertOut(e, u, own) {
    const out = {
      slug: e.slug, status: e.status, accepting: e.status === "active", headline: e.headline, expertise: e.expertise, languages: e.languages,
      response_days: e.response_days, currency: e.currency, page_style: e.page_style, completed: completedCount(e.user_id),
      user: publicUser(u), services: servicesOf(e.user_id).map(svcOut),
    };
    if (own) Object.assign(out, { terms_ok: !!e.terms_at && e.terms_version === cfg.terms_version, policy_ok: !!e.policy_ok, terms_at: iso(e.terms_at),
      payouts: { provider: online() ? payments.name : "manual", connected: !!e.payout_acct, ready: !!e.payouts_ready },
      missing: readiness(e, servicesOf(e.user_id)) });
    return out;
  }
  function configOut() {
    return { tiers: cfg.tiers, usd_per_unit: cfg.usd_per_unit, currencies: cfg.currencies, min_amount_usd: cfg.min_amount_usd, release_days: cfg.release_days,
      terms_version: cfg.terms_version, online: online(), provider: online() ? payments.name : "manual" };
  }
  route("GET", "/api/consult/config", () => configOut());
  route("GET", "/api/consult/fee", (req, res, ctx, m, query) => {
    const cur = cfg.currencies.includes(query.get("currency")) ? query.get("currency") : "USD";
    const amount = Math.round(Number(query.get("amount")) * 100) || 0;
    return Object.assign({ amount, currency: cur }, feeFor(cfg, amount, cur));
  });

  /* ---------------- the expert's own setup ---------------- */
  function ensureExpert(user) {
    let e = expertOf(user.id);
    if (!e) {
      if (isOrg(user.id)) throw new HttpError(403, "organisation_account");
      const t = nowMs();
      q("INSERT INTO experts (user_id, slug, created_at, updated_at) VALUES (?, ?, ?, ?)").run(user.id, uniqueSlug(user.name, user.id), t, t);
      e = expertOf(user.id);
    }
    return e;
  }
  const meUser = (id) => q(`SELECT ${USER_COLS}, u.email FROM users u WHERE u.id = ?`).get(id);
  route("GET", "/api/me/expert", (req, res, ctx) => {
    const e = expertOf(ctx.user.id);
    return { expert: e ? expertOut(e, meUser(ctx.user.id), true) : null, suggested_slug: e ? e.slug : uniqueSlug(ctx.user.name, ctx.user.id), config: configOut() };
  }, true);
  route("PUT", "/api/me/expert", async (req, res, ctx) => {
    limit(req, "expert", 120, 3600e3);
    const b = await json(req);
    const e = ensureExpert(ctx.user);
    const f = {
      headline: str(b.headline ?? e.headline, 160, "headline"), expertise: str(b.expertise ?? e.expertise, 2000, "expertise"),
      languages: str(b.languages ?? e.languages, 120, "languages"),
      response_days: Math.max(1, Math.min(14, parseInt(b.response_days ?? e.response_days, 10) || 3)),
      currency: cfg.currencies.includes(b.currency) ? b.currency : e.currency,
      page_style: STYLES.includes(b.page_style) ? b.page_style : e.page_style,
      slug: e.slug,
    };
    screen(f.headline, f.expertise, f.languages);
    if (b.slug != null && b.slug !== e.slug) {
      const s = String(b.slug).toLowerCase();
      if (!/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(s) || RESERVED.has(s)) throw new HttpError(400, "invalid_slug");
      if (q("SELECT 1 FROM experts WHERE slug = ? AND user_id != ?").get(s, ctx.user.id)) throw new HttpError(409, "slug_taken");
      f.slug = s;
    }
    // Prices are kept in the expert's currency: changing it is allowed only while nothing is open.
    if (f.currency !== e.currency && q(`SELECT 1 FROM consults WHERE expert_id = ? AND status IN (${OPEN.map(() => "?").join(",")})`).get(ctx.user.id, ...OPEN))
      throw new HttpError(409, "currency_locked");
    q("UPDATE experts SET headline = ?, expertise = ?, languages = ?, response_days = ?, currency = ?, page_style = ?, slug = ?, updated_at = ? WHERE user_id = ?")
      .run(f.headline, f.expertise, f.languages, f.response_days, f.currency, f.page_style, f.slug, nowMs(), ctx.user.id);
    return { expert: expertOut(expertOf(ctx.user.id), meUser(ctx.user.id), true) };
  }, true);
  route("PUT", "/api/me/expert/services", async (req, res, ctx) => {
    limit(req, "expert", 120, 3600e3);
    const e = ensureExpert(ctx.user);
    const b = await json(req);
    const list = Array.isArray(b.services) ? b.services.slice(0, 8) : [];
    const clean = list.map((s, i) => {
      const kind = KINDS.includes(s.kind) ? s.kind : null;
      if (!kind) throw new HttpError(400, "invalid_kind");
      const title = str(s.title, 120, "title");
      if (title.length < 3) throw new HttpError(400, "missing_title");
      const description = str(s.description, 1000, "description");
      screen(title, description);
      const price = money(s.price, "price", e.currency);
      if (kind !== "quote") { if (price == null) throw new HttpError(400, "missing_price"); checkAmount(price, e.currency); }
      const max_hours = kind === "hourly" ? Math.max(1, Math.min(40, parseInt(s.max_hours, 10) || 4)) : 1;
      return { id: +s.id || 0, kind, title, description, price, max_hours, sort: i };
    });
    const have = new Set(servicesOf(ctx.user.id).map((s) => s.id));
    const keep = new Set();
    db_tx(() => {
      for (const s of clean) {
        if (s.id && have.has(s.id)) {
          q("UPDATE expert_services SET kind = ?, title = ?, description = ?, price = ?, max_hours = ?, sort = ? WHERE id = ?").run(s.kind, s.title, s.description, s.price, s.max_hours, s.sort, s.id);
          keep.add(s.id);
        } else {
          const r = q("INSERT INTO expert_services (user_id, kind, title, description, price, max_hours, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(ctx.user.id, s.kind, s.title, s.description, s.price, s.max_hours, s.sort, nowMs());
          keep.add(Number(r.lastInsertRowid));
        }
      }
      for (const id of have) if (!keep.has(id)) q("DELETE FROM expert_services WHERE id = ?").run(id);
      if (!keep.size && e.status === "active") q("UPDATE experts SET status = 'paused' WHERE user_id = ?").run(ctx.user.id);
    });
    return { expert: expertOut(expertOf(ctx.user.id), meUser(ctx.user.id), true) };
  }, true);
  function db_tx(fn) {
    q("BEGIN").run();
    try { fn(); q("COMMIT").run(); } catch (err) { q("ROLLBACK").run(); throw err; }
  }
  route("POST", "/api/me/expert/terms", async (req, res, ctx) => {
    const e = ensureExpert(ctx.user);
    const b = await json(req);
    if (b.accept !== true) throw new HttpError(400, "terms_required");
    if (b.institution_policy !== true) throw new HttpError(400, "policy_required");
    q("UPDATE experts SET terms_version = ?, terms_at = ?, policy_ok = 1, updated_at = ? WHERE user_id = ?").run(cfg.terms_version, nowMs(), nowMs(), e.user_id);
    return { expert: expertOut(expertOf(ctx.user.id), meUser(ctx.user.id), true) };
  }, true);
  route("POST", "/api/me/expert/status", async (req, res, ctx) => {
    const e = expertOf(ctx.user.id);
    if (!e) throw new HttpError(404, "not_found");
    if (e.status === "suspended") throw new HttpError(403, "expert_suspended");
    const b = await json(req);
    const want = b.status === "active" ? "active" : "paused";
    if (want === "active") {
      const missing = readiness(e, servicesOf(e.user_id));
      if (missing.length) throw fail(400, "setup_incomplete", { missing });
    }
    q("UPDATE experts SET status = ?, updated_at = ? WHERE user_id = ?").run(want, nowMs(), e.user_id);
    return { expert: expertOut(expertOf(ctx.user.id), meUser(ctx.user.id), true) };
  }, true);
  // Payout set-up: Stripe's hosted onboarding (identity and bank details stay with Stripe).
  route("POST", "/api/me/expert/payouts", async (req, res, ctx) => {
    limit(req, "payouts", 30, 3600e3);
    const e = ensureExpert(ctx.user);
    if (!online()) return { manual: true };
    let acct = e.payout_acct;
    if (!acct) {
      const u = meUser(ctx.user.id);
      acct = (await payments.createAccount({ email: u.email, country: u.country || undefined, userId: u.id })).id;
      q("UPDATE experts SET payout_acct = ? WHERE user_id = ?").run(acct, e.user_id);
    }
    if (e.payouts_ready) return { url: (await payments.dashboardLink(acct)).url };
    const back = siteBase(req) + "/#/consulting?payouts=1";
    return { url: (await payments.onboardingLink(acct, back, back)).url };
  }, true);
  route("POST", "/api/me/expert/payouts/refresh", async (req, res, ctx) => {
    const e = expertOf(ctx.user.id);
    if (!e || !e.payout_acct || !online()) return { ready: !!(e && e.payouts_ready) };
    const st = await payments.accountStatus(e.payout_acct);
    q("UPDATE experts SET payouts_ready = ? WHERE user_id = ?").run(st.payouts_enabled ? 1 : 0, e.user_id);
    if (st.payouts_enabled) settlePending(e.user_id).catch((err) => console.error("[consult]", err));
    return { ready: st.payouts_enabled };
  }, true);

  /* ---------------- public booking page ---------------- */
  route("GET", "/api/experts/([a-z0-9-]{3,40})", (req, res, ctx, m) => {
    limit(req, "expert-page", 600, 3600e3);
    const e = q("SELECT * FROM experts WHERE slug = ?").get(m[1]);
    const own = !!(e && ctx.user && ctx.user.id === e.user_id);
    if (!e || (e.status !== "active" && !own)) throw new HttpError(404, "expert_not_found");
    const u = q(`SELECT ${USER_COLS}, u.banned FROM users u WHERE u.id = ?`).get(e.user_id);
    if (!u || u.banned) throw new HttpError(404, "expert_not_found");
    if (ctx.user && blockedSet(ctx.user.id).has(u.id)) throw new HttpError(404, "expert_not_found");
    return { expert: expertOut(e, u, false), own, config: configOut() };
  });
  // Which experts accept consultations, for the scholar's profile page.
  route("GET", "/api/users/(\\d+)/expert", (req, res, ctx, m) => {
    const e = q("SELECT slug, status, headline FROM experts WHERE user_id = ?").get(+m[1]);
    return { expert: e && e.status === "active" ? { slug: e.slug, headline: e.headline } : null };
  });

  /* ---------------- bookings ---------------- */
  function consultOut(c, viewer) {
    const side = viewer === "admin" ? "admin" : viewer === c.expert_id ? "expert" : "client";
    const ex = q(`SELECT ${USER_COLS} FROM users u WHERE u.id = ?`).get(c.expert_id);
    const cl = q(`SELECT ${USER_COLS}, u.email FROM users u WHERE u.id = ?`).get(c.client_id);
    const e = expertOf(c.expert_id);
    const out = {
      id: c.id, ref: "C-" + String(c.id).padStart(6, "0"), kind: c.kind, service_title: c.service_title, title: c.title, brief: c.brief, hours: c.hours, budget: c.budget,
      preferred_times: c.preferred_times, company: c.company, company_country: c.company_country, currency: c.currency, amount: c.amount,
      status: c.status, expert_note: c.expert_note, schedule_note: c.schedule_note, delivery_note: c.delivery_note, dispute_note: c.dispute_note, close_reason: c.close_reason,
      provider: c.provider, invoice_no: c.invoice_no, created_at: iso(c.created_at), accepted_at: iso(c.accepted_at), funded_at: iso(c.funded_at),
      delivered_at: iso(c.delivered_at), release_due_at: iso(c.release_due_at), released_at: iso(c.released_at), closed_at: iso(c.closed_at),
      expert: publicUser(ex), expert_slug: e ? e.slug : "", client: publicUser(cl),
    };
    if (out.client) out.client = { id: cl.id, name: cl.name, institution: cl.institution, avatar: cl.avatar };
    if (c.status !== "requested" && c.status !== "declined" && c.status !== "cancelled") out.room = dmRoom(c.expert_id, c.client_id);
    if (side !== "client") Object.assign(out, { fee: c.fee, payout: c.payout, payout_status: c.payout_status, paid_out_at: iso(c.paid_out_at) });
    if (side !== "expert") Object.assign(out, { billing_email: c.billing_email, billing_address: c.billing_address, tax_id: c.tax_id });
    if (side === "admin") Object.assign(out, { client_email: cl && cl.email, payment_ref: c.payment_ref, payout_ref: c.payout_ref, refund_ref: c.refund_ref,
      payouts_ready: !!(e && e.payouts_ready), payout_acct: !!(e && e.payout_acct) });
    out.side = side;
    return out;
  }
  const getConsult = (id) => q("SELECT * FROM consults WHERE id = ?").get(+id || 0);
  function mine(ctx, id, who) {
    const c = getConsult(id);
    if (!c) throw new HttpError(404, "not_found");
    const ok = who === "expert" ? c.expert_id === ctx.user.id : who === "client" ? c.client_id === ctx.user.id : (c.expert_id === ctx.user.id || c.client_id === ctx.user.id);
    if (!ok) throw new HttpError(404, "not_found");
    return c;
  }
  function need(c, ...states) { if (!states.includes(c.status)) throw fail(409, "wrong_state", { status: c.status }); }
  function tell(userId, c, en, zh, link) {
    nudge(userId, { title: "Confeine", body: en, data: { link: link || "#/consults/" + c.id } });
    const u = q("SELECT email, name, is_demo FROM users WHERE id = ?").get(userId);
    if (u && !u.is_demo && sendMail) Promise.resolve().then(() => sendMail({ to: u.email, subject: "Confeine: " + en.slice(0, 90),
      text: `${u.name}, \n\n${en}\n${zh}\n\n${(h.publicUrl || "https://confeine.com").replace(/\/+$/, "")}/${link || "#/consults/" + c.id}\n\n— Confeine` })).catch(() => {});
  }

  route("POST", "/api/experts/([a-z0-9-]{3,40})/book", async (req, res, ctx, m) => {
    limit(req, "book", 20, 3600e3);
    const e = q("SELECT * FROM experts WHERE slug = ?").get(m[1]);
    if (!e || e.status !== "active") throw new HttpError(404, "expert_not_found");
    if (e.user_id === ctx.user.id) throw new HttpError(400, "cannot_book_yourself");
    if (blockedSet(ctx.user.id).has(e.user_id)) throw new HttpError(404, "expert_not_found");
    const b = await json(req);
    const s = q("SELECT * FROM expert_services WHERE id = ? AND user_id = ?").get(+b.service_id || 0, e.user_id);
    if (!s) throw new HttpError(400, "invalid_service");
    if (b.accept_terms !== true) throw new HttpError(400, "terms_required");
    const title = str(b.title, 160, "title"), brief = str(b.brief, 4000, "brief");
    if (title.length < 4) throw new HttpError(400, "missing_title");
    if (brief.length < 40) throw new HttpError(400, "brief_too_short");
    const f = {
      budget: str(b.budget, 120, "budget"), preferred_times: str(b.preferred_times, 300, "preferred_times"),
      company: str(b.company, 160, "company"), company_country: str(b.company_country, 2, "company_country").toUpperCase(),
      billing_email: str(b.billing_email, 200, "billing_email").toLowerCase(), billing_address: str(b.billing_address, 400, "billing_address"), tax_id: str(b.tax_id, 60, "tax_id"),
    };
    if (f.billing_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.billing_email)) throw new HttpError(400, "invalid_billing_email");
    if (!f.company) throw new HttpError(400, "missing_company");
    screen(title, brief, f.company, f.budget);
    if (q("SELECT COUNT(*) n FROM consults WHERE client_id = ? AND expert_id = ? AND status = 'requested'").get(ctx.user.id, e.user_id).n >= 3) throw new HttpError(429, "too_many_requests");
    const hours = s.kind === "hourly" ? Math.max(1, Math.min(s.max_hours, parseInt(b.hours, 10) || 1)) : null;
    const amount = s.kind === "hourly" ? s.price * hours : s.kind === "fixed" ? s.price : null;
    const r = q(`INSERT INTO consults (expert_id, client_id, service_id, kind, service_title, title, brief, hours, budget, preferred_times, company, company_country, billing_email, billing_address, tax_id, currency, amount, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(e.user_id, ctx.user.id, s.id, s.kind, s.title, title, brief, hours, f.budget, f.preferred_times, f.company, f.company_country, f.billing_email, f.billing_address, f.tax_id, e.currency, amount, nowMs());
    const c = getConsult(Number(r.lastInsertRowid));
    tell(e.user_id, c, `New consultation request from ${f.company}: ${title.slice(0, 80)}`, `${f.company} 向您提交了咨询申请：${title.slice(0, 80)}`);
    return { consult: consultOut(c, ctx.user.id) };
  }, true);

  route("GET", "/api/consults", (req, res, ctx) => {
    const asExpert = q("SELECT * FROM consults WHERE expert_id = ? ORDER BY id DESC LIMIT 300").all(ctx.user.id).map((c) => consultOut(c, ctx.user.id));
    const asClient = q("SELECT * FROM consults WHERE client_id = ? ORDER BY id DESC LIMIT 300").all(ctx.user.id).map((c) => consultOut(c, ctx.user.id));
    return { expert: asExpert, client: asClient, config: configOut() };
  }, true);
  route("GET", "/api/consults/(\\d+)", (req, res, ctx, m) => {
    const c = getConsult(m[1]);
    if (c && ctx.user.is_admin && c.expert_id !== ctx.user.id && c.client_id !== ctx.user.id) return { consult: consultOut(c, "admin"), config: configOut() };
    return { consult: consultOut(mine(ctx, m[1]), ctx.user.id), config: configOut() };
  }, true);

  route("POST", "/api/consults/(\\d+)/accept", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1], "expert");
    need(c, "requested");
    const b = await json(req);
    const amount = b.amount != null && b.amount !== "" ? money(b.amount, "amount", c.currency) : c.amount;
    if (amount == null) throw new HttpError(400, "missing_amount");
    checkAmount(amount, c.currency);
    const note = str(b.note, 1500, "note"), sched = str(b.schedule, 300, "schedule");
    screen(note, sched);
    const { fee, payout } = feeFor(cfg, amount, c.currency);
    q("UPDATE consults SET status = 'awaiting_payment', amount = ?, fee = ?, payout = ?, expert_note = ?, schedule_note = ?, accepted_at = ? WHERE id = ?")
      .run(amount, fee, payout, note, sched, nowMs(), c.id);
    const room = dmRoom(c.expert_id, c.client_id);
    q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run(room, c.expert_id);
    q("INSERT OR IGNORE INTO room_members (room, user_id) VALUES (?, ?)").run(room, c.client_id);
    postMessage(room, ctx.user.id, note || `I have accepted your consultation request “${c.title.slice(0, 120)}”. Let us arrange the details here.`);
    tell(c.client_id, c, `${ctx.user.name} accepted your consultation request. Please complete payment to confirm the booking.`, `${ctx.user.name} 已接受您的咨询申请，请完成付款以确认预约。`);
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);
  route("POST", "/api/consults/(\\d+)/decline", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1], "expert");
    need(c, "requested");
    const b = await json(req);
    const reason = str(b.reason, 1000, "reason");
    screen(reason);
    q("UPDATE consults SET status = 'declined', close_reason = ?, closed_at = ? WHERE id = ?").run(reason, nowMs(), c.id);
    tell(c.client_id, c, `${ctx.user.name} is unable to take on your consultation request “${c.title.slice(0, 80)}”.`, `${ctx.user.name} 暂时无法承接您的咨询申请。`);
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);
  route("POST", "/api/consults/(\\d+)/cancel", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1]);
    const b = await json(req);
    const reason = str(b.reason, 1000, "reason");
    if (c.client_id === ctx.user.id && ["requested", "awaiting_payment"].includes(c.status)) {
      q("UPDATE consults SET status = 'cancelled', close_reason = ?, closed_at = ? WHERE id = ?").run(reason, nowMs(), c.id);
      tell(c.expert_id, c, `The consultation request “${c.title.slice(0, 80)}” was withdrawn by the client.`, `客户撤回了咨询申请“${c.title.slice(0, 80)}”。`, "#/consulting");
    } else if (c.expert_id === ctx.user.id && ["awaiting_payment"].includes(c.status)) {
      q("UPDATE consults SET status = 'cancelled', close_reason = ?, closed_at = ? WHERE id = ?").run(reason, nowMs(), c.id);
      tell(c.client_id, c, `${ctx.user.name} cancelled the consultation “${c.title.slice(0, 80)}”.`, `${ctx.user.name} 取消了咨询“${c.title.slice(0, 80)}”。`);
    } else if (c.expert_id === ctx.user.id && c.status === "funded") {
      // The expert withdraws after payment: the client gets a full refund.
      await refund(c, reason || "Cancelled by the expert");
      tell(c.client_id, c, `${ctx.user.name} cancelled the consultation “${c.title.slice(0, 80)}”. Your payment will be refunded in full.`, `${ctx.user.name} 取消了咨询，您的付款将全额退还。`);
    } else throw fail(409, "wrong_state", { status: c.status });
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);

  /* payment */
  function markFunded(c, ref, charge) {
    if (c.status !== "awaiting_payment") return false;
    const t = nowMs();
    const inv = "CF-" + new Date(t).getUTCFullYear() + "-" + String(c.id).padStart(6, "0");
    q("UPDATE consults SET status = 'funded', funded_at = ?, payment_ref = ?, charge_ref = ?, invoice_no = ? WHERE id = ? AND status = 'awaiting_payment'").run(t, ref || "", charge || "", inv, c.id);
    tell(c.expert_id, c, `Payment for “${c.title.slice(0, 80)}” is secured. You can proceed with the consultation.`, `咨询“${c.title.slice(0, 80)}”的款项已托管，您可以开始咨询。`, "#/consults/" + c.id);
    nudge(c.client_id);
    return true;
  }
  route("POST", "/api/consults/(\\d+)/pay", async (req, res, ctx, m) => {
    limit(req, "pay", 30, 3600e3);
    const c = mine(ctx, m[1], "client");
    need(c, "awaiting_payment");
    if (!online()) {
      q("UPDATE consults SET provider = 'manual' WHERE id = ?").run(c.id);
      return { manual: true, consult: consultOut(getConsult(c.id), ctx.user.id) };
    }
    const back = siteBase(req) + "/#/consults/" + c.id;
    const s = await payments.checkout({ amount: c.amount, currency: c.currency, title: c.service_title + " — " + c.title, consultId: c.id, ref: "C-" + String(c.id).padStart(6, "0"),
      email: c.billing_email || undefined, successUrl: back + "?paid=1", cancelUrl: back });
    q("UPDATE consults SET provider = ?, checkout_id = ? WHERE id = ?").run(payments.name, s.id, c.id);
    return { url: s.url };
  }, true);
  async function syncCheckout(c) {
    if (c.status !== "awaiting_payment" || !c.checkout_id || !online()) return false;
    const st = await payments.checkoutStatus(c.checkout_id);
    return st.paid ? markFunded(c, st.payment_intent, st.charge) : false;
  }
  route("POST", "/api/consults/(\\d+)/sync", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1]);
    await syncCheckout(c);
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);
  // Stripe webhook (exempt from the x-confeine header check in index.js): signature checked here.
  route("POST", "/api/pay/stripe/webhook", async (req) => {
    const raw = await readBody(req, 512 * 1024);
    const ev = payments && payments.verifyWebhook ? payments.verifyWebhook(raw, req.headers["stripe-signature"]) : null;
    if (!ev) throw new HttpError(400, "bad_signature");
    if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
      const obj = ev.data && ev.data.object;
      const c = obj && q("SELECT * FROM consults WHERE checkout_id = ?").get(String(obj.id));
      if (c) await syncCheckout(c);
    }
    if (ev.type === "account.updated") {
      const a = ev.data && ev.data.object;
      const e = a && q("SELECT * FROM experts WHERE payout_acct = ?").get(String(a.id));
      if (e) {
        q("UPDATE experts SET payouts_ready = ? WHERE user_id = ?").run(a.payouts_enabled ? 1 : 0, e.user_id);
        if (a.payouts_enabled) await settlePending(e.user_id);
      }
    }
    return { received: true };
  });

  /* delivery, confirmation, release */
  route("POST", "/api/consults/(\\d+)/deliver", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1], "expert");
    need(c, "funded");
    const b = await json(req);
    const note = str(b.note, 2000, "note");
    screen(note);
    const t = nowMs();
    q("UPDATE consults SET status = 'delivered', delivery_note = ?, delivered_at = ?, release_due_at = ? WHERE id = ?").run(note, t, t + cfg.release_days * DAY, c.id);
    tell(c.client_id, c, `${ctx.user.name} has marked “${c.title.slice(0, 80)}” as completed. Please confirm within ${cfg.release_days} days, or report a problem.`,
      `${ctx.user.name} 已将咨询标记为完成。请在 ${cfg.release_days} 天内确认，如有问题请提出。`);
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);
  route("POST", "/api/consults/(\\d+)/confirm", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1], "client");
    need(c, "delivered");
    await release(c, "client");
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);
  route("POST", "/api/consults/(\\d+)/dispute", async (req, res, ctx, m) => {
    const c = mine(ctx, m[1], "client");
    need(c, "funded", "delivered");
    const b = await json(req);
    const reason = str(b.reason, 2000, "reason");
    if (reason.length < 20) throw new HttpError(400, "reason_too_short");
    q("UPDATE consults SET status = 'disputed', dispute_note = ? WHERE id = ?").run(reason, c.id);
    tell(c.expert_id, c, `The client reported a problem with “${c.title.slice(0, 80)}”. Payment is on hold while Confeine reviews it.`, `客户对咨询提出了问题，平台审核期间款项暂缓发放。`);
    return { consult: consultOut(getConsult(c.id), ctx.user.id) };
  }, true);

  async function release(c, by) {
    const t = nowMs();
    q("UPDATE consults SET status = 'released', released_at = ?, payout_status = 'pending' WHERE id = ?").run(t, c.id);
    tell(c.expert_id, c, by === "auto" ? `The release period for “${c.title.slice(0, 80)}” has ended; your payment is being released.` : `The client confirmed “${c.title.slice(0, 80)}” as completed; your payment is being released.`,
      `咨询“${c.title.slice(0, 80)}”已确认完成，款项正在发放给您。`);
    await payOut(getConsult(c.id));
  }
  async function payOut(c) {
    if (c.payout_status !== "pending" || !online() || c.provider !== payments.name) return false;
    const e = expertOf(c.expert_id);
    if (!e || !e.payout_acct || !e.payouts_ready) return false; // waits until the expert finishes payout set-up
    try {
      const tr = await payments.transfer({ amount: c.payout, currency: c.currency, destination: e.payout_acct, consultId: c.id, charge: c.charge_ref || undefined });
      q("UPDATE consults SET payout_status = 'paid', payout_ref = ?, paid_out_at = ? WHERE id = ?").run(tr.id, nowMs(), c.id);
      return true;
    } catch (err) { console.error("[consult] transfer", c.id, err.message); return false; }
  }
  async function settlePending(expertId) {
    for (const c of q("SELECT * FROM consults WHERE expert_id = ? AND status = 'released' AND payout_status = 'pending'").all(expertId)) await payOut(c);
  }
  async function refund(c, reason) {
    let ref = "";
    if (c.provider === (payments && payments.name) && c.payment_ref && online()) ref = (await payments.refund({ paymentIntent: c.payment_ref, consultId: c.id })).id;
    q("UPDATE consults SET status = 'refunded', refund_ref = ?, close_reason = ?, closed_at = ? WHERE id = ?").run(ref || (c.provider === "manual" ? "manual" : ""), reason || "", nowMs(), c.id);
  }

  // Hourly: release delivered consultations whose period has passed; retry transfers that waited for payouts.
  async function tick(t) {
    const at = t || nowMs();
    for (const c of q("SELECT * FROM consults WHERE status = 'delivered' AND release_due_at <= ?").all(at)) await release(c, "auto");
    for (const c of q("SELECT * FROM consults WHERE status = 'released' AND payout_status = 'pending' AND provider != 'manual' LIMIT 50").all()) await payOut(c);
    for (const c of q("SELECT * FROM consults WHERE status = 'awaiting_payment' AND checkout_id != '' LIMIT 50").all()) { try { await syncCheckout(c); } catch (err) { console.error("[consult] sync", err.message); } }
  }

  /* ---------------- data center ---------------- */
  route("GET", "/api/admin/consults", (req, res, ctx, m, query) => {
    requireAdmin(ctx);
    const st = query.get("status") || "";
    const rows = st === "action"
      ? q("SELECT * FROM consults WHERE status = 'disputed' OR (status = 'awaiting_payment' AND provider = 'manual') OR (status = 'released' AND payout_status = 'pending') ORDER BY id DESC LIMIT 300").all()
      : st ? q("SELECT * FROM consults WHERE status = ? ORDER BY id DESC LIMIT 300").all(st) : q("SELECT * FROM consults ORDER BY id DESC LIMIT 300").all();
    const sum = q("SELECT currency, COUNT(*) n, SUM(amount) gross, SUM(fee) fee FROM consults WHERE status = 'released' GROUP BY currency").all();
    const experts = q("SELECT status, COUNT(*) n FROM experts GROUP BY status").all();
    return { consults: rows.map((c) => consultOut(c, "admin")), released: sum, experts, config: configOut() };
  }, true);
  route("POST", "/api/admin/consults/(\\d+)", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const c = getConsult(m[1]);
    if (!c) throw new HttpError(404, "not_found");
    const b = await json(req);
    const ref = str(b.ref, 120, "ref");
    if (b.action === "funded") { need(c, "awaiting_payment"); markFunded(c, ref || "manual"); }
    else if (b.action === "release") { need(c, "disputed", "delivered", "funded"); await release(c, "admin"); }
    else if (b.action === "refund") { need(c, "disputed", "funded", "delivered"); await refund(c, str(b.reason, 500, "reason") || "Refunded by Confeine");
      tell(c.client_id, c, `Your payment for “${c.title.slice(0, 80)}” has been refunded.`, `您的咨询款项已退还。`); tell(c.expert_id, c, `The consultation “${c.title.slice(0, 80)}” was refunded to the client.`, `该咨询款项已退还给客户。`); }
    else if (b.action === "payout_paid") {
      if (c.status !== "released" || c.payout_status !== "pending") throw new HttpError(409, "wrong_state");
      q("UPDATE consults SET payout_status = 'paid', payout_ref = ?, paid_out_at = ? WHERE id = ?").run(ref || "manual", nowMs(), c.id);
    } else throw new HttpError(400, "invalid_action");
    return { consult: consultOut(getConsult(c.id), "admin") };
  }, true);
  route("POST", "/api/admin/experts/([a-z0-9-]{3,40})", async (req, res, ctx, m) => {
    requireAdmin(ctx);
    const b = await json(req);
    const e = q("SELECT * FROM experts WHERE slug = ?").get(m[1]);
    if (!e) throw new HttpError(404, "not_found");
    q("UPDATE experts SET status = ? WHERE user_id = ?").run(b.suspend ? "suspended" : "paused", e.user_id);
    return { ok: true };
  }, true);

  // Bookings waiting for me: requests to answer (expert), payment or confirmation (client).
  function pendingFor(userId) {
    return q(`SELECT (SELECT COUNT(*) FROM consults WHERE expert_id = ? AND status IN ('requested','funded'))
                   + (SELECT COUNT(*) FROM consults WHERE client_id = ? AND status IN ('awaiting_payment','delivered')) n`).get(userId, userId).n;
  }
  // An accepted booking lets the two parties message each other (organisation accounts included).
  const hasBooking = (a, b) => !!q(`SELECT 1 FROM consults WHERE status NOT IN ('requested','declined','cancelled')
      AND ((expert_id = ? AND client_id = ?) OR (expert_id = ? AND client_id = ?))`).get(a, b, b, a);
  return { tick, pendingFor, hasBooking, feeFor: (a, c) => feeFor(cfg, a, c), config: cfg };
}

module.exports = { install, feeFor, loadConfig, slugify, KINDS, STYLES };
