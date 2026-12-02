#!/usr/bin/env node
/**
 * Generates Apple WebKit Content Blocker compliant `blockerList.json`.
 *
 * Design principles (StealthShield Anti-AdBlock Architecture):
 * 1. Strictly WebKit DFA-safe ASCII regexes (no alternation `|`, no lookbehind, no `{n,m}`, no `\d`).
 * 2. Aggressive blocking of popunder, clickunder, redirect, malvertising, and streaming ad networks.
 * 3. Deliberately avoids naive generic bait CSS selectors (`.adsbox`, `.ad-banner`, `#ads`)
 *    that cause Opera-style blockers to trigger "Please disable AdBlock" walls.
 * 4. Blocks known anti-adblock SaaS enforcement scripts while letting stealth-engine.js
 *    spoof client-side bait probes cleanly.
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
  const {
    loadType = ["third-party"],
    resourceType = undefined,
  } = options;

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

// 1. Popunder, Clickunder & Video Streaming New-Tab Ad Networks
const POPUNDER_NETWORKS = [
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
  "engine.spotscenered.info",
  "go.xlivrdr.com",
  "go.xlirdr.com",
  "syndication.realsrv.com",
  "syndication.exdynsrv.com",
  "a.realsrv.com",
  "s.magsrv.com",
  "s.pemsrv.com",
  "tsyndicate.net",
  "adnium.com",
  "adxpansion.com",
  "ero-advertising.com",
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
  "go.oclasrv.com",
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
  "trk.trkmy.com",
  "voluumtrk.com",
  "voluumtrk2.com",
  "wpadmngr.com",
  "zpush.biz",
];

// 2. Display, Banner & Video VAST Ad Networks
const AD_NETWORKS = [
  "doubleclick.net",
  "googlesyndication.com",
  "googleadservices.com",
  "adservice.google.com",
  "amazon-adsystem.com",
  "adnxs.com",
  "rubiconproject.com",
  "pubmatic.com",
  "openx.net",
  "casalemedia.com",
  "criteo.com",
  "criteo.net",
  "outbrain.com",
  "taboola.com",
  "revcontent.com",
  "zergnet.com",
  "adroll.com",
  "smartadserver.com",
  "sharethrough.com",
  "triplelift.com",
  "3lift.com",
  "indexww.com",
  "lijit.com",
  "sovrn.com",
  "spotxchange.com",
  "spotx.tv",
  "springserve.com",
  "lkqd.net",
  "vidoomy.com",
  "connatix.com",
  "teads.tv",
  "unruly.co",
  "yieldmo.com",
  "media.net",
  "infolinks.com",
  "buysellads.com",
  "carbonads.net",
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
  "innovid.com",
  "extremereach.io",
  "fwmrm.net",
  "2mdn.net",
  "adform.net",
  "adcolony.com",
  "unityads.unity3d.com",
  "applovin.com",
  "vungle.com",
  "chartboost.com",
  "fyber.com",
  "tapjoy.com",
  "smaato.net",
  "inmobi.com",
  "mopub.com",
  "flurry.com",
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
  "brid.tv",
  "jwpltx.com",
];

// 3. Anti-AdBlock Enforcement SaaS Domains (safe to block at network layer)
const ANTI_ADBLOCK_SAAS = [
  "getadmiral.com",
  "admiral.com",
  "addefend.com",
  "blockthrough.com",
  "btloader.com",
  "fundingchoicesmessages.google.com",
  "fuckadblock.com",
  "blockadblock.com",
  "detectadblock.com",
  "antiblock.org",
  "adblockanalytics.com",
  "pagefair.com",
  "pagefair.net",
  "uponit.com",
  "instinctiveads.com",
];

// 4. Analytics / Tracking Pixels that bloat streaming pages
const TRACKERS = [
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
  "whos.amung.us",
  "pop.bid",
  "clicktale.net",
  "omtrdc.net",
  "everesttech.net",
  "bluekai.com",
  "exelator.com",
  "eyeota.net",
  "agkn.com",
  "tapad.com",
  "addthis.com",
  "sharethis.com",
];

// 5. URL-path patterns for popunder scripts & VAST video ad endpoints (third-party only)
const PATH_BLOCK_PATTERNS = [
  "^https?://[^/]+/.*popunder.*\\.js",
  "^https?://[^/]+/.*popads.*\\.js",
  "^https?://[^/]+/.*popcash.*\\.js",
  "^https?://[^/]+/.*clickunder.*\\.js",
  "^https?://[^/]+/.*vast\\.xml",
  "^https?://[^/]+/vast/[a-zA-Z0-9_-]+",
  "^https?://[^/]+/.*vpaid.*\\.js",
  "^https?://[^/]+/adserver/",
  "^https?://[^/]+/adclick",
  "^https?://[^/]+/pop\\.js",
  "^https?://[^/]+/pu\\.js",
];

// 6. Stealth-Safe Cosmetic CSS Selectors
// IMPORTANT: Never include generic bait selectors like `.adsbox`, `.ad-banner`, `.adsbygoogle`,
// or `#ads` that anti-adblock detectors measure for `offsetHeight === 0`.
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
  'iframe[src*="doubleclick.net"]',
  'iframe[src*="googlesyndication.com"]',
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
  ".jw-flag-ads .jw-media",
  ".vjs-ad-playing .vjs-ad-overlay",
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

  // Popunder networks: block ALL third-party subresources & popup frames
  addDomainSet(POPUNDER_NETWORKS);

  // Ad networks: block third-party ad requests
  addDomainSet(AD_NETWORKS);

  // Anti-adblock enforcement SaaS scripts
  addDomainSet(ANTI_ADBLOCK_SAAS, ["script", "raw", "document"]);

  // Heavy trackers
  addDomainSet(TRACKERS, ["script", "image", "raw"]);

  // Popunder & VAST URL path heuristics (third-party only to avoid breaking first-party apps)
  for (const pattern of PATH_BLOCK_PATTERNS) {
    rules.push({
      trigger: {
        "url-filter": pattern,
        "load-type": ["third-party"],
      },
      action: { type: "block" },
    });
  }

  // Stealth-safe cosmetic hiding rules (batched in chunks of 12 selectors for fast WebKit CSS matching)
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

console.log(`Generated ${rules.length} Safari Content Blocker rules -> ${outPath}`);
