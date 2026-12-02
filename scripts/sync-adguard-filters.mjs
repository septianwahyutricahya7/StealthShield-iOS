#!/usr/bin/env node
/**
 * Fetches & compiles REAL official AdGuard Mobile + AdGuard Popups + HaGeZi Pop-Up Ads +
 * Peter Lowe filter lists into:
 *   1. `ContentBlockerExtension/blockerList.json` (up to 35,000 WebKit-validated rules)
 *   2. `SafariWebExtension/Resources/rules_stealth.json` (DNR 200 OK stealth redirects for popunder scripts)
 *
 * Runs automatically inside GitHub Actions (macOS build runner) so every compiled .ipa ships
 * with up-to-date AdGuard/Opera-grade filter intelligence — while automatically excluding
 * anti-adblock probe domains from hard Content Blocker blocking.
 *
 * Gracefully keeps bundled rules intact if executed offline.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDnrRules } from "./build-dnr-rules.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const blockerPath = path.join(rootDir, "ContentBlockerExtension", "blockerList.json");
const dnrPath = path.join(rootDir, "SafariWebExtension", "Resources", "rules_stealth.json");

// Official open-source filter lists used by AdGuard & Opera-class blockers
const FILTER_SOURCES = [
  {
    name: "HaGeZi Pop-Up Ads (Adblock)",
    url: "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/popupads.txt",
    kind: "popups",
  },
  {
    name: "AdGuard Popups Filter",
    url: "https://filters.adtidy.org/extension/safari/filters/19.txt",
    kind: "popups",
  },
  {
    name: "AdGuard Mobile Ads Filter",
    url: "https://filters.adtidy.org/extension/safari/filters/11.txt",
    kind: "mobile",
  },
  {
    name: "Peter Lowe Ad & Tracking Servers",
    url: "https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext",
    kind: "ads",
  },
];

// Never hard-block these anti-adblock probe domains in Content Blocker
// (they are satisfied with 200 OK stubs in rules_stealth.json instead!)
const PROBE_EXCLUDED_DOMAINS = new Set([
  "googlesyndication.com",
  "pagead2.googlesyndication.com",
  "doubleclick.net",
  "googleadservices.com",
  "adservice.google.com",
  "googletagservices.com",
  "imasdk.googleapis.com",
  "fundingchoicesmessages.google.com",
  "getadmiral.com",
  "admiral.com",
  "blockadblock.com",
  "fuckadblock.com",
  "addefend.com",
  "blockthrough.com",
  "btloader.com",
  // Protect user's streaming portals, DoodStream/Vidara mirrors & major video embed hosts/CDNs
  // from accidental hard-block or blank-player breakage
  "simontokreal.com",
  "xgemoy.com",
  "bokeptoket.com",
  "senang.top",
  "vidara.to",
  "vidara.so",
  "vidmatrixa.com",
  "vidchampions.com",
  "vidavaca.cc",
  "vindaz.shop",
  "xca.cymru",
  "vickuy.click",
  "playmogo.com",
  "dood.to",
  "dood.so",
  "dood.ws",
  "dood.la",
  "dood.pm",
  "dood.wf",
  "dood.re",
  "dood.yt",
  "dood.watch",
  "dood.sh",
  "dood.cx",
  "dood.li",
  "doodstream.com",
  "doodcdn.io",
  "d000d.com",
  "d0000d.com",
  "ds2play.com",
  "dooodster.com",
  "dsvplay.com",
  "myvidplay.com",
  "vide0.net",
  "doply.net",
  "poophd.com",
  "earnvids.com",
  "earnvids.xyz",
  "streamwish.com",
  "streamwish.to",
  "vidhide.com",
  "vidhidepro.com",
  "vidhidevip.com",
  "filemoon.sx",
  "filemoon.to",
  "lulustream.com",
  "luluvdo.com",
  "mixdrop.co",
  "mixdrop.to",
  "streamtape.com",
  "streamtape.to",
  "voe.sx",
  "vidoza.net",
  "upstream.to",
  "mp4upload.com",
  "turbovid.eu",
  "vidguard.to",
  "vembed.net",
  "abyss.to",
  "cloudflare.com",
  "cloudflarestream.com",
  "b-cdn.net",
  "bunnycdn.com",
  "jwplatform.com",
  "jwpcdn.com",
  "vimeocdn.com",
  "r2.dev",
  "jsdelivr.net",
  "cdnjs.cloudflare.com",
  "unpkg.com",
]);

function isExcludedProbeDomain(domain) {
  for (const probe of PROBE_EXCLUDED_DOMAINS) {
    if (domain === probe || domain.endsWith("." + probe)) return true;
  }
  return false;
}

function extractDomainsFromAdblockList(text) {
  const domains = new Set();
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("!") || line.startsWith("#") || line.startsWith("@@")) continue;
    // Match standard ABP/AdGuard domain rules: `||example.com^` (with optional `$third-party` / `$popup`)
    const m = line.match(/^\|\|([a-z0-9][a-z0-9.-]*\.[a-z]{2,})\^(?:\$([^#]*))?$/i);
    if (!m) continue;
    const domain = m[1].toLowerCase();
    const opts = (m[2] || "").toLowerCase();
    // Skip site-specific exception/modifier rules we shouldn't generalize globally
    if (opts.includes("domain=") || opts.includes("badfilter") || opts.includes("important") === false && opts.includes("~third-party")) {
      continue;
    }
    if (domain.length > 100 || !/^[a-z0-9.-]+$/.test(domain)) continue;
    if (isExcludedProbeDomain(domain)) continue;
    domains.add(domain);
  }
  return domains;
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const popupDomains = new Set();
  const adDomains = new Set();
  let fetchedCount = 0;

  for (const source of FILTER_SOURCES) {
    try {
      const text = await fetchText(source.url);
      const extracted = extractDomainsFromAdblockList(text);
      fetchedCount += 1;
      console.log(`Fetched ${source.name}: ${extracted.size} clean domains`);
      for (const d of extracted) {
        if (source.kind === "popups") popupDomains.add(d);
        else adDomains.add(d);
      }
    } catch (err) {
      console.warn(`Skipping ${source.name} (${err.message})`);
    }
  }

  if (fetchedCount === 0) {
    console.log("Offline or TLS-restricted environment — keeping bundled rules intact.");
    return;
  }

  // Merge into existing Content Blocker JSON (up to 35,000 rules, well under Apple's 150k cap)
  const existingRules = JSON.parse(fs.readFileSync(blockerPath, "utf8"));
  const existingFilters = new Set(existingRules.map((r) => r.trigger && r.trigger["url-filter"]));
  const MAX_CB_RULES = 35000;

  const appendDomainRules = (domainSet, resourceTypes) => {
    for (const domain of domainSet) {
      if (existingRules.length >= MAX_CB_RULES) break;
      const escaped = domain.replace(/\./g, "\\.");
      const filter = `^https?://([^/]*\\.)?${escaped}[:/?#]?`;
      if (existingFilters.has(filter)) continue;
      existingFilters.add(filter);
      existingRules.push({
        trigger: {
          "url-filter": filter,
          "load-type": ["third-party"],
          "resource-type": resourceTypes,
        },
        action: { type: "block" },
      });
    }
  };

  // Prioritize popup/popunder domains first — block ONLY third-party `popup` (NEVER `document`!)
  // for external synced lists so a video embed iframe from an upstream list is NEVER hard-blocked!
  // (Our curated confirmed ad networks in build-rules.mjs still block both `popup` and `document`.)
  appendDomainRules(popupDomains, ["popup"]);
  appendDomainRules(adDomains, ["popup"]);

  fs.writeFileSync(blockerPath, JSON.stringify(existingRules) + "\n", "utf8");
  console.log(`Updated blockerList.json -> ${existingRules.length} total Safari Content Blocker rules`);

  // Also enrich Safari MV3 DNR stealth redirects with live popup domains (up to 2,500 domains)
  const dnrRules = buildDnrRules([...popupDomains]);
  fs.writeFileSync(dnrPath, JSON.stringify(dnrRules) + "\n", "utf8");
  console.log(`Updated rules_stealth.json -> ${dnrRules.length} total DNR stealth redirect rules`);
}

main();
