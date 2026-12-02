/* StealthShield 200 OK Google AdSense Stub (AdGuard googlesyndication-adsbygoogle redirect) */
(function () {
  "use strict";
  try {
    window.canRunAds = true;
    window.isAdBlockActive = false;
    var existing = Array.isArray(window.adsbygoogle) ? window.adsbygoogle : [];
    var stub = existing.slice();
    stub.loaded = true;
    stub.push = function () {
      return stub.length;
    };
    window.adsbygoogle = stub;
  } catch (_) {}
})();
