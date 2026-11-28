"use strict";
/*
 * Outgoing email. Set MAIL_WEBHOOK_URL to an HTTPS endpoint of your mail
 * provider (or a small relay) that accepts JSON {to, subject, text}; the
 * request carries "Authorization: Bearer $MAIL_WEBHOOK_TOKEN" if that is set.
 * Without it, emails are printed to the server log and the caller gets false.
 */
async function sendMail({ to, subject, text }) {
  const url = process.env.MAIL_WEBHOOK_URL;
  if (!url) {
    console.log(`[mail] to=${to} subject=${subject}\n${text}`);
    return false;
  }
  const headers = { "Content-Type": "application/json" };
  if (process.env.MAIL_WEBHOOK_TOKEN) headers.Authorization = "Bearer " + process.env.MAIL_WEBHOOK_TOKEN;
  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ to, subject, text }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("mail webhook failed: " + r.status);
  return true;
}
module.exports = { sendMail };
