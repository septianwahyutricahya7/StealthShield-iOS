#!/usr/bin/env node
/**
 * Generates Apple WebKit Content Blocker compliant `blockerList.json` (v2.0 — Stealth-First).
 *
 * CRITICAL ANTI-ADBLOCK DESIGN (Why v2.0 never triggers "Please disable AdBlock"):
 * 1. NEVER hard-block ad-detection probe domains (`googlesyndication.com`, `doubleclick.net`,
 *    `googleadservices.com`, `adservice.google.com`, `imasdk.googleapis.com`, `vast.xml`,
 *    `getadmiral.com`, `blockthrough.com`, `btloader.com`, `fuckadblock.com`, `blockadblock.com`)
 *    at the WebKit C++ network layer! Blocking those at the network layer causes `<script onerror>`,
 *    `<img onerror>`, and `fetch().catch()` failures that immediately lock video players.
 *    Instead, `stealth-engine.js` intercepts and satisfies those probes with clean 200 OK /
 *    empty VAST XML / 1x1 GIF / synthetic `onload` so websites think NO adblocker is installed!
 * 2. Content Blocker focuses strictly on:
 *    - Blocking third-party `popup` / `document` frames for known popunder/redirect networks
 *      (so popunder tabs/iframes die silently at C++ speed without triggering bait script probes).
 *    - Stealth-safe cosmetic CSS hiding for confirmed third-party ad iframes/widgets (NEVER `.adsbox`).
 * 3. Strictly WebKit DFA-safe ASCII regexes (no `|`, no `{n,m}`, no `\d`, no lookbehind).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outPath = path.join(rootDir, "ContentBlockerExtension", "blockerList.json");

function escapeDomain(domain) {
  return domain.replace(/\./g, "\\.");
}

function makeDomainBlockRule(domain, options = {}) {
  const { loadType = ["third-party"], resourceType = undefined } = options;
  const trigger = {
    "url-filter": `^https?://([^/]*\\.)?${escapeDomain(domain)}[:/?#]?`,
    "load-type": loadType,
  };
  if (resourceType && resourceType.length > 0) {
    trigger["resource-type"] = resourceType;
  }
  return {
    trigger,
    action: { type: "block" },
  };
}

// 1. Popunder & Redirect Networks — block third-party `popup` & `document` (subframes/popups)
//    Note: We deliberately do NOT hard-block `script`/`raw`/`fetch` here so if a streaming site
//    probes whether its popunder script loaded (`script.onerror`), `stealth-engine.js` spoofs
//    a clean `onload` / 200 OK instead of letting Content Blocker trigger an anti-adblock lock!
const POPUNDER_POPUP_NETWORKS = [
  "popads.net",
  "popcash.net",
  "propellerads.com",
  "propellerclick.com",
  "monetag.com",
  "alwingulla.com",
  "dolohen.com",
  "glizauvo.net",
  "highcpmgate.com",
  "highcpmrevenuegate.com",
  "highperformanceformat.com",
  "topcreativeformat.com",
  "profitabledisplaynetwork.com",
  "profitablegatecpm.com",
  "adsterra.com",
  "adsterratools.com",
  "exoclick.com",
  "exosrv.com",
  "exdynsrv.com",
  "realsrv.com",
  "magsrv.com",
  "juicyads.com",
  "hilltopads.net",
  "hilltopads.com",
  "clickadu.com",
  "clickadilla.com",
  "clickaine.com",
  "trafficstars.com",
  "trafficjunky.net",
  "trafficjunky.com",
  "trafficfactory.biz",
  "tsyndicate.com",
  "tsyndicate.net",
  "adcash.com",
  "acscdn.com",
  "acint.net",
  "admaven.com",
  "d1v1rtual.com",
  "galaksion.com",
  "richads.com",
  "rollerads.com",
  "evadav.com",
  "onclicka.com",
  "onclickalgo.com",
  "onclickmax.com",
  "onclickperformance.com",
  "pushground.com",
  "popmyads.com",
  "bidvertiser.com",
  "zeropark.com",
  "plugrush.com",
  "eroadvertising.com",
  "ero-advertising.com",
  "revenuehits.com",
  "adspyglass.com",
  "twinred.com",
  "doublepimp.com",
  "pemsrv.com",
  "adtng.com",
  "adskeeper.com",
  "adskeeper.co.uk",
  "mgid.com",
  "propeller-tracking.com",
  "notifpush.com",
  "pushame.com",
  "pushwelcome.com",
  "pushwhy.com",
  "pushlum.com",
  "inpagepush.com",
  "a-ads.com",
  "adsupply.com",
  "4dsply.com",
  "spotscenered.info",
  "xlivrdr.com",
  "xlirdr.com",
  "adnium.com",
  "adxpansion.com",
  "crackrevenue.com",
  "crakrevenue.com",
  "chaturbate.com",
  "bongacams.com",
  "stripchat.com",
  "livejasmin.com",
  "mndsrv.com",
  "betteradsystem.com",
  "brightonclick.com",
  "clkmon.com",
  "clksite.com",
  "clkrev.com",
  "deloplen.com",
  "dexpredict.com",
  "fapnado.com",
  "oclasrv.com",
  "onclasrv.com",
  "o333o.com",
  "pophitz.com",
  "popunderjs.com",
  "popundertotal.com",
  "puhtml.com",
  "pushance.com",
  "rtmark.net",
  "tpopunder.com",
  "trackwilltrk.com",
  "trkmy.com",
  "voluumtrk.com",
  "voluumtrk2.com",
  "wpadmngr.com",
  "zpush.biz",
];

// 2. Non-probe Display / Native Ad Frame Networks (safe to block as third-party frames/popups)
const DISPLAY_AD_FRAME_NETWORKS = [
  "outbrain.com",
  "taboola.com",
  "revcontent.com",
  "zergnet.com",
  "criteo.com",
  "criteo.net",
  "adnxs.com",
  "rubiconproject.com",
  "pubmatic.com",
  "openx.net",
  "casalemedia.com",
  "adroll.com",
  "smartadserver.com",
  "sharethrough.com",
  "triplelift.com",
  "3lift.com",
  "indexww.com",
  "lijit.com",
  "sovrn.com",
  "teads.tv",
  "unruly.co",
  "yieldmo.com",
  "media.net",
  "infolinks.com",
  "buysellads.com",
  "adsrvr.org",
  "bidswitch.net",
  "rlcdn.com",
  "krxd.net",
  "demdex.net",
  "moatads.com",
  "doubleverify.com",
  "adsafeprotected.com",
  "serving-sys.com",
  "flashtalking.com",
  "adform.net",
  "gumgum.com",
  "nativo.com",
  "zemanta.com",
  "dianomi.com",
  "playwire.com",
  "freestar.com",
  "mediavine.com",
  "adthrive.com",
  "ezoic.net",
  "snigelweb.com",
  "nitropay.com",
  "venatusmedia.com",
  "primis.tech",
  "aniview.com",
  "anyclip.com",
];

// 3. Pure background trackers (never used as anti-adblock bait)
const SAFE_TRACKERS = [
  "scorecardresearch.com",
  "quantserve.com",
  "hotjar.com",
  "mouseflow.com",
  "fullstory.com",
  "crazyegg.com",
  "clarity.ms",
  "mc.yandex.ru",
  "histats.com",
  "statcounter.com",
  "amung.us",
  "clicktale.net",
  "omtrdc.net",
  "everesttech.net",
  "bluekai.com",
  "exelator.com",
  "eyeota.net",
  "agkn.com",
  "tapad.com",
];

// 4. Stealth-Safe Cosmetic CSS Selectors
//    NEVER include `.adsbox`, `.ad-banner`, `.ads`, `#ads`, or `ins.adsbygoogle`!
const STEALTH_SAFE_COSMETIC_SELECTORS = [
  'iframe[src*="exoclick.com"]',
  'iframe[src*="exosrv.com"]',
  'iframe[src*="realsrv.com"]',
  'iframe[src*="magsrv.com"]',
  'iframe[src*="juicyads.com"]',
  'iframe[src*="adsterra.com"]',
  'iframe[src*="highperformanceformat.com"]',
  'iframe[src*="topcreativeformat.com"]',
  'iframe[src*="trafficjunky."]',
  'iframe[src*="trafficstars.com"]',
  'iframe[src*="taboola.com"]',
  'iframe[src*="outbrain.com"]',
  'iframe[src*="mgid.com"]',
  'iframe[src*="popads.net"]',
  'iframe[src*="popcash.net"]',
  'iframe[src*="propellerads.com"]',
  'iframe[src*="hilltopads."]',
  'iframe[src*="clickadu.com"]',
  'a[href*="popads.net"]',
  'a[href*="popcash.net"]',
  'a[href*="exoclick.com"]',
  'a[href*="juicyads.com"]',
  'a[href*="adsterra.com"]',
  'a[href*="trafficjunky."]',
  'a[href*="crakrevenue.com"]',
  'a[href*="chaturbate.com"]',
  'a[href*="stripchat.com"]',
  'a[href*="bongacams.com"]',
  'div[id^="taboola-"]',
  'div[id^="outbrain_widget_"]',
  'div[id^="mgid-"]',
  'div[class*="mgbox"]',
  ".exo-native-widget",
  ".exoclick-popunder",
  ".juicyads-banner",
  ".ad-download-box",
  ".video-ads.ytp-ad-module",
  "#player-ads",
  "#masthead-ad",
  "ytd-ad-slot-renderer",
  "ytd-promoted-sparkles-web-renderer",
  "ytd-display-ad-renderer",
];

function buildRules() {
  const rules = [];
  const seen = new Set();

  const addDomainSet = (domains, resourceType) => {
    for (const raw of domains) {
      const domain = raw.trim().toLowerCase();
      if (!domain || seen.has(domain)) continue;
      seen.add(domain);
      rules.push(
        makeDomainBlockRule(domain, {
          loadType: ["third-party"],
          resourceType,
        })
      );
    }
  };

  // Block popunder popups & sub-documents (iframes) cleanly without triggering script onerror bait
  addDomainSet(POPUNDER_POPUP_NETWORKS, ["popup", "document"]);

  // Block display ad iframes & popups cleanly without triggering script/fetch bait checks
  addDomainSet(DISPLAY_AD_FRAME_NETWORKS, ["popup", "document"]);

  // Block pure analytics trackers
  addDomainSet(SAFE_TRACKERS, ["image", "ping"]);

  // Stealth-safe cosmetic hiding rules
  const chunkSize = 12;
  for (let i = 0; i < STEALTH_SAFE_COSMETIC_SELECTORS.length; i += chunkSize) {
    const selector = STEALTH_SAFE_COSMETIC_SELECTORS.slice(i, i + chunkSize).join(", ");
    rules.push({
      trigger: {
        "url-filter": ".*",
      },
      action: {
        type: "css-display-none",
        selector,
      },
    });
  }

  return rules;
}

const rules = buildRules();
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(rules, null, 2) + "\n", "utf8");

console.log(`Generated ${rules.length} Stealth-First Safari Content Blocker rules -> ${outPath}`);
