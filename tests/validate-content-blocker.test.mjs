import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const blockerPath = path.join(rootDir, "ContentBlockerExtension", "blockerList.json");

const ALLOWED_TRIGGER_KEYS = new Set([
  "url-filter",
  "url-filter-is-case-sensitive",
  "if-domain",
  "unless-domain",
  "resource-type",
  "load-type",
  "if-top-url",
  "unless-top-url",
  "load-context",
]);

const ALLOWED_ACTION_TYPES = new Set([
  "block",
  "block-cookies",
  "css-display-none",
  "ignore-previous-rules",
  "make-https",
]);

const ALLOWED_RESOURCE_TYPES = new Set([
  "document",
  "image",
  "style-sheet",
  "script",
  "font",
  "raw",
  "svg-document",
  "media",
  "popup",
  "ping",
  "fetch",
  "websocket",
  "other",
]);

const ALLOWED_LOAD_TYPES = new Set(["first-party", "third-party"]);

// Features rejected by WebKit's strict Content Blocker DFA compiler
const UNSUPPORTED_WEBKIT_REGEX = [
  { name: "alternation `|`", re: /(?<!\\)\|/ },
  { name: "curly quantifier `{n,m}`", re: /(?<!\\)\{\d+(?:,\d*)?\}/ },
  { name: "lookaround `(?=`/`(?<!`", re: /\(\?[=!<]/ },
  { name: "shorthand class `\\d`/`\\w`/`\\s`", re: /\\[dwsDWS]/ },
  { name: "non-ASCII characters", re: /[^\x00-\x7F]/ },
];

// Bait selectors that commonly cause Opera-style blockers to trigger anti-adblock walls
const FORBIDDEN_BAIT_SELECTORS = [
  /(?:^|,\s*)\.adsbox(?:\s*,|$)/i,
  /(?:^|,\s*)\.ad-banner(?:\s*,|$)/i,
  /(?:^|,\s*)\.ads(?:\s*,|$)/i,
  /(?:^|,\s*)#ads(?:\s*,|$)/i,
  /(?:^|,\s*)ins\.adsbygoogle(?:\s*,|$)/i,
];

test("blockerList.json exists and is valid non-empty JSON within Apple 150k rule limit", () => {
  assert.ok(fs.existsSync(blockerPath), "blockerList.json must exist");
  const rules = JSON.parse(fs.readFileSync(blockerPath, "utf8"));
  assert.ok(Array.isArray(rules), "blockerList must be a JSON array");
  assert.ok(rules.length > 50, `Expected > 50 rules, got ${rules.length}`);
  assert.ok(rules.length <= 150000, `Apple Safari limit is 150,000 rules, got ${rules.length}`);
});

test("every rule strictly conforms to Apple WebKit Safari Content Blocker schema & DFA regex rules", () => {
  const rules = JSON.parse(fs.readFileSync(blockerPath, "utf8"));

  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    assert.ok(rule && typeof rule === "object", `Rule #${i} must be an object`);
    assert.ok(rule.trigger && typeof rule.trigger === "object", `Rule #${i} missing trigger`);
    assert.ok(rule.action && typeof rule.action === "object", `Rule #${i} missing action`);

    // Validate trigger keys
    for (const key of Object.keys(rule.trigger)) {
      assert.ok(ALLOWED_TRIGGER_KEYS.has(key), `Rule #${i} has unsupported trigger key: ${key}`);
    }

    assert.equal(typeof rule.trigger["url-filter"], "string", `Rule #${i} missing url-filter`);
    assert.ok(rule.trigger["url-filter"].length > 0, `Rule #${i} has empty url-filter`);

    // Check regex compiles in JS AND obeys WebKit DFA subset
    assert.doesNotThrow(() => new RegExp(rule.trigger["url-filter"]), `Rule #${i} invalid regex`);
    for (const check of UNSUPPORTED_WEBKIT_REGEX) {
      assert.ok(
        !check.re.test(rule.trigger["url-filter"]),
        `Rule #${i} uses WebKit-unsupported ${check.name}: ${rule.trigger["url-filter"]}`
      );
    }

    // Cannot combine if-domain and unless-domain
    assert.ok(
      !(rule.trigger["if-domain"] && rule.trigger["unless-domain"]),
      `Rule #${i} cannot specify both if-domain and unless-domain`
    );

    if (rule.trigger["resource-type"]) {
      for (const rt of rule.trigger["resource-type"]) {
        assert.ok(ALLOWED_RESOURCE_TYPES.has(rt), `Rule #${i} invalid resource-type: ${rt}`);
      }
    }

    if (rule.trigger["load-type"]) {
      for (const lt of rule.trigger["load-type"]) {
        assert.ok(ALLOWED_LOAD_TYPES.has(lt), `Rule #${i} invalid load-type: ${lt}`);
      }
    }

    // Validate action
    assert.ok(
      ALLOWED_ACTION_TYPES.has(rule.action.type),
      `Rule #${i} invalid action type: ${rule.action.type}`
    );

    if (rule.action.type === "css-display-none") {
      assert.equal(typeof rule.action.selector, "string", `Rule #${i} css-display-none missing selector`);
      assert.ok(rule.action.selector.trim().length > 0, `Rule #${i} empty selector`);
      for (const baitRe of FORBIDDEN_BAIT_SELECTORS) {
        assert.ok(
          !baitRe.test(rule.action.selector),
          `Rule #${i} contains anti-adblock bait selector: ${rule.action.selector}`
        );
      }
    }
  }
});

test("ruleset covers major streaming popunder networks without hard-blocking anti-adblock probe domains", () => {
  const raw = fs.readFileSync(blockerPath, "utf8");
  for (const network of ["popads", "popcash", "exoclick", "adsterra", "hilltopads", "clickadu", "juicyads"]) {
    assert.ok(raw.includes(network), `Ruleset should block popunder network: ${network}`);
  }
  // Must NOT hard-block Google AdSense / DoubleClick / IMA / Admiral at network layer
  // because stealth-engine.js satisfies those probes with 200 OK to prevent "Please disable AdBlock"
  for (const probeDomain of ["googlesyndication.com", "doubleclick.net", "getadmiral.com", "blockadblock.com"]) {
    assert.ok(
      !raw.includes(probeDomain),
      `Content Blocker must NOT hard-block anti-adblock probe domain: ${probeDomain}`
    );
  }
});
