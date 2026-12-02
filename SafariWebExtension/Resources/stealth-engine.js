/**
 * StealthShield MAIN-World Engine (v1.0.0)
 *
 * Runs synchronously at `document_start` in `world: "MAIN"` across all frames (including
 * cross-origin video player iframes) before any website script executes.
 *
 * Capabilities:
 *  1. Native Function Cloaking (`Function.prototype.toString` returns exact WebKit `[native code]`)
 *  2. Multi-Vector New-Tab / Popunder Blocker (`window.open`, synthetic `<a target="_blank">.click()`,
 *     `dispatchEvent`, hidden `<form target="_blank">`, capture-phase click/touch traps, `window.blur`)
 *  3. Convincing Fake `WindowProxy` returned on blocked popups so anti-adblock / streaming scripts
 *     never detect a blocked popup or refuse video playback
 *  4. Proactive Video Player Invisible Overlay Killer (removes transparent z-index click-traps over `<video>`)
 *  5. Stealth Anti-AdBlock Defuser (bait globals, BlockAdBlock/FuckAdBlock stubs, Google IMA/VAST
 *     resume stub, `fetch`/`XMLHttpRequest` bait probe 200 OK spoofing, bait `<script>` onerror
 *     suppression, and anti-adblock modal removal + scroll unlock)
 *
 * Zero global fingerprint on production pages.
 */
