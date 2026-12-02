import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const engineCode = fs.readFileSync(
  path.join(rootDir, "SafariWebExtension", "Resources", "stealth-engine.js"),
  "utf8"
);

/**
 * Lightweight browser DOM/Window sandbox specifically tailored to test
 * StealthShield's MAIN-world hooks (window.open, anchors, forms, overlays,
 * fetch/XHR bait spoofing, BlockAdBlock, Google IMA, and Function.toString cloak).
 */
function createBrowserSandbox({ href = "https://streamhub.example/watch/123", hasVideo = true } = {}) {
  const realOpenedUrls = [];
  const realLocationRedirects = [];
  const realAnchorClicks = [];
  const realFormSubmits = [];
  const realFetchCalls = [];
  const appendedNodes = [];
  const eventListeners = new Map();
  const elements = [];

  function makeStyle(initial = {}) {
    const map = { ...initial };
    return {
      ...map,
      setProperty(prop, val) {
        map[prop] = val;
        // Mirror camelCase too
        const camel = prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this[camel] = val;
      },
      getPropertyValue(prop) {
        return map[prop] || "";
      },
    };
  }

  function makeElement(tagName, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const style = makeStyle(opts.style || {});
    const el = {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      href: opts.href || attrs.href || "",
      target: opts.target || attrs.target || "",
      action: opts.action || attrs.action || "",
      src: opts.src || attrs.src || "",
      textContent: opts.textContent || "",
      isConnected: opts.isConnected !== undefined ? opts.isConnected : true,
      style,
      _computedStyle: {
        position: style.position || "static",
        zIndex: String(style.zIndex ?? "auto"),
        opacity: String(style.opacity ?? "1"),
        backgroundColor: style.backgroundColor || "rgb(255, 255, 255)",
        display: style.display || "block",
        visibility: style.visibility || "visible",
        pointerEvents: style.pointerEvents || "auto",
      },
      _rect: opts.rect || { left: 0, top: 0, right: 390, bottom: 240, width: 390, height: 240 },
      _children: opts.children || [],
      getAttribute(name) {
        return attrs[name] ?? null;
      },
      setAttribute(name, val) {
        attrs[name] = String(val);
      },
      getBoundingClientRect() {
        return this._rect;
      },
      querySelector(sel) {
        if (sel.includes("video") && this._children.some((c) => c.tagName === "VIDEO")) {
          return this._children.find((c) => c.tagName === "VIDEO");
        }
        if (sel.includes("img") && this._children.some((c) => c.tagName === "IMG")) {
          return this._children.find((c) => c.tagName === "IMG");
        }
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes("a")) {
          return this._children.filter((c) => c.tagName === "A");
        }
        return [];
      },
      closest(sel) {
        const tokens = sel.split(",").map((s) => s.trim().toUpperCase());
        if (tokens.some((t) => t === this.tagName || t.startsWith(this.tagName + "["))) {
          return this;
        }
        return null;
      },
    };
    return el;
  }

  const videoEl = hasVideo
    ? makeElement("VIDEO", {
        rect: { left: 0, top: 50, right: 390, bottom: 270, width: 390, height: 220 },
      })
    : null;
  if (videoEl) elements.push(videoEl);

  const doc = {
    readyState: "complete",
    documentElement: { style: makeStyle({ overflow: "auto" }) },
    body: { style: makeStyle({ overflow: "auto" }) },
    querySelector(sel) {
      if (sel.includes("video")) return elements.find((e) => e.tagName === "VIDEO") || null;
      return null;
    },
    querySelectorAll(sel) {
      const tags = sel
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z]+$/.test(s));
      if (sel.includes("video")) {
        return elements.filter((e) => e.tagName === "VIDEO");
      }
      return elements.filter((e) => tags.includes(e.tagName));
    },
    addEventListener(type, fn) {
      if (!eventListeners.has(type)) eventListeners.set(type, []);
      eventListeners.get(type).push(fn);
    },
  };

  class MockEvent {
    constructor(type) {
      this.type = type;
      this.defaultPrevented = false;
      this.stopped = false;
    }
    preventDefault() {
      this.defaultPrevented = true;
    }
    stopImmediatePropagation() {
      this.stopped = true;
    }
  }

  class MockCustomEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type);
      this.detail = init.detail;
    }
  }

  class MockHTMLAnchorElement {
    constructor(opts = {}) {
      Object.assign(this, makeElement("A", opts));
    }
    click() {
      realAnchorClicks.push({ href: this.href, target: this.target });
    }
  }

  class MockHTMLFormElement {
    constructor(opts = {}) {
      Object.assign(this, makeElement("FORM", opts));
    }
    submit() {
      realFormSubmits.push({ action: this.action, target: this.target });
    }
  }

  class MockEventTarget {
    addEventListener(type, fn) {
      if (!eventListeners.has("et:" + type)) eventListeners.set("et:" + type, []);
      eventListeners.get("et:" + type).push(fn);
    }
    dispatchEvent(evt) {
      if (this.tagName === "A") {
        realAnchorClicks.push({ href: this.href, target: this.target, viaDispatch: true });
      }
      return true;
    }
  }

  class MockNode {
    appendChild(child) {
      appendedNodes.push(child);
      return child;
    }
    insertBefore(child) {
      appendedNodes.push(child);
      return child;
    }
  }

  class MockHTMLImageElement {
    constructor() {
      this._src = "";
    }
    get src() {
      return this._src;
    }
    set src(val) {
      this._src = val;
    }
  }

  class MockHTMLIFrameElement {
    constructor() {
      this._cw = {
        open(url) {
          realOpenedUrls.push({ url, viaIframe: true });
          return { realWindow: true, closed: false };
        },
      };
    }
    get contentWindow() {
      return this._cw;
    }
  }

  class MockLocation {
    constructor(url) {
      const u = new URL(url);
      this.href = u.href;
      this.hostname = u.hostname;
      this.protocol = u.protocol;
    }
    assign(url) {
      realLocationRedirects.push({ method: "assign", url });
    }
    replace(url) {
      realLocationRedirects.push({ method: "replace", url });
    }
  }

  class MockXMLHttpRequest {
    open(method, url) {
      this._method = method;
      this._url = url;
    }
    send() {
      this._realSent = true;
    }
  }

  let hookedController = null;

  const sandbox = {
    console,
    URL,
    setTimeout,
    clearTimeout,
    Response,
    Event: MockEvent,
    CustomEvent: MockCustomEvent,
    HTMLAnchorElement: MockHTMLAnchorElement,
    HTMLFormElement: MockHTMLFormElement,
    HTMLImageElement: MockHTMLImageElement,
    HTMLIFrameElement: MockHTMLIFrameElement,
    Node: MockNode,
    Location: MockLocation,
    EventTarget: MockEventTarget,
    XMLHttpRequest: MockXMLHttpRequest,
    innerWidth: 390,
    innerHeight: 844,
    location: new MockLocation(href),
    document: doc,
    getComputedStyle(el) {
      return el._computedStyle;
    },
    open(url, target, features) {
      realOpenedUrls.push({ url, target, features });
      return { realWindow: true, closed: false };
    },
    blur() {},
    fetch(input) {
      realFetchCalls.push(typeof input === "string" ? input : input.url);
      return Promise.reject(new Error("Network blocked"));
    },
    addEventListener(type, fn) {
      if (!eventListeners.has("win:" + type)) eventListeners.set("win:" + type, []);
      eventListeners.get("win:" + type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of eventListeners.get("win:" + evt.type) || []) {
        fn(evt);
      }
      return true;
    },
    __STEALTH_SHIELD_TEST_HOOK__(ctrl) {
      hookedController = ctrl;
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  sandbox.globalThis = sandbox;

  const context = vm.createContext(sandbox);
  vm.runInContext(engineCode, context);

  return {
    sandbox,
    context,
    controller: hookedController,
    elements,
    appendedNodes,
    eventListeners,
    makeElement,
    realOpenedUrls,
    realLocationRedirects,
    realAnchorClicks,
    realFormSubmits,
    realFetchCalls,
    fireDocEvent(type, target) {
      const evt = new MockEvent(type);
      evt.target = target;
      for (const fn of eventListeners.get(type) || []) {
        fn(evt);
      }
      return evt;
    },
  };
}

test("blocks streaming popunder window.open AND returns convincing FakeWindowProxy (no anti-adblock trigger)", () => {
  const env = createBrowserSandbox();

  // Streaming site tries to open a PopAds new tab on Play tap
  const win = env.sandbox.open("https://cdn.popads.net/click?zone=999", "_blank");
  assert.equal(env.realOpenedUrls.length, 0, "Real window.open must NOT be called");
  assert.ok(win && typeof win === "object", "Must return a convincing fake window instead of null");
  assert.equal(win.closed, false, "Fake window must report closed === false initially");

  // Popunder script mutates location & calls focus/blur/close
  win.location.href = "https://adsterra.com/offer";
  assert.equal(win.location.href, "https://adsterra.com/offer");
  assert.doesNotThrow(() => {
    win.focus();
    win.blur();
    win.postMessage("ping", "*");
    win.document.write("<script>1</script>");
    win.close();
  });
  assert.equal(win.closed, true, "Fake window should mark closed === true after close()");

  // Also blocks about:blank popunder shell
  const blankWin = env.sandbox.open("about:blank", "_blank");
  assert.equal(env.realOpenedUrls.length, 0, "about:blank popunder must be blocked");
  assert.equal(blankWin.closed, false);
});

test("cloaks hooked functions via Function.prototype.toString so anti-tamper checks see [native code]", () => {
  const env = createBrowserSandbox();
  assert.equal(
    env.sandbox.open.toString(),
    "function open() {\n    [native code]\n}"
  );
  assert.equal(
    env.sandbox.fetch.toString(),
    "function fetch() {\n    [native code]\n}"
  );
  assert.equal(
    env.sandbox.HTMLAnchorElement.prototype.click.toString(),
    "function click() {\n    [native code]\n}"
  );
  assert.equal(
    vm.runInContext("Function.prototype.toString.toString()", env.context),
    "function toString() {\n    [native code]\n}"
  );
});

test("blocks synthetic <a target='_blank'>.click(), dispatchEvent, and hidden <form target='_blank'> popunders", () => {
  const env = createBrowserSandbox();

  // 1. Programmatic detached anchor click
  const a1 = new env.sandbox.HTMLAnchorElement({
    href: "https://highcpmrevenuegate.com/redirect",
    target: "_blank",
    isConnected: false,
  });
  a1.click();
  assert.equal(env.realAnchorClicks.length, 0, "Synthetic popunder anchor.click() must be blocked");

  // 2. Programmatic dispatchEvent('click') on cross-origin new-tab anchor
  const a2 = Object.assign(new env.sandbox.EventTarget(), {
    tagName: "A",
    href: "https://exoclick.com/pop",
    target: "_blank",
    isConnected: false,
  });
  const dispatched = a2.dispatchEvent(new env.sandbox.Event("click"));
  assert.equal(dispatched, false, "Synthetic dispatchEvent click on ad anchor must be blocked");
  assert.equal(env.realAnchorClicks.length, 0);

  // 3. Hidden form target="_blank" redirect
  const form = new env.sandbox.HTMLFormElement({
    action: "https://hilltopads.net/popunder",
    target: "_blank",
  });
  form.submit();
  assert.equal(env.realFormSubmits.length, 0, "Hidden popunder form.submit() must be blocked");
});

test("neutralizes invisible click-trap overlays covering video player while keeping legitimate video controls", () => {
  const env = createBrowserSandbox({ hasVideo: true });

  // Inject an invisible transparent full-player overlay trap
  const trapOverlay = env.makeElement("DIV", {
    style: {
      position: "fixed",
      zIndex: 999999,
      opacity: 0,
      backgroundColor: "transparent",
      display: "block",
    },
    rect: { left: 0, top: 50, right: 390, bottom: 270, width: 390, height: 220 },
  });
  // Inject a legitimate visible video title/button bar
  const legitNav = env.makeElement("DIV", {
    textContent: "Episode 1 - HD 1080p",
    style: {
      position: "fixed",
      zIndex: 50,
      opacity: 1,
      backgroundColor: "rgb(15, 23, 42)",
      display: "block",
    },
    rect: { left: 0, top: 0, right: 390, bottom: 48, width: 390, height: 48 },
  });

  env.elements.push(trapOverlay, legitNav);
  env.controller.sweepVideoOverlays();

  assert.equal(trapOverlay.style.display, "none", "Invisible video click-trap must be hidden");
  assert.equal(trapOverlay.style.pointerEvents, "none", "Trap pointer-events must be disabled");
  assert.equal(legitNav.style.display, "block", "Legitimate site header must NOT be touched");
});

test("defuses Anti-AdBlock detectors: bait globals, BlockAdBlock, fetch/XHR bait probes, IMA VAST, and modal walls", async () => {
  const env = createBrowserSandbox();

  // 1. Bait globals
  assert.equal(env.sandbox.canRunAds, true);
  assert.equal(env.sandbox.isAdBlockActive, false);
  assert.equal(env.sandbox.adblockDetected, false);

  // 2. BlockAdBlock / FuckAdBlock check
  let detectedCalled = false;
  let notDetectedCalled = false;
  env.sandbox.blockAdBlock
    .onDetected(() => {
      detectedCalled = true;
    })
    .onNotDetected(() => {
      notDetectedCalled = true;
    })
    .check();
  assert.equal(detectedCalled, false, "onDetected callback must NEVER fire");
  assert.equal(notDetectedCalled, true, "onNotDetected callback must fire");

  // 3. Stealth fetch() bait probe returns HTTP 200 OK instead of failing
  const res = await env.sandbox.fetch("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js");
  assert.equal(res.status, 200, "Bait fetch must resolve 200 OK");
  assert.equal(env.realFetchCalls.length, 0, "Bait fetch must be satisfied locally without network failure");
  const body = await res.text();
  assert.ok(body.includes("canRunAds = true"));

  // 4. Stealth XMLHttpRequest bait probe returns HTTP 200 OK
  await new Promise((resolve, reject) => {
    const xhr = new env.sandbox.XMLHttpRequest();
    xhr.onload = () => {
      try {
        assert.equal(xhr.status, 200);
        assert.equal(xhr.readyState, 4);
        resolve();
      } catch (err) {
        reject(err);
      }
    };
    xhr.open("GET", "/ads.js");
    xhr.send();
  });

  // 5. Google IMA SDK stub resumes video immediately without pre-roll ad
  await new Promise((resolve, reject) => {
    const ima = env.sandbox.google.ima;
    const loader = new ima.AdsLoader();
    loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (evt) => {
      const mgr = evt.getAdsManager();
      mgr.addEventListener(ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, () => {
        resolve();
      });
      mgr.start();
    });
    loader.requestAds();
    setTimeout(() => reject(new Error("IMA stub did not resume video content")), 500);
  });

  // 6. Anti-AdBlock wall modal removal + scroll restore
  env.sandbox.document.body.style.overflow = "hidden";
  const antiWall = env.makeElement("DIV", {
    textContent: "AdBlocker Detected! Please disable your AdBlocker to watch this video.",
    style: {
      position: "fixed",
      zIndex: 99999,
      opacity: 1,
      backgroundColor: "rgb(0, 0, 0)",
      display: "block",
    },
  });
  env.elements.push(antiWall);
  env.controller.sweepAntiAdBlockModals();
  assert.equal(antiWall.style.display, "none", "Anti-adblock modal must be dismissed");
  assert.equal(env.sandbox.document.body.style.overflow, "auto", "Body scroll lock must be restored");
});

