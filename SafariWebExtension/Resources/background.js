/**
 * StealthShield Safari Web Extension Background Coordinator (v3.0)
 *
 * 1. Bridges Safari tabs & popup UI with the native iOS Host App (App Group).
 * 2. Syncs live Master Toggle & Whitelist with Safari MV3 `declarativeNetRequest`
 *    (`rules_stealth.json` — AdGuard-style 200 OK stealth redirects).
 * 3. Tab-Level Popunder Auto-Closer (`tabs.onCreated` / `tabs.onUpdated`):
 *    Even if a site bypasses every page-level JS hook to open a new ad tab on Play,
 *    background.js kills the spawned tab immediately and switches focus back to the video tab!
 * 4. Same-Tab Auto-Redirect Snap-Back:
 *    If a video tab is hijacked mid-Play to a known ad/popunder redirector domain,
 *    automatically navigates back (`tabs.goBack`) to keep you on the video!
 */
const api = typeof browser !== "undefined" ? browser : chrome;
const NATIVE_APP_ID = "com.stealthshield.app";
const DNR_RULESET_ID = "stealth_redirects";
const WHITELIST_RULE_ID_BASE = 29000;

const DEFAULT_SETTINGS = {
  isMasterEnabled: true,
  blockPopunders: true,
  stealthAntiAdBlock: true,
  blockNetworkAds: true,
  killInvisibleOverlays: true,
  whitelistedDomains: [],
  revision: 1,
};

const POPUNDER_OR_REDIRECT_HOST_RE = /(?:^|\.)(?:popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|monetag\.com|alwingulla\.com|dolohen\.com|glizauvo\.net|highcpmgate\.com|highcpmrevenuegate\.com|highperformanceformat\.com|topcreativeformat\.com|profitabledisplaynetwork\.com|profitablegatecpm\.com|adsterra\.com|adsterratools\.com|exoclick\.com|exosrv\.com|exdynsrv\.com|realsrv\.com|magsrv\.com|pemsrv\.com|juicyads\.com|hilltopads\.(?:net|com)|clickadu\.com|clickadilla\.com|clickaine\.com|trafficstars\.com|trafficjunky\.(?:net|com)|trafficfactory\.biz|tsyndicate\.(?:com|net)|adcash\.com|acscdn\.com|acint\.net|admaven\.com|galaksion\.com|richads\.com|rollerads\.com|evadav\.com|onclicka\.com|onclickalgo\.com|onclickmax\.com|onclickperformance\.com|pushground\.com|popmyads\.com|bidvertiser\.com|zeropark\.com|plugrush\.com|eroadvertising\.com|revenuehits\.com|adspyglass\.com|twinred\.com|adtng\.com|adskeeper\.(?:com|co\.uk)|mgid\.com|crakrevenue\.com|oclasrv\.com|onclasrv\.com|o333o\.com|pophitz\.com|popunderjs\.com|popundertotal\.com|puhtml\.com|rtmark\.net|voluumtrk2?\.com|wpadmngr\.com|doubleclick\.net|googlesyndication\.com|chaturbate\.com|stripchat\.com|bongacams\.com|livejasmin\.com|deloplen\.com|dexpredict\.com|clkmon\.com|clksite\.com|clkrev\.com|spotscenered\.info|xlivrdr\.com|xlirdr\.com|mndsrv\.com|betteradsystem\.com|brightonclick\.com|zpush\.biz)$/i;

