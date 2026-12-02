#!/usr/bin/env node
/**
 * Builds Safari MV3 `declarativeNetRequest` stealth redirect ruleset (`rules_stealth.json`).
 *
 * Mirrors the exact AdGuard / uBlock Origin Lite architecture:
 * Static HTML `<script>`, `<iframe>`, `<img>`, and `VAST XML` ad/popunder requests are
 * intercepted at Safari's native C++ network layer and transparently redirected with HTTP 200 OK
 * to local bundled stubs (`/redirects/*`) — so:
 *   1. Popunder & redirect scripts NEVER download or execute.
 *   2. Anti-adblock probes NEVER see ERR_BLOCKED or `onerror` — they see 200 OK!
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outPath = path.join(rootDir, "SafariWebExtension", "Resources", "rules_stealth.json");

export const POPUNDER_AND_AD_SCRIPT_DOMAINS = [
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
  "pemsrv.com",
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
  "adtng.com",
  "adskeeper.com",
  "adskeeper.co.uk",
  "mgid.com",
  "notifpush.com",
  "pushame.com",
  "pushwelcome.com",
  "pushwhy.com",
  "pushlum.com",
  "inpagepush.com",
  "adsupply.com",
  "4dsply.com",
  "spotscenered.info",
  "xlivrdr.com",
  "xlirdr.com",
  "adnium.com",
  "adxpansion.com",
  "crakrevenue.com",
  "crackrevenue.com",
  "mndsrv.com",
  "betteradsystem.com",
  "brightonclick.com",
  "clkmon.com",
  "clksite.com",
  "clkrev.com",
  "deloplen.com",
  "dexpredict.com",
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
  "voluumtrk.com",
  "voluumtrk2.com",
  "wpadmngr.com",
  "zpush.biz",
  // Anti-AdBlock SaaS scripts -> redirected to 200 OK noop.js!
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
  "pagefair.com",
  "pagefair.net",
];

export function buildDnrRules(extraPopunderDomains = []) {
  const rules = [];
  let nextId = 1;

  const pushRedirect = (urlFilter, extensionPath, resourceTypes, priority = 2, domainType = "thirdParty") => {
    const condition = { urlFilter, resourceTypes };
    if (domainType) condition.domainType = domainType;
    rules.push({
      id: nextId++,
      priority,
      action: {
        type: "redirect",
        redirect: { extensionPath },
      },
      condition,
    });
  };

  // 1. High-priority Google AdSense / GPT / IMA SDK realistic 200 OK stubs
  pushRedirect("||pagead2.googlesyndication.com/pagead/js/adsbygoogle.js", "/redirects/adsbygoogle.js", ["script", "xmlhttprequest"], 10, null);
  pushRedirect("||googlesyndication.com/pagead/show_ads.js", "/redirects/adsbygoogle.js", ["script", "xmlhttprequest"], 10, null);
  pushRedirect("||securepubads.g.doubleclick.net/tag/js/gpt.js", "/redirects/gpt.js", ["script", "xmlhttprequest"], 10, null);
  pushRedirect("||googletagservices.com/tag/js/gpt.js", "/redirects/gpt.js", ["script", "xmlhttprequest"], 10, null);
  pushRedirect("||imasdk.googleapis.com/js/sdkloader/ima3", "/redirects/ima3.js", ["script", "xmlhttprequest"], 10, null);

  // 2. VAST / VPAID video ad tags -> valid empty VAST 3.0 XML (players skip ads cleanly!)
  pushRedirect("||pubads.g.doubleclick.net/gampad/ads", "/redirects/vast.xml", ["xmlhttprequest", "other"], 9, null);
  pushRedirect("||spotxchange.com/", "/redirects/vast.xml", ["xmlhttprequest", "other"], 8, "thirdParty");
  pushRedirect("||springserve.com/", "/redirects/vast.xml", ["xmlhttprequest", "other"], 8, "thirdParty");
  pushRedirect("||lkqd.net/", "/redirects/vast.xml", ["xmlhttprequest", "other"], 8, "thirdParty");
  pushRedirect("||fwmrm.net/", "/redirects/vast.xml", ["xmlhttprequest", "other"], 8, "thirdParty");
  pushRedirect("vast.xml", "/redirects/vast.xml", ["xmlhttprequest", "other"], 7, "thirdParty");

  // 3. Ad-detection bait script paths -> 200 OK noop.js
  for (const baitPath of [
    "/ads.js",
    "/adframe.js",
    "/adbanner.js",
    "/prebid.js",
    "/fuckadblock.js",
    "/blockadblock.js",
    "/popunder.js",
    "/popads.js",
    "/popcash.js",
    "/clickunder.js",
  ]) {
    pushRedirect(baitPath, "/redirects/noop.js", ["script", "xmlhttprequest"], 6, null);
  }

  // 4. Google/DoubleClick bait image pixels & subframes -> 1x1.gif & noop.html
  for (const adDom of ["doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com"]) {
    pushRedirect(`||${adDom}^`, "/redirects/1x1.gif", ["image"], 5, "thirdParty");
    pushRedirect(`||${adDom}^`, "/redirects/noop.html", ["sub_frame"], 5, "thirdParty");
    pushRedirect(`||${adDom}^`, "/redirects/noop.js", ["script", "xmlhttprequest"], 4, "thirdParty");
  }

  // 5. Curated popunder, streaming ad & anti-adblock SaaS domains -> 200 OK noop.js & noop.html!
  const seen = new Set();
  for (const raw of POPUNDER_AND_AD_SCRIPT_DOMAINS) {
    const domain = String(raw || "").trim().toLowerCase();
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || seen.has(domain)) continue;
    seen.add(domain);

    pushRedirect(`||${domain}^`, "/redirects/noop.js", ["script", "xmlhttprequest"], 3, "thirdParty");
    pushRedirect(`||${domain}^`, "/redirects/noop.html", ["sub_frame"], 3, "thirdParty");
  }

  // 6. External synced popup domains (HaGeZi / AdGuard):
  //    ONLY redirect third-party `script` (NEVER `sub_frame` or `xmlhttprequest`!)
  //    so a false-positive video embed host or HLS CDN in an upstream list NEVER turns
  //    a video player iframe blank or corrupts `.m3u8`/`.ts` stream XHR calls!
  const MAX_DOMAINS = 2500;
  for (const raw of extraPopunderDomains) {
    if (seen.size >= MAX_DOMAINS) break;
    const domain = String(raw || "").trim().toLowerCase();
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || seen.has(domain)) continue;
    seen.add(domain);

    pushRedirect(`||${domain}^`, "/redirects/noop.js", ["script"], 2, "thirdParty");
  }

  return rules;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rules = buildDnrRules();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(rules, null, 2) + "\n", "utf8");
  console.log(`Generated ${rules.length} Safari MV3 declarativeNetRequest stealth redirect rules -> ${outPath}`);
}
