/* Native features in the Confeine apps (iOS and Android, built with Capacitor).
   Loaded only by the app build (scripts/build_app.js); does nothing on the website. */
(function () {
  "use strict";
  var CN = window.CN;
  if (!CN || !CN.APP || !window.Capacitor) return;
  var C = window.Capacitor;
  var platform = C.getPlatform ? C.getPlatform() : "web";
  var Push = CN.plugin("PushNotifications"), Browser = CN.plugin("Browser"), App = CN.plugin("App");
  var L = CN.L;
  // Plugins added in app version 1.1; an older install keeps the browser fallbacks.
  var has = function (n) { return C.isPluginAvailable ? C.isPluginAvailable(n) : !!(C.Plugins && C.Plugins[n]); };
  var Scanner = has("CapacitorBarcodeScanner") ? CN.plugin("CapacitorBarcodeScanner") : null;
  var Share = has("Share") ? CN.plugin("Share") : null, Files = has("Filesystem") ? CN.plugin("Filesystem") : null;
  var deviceToken = null, asked = false;

  // Ask once per launch after sign-in; the system only shows its dialog the first time.
  function registerPush() {
    if (!Push || !CN.me || asked || (platform !== "ios" && platform !== "android")) return;
    asked = true;
    Push.checkPermissions()
      .then(function (p) { return p.receive === "prompt" || p.receive === "prompt-with-rationale" ? Push.requestPermissions() : p; })
      .then(function (p) { if (p.receive === "granted") return Push.register(); })
      .catch(function () {});
  }

  if (Push) {
    Push.addListener("registration", function (t) {
      deviceToken = t.value;
      // The server sends each phone its notifications in the language the app is set to.
      CN.api("POST", "/api/devices", { token: t.value, platform: platform, lang: CN.lang }).catch(function () {});
    });
    // Tapping a notification opens that conversation.
    Push.addListener("pushNotificationActionPerformed", function (a) {
      var data = (a && a.notification && a.notification.data) || {};
      if (data.room) location.hash = "#/messages/" + encodeURIComponent(data.room);
      else if (data.link && /^#\//.test(data.link)) location.hash = data.link; // friend requests, invitations, photo tags
    });
    if (platform === "android" && Push.createChannel) {
      // One channel per kind, so people can silence one kind in Android settings and keep the others.
      [["messages", L("消息", "Messages"), L("私信和群聊", "Direct and group messages"), 4],
       ["reminders", L("提醒", "Reminders"), L("投稿截止、日程和约见提醒", "Submission deadlines, programme and meeting reminders"), 4],
       ["activity", L("动态", "Activity"), L("好友请求、邀请、讨论区回复和照片标记", "Friend requests, invitations, discussion replies and photo tags"), 3]].forEach(function (c) {
        Push.createChannel({ id: c[0], name: c[1], description: c[2], importance: c[3], visibility: 1 }).catch(function () {});
      });
    }
  }

  // Links to confeine.com opened from outside the app (a card QR code scanned with the phone camera,
  // an invitation or a lineage link) land on the matching page. Needs app links / universal links, see APP.md.
  function routeLink(url) {
    var m = /^https:\/\/(?:www\.)?confeine\.com(\/[^?#]*)/i.exec(url || "") || /^(\/[^?#]*)$/.exec(url || "");
    var p = m ? m[1] : "", k;
    if ((k = /^\/k\/([A-Za-z0-9_.-]{8,60})$/.exec(p))) return "#/card/" + k[1];
    if ((k = /^\/j\/([A-Za-z0-9_-]{8,40})$/.exec(p))) return "#/join/" + k[1];
    if ((k = /^\/t\/(\d{1,9})$/.exec(p))) return "#/tree/" + k[1];
    return null;
  }
  if (App) App.addListener("appUrlOpen", function (e) { var h = routeLink(e && e.url); if (h) location.hash = h; });

  // Native QR scanner (full-screen camera view). Resolves with the scanned text, or null if cancelled.
  function scanQr() {
    if (!Scanner) return Promise.reject(new Error("no_scanner"));
    return Scanner.scanBarcode({ hint: 0, scanInstructions: L("请对准对方的 Confeine 二维码", "Point the camera at the other person's Confeine QR code"),
      scanButton: false, scanText: " ", cameraDirection: 1, scanOrientation: 1, android: { scanningLibrary: "mlkit" } })
      .then(function (r) { return (r && r.ScanResult) || null; })
      .catch(function (e) { if (/cancel/i.test(String(e && (e.message || e.code)))) return null; throw e; });
  }

  // Share an image (e.g. the academic lineage picture) through the system share sheet, which also offers
  // "Save image". The WebView can't download files or share Blobs, so the image is written to the app's cache first.
  function shareImage(blob, name, title, text) {
    if (!Share || !Files) return Promise.reject(new Error("no_share"));
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(",")[1]); };
      r.onerror = bad;
      r.readAsDataURL(blob);
    }).then(function (b64) {
      return Files.writeFile({ path: "share/" + name, data: b64, directory: "CACHE", recursive: true });
    }).then(function (w) {
      return Share.share({ title: title, text: text, files: [w.uri], dialogTitle: title });
    }).catch(function (e) { if (/cancel/i.test(String(e && (e.message || e.code)))) return null; throw e; });
  }

  // Websites (official conference pages, OpenAlex, share links) open in the system browser.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.getAttribute("href");
    if (!/^https?:\/\//i.test(href)) return;
    e.preventDefault();
    if (Browser) Browser.open({ url: href }).catch(function () { window.open(href, "_blank"); });
    else window.open(href, "_blank");
  }, true);

  // Android back button: go back in the app, leave it from the home page.
  if (App && platform === "android") {
    App.addListener("backButton", function () {
      var h = location.hash || "#/";
      if (h === "#/today" || h === "#/" || h === "#" || h.indexOf("#/?") === 0) App.exitApp();
      else history.back();
    });
  }

  CN.mobile = {
    start: registerPush,
    registerPush: registerPush,
    canScan: !!Scanner,
    scanQr: scanQr,
    canShareFiles: !!(Share && Files),
    shareImage: shareImage,
    routeLink: routeLink,
    signOut: function () {
      if (!deviceToken) return Promise.resolve();
      var t = deviceToken;
      deviceToken = null;
      asked = false;
      return CN.api("DELETE", "/api/devices", { token: t }).catch(function () {});
    },
  };
})();
