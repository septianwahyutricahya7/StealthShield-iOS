const api = typeof browser !== "undefined" ? browser : chrome;

const masterToggle = document.getElementById("masterToggle");
const statusDot = document.getElementById("statusDot");
const statusLabel = document.getElementById("statusLabel");
const currentHostEl = document.getElementById("currentHost");
const siteToggleBtn = document.getElementById("siteToggleBtn");
const tabBlockedEl = document.getElementById("tabBlocked");
const totalPopundersEl = document.getElementById("totalPopunders");

let activeHost = "";
let currentSettings = null;

function normalizeHost(hostname) {
  return (hostname || "").toLowerCase().replace(/^www\./, "");
}

function isWhitelisted(host, list) {
  if (!host || !Array.isArray(list)) return false;
  const clean = normalizeHost(host);
  return list.some((d) => clean === d || clean.endsWith("." + d));
}

function render(settings, stats, tabBlockedCount) {
  currentSettings = settings;
  const enabled = settings && settings.isMasterEnabled !== false;
  const pausedHere = isWhitelisted(activeHost, settings && settings.whitelistedDomains);

  masterToggle.checked = enabled;
  statusDot.classList.toggle("off", !enabled || pausedHere);

  if (!enabled) {
    statusLabel.textContent = "Nonaktif";
  } else if (pausedHere) {
    statusLabel.textContent = "Dijeda di situs ini";
  } else {
    statusLabel.textContent = "Stealth Shield Aktif";
  }

  if (activeHost) {
    currentHostEl.textContent = activeHost;
    siteToggleBtn.disabled = false;
    siteToggleBtn.classList.toggle("paused", pausedHere);
    siteToggleBtn.textContent = pausedHere ? "Aktifkan di situs ini" : "Jeda di situs ini";
  } else {
    currentHostEl.textContent = "Halaman internal Safari";
    siteToggleBtn.disabled = true;
  }

  if (typeof tabBlockedCount === "number") {
    tabBlockedEl.textContent = String(tabBlockedCount);
  }
  if (stats && typeof stats.popundersBlocked === "number") {
    totalPopundersEl.textContent = String(stats.popundersBlocked);
  }
}

async function init() {
  let tabId;
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      tabId = tab.id;
      if (tab.url && /^https?:\/\//i.test(tab.url)) {
        activeHost = normalizeHost(new URL(tab.url).hostname);
      }
    }
  } catch (_) {}

  const res = await api.runtime.sendMessage({ type: "GET_SETTINGS", tabId }).catch(() => null);
  if (res && res.settings) {
    render(res.settings, res.stats, res.tabBlockedCount || 0);
  }
}

masterToggle.addEventListener("change", async () => {
  const res = await api.runtime
    .sendMessage({ type: "TOGGLE_MASTER", enabled: masterToggle.checked })
    .catch(() => null);
  if (res && res.settings) {
    render(res.settings, null, undefined);
  }
});

siteToggleBtn.addEventListener("click", async () => {
  if (!activeHost) return;
  const res = await api.runtime
    .sendMessage({ type: "TOGGLE_SITE_WHITELIST", domain: activeHost })
    .catch(() => null);
  if (res && res.settings) {
    render(res.settings, null, undefined);
  }
});

init();