test("allows legitimate same-site navigation, OAuth login popups, and respects Master OFF / Whitelist", () => {
  const env = createBrowserSandbox({ href: "https://streamhub.example/watch/123", hasVideo: true });

  // Same-site window.open allowed
  env.sandbox.open("https://streamhub.example/episode/2", "_blank");
  assert.equal(env.realOpenedUrls.length, 1, "Same-site navigation should be allowed");

  // Legitimate OAuth popup allowed
  env.sandbox.open("https://accounts.google.com/o/oauth2/auth", "_blank");
  assert.equal(env.realOpenedUrls.length, 2, "OAuth popup should be allowed");

  // Master toggle OFF disables blocking immediately
  env.controller.applyConfig({ isMasterEnabled: false });
  env.sandbox.open("https://cdn.popads.net/test", "_blank");
  assert.equal(env.realOpenedUrls.length, 3, "When master switch is OFF, popups pass through");

  // Master ON + Site Whitelisted also pauses protection cleanly
  env.controller.applyConfig({ isMasterEnabled: true, siteWhitelisted: true });
  env.sandbox.open("https://cdn.popads.net/test2", "_blank");
  assert.equal(env.realOpenedUrls.length, 4, "Whitelisted site pauses protection");
});

test("v2.0 blocks automatic same-tab redirects on Play: location.assign/replace, iframe.contentWindow.open, meta refresh, same-tab a.click(), and global hijack listeners", () => {
  const env = createBrowserSandbox({ href: "https://streamhub.example/watch/123", hasVideo: true });

  // 1. Automatic same-tab redirect via location.assign / location.replace to unknown rotating site
  env.sandbox.location.assign("https://promo-redirect.top/offer?clickid=8821");
  env.sandbox.location.replace("https://random-ad-landing.com/go");
  assert.equal(env.realLocationRedirects.length, 0, "Cross-origin location.assign/replace must be blocked on video pages");

  // Same-site location.assign still works!
  env.sandbox.location.assign("https://streamhub.example/watch/124");
  assert.equal(env.realLocationRedirects.length, 1, "Same-site navigation via location.assign must be allowed");

  // 2. Fresh iframe.contentWindow.open popunder bypass
  const iframe = new env.sandbox.HTMLIFrameElement();
  const fakeWin = iframe.contentWindow.open("https://rotating-pop.xyz/go", "_blank");
  assert.equal(env.realOpenedUrls.length, 0, "iframe.contentWindow.open popunder must be blocked");
  assert.equal(fakeWin.closed, false, "iframe.contentWindow.open must return convincing FakeWindowProxy");

  // 3. Same-tab synthetic <a>.click() (NO target="_blank") to cross-origin URL
  const sameTabLink = new env.sandbox.HTMLAnchorElement({
    href: "https://other-streaming-ad.site/redirect",
    target: "",
    isConnected: false,
  });
  sameTabLink.click();
  assert.equal(env.realAnchorClicks.length, 0, "Same-tab programmatic cross-origin a.click() must be blocked");

  // 4. Dynamic <meta http-equiv="refresh" content="0;url=https://evil-redirect.com">
  const node = new env.sandbox.Node();
  const metaRefresh = env.makeElement("META", {
    attrs: { "http-equiv": "refresh", content: "0;url=https://evil-redirect.com/offer" },
  });
  node.appendChild(metaRefresh);
  assert.equal(env.appendedNodes.length, 0, "Cross-origin <meta http-equiv='refresh'> injection must be blocked");

  // 5. Global popunder click hijacker attached via addEventListener
  const et = new env.sandbox.EventTarget();
  et.addEventListener("click", function () {
    window.location.href = "https://ad-redirect.com/click";
  });
  assert.equal((env.eventListeners.get("et:click") || []).length, 0, "Hostile redirect click listener must be defused");
});

