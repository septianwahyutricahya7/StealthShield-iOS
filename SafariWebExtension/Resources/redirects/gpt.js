/* StealthShield 200 OK Google Publisher Tags Stub (AdGuard googletagservices-gpt redirect) */
(function () {
  "use strict";
  try {
    var noop = function () {};
    var slot = {
      addService: function () { return slot; },
      setTargeting: function () { return slot; },
      setCollapseEmptyDiv: function () { return slot; },
      defineSizeMapping: function () { return slot; },
      clearTargeting: function () { return slot; },
    };
    var pubads = {
      addEventListener: noop,
      enableSingleRequest: noop,
      collapseEmptyDivs: noop,
      setTargeting: function () { return pubads; },
      refresh: noop,
      clear: noop,
      getSlots: function () { return []; },
      isInitialLoadDisabled: function () { return false; },
    };
    var prevCmd = (window.googletag && Array.isArray(window.googletag.cmd)) ? window.googletag.cmd : [];
    window.googletag = {
      apiReady: true,
      pubadsReady: true,
      cmd: {
        push: function (fn) {
          if (typeof fn === "function") {
            try { fn(); } catch (_) {}
          }
        },
      },
      pubads: function () { return pubads; },
      companionAds: function () { return { setRefreshUnfilledSlots: noop }; },
      defineSlot: function () { return slot; },
      defineOutOfPageSlot: function () { return slot; },
      enableServices: noop,
      display: noop,
      destroySlots: noop,
    };
    for (var i = 0; i < prevCmd.length; i++) {
      if (typeof prevCmd[i] === "function") {
        try { prevCmd[i](); } catch (_) {}
      }
    }
  } catch (_) {}
})();
