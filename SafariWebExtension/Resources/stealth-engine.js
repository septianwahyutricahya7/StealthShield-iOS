/**
 * StealthShield MAIN-World Engine (v2.0.0 — Zero-Detection Stealth + Ironclad Redirect Shield)
 *
 * Runs synchronously at `document_start` in `world: "MAIN"` across ALL frames (including
 * cross-origin embedded video players) before any website script executes.
 *
 * v2.0 Upgrades:
 *  1. Zero-Detection Stealth Spoofing:
 *     - Intercepts dynamic `<script src="...">` for ad/popunder/anti-adblock networks before
 *       network/execution and fires synthetic `onload` (so `onerror` NEVER triggers).
 *     - Intercepts `<img>` / `new Image()` ad-detection probes and serves a 1x1 transparent GIF
 *       (`onload` fires, `naturalWidth === 1`, `onerror` NEVER fires).
 *     - Intercepts `fetch()` & `XMLHttpRequest` for ad probes AND VAST/VPAID video ad tags:
 *       returns HTTP 200 OK harmless JS or valid empty `<VAST version="3.0"></VAST>` XML so
 *       video players skip pre-roll ads and start streaming immediately with zero errors.
 *     - Spoofs bait globals, BlockAdBlock/FuckAdBlock, AdSense, GPT, and Google IMA SDK.
 *     - Defuses `setTimeout`/`setInterval` anti-adblock checks & hides anti-adblock modals.
 *     - Cloaks every wrapped function via `Function.prototype.toString` (`[native code]`).
 *  2. Ironclad Play-Button Redirect & New-Tab Shield:
 *     - Hooks `window.open` AND freshly created `iframe.contentWindow.open` -> returns convincing
 *       FakeWindowProxy (closed: false) so popunder scripts think the tab opened cleanly.
 *     - Hooks `Location.prototype.assign` & `Location.prototype.replace` to block automatic
 *       same-tab redirects when pressing Play on video players or inside embedded video iframes.
 *     - Blocks `<meta http-equiv="refresh">` redirect injections.
 *     - Blocks BOTH `target="_blank"` AND same-tab programmatic `<a>.click()`, `dispatchEvent`,
 *       and `<form>.submit()` / `requestSubmit()` to cross-origin URLs.
 *     - Defuses hostile redirect/popunder listeners attached via `addEventListener` on
 *       `window`/`document`/`body` or video wrappers.
 *     - `window`-level capture-phase touch/pointer/click guardian neutralizes cross-origin trap
 *       links & invisible click-trap overlays covering `<video>` on the very first tap.
 */
