/**
 * StealthShield Safari Web Extension Background Coordinator
 *
 * Bridges Safari tabs & popup UI with the native iOS Host App via `sendNativeMessage`.
 */
const api = typeof browser !== "undefined" ? browser : chrome;
const NATIVE_APP_ID = "com.stealthshield.app";

const DEFAULT_SETTINGS = {
  isMasterEnabled: true,
  blockPopunders: true,
  stealthAntiAdBlock: true,
  blockNetworkAds: true,
  killInvisibleOverlays: true,
  whitelistedDomains: [],
  revision: 1,
};

let cachedSettings = { ...DEFAULT_SETTINGS };
const perTabCounts = new Map();

async function sendNative(payload) {
  try {
    return await api.runtime.sendNativeMessage(NATIVE_APP_ID, payload);
  } catch (_) {
    return null;
  }
}

async function syncFromNativeApp() {
  const res = await sendNative({ action: "getSettings" });
  if (res && res.ok && res.settings) {
    cachedSettings = { ...DEFAULT_SETTINGS, ...res.settings };
    try {
      await api.storage.local.set({
        shieldSettings: cachedSettings,
        shieldStats: res.stats || { popundersBlocked: 0, overlaysKilled: 0, antiAdBlocksDefused: 0 },
      });
    } catch (_) {}
    return { settings: cachedSettings, stats: res.stats };
  }
  return { settings: cachedSettings, stats: null };
}

async function broadcastSettingsToAllTabs(settings) {
  try {
    const tabs = await api.tabs.query({});
    for (const tab of tabs) {
      if (tab.id !== undefined) {
        api.tabs.sendMessage(tab.id, { type: "SETTINGS_UPDATED", settings }).catch(() => {});
      }
    }
  } catch (_) {}
}

function updateTabBadge(tabId, total) {
  if (tabId === undefined || !api.action) return;
  const text = total > 0 ? String(total > 99 ? "99+" : total) : "";
  try {
    api.action.setBadgeText({ tabId, text });
    api.action.setBadgeBackgroundColor({ tabId, color: "#10B981" });
  } catch (_) {}
}

api.tabs.onRemoved.addListener((tabId) => {
  perTabCounts.delete(tabId);
});

api.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    perTabCounts.delete(tabId);
    updateTabBadge(tabId, 0);
  }
});

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "GET_SETTINGS") {
    syncFromNativeApp().then((data) => {
      const tabId = sender && sender.tab ? sender.tab.id : message.tabId;
      const tabCount = tabId !== undefined ? perTabCounts.get(tabId) || 0 : 0;
      sendResponse({
        ok: true,
        settings: data.settings,
        stats: data.stats,
        tabBlockedCount: tabCount,
      });
    });
    return true;
  }

  if (message.type === "TOGGLE_MASTER") {
    sendNative({ action: "toggleMaster", enabled: message.enabled }).then(async (res) => {
      if (res && res.ok && res.settings) {
        cachedSettings = { ...DEFAULT_SETTINGS, ...res.settings };
        await api.storage.local.set({ shieldSettings: cachedSettings }).catch(() => {});
        await broadcastSettingsToAllTabs(cachedSettings);
        sendResponse({ ok: true, settings: cachedSettings });
      } else {
        cachedSettings.isMasterEnabled =
          typeof message.enabled === "boolean" ? message.enabled : !cachedSettings.isMasterEnabled;
        await api.storage.local.set({ shieldSettings: cachedSettings }).catch(() => {});
        await broadcastSettingsToAllTabs(cachedSettings);
        sendResponse({ ok: true, settings: cachedSettings });
      }
    });
    return true;
  }

  if (message.type === "TOGGLE_SITE_WHITELIST") {
    sendNative({ action: "toggleSiteWhitelist", domain: message.domain }).then(async (res) => {
      if (res && res.ok && res.settings) {
        cachedSettings = { ...DEFAULT_SETTINGS, ...res.settings };
        await api.storage.local.set({ shieldSettings: cachedSettings }).catch(() => {});
        await broadcastSettingsToAllTabs(cachedSettings);
        sendResponse({ ok: true, settings: cachedSettings });
      } else {
        sendResponse({ ok: false });
      }
    });
    return true;
  }

  if (message.type === "REPORT_BLOCKED") {
    const popunders = Number(message.popunders) || 0;
    const overlays = Number(message.overlays) || 0;
    const antiAdBlocks = Number(message.antiAdBlocks) || 0;
    const delta = popunders + overlays + antiAdBlocks;

    const tabId = sender && sender.tab ? sender.tab.id : undefined;
    if (tabId !== undefined && delta > 0) {
      const next = (perTabCounts.get(tabId) || 0) + delta;
      perTabCounts.set(tabId, next);
      updateTabBadge(tabId, next);
    }

    if (delta > 0) {
      sendNative({
        action: "reportBlocked",
        popunders,
        overlays,
        antiAdBlocks,
      }).catch(() => {});
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

// Warm up cache on extension startup
syncFromNativeApp();
