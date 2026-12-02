/**
 * StealthShield ISOLATED-World Content Bridge (v2.0)
 *
 * 1. Verifies via silent ping-pong that `stealth-engine.js` is active in MAIN world;
 *    if running on an iOS version or frame where `world: "MAIN"` did not inject,
 *    automatically injects `stealth-engine.js` into the page's MAIN world as fallback.
 * 2. Syncs live settings from the iOS Host App (App Group -> background.js -> MAIN world).
 * 3. Forwards blocked counts back to the iOS Host App.
 */
(function initContentBridge() {
  "use strict";

  const CONFIG_EVENT = "__ss_cfg_v1__";
  const REPORT_EVENT = "__ss_rep_v1__";
  const VIDEO_INTERACTION_EVENT = "__ss_vid_v1__";
  const PING_EVENT = "__ss_ping_v1__";
  const PONG_EVENT = "__ss_pong_v1__";

  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  if (!api || !api.runtime) return;

  // Universal MAIN-world injection fallback (guarantees execution on iOS 16/17/18/26)
  function ensureMainWorldEngine() {
    let mainReady = false;
    const onPong = () => {
      mainReady = true;
    };
    window.addEventListener(PONG_EVENT, onPong, { once: true });
    try {
      window.dispatchEvent(new CustomEvent(PING_EVENT));
    } catch (_) {}
    window.removeEventListener(PONG_EVENT, onPong);

    if (mainReady) return;

    try {
      const script = document.createElement("script");
      script.src = api.runtime.getURL("stealth-engine.js");
      script.async = false;
      script.onload = () => script.remove();
      script.onerror = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    } catch (_) {}
  }

  ensureMainWorldEngine();

  function normalizeHost(hostname) {
    return (hostname || "").toLowerCase().replace(/^www\./, "");
  }

  function isHostWhitelisted(hostname, whitelist) {
    if (!hostname || !Array.isArray(whitelist)) return false;
    const host = normalizeHost(hostname);
    return whitelist.some((domain) => {
      const clean = normalizeHost(domain);
      return host === clean || host.endsWith("." + clean);
    });
  }

  function pushConfigToMainWorld(settings) {
    if (!settings) return;
    const currentHost = window.location ? window.location.hostname : "";
    const detail = {
      isMasterEnabled: settings.isMasterEnabled !== false,
      blockPopunders: settings.blockPopunders !== false,
      stealthAntiAdBlock: settings.stealthAntiAdBlock !== false,
      killInvisibleOverlays: settings.killInvisibleOverlays !== false,
      siteWhitelisted: isHostWhitelisted(currentHost, settings.whitelistedDomains),
    };

    try {
      window.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail }));
    } catch (_) {}
  }

  if (api.storage && api.storage.local) {
    api.storage.local
      .get("shieldSettings")
      .then((res) => {
        if (res && res.shieldSettings) {
          pushConfigToMainWorld(res.shieldSettings);
        }
      })
      .catch(() => {});
  }

  api.runtime
    .sendMessage({ type: "GET_SETTINGS" })
    .then((response) => {
      if (response && response.settings) {
        pushConfigToMainWorld(response.settings);
      }
    })
    .catch(() => {});

  api.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "SETTINGS_UPDATED" && msg.settings) {
      pushConfigToMainWorld(msg.settings);
    }
  });

  window.addEventListener(REPORT_EVENT, (evt) => {
    const detail = evt && evt.detail;
    if (!detail) return;
    api.runtime
      .sendMessage({
        type: "REPORT_BLOCKED",
        popunders: Number(detail.popunders) || 0,
        overlays: Number(detail.overlays) || 0,
        antiAdBlocks: Number(detail.antiAdBlocks) || 0,
      })
      .catch(() => {});
  });

  // Notify background.js immediately when user taps a video player so tab-level popunder killer arms
  let lastVidPing = 0;
  window.addEventListener(VIDEO_INTERACTION_EVENT, () => {
    const now = Date.now();
    if (now - lastVidPing < 400) return;
    lastVidPing = now;
    api.runtime
      .sendMessage({
        type: "VIDEO_INTERACTION",
        host: window.location ? window.location.hostname : "",
      })
      .catch(() => {});
  });
})();
