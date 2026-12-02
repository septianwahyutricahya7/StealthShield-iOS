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
  const realAnchorClicks = [];
  const realFormSubmits = [];
  const realFetchCalls = [];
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
        return null;
      },
      closest(sel) {
        if (sel.includes("a") && this.tagName === "A") return this;
        if (sel.includes("video") && this.tagName === "VIDEO") return this;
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
    dispatchEvent(evt) {
      if (this.tagName === "A") {
        realAnchorClicks.push({ href: this.href, target: this.target, viaDispatch: true });
      }
      return true;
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
    EventTarget: MockEventTarget,
    XMLHttpRequest: MockXMLHttpRequest,
    innerWidth: 390,
    innerHeight: 844,
    location: new URL(href),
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
    makeElement,
    realOpenedUrls,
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
