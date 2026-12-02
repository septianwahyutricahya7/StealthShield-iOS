/* StealthShield 200 OK Google IMA SDK Stub (AdGuard google-ima3 redirect) */
(function () {
  "use strict";
  try {
    window.google = window.google || {};
    var AdEventTypes = {
      ALL_ADS_COMPLETED: "allAdsCompleted",
      COMPLETE: "complete",
      CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
      CONTENT_RESUME_REQUESTED: "contentResumeRequested",
      LOADED: "loaded",
      STARTED: "started",
      SKIPPED: "skipped",
    };
    var AdsManagerLoadedEventTypes = { ADS_MANAGER_LOADED: "adsManagerLoaded" };
    var AdErrorEventTypes = { AD_ERROR: "adError" };

    function FakeAdsManager() {
      this._l = {};
    }
    FakeAdsManager.prototype.addEventListener = function (t, cb) {
      (this._l[t] = this._l[t] || []).push(cb);
    };
    FakeAdsManager.prototype.removeEventListener = function () {};
    FakeAdsManager.prototype.init = function () {};
    FakeAdsManager.prototype.resize = function () {};
    FakeAdsManager.prototype.setVolume = function () {};
    FakeAdsManager.prototype.getVolume = function () { return 1; };
    FakeAdsManager.prototype.getCuePoints = function () { return []; };
    FakeAdsManager.prototype.getRemainingTime = function () { return 0; };
    FakeAdsManager.prototype.stop = function () {};
    FakeAdsManager.prototype.destroy = function () {};
    FakeAdsManager.prototype.start = function () {
      this._emit(AdEventTypes.CONTENT_RESUME_REQUESTED);
      this._emit(AdEventTypes.ALL_ADS_COMPLETED);
    };
    FakeAdsManager.prototype._emit = function (t) {
      var list = this._l[t] || [];
      for (var i = 0; i < list.length; i++) {
        try { list[i]({ type: t, getAd: function () { return null; } }); } catch (_) {}
      }
    };

    function FakeAdsLoader() {
      this._l = {};
    }
    FakeAdsLoader.prototype.addEventListener = function (t, cb) {
      (this._l[t] = this._l[t] || []).push(cb);
    };
    FakeAdsLoader.prototype.removeEventListener = function () {};
    FakeAdsLoader.prototype.contentComplete = function () {};
    FakeAdsLoader.prototype.destroy = function () {};
    FakeAdsLoader.prototype.getSettings = function () {
      return { setVpaidMode: function () {}, setLocale: function () {}, setPlayerType: function () {}, setPlayerVersion: function () {} };
    };
    FakeAdsLoader.prototype.requestAds = function () {
      var self = this;
      setTimeout(function () {
        var mgr = new FakeAdsManager();
        var list = self._l[AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED] || [];
        for (var i = 0; i < list.length; i++) {
          try {
            list[i]({
              type: AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED,
              getAdsManager: function () { return mgr; },
            });
          } catch (_) {}
        }
      }, 5);
    };

    window.google.ima = {
      AdDisplayContainer: function () { this.initialize = function () {}; this.destroy = function () {}; },
      AdsLoader: FakeAdsLoader,
      AdsRequest: function () {},
      AdsRenderingSettings: function () {},
      AdEvent: { Type: AdEventTypes },
      AdsManagerLoadedEvent: { Type: AdsManagerLoadedEventTypes },
      AdErrorEvent: { Type: AdErrorEventTypes },
      ImaSdkSettings: { VpaidMode: { DISABLED: 0, ENABLED: 1, INSECURE: 2 } },
      settings: { setVpaidMode: function () {}, setLocale: function () {}, setDisableCustomPlaybackForIOS10Plus: function () {} },
    };
  } catch (_) {}
})();
