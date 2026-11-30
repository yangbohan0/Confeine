/* Native features in the Confeine apps (iOS and Android, built with Capacitor).
   Loaded only by the app build (scripts/build_app.js); does nothing on the website. */
(function () {
  "use strict";
  var CN = window.CN;
  if (!CN || !CN.APP || !window.Capacitor) return;
  var C = window.Capacitor;
  var platform = C.getPlatform ? C.getPlatform() : "web";
  var Push = CN.plugin("PushNotifications"), Browser = CN.plugin("Browser"), App = CN.plugin("App");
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
      CN.api("POST", "/api/devices", { token: t.value, platform: platform }).catch(function () {});
    });
    // Tapping a notification opens that conversation.
    Push.addListener("pushNotificationActionPerformed", function (a) {
      var data = (a && a.notification && a.notification.data) || {};
      if (data.room) location.hash = "#/messages/" + encodeURIComponent(data.room);
      else if (data.link && /^#\//.test(data.link)) location.hash = data.link; // friend requests, invitations, photo tags
    });
    if (platform === "android" && Push.createChannel) {
      Push.createChannel({ id: "messages", name: "Messages", description: "Direct and group messages", importance: 4, visibility: 1 }).catch(function () {});
    }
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
    signOut: function () {
      if (!deviceToken) return Promise.resolve();
      var t = deviceToken;
      deviceToken = null;
      asked = false;
      return CN.api("DELETE", "/api/devices", { token: t }).catch(function () {});
    },
  };
})();