const SUSPICIOUS_REDIRECT_TLD_RE = /\.(?:top|xyz|cfd|sbs|click|icu|buzz|monster|cam|rest|bar|hair|quest|cyou|bond|skin)$/i;
const REDIRECT_QUERY_RE = /[?&](?:zoneid|popunder|clickid|click_id|ad_id|pubid|bannerid|subid|aff_id|offer_id)=/i;
const LEGIT_AUTH_HOST_RE = /(?:^|\.)(?:accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|github\.com|facebook\.com|paypal\.com|checkout\.stripe\.com|auth0\.com|discord\.com)$/i;
const STRICT_STREAMING_HOST_RE = /(?:^|\.)(?:simontokreal\.com|xgemoy\.com|bokeptoket\.com|senang\.top|vidara\.(?:to|so)|vidmatrixa\.com|vidchampions\.com|vidavaca\.cc|vindaz\.shop|xca\.cymru|vickuy\.click|playmogo\.com|dood\.(?:to|so|ws|la|pm|wf|re|yt|watch|sh|cx|li)|doodstream\.com|doodcdn\.io|d000d\.com|d0000d\.com|ds2play\.com|dooodster\.com|dsvplay\.com|myvidplay\.com|vide0\.net|doply\.net|poophd\.com)$/i;
const KNOWN_VIDEO_EMBED_HOST_RE = /(?:^|\.)(?:streamtape\.(?:com|to|net|xyz|site)|streamwish\.(?:com|to|site)|vidhide(?:pro|vip|pre)?\.(?:com|to)|earnvids\.(?:com|xyz)|filemoon\.(?:sx|to|in|wf)|lulustream\.com|luluvdo\.com|mixdrop\.(?:co|to|ag|ps|club)|voe\.sx|vidoza\.(?:net|co)|upstream\.to|mp4upload\.com|turbovid\.(?:eu|cc)|vidguard\.to|vembed\.net|abyss\.to|ok\.ru|vimeo\.com|youtube\.com|dailymotion\.com)$/i;
const VIDEO_EMBED_PATH_RE = /^\/(?:e|embed|v|d|f|play|watch|player|stream)\b/i;

function isKnownVideoHost(hostname) {
  if (!hostname) return false;
  return STRICT_STREAMING_HOST_RE.test(hostname) || KNOWN_VIDEO_EMBED_HOST_RE.test(hostname);
}

let cachedSettings = { ...DEFAULT_SETTINGS };
const perTabCounts = new Map();
const tabHostMap = new Map();
const videoInteractionByTab = new Map(); // tabId -> { at: number, host: string }
const spawnedTabOpenerMap = new Map(); // newTabId -> { openerTabId: number, openerHost: string, createdAt: number, hadVideoTap: boolean }

function getBaseDomain(hostname) {
  const clean = (hostname || "").toLowerCase().replace(/^www\./, "");
  const parts = clean.split(".");
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join(".");
  if (/^(?:co|com|net|org|ac|gov)\.[a-z]{2}$/i.test(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
}

function parseUrl(url) {
  try {
    return new URL(url);
  } catch (_) {
    return null;
  }
}

function isHostWhitelisted(hostname) {
  if (!hostname || !Array.isArray(cachedSettings.whitelistedDomains)) return false;
  const clean = hostname.toLowerCase().replace(/^www\./, "");
  return cachedSettings.whitelistedDomains.some((d) => clean === d || clean.endsWith("." + d));
}

function isAdOrPopunderUrl(url) {
  const u = parseUrl(url);
  if (!u || !/^https?:$/i.test(u.protocol)) return false;
  if (POPUNDER_OR_REDIRECT_HOST_RE.test(u.hostname)) return true;
  if (REDIRECT_QUERY_RE.test(u.search)) return true;
  return false;
}

async function sendNative(payload) {
  try {
    return await api.runtime.sendNativeMessage(NATIVE_APP_ID, payload);
  } catch (_) {
    return null;
  }
}

async function syncDnrState(settings) {
  if (!api.declarativeNetRequest) return;
  try {
    const enableStealthDnr = settings.isMasterEnabled !== false && settings.stealthAntiAdBlock !== false;
    await api.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds: enableStealthDnr ? [DNR_RULESET_ID] : [],
      disableRulesetIds: enableStealthDnr ? [] : [DNR_RULESET_ID],
    });

    // Sync whitelisted domains as high-priority `allowAllRequests` dynamic rules
    const existing = await api.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing.map((r) => r.id);
    const whitelist = Array.isArray(settings.whitelistedDomains) ? settings.whitelistedDomains : [];
    const addRules = whitelist.slice(0, 100).map((domain, idx) => ({
      id: WHITELIST_RULE_ID_BASE + idx,
      priority: 100,
      action: { type: "allowAllRequests" },
      condition: {
        urlFilter: `||${domain}^`,
        resourceTypes: ["main_frame", "sub_frame"],
      },
    }));

    await api.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  } catch (_) {}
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
    await syncDnrState(cachedSettings);
    return { settings: cachedSettings, stats: res.stats };
  }
  await syncDnrState(cachedSettings);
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

