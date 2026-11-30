"use strict";
// Push sender against fake FCM and APNs servers, checking request shape and signatures.
const { test } = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const http2 = require("node:http2");
const crypto = require("node:crypto");
const { createPusher } = require("../server/push");

function verifyJwt(token, publicKey, alg) {
  const [h, c, sig] = token.split(".");
  const ok = alg === "RS256"
    ? crypto.verify("sha256", Buffer.from(h + "." + c), publicKey, Buffer.from(sig, "base64url"))
    : crypto.verify("sha256", Buffer.from(h + "." + c), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  return ok ? { header: JSON.parse(Buffer.from(h, "base64url")), claims: JSON.parse(Buffer.from(c, "base64url")) } : null;
}

test("Android: FCM HTTP v1 with a signed service-account token", async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      if (req.url === "/token") { res.end(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 })); return; }
      const msg = JSON.parse(body).message;
      if (msg.token === "dead") { res.writeHead(404); res.end('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}'); return; }
      res.end("{}");
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  try {
  const p = createPusher({ fcm: { client_email: "push@proj.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }), project_id: "proj" },
    fcmTokenUrl: base + "/token", fcmSendBase: base, apnsKeyPath: "", fcmServiceAccount: "" });
  assert.deepEqual(p.enabled, { android: true, ios: false });
  const invalid = await p.send([{ platform: "android", token: "good" }, { platform: "android", token: "dead" }, { platform: "ios", token: "x" }],
    { title: "Daniel", body: "See you in Vienna", data: { room: "dm:1:2" } });
  assert.deepEqual(invalid, ["dead"]);
  const oauth = seen.find((x) => x.url === "/token");
  const assertion = new URLSearchParams(oauth.body).get("assertion");
  const jwt = verifyJwt(assertion, publicKey, "RS256");
  assert.ok(jwt, "assertion signed with the service-account key");
  assert.equal(jwt.claims.scope, "https://www.googleapis.com/auth/firebase.messaging");
  const send = seen.find((x) => x.url === "/v1/projects/proj/messages:send" && x.body.includes('"good"'));
  assert.equal(send.auth, "Bearer ya29.test");
  assert.equal(JSON.parse(send.body).message.notification.title, "Daniel");
  assert.equal(seen.filter((x) => x.url === "/token").length, 1, "the access token is reused");
  } finally { srv.closeAllConnections(); srv.close(); }
});

test("iOS: APNs over HTTP/2 with an ES256 provider token", async () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const seen = [];
  const srv = http2.createServer();
  srv.on("stream", (stream, headers) => {
    let body = "";
    stream.on("data", (c) => { body += c; });
    stream.on("end", () => {
      seen.push({ headers, body });
      if (headers[":path"].endsWith("/gone")) { stream.respond({ ":status": 410 }); stream.end('{"reason":"Unregistered"}'); return; }
      stream.respond({ ":status": 200 }); stream.end();
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  let p;
  try {
  p = createPusher({ apns: { key: privateKey.export({ type: "pkcs8", format: "pem" }), keyId: "ABC123DEFG", teamId: "TEAM123456", bundleId: "com.confeine.app" },
    apnsOrigin: "http://127.0.0.1:" + srv.address().port, fcmServiceAccount: "" });
  const invalid = await p.send([{ platform: "ios", token: "abcd" }, { platform: "ios", token: "gone" }], { title: "WCE travel group", body: "Hotel booked", data: { room: "group:7" } });
  assert.deepEqual(invalid, ["gone"]);
  const ok = seen.find((x) => x.headers[":path"] === "/3/device/abcd");
  assert.equal(ok.headers["apns-topic"], "com.confeine.app");
  assert.equal(ok.headers["apns-push-type"], "alert");
  const jwt = verifyJwt(ok.headers.authorization.replace(/^bearer /, ""), publicKey, "ES256");
  assert.ok(jwt, "provider token signed with the .p8 key");
  assert.equal(jwt.header.kid, "ABC123DEFG");
  assert.equal(jwt.claims.iss, "TEAM123456");
  const payload = JSON.parse(ok.body);
  assert.equal(payload.aps.alert.title, "WCE travel group");
  assert.equal(payload.room, "group:7");
  } finally { if (p) p.close(); srv.close(); }
});

test("each phone gets its own language; Android channel by kind", () => {
  const { localize, channelOf } = require("../server/push");
  const note = { title: "ACL 2027", titleZh: "ACL 2027 · 日程变更", body: "Room changed", zh: "会场已变更", data: { link: "#/c/acl27" } };
  assert.equal(localize(note, "en"), note);
  assert.deepEqual([localize(note, "zh").title, localize(note, "zh").body], ["ACL 2027 · 日程变更", "会场已变更"]);
  assert.deepEqual([localize({ title: "Ann", body: "Hi" }, "zh").title, localize({ title: "Ann", body: "Hi" }, "zh").body], ["Ann", "Hi"], "falls back to English");
  assert.equal(channelOf({ data: { room: "dm:1:2" } }), "messages");
  assert.equal(channelOf({ channel: "reminders", data: {} }), "reminders");
  assert.equal(channelOf({ channel: "bogus", data: { link: "#/friends" } }), "activity");
});
