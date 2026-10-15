/**
 * v0.93 — read-only Sentinel inputs K1–K9 + manual/auto (window.SentinelInputs). Display only.
 * Same model + controller as magneto-web lib/inputs.mjs, plus a textContent renderer.
 */
(function (global) {
  "use strict";
  // Existing leaves only (asteroid-m@5b63b7b contracts/mqtt.md L114 k1..k9, L118 manual,
  // L119 auto; liveness L11 sabretooth/status). ON = active-LOW input asserted (L108): shown as
  // "Kn on" (input state), never "closed". Never relay/{nn}/state. Read-only: no writes of any kind.
  // Publish-on-change, no periodic republish (sabretooth sentinel.cpp:245-246) → no age / TTL logic.
  var INPUTS_POLL_MS = 5000;
  var K_KEYS = ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9"];
  var C_ON = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var OPACITY_GREY = 0.45;
  var UNAVAILABLE = "inputs unavailable";
  var DASH = "\u2014";
  var SEP = " \u00b7 ";
  var TOOLTIP = "Sentinel inputs (read-only). Inputs publish on change; a failed expander read keeps the last value (sabretooth sentinel.cpp:125-134).";

  function onOff(v) {
    return v === "ON" || v === "OFF" ? v : null;
  }

  /** manual ON + auto OFF → manual; auto ON + manual OFF → auto; both same → unknown; missing → —. */
  function deriveMode(manual, auto) {
    var m = onOff(manual);
    var a = onOff(auto);
    if (m == null || a == null) return DASH;
    if (m === "ON" && a === "OFF") return "manual";
    if (a === "ON" && m === "OFF") return "auto";
    return "unknown";
  }

  function createInputsState() {
    var leaves = {};
    for (var i = 0; i < K_KEYS.length; i++) leaves[K_KEYS[i]] = null;
    leaves.manual = null;
    leaves.auto = null;
    return { leaves: leaves, status: null, linkDown: false, unavailable: false, seen: false };
  }

  /**
   * One poll. input: {ok:true, status:"online"|"offline"|null, status_link_down:bool,
   *   leaves:{k1..k9, manual, auto: "ON"|"OFF"|null}, link_down:[leaf names that answered 504]}
   * | {ok:false}. A 504 (API link down) keeps that leaf's last known value; 503 → null (—).
   */
  function stepInputs(prev, input) {
    var p = prev || createInputsState();
    if (!input || input.ok !== true) {
      return { leaves: p.leaves, status: p.status, linkDown: p.linkDown, unavailable: true, seen: true };
    }
    var names = K_KEYS.concat(["manual", "auto"]);
    var link = Array.isArray(input.link_down) ? input.link_down : [];
    var src = input.leaves && typeof input.leaves === "object" ? input.leaves : {};
    var leaves = {};
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      leaves[n] = link.indexOf(n) !== -1 ? p.leaves[n] : onOff(src[n]);
    }
    var status = input.status === "online" || input.status === "offline" ? input.status : null;
    var linkDown = input.status_link_down === true || link.length > 0;
    return { leaves: leaves, status: status, linkDown: linkDown, unavailable: false, seen: true };
  }

  function word(v) {
    return v === "ON" ? "on" : v === "OFF" ? "off" : DASH;
  }

  /** {tokens:[{text,on}], greyed, text, mode, title}. on: true plain, false/null muted. Never red/amber. */
  function buildInputsLine(state) {
    var s = state || createInputsState();
    if (s.unavailable) {
      return { tokens: [{ text: UNAVAILABLE, on: null }], greyed: false, text: UNAVAILABLE, mode: null, title: TOOLTIP };
    }
    var tokens = [{ text: "Inputs ", on: null }];
    for (var i = 0; i < K_KEYS.length; i++) {
      var v = s.leaves[K_KEYS[i]];
      if (i > 0) tokens.push({ text: SEP, on: null });
      tokens.push({ text: "K" + (i + 1) + " " + word(v), on: v === "ON" ? true : v === "OFF" ? false : null });
    }
    var mode = deriveMode(s.leaves.manual, s.leaves.auto);
    tokens.push({ text: "   ", on: null });
    tokens.push({ text: "manual " + word(s.leaves.manual), on: s.leaves.manual === "ON" ? true : s.leaves.manual === "OFF" ? false : null });
    tokens.push({ text: SEP, on: null });
    tokens.push({ text: "auto " + word(s.leaves.auto), on: s.leaves.auto === "ON" ? true : s.leaves.auto === "OFF" ? false : null });
    tokens.push({ text: " \u2192 " + mode, on: mode === "manual" || mode === "auto" ? true : null });
    var greyed = s.linkDown || s.status === "offline";
    if (s.linkDown) tokens.push({ text: " \u00b7 link down, last known", on: null });
    else if (s.status === "offline") tokens.push({ text: " \u00b7 Sabretooth offline, last known", on: null });
    var text = tokens.map(function (t) { return t.text; }).join("");
    return { tokens: tokens, greyed: greyed, text: text, mode: mode, title: TOOLTIP };
  }

  function tokenColor(t) {
    return t.on === true ? C_ON : C_MUTED;
  }

  /**
   * Own setTimeout chain (never the 12 s tick): fetch at start, then every INPUTS_POLL_MS; paused
   * while hidden; one fetch on visible; out-of-order replies dropped.
   */
  function createInputsController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createInputsState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = null; }
      if (id !== seq || stopped) return;
      state = stepInputs(state, input);
      opts.onLine(buildInputsLine(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, INPUTS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      refresh: kick,
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  /** textContent / createElement only — never innerHTML. Identical text → no DOM write. */
  function renderInputsLine(host, line) {
    if (!host || !line) return false;
    var key = line.text + (line.greyed ? "|g" : "");
    if (host.__inputsKey === key) return false;
    host.__inputsKey = key;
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

  global.SentinelInputs = {
    INPUTS_POLL_MS: INPUTS_POLL_MS,
    K_KEYS: K_KEYS,
    C_ON: C_ON,
    C_MUTED: C_MUTED,
    OPACITY_GREY: OPACITY_GREY,
    UNAVAILABLE: UNAVAILABLE,
    onOff: onOff,
    deriveMode: deriveMode,
    createInputsState: createInputsState,
    stepInputs: stepInputs,
    buildInputsLine: buildInputsLine,
    tokenColor: tokenColor,
    createInputsController: createInputsController,
    renderInputsLine: renderInputsLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