(function initStealthShield(global) {
  "use strict";

  // Private event channels shared only with content-bridge.js (ISOLATED world)
  const CONFIG_EVENT = "__ss_cfg_v1__";
  const REPORT_EVENT = "__ss_rep_v1__";

  // Prevent double initialization inside the same realm
  const INIT_SYMBOL = Symbol.for("stealthshield.initialized.v1");
  if (global[INIT_SYMBOL]) return;
  try {
    Object.defineProperty(global, INIT_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: false,
      writable: false,
    });
  } catch (_) {
    // Non-extensible global fallback
  }

  // Runtime configuration (active immediately at document_start to eliminate race conditions,
  // then dynamically updated by content-bridge.js with live iOS App Group settings)
  const state = {
    isMasterEnabled: true,
    blockPopunders: true,
    stealthAntiAdBlock: true,
    killInvisibleOverlays: true,
    siteWhitelisted: false,
    lastUserClickOnLegitLinkAt: 0,
    lastUserClickLinkHref: "",
    lastTouchOnVideoAt: 0,
    pendingCounts: { popunders: 0, overlays: 0, antiAdBlocks: 0 },
    reportTimer: null,
  };

  function isActive() {
    return state.isMasterEnabled && !state.siteWhitelisted;
  }

  // =========================================================================
  // 1. NATIVE FUNCTION CLOAKING (Anti-Tamper Stealth)
  // =========================================================================
  const cloakedFunctions = new WeakMap();
  const FnProto = (function () {}).constructor.prototype;
  const nativeFnToString = FnProto.toString;

  function cloakFunction(wrapper, nativeName) {
    const label = nativeName || "";
    cloakedFunctions.set(wrapper, `function ${label}() {\n    [native code]\n}`);
    return wrapper;
  }

  try {
    const cloakedToString = function toString() {
      if (cloakedFunctions.has(this)) {
        return cloakedFunctions.get(this);
      }
      return nativeFnToString.call(this);
    };
    cloakedFunctions.set(cloakedToString, "function toString() {\n    [native code]\n}");
    Object.defineProperty(FnProto, "toString", {
      value: cloakedToString,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  } catch (_) {
    // Some locked realms disallow overriding Function.prototype.toString
  }

  // =========================================================================
  // 2. REPORTING TO ISOLATED BRIDGE (Throttled, Zero Overhead)
  // =========================================================================
  function reportBlocked(kind) {
    if (kind === "popunder") state.pendingCounts.popunders += 1;
    else if (kind === "overlay") state.pendingCounts.overlays += 1;
    else if (kind === "antiAdBlock") state.pendingCounts.antiAdBlocks += 1;

    if (state.reportTimer) return;
    state.reportTimer = setTimeout(() => {
      state.reportTimer = null;
      const detail = { ...state.pendingCounts };
      state.pendingCounts.popunders = 0;
      state.pendingCounts.overlays = 0;
      state.pendingCounts.antiAdBlocks = 0;

      if (detail.popunders + detail.overlays + detail.antiAdBlocks === 0) return;
      try {
        if (typeof global.CustomEvent === "function" && typeof global.dispatchEvent === "function") {
          global.dispatchEvent(new global.CustomEvent(REPORT_EVENT, { detail }));
        }
      } catch (_) {}
    }, 350);
  }

  // =========================================================================
  // 3. DOMAIN & URL INTELLIGENCE
  // =========================================================================
  const POPUNDER_HOST_RE = /(?:^|\.)(?:popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|monetag\.com|alwingulla\.com|dolohen\.com|glizauvo\.net|highcpmgate\.com|highcpmrevenuegate\.com|highperformanceformat\.com|topcreativeformat\.com|profitabledisplaynetwork\.com|profitablegatecpm\.com|adsterra\.com|adsterratools\.com|exoclick\.com|exosrv\.com|exdynsrv\.com|realsrv\.com|magsrv\.com|juicyads\.com|hilltopads\.(?:net|com)|clickadu\.com|clickadilla\.com|clickaine\.com|trafficstars\.com|trafficjunky\.(?:net|com)|trafficfactory\.biz|tsyndicate\.(?:com|net)|adcash\.com|acscdn\.com|acint\.net|admaven\.com|galaksion\.com|richads\.com|rollerads\.com|evadav\.com|onclicka\.com|onclickalgo\.com|onclickmax\.com|onclickperformance\.com|pushground\.com|popmyads\.com|bidvertiser\.com|zeropark\.com|plugrush\.com|eroadvertising\.com|ero-advertising\.com|revenuehits\.com|adspyglass\.com|twinred\.com|pemsrv\.com|adtng\.com|adskeeper\.(?:com|co\.uk)|mgid\.com|crakrevenue\.com|crackrevenue\.com|oclasrv\.com|onclasrv\.com|o333o\.com|pophitz\.com|popunderjs\.com|popundertotal\.com|puhtml\.com|rtmark\.net|voluumtrk2?\.com|wpadmngr\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|outbrain\.com|taboola\.com|chaturbate\.com|stripchat\.com|bongacams\.com|livejasmin\.com|deloplen\.com|dexpredict\.com|clkmon\.com|clksite\.com|clkrev\.com)$/i;

  const POPUNDER_PATH_RE = /(?:\/popunder|\/popads|\/popcash|\/clickunder|\/adclick|\/adserver\/|\/go\/click|\/redirect\?.*(?:zoneid|clickid|subid|offer_id)|[?&](?:zoneid|popunder|clickid|ad_id|pubid|bannerid)=)/i;

  const BAIT_PROBE_URL_RE = /(?:pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js|googlesyndication\.com\/pagead\/show_ads\.js|securepubads\.g\.doubleclick\.net\/tag\/js\/gpt\.js|imasdk\.googleapis\.com\/js\/sdkloader\/ima3\.js|static\.ads-twitter\.com|\/(?:ads|adframe|adbanner|adscript|prebid|fuckadblock|blockadblock|adblock|advertising)\.js(?:[?#]|$)|getadmiral\.com|blockadblock\.com|fuckadblock\.com|addefend\.com|btloader\.com)/i;

  const LEGIT_AUTH_HOST_RE = /(?:^|\.)(?:accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|github\.com|facebook\.com|paypal\.com|checkout\.stripe\.com|auth0\.com|discord\.com)$/i;

  function parseUrlSafe(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
    try {
      const base = (global.location && global.location.href) || "https://localhost/";
      return new URL(rawUrl, base);
    } catch (_) {
      return null;
    }
  }

  function getBaseDomain(hostname) {
    const clean = (hostname || "").toLowerCase().replace(/^www\./, "");
    const parts = clean.split(".");
    if (parts.length <= 2) return clean;
    // Handle common two-part public suffixes (co.id, co.uk, com.br, etc.)
    const lastTwo = parts.slice(-2).join(".");
    if (/^(?:co|com|net|org|ac|gov)\.[a-z]{2}$/i.test(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  }

  function isSameSite(urlObj) {
    if (!urlObj || !global.location || !global.location.hostname) return false;
    return getBaseDomain(urlObj.hostname) === getBaseDomain(global.location.hostname);
  }

  function pageHasVideoPlayer() {
    try {
      const doc = global.document;
      if (!doc || !doc.querySelector) return false;
      if (doc.querySelector("video")) return true;
      if (
        doc.querySelector(
          ".jwplayer, .video-js, .plyr, .fluid_video_wrapper, .vjs-tech, [class*='player-container'], [id*='video-player'], [id*='videoPlayer']"
        )
      ) {
        return true;
      }
      // Inside a nested iframe that hosts an embedded player
      if (global.top !== global.self && doc.querySelector("video, canvas, [class*='play']")) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function isKnownPopunderOrAdUrl(rawUrl) {
    if (typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return true;
    if (/^(?:about:blank|javascript:|data:text\/html)/i.test(trimmed)) return true;

    const parsed = parseUrlSafe(trimmed);
    if (!parsed) return false;
    if (POPUNDER_HOST_RE.test(parsed.hostname)) return true;
    if (POPUNDER_PATH_RE.test(parsed.pathname + parsed.search)) return true;
    return false;
  }

  function shouldBlockPopupUrl(rawUrl, options = {}) {
    const { isSynthetic = false, fromVideoContext = false } = options;

    // 1. Always allow explicit OAuth / payment popups if user initiated
    const parsed = parseUrlSafe(rawUrl);
    if (parsed && LEGIT_AUTH_HOST_RE.test(parsed.hostname) && !isSynthetic) {
      return false;
    }

    // 2. Always block known popunder/ad/redirect URLs and blank popunder shells
    if (!rawUrl || isKnownPopunderOrAdUrl(rawUrl)) {
      return true;
    }

    if (!parsed) return true;

    const sameSite = isSameSite(parsed);

    // 3. Synthetic programmatic `<a target="_blank">.click()` or `window.open` to ANY third-party domain
    if (isSynthetic && !sameSite) {
      return true;
    }

    // 4. On streaming pages (page contains <video> or player) or recent touch on a video player:
    //    Block ALL cross-origin new-tab popups unless the user just clicked a genuine visible link
    //    matching that exact URL.
    const inVideoMode =
      fromVideoContext ||
      pageHasVideoPlayer() ||
      Date.now() - state.lastTouchOnVideoAt < 2500;

    if (inVideoMode && !sameSite) {
      const recentlyClickedSameLink =
        Date.now() - state.lastUserClickOnLegitLinkAt < 800 &&
        state.lastUserClickLinkHref === parsed.href;
      if (!recentlyClickedSameLink) {
        return true;
      }
    }

    // 5. Even on general sites, block cross-origin `window.open` with suspicious popup features
    //    (e.g. width=1,height=1 or noopener popunder redirects without a matching visible link click)
    if (!sameSite) {
      const recentlyClickedSameLink =
        Date.now() - state.lastUserClickOnLegitLinkAt < 800 &&
        state.lastUserClickLinkHref === parsed.href;
      if (!recentlyClickedSameLink && options.fromWindowOpen) {
        return true;
      }
    }

    return false;
  }

  // =========================================================================
  // 4. CONVINCING FAKE WINDOW PROXY (Defeats Popunder Detection)
  // =========================================================================
  function createFakeWindow(initialUrl) {
    let closed = false;
    let currentHref = typeof initialUrl === "string" && initialUrl ? initialUrl : "about:blank";
    const noop = () => {};

    const fakeLocation = {
      get href() {
        return currentHref;
      },
      set href(val) {
        currentHref = String(val);
      },
      assign(val) {
        currentHref = String(val);
      },
      replace(val) {
        currentHref = String(val);
      },
      reload: noop,
      toString() {
        return currentHref;
      },
    };

    const fakeDoc = {
      readyState: "complete",
      title: "",
      URL: currentHref,
      body: {
        appendChild: (node) => node,
        insertBefore: (node) => node,
        removeChild: (node) => node,
        style: {},
        innerHTML: "",
      },
      head: {
        appendChild: (node) => node,
      },
      documentElement: {
        style: {},
      },
      open() {
        return fakeDoc;
      },
      write: noop,
      writeln: noop,
      close: noop,
      createElement(tag) {
        return { tagName: String(tag || "div").toUpperCase(), style: {}, setAttribute: noop, appendChild: noop };
      },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
    };

    const target = {
      get closed() {
        return closed;
      },
      opener: global,
      location: fakeLocation,
      document: fakeDoc,
      name: "",
      innerWidth: 390,
      innerHeight: 844,
      outerWidth: 390,
      outerHeight: 844,
      screenX: 0,
      screenY: 0,
      focus: noop,
      blur: noop,
      close() {
        closed = true;
      },
      postMessage: noop,
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: () => true,
      resizeTo: noop,
      resizeBy: noop,
      moveTo: noop,
      moveBy: noop,
      scrollTo: noop,
      scrollBy: noop,
      stop: noop,
      print: noop,
      eval: noop,
      frames: [],
      length: 0,
    };

    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop === "window" || prop === "self" || prop === "top" || prop === "parent") {
          return proxy;
        }
        if (prop in obj) {
          return obj[prop];
        }
        return noop;
      },
      set(obj, prop, value) {
        if (prop === "location") {
          currentHref = String(value);
          return true;
        }
        obj[prop] = value;
        return true;
      },
    });

    return proxy;
  }

  // =========================================================================
  // 5. POPUNDER & NEW-TAB BLOCKING HOOKS
  // =========================================================================
  const nativeWindowOpen = typeof global.open === "function" ? global.open.bind(global) : null;

  if (nativeWindowOpen) {
    const stealthOpen = cloakFunction(function open(url, target, features) {
      if (isActive() && state.blockPopunders) {
        const urlStr = url === undefined || url === null ? "" : String(url);
        if (shouldBlockPopupUrl(urlStr, { fromWindowOpen: true })) {
          reportBlocked("popunder");
          return state.stealthAntiAdBlock ? createFakeWindow(urlStr) : null;
        }
      }
      return nativeWindowOpen(url, target, features);
    }, "open");

    try {
      Object.defineProperty(global, "open", {
        value: stealthOpen,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } catch (_) {
      global.open = stealthOpen;
    }
  }

  // Neutralize tab-under window.blur() tricks on streaming pages
  if (typeof global.blur === "function") {
    const nativeBlur = global.blur.bind(global);
    const stealthBlur = cloakFunction(function blur() {
      if (isActive() && state.blockPopunders && pageHasVideoPlayer()) {
        return;
      }
      return nativeBlur();
    }, "blur");
    try {
      Object.defineProperty(global, "blur", {
        value: stealthBlur,
        writable: true,
        configurable: true,
      });
    } catch (_) {}
  }

  // Hook HTMLAnchorElement.prototype.click (synthetic `<a target="_blank">.click()` popunders)
  if (global.HTMLAnchorElement && global.HTMLAnchorElement.prototype) {
    const nativeAnchorClick = global.HTMLAnchorElement.prototype.click;
    if (typeof nativeAnchorClick === "function") {
      const stealthAnchorClick = cloakFunction(function click() {
        if (isActive() && state.blockPopunders) {
          const href = this.href || this.getAttribute("href") || "";
          const targetAttr = (this.target || this.getAttribute("target") || "").toLowerCase();
          const opensNewTab = targetAttr === "_blank" || targetAttr === "_new" || targetAttr === "blank";
          const isDetached = !this.isConnected;

          if (
            (opensNewTab || isDetached) &&
            shouldBlockPopupUrl(href, { isSynthetic: true })
          ) {
            reportBlocked("popunder");
            return;
          }
        }
        return nativeAnchorClick.apply(this, arguments);
      }, "click");

      try {
        Object.defineProperty(global.HTMLAnchorElement.prototype, "click", {
          value: stealthAnchorClick,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // Hook EventTarget.prototype.dispatchEvent for synthetic MouseEvent('click') on `<a target="_blank">`
  if (global.EventTarget && global.EventTarget.prototype) {
    const nativeDispatch = global.EventTarget.prototype.dispatchEvent;
    if (typeof nativeDispatch === "function") {
      const stealthDispatch = cloakFunction(function dispatchEvent(evt) {
        if (
          isActive() &&
          state.blockPopunders &&
          evt &&
          (evt.type === "click" || evt.type === "auxclick") &&
          this &&
          this.tagName === "A"
        ) {
          const href = this.href || (this.getAttribute && this.getAttribute("href")) || "";
          const targetAttr = (this.target || (this.getAttribute && this.getAttribute("target")) || "").toLowerCase();
          if (
            (targetAttr === "_blank" || !this.isConnected) &&
            shouldBlockPopupUrl(href, { isSynthetic: true })
          ) {
            reportBlocked("popunder");
            return false;
          }
        }
        return nativeDispatch.apply(this, arguments);
      }, "dispatchEvent");

      try {
        Object.defineProperty(global.EventTarget.prototype, "dispatchEvent", {
          value: stealthDispatch,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // Hook HTMLFormElement.prototype.submit (hidden `<form target="_blank" action="adUrl">`)
  if (global.HTMLFormElement && global.HTMLFormElement.prototype) {
    const nativeSubmit = global.HTMLFormElement.prototype.submit;
    if (typeof nativeSubmit === "function") {
      const stealthSubmit = cloakFunction(function submit() {
        if (isActive() && state.blockPopunders) {
          const actionUrl = this.action || this.getAttribute("action") || "";
          const targetAttr = (this.target || this.getAttribute("target") || "").toLowerCase();
          if (targetAttr === "_blank" && shouldBlockPopupUrl(actionUrl, { isSynthetic: true })) {
            reportBlocked("popunder");
            return;
          }
        }
        return nativeSubmit.apply(this, arguments);
      }, "submit");

      try {
        Object.defineProperty(global.HTMLFormElement.prototype, "submit", {
          value: stealthSubmit,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // =========================================================================
  // 6. INVISIBLE OVERLAY CLICK-TRAP KILLER (For Video Streaming Players)
  // =========================================================================
  function isElementCoveringRect(overlayRect, targetRect) {
    if (!overlayRect || !targetRect) return false;
    if (overlayRect.width < 40 || overlayRect.height < 40) return false;
    if (targetRect.width < 40 || targetRect.height < 40) return false;

    const overlapX = Math.max(
      0,
      Math.min(overlayRect.right, targetRect.right) - Math.max(overlayRect.left, targetRect.left)
    );
    const overlapY = Math.max(
      0,
      Math.min(overlayRect.bottom, targetRect.bottom) - Math.max(overlayRect.top, targetRect.top)
    );
    const overlapArea = overlapX * overlapY;
    const targetArea = targetRect.width * targetRect.height;
    return targetArea > 0 && overlapArea / targetArea >= 0.45;
  }

  function hasMeaningfulInteractiveContent(el) {
    if (!el) return false;
    // Never remove actual video elements or genuine player control bars
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "VIDEO" || tag === "AUDIO" || tag === "BUTTON" || tag === "INPUT" || tag === "SELECT") {
      return true;
    }
    if (el.querySelector && el.querySelector("video, input, button, select, textarea, .vjs-control-bar, .jw-controlbar, .plyr__controls")) {
      return true;
    }
    const text = (el.textContent || "").trim();
    if (text.length >= 4 && !/^(?:ad|ads|close|skip|x)$/i.test(text)) {
      // Allow real visible navigation links with meaningful text unless they point to an ad network
      if (tag === "A") {
        const href = el.href || el.getAttribute("href") || "";
        if (isKnownPopunderOrAdUrl(href)) return false;
      }
      return true;
    }
    return false;
  }

  function isSuspiciousOverlayTrap(el, videoRects) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "HTML" || tag === "BODY" || tag === "HEAD" || tag === "VIDEO" || tag === "SCRIPT" || tag === "STYLE") {
      return false;
    }
    if (hasMeaningfulInteractiveContent(el)) return false;

    let style;
    try {
      style = global.getComputedStyle(el);
    } catch (_) {
      return false;
    }
    if (!style || style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") {
      return false;
    }

    const pos = style.position;
    if (pos !== "fixed" && pos !== "absolute") return false;

    const zIndex = parseInt(style.zIndex, 10);
    const isHighZ = !Number.isNaN(zIndex) && zIndex >= 10;

    // Check if element is an anchor pointing directly to an ad/third-party URL
    if (tag === "A") {
      const href = el.href || (el.getAttribute && el.getAttribute("href")) || "";
      if (isKnownPopunderOrAdUrl(href)) return true;
      const parsed = parseUrlSafe(href);
      if (parsed && !isSameSite(parsed) && isHighZ) return true;
    }

    const opacity = parseFloat(style.opacity);
    const bg = style.backgroundColor || "";
    const isTransparent =
      (!Number.isNaN(opacity) && opacity <= 0.15) ||
      bg === "transparent" ||
      bg === "rgba(0, 0, 0, 0)" ||
      /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0\d*)?\s*\)$/i.test(bg);

    if (!isTransparent || !isHighZ) return false;

    const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
    if (!rect || rect.width < 120 || rect.height < 80) return false;

    // Full-viewport invisible click hijacker
    const vw = global.innerWidth || 390;
    const vh = global.innerHeight || 844;
    if (rect.width >= vw * 0.8 && rect.height >= vh * 0.7 && zIndex >= 999) {
      return true;
    }

    // Transparent high-z overlay specifically sitting on top of a <video> or player iframe
    if (videoRects && videoRects.length > 0) {
      for (const vRect of videoRects) {
        if (isElementCoveringRect(rect, vRect)) {
          return true;
        }
      }
    }

    return false;
  }

  function neutralizeTrapElement(el) {
    try {
      el.style.setProperty("pointer-events", "none", "important");
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("visibility", "hidden", "important");
      el.setAttribute("data-ss-neutralized", "1");
      reportBlocked("overlay");
    } catch (_) {}
  }

  function sweepVideoOverlays() {
    if (!isActive() || !state.killInvisibleOverlays) return;
    const doc = global.document;
    if (!doc || !doc.body || !doc.querySelectorAll) return;

    const videoNodes = doc.querySelectorAll(
      "video, .jwplayer, .video-js, .plyr, .fluid_video_wrapper, iframe[allowfullscreen], iframe[src*='embed'], iframe[src*='player']"
    );
    const videoRects = [];
    for (const v of videoNodes) {
      try {
        const r = v.getBoundingClientRect();
        if (r && r.width >= 120 && r.height >= 80) {
          videoRects.push(r);
        }
      } catch (_) {}
    }

    const candidates = doc.querySelectorAll("a, div, span, section, ins");
    for (const el of candidates) {
      if (el.getAttribute && el.getAttribute("data-ss-neutralized") === "1") continue;
      if (isSuspiciousOverlayTrap(el, videoRects)) {
        neutralizeTrapElement(el);
      }
    }
  }

  // Capture-phase click/touch guardian: stops first-tap popunder links & click-traps instantly
  function installInteractionGuardian() {
    const doc = global.document;
    if (!doc || typeof doc.addEventListener !== "function") return;

    const onPointerOrTouch = (evt) => {
      if (!isActive()) return;
      const target = evt.target;
      if (!target || target.nodeType !== 1) return;

      // Track if user is interacting with a video player
      if (
        target.tagName === "VIDEO" ||
        (target.closest && target.closest("video, .jwplayer, .video-js, .plyr, .fluid_video_wrapper, [id*='player']"))
      ) {
        state.lastTouchOnVideoAt = Date.now();
      }

      // Check if user is tapping an invisible overlay trap right now
      if (state.killInvisibleOverlays) {
        const videos = doc.querySelectorAll ? doc.querySelectorAll("video") : [];
        const vRects = [];
        for (const v of videos) {
          try {
            vRects.push(v.getBoundingClientRect());
          } catch (_) {}
        }
        if (isSuspiciousOverlayTrap(target, vRects)) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          neutralizeTrapElement(target);
          return;
        }
      }

      // Record legitimate visible anchor clicks so genuine target="_blank" navigation still works
      const anchor = target.closest ? target.closest("a[href]") : target.tagName === "A" ? target : null;
      if (anchor) {
        const href = anchor.href || anchor.getAttribute("href") || "";
        if (href && !isKnownPopunderOrAdUrl(href) && hasMeaningfulInteractiveContent(anchor)) {
          const parsed = parseUrlSafe(href);
          if (parsed) {
            state.lastUserClickOnLegitLinkAt = Date.now();
            state.lastUserClickLinkHref = parsed.href;
          }
        }
      }
    };

    const onClickCapture = (evt) => {
      if (!isActive() || !state.blockPopunders) return;
      const target = evt.target;
      if (!target || target.nodeType !== 1) return;

      const anchor = target.closest ? target.closest("a") : target.tagName === "A" ? target : null;
      if (!anchor) return;

      const href = anchor.href || (anchor.getAttribute && anchor.getAttribute("href")) || "";
      const targetAttr = (anchor.target || (anchor.getAttribute && anchor.getAttribute("target")) || "").toLowerCase();
      const opensNewTab = targetAttr === "_blank" || targetAttr === "_new";

      if (isKnownPopunderOrAdUrl(href)) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        reportBlocked("popunder");
        return;
      }

      if (opensNewTab) {
        const parsed = parseUrlSafe(href);
        if (parsed && !isSameSite(parsed) && !hasMeaningfulInteractiveContent(anchor)) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          neutralizeTrapElement(anchor);
          reportBlocked("popunder");
        }
      }
    };

    doc.addEventListener("touchstart", onPointerOrTouch, true);
    doc.addEventListener("pointerdown", onPointerOrTouch, true);
    doc.addEventListener("mousedown", onPointerOrTouch, true);
    doc.addEventListener("click", onClickCapture, true);
    doc.addEventListener("auxclick", onClickCapture, true);
  }

  // =========================================================================
  // 7. STEALTH ANTI-ADBLOCK DEFUSER (Zero "Please Disable AdBlock" Walls)
  // =========================================================================
  function installAntiAdBlockDefuser() {
    // 7A. Bait globals commonly checked by streaming sites
    const safeGlobals = {
      canRunAds: true,
      canRunAdvertise: true,
      isAdBlockActive: false,
      adblock: false,
      adblockDetected: false,
      adBlockDetected: false,
      noAdblock: true,
      abp: false,
    };

    for (const [key, val] of Object.entries(safeGlobals)) {
      if (!(key in global)) {
        try {
          Object.defineProperty(global, key, {
            get: () => (isActive() && state.stealthAntiAdBlock ? val : undefined),
            set: () => {},
            configurable: true,
            enumerable: false,
          });
        } catch (_) {}
      }
    }

    // 7B. BlockAdBlock / FuckAdBlock / SniffAdBlock realistic fake detector
    function createFakeAdBlockDetector() {
      const detector = {
        _notDetectedCbs: [],
        check() {
          for (const cb of this._notDetectedCbs) {
            try {
              cb();
            } catch (_) {}
          }
          return false;
        },
        emitEvent() {
          return this;
        },
        clearEvent() {
          this._notDetectedCbs = [];
          return this;
        },
        on(detected, fn) {
          if (!detected && typeof fn === "function") {
            this._notDetectedCbs.push(fn);
            setTimeout(() => {
              try {
                fn();
              } catch (_) {}
            }, 10);
          }
          return this;
        },
        onDetected() {
          // Silently ignore detection callbacks!
          reportBlocked("antiAdBlock");
          return this;
        },
        onNotDetected(fn) {
          return this.on(false, fn);
        },
        setOption() {
          return this;
        },
      };
      return detector;
    }

    const fakeDetectorInstance = createFakeAdBlockDetector();
    const FakeDetectorClass = function FakeAdBlockDetector() {
      return createFakeAdBlockDetector();
    };

    for (const name of ["blockAdBlock", "fuckAdBlock", "sniffAdBlock", "adBlockDetector"]) {
      if (!(name in global)) {
        try {
          Object.defineProperty(global, name, {
            get: () => fakeDetectorInstance,
            set: () => {},
            configurable: true,
          });
        } catch (_) {}
      }
    }
    for (const ctorName of ["BlockAdBlock", "FuckAdBlock", "SniffAdBlock"]) {
      if (!(ctorName in global)) {
        try {
          Object.defineProperty(global, ctorName, {
            get: () => FakeDetectorClass,
            set: () => {},
            configurable: true,
          });
        } catch (_) {}
      }
    }

    // 7C. Google AdSense & GPT harmless stubs
    if (!global.adsbygoogle) {
      const adsbygoogle = [];
      adsbygoogle.loaded = true;
      adsbygoogle.push = function push() {
        return adsbygoogle.length;
      };
      try {
        global.adsbygoogle = adsbygoogle;
      } catch (_) {}
    }

    if (!global.googletag) {
      const noop = () => {};
      const slotStub = {
        addService: () => slotStub,
        setTargeting: () => slotStub,
        setCollapseEmptyDiv: () => slotStub,
        defineSizeMapping: () => slotStub,
      };
      const pubadsStub = {
        addEventListener: noop,
        enableSingleRequest: noop,
        collapseEmptyDivs: noop,
        setTargeting: () => pubadsStub,
        refresh: noop,
        clear: noop,
        getSlots: () => [],
      };
      global.googletag = {
        apiReady: true,
        pubadsReady: true,
        cmd: {
          push(fn) {
            if (typeof fn === "function") {
              try {
                fn();
              } catch (_) {}
            }
          },
        },
        pubads: () => pubadsStub,
        companionAds: () => ({ setRefreshUnfilledSlots: noop }),
        defineSlot: () => slotStub,
        defineOutOfPageSlot: () => slotStub,
        enableServices: noop,
        display: noop,
        destroySlots: noop,
      };
    }

    // 7D. Google IMA SDK VAST Stub (so video players skip pre-roll ads and play video immediately!)
    try {
      global.google = global.google || {};
      if (!global.google.ima) {
        const AdEventTypes = {
          ALL_ADS_COMPLETED: "allAdsCompleted",
          COMPLETE: "complete",
          CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
          CONTENT_RESUME_REQUESTED: "contentResumeRequested",
          LOADED: "loaded",
          STARTED: "started",
          SKIPPED: "skipped",
        };
        const AdsManagerLoadedEventTypes = {
          ADS_MANAGER_LOADED: "adsManagerLoaded",
        };
        const AdErrorEventTypes = {
          AD_ERROR: "adError",
        };

        class FakeAdsManager {
          constructor() {
            this._listeners = {};
          }
          addEventListener(type, cb) {
            (this._listeners[type] = this._listeners[type] || []).push(cb);
          }
          removeEventListener() {}
          init() {}
          resize() {}
          setVolume() {}
          getVolume() {
            return 1;
          }
          getCuePoints() {
            return [];
          }
          getRemainingTime() {
            return 0;
          }
          start() {
            this._emit(AdEventTypes.CONTENT_RESUME_REQUESTED);
            this._emit(AdEventTypes.ALL_ADS_COMPLETED);
          }
          stop() {}
          destroy() {}
          _emit(type) {
            for (const cb of this._listeners[type] || []) {
              try {
                cb({ type, getAd: () => null });
              } catch (_) {}
            }
          }
        }

        class FakeAdsLoader {
          constructor() {
            this._listeners = {};
          }
          addEventListener(type, cb) {
            (this._listeners[type] = this._listeners[type] || []).push(cb);
          }
          removeEventListener() {}
          contentComplete() {}
          destroy() {}
          getSettings() {
            return { setVpaidMode() {}, setLocale() {}, setPlayerType() {}, setPlayerVersion() {} };
          }
          requestAds() {
            reportBlocked("antiAdBlock");
            setTimeout(() => {
              const mgr = new FakeAdsManager();
              const cbs = this._listeners[AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED] || [];
              for (const cb of cbs) {
                try {
                  cb({
                    type: AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED,
                    getAdsManager: () => mgr,
                  });
                } catch (_) {}
              }
            }, 5);
          }
        }

        global.google.ima = {
          AdDisplayContainer: class {
            initialize() {}
            destroy() {}
          },
          AdsLoader: FakeAdsLoader,
          AdsRequest: class {},
          AdsRenderingSettings: class {},
          AdEvent: { Type: AdEventTypes },
          AdsManagerLoadedEvent: { Type: AdsManagerLoadedEventTypes },
          AdErrorEvent: { Type: AdErrorEventTypes },
          ImaSdkSettings: {
            VpaidMode: { DISABLED: 0, ENABLED: 1, INSECURE: 2 },
          },
          settings: {
            setVpaidMode() {},
            setLocale() {},
            setDisableCustomPlaybackForIOS10Plus() {},
          },
        };
      }
    } catch (_) {}

    // 7E. Stealth fetch() Bait Probe Spoofer (prevents `.catch(() => showAdblockWall())`)
    if (typeof global.fetch === "function") {
      const nativeFetch = global.fetch.bind(global);
      const stealthFetch = cloakFunction(function fetch(input, init) {
        if (isActive() && state.stealthAntiAdBlock) {
          const reqUrl = typeof input === "string" ? input : input && input.url ? input.url : "";
          if (reqUrl && BAIT_PROBE_URL_RE.test(reqUrl)) {
            reportBlocked("antiAdBlock");
            const body = "/* ok */ window.canRunAds = true;";
            if (typeof global.Response === "function") {
              return Promise.resolve(
                new global.Response(body, {
                  status: 200,
                  statusText: "OK",
                  headers: { "Content-Type": "application/javascript; charset=utf-8" },
                })
              );
            }
            return Promise.resolve({
              ok: true,
              status: 200,
              statusText: "OK",
              url: reqUrl,
              text: () => Promise.resolve(body),
              json: () => Promise.resolve({ ok: true }),
            });
          }
        }
        return nativeFetch(input, init);
      }, "fetch");

      try {
        Object.defineProperty(global, "fetch", {
          value: stealthFetch,
          writable: true,
          configurable: true,
        });
      } catch (_) {
        global.fetch = stealthFetch;
      }
    }

    // 7F. Stealth XMLHttpRequest Bait Probe Spoofer
    if (global.XMLHttpRequest && global.XMLHttpRequest.prototype) {
      const xhrProto = global.XMLHttpRequest.prototype;
      const nativeOpen = xhrProto.open;
      const nativeSend = xhrProto.send;
      const xhrMeta = new WeakMap();

      xhrProto.open = cloakFunction(function open(method, url) {
        xhrMeta.set(this, { url: typeof url === "string" ? url : String(url || "") });
        return nativeOpen.apply(this, arguments);
      }, "open");

      xhrProto.send = cloakFunction(function send() {
        const meta = xhrMeta.get(this);
        if (isActive() && state.stealthAntiAdBlock && meta && BAIT_PROBE_URL_RE.test(meta.url)) {
          reportBlocked("antiAdBlock");
          const xhr = this;
          setTimeout(() => {
            try {
              Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
              Object.defineProperty(xhr, "status", { value: 200, configurable: true });
              Object.defineProperty(xhr, "statusText", { value: "OK", configurable: true });
              Object.defineProperty(xhr, "responseText", {
                value: "/* ok */ window.canRunAds = true;",
                configurable: true,
              });
              Object.defineProperty(xhr, "response", {
                value: "/* ok */ window.canRunAds = true;",
                configurable: true,
              });
              if (typeof xhr.onreadystatechange === "function") xhr.onreadystatechange();
              if (typeof xhr.onload === "function") xhr.onload();
              if (typeof xhr.dispatchEvent === "function" && typeof global.Event === "function") {
                xhr.dispatchEvent(new global.Event("readystatechange"));
                xhr.dispatchEvent(new global.Event("load"));
                xhr.dispatchEvent(new global.Event("loadend"));
              }
            } catch (_) {}
          }, 5);
          return;
        }
        return nativeSend.apply(this, arguments);
      }, "send");
    }

    // 7G. Suppress `onerror` on bait `<script>` tags blocked by Content Blocker
    const doc = global.document;
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener(
        "error",
        (evt) => {
          if (!isActive() || !state.stealthAntiAdBlock) return;
          const target = evt.target;
          if (target && target.tagName === "SCRIPT") {
            const src = target.src || (target.getAttribute && target.getAttribute("src")) || "";
            if (src && BAIT_PROBE_URL_RE.test(src)) {
              evt.stopImmediatePropagation();
              evt.preventDefault();
              reportBlocked("antiAdBlock");
              try {
                if (typeof target.onload === "function") target.onload(new global.Event("load"));
                else if (typeof target.dispatchEvent === "function") {
                  target.dispatchEvent(new global.Event("load"));
                }
              } catch (_) {}
            }
          }
        },
        true
      );
    }
  }

  // =========================================================================
  // 8. ANTI-ADBLOCK WALL / MODAL DISMISSER (Fallback Safety Net)
  // =========================================================================
  const ANTI_ADBLOCK_TEXT_RE = /(?:please\s+disable\s+(?:your\s+)?ad\s*block|disable\s+ad\s*blocker|ad\s*blocker\s+detected|we\s+detected\s+(?:an\s+)?ad\s*block|turn\s+off\s+(?:your\s+)?ad\s*block|matikan\s+ad\s*block|nonaktifkan\s+ad\s*block|pemblokir\s+iklan\s+terdeteksi)/i;

  function sweepAntiAdBlockModals() {
    if (!isActive() || !state.stealthAntiAdBlock) return;
    const doc = global.document;
    if (!doc || !doc.body || !doc.querySelectorAll) return;

    const candidates = doc.querySelectorAll("div, section, aside, dialog");
    for (const el of candidates) {
      if (el.getAttribute && el.getAttribute("data-ss-modal-cleared") === "1") continue;

      let style;
      try {
        style = global.getComputedStyle(el);
      } catch (_) {
        continue;
      }
      if (!style || style.display === "none") continue;
      if (style.position !== "fixed" && style.position !== "absolute") continue;

      const zIndex = parseInt(style.zIndex, 10);
      if (Number.isNaN(zIndex) || zIndex < 100) continue;

      const text = (el.textContent || "").trim();
      if (text.length > 15 && text.length < 1200 && ANTI_ADBLOCK_TEXT_RE.test(text)) {
        // Ensure we don't hide an entire page root containing <video>
        if (el.querySelector && el.querySelector("video")) continue;

        el.style.setProperty("display", "none", "important");
        el.style.setProperty("visibility", "hidden", "important");
        el.setAttribute("data-ss-modal-cleared", "1");

        // Restore page scrollability if anti-adblock locked body overflow
        try {
          if (doc.body.style.overflow === "hidden") doc.body.style.overflow = "auto";
          if (doc.documentElement && doc.documentElement.style.overflow === "hidden") {
            doc.documentElement.style.overflow = "auto";
          }
        } catch (_) {}

        reportBlocked("antiAdBlock");
      }
    }
  }

  // =========================================================================
  // 9. THROTTLED DOM OBSERVER (Low Battery Impact on iPhone)
  // =========================================================================
  let sweepScheduled = false;
  function scheduleSweep() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    const run = () => {
      sweepScheduled = false;
      sweepVideoOverlays();
      sweepAntiAdBlockModals();
    };
    if (typeof global.requestAnimationFrame === "function") {
      global.requestAnimationFrame(run);
    } else {
      setTimeout(run, 50);
    }
  }

  function startDomObserver() {
    const doc = global.document;
    if (!doc) return;

    const attach = () => {
      scheduleSweep();
      if (typeof global.MutationObserver === "function" && doc.documentElement) {
        const observer = new global.MutationObserver((mutations) => {
          if (!isActive()) return;
          for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length > 0) {
              scheduleSweep();
              break;
            }
          }
        });
        observer.observe(doc.documentElement, { childList: true, subtree: true });
      }
    };

    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", attach, { once: true });
    } else {
      attach();
    }
  }

  // =========================================================================
  // 10. LIVE CONFIG SYNC FROM ISOLATED CONTENT-BRIDGE
  // =========================================================================
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (typeof cfg.isMasterEnabled === "boolean") state.isMasterEnabled = cfg.isMasterEnabled;
    if (typeof cfg.blockPopunders === "boolean") state.blockPopunders = cfg.blockPopunders;
    if (typeof cfg.stealthAntiAdBlock === "boolean") state.stealthAntiAdBlock = cfg.stealthAntiAdBlock;
    if (typeof cfg.killInvisibleOverlays === "boolean") state.killInvisibleOverlays = cfg.killInvisibleOverlays;
    if (typeof cfg.siteWhitelisted === "boolean") state.siteWhitelisted = cfg.siteWhitelisted;
    if (isActive()) {
      scheduleSweep();
    }
  }

  if (typeof global.addEventListener === "function") {
    global.addEventListener(CONFIG_EVENT, (evt) => {
      if (evt && evt.detail) {
        applyConfig(evt.detail);
      }
    });
  }

  // Activate all defenses immediately at document_start
  installAntiAdBlockDefuser();
  installInteractionGuardian();
  startDomObserver();

  // Optional test hook (strictly opt-in for Node.js automated test harness; never defined in Safari)
  if (typeof global.__STEALTH_SHIELD_TEST_HOOK__ === "function") {
    global.__STEALTH_SHIELD_TEST_HOOK__({
      state,
      applyConfig,
      shouldBlockPopupUrl,
      isKnownPopunderOrAdUrl,
      createFakeWindow,
      sweepVideoOverlays,
      sweepAntiAdBlockModals,
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
