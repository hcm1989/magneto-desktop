/**
 * v0.99 — read-only load-shed DRY-RUN line (window.SentinelLoadshed). Display only.
 * Same model + controller as magneto-web lib/loadshed.mjs, plus a textContent renderer.
 */
(function (global) {
  "use strict";
  // Display only. Input = the existing GET /loadshed/dryrun snapshot (magneto-api app/mqtt_cache.py:862-879,
  // app/loadshed.py:263-271). Nothing here can switch anything: no writes, no publish, no command path.
  var LOADSHED_POLL_MS = 5000; // = magneto-api EVENTS_TICK_S 5 s (app/mqtt_cache.py:407); own chain, never the 12 s tick
  var STALE_AFTER_MS = 15000;
  var OFFLINE_AFTER_MS = 60000;
  var RESTORE_SHOW_MS = 30000;
  var FLAP_CAP = 6; // MAX_SHEDS_PER_HOUR (app/loadshed_config.py:28)
  var C_ON = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var OPACITY_GREY = 0.45;
  var PREFIX = "Load-shed (dry run)";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TOOLTIP = "Load-shed dry run (read-only display). Shows what magneto-api would do; nothing is switched (no command path).";
  var HELD_TEXT = {
    no_table: "no priority table",
    link_down: "MQTT link down",
    sabretooth_offline: "Sabretooth offline or inputs missing",
    mode_manual: "Sentinel in manual",
    mode_unknown: "Sentinel mode unknown",
    power_stale: "Mystique power stale",
    flap_cap: "hourly cap (6) reached",
  };
  var ERR_TEXT = {
    offline: "unavailable (Magneto API offline)",
    unauthorized: "unavailable (unauthorized \u2014 check MAGNETO_API_TOKEN)",
    token: "unavailable (API token not configured)",
    waiting: "waiting (API 503)",
  };

  function kLabel(k) {
    return typeof k === "string" && /^k[1-9]$/.test(k) ? "K" + k.slice(1) : "?";
  }

  function fmtW(v) {
    if (typeof v !== "number" || !isFinite(v)) return DASH;
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + " W";
  }

  function shedList(b) {
    return Array.isArray(b && b.would_shed) ? b.would_shed.filter(function (k) { return typeof k === "string"; }) : [];
  }

  /** Snapshot -> {key, text, on}. on: true plain grey-white, null muted grey. */
  function describe(b) {
    if (!b || typeof b !== "object") return { key: "bad", text: "unavailable (bad reply)", on: null };
    if (b.mode !== "dryrun") {
      return b.config_error === "bad_mode"
        ? { key: "off:bad_mode", text: "off (MAGNETO_LOADSHED not off/dryrun)", on: null }
        : { key: "off", text: "off (MAGNETO_LOADSHED off)", on: null };
    }
    var g = b.gate;
    if (g === "boot") return { key: "boot", text: "starting \u2026", on: null };
    if (g === "no_table" && b.config_error === "bad_table") return { key: "held:bad_table", text: "held: priority table invalid", on: null };
    if (g !== "ok") return { key: "held:" + g, text: "held: " + (HELD_TEXT[g] || String(g)), on: null };
    var n = typeof b.sheds_last_hour === "number" ? b.sheds_last_hour : 0;
    // flap_cap is event-only (app/loadshed.py:172-173); the snapshot keeps gate "ok" -> inferred here.
    if (b.raised === true && n >= FLAP_CAP) return { key: "held:flap_cap", text: "held: " + HELD_TEXT.flap_cap, on: null };
    var ws = shedList(b);
    if (!ws.length) return { key: "ready", text: "ready" + SEP + "nothing would shed", on: true };
    return {
      key: "shed:" + ws.join(","),
      text: "would shed " + ws.map(kLabel).join(", ") + SEP + "by W " + (b.by === "W" ? fmtW(b.value) : DASH) + SEP + n + " this hour",
      on: true,
    };
  }

  function createLoadshedState() {
    return { seen: false, last: null, lastOkAt: null, err: null, restore: null };
  }

  /** input: {ok:true, body} | {ok:false, kind:"offline"|"unauthorized"|"token"|"waiting"}; now in ms. */
  function stepLoadshed(prev, input, now) {
    var p = prev || createLoadshedState();
    if (!input || input.ok !== true) {
      var kind = input && ERR_TEXT[input.kind] ? input.kind : "offline";
      return { seen: true, last: p.last, lastOkAt: p.lastOkAt, err: kind, restore: p.restore };
    }
    var b = input.body;
    var d = describe(b);
    var restore = p.restore;
    if (restore && (d.key !== restore.baseKey || now - restore.at >= RESTORE_SHOW_MS)) restore = null;
    var a = p.last;
    // A K that left would_shed between two dry-run polls = would restore (restore pops the last, app/loadshed.py:212).
    // Never across boot / mode / table change (engine rebuilt, app/mqtt_cache.py:785-788).
    if (a && b && a.mode === "dryrun" && b.mode === "dryrun" && a.gate !== "boot" && b.gate === "ok" && a.table_n === b.table_n) {
      var cur = shedList(b);
      var gone = shedList(a).filter(function (k) { return cur.indexOf(k) === -1; }).reverse();
      if (gone.length) restore = { ks: gone, at: now, baseKey: d.key };
    }
    return { seen: true, last: b, lastOkAt: now, err: null, restore: restore };
  }

  function mkLine(rest, on, greyed) {
    var tokens = [{ text: PREFIX, on: null }];
    if (rest) tokens.push({ text: SEP + rest, on: on });
    return { tokens: tokens, greyed: greyed, text: tokens.map(function (t) { return t.text; }).join(""), title: TOOLTIP };
  }

  /** {tokens:[{text,on}], greyed, text, title}. Greys only. Every line starts "Load-shed (dry run)". */
  function buildLoadshedLine(state, now) {
    var s = state || createLoadshedState();
    if (!s.seen) return { tokens: [{ text: PREFIX + " \u2026", on: null }], greyed: false, text: PREFIX + " \u2026", title: TOOLTIP };
    var base = function () {
      if (s.restore && now - s.restore.at < RESTORE_SHOW_MS) {
        return { text: "would restore " + s.restore.ks.map(kLabel).join(", "), on: true };
      }
      return describe(s.last);
    };
    if (s.err) {
      var age = s.lastOkAt == null ? null : now - s.lastOkAt;
      if (s.err === "unauthorized" || s.err === "token" || age == null || age > OFFLINE_AFTER_MS) {
        return mkLine(ERR_TEXT[s.err], null, true);
      }
      var d0 = base();
      if (age <= STALE_AFTER_MS) return mkLine(d0.text, d0.on, false);
      return mkLine(d0.text + SEP + "last update " + Math.round(age / 1000) + " s ago", null, true);
    }
    var d = base();
    return mkLine(d.text, d.on, false);
  }

  function tokenColor(t) {
    return t.on === true ? C_ON : C_MUTED;
  }

  /**
   * Own setTimeout chain (never the 12 s tick, never magneto-refresh): fetch at start, then every
   * LOADSHED_POLL_MS; paused while hidden; one fetch on visible; out-of-order replies dropped.
   */
  function createLoadshedController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createLoadshedState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = { ok: false, kind: "offline" }; }
      if (id !== seq || stopped) return;
      var now = nowFn();
      state = stepLoadshed(state, input, now);
      opts.onLine(buildLoadshedLine(state, now), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, LOADSHED_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  /** textContent / createElement only. Identical text -> no DOM write. */
  function renderLoadshedLine(host, line) {
    if (!host || !line) return false;
    var key = line.text + (line.greyed ? "|g" : "");
    if (host.__loadshedKey === key) return false;
    host.__loadshedKey = key;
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

  global.SentinelLoadshed = {
    LOADSHED_POLL_MS: LOADSHED_POLL_MS,
    STALE_AFTER_MS: STALE_AFTER_MS,
    OFFLINE_AFTER_MS: OFFLINE_AFTER_MS,
    RESTORE_SHOW_MS: RESTORE_SHOW_MS,
    FLAP_CAP: FLAP_CAP,
    C_ON: C_ON,
    C_MUTED: C_MUTED,
    OPACITY_GREY: OPACITY_GREY,
    PREFIX: PREFIX,
    HELD_TEXT: HELD_TEXT,
    ERR_TEXT: ERR_TEXT,
    kLabel: kLabel,
    fmtW: fmtW,
    describe: describe,
    createLoadshedState: createLoadshedState,
    stepLoadshed: stepLoadshed,
    buildLoadshedLine: buildLoadshedLine,
    tokenColor: tokenColor,
    createLoadshedController: createLoadshedController,
    renderLoadshedLine: renderLoadshedLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
