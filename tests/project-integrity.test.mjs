import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function read(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), "utf8");
}

test("all three targets share the exact same App Group ID for live toggle sync", () => {
  const expectedGroup = "group.com.stealthshield.app";
  const files = [
    "Shared/ShieldConfig.swift",
    "StealthShieldApp/StealthShieldApp.entitlements",
    "ContentBlockerExtension/ContentBlockerExtension.entitlements",
    "SafariWebExtension/SafariWebExtension.entitlements",
  ];

  for (const rel of files) {
    assert.ok(read(rel).includes(expectedGroup), `${rel} must contain App Group ${expectedGroup}`);
  }
});

test("bundle identifiers align across project.yml, ShieldConfig.swift, and background.js", () => {
  const yml = read("project.yml");
  const swift = read("Shared/ShieldConfig.swift");
  const bg = read("SafariWebExtension/Resources/background.js");

  assert.ok(yml.includes("com.stealthshield.app"));
  assert.ok(yml.includes("com.stealthshield.app.ContentBlocker"));
  assert.ok(yml.includes("com.stealthshield.app.WebExtension"));

  assert.ok(swift.includes("com.stealthshield.app.ContentBlocker"));
  assert.ok(swift.includes("com.stealthshield.app.WebExtension"));
  assert.ok(bg.includes("com.stealthshield.app"));
});

test("Safari Web Extension manifest.json references existing scripts, popup, and PNG icons", () => {
  const manifest = JSON.parse(read("SafariWebExtension/Resources/manifest.json"));
  const resDir = path.join(rootDir, "SafariWebExtension", "Resources");

  assert.equal(manifest.manifest_version, 3);
  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length === 2);

  // Verify MAIN world script runs at document_start across all frames
  const mainScript = manifest.content_scripts.find((c) => c.world === "MAIN");
  assert.ok(mainScript, "manifest must register MAIN-world stealth script");
  assert.equal(mainScript.run_at, "document_start");
  assert.equal(mainScript.all_frames, true);

  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js) {
      assert.ok(fs.existsSync(path.join(resDir, jsFile)), `Missing content script: ${jsFile}`);
    }
  }

  for (const bgFile of manifest.background.scripts) {
    assert.ok(fs.existsSync(path.join(resDir, bgFile)), `Missing background script: ${bgFile}`);
  }

  assert.ok(fs.existsSync(path.join(resDir, manifest.action.default_popup)), "Missing popup HTML");

  for (const iconPath of Object.values(manifest.icons)) {
    const abs = path.join(resDir, iconPath);
    assert.ok(fs.existsSync(abs), `Missing icon: ${iconPath}`);
    assert.ok(fs.statSync(abs).size > 100, `Icon looks empty: ${iconPath}`);
  }
  for (const iconPath of Object.values(manifest.action.default_icon)) {
    const abs = path.join(resDir, iconPath);
    assert.ok(fs.existsSync(abs), `Missing toolbar icon: ${iconPath}`);
  }

  // Verify iOS AppIcon PNG exists
  const appIcon = path.join(
    rootDir,
    "StealthShieldApp",
    "Assets.xcassets",
    "AppIcon.appiconset",
    "AppIcon-1024.png"
  );
  assert.ok(fs.existsSync(appIcon) && fs.statSync(appIcon).size > 1000, "Missing 1024x1024 iOS AppIcon");
});

test("free Apple ID 3-App-ID compatibility: exactly 3 targets in project.yml", () => {
  const yml = read("project.yml");
  const targetsBlock = yml.split(/^targets:\r?\n/m)[1]?.split(/^schemes:\r?\n/m)[0] || "";
  const targetMatches = targetsBlock.match(/^  [A-Za-z0-9_]+:$/gm) || [];
  assert.equal(targetMatches.length, 3, "Project must stay at exactly 3 targets to fit free Apple ID sideloading limits");
});

test("Safari MV3 declarativeNetRequest stealth redirect ruleset & local stubs are valid", () => {
  const resDir = path.join(rootDir, "SafariWebExtension", "Resources");
  const manifest = JSON.parse(read("SafariWebExtension/Resources/manifest.json"));

  assert.ok(manifest.permissions.includes("declarativeNetRequest"));
  assert.ok(manifest.permissions.includes("declarativeNetRequestWithHostAccess"));
  assert.ok(
    manifest.declarative_net_request &&
      Array.isArray(manifest.declarative_net_request.rule_resources) &&
      manifest.declarative_net_request.rule_resources.length >= 1,
    "manifest.json must declare declarative_net_request rule_resources"
  );

  const war = manifest.web_accessible_resources?.[0]?.resources || [];
  assert.ok(war.includes("redirects/*"), "web_accessible_resources must expose redirects/*");

  const rulesetPath = path.join(resDir, manifest.declarative_net_request.rule_resources[0].path);
  assert.ok(fs.existsSync(rulesetPath), "rules_stealth.json must exist");

  const rules = JSON.parse(fs.readFileSync(rulesetPath, "utf8"));
  assert.ok(Array.isArray(rules) && rules.length >= 100, "Expected >= 100 DNR stealth redirect rules");
  assert.ok(rules.length <= 30000, "Safari static DNR limit is 30,000 rules");

  const ids = new Set();
  for (const rule of rules) {
    assert.ok(Number.isInteger(rule.id) && rule.id >= 1, `Invalid DNR rule id: ${rule.id}`);
    assert.ok(!ids.has(rule.id), `Duplicate DNR rule id: ${rule.id}`);
    ids.add(rule.id);

    assert.equal(rule.action.type, "redirect");
    const extPath = rule.action.redirect?.extensionPath;
    assert.ok(typeof extPath === "string" && extPath.startsWith("/"), `Invalid extensionPath: ${extPath}`);
    assert.ok(
      fs.existsSync(path.join(resDir, extPath.slice(1))),
      `Missing redirect stub file referenced by DNR rule: ${extPath}`
    );
  }
});