test("v2.0 zero-detection stealth spoofing: dynamic <script> onload, <img> 1x1 GIF, VAST 3.0 XML, and anti-adblock timer defuser", async () => {
  const env = createBrowserSandbox();

  // 1. Dynamic ad/bait <script> neutralized on appendChild AND fires onload cleanly (never onerror!)
  const node = new env.sandbox.Node();
  let scriptLoaded = false;
  const baitScript = env.makeElement("SCRIPT", {
    src: "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
  });
  baitScript.onload = () => {
    scriptLoaded = true;
  };
  node.appendChild(baitScript);
  assert.equal(env.appendedNodes.length, 0, "Hostile ad script must NOT actually be appended/executed");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(scriptLoaded, true, "Bait script onload MUST fire so anti-adblock thinks it loaded cleanly");

  // 2. Bait <img> probe replaced with 1x1 transparent GIF data URI
  const img = new env.sandbox.HTMLImageElement();
  img.src = "https://doubleclick.net/pixel.gif";
  assert.ok(img.src.startsWith("data:image/gif;base64,"), "Ad probe image src must be replaced with 1x1 transparent GIF");

  // 3. VAST XML ad-tag fetch returns valid empty <VAST version="3.0"></VAST>
  const vastRes = await env.sandbox.fetch("https://ads.example.net/vast.xml");
  assert.equal(vastRes.status, 200);
  const vastBody = await vastRes.text();
  assert.ok(vastBody.includes('<VAST version="3.0"></VAST>'), "VAST probe must receive valid empty VAST 3.0 XML");

  // 4. Anti-adblock setTimeout wall trigger defused
  let wallRan = false;
  const timerId = env.sandbox.setTimeout(function showAdblockWall() {
    wallRan = true;
    return "Please disable your AdBlock";
  }, 5);
  assert.equal(timerId, 0, "Anti-adblock timer must be neutralized");
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(wallRan, false, "Defused anti-adblock timer callback must never execute");
});