function recordPopunderKill(openerTabId) {
  if (openerTabId !== undefined) {
    const next = (perTabCounts.get(openerTabId) || 0) + 1;
    perTabCounts.set(openerTabId, next);
    updateTabBadge(openerTabId, next);
  }
  sendNative({ action: "reportBlocked", popunders: 1, overlays: 0, antiAdBlocks: 0 }).catch(() => {});
}

// =========================================================================
// TAB-LEVEL POPUNDER AUTO-CLOSER & SAME-TAB REDIRECT SNAP-BACK
// =========================================================================
async function maybeKillSpawnedPopunderTab(tabId, url) {
  if (!cachedSettings.isMasterEnabled || !cachedSettings.blockPopunders) return false;
  const meta = spawnedTabOpenerMap.get(tabId);
  if (!meta) return false;

  // Only police newly spawned tabs within their first 6 seconds of life
  if (Date.now() - meta.createdAt > 6000) {
    spawnedTabOpenerMap.delete(tabId);
    return false;
  }

  if (isHostWhitelisted(meta.openerHost)) return false;

  const parsed = parseUrl(url);
  if (!parsed || !/^https?:$/i.test(parsed.protocol)) return false;
  if (LEGIT_AUTH_HOST_RE.test(parsed.hostname)) return false;

  const crossOrigin = meta.openerHost && getBaseDomain(parsed.hostname) !== getBaseDomain(meta.openerHost);
  const openerIsStrictStreaming = meta.openerHost && STRICT_STREAMING_HOST_RE.test(meta.openerHost);
  const targetIsKnownVideoHost = isKnownVideoHost(parsed.hostname);

  const killByDomain = isAdOrPopunderUrl(url);
  const killByStrictPortal = openerIsStrictStreaming && crossOrigin && !targetIsKnownVideoHost;
  const killByVideoTap = meta.hadVideoTap && crossOrigin && !targetIsKnownVideoHost;
  const killBySuspiciousTld = crossOrigin && !targetIsKnownVideoHost && SUSPICIOUS_REDIRECT_TLD_RE.test(parsed.hostname);

  if (killByDomain || killByStrictPortal || killByVideoTap || killBySuspiciousTld) {
    spawnedTabOpenerMap.delete(tabId);
    try {
      await api.tabs.remove(tabId);
      if (meta.openerTabId !== undefined) {
        await api.tabs.update(meta.openerTabId, { active: true }).catch(() => {});
      }
      recordPopunderKill(meta.openerTabId);
      return true;
    } catch (_) {}
  }

  return false;
}

if (api.tabs && api.tabs.onCreated) {
  api.tabs.onCreated.addListener((tab) => {
    if (!tab || tab.id === undefined || tab.openerTabId === undefined) return;
    if (!cachedSettings.isMasterEnabled || !cachedSettings.blockPopunders) return;

    const openerHost = tabHostMap.get(tab.openerTabId) || "";
    const vidInfo = videoInteractionByTab.get(tab.openerTabId);
    const hadVideoTap = Boolean(vidInfo && Date.now() - vidInfo.at < 4500);

    spawnedTabOpenerMap.set(tab.id, {
      openerTabId: tab.openerTabId,
      openerHost,
      createdAt: Date.now(),
      hadVideoTap,
    });

    const initialUrl = tab.pendingUrl || tab.url || "";
    if (initialUrl && /^https?:$/i.test(initialUrl)) {
      maybeKillSpawnedPopunderTab(tab.id, initialUrl);
    }
  });
}

if (api.tabs && api.tabs.onRemoved) {
  api.tabs.onRemoved.addListener((tabId) => {
    perTabCounts.delete(tabId);
    tabHostMap.delete(tabId);
    videoInteractionByTab.delete(tabId);
    spawnedTabOpenerMap.delete(tabId);
  });
}

