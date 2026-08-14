/**
 * Lightweight first-party analytics tracker.
 *
 * <script defer src="https://your-app/rv.js" data-key="pk_xxx"></script>
 *
 * - No cookies, no fingerprinting, no raw IP handling in the browser.
 * - Pseudonymous first-party id kept in localStorage, rotated per site key.
 * - Honours Do Not Track / Global Privacy Control.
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
  if (!visitorId) {
    visitorId = uid();
    store(VID, visitorId);
  }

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

  function send(payload) {
    payload.key = KEY;
    payload.vid = visitorId;
    payload.sid = sessionId();
    payload.href = location.origin + location.pathname;
    payload.path = location.pathname || "/";
    payload.referrer = document.referrer || null;
    payload.utm = utms();
    payload.device = device();
    payload.screen = window.innerWidth;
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

  var lastPath = null;
  function pageview() {
    var path = location.pathname + location.search;
    if (path === lastPath) return; // SPA guard: no duplicate views
    lastPath = path;
    send({ type: "pageview" });
  }

  var api = {
    track: function (name, props) {
      send({ type: "custom", name: String(name), props: props || {} });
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

  pageview();
})();