test("v3.0 AdGuard abort-on-property-write traps neutralize inline popunder engines (_pop, atOptions, BetterJsPop)", () => {
  const env = createBrowserSandbox();

  // Inline PopAds / Adsterra / BetterJsPop scripts try to initialize their global config
  assert.throws(() => {
    vm.runInContext("window._pop = [['siteId', 12345]];", env.context);
  }, /aborted popunder/);

  assert.throws(() => {
    vm.runInContext("window.atOptions = { key: 'abc' };", env.context);
  }, /aborted popunder/);

  assert.throws(() => {
    vm.runInContext("window.BetterJsPop = { add() {} };", env.context);
  }, /aborted popunder/);

  // Popunder already-shown flag reports true so inline scripts skip firing
  assert.equal(vm.runInContext("window.puShown", env.context), true);
});

test("v3.1 dedicated 7-site streaming profile (simontokreal, xgemoy, bokeptoket, senang.top, vidara.to, vickuy.click, playmogo.com)", () => {
  const sites = [
    "https://simontokreal.com/watch/demo",
    "https://xgemoy.com/video/123",
    "https://bokeptoket.com/play/456",
    "https://senang.top/v/789",
    "https://vidara.to/e/abc123",
    "https://vickuy.click/e/xyz999",
    "https://playmogo.com/e/dood888",
  ];

  for (const siteUrl of sites) {
    const env = createBrowserSandbox({ href: siteUrl, hasVideo: false });

    // 1. Even WITHOUT a <video> tag on the top wrapper page, random unknown cross-origin popunder MUST be blocked
    const fakeWin = env.sandbox.open("https://random-unknown-sponsor.org/promo", "_blank");
    assert.equal(env.realOpenedUrls.length, 0, `${siteUrl}: window.open popunder must be blocked`);
    assert.equal(fakeWin.closed, false, `${siteUrl}: FakeWindowProxy must report closed === false`);

    // 2. Automatic same-tab redirect to unknown ad site MUST be blocked
    env.sandbox.location.assign("https://random-ad-landing.net/click");
    assert.equal(env.realLocationRedirects.length, 0, `${siteUrl}: cross-origin location.assign must be blocked`);

    // 3. DoodStream / playmogo / vidara popunder globals abort cleanly
    assert.throws(() => {
      vm.runInContext("window.DoodPop = { init() {} };", env.context);
    }, /aborted popunder/);
    assert.throws(() => {
      vm.runInContext("window.__aaZoneid = 99999;", env.context);
    }, /aborted popunder/);
    assert.equal(vm.runInContext("window.preventiva", env.context), true);
  }

  // 4. Legitimate handoff from portal (simontokreal.com) to embedded video host (playmogo.com / vidara.to) via same-tab location.assign is allowed
  const portalEnv = createBrowserSandbox({ href: "https://simontokreal.com/watch/1", hasVideo: false });
  portalEnv.sandbox.location.assign("https://playmogo.com/e/video123");
  assert.equal(portalEnv.realLocationRedirects.length, 1, "Portal -> known video host handoff must remain functional");
});

