/**
 * StealthShield ISOLATED-World Content Bridge
 *
 * Syncs live settings from the iOS Host App (via background.js -> native messaging -> App Group)
 * into the MAIN-world `stealth-engine.js`, and forwards blocked event counts back to the host app.
 */
(function initContentBridge() {
  "use strict";

  const CONFIG_EVENT = "__ss_cfg_v1__";
  const REPORT_EVENT = "__ss_rep_v1__";
  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  if (!api || !api.runtime) return;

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

  // 1. Immediately read cached settings from local storage (fast path)
  if (api.storage && api.storage.local) {
    api.storage.local.get("shieldSettings").then((res) => {
      if (res && res.shieldSettings) {
        pushConfigToMainWorld(res.shieldSettings);
      }
    }).catch(() => {});
  }

  // 2. Request live synchronized settings from background.js (which queries iOS App Group)
  api.runtime
    .sendMessage({ type: "GET_SETTINGS" })
    .then((response) => {
      if (response && response.settings) {
        pushConfigToMainWorld(response.settings);
      }
    })
    .catch(() => {});

  // 3. React immediately if user toggles settings in Safari popup or iOS app
  api.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "SETTINGS_UPDATED" && msg.settings) {
      pushConfigToMainWorld(msg.settings);
    }
  });

  // 4. Forward blocked popunder / overlay / anti-adblock telemetry from MAIN world to background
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
})();
