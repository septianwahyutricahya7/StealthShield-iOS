/* StealthShield 200 OK Google IMA SDK Stub (Full AdGuard google-ima3 parity) */
(function () {
  "use strict";
  try {
    window.google = window.google || {};
    var AdEventTypes = {
      AD_BREAK_READY: "adBreakReady",
      AD_BUFFERING: "adBuffering",
      AD_METADATA: "adMetadata",
      AD_PROGRESS: "adProgress",
      ALL_ADS_COMPLETED: "allAdsCompleted",
      CLICK: "click",
      COMPLETE: "complete",
      CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
      CONTENT_RESUME_REQUESTED: "contentResumeRequested",
      DURATION_CHANGE: "durationChange",
      FIRST_QUARTILE: "firstQuartile",
      IMPRESSION: "impression",
      INTERACTION: "interaction",
      LINEAR_CHANGED: "linearChanged",
      LOADED: "loaded",
      LOG: "log",
      MIDPOINT: "midpoint",
      PAUSED: "paused",
      RESUMED: "resumed",
      SKIPPABLE_STATE_CHANGED: "skippableStateChanged",
      SKIPPED: "skipped",
      STARTED: "started",
      THIRD_QUARTILE: "thirdQuartile",
      USER_CLOSE: "userClose",
      VOLUME_CHANGED: "volumeChanged",
      VOLUME_MUTED: "volumeMuted",
    };
    var AdsManagerLoadedEventTypes = { ADS_MANAGER_LOADED: "adsManagerLoaded" };
    var AdErrorEventTypes = { AD_ERROR: "adError" };
    var ViewMode = { NORMAL: "normal", FULLSCREEN: "fullscreen" };
    var UiElements = { AD_ATTRIBUTION: "adAttribution", COUNTDOWN: "countdown" };
    var OmidAccessMode = { FULL: "full", DOMAIN: "domain", LIMITED: "limited" };

    var fakeAd = {
      getAdId: function () { return ""; },
      getAdPodInfo: function () {
        return {
          getAdPosition: function () { return 1; },
          getMaxDuration: function () { return 0; },
          getPodIndex: function () { return 0; },
          getTimeOffset: function () { return 0; },
          getTotalAds: function () { return 0; },
          isBumper: function () { return false; },
        };
      },
      getAdSystem: function () { return ""; },
      getContentType: function () { return ""; },
      getDescription: function () { return ""; },
      getDuration: function () { return 0; },
      getHeight: function () { return 0; },
      getMediaUrl: function () { return ""; },
      getMinSuggestedDuration: function () { return 0; },
      getSkipTimeOffset: function () { return -1; },
      getTitle: function () { return ""; },
      getWidth: function () { return 0; },
      isLinear: function () { return true; },
      isSkippable: function () { return true; },
    };

    function FakeAdsManager() {
      this._l = {};
      this._volume = 1;
    }
    FakeAdsManager.prototype.addEventListener = function (t, cb) {
      (this._l[t] = this._l[t] || []).push(cb);
    };
    FakeAdsManager.prototype.removeEventListener = function (t, cb) {
      if (!this._l[t]) return;
      this._l[t] = this._l[t].filter(function (fn) { return fn !== cb; });
    };
    FakeAdsManager.prototype.init = function () {};
    FakeAdsManager.prototype.resize = function () {};
    FakeAdsManager.prototype.collapse = function () {};
    FakeAdsManager.prototype.discardAdBreak = function () {};
    FakeAdsManager.prototype.pause = function () {};
    FakeAdsManager.prototype.resume = function () {};
    FakeAdsManager.prototype.skip = function () {};
    FakeAdsManager.prototype.updateAdsRenderingSettings = function () {};
    FakeAdsManager.prototype.isCustomClickTrackingUsed = function () { return false; };
    FakeAdsManager.prototype.isCustomPlaybackUsed = function () { return false; };
    FakeAdsManager.prototype.getAdSkippableState = function () { return true; };
    FakeAdsManager.prototype.setVolume = function (v) { this._volume = typeof v === "number" ? v : 1; };
    FakeAdsManager.prototype.getVolume = function () { return this._volume; };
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
        try {
          list[i]({
            type: t,
            getAd: function () { return fakeAd; },
            getAdData: function () { return {}; },
          });
        } catch (_) {}
      }
    };

    var imaSettingsObj = {
      setVpaidMode: function () {},
      setLocale: function () {},
      setPlayerType: function () {},
      setPlayerVersion: function () {},
      setAutoPlayAdBreaks: function () {},
      setDisableCustomPlaybackForIOS10Plus: function () {},
      setNumRedirects: function () {},
      setSessionId: function () {},
      setFeatureFlags: function () {},
      setCookiesEnabled: function () {},
      getLocale: function () { return "en"; },
      getVpaidMode: function () { return 0; },
    };

    function FakeAdsLoader() {
      this._l = {};
    }
    FakeAdsLoader.prototype.addEventListener = function (t, cb) {
      (this._l[t] = this._l[t] || []).push(cb);
    };
    FakeAdsLoader.prototype.removeEventListener = function (t, cb) {
      if (!this._l[t]) return;
      this._l[t] = this._l[t].filter(function (fn) { return fn !== cb; });
    };
    FakeAdsLoader.prototype.contentComplete = function () {};
    FakeAdsLoader.prototype.destroy = function () {};
    FakeAdsLoader.prototype.getSettings = function () { return imaSettingsObj; };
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
      VERSION: "3.600.0",
      AdDisplayContainer: function () { this.initialize = function () {}; this.destroy = function () {}; },
      AdsLoader: FakeAdsLoader,
      AdsRequest: function () {
        this.setAdWillAutoPlay = function () {};
        this.setAdWillPlayMuted = function () {};
        this.setContinuousPlayback = function () {};
      },
      AdsRenderingSettings: function () {},
      CompanionAdSelectionSettings: function () {},
      AdError: function () {
        this.getErrorCode = function () { return 0; };
        this.getMessage = function () { return ""; };
        this.getType = function () { return ""; };
      },
      AdEvent: { Type: AdEventTypes },
      AdsManagerLoadedEvent: { Type: AdsManagerLoadedEventTypes },
      AdErrorEvent: { Type: AdErrorEventTypes },
      ViewMode: ViewMode,
      UiElements: UiElements,
      OmidAccessMode: OmidAccessMode,
      ImaSdkSettings: {
        VpaidMode: { DISABLED: 0, ENABLED: 1, INSECURE: 2 },
        CompanionBackfillMode: { ALWAYS: "always", ON_MASTER_AD: "on_master_ad" },
      },
      settings: imaSettingsObj,
    };
  } catch (_) {}
})();