test("v3.2 eliminates stacked judol/slot banners and floating [X CLOSE] popups while keeping legitimate video cards intact", () => {
  const env = createBrowserSandbox({ href: "https://simontokreal.com/", hasVideo: false });

  // 1. Stacked wide horizontal gambling GIF banner (like KokoHoki / PentaSlot / Indo666 / Cina777 / Ratu89 / Barges88)
  const judolImg = env.makeElement("IMG", {
    src: "https://cdn-promo.example/banners/pentaslot-gacor.gif",
    rect: { left: 8, top: 120, right: 382, bottom: 185, width: 374, height: 65 },
  });
  const judolBannerLink = env.makeElement("A", {
    href: "https://pentaslot88.xyz/daftar",
    target: "_blank",
    children: [judolImg],
  });

  // 2. First-party redirected wide strip banner (no external domain, wide strip ratio > 2.7)
  const firstPartyStripImg = env.makeElement("IMG", {
    src: "https://simontokreal.com/wp-content/uploads/promo-wide.webp",
    rect: { left: 8, top: 190, right: 382, bottom: 250, width: 374, height: 60 },
  });
  const firstPartyStripLink = env.makeElement("A", {
    href: "https://simontokreal.com/go/ratu89",
    target: "_blank",
    children: [firstPartyStripImg],
  });

  // 3. Floating bottom-center [X CLOSE] slot popup (position: fixed, opaque, high z-index)
  const popupImg = env.makeElement("IMG", {
    src: "https://cdn-promo.example/slot-mahjong-wd.gif",
    rect: { left: 30, top: 520, right: 360, bottom: 680, width: 330, height: 160 },
  });
  const popupLink = env.makeElement("A", {
    href: "https://slotgacor777.top/register",
    target: "_blank",
    children: [popupImg],
  });
  const floatingClosePopup = env.makeElement("DIV", {
    textContent: "X CLOSE",
    children: [popupLink, popupImg],
    style: {
      position: "fixed",
      zIndex: 9999,
      opacity: 1,
      backgroundColor: "rgb(0, 0, 0)",
      display: "block",
    },
  });

  // 4. Legitimate 16:9 same-site video card thumbnail (MUST NOT be hidden!)
  const legitThumb = env.makeElement("IMG", {
    src: "https://simontokreal.com/uploads/thumb-video-1.jpg",
    rect: { left: 8, top: 400, right: 190, bottom: 502, width: 182, height: 102 },
  });
  const legitVideoCard = env.makeElement("A", {
    href: "https://simontokreal.com/watch/video-terbaru-1",
    textContent: "Video Terbaru HD 09:01",
    children: [legitThumb],
    style: { display: "block" },
  });

  env.elements.push(
    judolImg,
    judolBannerLink,
    firstPartyStripImg,
    firstPartyStripLink,
    popupImg,
    popupLink,
    floatingClosePopup,
    legitThumb,
    legitVideoCard
  );

  env.controller.sweepStreamingBannerAds();

  assert.equal(judolBannerLink.style.display, "none", "Cross-origin judol GIF banner must be hidden");
  assert.equal(firstPartyStripLink.style.display, "none", "First-party /go/ wide strip banner must be hidden");
  assert.equal(floatingClosePopup.style.display, "none", "Floating [X CLOSE] slot popup must be hidden");
  assert.equal(legitVideoCard.style.display, "block", "Legitimate same-site video card MUST remain visible");
  assert.notEqual(legitThumb.style.display, "none", "Legitimate 16:9 video thumbnail MUST remain visible");
});

