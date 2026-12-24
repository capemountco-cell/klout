/**
 * Lightweight first-party analytics tracker (v4).
 *
 * <script defer src="https://your-app/rv.js" data-key="pk_xxx"></script>
 *
 * - No cookies, no fingerprinting, no raw IP handling in the browser.
 * - Pseudonymous first-party id kept in localStorage, rotated per site key.
 * - Honours Do Not Track / Global Privacy Control.
 * - Backwards compatible: existing snippets keep working and gain the new
 *   signals (engagement time, exit page, errors, web vitals) automatically.
 */
(function () {
  "use strict";
  // currentScript is null when a framework injects the tag after load (React
  // helmets, tag managers), which silently disabled tracking. Fall back to
  // finding our own tag by its data-key.
  var script =
    document.currentScript ||
    document.querySelector('script[data-key][src*="rv.js"]') ||
    document.querySelector("script[data-key]");
  if (!script) return;
  if (window.__klout_loaded) return; // the snippet was pasted twice
  window.__klout_loaded = true;

  var KEY = script.getAttribute("data-key");
  if (!KEY) return;

  var VERSION = "4";

  // Hash routers (`/#/pricing`) keep one pathname for every screen, so their
  // routes are invisible unless the hash is part of the page identity. Opt in
  // with data-hash="true"; by default a `#section` anchor must not split one
  // page into many rows.
  var HASH_MODE = script.getAttribute("data-hash") === "true";

  var SELF_ORIGIN = "";
  try {
    SELF_ORIGIN = new URL(script.src).origin;
  } catch (e) {
    /* inline or blob script: fall back to the current origin */
  }

  var ENDPOINT =
    script.getAttribute("data-endpoint") ||
    (SELF_ORIGIN || location.origin) + "/api/public/collect";

  var dntSignal = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
  var dnt =
    dntSignal === "1" || dntSignal === "yes" || navigator.globalPrivacyControl === true;
  if (dnt && script.getAttribute("data-respect-dnt") !== "false") return;

  var VID = "rv.vid." + KEY;
  var SID = "rv.sid." + KEY;
  var SID_TS = "rv.sid.ts." + KEY;
  var SEEN = "rv.seen." + KEY;
  var SESSION_MS = 30 * 60 * 1000;
  var HEARTBEAT_MS = 60 * 1000;

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "x" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  /**
   * localStorage can throw or silently no-op (private modes, embedded
   * webviews, "block third-party data" settings). Without a fallback every
   * read returned null, so each event minted a fresh visitor *and* session id
   * and one reader showed up as a crowd. The memory mirror keeps ids stable
   * for at least the lifetime of the page.
   */
  var memory = {};
  function store(k, v) {
    memory[k] = v;
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      /* memory mirror already holds it */
    }
  }
  function read(k) {
    try {
      var value = localStorage.getItem(k);
      if (value !== null) return value;
    } catch (e) {
      /* fall through to the memory mirror */
    }
    return Object.prototype.hasOwnProperty.call(memory, k) ? memory[k] : null;
  }

  var visitorId = read(VID);
  var lastSeen = parseInt(read(SEEN) || "0", 10);
  // A visitor is "returning" only when their previous visit ended before the
  // session window closed. Flagging anyone with a stored id made the second
  // page of a first visit look like a return, which inflated Returning and
  // hollowed out New in every visitor-type breakdown.
  var returning = !!visitorId && !!lastSeen && Date.now() - lastSeen > SESSION_MS;
  if (!visitorId) {
    visitorId = uid();
    store(VID, visitorId);
  }
  store(SEEN, String(Date.now()));

  function sessionId() {
    var now = Date.now();
    var id = read(SID);
    var ts = parseInt(read(SID_TS) || "0", 10);
    if (!id || !ts || now - ts > SESSION_MS) {
      id = uid();
      store(SID, id);
    }
    store(SID_TS, String(now));
    return id;
  }

  function utms() {
    var q = new URLSearchParams(location.search);
    return {
      source: q.get("utm_source"),
      medium: q.get("utm_medium"),
      campaign: q.get("utm_campaign"),
      term: q.get("utm_term"),
      content: q.get("utm_content"),
    };
  }

  function device() {
    var w = window.innerWidth;
    return w < 768 ? "mobile" : w < 1100 ? "tablet" : "desktop";
  }

  function viewport() {
    var w = window.innerWidth;
    if (w < 480) return "xs (<480)";
    if (w < 768) return "sm (480-767)";
    if (w < 1024) return "md (768-1023)";
    if (w < 1440) return "lg (1024-1439)";
    return "xl (1440+)";
  }

  function currentPath() {
    return (location.pathname || "/") + (HASH_MODE ? location.hash : "");
  }

  // Shared read-only dashboards carry a secret in the URL, so the app never
  // records them. Scoped to our own origin: a customer site is free to have
  // its own /share/ pages and must still be tracked.
  function suppressed() {
    if (SELF_ORIGIN && location.origin !== SELF_ORIGIN) return false;
    return String(location.pathname || "").indexOf("/share/") === 0;
  }

  // text/plain is a CORS-safelisted type: the browser sends the event in one
  // request with no OPTIONS preflight. application/json forced a preflight on
  // every cross-origin event, doubling requests, and some browsers refuse
  // sendBeacon with a non-safelisted Blob type outright.
  var TYPE = "text/plain;charset=UTF-8";
  var PENDING = "rv.pending." + KEY;

  function viaFetch(body, onFail) {
    try {
      fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": TYPE },
        body: body,
        keepalive: true,
        mode: "cors",
        credentials: "omit",
      })
        .then(function (r) {
          if (r.status >= 500 && onFail) onFail();
        })
        .catch(function () {
          if (onFail) onFail();
        });
    } catch (e) {
      if (onFail) onFail();
    }
  }

  // Events that could not be delivered (offline, a flaky network, a brief
  // outage on our side) are kept and replayed on the next page load. Event ids
  // make the replay idempotent, so nothing is ever counted twice.
  function keep(body) {
    try {
      var list = JSON.parse(read(PENDING) || "[]");
      list.push(body);
      store(PENDING, JSON.stringify(list.slice(-30)));
    } catch (e) {
      /* storage unavailable: drop */
    }
  }

  function replay() {
    var list;
    try {
      list = JSON.parse(read(PENDING) || "[]");
    } catch (e) {
      list = [];
    }
    if (!list.length) return;
    store(PENDING, "[]");
    list.forEach(function (body) {
      viaFetch(body, function () {
        keep(body);
      });
    });
  }

  function post(body) {
    // sendBeacon reports failure by returning false — a full queue, a payload
    // over the browser limit, a blocked request. Fall back to fetch then.
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: TYPE }))) {
        return;
      }
    } catch (e) {
      /* fall through to fetch */
    }
    viaFetch(body, function () {
      keep(body);
    });
  }

  function send(payload, path) {
    if (suppressed()) return;
    payload.key = KEY;
    payload.v = VERSION;
    payload.vid = visitorId;
    payload.sid = sessionId();
    payload.href = location.origin + location.pathname;
    // `path` is passed explicitly when an event belongs to a page the visitor
    // has already navigated away from (engagement, vitals on SPA transitions).
    payload.path = path || currentPath();
    payload.referrer = document.referrer || null;
    payload.utm = utms();
    payload.device = device();
    payload.viewport = viewport();
    payload.screen = window.innerWidth;
    payload.title = (document.title || "").slice(0, 200);
    payload.returning = returning;
    if (navigator.webdriver === true) payload.wd = true;
    payload.eid = uid();
    post(JSON.stringify(payload));
  }

  // ------------------------------------------------------------ engagement
  var visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
  var engaged = 0;
  var reported = 0;

  function accumulate() {
    if (visibleSince) {
      engaged += Math.round((Date.now() - visibleSince) / 1000);
      // Keep the clock running when the page is still on screen. Zeroing it
      // here without restarting meant the first flush stopped engagement
      // accounting for the rest of the page's life.
      visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
    }
  }

  function flushEngagement(path) {
    accumulate();
    var delta = engaged - reported;
    if (delta < 3) return;
    reported = engaged;
    send({ type: "engagement", duration: delta }, path);
  }

  // ------------------------------------------------------------- pageviews
  var lastPath = null;
  var lastViewPath = null;
  function pageview() {
    var path = location.pathname + location.search + (HASH_MODE ? location.hash : "");
    if (path === lastPath) return; // SPA guard: no duplicate views
    // Close out the previous page *against that page*, before the new one
    // takes over — otherwise its reading time was credited to the next route.
    if (lastPath !== null) flushEngagement(lastViewPath);
    lastPath = path;
    lastViewPath = currentPath();
    send({ type: "pageview" });
  }

  // ---------------------------------------------------------------- errors
  var errorBudget = 5;
  function reportError(message, source) {
    if (errorBudget-- <= 0) return;
    send({
      type: "error",
      name: String(message || "error").slice(0, 120),
      props: {
        message: String(message || "error").slice(0, 300),
        source: String(source || location.pathname).slice(0, 200),
      },
    });
  }

  window.addEventListener("error", function (e) {
    reportError(e.message, e.filename);
  });
  window.addEventListener("unhandledrejection", function (e) {
    reportError((e.reason && e.reason.message) || e.reason, "promise");
  });

  // ----------------------------------------------------------- web vitals
  var vitals = {};
  function observe(type, handler) {
    try {
      var po = new PerformanceObserver(function (list) {
        list.getEntries().forEach(handler);
      });
      po.observe({ type: type, buffered: true });
    } catch (e) {
      /* unsupported browser: silently skip */
    }
  }

  if (typeof PerformanceObserver !== "undefined") {
    observe("largest-contentful-paint", function (entry) {
      vitals.LCP = Math.round(entry.startTime);
    });
    observe("layout-shift", function (entry) {
      if (!entry.hadRecentInput) vitals.CLS = Math.round(((vitals.CLS || 0) / 1000 + entry.value) * 1000);
    });
    observe("event", function (entry) {
      if (entry.interactionId) vitals.INP = Math.max(vitals.INP || 0, Math.round(entry.duration));
    });
  }

  try {
    var nav = performance.getEntriesByType("navigation")[0];
    if (nav) vitals.TTFB = Math.round(nav.responseStart);
  } catch (e) {
    /* ignore */
  }

  function flushVitals() {
    Object.keys(vitals).forEach(function (name) {
      send({ type: "vital", name: name, props: { value: vitals[name] } });
    });
    vitals = {};
  }

  // -------------------------------------------------------------- public API
  var api = {
    track: function (name, props) {
      send({ type: "custom", name: String(name), props: props || {} });
    },
    goal: function (name, props) {
      send({ type: "custom", name: String(name), props: props || {} });
    },
    share: function (channel, props) {
      send({ type: "share", name: String(channel || "share"), props: props || {} });
    },
    identify: function (externalId) {
      if (!externalId) return;
      send({ type: "identify", externalId: String(externalId) });
    },
    pageview: pageview,
  };

  // Flush anything queued before the script loaded.
  var queued = window.rv && window.rv.q ? window.rv.q : [];
  window.rv = api;
  queued.forEach(function (args) {
    var fn = api[args[0]];
    if (fn) fn.apply(null, args.slice(1));
  });

  // SPA navigation detection without duplicate views.
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    history[m] = function () {
      var r = orig.apply(this, arguments);
      window.dispatchEvent(new Event("rv:locationchange"));
      return r;
    };
  });
  window.addEventListener("popstate", pageview);
  window.addEventListener("hashchange", pageview);
  window.addEventListener("rv:locationchange", pageview);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      visibleSince = Date.now();
    } else {
      flushEngagement(lastViewPath);
      flushVitals();
    }
  });
  window.addEventListener("pagehide", function () {
    flushEngagement(lastViewPath);
    flushVitals();
  });

  // A single long-lived page used to report no time at all unless the visitor
  // switched tabs, leaving session duration frozen at its opening value.
  setInterval(function () {
    if (document.visibilityState === "visible") flushEngagement(lastViewPath);
  }, HEARTBEAT_MS);

  pageview();
  replay();
})();
