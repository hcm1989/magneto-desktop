/**
 * v0.94 — Mystique bus health line (window.MystiqueBus). Display only.
 * Same model + controller as magneto-web lib/bus.mjs, plus a textContent renderer.
 */
(function (global) {
  "use strict";
  // Source: GET /telemetry/mystique/ingest (magneto-api v0.82, main.py:417-428, mqtt_cache.py:495-519),
  // the same endpoint as the v0.83 ingest line. Counters are cumulative and memory-only (reset on API restart).
  // There is no accepted-message counter, so the verdict is rejects PER WINDOW, not a rate.
  // Read-only: GET only, no meter writes, no relay commands, no MQTT.
  var BUS_POLL_MS = 30000; // own setTimeout chain: never the 12 s tick, never magneto-refresh
  var WINDOW_S = 600; // rolling 10 min (deltas between polls, API uptime_s as the clock)
  var REJECTS_DEGRADED = 3; // >= 3 non-finite rejects in the window → degraded
  var REBASES_DEGRADED = 1; // any energy re-baseline in the window → degraded
  var LIVE_STALE_S = 30; // same TTL as the v0.83 line (lib/ingest.mjs LIVE_STALE_S)
  var MYSTIQUE_AGE_KEYS = ["power_w", "voltage_v", "current_a", "frequency_hz", "energy_wh"]; // not dht (Sabretooth)
  var C_VERDICT = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var OPACITY_GREY = 0.45;
  var UNAVAILABLE = "bus health unavailable";
  var DASH = "\u2014";
  var SEP = " \u00b7 ";
  var UNREACHABLE = SEP + "API unreachable, last known";
  var TOOLTIP = "Mystique bus health (read-only): non-finite rejects and energy re-baselines over the last 10 min, from /telemetry/mystique/ingest. Coarse holds are not counted.";

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }

  /** Body → sample, or null when invalid. */
  function toSample(body) {
    if (!body || typeof body !== "object") return null;
    if (!fin(body.uptime_s) || !fin(body.boot_t)) return null;
    var rj = body.nonfinite_rejects;
    if (!rj || typeof rj !== "object") return null;
    var R = 0;
    var ks = Object.keys(rj);
    for (var i = 0; i < ks.length; i++) {
      if (!fin(rj[ks[i]])) return null;
      R += Math.max(0, Math.floor(rj[ks[i]]));
    }
    var rb = body.rebaseline;
    if (!rb || typeof rb !== "object" || !fin(rb.count)) return null;
    var ages = body.live_age_s && typeof body.live_age_s === "object" ? body.live_age_s : {};
    var maxAge = null;
    for (var j = 0; j < MYSTIQUE_AGE_KEYS.length; j++) {
      var a = ages[MYSTIQUE_AGE_KEYS[j]];
      if (fin(a)) maxAge = maxAge == null ? Math.max(0, a) : Math.max(maxAge, a);
    }
    return { u: body.uptime_s, boot: body.boot_t, R: R, B: Math.max(0, Math.floor(rb.count)), maxAge: maxAge };
  }

  function createBusState() { return { ring: [], line: null }; }

  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

  function mk(word, rest, greyed) {
    var tokens = [{ text: "Bus ", role: "muted" }, { text: word, role: word === DASH || word === "\u2026" ? "muted" : "verdict" }];
    if (rest) tokens.push({ text: rest, role: "muted" });
    return { text: tokens.map(function (t) { return t.text; }).join(""), tokens: tokens, greyed: !!greyed, title: TOOLTIP };
  }

  function quietRest(maxAge) {
    if (maxAge == null) return SEP + "no live Mystique data since API start";
    var a = Math.max(0, maxAge);
    return SEP + "no Mystique data for " + (a < 60 ? Math.floor(a) + " s" : Math.floor(a / 60) + " m");
  }

  /** input: {ok:true,data} | {ok:false,status?} (status 0 = API unreachable) | null (fetch threw). */
  function stepBus(state, input) {
    var ring = state.ring.slice();
    if (input == null || (input.ok === false && input.status === 0)) {
      var base = state.line || mk(DASH, "", false);
      var t = base.text.replace(UNREACHABLE, "");
      var tokens = base.tokens.filter(function (x) { return x.text !== UNREACHABLE; }).concat([{ text: UNREACHABLE, role: "muted" }]);
      return { ring: ring, line: state.line, shown: { text: t + UNREACHABLE, tokens: tokens, greyed: true, title: TOOLTIP } };
    }
    var s = input.ok ? toSample(input.data) : null;
    if (!s) {
      var un = { text: UNAVAILABLE, tokens: [{ text: UNAVAILABLE, role: "muted" }], greyed: false, title: TOOLTIP };
      return { ring: ring, line: un, shown: un };
    }
    var prev = ring.length ? ring[ring.length - 1] : null;
    var restarted = !!prev && (s.boot !== prev.boot || s.u < prev.u || s.R < prev.R || s.B < prev.B);
    if (restarted) ring = [s];
    else {
      ring.push(s);
      ring = ring.filter(function (x) { return x.u >= s.u - WINDOW_S; });
    }
    var line;
    if (restarted) line = mk(DASH, SEP + "API restarted, re-baselining", false);
    else if (s.maxAge == null || Math.floor(s.maxAge) > LIVE_STALE_S) line = mk("quiet", quietRest(s.maxAge), true); // floored like v0.83
    else if (ring.length < 2) line = mk(DASH, SEP + "baselining", false);
    else {
      var o = ring[0];
      var dR = s.R - o.R;
      var dB = s.B - o.B;
      var mins = Math.min(10, Math.max(1, Math.floor((s.u - o.u) / 60)));
      var degraded = dR >= REJECTS_DEGRADED || dB >= REBASES_DEGRADED;
      var rest = SEP + plural(dR, "reject", "rejects") + " / " + mins + " min" + (dB >= 1 ? SEP + plural(dB, "rebase", "rebases") : "");
      line = mk(degraded ? "degraded" : "ok", rest, false);
    }
    return { ring: ring, line: line, shown: line };
  }

  function buildBusLine(state) { return state.shown || mk("\u2026", "", false); }

  function tokenColor(t) { return t.role === "verdict" ? C_VERDICT : C_MUTED; }

  /** Own BUS_POLL_MS setTimeout chain; paused while hidden; one fetch on visible; sequence gate. */
  function createBusController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createBusState();
    var timer;
    var seq = 0;
    var polls = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      polls++;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = null; }
      if (id !== seq || stopped) return;
      state = stepBus(state, input);
      opts.onLine(buildBusLine(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, BUS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      refresh: kick,
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
      getPolls: function () { return polls; },
    };
  }
  /** textContent / createElement only — never innerHTML. Identical text → no DOM write. */
  function renderBusLine(host, line) {
    if (!host || !line) return false;
    var key = line.text + (line.greyed ? "|g" : "");
    if (host.__busKey === key) return false;
    host.__busKey = key;
    host.replaceChildren();
    host.title = line.title || "";
    host.style.opacity = line.greyed ? String(OPACITY_GREY) : "1";
    if (line.greyed) host.setAttribute("data-greyed", "1");
    else host.removeAttribute("data-greyed");
    for (var i = 0; i < line.tokens.length; i++) {
      var t = line.tokens[i];
      var span = document.createElement("span");
      span.textContent = t.text;
      span.style.color = tokenColor(t);
      host.appendChild(span);
    }
    return true;
  }
  global.MystiqueBus = {
    BUS_POLL_MS: BUS_POLL_MS,
    WINDOW_S: WINDOW_S,
    REJECTS_DEGRADED: REJECTS_DEGRADED,
    REBASES_DEGRADED: REBASES_DEGRADED,
    LIVE_STALE_S: LIVE_STALE_S,
    MYSTIQUE_AGE_KEYS: MYSTIQUE_AGE_KEYS,
    C_VERDICT: C_VERDICT,
    C_MUTED: C_MUTED,
    OPACITY_GREY: OPACITY_GREY,
    UNAVAILABLE: UNAVAILABLE,
    toSample: toSample,
    createBusState: createBusState,
    stepBus: stepBus,
    buildBusLine: buildBusLine,
    tokenColor: tokenColor,
    createBusController: createBusController,
    renderBusLine: renderBusLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