(function initStealthShield(global) {
  "use strict";

  const CONFIG_EVENT = "__ss_cfg_v1__";
  const REPORT_EVENT = "__ss_rep_v1__";
  const VIDEO_INTERACTION_EVENT = "__ss_vid_v1__";
  const PING_EVENT = "__ss_ping_v1__";
  const PONG_EVENT = "__ss_pong_v1__";
  const TRANSPARENT_GIF =
    "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const EMPTY_VAST_XML =
    '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"></VAST>';

  const INIT_SYMBOL = Symbol.for("stealthshield.initialized.v2");
  if (global[INIT_SYMBOL]) return;
  try {
    Object.defineProperty(global, INIT_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: false,
      writable: false,
    });
  } catch (_) {}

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

  const nativeSetTimeout =
    typeof global.setTimeout === "function" ? global.setTimeout.bind(global) : setTimeout;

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
  } catch (_) {}

  // =========================================================================
  // 2. REPORTING TO ISOLATED BRIDGE
  // =========================================================================
  function reportBlocked(kind) {
    if (kind === "popunder") state.pendingCounts.popunders += 1;
    else if (kind === "overlay") state.pendingCounts.overlays += 1;
    else if (kind === "antiAdBlock") state.pendingCounts.antiAdBlocks += 1;

    if (state.reportTimer) return;
    state.reportTimer = nativeSetTimeout(() => {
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
  // 3. DOMAIN, REDIRECT & AD-PROBE INTELLIGENCE
  // =========================================================================
  const POPUNDER_HOST_RE = /(?:^|\.)(?:popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|monetag\.com|alwingulla\.com|dolohen\.com|glizauvo\.net|highcpmgate\.com|highcpmrevenuegate\.com|highperformanceformat\.com|topcreativeformat\.com|profitabledisplaynetwork\.com|profitablegatecpm\.com|adsterra\.com|adsterratools\.com|exoclick\.com|exosrv\.com|exdynsrv\.com|realsrv\.com|magsrv\.com|juicyads\.com|hilltopads\.(?:net|com)|clickadu\.com|clickadilla\.com|clickaine\.com|trafficstars\.com|trafficjunky\.(?:net|com)|trafficfactory\.biz|tsyndicate\.(?:com|net)|adcash\.com|acscdn\.com|acint\.net|admaven\.com|galaksion\.com|richads\.com|rollerads\.com|evadav\.com|onclicka\.com|onclickalgo\.com|onclickmax\.com|onclickperformance\.com|pushground\.com|popmyads\.com|bidvertiser\.com|zeropark\.com|plugrush\.com|eroadvertising\.com|ero-advertising\.com|revenuehits\.com|adspyglass\.com|twinred\.com|pemsrv\.com|adtng\.com|adskeeper\.(?:com|co\.uk)|mgid\.com|crakrevenue\.com|crackrevenue\.com|oclasrv\.com|onclasrv\.com|o333o\.com|pophitz\.com|popunderjs\.com|popundertotal\.com|puhtml\.com|rtmark\.net|voluumtrk2?\.com|wpadmngr\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|outbrain\.com|taboola\.com|chaturbate\.com|stripchat\.com|bongacams\.com|livejasmin\.com|deloplen\.com|dexpredict\.com|clkmon\.com|clksite\.com|clkrev\.com|spotscenered\.info|xlivrdr\.com|xlirdr\.com|mndsrv\.com|betteradsystem\.com|brightonclick\.com|zpush\.biz)$/i;

  const POPUNDER_PATH_RE = /(?:\/popunder|\/popads|\/popcash|\/clickunder|\/adclick|\/adserver\/|\/go\/click|\/redirect\?.*(?:zoneid|clickid|subid|offer_id|aff_id)|[?&](?:zoneid|popunder|clickid|click_id|ad_id|pubid|bannerid|subid|aff_id|offer_id)=)/i;

  const SUSPICIOUS_REDIRECT_TLD_RE = /\.(?:top|xyz|cfd|sbs|click|icu|buzz|monster|cam|rest|bar|hair|quest|cyou|bond|skin)$/i;

  const AD_OR_BAIT_PROBE_RE = /(?:pagead2\.googlesyndication\.com|googlesyndication\.com\/pagead|doubleclick\.net|googleadservices\.com|adservice\.google\.com|imasdk\.googleapis\.com\/js\/sdkloader\/ima3|fundingchoicesmessages\.google\.com|static\.ads-twitter\.com|\/(?:ads|adframe|adbanner|adscript|adserver|advert|advertising|prebid|fuckadblock|blockadblock|adblock|popunder|popads|popcash|clickunder|pop|pu)\.js(?:[?#]|$)|getadmiral\.com|admiral\.com|blockadblock\.com|fuckadblock\.com|addefend\.com|blockthrough\.com|btloader\.com|detectadblock\.com|antiblock\.org|pagefair\.(?:com|net))/i;

  const VAST_XML_URL_RE = /(?:vast\.xml|\/vast\/|[?&](?:vast|vpaid|ad_tag|adtag)=|gampad\/ads|\/vpaid|spotxchange\.com|springserve\.com|lkqd\.net|fwmrm\.net|imasdk.*vast)/i;

  const LEGIT_AUTH_HOST_RE = /(?:^|\.)(?:accounts\.google\.com|appleid\.apple\.com|login\.microsoftonline\.com|github\.com|facebook\.com|paypal\.com|checkout\.stripe\.com|auth0\.com|discord\.com)$/i;

  // Dedicated high-priority streaming portals & embed video hosts (including DoodStream & Vidara mirrors)
  const STRICT_STREAMING_HOST_RE = /(?:^|\.)(?:simontokreal\.com|xgemoy\.com|bokeptoket\.com|senang\.top|vidara\.(?:to|so)|vidmatrixa\.com|vidchampions\.com|vidavaca\.cc|vindaz\.shop|xca\.cymru|vickuy\.click|playmogo\.com|dood\.(?:to|so|ws|la|pm|wf|re|yt|watch|sh|cx|li)|doodstream\.com|doodcdn\.io|d000d\.com|d0000d\.com|ds2play\.com|dooodster\.com|dsvplay\.com|myvidplay\.com|vide0\.net|doply\.net|poophd\.com)$/i;

  // Common legitimate third-party video embed hosts & media CDNs (never treat as popunder/ad iframes)
  const KNOWN_VIDEO_EMBED_HOST_RE = /(?:^|\.)(?:streamtape\.(?:com|to|net|xyz|site)|streamwish\.(?:com|to|site)|vidhide(?:pro|vip|pre)?\.(?:com|to)|earnvids\.(?:com|xyz)|filemoon\.(?:sx|to|in|wf)|lulustream\.com|luluvdo\.com|mixdrop\.(?:co|to|ag|ps|club)|voe\.sx|vidoza\.(?:net|co)|upstream\.to|mp4upload\.com|turbovid\.(?:eu|cc)|vidguard\.to|vembed\.net|abyss\.to|ok\.ru|vimeo\.com|vimeocdn\.com|youtube\.com|youtube-nocookie\.com|dailymotion\.com|cloudflarestream\.com|b-cdn\.net|bunnycdn\.com|jwplatform\.com|jwpcdn\.com|r2\.dev|vidcdn\.(?:pro|xyz|io))$/i;

  const VIDEO_EMBED_PATH_RE = /^\/(?:e|embed|v|d|f|play|watch|player|stream|hls|video)(?:\/|$)/i;
  const MEDIA_STREAM_URL_RE = /\.(?:m3u8|mp4|m4s|m4v|ts|mpd|webm|mkv|mov|aac|mp3|vtt|srt)(?:[?#]|$)/i;

  function isKnownVideoHostName(hostname) {
    if (!hostname) return false;
    return STRICT_STREAMING_HOST_RE.test(hostname) || KNOWN_VIDEO_EMBED_HOST_RE.test(hostname);
  }

  function isOnStrictStreamingHost() {
    try {
      const host = (global.location && global.location.hostname) || "";
      return STRICT_STREAMING_HOST_RE.test(host);
    } catch (_) {
      return false;
    }
  }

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

  function isEmbeddedFrame() {
    try {
      return global.self !== global.top;
    } catch (_) {
      return true;
    }
  }

  function pageHasVideoPlayer() {
    try {
      if (isOnStrictStreamingHost()) return true;
      const doc = global.document;
      if (!doc || !doc.querySelector) return false;
      if (doc.querySelector("video")) return true;
      if (
        doc.querySelector(
          ".jwplayer, .video-js, .plyr, .fluid_video_wrapper, .artplayer-app, .dplayer, .vjs-tech, [class*='player-container'], [id*='video-player'], [id*='videoPlayer'], [id*='player'], iframe[src*='vidara'], iframe[src*='playmogo'], iframe[src*='dood'], iframe[src*='vickuy'], iframe[src*='senang'], iframe[src*='/e/']"
        )
      ) {
        return true;
      }
      if (isEmbeddedFrame() && doc.querySelector("video, canvas, [class*='play'], [id*='play']")) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  function isInVideoContext() {
    return (
      isOnStrictStreamingHost() ||
      Date.now() - state.lastTouchOnVideoAt < 5000 ||
      pageHasVideoPlayer() ||
      isEmbeddedFrame()
    );
  }

  function isKnownPopunderOrAdUrl(rawUrl) {
    if (typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return true;
    if (MEDIA_STREAM_URL_RE.test(trimmed)) return false;
    if (/^(?:about:blank|javascript:|data:text\/html)/i.test(trimmed)) return true;

    const parsed = parseUrlSafe(trimmed);
    if (!parsed) return false;
    if (POPUNDER_HOST_RE.test(parsed.hostname)) return true;
    if (POPUNDER_PATH_RE.test(parsed.pathname + parsed.search)) return true;
    // Never misclassify known streaming portals, video embed hosts, or CDNs by TLD (e.g. .top, .click)
    if (isKnownVideoHostName(parsed.hostname)) return false;
    if (!isSameSite(parsed) && SUSPICIOUS_REDIRECT_TLD_RE.test(parsed.hostname) && isInVideoContext()) {
      return true;
    }
    return false;
  }

  function isAdOrBaitScriptUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
    // Never intercept actual HLS/MP4/DASH/subtitle media stream URLs
    if (MEDIA_STREAM_URL_RE.test(rawUrl)) return false;
    const parsed = parseUrlSafe(rawUrl);
    if (parsed && POPUNDER_HOST_RE.test(parsed.hostname)) return true;
    if (VAST_XML_URL_RE.test(rawUrl)) return true;
    if (AD_OR_BAIT_PROBE_RE.test(rawUrl)) {
      // On known video hosts, only intercept unambiguous bait/popunder filenames, never core player scripts
      if (parsed && isKnownVideoHostName(parsed.hostname)) {
        return /\/(?:fuckadblock|blockadblock|popunder|popads|popcash|clickunder|adblock)\.js(?:[?#]|$)/i.test(rawUrl);
      }
      return true;
    }
    return false;
  }

  function shouldBlockPopupOrRedirectUrl(rawUrl, options = {}) {
    const { isSynthetic = false, fromVideoContext = false, fromWindowOpen = false, fromLocationApi = false } = options;

    const parsed = parseUrlSafe(rawUrl);
    if (parsed && LEGIT_AUTH_HOST_RE.test(parsed.hostname) && !isSynthetic && !fromLocationApi) {
      return false;
    }

    if (!rawUrl || isKnownPopunderOrAdUrl(rawUrl)) {
      return true;
    }

    if (!parsed) return true;
    if (!/^https?:$/i.test(parsed.protocol)) {
      return fromWindowOpen || isSynthetic;
    }

    const sameSite = isSameSite(parsed);
    if (sameSite) return false;

    // 0. Strict Streaming Profile (simontokreal, xgemoy, bokeptoket, senang.top, vidara.to, vickuy.click, playmogo.com):
    //    - ALWAYS block 100% of window.open() popups (zero-tolerance `no-window-open-if`)
    //    - Allow legitimate same-tab mirror/embed handoffs (e.g. playmogo.com/e/123 -> vide0.net/e/123 or known video host)
    if (isOnStrictStreamingHost()) {
      if (fromWindowOpen || isSynthetic || fromLocationApi) {
        if (
          fromLocationApi &&
          (isKnownVideoHostName(parsed.hostname) || (isEmbeddedFrame() && VIDEO_EMBED_PATH_RE.test(parsed.pathname)))
        ) {
          return false;
        }
        return true;
      }
    }

    // 1. Any programmatic/synthetic navigation (`a.click()`, `form.submit()`) to a cross-origin URL
    if (isSynthetic) {
      return true;
    }

    const inVideo = fromVideoContext || isInVideoContext();

    // 2. Inside a video embed iframe OR right after tapping a video player:
    //    Block ALL automatic cross-origin popups AND same-tab redirects!
    if (inVideo) {
      const recentlyClickedSameLink =
        !fromLocationApi &&
        !isEmbeddedFrame() &&
        Date.now() - state.lastTouchOnVideoAt > 1500 &&
        Date.now() - state.lastUserClickOnLegitLinkAt < 700 &&
        state.lastUserClickLinkHref === parsed.href;
      if (!recentlyClickedSameLink) {
        return true;
      }
    }

    // 3. Even on general sites, block cross-origin window.open not tied to a visible link click
    if (fromWindowOpen) {
      const recentlyClickedSameLink =
        Date.now() - state.lastUserClickOnLegitLinkAt < 700 &&
        state.lastUserClickLinkHref === parsed.href;
      if (!recentlyClickedSameLink) {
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
      head: { appendChild: (node) => node },
      documentElement: { style: {} },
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
        if (prop in obj) return obj[prop];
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
  // 5. MULTI-VECTOR POPUNDER & AUTOMATIC REDIRECT BLOCKER
  // =========================================================================
  function patchWindowOpen(win) {
    if (!win || typeof win.open !== "function") return;
    if (cloakedFunctions.has(win.open)) return;

    const origOpen = win.open.bind(win);
    const stealthOpen = cloakFunction(function open(url, target, features) {
      if (isActive() && state.blockPopunders) {
        const urlStr = url === undefined || url === null ? "" : String(url);
        if (shouldBlockPopupOrRedirectUrl(urlStr, { fromWindowOpen: true })) {
          reportBlocked("popunder");
          return state.stealthAntiAdBlock ? createFakeWindow(urlStr) : null;
        }
      }
      return origOpen(url, target, features);
    }, "open");

    try {
      Object.defineProperty(win, "open", {
        value: stealthOpen,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    } catch (_) {
      try {
        win.open = stealthOpen;
      } catch (__) {}
    }
  }

  patchWindowOpen(global);

  // Also patch freshly created `iframe.contentWindow.open` (defeats iframe popunder bypass!)
  if (global.HTMLIFrameElement && global.HTMLIFrameElement.prototype) {
    const cwDesc = Object.getOwnPropertyDescriptor(global.HTMLIFrameElement.prototype, "contentWindow");
    if (cwDesc && typeof cwDesc.get === "function" && cwDesc.configurable) {
      const origGetCW = cwDesc.get;
      Object.defineProperty(global.HTMLIFrameElement.prototype, "contentWindow", {
        get: cloakFunction(function contentWindow() {
          const cw = origGetCW.call(this);
          try {
            if (cw && cw.open) patchWindowOpen(cw);
          } catch (_) {}
          return cw;
        }, "get contentWindow"),
        configurable: true,
        enumerable: cwDesc.enumerable,
      });
    }
  }

  // Hook Location.prototype.assign & Location.prototype.replace (blocks automatic same-tab redirects!)
  function hookLocationMethods() {
    const targets = [];
    if (global.Location && global.Location.prototype) targets.push(global.Location.prototype);
    if (global.location) targets.push(global.location);

    for (const target of targets) {
      for (const methodName of ["assign", "replace"]) {
        const orig = target[methodName];
        if (typeof orig !== "function" || cloakedFunctions.has(orig)) continue;
        const wrapped = cloakFunction(function (url) {
          if (isActive() && state.blockPopunders) {
            const urlStr = url === undefined || url === null ? "" : String(url);
            if (shouldBlockPopupOrRedirectUrl(urlStr, { fromLocationApi: true })) {
              reportBlocked("popunder");
              return;
            }
          }
          return orig.apply(this, arguments);
        }, methodName);
        try {
          Object.defineProperty(target, methodName, {
            value: wrapped,
            writable: true,
            configurable: true,
          });
        } catch (_) {}
      }
    }
  }
  hookLocationMethods();

  // Neutralize tab-under window.blur()
  if (typeof global.blur === "function") {
    const nativeBlur = global.blur.bind(global);
    const stealthBlur = cloakFunction(function blur() {
      if (isActive() && state.blockPopunders && isInVideoContext()) return;
      return nativeBlur();
    }, "blur");
    try {
      Object.defineProperty(global, "blur", { value: stealthBlur, writable: true, configurable: true });
    } catch (_) {}
  }

  // Hook HTMLAnchorElement.prototype.click (blocks BOTH target="_blank" AND same-tab synthetic clicks!)
  if (global.HTMLAnchorElement && global.HTMLAnchorElement.prototype) {
    const nativeAnchorClick = global.HTMLAnchorElement.prototype.click;
    if (typeof nativeAnchorClick === "function") {
      const stealthAnchorClick = cloakFunction(function click() {
        if (isActive() && state.blockPopunders) {
          const href = this.href || (this.getAttribute && this.getAttribute("href")) || "";
          if (shouldBlockPopupOrRedirectUrl(href, { isSynthetic: true })) {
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

  // Hook EventTarget.prototype.dispatchEvent (blocks synthetic MouseEvent('click') on cross-origin <a>)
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
          if (shouldBlockPopupOrRedirectUrl(href, { isSynthetic: true })) {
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

  // Hook HTMLFormElement.prototype.submit & requestSubmit (blocks hidden redirect forms)
  if (global.HTMLFormElement && global.HTMLFormElement.prototype) {
    for (const fnName of ["submit", "requestSubmit"]) {
      const orig = global.HTMLFormElement.prototype[fnName];
      if (typeof orig !== "function") continue;
      const wrapped = cloakFunction(function () {
        if (isActive() && state.blockPopunders) {
          const actionUrl = this.action || (this.getAttribute && this.getAttribute("action")) || "";
          const targetAttr = (this.target || (this.getAttribute && this.getAttribute("target")) || "").toLowerCase();
          if (
            (targetAttr === "_blank" || isInVideoContext()) &&
            shouldBlockPopupOrRedirectUrl(actionUrl, { isSynthetic: true })
          ) {
            reportBlocked("popunder");
            return;
          }
        }
        return orig.apply(this, arguments);
      }, fnName);
      try {
        Object.defineProperty(global.HTMLFormElement.prototype, fnName, {
          value: wrapped,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // Hook EventTarget.prototype.addEventListener to defuse standalone popunder / location.href hijackers
  // IMPORTANT: NEVER drop bundled video-player or UI-framework click handlers (e.g. a Play button
  // that calls both window.open() and video.play()). Our window.open / location / a.click hooks
  // neutralize the popunder call inside while letting video.play() execute cleanly on the first tap!
  const HOSTILE_REDIRECT_HANDLER_RE = /(?:window\.open\s*\(|(?:window|top|parent|self|document)\.location(?:\.href)?\s*=|location\.(?:replace|assign)\s*\(|popunder|clickunder|popads|adsterra|exoclick|createElement\s*\(\s*['"]a['"]\s*\)[\s\S]{0,200}\.click\s*\()/i;
  const PURE_POPUNDER_LISTENER_RE = /(?:popunder|clickunder|popads|adsterra|exoclick|monetag|propellerads|hilltopads|clickadu|juicyads)/i;
  const LEGIT_PLAYER_OR_APP_HANDLER_RE = /(?:login|signin|oauth|checkout|episode|\.play\s*\(|playVideo|startPlay|togglePlay|pause\s*\(|video\.|player\.|jwplayer|videojs|plyr|fluidPlayer|artplayer|dplayer|hls|m3u8|fullscreen|volume|muted|seek|currentTime|readyState|iframe|embed|source|controls|react|vue|dispatch|preventDefault)/i;
  const POINTER_EVENTS = new Set(["click", "auxclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend"]);

  if (global.EventTarget && global.EventTarget.prototype) {
    const nativeAddListener = global.EventTarget.prototype.addEventListener;
    if (typeof nativeAddListener === "function") {
      const stealthAddListener = cloakFunction(function addEventListener(type, listener, options) {
        if (
          isActive() &&
          state.blockPopunders &&
          typeof listener === "function" &&
          POINTER_EVENTS.has(String(type))
        ) {
          const isGlobalTarget =
            this === global ||
            this === global.document ||
            (global.document && (this === global.document.body || this === global.document.documentElement));

          if (isGlobalTarget || isInVideoContext()) {
            let src = "";
            try {
              src = nativeFnToString.call(listener);
            } catch (_) {}

            if (src && !LEGIT_PLAYER_OR_APP_HANDLER_RE.test(src)) {
              const isExplicitPopunder = src.length < 15000 && PURE_POPUNDER_LISTENER_RE.test(src);
              const isSmallPureRedirect = src.length < 1200 && HOSTILE_REDIRECT_HANDLER_RE.test(src);
              if (isExplicitPopunder || isSmallPureRedirect) {
                reportBlocked("popunder");
                return;
              }
            }
          }
        }
        return nativeAddListener.apply(this, arguments);
      }, "addEventListener");

      try {
        Object.defineProperty(global.EventTarget.prototype, "addEventListener", {
          value: stealthAddListener,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // =========================================================================
  // 6. STEALTH DOM INTERCEPTORS (<script> onload spoof, <meta refresh> block, <img> 1x1 GIF)
  // =========================================================================
  function neutralizeHostileNode(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = (node.tagName || "").toUpperCase();

    // 6A. Block injected <meta http-equiv="refresh" content="0;url=https://ad...">
    if (tag === "META" && state.blockPopunders) {
      const httpEquiv = (node.getAttribute && node.getAttribute("http-equiv")) || "";
      const content = (node.getAttribute && node.getAttribute("content")) || "";
      if (/^refresh$/i.test(httpEquiv.trim())) {
        const urlMatch = content.match(/url\s*=\s*['"]?([^'";\s]+)/i);
        if (urlMatch && shouldBlockPopupOrRedirectUrl(urlMatch[1], { isSynthetic: true })) {
          reportBlocked("popunder");
          return true;
        }
      }
    }

    // 6B. Neutralize ad/popunder/anti-adblock <script src="..."> AND fake onload!
    if (tag === "SCRIPT" && state.stealthAntiAdBlock) {
      const src = node.src || (node.getAttribute && node.getAttribute("src")) || "";
      if (src && isAdOrBaitScriptUrl(src)) {
        reportBlocked("antiAdBlock");
        nativeSetTimeout(() => {
          try {
            if (typeof node.onload === "function") {
              node.onload(typeof global.Event === "function" ? new global.Event("load") : { type: "load" });
            } else if (typeof node.dispatchEvent === "function" && typeof global.Event === "function") {
              node.dispatchEvent(new global.Event("load"));
            }
          } catch (_) {}
        }, 5);
        return true;
      }
    }

    // 6C. Neutralize newly inserted <iframe> ONLY when pointing to confirmed ad/popunder networks.
    //     NEVER drop legitimate video player iframes (even on .top/.click/.xyz mirrors)!
    if (tag === "IFRAME" && state.blockPopunders) {
      const src = node.src || (node.getAttribute && node.getAttribute("src")) || "";
      if (src && !/^about:blank$/i.test(src.trim())) {
        const parsed = parseUrlSafe(src);
        const isConfirmedAdIframe = Boolean(
          parsed &&
            (POPUNDER_HOST_RE.test(parsed.hostname) || POPUNDER_PATH_RE.test(parsed.pathname + parsed.search))
        );
        const allowAttr = ((node.getAttribute && node.getAttribute("allow")) || "").toLowerCase();
        const isVideoPlayerIframe = Boolean(
          (node.hasAttribute && (node.hasAttribute("allowfullscreen") || node.hasAttribute("webkitallowfullscreen"))) ||
            allowAttr.includes("autoplay") ||
            allowAttr.includes("fullscreen") ||
            (parsed && (isKnownVideoHostName(parsed.hostname) || VIDEO_EMBED_PATH_RE.test(parsed.pathname)))
        );
        if (isConfirmedAdIframe && !isVideoPlayerIframe) {
          reportBlocked("popunder");
          return true;
        }
      }
    }

    return false;
  }

  // Intercept Node.prototype.appendChild & insertBefore
  if (global.Node && global.Node.prototype) {
    for (const methodName of ["appendChild", "insertBefore"]) {
      const orig = global.Node.prototype[methodName];
      if (typeof orig !== "function") continue;
      const wrapped = cloakFunction(function (child) {
        if (isActive() && neutralizeHostileNode(child)) {
          return child;
        }
        const result = orig.apply(this, arguments);
        if (isActive() && child && child.tagName === "IFRAME") {
          try {
            if (child.contentWindow) patchWindowOpen(child.contentWindow);
          } catch (_) {}
        }
        return result;
      }, methodName);
      try {
        Object.defineProperty(global.Node.prototype, methodName, {
          value: wrapped,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // Intercept Element.prototype.append & prepend
  if (global.Element && global.Element.prototype) {
    for (const methodName of ["append", "prepend"]) {
      const orig = global.Element.prototype[methodName];
      if (typeof orig !== "function") continue;
      const wrapped = cloakFunction(function () {
        if (!isActive()) return orig.apply(this, arguments);
        const safeArgs = [];
        for (let i = 0; i < arguments.length; i++) {
          const arg = arguments[i];
          if (!neutralizeHostileNode(arg)) safeArgs.push(arg);
        }
        if (safeArgs.length === 0) return;
        return orig.apply(this, safeArgs);
      }, methodName);
      try {
        Object.defineProperty(global.Element.prototype, methodName, {
          value: wrapped,
          writable: true,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  // Intercept HTMLImageElement.prototype.src for ad-detection image probes -> serve 1x1 transparent GIF!
  if (global.HTMLImageElement && global.HTMLImageElement.prototype) {
    const imgSrcDesc = Object.getOwnPropertyDescriptor(global.HTMLImageElement.prototype, "src");
    if (imgSrcDesc && typeof imgSrcDesc.set === "function" && imgSrcDesc.configurable) {
      const origSetSrc = imgSrcDesc.set;
      Object.defineProperty(global.HTMLImageElement.prototype, "src", {
        get: imgSrcDesc.get,
        set: cloakFunction(function (val) {
          if (isActive() && state.stealthAntiAdBlock && typeof val === "string" && isAdOrBaitScriptUrl(val)) {
            reportBlocked("antiAdBlock");
            return origSetSrc.call(this, TRANSPARENT_GIF);
          }
          return origSetSrc.call(this, val);
        }, "set src"),
        configurable: true,
        enumerable: imgSrcDesc.enumerable,
      });
    }
  }

  // =========================================================================
  // 7. INVISIBLE OVERLAY CLICK-TRAP KILLER + VIDEO-ZONE TAP GUARDIAN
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
    return targetArea > 0 && overlapArea / targetArea >= 0.4;
  }

  const PLAYER_UI_TOKEN_RE = /(?:^|[\s_-])(?:jw|vjs|plyr|fluid|art|dplayer|xgplayer|clappr|shaka|hls|video|player|play|pause|control|controls|controlbar|poster|big-play|spinner|loader|loading|buffer|seek|progress|scrub|volume|mute|fullscreen|caption|subtitle|track|time|duration|quality|settings|menu|bar|icon|btn|button|mask|display|wrapper|container|stage|media)(?:$|[\s_-])/i;
  const EXPLICIT_AD_TOKEN_RE = /(?:^|[\s_-])(?:ad|ads|advert|adblock|pop|popunder|clickunder|banner|sponsor|exo|exoclick|juicy|adsterra|trap|hijack|iklan|judol|slot)(?:$|[\s_-])/i;

  function isPlayerUiElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (
      tag === "VIDEO" ||
      tag === "AUDIO" ||
      tag === "IFRAME" ||
      tag === "CANVAS" ||
      tag === "SVG" ||
      tag === "PATH" ||
      tag === "BUTTON" ||
      tag === "INPUT" ||
      tag === "SELECT" ||
      tag === "TEXTAREA"
    ) {
      return true;
    }

    const role = ((el.getAttribute && el.getAttribute("role")) || "").toLowerCase();
    if (role === "button" || role === "slider" || role === "progressbar" || role === "toolbar" || role === "menuitem") {
      return true;
    }

    const cls = typeof el.className === "string" ? el.className : "";
    const id = el.id || "";
    const meta = `${cls} ${id}`.trim();
    if (meta && PLAYER_UI_TOKEN_RE.test(meta) && !EXPLICIT_AD_TOKEN_RE.test(meta)) {
      return true;
    }

    if (
      el.querySelector &&
      el.querySelector(
        "video, audio, iframe, canvas, svg, button, input, select, textarea, [role='button'], [role='slider'], .vjs-control-bar, .vjs-big-play-button, .vjs-poster, .jw-controlbar, .jw-display, .plyr__controls, .plyr__poster, .fluid_initial_play, .art-mask"
      )
    ) {
      return true;
    }

    return false;
  }

  function hasMeaningfulInteractiveContent(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (tag === "A") {
      const href = el.href || (el.getAttribute && el.getAttribute("href")) || "";
      if (isKnownPopunderOrAdUrl(href)) return false;
      const text = (el.textContent || "").trim();
      if (text.length >= 4 && !/^(?:ad|ads|close|skip|play|watch|hd|x)$/i.test(text)) {
        return true;
      }
      return false;
    }

    if (isPlayerUiElement(el)) return true;

    const text = (el.textContent || "").trim();
    if (text.length >= 4 && !/^(?:ad|ads|close|skip|play|watch|hd|x)$/i.test(text)) {
      return true;
    }
    return false;
  }

  function getVideoRects() {
    const doc = global.document;
    if (!doc || !doc.querySelectorAll) return [];
    const videoNodes = doc.querySelectorAll(
      "video, .jwplayer, .video-js, .plyr, .fluid_video_wrapper, .artplayer-app, .dplayer, iframe[allowfullscreen], iframe[src*='embed'], iframe[src*='player'], iframe[src*='vidara'], iframe[src*='playmogo'], iframe[src*='dood'], iframe[src*='vickuy'], iframe[src*='senang'], iframe[src*='/e/'], iframe"
    );
    const rects = [];
    for (const v of videoNodes) {
      try {
        const r = v.getBoundingClientRect();
        // Match any <video> / player or large embedded iframe (>= 220x140)
        const minW = v.tagName === "IFRAME" ? 220 : 100;
        const minH = v.tagName === "IFRAME" ? 140 : 70;
        if (r && r.width >= minW && r.height >= minH) rects.push(r);
      } catch (_) {}
    }
    return rects;
  }

  function isSuspiciousOverlayTrap(el, videoRects) {
    if (!el || el.nodeType !== 1) return false;
    const tag = (el.tagName || "").toUpperCase();
    if (
      tag === "HTML" ||
      tag === "BODY" ||
      tag === "HEAD" ||
      tag === "VIDEO" ||
      tag === "AUDIO" ||
      tag === "IFRAME" ||
      tag === "CANVAS" ||
      tag === "SVG" ||
      tag === "BUTTON" ||
      tag === "SCRIPT" ||
      tag === "STYLE"
    ) {
      return false;
    }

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

    // Cross-origin <a> positioned over a video player is ALWAYS a click-trap
    // (unless it is a visible labeled server/mirror link to a known video host)!
    if (tag === "A") {
      const href = el.href || (el.getAttribute && el.getAttribute("href")) || "";
      if (isKnownPopunderOrAdUrl(href)) return true;
      const parsed = parseUrlSafe(href);
      if (parsed && !isSameSite(parsed)) {
        if (isKnownVideoHostName(parsed.hostname) && hasMeaningfulInteractiveContent(el)) {
          return false;
        }
        if (isHighZ) return true;
        const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
        if (rect && videoRects && videoRects.some((vr) => isElementCoveringRect(rect, vr))) {
          return true;
        }
      }
    }

    // NEVER hide real HTML5 video player UI layers (play buttons, posters, tap-to-play overlays, controls)
    if (hasMeaningfulInteractiveContent(el)) return false;

    const opacity = parseFloat(style.opacity);
    const bg = style.backgroundColor || "";
    const isZeroOpacity = !Number.isNaN(opacity) && opacity <= 0.05;
    const isTransparent =
      (!Number.isNaN(opacity) && opacity <= 0.15) ||
      bg === "transparent" ||
      bg === "rgba(0, 0, 0, 0)" ||
      /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0\d*)?\s*\)$/i.test(bg);

    if (!isTransparent || !isHighZ) return false;

    // Non-<a> overlays inside a legitimate player wrapper (e.g. JWPlayer/Video.js/Plyr/ArtPlayer)
    // are often transparent tap-to-play or gesture layers — ONLY nuke them if completely empty
    // AND high-z (>= 50) AND zero-opacity (or explicit ad/popunder class)!
    const insideKnownPlayer = Boolean(
      el.closest &&
        el.closest(".jwplayer, .video-js, .plyr, .fluid_video_wrapper, .artplayer-app, .dplayer")
    );
    const childCount = el.children ? el.children.length : el._children ? el._children.length : 0;
    const text = (el.textContent || "").trim();
    const clsId = `${typeof el.className === "string" ? el.className : ""} ${el.id || ""}`;
    const hasExplicitAdClass = EXPLICIT_AD_TOKEN_RE.test(clsId);

    if (insideKnownPlayer && !hasExplicitAdClass) {
      if (childCount > 0 || text.length > 0 || !isZeroOpacity || zIndex < 50) {
        return false;
      }
    }

    // For general non-<a> transparent overlays over video, require either high z-index (>= 50),
    // zero opacity on an empty element, or explicit ad class so normal z-index: 10..40 player layers stay intact!
    if (!hasExplicitAdClass && zIndex < 50 && !(isZeroOpacity && childCount === 0 && text.length === 0)) {
      return false;
    }

    const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
    if (!rect || rect.width < 100 || rect.height < 70) return false;

    const vw = global.innerWidth || 390;
    const vh = global.innerHeight || 844;
    if (rect.width >= vw * 0.75 && rect.height >= vh * 0.65 && zIndex >= 500) {
      return true;
    }

    if (videoRects && videoRects.some((vr) => isElementCoveringRect(rect, vr))) {
      return true;
    }

    return false;
  }

  function neutralizeTrapElement(el) {
    try {
      el.style.setProperty("pointer-events", "none", "important");
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("visibility", "hidden", "important");
      reportBlocked("overlay");
    } catch (_) {}
  }

  function sweepVideoOverlays() {
    if (!isActive() || !state.killInvisibleOverlays) return;
    const doc = global.document;
    if (!doc || !doc.body || !doc.querySelectorAll) return;

    const videoRects = getVideoRects();
    const candidates = doc.querySelectorAll("a, div, span, section, ins");
    for (const el of candidates) {
      if (isSuspiciousOverlayTrap(el, videoRects)) {
        neutralizeTrapElement(el);
      }
    }
  }

  function isTargetInsideVideoZone(target) {
    if (!target || target.nodeType !== 1) return false;
    if (isEmbeddedFrame()) return true;
    if (target.tagName === "VIDEO") return true;
    if (
      target.closest &&
      target.closest(
        "video, .jwplayer, .video-js, .plyr, .fluid_video_wrapper, .artplayer-app, .dplayer, [id*='player'], [class*='player']"
      )
    ) {
      return true;
    }
    try {
      const r = target.getBoundingClientRect();
      if (r) {
        const videoRects = getVideoRects();
        if (videoRects.some((vr) => isElementCoveringRect(r, vr))) return true;
      }
    } catch (_) {}
    return false;
  }

  function installInteractionGuardian() {
    // Use `window` in capture phase so we run BEFORE `document` / `body` popunder listeners!
    const host = typeof global.addEventListener === "function" ? global : global.document;
    if (!host || typeof host.addEventListener !== "function") return;

    const onPointerOrTouch = (evt) => {
      if (!isActive()) return;
      const target = evt.target;
      if (!target || target.nodeType !== 1) return;

      const inVideoZone = isTargetInsideVideoZone(target);
      if (inVideoZone) {
        state.lastTouchOnVideoAt = Date.now();
        try {
          if (typeof global.CustomEvent === "function" && typeof global.dispatchEvent === "function") {
            global.dispatchEvent(new global.CustomEvent(VIDEO_INTERACTION_EVENT));
          }
        } catch (_) {}
      }

      if (state.killInvisibleOverlays) {
        const vRects = getVideoRects();
        if (isSuspiciousOverlayTrap(target, vRects)) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          neutralizeTrapElement(target);
          return;
        }
      }

      const anchor = target.closest ? target.closest("a[href]") : target.tagName === "A" ? target : null;
      if (anchor) {
        const href = anchor.href || (anchor.getAttribute && anchor.getAttribute("href")) || "";
        const parsed = parseUrlSafe(href);
        const isLegitVideoMirrorLink = Boolean(
          parsed &&
            !isKnownPopunderOrAdUrl(href) &&
            isKnownVideoHostName(parsed.hostname) &&
            hasMeaningfulInteractiveContent(anchor)
        );

        // If user tapped a cross-origin <a> sitting inside/over a video player -> nuke it immediately
        // UNLESS it is a legitimate labeled server/mirror link to a known video host!
        if (state.blockPopunders && parsed && !isSameSite(parsed) && inVideoZone && !isLegitVideoMirrorLink) {
          evt.preventDefault();
          evt.stopImmediatePropagation();
          neutralizeTrapElement(anchor);
          reportBlocked("popunder");
          return;
        }

        if (href && !isKnownPopunderOrAdUrl(href) && hasMeaningfulInteractiveContent(anchor) && (!inVideoZone || isLegitVideoMirrorLink)) {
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
      const parsed = parseUrlSafe(href);
      const inVideoZone = isTargetInsideVideoZone(target) || isTargetInsideVideoZone(anchor);

      if (isKnownPopunderOrAdUrl(href)) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        neutralizeTrapElement(anchor);
        reportBlocked("popunder");
        return;
      }

      const isLegitVideoMirrorLink = Boolean(
        parsed &&
          isKnownVideoHostName(parsed.hostname) &&
          hasMeaningfulInteractiveContent(anchor)
      );

      // Block ANY cross-origin link click inside a video player / embed iframe (except labeled video mirror links!)
      if (
        parsed &&
        !isSameSite(parsed) &&
        !isLegitVideoMirrorLink &&
        (inVideoZone || (opensNewTab && !hasMeaningfulInteractiveContent(anchor)))
      ) {
        evt.preventDefault();
        evt.stopImmediatePropagation();
        neutralizeTrapElement(anchor);
        reportBlocked("popunder");
      }
    };

    // Use native addEventListener directly so our own guard is never filtered
    const addNative =
      (global.EventTarget && global.EventTarget.prototype && global.EventTarget.prototype.addEventListener) ||
      host.addEventListener;
    // Register on both window & document capture where applicable
    host.addEventListener("touchstart", onPointerOrTouch, true);
    host.addEventListener("touchend", onPointerOrTouch, true);
    host.addEventListener("pointerdown", onPointerOrTouch, true);
    host.addEventListener("pointerup", onPointerOrTouch, true);
    host.addEventListener("mousedown", onPointerOrTouch, true);
    host.addEventListener("click", onClickCapture, true);
    host.addEventListener("auxclick", onClickCapture, true);
    void addNative;
  }

  // =========================================================================
  // 8. STEALTH ANTI-ADBLOCK DEFUSER (Zero Detection + VAST/IMA Bypass)
  // =========================================================================
  function installAntiAdBlockDefuser() {
    // 8A. Bait globals
    const safeGlobals = {
      canRunAds: true,
      canRunAdvertise: true,
      isAdBlockActive: false,
      adblock: false,
      adblockDetected: false,
      adBlockDetected: false,
      noAdblock: true,
      abp: false,
      _adblock: false,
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

    // 8B. BlockAdBlock / FuckAdBlock / SniffAdBlock realistic fake detector
    function createFakeAdBlockDetector() {
      return {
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
            nativeSetTimeout(() => {
              try {
                fn();
              } catch (_) {}
            }, 10);
          }
          return this;
        },
        onDetected() {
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

    // 8C. Google AdSense & GPT stubs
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

    // 8D. Google IMA SDK VAST Stub (full AdGuard-parity API so players never throw on ViewMode/AdError/getAd)
    try {
      global.google = global.google || {};
      if (!global.google.ima) {
        const AdEventTypes = {
          AD_BREAK_READY: "adBreakReady",
          AD_BUFFERING: "adBuffering",
          AD_METADATA: "adMetadata",
          AD_PROGRESS: "adProgress",
          ALL_ADS_COMPLETED: "allAdsCompleted",
          CLICK: "click",
          COMPLETE: "complete",
          CONTENT_PAUSE_REQUESTED: "contentPauseRequested",
          CONTENT_RESUME_REQUESTED: "contentResumeRequested",
          DURATION_CHANGE: "durationChange",
          FIRST_QUARTILE: "firstQuartile",
          IMPRESSION: "impression",
          INTERACTION: "interaction",
          LINEAR_CHANGED: "linearChanged",
          LOADED: "loaded",
          LOG: "log",
          MIDPOINT: "midpoint",
          PAUSED: "paused",
          RESUMED: "resumed",
          SKIPPABLE_STATE_CHANGED: "skippableStateChanged",
          SKIPPED: "skipped",
          STARTED: "started",
          THIRD_QUARTILE: "thirdQuartile",
          USER_CLOSE: "userClose",
          VOLUME_CHANGED: "volumeChanged",
          VOLUME_MUTED: "volumeMuted",
        };
        const AdsManagerLoadedEventTypes = { ADS_MANAGER_LOADED: "adsManagerLoaded" };
        const AdErrorEventTypes = { AD_ERROR: "adError" };
        const ViewMode = { NORMAL: "normal", FULLSCREEN: "fullscreen" };
        const UiElements = { AD_ATTRIBUTION: "adAttribution", COUNTDOWN: "countdown" };
        const OmidAccessMode = { FULL: "full", DOMAIN: "domain", LIMITED: "limited" };

        const fakeAd = {
          getAdId: () => "",
          getAdPodInfo: () => ({
            getAdPosition: () => 1,
            getMaxDuration: () => 0,
            getPodIndex: () => 0,
            getTimeOffset: () => 0,
            getTotalAds: () => 0,
            isBumper: () => false,
          }),
          getAdSystem: () => "",
          getContentType: () => "",
          getDescription: () => "",
          getDuration: () => 0,
          getHeight: () => 0,
          getMediaUrl: () => "",
          getMinSuggestedDuration: () => 0,
          getSkipTimeOffset: () => -1,
          getTitle: () => "",
          getWidth: () => 0,
          isLinear: () => true,
          isSkippable: () => true,
        };

        class FakeAdsManager {
          constructor() {
            this._listeners = {};
            this._volume = 1;
          }
          addEventListener(type, cb) {
            (this._listeners[type] = this._listeners[type] || []).push(cb);
          }
          removeEventListener(type, cb) {
            if (!this._listeners[type]) return;
            this._listeners[type] = this._listeners[type].filter((fn) => fn !== cb);
          }
          init() {}
          resize() {}
          collapse() {}
          discardAdBreak() {}
          pause() {}
          resume() {}
          skip() {}
          updateAdsRenderingSettings() {}
          isCustomClickTrackingUsed() {
            return false;
          }
          isCustomPlaybackUsed() {
            return false;
          }
          getAdSkippableState() {
            return true;
          }
          setVolume(v) {
            this._volume = typeof v === "number" ? v : 1;
          }
          getVolume() {
            return this._volume;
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
                cb({ type, getAd: () => fakeAd, getAdData: () => ({}) });
              } catch (_) {}
            }
          }
        }

        const imaSettingsObj = {
          setVpaidMode() {},
          setLocale() {},
          setPlayerType() {},
          setPlayerVersion() {},
          setAutoPlayAdBreaks() {},
          setDisableCustomPlaybackForIOS10Plus() {},
          setNumRedirects() {},
          setSessionId() {},
          setFeatureFlags() {},
          setCookiesEnabled() {},
          getLocale: () => "en",
          getVpaidMode: () => 0,
        };

        class FakeAdsLoader {
          constructor() {
            this._listeners = {};
          }
          addEventListener(type, cb) {
            (this._listeners[type] = this._listeners[type] || []).push(cb);
          }
          removeEventListener(type, cb) {
            if (!this._listeners[type]) return;
            this._listeners[type] = this._listeners[type].filter((fn) => fn !== cb);
          }
          contentComplete() {}
          destroy() {}
          getSettings() {
            return imaSettingsObj;
          }
          requestAds() {
            reportBlocked("antiAdBlock");
            nativeSetTimeout(() => {
              const mgr = new FakeAdsManager();
              const cbs = this._listeners[AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED] || [];
              for (const cb of cbs) {
                try {
                  cb({ type: AdsManagerLoadedEventTypes.ADS_MANAGER_LOADED, getAdsManager: () => mgr });
                } catch (_) {}
              }
            }, 5);
          }
        }

        global.google.ima = {
          VERSION: "3.600.0",
          AdDisplayContainer: class {
            initialize() {}
            destroy() {}
          },
          AdsLoader: FakeAdsLoader,
          AdsRequest: class {
            setAdWillAutoPlay() {}
            setAdWillPlayMuted() {}
            setContinuousPlayback() {}
          },
          AdsRenderingSettings: class {},
          CompanionAdSelectionSettings: class {},
          AdError: class {
            getErrorCode() { return 0; }
            getMessage() { return ""; }
            getType() { return ""; }
          },
          AdEvent: { Type: AdEventTypes },
          AdsManagerLoadedEvent: { Type: AdsManagerLoadedEventTypes },
          AdErrorEvent: { Type: AdErrorEventTypes },
          ViewMode,
          UiElements,
          OmidAccessMode,
          ImaSdkSettings: {
            VpaidMode: { DISABLED: 0, ENABLED: 1, INSECURE: 2 },
            CompanionBackfillMode: { ALWAYS: "always", ON_MASTER_AD: "on_master_ad" },
          },
          settings: imaSettingsObj,
        };
      }
    } catch (_) {}

    // 8E. Stealth fetch() Bait & VAST XML Spoofer (200 OK — NEVER fails!)
    if (typeof global.fetch === "function") {
      const nativeFetch = global.fetch.bind(global);
      const stealthFetch = cloakFunction(function fetch(input, init) {
        if (isActive() && state.stealthAntiAdBlock) {
          const reqUrl = typeof input === "string" ? input : input && input.url ? input.url : "";
          if (reqUrl && isAdOrBaitScriptUrl(reqUrl)) {
            reportBlocked("antiAdBlock");
            const isVast = VAST_XML_URL_RE.test(reqUrl);
            const body = isVast ? EMPTY_VAST_XML : "/* ok */ window.canRunAds = true;";
            const contentType = isVast
              ? "application/xml; charset=utf-8"
              : "application/javascript; charset=utf-8";

            if (typeof global.Response === "function") {
              return Promise.resolve(
                new global.Response(body, {
                  status: 200,
                  statusText: "OK",
                  headers: { "Content-Type": contentType },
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
        Object.defineProperty(global, "fetch", { value: stealthFetch, writable: true, configurable: true });
      } catch (_) {
        global.fetch = stealthFetch;
      }
    }

    // 8F. Stealth XMLHttpRequest Bait & VAST XML Spoofer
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
        if (isActive() && state.stealthAntiAdBlock && meta && isAdOrBaitScriptUrl(meta.url)) {
          reportBlocked("antiAdBlock");
          const isVast = VAST_XML_URL_RE.test(meta.url);
          const payload = isVast ? EMPTY_VAST_XML : "/* ok */ window.canRunAds = true;";
          const contentType = isVast
            ? "application/xml; charset=utf-8"
            : "application/javascript; charset=utf-8";
          const xhr = this;
          nativeSetTimeout(() => {
            try {
              let xmlDoc = null;
              if (isVast && typeof global.DOMParser === "function") {
                try {
                  xmlDoc = new global.DOMParser().parseFromString(EMPTY_VAST_XML, "application/xml");
                } catch (_) {}
              }
              Object.defineProperty(xhr, "readyState", { value: 4, configurable: true });
              Object.defineProperty(xhr, "status", { value: 200, configurable: true });
              Object.defineProperty(xhr, "statusText", { value: "OK", configurable: true });
              Object.defineProperty(xhr, "responseText", { value: payload, configurable: true });
              Object.defineProperty(xhr, "responseXML", { value: xmlDoc, configurable: true });
              Object.defineProperty(xhr, "response", {
                value: xhr.responseType === "document" && xmlDoc ? xmlDoc : payload,
                configurable: true,
              });
              Object.defineProperty(xhr, "getResponseHeader", {
                value: (name) => (/^content-type$/i.test(String(name || "")) ? contentType : null),
                configurable: true,
              });
              Object.defineProperty(xhr, "getAllResponseHeaders", {
                value: () => `content-type: ${contentType}\r\n`,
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

    // 8G. Defuse setTimeout / setInterval anti-adblock checks
    const ANTI_ADBLOCK_TIMER_RE = /(?:please\s+disable\s+.*ad\s*block|ad\s*block\s*(?:er)?\s*detected|matikan\s+ad\s*block|fuckadblock|blockadblock|showAdblock|adblockWall|antiAdblock)/i;
    for (const timerName of ["setTimeout", "setInterval"]) {
      const origTimer = global[timerName];
      if (typeof origTimer !== "function") continue;
      const wrappedTimer = cloakFunction(function (fn) {
        if (isActive() && state.stealthAntiAdBlock) {
          let code = "";
          if (typeof fn === "string") code = fn;
          else if (typeof fn === "function") {
            try {
              code = nativeFnToString.call(fn);
            } catch (_) {}
          }
          if (code && code.length < 10000 && ANTI_ADBLOCK_TIMER_RE.test(code)) {
            reportBlocked("antiAdBlock");
            return 0;
          }
        }
        return origTimer.apply(this, arguments);
      }, timerName);
      try {
        Object.defineProperty(global, timerName, { value: wrappedTimer, writable: true, configurable: true });
      } catch (_) {}
    }

    // 8H. Suppress `onerror` on bait `<script>` and `<img>` tags if any slip through
    const doc = global.document;
    if (doc && typeof doc.addEventListener === "function") {
      doc.addEventListener(
        "error",
        (evt) => {
          if (!isActive() || !state.stealthAntiAdBlock) return;
          const target = evt.target;
          if (target && (target.tagName === "SCRIPT" || target.tagName === "IMG")) {
            const src = target.src || (target.getAttribute && target.getAttribute("src")) || "";
            if (src && isAdOrBaitScriptUrl(src)) {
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
  // 9. ANTI-ADBLOCK MODAL DISMISSER & VIDEO PLAYER UNLOCKER
  // =========================================================================
  const ANTI_ADBLOCK_TEXT_RE = /(?:please\s+disable\s+(?:your\s+)?ad\s*block|disable\s+(?:your\s+)?ad\s*block|ad\s*block(?:er)?\s+(?:is\s+)?(?:detected|enabled|active)|we\s+detected\s+(?:an\s+)?ad\s*block|turn\s+off\s+(?:your\s+)?ad\s*block|whitelist\s+this\s+(?:site|website)|matikan\s+ad\s*block|nonaktifkan\s+(?:ad\s*block|pemblokir\s+iklan)|pemblokir\s+iklan\s+terdeteksi)/i;

  function sweepAntiAdBlockModals() {
    if (!isActive() || !state.stealthAntiAdBlock) return;
    const doc = global.document;
    if (!doc || !doc.body || !doc.querySelectorAll) return;

    const candidates = doc.querySelectorAll("div, section, aside, dialog");
    for (const el of candidates) {
      let style;
      try {
        style = global.getComputedStyle(el);
      } catch (_) {
        continue;
      }
      if (!style || style.display === "none") continue;
      if (style.position !== "fixed" && style.position !== "absolute") continue;

      const zIndex = parseInt(style.zIndex, 10);
      if (Number.isNaN(zIndex) || zIndex < 50) continue;

      const text = (el.textContent || "").trim();
      if (text.length > 12 && text.length < 1500 && ANTI_ADBLOCK_TEXT_RE.test(text)) {
        if (el.querySelector && el.querySelector("video")) continue;

        el.style.setProperty("display", "none", "important");
        el.style.setProperty("visibility", "hidden", "important");
        el.style.setProperty("pointer-events", "none", "important");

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
  // 9B. STREAMING JUDOL / SLOT BANNER & FLOATING POPUP ELIMINATOR (v3.2)
  //     Scoped strictly to the 7 streaming portals & DoodStream/Vidara hosts so
  //     general websites never suffer false positives or anti-adblock bait triggers.
  // =========================================================================
  const JUDOL_KEYWORD_RE = /(?:slot|gacor|togel|judol|casino|poker|maxwin|wede|depo|hoki|toto|sabung|bola88|pragmatic|pgsoft|mahjong\s*ways|indo666|cina777|ratu89|pentaslot|kokohoki|barges88|daftar\s*vip|rtp\s*live|jp\s*paus|iklan|banner[-_]?ad|promo[-_]?slot)/i;
  const AD_REDIRECT_PATH_RE = /(?:\/(?:go|out|click|clk|redirect|redir|aff|promo|banner|iklan|ads?|sponsor|link)\/|[?&](?:ref|aff|aff_id|subid|zoneid|banner|clickid)=)/i;
  const GIF_OR_BANNER_IMG_RE = /(?:\.gif(?:[?#]|$)|banner|iklan|slot|gacor|promo|728x90|468x60|320x50|320x100|300x250|300x100|970x90)/i;
  const CLOSE_BTN_TEXT_RE = /^(?:x|×|✕|✖|close|tutup|lewati|skip)$/i;

  function isProtectedSiteChrome(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = (el.tagName || "").toUpperCase();
    if (
      tag === "HTML" ||
      tag === "BODY" ||
      tag === "HEAD" ||
      tag === "HEADER" ||
      tag === "NAV" ||
      tag === "FORM" ||
      tag === "VIDEO" ||
      tag === "AUDIO" ||
      tag === "IFRAME" ||
      tag === "CANVAS" ||
      tag === "SVG"
    ) {
      return true;
    }
    const cls = typeof el.className === "string" ? el.className : "";
    const id = el.id || "";
    if (
      /(?:^|\b)(?:site-logo|navbar-brand|brand-logo|search-bar|search-form|video-player|player-wrap|player-container|embed-responsive|video-embed|video-wrapper|jwplayer|video-js|plyr|artplayer|dplayer)(?:\b|$)/i.test(
        cls + " " + id
      )
    ) {
      return true;
    }
    if (
      el.querySelector &&
      el.querySelector(
        "video, audio, iframe, canvas, .jwplayer, .video-js, .plyr, .fluid_video_wrapper, .artplayer-app, .dplayer, input[type='search'], input[type='text'], form"
      )
    ) {
      return true;
    }
    return false;
  }

  function hideBannerNodeAndCollapseWrapper(el) {
    if (!el || isProtectedSiteChrome(el)) return;
    try {
      if (el.style && el.style.display === "none") return;
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("visibility", "hidden", "important");
      el.style.setProperty("height", "0", "important");
      el.style.setProperty("min-height", "0", "important");
      el.style.setProperty("margin", "0", "important");
      el.style.setProperty("padding", "0", "important");
      el.style.setProperty("overflow", "hidden", "important");
      reportBlocked("overlay");

      // Collapse immediate wrapper if it only contains hidden banner elements (eliminates black gaps!)
      const parent = el.parentElement;
      if (parent && !isProtectedSiteChrome(parent) && parent.children && parent.children.length > 0 && parent.children.length <= 12) {
        let hasVisibleRealChild = false;
        for (const ch of parent.children) {
          if (ch === el) continue;
          const chTag = (ch.tagName || "").toUpperCase();
          if (chTag === "SCRIPT" || chTag === "STYLE") continue;
          let st;
          try {
            st = global.getComputedStyle(ch);
          } catch (_) {}
          if (st && st.display === "none") continue;
          const txt = (ch.textContent || "").trim();
          if (CLOSE_BTN_TEXT_RE.test(txt)) continue;
          hasVisibleRealChild = true;
          break;
        }
        if (!hasVisibleRealChild) {
          parent.style.setProperty("display", "none", "important");
          parent.style.setProperty("margin", "0", "important");
          parent.style.setProperty("padding", "0", "important");
        }
      }
    } catch (_) {}
  }

  function injectStreamingCosmeticStyles() {
    if (!isActive() || !isOnStrictStreamingHost()) return;
    const doc = global.document;
    if (!doc || !doc.createElement) return;
    const styleId = "ss-stream-clean-v32";
    if (doc.getElementById && doc.getElementById(styleId)) return;

    const css = [
      ".ad-download-box",
      "[class*='iklan']",
      "[id*='iklan']",
      "[class*='float-ad']",
      "[id*='float-ad']",
      "[class*='floating-ad']",
      "[id*='floating-ad']",
      "[class*='sticky-ad']",
      "[id*='sticky-ad']",
      "[class*='popup-ad']",
      "[id*='popup-ad']",
      "[class*='banner-ad']",
      "[id*='banner-ad']",
      "[class*='ads-banner']",
      "[id*='ads-banner']",
      "[class*='slot-banner']",
      "[class*='banner-top']",
      "[class*='banner-bottom']",
      "[class*='banner-float']",
      "a[target='_blank'] > img[src$='.gif']",
      "a[target='_blank'][rel*='nofollow'] > img[src*='.gif']",
      "a[target='_blank'][rel*='sponsored'] > img",
    ].join(", ") + " { display: none !important; visibility: hidden !important; height: 0 !important; margin: 0 !important; padding: 0 !important; pointer-events: none !important; }";

    try {
      const style = doc.createElement("style");
      style.id = styleId;
      style.textContent = css;
      const mount = doc.head || doc.documentElement;
      if (mount && typeof mount.appendChild === "function") {
        mount.appendChild(style);
      }
    } catch (_) {}
  }

  function sweepStreamingBannerAds() {
    if (!isActive() || !isOnStrictStreamingHost()) return;
    const doc = global.document;
    if (!doc || !doc.body || !doc.querySelectorAll) return;

    injectStreamingCosmeticStyles();

    // 1. Eliminate ALL cross-origin / judol / GIF / wide-strip image banner anchors
    const anchors = doc.querySelectorAll("a");
    for (const a of anchors) {
      if (!a || isProtectedSiteChrome(a)) continue;
      if (a.closest && a.closest("header, nav")) continue;

      const href = a.href || (a.getAttribute && a.getAttribute("href")) || "";
      const rel = ((a.rel || (a.getAttribute && a.getAttribute("rel")) || "") + "").toLowerCase();
      const targetAttr = ((a.target || (a.getAttribute && a.getAttribute("target")) || "") + "").toLowerCase();
      const img = a.querySelector ? a.querySelector("img, picture, gif, canvas") : null;
      const imgSrc = img ? (img.src || (img.getAttribute && (img.getAttribute("src") || img.getAttribute("data-src"))) || "") : "";
      const imgAlt = img ? (img.alt || (img.getAttribute && img.getAttribute("alt")) || "") : "";
      const combinedMeta = `${href} ${imgSrc} ${imgAlt} ${a.textContent || ""}`;

      const parsed = parseUrlSafe(href);
      const isCrossOrigin = Boolean(parsed && /^https?:$/i.test(parsed.protocol) && !isSameSite(parsed));
      const isKnownVideoHost = Boolean(
        parsed && (isKnownVideoHostName(parsed.hostname) || VIDEO_EMBED_PATH_RE.test(parsed.pathname))
      );

      // A) Cross-origin anchor containing an image/banner (NOT linking to a video host / embed path)
      if (isCrossOrigin && !isKnownVideoHost && img) {
        hideBannerNodeAndCollapseWrapper(a);
        continue;
      }

      // B) Gambling / judol keyword match in href, img src, alt, or banner text (even via first-party redirect!)
      if (img && (JUDOL_KEYWORD_RE.test(combinedMeta) || AD_REDIRECT_PATH_RE.test(href))) {
        hideBannerNodeAndCollapseWrapper(a);
        continue;
      }

      // C) Animated GIF banner or sponsored link with image
      if (img && (GIF_OR_BANNER_IMG_RE.test(imgSrc) || (rel.includes("sponsored") && targetAttr === "_blank"))) {
        hideBannerNodeAndCollapseWrapper(a);
        continue;
      }

      // D) Wide horizontal strip banner (e.g., 360x55 stacked gambling banners, aspect ratio >= 2.7)
      if (img && typeof img.getBoundingClientRect === "function") {
        try {
          const r = img.getBoundingClientRect();
          if (r && r.width >= 240 && r.height >= 28 && r.height <= 145 && r.width / r.height >= 2.7) {
            // Legitimate 16:9 video thumbnails have ratio ~1.77; wide strips >= 2.7 are always banners!
            hideBannerNodeAndCollapseWrapper(a);
            continue;
          }
        } catch (_) {}
      }
    }

    // 2. Eliminate floating / sticky popup banners (like the bottom/center [X CLOSE] slot popup in Safari!)
    const floatingCandidates = doc.querySelectorAll("div, section, aside, span, p");
    for (const el of floatingCandidates) {
      if (!el || isProtectedSiteChrome(el)) continue;

      let style;
      try {
        style = global.getComputedStyle(el);
      } catch (_) {
        continue;
      }
      if (!style || style.display === "none" || style.visibility === "hidden") continue;
      if (style.position !== "fixed" && style.position !== "sticky") continue;

      const zIndex = parseInt(style.zIndex, 10);
      if (Number.isNaN(zIndex) || zIndex < 5) continue;

      const text = (el.textContent || "").trim();
      const hasBannerImg = Boolean(el.querySelector && el.querySelector("img"));
      const hasExternalLink = Boolean(
        el.querySelector &&
          Array.from(el.querySelectorAll("a[href]")).some((lnk) => {
            const p = parseUrlSafe(lnk.href || (lnk.getAttribute && lnk.getAttribute("href")) || "");
            return p && !isSameSite(p) && !isKnownVideoHostName(p.hostname);
          })
      );
      const hasCloseTrigger = /(?:close|tutup|×|✕|✖)/i.test(text) && text.length < 80;

      if (hasExternalLink || (hasBannerImg && (hasCloseTrigger || JUDOL_KEYWORD_RE.test(text) || text.length < 40))) {
        hideBannerNodeAndCollapseWrapper(el);
      }
    }

    // 3. Eliminate standalone animated .gif / judol / wide-strip banner images (even without <a> wrapper)
    //    Skip tiny <= 64x64 loading spinners/icons inside video players unless explicitly judol-named!
    const imgs = doc.querySelectorAll("img");
    for (const img of imgs) {
      if (!img || isProtectedSiteChrome(img)) continue;
      if (img.closest && img.closest("header, nav")) continue;
      const src = img.src || (img.getAttribute && (img.getAttribute("src") || img.getAttribute("data-src"))) || "";
      const alt = img.alt || (img.getAttribute && img.getAttribute("alt")) || "";
      const isJudol = JUDOL_KEYWORD_RE.test(`${src} ${alt}`);
      const isGif = /\.gif(?:[?#]|$)/i.test(src);
      let isWideStrip = false;
      let isTinySpinner = false;
      if (typeof img.getBoundingClientRect === "function") {
        try {
          const r = img.getBoundingClientRect();
          if (r && r.width > 0 && r.height > 0 && r.width <= 64 && r.height <= 64) {
            isTinySpinner = true;
          }
          if (r && r.width >= 240 && r.height >= 28 && r.height <= 145 && r.width / r.height >= 2.7) {
            isWideStrip = true;
          }
        } catch (_) {}
      }
      if (isJudol || isWideStrip || (isGif && !isTinySpinner)) {
        hideBannerNodeAndCollapseWrapper(img);
      }
    }
  }

  // =========================================================================
  // 10. THROTTLED DOM OBSERVER
  // =========================================================================
  let sweepScheduled = false;
  function scheduleSweep() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    const run = () => {
      sweepScheduled = false;
      sweepVideoOverlays();
      sweepAntiAdBlockModals();
      sweepStreamingBannerAds();
    };
    if (typeof global.requestAnimationFrame === "function") {
      global.requestAnimationFrame(run);
    } else {
      nativeSetTimeout(run, 50);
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
              for (const added of m.addedNodes) {
                if (added && added.nodeType === 1 && added.tagName === "META") {
                  if (neutralizeHostileNode(added) && added.parentNode) {
                    try {
                      added.parentNode.removeChild(added);
                    } catch (_) {}
                  }
                }
              }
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
  // 11. LIVE CONFIG SYNC & PING-PONG HANDSHAKE WITH CONTENT-BRIDGE
  // =========================================================================
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (typeof cfg.isMasterEnabled === "boolean") state.isMasterEnabled = cfg.isMasterEnabled;
    if (typeof cfg.blockPopunders === "boolean") state.blockPopunders = cfg.blockPopunders;
    if (typeof cfg.stealthAntiAdBlock === "boolean") state.stealthAntiAdBlock = cfg.stealthAntiAdBlock;
    if (typeof cfg.killInvisibleOverlays === "boolean") state.killInvisibleOverlays = cfg.killInvisibleOverlays;
    if (typeof cfg.siteWhitelisted === "boolean") state.siteWhitelisted = cfg.siteWhitelisted;
    if (isActive()) scheduleSweep();
  }

  if (typeof global.addEventListener === "function") {
    global.addEventListener(CONFIG_EVENT, (evt) => {
      if (evt && evt.detail) applyConfig(evt.detail);
    });
    global.addEventListener(PING_EVENT, () => {
      try {
        global.dispatchEvent(new global.CustomEvent(PONG_EVENT));
      } catch (_) {}
    });
  }

  // =========================================================================
  // 8I. ADGUARD SCRIPTLET: POPUNDER ENGINE PROPERTY ABORT TRAPS
  // =========================================================================
  function installPopunderAbortTraps() {
    // Neutralize well-known inline streaming popunder engines (PopAds, Adsterra,
    // PropellerAds/Monetag, AdCash, BetterJsPop, ExoClick, AdMaven) before they run
    const ABORT_ON_WRITE_GLOBALS = [
      "_pop",
      "PopAds",
      "popns",
      "aclib",
      "atOptions",
      "zfgloadedpopup",
      "zfgloadedpush",
      "zfgloadedpushopt",
      "zfgloadedpushcode",
      "zfgproxyhttp",
      "BetterJsPop",
      "ppu_main",
      "ppu_sub",
      "exoPopunder",
      "adcashMacros",
      "AdMaven",
      "p0p",
      // DoodStream / playmogo.com / vidara.to specific popunder engines
      "DoodPop",
      "__aaZoneid",
      "dood_pop",
      "vidaraPop",
    ];

    const magicError = new Error("StealthShield aborted popunder script");
    for (const prop of ABORT_ON_WRITE_GLOBALS) {
      if (prop in global) continue;
      try {
        Object.defineProperty(global, prop, {
          get() {
            if (isActive() && state.blockPopunders) {
              return undefined;
            }
            return undefined;
          },
          set() {
            if (isActive() && state.blockPopunders) {
              reportBlocked("popunder");
              // Throwing inside the popunder's inline <script> aborts ONLY that popunder script
              // cleanly (same technique as AdGuard `abort-on-property-write`!)
              throw magicError;
            }
          },
          configurable: true,
          enumerable: false,
        });
      } catch (_) {}
    }

    // Mark popunder already-shown flags as true so scripts skip firing popunders
    for (const shownFlag of ["puShown", "popunderShown", "pop_shown", "preventiva"]) {
      if (shownFlag in global) continue;
      try {
        Object.defineProperty(global, shownFlag, {
          get: () => (isActive() && state.blockPopunders ? true : false),
          set: () => {},
          configurable: true,
          enumerable: false,
        });
      } catch (_) {}
    }

    // Clear stale cached anti-adblock flags in localStorage/sessionStorage on strict streaming hosts
    if (isOnStrictStreamingHost()) {
      for (const storageName of ["localStorage", "sessionStorage"]) {
        try {
          const st = global[storageName];
          if (!st || typeof st.length !== "number") continue;
          const keysToRemove = [];
          for (let i = 0; i < st.length; i++) {
            const k = st.key(i);
            if (k && /(?:adblock|adb_detect|ab_detect|blockadblock|popunder|doodpop)/i.test(k)) {
              keysToRemove.push(k);
            }
          }
          for (const k of keysToRemove) {
            st.removeItem(k);
          }
        } catch (_) {}
      }
    }
  }

  // Activate defenses immediately at document_start
  installPopunderAbortTraps();
  installAntiAdBlockDefuser();
  installInteractionGuardian();
  startDomObserver();

  // Opt-in test hook (never defined in Safari)
  if (typeof global.__STEALTH_SHIELD_TEST_HOOK__ === "function") {
    global.__STEALTH_SHIELD_TEST_HOOK__({
      state,
      applyConfig,
      shouldBlockPopupOrRedirectUrl,
      isKnownPopunderOrAdUrl,
      isAdOrBaitScriptUrl,
      createFakeWindow,
      sweepVideoOverlays,
      sweepAntiAdBlockModals,
      sweepStreamingBannerAds,
    });
  }
})(typeof window !== "undefined" ? window : globalThis);
