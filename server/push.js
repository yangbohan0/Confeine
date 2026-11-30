"use strict";
/*
 * Push notifications to the mobile apps, with no dependencies:
 *   Android: Firebase Cloud Messaging, HTTP v1 API (service-account OAuth, RS256)
 *   iOS:     Apple Push Notification service, token auth (ES256) over HTTP/2
 *
 * Configuration (environment):
 *   FCM_SERVICE_ACCOUNT  path to the Firebase service-account JSON
 *   APNS_KEY_PATH        path to the .p8 key from developer.apple.com
 *   APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID (default com.confeine.app)
 *   APNS_PRODUCTION=1    use the production gateway (TestFlight and App Store builds)
 * Without them, sending is skipped quietly.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const http2 = require("node:http2");

const b64url = (buf) => Buffer.from(buf).toString("base64url");
function jwt(header, claims, key, alg) {
  const input = b64url(JSON.stringify(header)) + "." + b64url(JSON.stringify(claims));
  const sig = alg === "RS256"
    ? crypto.sign("sha256", Buffer.from(input), key)
    : crypto.sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return input + "." + b64url(sig);
}

// Android notification channels, created by the app (assets/mobile.js): people can mute each kind separately.
const CHANNELS = ["messages", "reminders", "activity"];
function channelOf(note) {
  if (CHANNELS.includes(note.channel)) return note.channel;
  return note.data && note.data.room ? "messages" : "activity";
}
function localize(note, lang) {
  if (lang !== "zh") return note;
  return Object.assign({}, note, { title: note.titleZh || note.title, body: note.zh || note.body });
}

function createPusher(opts = {}) {
  const env = process.env;
  const fcmPath = opts.fcmServiceAccount ?? env.FCM_SERVICE_ACCOUNT;
  const fcm = fcmPath && fs.existsSync(fcmPath) ? JSON.parse(fs.readFileSync(fcmPath, "utf8")) : (opts.fcm || null);
  const apnsKeyPath = opts.apnsKeyPath ?? env.APNS_KEY_PATH;
  const apns = (opts.apns || (apnsKeyPath && fs.existsSync(apnsKeyPath) && env.APNS_KEY_ID && env.APNS_TEAM_ID ? {
    key: fs.readFileSync(apnsKeyPath, "utf8"), keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID,
    bundleId: env.APNS_BUNDLE_ID || "com.confeine.app", production: env.APNS_PRODUCTION === "1",
  } : null));
  const fcmTokenUrl = opts.fcmTokenUrl || "https://oauth2.googleapis.com/token";
  const fcmSendBase = opts.fcmSendBase || "https://fcm.googleapis.com";
  const apnsOrigin = opts.apnsOrigin || (apns && apns.production ? "https://api.push.apple.com" : "https://api.sandbox.push.apple.com");

  let fcmAccess = { token: null, exp: 0 }, fcmPending = null;
  // One OAuth exchange at a time; concurrent sends share it.
  function fcmToken() {
    if (fcmAccess.token && Date.now() < fcmAccess.exp) return Promise.resolve(fcmAccess.token);
    if (!fcmPending) fcmPending = fetchFcmToken().finally(() => { fcmPending = null; });
    return fcmPending;
  }
  async function fetchFcmToken() {
    const now = Math.floor(Date.now() / 1000);
    const assertion = jwt({ alg: "RS256", typ: "JWT" }, { iss: fcm.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: fcmTokenUrl, iat: now, exp: now + 3600 }, fcm.private_key, "RS256");
    const r = await fetch(fcmTokenUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("fcm oauth " + r.status);
    const j = await r.json();
    fcmAccess = { token: j.access_token, exp: Date.now() + Math.max(60, (j.expires_in || 3600) - 300) * 1000 };
    return fcmAccess.token;
  }
  async function sendFcm(token, note) {
    const r = await fetch(`${fcmSendBase}/v1/projects/${fcm.project_id}/messages:send`, {
      method: "POST", headers: { authorization: "Bearer " + (await fcmToken()), "content-type": "application/json" },
      body: JSON.stringify({ message: { token, notification: { title: note.title, body: note.body },
        data: Object.fromEntries(Object.entries(note.data || {}).map(([k, v]) => [k, String(v)])),
        android: { priority: "high", notification: { channel_id: channelOf(note), tag: note.data && note.data.room } } } }),
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) return "ok";
    const text = await r.text();
    return r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text) ? "invalid" : "error";
  }

  let apnsJwt = { token: null, exp: 0 };
  function apnsAuth() {
    if (apnsJwt.token && Date.now() < apnsJwt.exp) return apnsJwt.token;
    apnsJwt = { token: jwt({ alg: "ES256", kid: apns.keyId }, { iss: apns.teamId, iat: Math.floor(Date.now() / 1000) }, apns.key, "ES256"), exp: Date.now() + 50 * 60e3 };
    return apnsJwt.token;
  }
  let session = null;
  function apnsSession() {
    if (!session || session.closed || session.destroyed) {
      session = http2.connect(apnsOrigin);
      session.on("error", () => { session = null; });
      session.setTimeout(60e3, () => { if (session) session.close(); session = null; });
    }
    return session;
  }
  function sendApns(token, note) {
    return new Promise((resolve) => {
      let req;
      try {
        const headers = { ":method": "POST", ":path": "/3/device/" + token, authorization: "bearer " + apnsAuth(),
          "apns-topic": apns.bundleId, "apns-push-type": "alert", "apns-priority": "10", "content-type": "application/json" };
        if (note.data && note.data.room) headers["apns-collapse-id"] = String(note.data.room).slice(0, 64);
        req = apnsSession().request(headers);
      } catch { resolve("error"); return; }
      let status = 0, body = "";
      req.setTimeout(10000, () => { req.close(); resolve("error"); });
      req.on("response", (h) => { status = h[":status"]; });
      req.on("data", (c) => { body += c; });
      req.on("end", () => resolve(status === 200 ? "ok" : status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(body) ? "invalid" : "error"));
      req.on("error", () => resolve("error"));
      req.end(JSON.stringify(Object.assign({ aps: { alert: { title: note.title, body: note.body }, sound: "default", "thread-id": note.data && note.data.room } }, note.data || {})));
    });
  }

  return {
    // A note carries English text (title, body) and may add Chinese (titleZh, zh); each phone gets the language its app is set to.
    localize,
    enabled: { android: !!fcm, ios: !!apns },
    // devices: [{ token, platform }]. Returns the tokens the services say are no longer valid.
    async send(devices, note) {
      const invalid = [];
      await Promise.all(devices.map(async (d) => {
        let r = "skipped";
        try {
          const n = localize(note, d.lang);
          if (d.platform === "android" && fcm) r = await sendFcm(d.token, n);
          else if (d.platform === "ios" && apns) r = await sendApns(d.token, n);
        } catch { r = "error"; }
        if (r === "invalid") invalid.push(d.token);
      }));
      return invalid;
    },
    close() { if (session) session.close(); },
  };
}

module.exports = { createPusher, jwt, localize, channelOf };