test("v3.3 never breaks video playback: preserves player overlays, .click/.top embed iframes, bundled Play handlers, IMA ViewMode, VAST responseXML, and HLS streams", async () => {
  const env = createBrowserSandbox({ href: "https://simontokreal.com/watch/demo", hasVideo: true });

  // 1. Transparent JWPlayer / Video.js / Plyr click-to-play overlays (z-index >= 10, transparent bg) MUST NOT be hidden!
  const jwPlayOverlay = env.makeElement("DIV", {
    style: {
      position: "absolute",
      zIndex: 20,
      opacity: 1,
      backgroundColor: "transparent",
      display: "block",
    },
    rect: { left: 0, top: 50, right: 390, bottom: 270, width: 390, height: 220 },
  });
  jwPlayOverlay.className = "jw-display jw-reset";

  const svgPlayIcon = env.makeElement("SVG", {});
  const customPlayLayer = env.makeElement("DIV", {
    attrs: { role: "button" },
    children: [svgPlayIcon],
    style: {
      position: "absolute",
      zIndex: 100,
      opacity: 1,
      backgroundColor: "rgba(0, 0, 0, 0)",
      display: "block",
    },
    rect: { left: 0, top: 50, right: 390, bottom: 270, width: 390, height: 220 },
  });

  env.elements.push(jwPlayOverlay, customPlayLayer);
  env.controller.sweepVideoOverlays();
  assert.equal(jwPlayOverlay.style.display, "block", "JWPlayer transparent play overlay must NEVER be hidden");
  assert.equal(customPlayLayer.style.display, "block", "Role=button SVG play layer must NEVER be hidden");

  // 2. Dynamically injected video embed iframes on .click / .top / .xyz MUST NOT be dropped!
  const node = new env.sandbox.Node();
  const vickuyIframe = env.makeElement("IFRAME", {
    src: "https://vickuy.click/e/abc12345",
    attrs: { allowfullscreen: "true" },
  });
  vickuyIframe.hasAttribute = (k) => k === "allowfullscreen";
  const senangIframe = env.makeElement("IFRAME", {
    src: "https://senang.top/v/xyz98765",
  });
  const unknownMirrorIframe = env.makeElement("IFRAME", {
    src: "https://newmirror-cdn.xyz/embed/video99",
  });
  const adIframe = env.makeElement("IFRAME", {
    src: "https://syndication.exoclick.com/ads-iframe-display.php?idzone=123",
  });

  node.appendChild(vickuyIframe);
  node.appendChild(senangIframe);
  node.appendChild(unknownMirrorIframe);
  node.appendChild(adIframe);

  assert.equal(env.appendedNodes.length, 3, "All 3 video embed iframes must be allowed while ExoClick ad iframe is blocked");
  assert.ok(env.appendedNodes.includes(vickuyIframe));
  assert.ok(env.appendedNodes.includes(senangIframe));
  assert.ok(env.appendedNodes.includes(unknownMirrorIframe));
  assert.ok(!env.appendedNodes.includes(adIframe));

  // 3. Bundled Play button click listener that calls BOTH window.open() and video.play() MUST register!
  const et = new env.sandbox.EventTarget();
  let videoStarted = false;
  const bundledPlayHandler = function () {
    env.sandbox.open("https://cdn.popads.net/click?zone=1", "_blank");
    // video.play() simulation
    const video = { play() { videoStarted = true; } };
    video.play();
  };
  et.addEventListener("click", bundledPlayHandler);
  const registeredClickHandlers = env.eventListeners.get("et:click") || [];
  assert.equal(registeredClickHandlers.length, 1, "Bundled video Play click handler must NOT be dropped");
  registeredClickHandlers[0]();
  assert.equal(videoStarted, true, "video.play() inside bundled handler must execute");
  assert.equal(env.realOpenedUrls.length, 0, "window.open() popunder inside bundled handler must STILL be blocked");

  // 4. Google IMA stub must expose ViewMode.NORMAL/FULLSCREEN and safe getAd() without throwing
  const ima = env.sandbox.google.ima;
  assert.equal(ima.ViewMode.NORMAL, "normal");
  assert.equal(ima.ViewMode.FULLSCREEN, "fullscreen");
  await new Promise((resolve, reject) => {
    const loader = new ima.AdsLoader();
    loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (evt) => {
      const mgr = evt.getAdsManager();
      mgr.init(640, 360, ima.ViewMode.NORMAL);
      mgr.addEventListener(ima.AdEvent.Type.CONTENT_RESUME_REQUESTED, (adEvt) => {
        assert.equal(typeof adEvt.getAd().isLinear, "function");
        resolve();
      });
      mgr.start();
    });
    loader.requestAds();
    setTimeout(() => reject(new Error("IMA ViewMode init/start failed")), 500);
  });

  // 5. XMLHttpRequest VAST spoof provides getResponseHeader("content-type") and status 200
  await new Promise((resolve, reject) => {
    const xhr = new env.sandbox.XMLHttpRequest();
    xhr.onload = () => {
      try {
        assert.equal(xhr.status, 200);
        assert.ok(xhr.responseText.includes('<VAST version="3.0"></VAST>'));
        assert.ok(xhr.getResponseHeader("content-type").includes("application/xml"));
        resolve();
      } catch (err) {
        reject(err);
      }
    };
    xhr.open("GET", "https://ads.example.net/vast.xml");
    xhr.send();
  });

  // 6. Media stream URLs (.m3u8 / .mp4) are NEVER classified as ad/bait probes
  assert.equal(env.controller.isAdOrBaitScriptUrl("https://cdn.vidara.to/hls/ads/master.m3u8"), false);
  assert.equal(env.controller.isKnownPopunderOrAdUrl("https://edge1.mirror.xyz/stream/video.mp4"), false);

  // 7. sweepStreamingBannerAds NEVER hides containers wrapping <iframe> players or small loading .gif spinners
  const embedIframe = env.makeElement("IFRAME", { src: "https://vidara.to/e/demo123" });
  const stickyPlayerBox = env.makeElement("DIV", {
    textContent: "Close",
    children: [embedIframe],
    style: { position: "fixed", zIndex: 100, display: "block" },
  });
  stickyPlayerBox.querySelector = (sel) => (sel.includes("iframe") ? embedIframe : null);
  const tinySpinnerGif = env.makeElement("IMG", {
    src: "https://simontokreal.com/assets/loading.gif",
    rect: { left: 170, top: 140, right: 202, bottom: 172, width: 32, height: 32 },
    style: { display: "block" },
  });
  const mirrorCardImg = env.makeElement("IMG", {
    src: "https://streamwish.to/thumbs/vid1.jpg",
    rect: { left: 10, top: 300, right: 190, bottom: 400, width: 180, height: 100 },
  });
  const mirrorCardLink = env.makeElement("A", {
    href: "https://streamwish.to/e/abc123",
    textContent: "Server 2 HD",
    children: [mirrorCardImg],
    style: { display: "block" },
  });

  env.elements.push(embedIframe, stickyPlayerBox, tinySpinnerGif, mirrorCardImg, mirrorCardLink);
  env.controller.sweepStreamingBannerAds();
  assert.equal(stickyPlayerBox.style.display, "block", "Container wrapping an <iframe> player must NEVER be hidden");
  assert.equal(tinySpinnerGif.style.display, "block", "Small 32x32 loading spinner GIF must NEVER be hidden");
  assert.equal(mirrorCardLink.style.display, "block", "Link to legitimate video embed host (streamwish.to/e/...) must remain visible");

  // 8. Mirror-to-mirror location.replace inside embed host (playmogo.com -> vide0.net) is allowed
  const embedEnv = createBrowserSandbox({ href: "https://playmogo.com/e/dood888", hasVideo: false });
  embedEnv.sandbox.location.replace("https://vide0.net/e/dood888");
  assert.equal(embedEnv.realLocationRedirects.length, 1, "Embed mirror handoff to vide0.net must be allowed");
});