if (api.tabs && api.tabs.onUpdated) {
  api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const candidateUrl = changeInfo.url || (tab && tab.url) || "";

    // 1. Kill spawned popunder tabs as soon as their URL resolves
    if (candidateUrl && spawnedTabOpenerMap.has(tabId)) {
      maybeKillSpawnedPopunderTab(tabId, candidateUrl);
      return;
    }

    // 2. Same-tab redirect snap-back: if a video tab gets hijacked right after Play tap
    if (
      changeInfo.url &&
      cachedSettings.isMasterEnabled &&
      cachedSettings.blockPopunders
    ) {
      const prevHost = tabHostMap.get(tabId) || "";
      const vidInfo = videoInteractionByTab.get(tabId);
      const recentVideoTap = Boolean(vidInfo && Date.now() - vidInfo.at < 4500);
      const parsed = parseUrl(changeInfo.url);

      if (
        parsed &&
        /^https?:$/i.test(parsed.protocol) &&
        prevHost &&
        !isHostWhitelisted(prevHost) &&
        !LEGIT_AUTH_HOST_RE.test(parsed.hostname) &&
        getBaseDomain(parsed.hostname) !== getBaseDomain(prevHost)
      ) {
        const targetIsKnownVideoHost = isKnownVideoHost(parsed.hostname);
        const targetLooksLikeVideoEmbed = VIDEO_EMBED_PATH_RE.test(parsed.pathname);
        // Only snap back confirmed ad/popunder redirects OR unexpected cross-origin hijacks right after a video tap
        // (never snap back legitimate user navigation or server/mirror switches!)
        const isHostileRedirect =
          isAdOrPopunderUrl(changeInfo.url) ||
          (recentVideoTap && !targetIsKnownVideoHost && !targetLooksLikeVideoEmbed);

        if (isHostileRedirect && typeof api.tabs.goBack === "function") {
          videoInteractionByTab.delete(tabId);
          api.tabs.goBack(tabId).catch(() => {});
          recordPopunderKill(tabId);
          return;
        }
      }
    }

    if (candidateUrl) {
      const parsed = parseUrl(candidateUrl);
      if (parsed && /^https?:$/i.test(parsed.protocol)) {
        tabHostMap.set(tabId, parsed.hostname);
      }
    }

    if (changeInfo.status === "loading" && !spawnedTabOpenerMap.has(tabId)) {
      perTabCounts.delete(tabId);
      updateTabBadge(tabId, 0);
    }
  });
}

// =========================================================================
// MESSAGE ROUTING (Popup & Content Bridge)
// =========================================================================
api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "VIDEO_INTERACTION") {
    const tabId = sender && sender.tab ? sender.tab.id : undefined;
    if (tabId !== undefined) {
      const tabUrlHost =
        (sender.tab && sender.tab.url && parseUrl(sender.tab.url)?.hostname) ||
        tabHostMap.get(tabId) ||
        message.host ||
        "";
      if (tabUrlHost) tabHostMap.set(tabId, tabUrlHost);
      videoInteractionByTab.set(tabId, { at: Date.now(), host: tabUrlHost });
    }
    sendResponse({ ok: true });
    return false;
  }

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
      } else {
        cachedSettings.isMasterEnabled =
          typeof message.enabled === "boolean" ? message.enabled : !cachedSettings.isMasterEnabled;
      }
      await api.storage.local.set({ shieldSettings: cachedSettings }).catch(() => {});
      await syncDnrState(cachedSettings);
      await broadcastSettingsToAllTabs(cachedSettings);
      sendResponse({ ok: true, settings: cachedSettings });
    });
    return true;
  }

  if (message.type === "TOGGLE_SITE_WHITELIST") {
    sendNative({ action: "toggleSiteWhitelist", domain: message.domain }).then(async (res) => {
      if (res && res.ok && res.settings) {
        cachedSettings = { ...DEFAULT_SETTINGS, ...res.settings };
        await api.storage.local.set({ shieldSettings: cachedSettings }).catch(() => {});
        await syncDnrState(cachedSettings);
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

// Warm up cache & DNR state on extension startup
syncFromNativeApp();
