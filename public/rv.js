/**
 * Lightweight first-party analytics tracker (v2).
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
  var script = document.currentScript;
  if (!script) return;

  var KEY = script.getAttribute("data-key");
  if (!KEY) return;

  var ENDPOINT =
    script.getAttribute("data-endpoint") ||
    new URL(script.src).origin + "/api/public/collect";

  var dnt =
    navigator.doNotTrack === "1" ||
    window.doNotTrack === "1" ||
    navigator.globalPrivacyControl === true;
  if (dnt && script.getAttribute("data-respect-dnt") !== "false") return;

  var VID = "rv.vid." + KEY;
  var SID = "rv.sid." + KEY;
  var SID_TS = "rv.sid.ts." + KEY;
  var SEEN = "rv.seen." + KEY;
  var SESSION_MS = 30 * 60 * 1000;

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "x" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function store(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      /* storage blocked: fall back to per-pageview ids */
    }
  }
  function read(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }

  var visitorId = read(VID);
  var returning = !!visitorId && read(SEEN) === "1";
  if (!visitorId) {
    visitorId = uid();
    store(VID, visitorId);
  }
  store(SEEN, "1");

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

  function send(payload) {
    // Never record shared read-only dashboards (their URL contains a secret token).
    if (String(location.pathname || "").indexOf("/share/") === 0) return;
    payload.key = KEY;
    payload.vid = visitorId;
    payload.sid = sessionId();
    payload.href = location.origin + location.pathname;
    payload.path = location.pathname || "/";
    payload.referrer = document.referrer || null;
    payload.utm = utms();
    payload.device = device();
    payload.viewport = viewport();
    payload.screen = window.innerWidth;
    payload.title = (document.title || "").slice(0, 200);
    payload.returning = returning;
    payload.eid = uid();
    var body = JSON.stringify(payload);
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "application/json" }));
        return;
      }
    } catch (e) {
      /* fall through to fetch */
    }
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body,
      keepalive: true,
      mode: "cors",
    }).catch(function () {});
  }

  // ------------------------------------------------------------ engagement
  var visibleSince = document.visibilityState === "visible" ? Date.now() : 0;
  var engaged = 0;
  var reported = 0;

  function accumulate() {
    if (visibleSince) {
      engaged += Math.round((Date.now() - visibleSince) / 1000);
      visibleSince = 0;
    }
  }

  function flushEngagement() {
    accumulate();
    var delta = engaged - reported;
    if (delta < 3) return;
    reported = engaged;
    send({ type: "engagement", duration: delta });
  }

  // ------------------------------------------------------------- pageviews
  var lastPath = null;
  function pageview() {
    var path = location.pathname + location.search;
    if (path === lastPath) return; // SPA guard: no duplicate views
    if (lastPath !== null) flushEngagement(); // close out the previous page
    lastPath = path;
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
  window.addEventListener("rv:locationchange", pageview);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      visibleSince = Date.now();
    } else {
      flushEngagement();
      flushVitals();
    }
  });
  window.addEventListener("pagehide", function () {
    flushEngagement();
    flushVitals();
  });

  pageview();
})();
