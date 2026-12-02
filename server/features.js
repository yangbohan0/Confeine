"use strict";
/*
 * Site switches kept in the database and changed from the data center, plus the monthly-active-scholar milestones.
 *
 * - enterprise: organisation accounts (server/industry.js) and paid expert consultations (server/consult.js).
 *   Off by default: the code stays installed, but every public page, link and API for them is hidden (404) until an
 *   admin turns the switch on in the data center's Analytics tab. ENTERPRISE_FEATURES=1 (or opts.enterprise) only
 *   sets the starting value before anyone has used the switch.
 * - milestones: monthly active scholars (distinct real accounts active in the last 30 days, as on the dashboard).
 *   When one is reached for the first time, the admins are emailed (if mail is configured) and the dashboard says so.
 *   Defaults: 500 (heads-up) and 1,000 (review whether to open the enterprise features).
 */

const DEFAULT_MILESTONES = [
  { n: 500, note: "Heads-up: half-way to the enterprise review." },
  { n: 1000, note: "Review whether to open organisation accounts and paid consultations." },
];

function createFeatures({ db, clock = () => Date.now(), defaults = {}, adminEmails = new Set(), sendMail = async () => false, mailConfigured = () => false, publicUrl = "" }) {
  const q = (sql) => db.prepare(sql);
  db.exec("CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))");

  function get(key, fallback) {
    const r = q("SELECT value FROM app_settings WHERE key = ?").get(key);
    if (!r) return fallback;
    try { return JSON.parse(r.value); } catch { return fallback; }
  }
  function set(key, value) {
    q(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(key, JSON.stringify(value));
  }

  const enterprise = () => !!get("enterprise", !!defaults.enterprise);
  const flags = () => ({ enterprise: enterprise() });

  /* ---------- milestones ---------- */
  function milestones() {
    const list = get("milestones", null);
    return (Array.isArray(list) && list.length ? list : DEFAULT_MILESTONES)
      .map((m) => ({ n: Math.round(+m.n), note: String(m.note || "").slice(0, 200) }))
      .filter((m) => m.n > 0).sort((a, b) => a.n - b.n);
  }
  const reached = () => get("milestones_reached", {}) || {};

  // Real scholars active in the 30 days ending today (user_activity never holds demo accounts or admins).
  function mau() {
    const t = clock(), from = new Date(t - 29 * 864e5).toISOString().slice(0, 10), to = new Date(t).toISOString().slice(0, 10);
    const admins = [...adminEmails];
    return q(`SELECT COUNT(DISTINCT a.user_id) n FROM user_activity a JOIN users u ON u.id = a.user_id
              WHERE a.day >= ? AND a.day <= ? AND u.is_demo = 0 AND u.email NOT LIKE '%@confeine-demo.invalid'
              ${admins.length ? `AND lower(u.email) NOT IN (${admins.map(() => "?").join(",")})` : ""}`).get(from, to, ...admins).n;
  }

  function status() {
    const n = mau(), done = reached(), list = milestones();
    const items = list.map((m) => ({ ...m, reached_at: done[m.n] ? done[m.n].at : null }));
    const next = items.find((m) => !m.reached_at && n < m.n) || null;
    return { mau: n, milestones: items, next: next ? next.n : null, enterprise: enterprise(), mail: mailConfigured() };
  }

  // Called hourly and after a change of thresholds. Records each newly reached milestone once and tells the admins.
  async function check() {
    const n = mau(), done = reached(), fresh = milestones().filter((m) => n >= m.n && !done[m.n]);
    if (!fresh.length) return [];
    const at = new Date(clock()).toISOString();
    for (const m of fresh) done[m.n] = { at, mau: n };
    set("milestones_reached", done);
    const to = [...adminEmails];
    if (to.length) {
      const top = fresh[fresh.length - 1];
      const base = String(publicUrl || "").replace(/\/+$/, "");
      const text = [
        `Confeine has reached ${top.n.toLocaleString("en-US")} monthly active scholars (${n.toLocaleString("en-US")} in the last 30 days).`,
        top.note ? "\n" + top.note : "",
        enterprise() ? "" : "\nOrganisation accounts and paid consultations are currently switched off. The switch is in the data center, Analytics tab.",
        base ? `\nData center: ${base}` : "",
        "\n\n—\nConfeine 已达到 " + top.n + " 位月活跃学者（最近 30 天 " + n + " 位）。" + (enterprise() ? "" : "企业合作与付费咨询目前未开放，开关在数据中心“运营看板”。"),
      ].join("");
      for (const addr of to) {
        Promise.resolve().then(() => sendMail({ to: addr, subject: `Confeine milestone: ${top.n.toLocaleString("en-US")} monthly active scholars`, text }))
          .catch((e) => console.error("[milestone mail]", e.message));
      }
    }
    return fresh.map((m) => m.n);
  }

  function setMilestones(list) {
    const clean = (Array.isArray(list) ? list : []).map((m) => ({ n: Math.round(+m.n), note: String(m.note || "").trim().slice(0, 200) }))
      .filter((m) => Number.isFinite(m.n) && m.n > 0 && m.n <= 1e8);
    const seen = new Set(), out = [];
    for (const m of clean.sort((a, b) => a.n - b.n)) if (!seen.has(m.n)) { seen.add(m.n); out.push(m); }
    if (!out.length || out.length > 8) return false;
    set("milestones", out);
    return true;
  }

  return { get, set, enterprise, flags, setEnterprise: (on) => set("enterprise", !!on), milestones, setMilestones, status, check, mau };
}

module.exports = { createFeatures, DEFAULT_MILESTONES };
