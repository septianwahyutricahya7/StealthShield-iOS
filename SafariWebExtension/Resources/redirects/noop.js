/* StealthShield 200 OK No-Op Script Redirect (AdGuard/uBO pattern) */
(function () {
  "use strict";
  try {
    window.canRunAds = true;
    window.canRunAdvertise = true;
    window.isAdBlockActive = false;
    window.adblock = false;
    window.adblockDetected = false;
    window.noAdblock = true;
  } catch (_) {}
})();
