"use strict";
/*
 * Outgoing email, no dependencies. Two ways to send, chosen by environment variables:
 *
 *   SMTP (recommended; works with Alibaba Cloud DirectMail, Amazon SES, SendGrid, Resend, Gmail …)
 *     SMTP_HOST   smtp server, e.g. smtpdm-ap-southeast-1.aliyun.com
 *     SMTP_PORT   465 (TLS from the start, default) or 587/25/80 (upgraded with STARTTLS when offered)
 *     SMTP_USER   / SMTP_PASS   the sending account
 *     MAIL_FROM   sender shown to people, e.g. "Confeine <notify@mail.confeine.com>" (defaults to SMTP_USER)
 *     SMTP_SECURE 1 forces TLS from the start, 0 forces plain + STARTTLS (default: 1 when the port is 465)
 *
 *   Webhook: MAIL_WEBHOOK_URL is an HTTPS endpoint that accepts JSON {to, subject, text, headers};
 *     the request carries "Authorization: Bearer $MAIL_WEBHOOK_TOKEN" if that is set.
 *
 * Without either, nothing is sent: sendMail prints the email to the log and returns false.
 */
const net = require("node:net");
const tls = require("node:tls");
const crypto = require("node:crypto");
const os = require("node:os");

function configured(env = process.env) { return !!(env.SMTP_HOST || env.MAIL_WEBHOOK_URL); }

async function sendMail(msg, env = process.env) {
  if (env.SMTP_HOST) { await sendSmtp(msg, env); return true; }
  if (env.MAIL_WEBHOOK_URL) {
    const headers = { "Content-Type": "application/json" };
    if (env.MAIL_WEBHOOK_TOKEN) headers.Authorization = "Bearer " + env.MAIL_WEBHOOK_TOKEN;
    const r = await fetch(env.MAIL_WEBHOOK_URL, { method: "POST", headers, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ to: msg.to, subject: msg.subject, text: msg.text, headers: msg.headers || {} }) });
    if (!r.ok) throw new Error("mail webhook failed: " + r.status);
    return true;
  }
  console.log(`[mail] not configured; to=${msg.to} subject=${msg.subject}\n${msg.text}`);
  return false;
}

/* ---------------- message ---------------- */
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + Buffer.from(s, "utf8").toString("base64") + "?=");
function address(s) { const m = /^\s*(.*?)\s*<([^<>\s]+)>\s*$/.exec(s || ""); return m ? { name: m[1].replace(/^"|"$/g, ""), email: m[2] } : { name: "", email: String(s || "").trim() }; }
const clean = (s) => String(s).replace(/[\r\n]+/g, " ");
function buildMessage({ from, to, subject, text, headers }) {
  const f = address(from), domain = f.email.split("@")[1] || "localhost";
  const lines = [
    "From: " + (f.name ? encWord(clean(f.name)) + " <" + f.email + ">" : f.email),
    "To: " + clean(to),
    "Subject: " + encWord(clean(subject)),
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + crypto.randomBytes(12).toString("hex") + "@" + domain + ">",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  for (const [k, v] of Object.entries(headers || {})) if (/^[A-Za-z][A-Za-z0-9-]*$/.test(k)) lines.push(k + ": " + clean(v));
  const body = Buffer.from(String(text).replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
  return lines.join("\r\n") + "\r\n\r\n" + body; // base64 lines never start with "." so no dot-stuffing is needed
}

/* ---------------- SMTP client ---------------- */
function sendSmtp(msg, env) {
  const host = env.SMTP_HOST, port = parseInt(env.SMTP_PORT, 10) || 465;
  const implicit = env.SMTP_SECURE ? env.SMTP_SECURE === "1" : port === 465;
  const from = env.MAIL_FROM || env.SMTP_USER;
  if (!from) throw new Error("MAIL_FROM is not set");
  const sender = address(from).email, rcpt = address(msg.to).email;
  const data = buildMessage({ ...msg, from });
  const timeout = parseInt(env.SMTP_TIMEOUT_MS, 10) || 20000;

  return new Promise((resolve, reject) => {
    let sock, buf = "", waiter = null, done = false;
    const finish = (err) => { if (done) return; done = true; clearTimeout(timer); try { sock.end(); } catch { /* closed */ } err ? reject(err) : resolve(); };
    const timer = setTimeout(() => { finish(new Error("smtp timeout")); try { sock.destroy(); } catch { /* closed */ } }, timeout);
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      // A reply is complete at a line "NNN text" (a dash after the code means more lines follow).
      const m = /(?:^|\r\n)(\d{3}) [^\r\n]*\r\n$/.exec(buf) || /^(\d{3})\r\n$/.exec(buf);
      if (!m || !waiter) return;
      const reply = { code: +m[1], text: buf }; buf = "";
      const w = waiter; waiter = null; w(reply);
    };
    const read = () => new Promise((r) => { waiter = r; if (buf) onData(Buffer.alloc(0)); });
    const cmd = async (line, ok) => {
      if (line != null) sock.write(line + "\r\n");
      const r = await read();
      if (!ok.includes(r.code)) throw new Error(`smtp ${line ? line.split(" ")[0] : "greeting"} failed: ${r.text.trim().slice(0, 200)}`);
      return r;
    };
    const attach = (s) => { sock = s; s.on("data", onData); s.on("error", finish); };
    const name = os.hostname() || "localhost";
    (async () => {
      attach(implicit ? tls.connect({ host, port, servername: host }) : net.connect({ host, port }));
      await cmd(null, [220]);
      let ehlo = await cmd("EHLO " + name, [250]);
      if (!implicit && /STARTTLS/i.test(ehlo.text) && env.SMTP_STARTTLS !== "0") {
        await cmd("STARTTLS", [220]);
        sock.removeListener("data", onData);
        await new Promise((ok, bad) => { const t = tls.connect({ socket: sock, servername: host }, ok); t.on("error", bad); attach(t); });
        ehlo = await cmd("EHLO " + name, [250]);
      }
      if (env.SMTP_USER) {
        if (/AUTH[^\r\n]*PLAIN/i.test(ehlo.text)) {
          await cmd("AUTH PLAIN " + Buffer.from("\0" + env.SMTP_USER + "\0" + (env.SMTP_PASS || "")).toString("base64"), [235]);
        } else {
          await cmd("AUTH LOGIN", [334]);
          await cmd(Buffer.from(env.SMTP_USER).toString("base64"), [334]);
          await cmd(Buffer.from(env.SMTP_PASS || "").toString("base64"), [235]);
        }
      }
      await cmd("MAIL FROM:<" + sender + ">", [250]);
      await cmd("RCPT TO:<" + rcpt + ">", [250, 251]);
      await cmd("DATA", [354]);
      await cmd(data + "\r\n.", [250]);
      await cmd("QUIT", [221]).catch(() => {}); // the message is already accepted
      finish();
    })().catch(finish);
  });
}

module.exports = { sendMail, configured, buildMessage };
