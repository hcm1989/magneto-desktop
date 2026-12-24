/**
 * v1.118 - read-only Sabretooth LED mode card (window.LedMode). Display only.
 * The GET runs in Rust (fetch_sabretooth_led_mode, zero arguments). This file has
 * no network and no token. Validator uses order-free exactKeys at top and strip
 * levels. createElement / textContent only. Own 30 s chain, paused while hidden.
 */
(function (global) {
  "use strict";
  var LED_MODE_POLL_MS = 30000;
  var TITLE = "Sabretooth LED \u00b7 mode \u00b7 read-only";
  var CAPTION = "Reported by Sabretooth over MQTT \u00b7 change modes in Home Assistant";
  var STRIP_IDS = ["asteroid-m", "outdoor"];
  var STRIP_LABELS = { "asteroid-m": "LED Asteroid M", outdoor: "LED Outdoor" };
  var TOP_KEYS = ["schema_version", "status", "status_link_down", "strips"];
  var STRIP_KEYS = ["id", "mode", "last_seen_t", "age_s", "from_retained", "stale", "rejects"];
  var MODES = ["solid", "christmas", "unknown"];
  var STATUSES = ["online", "offline"];
  var SRC_LIVE = "live";
  var SRC_RETAINED = "last known (retained)";
  var DASH = "\u2014";
  var SEP = " \u00b7 ";
  var LOADING = "loading\u2026";
  var NEVER = "never reported";
  var STALE_MARK = "STALE" + SEP + "last known";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var E_TIMEOUT = "LED mode timeout";
  var E_UNREACH = "LED mode unreachable";
  var E_BAD = "LED mode unavailable (bad payload)";
  var E_SCHEMA = "LED mode response schema not supported";
  var E_OLD_API = "LED mode needs magneto-api 0.129.0";
  var KEEP_SUFFIX = SEP + "showing last known";
  var BANNER_LINK = "API link to broker down" + SEP + "last known, all stale";
  var BANNER_OFFLINE = "Sabretooth offline" + SEP + "last known, all stale";
  var BANNER_STATUS = "Sabretooth status unknown" + SEP + "all stale";
  var HOST_ID = "led-mode";

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function schema() { return { ok: false, code: 200, error: E_SCHEMA }; }

  function fmtAge(s) {
    if (!fin(s) || s < 0) return null;
    if (s < 60) return Math.floor(s) + " s";
    if (s < 3600) return Math.floor(s / 60) + " min";
    if (s < 86400) return Math.floor(s / 3600) + " h";
    return Math.floor(s / 86400) + " d";
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function clockHms(ms) {
    var d = new Date(ms);
    if (!isFinite(d.getTime())) return null;
    return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
  }

  function normalizeStrip(e, expectId) {
    if (!exactKeys(e, STRIP_KEYS)) return null;
    if (e.id !== expectId) return null;
    if (MODES.indexOf(e.mode) < 0) return null;
    if (!(e.last_seen_t === null || fin(e.last_seen_t))) return null;
    if (!(e.age_s === null || (fin(e.age_s) && e.age_s >= 0))) return null;
    if (typeof e.from_retained !== "boolean" || typeof e.stale !== "boolean") return null;
    if (!intGe0(e.rejects)) return null;
    return {
      id: e.id,
      mode: e.mode,
      last_seen_t: e.last_seen_t,
      age_s: e.age_s,
      from_retained: e.from_retained,
      stale: e.stale,
      rejects: e.rejects,
    };
  }

  /** Strict body validator. Order-free exactKeys. Exactly asteroid-m then outdoor. */
  function normalizeLedMode(body) {
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.schema_version !== 1) {
      if (typeof body.schema_version === "number" && Number.isInteger(body.schema_version)) return schema();
      return bad();
    }
    if (!(body.status === null || STATUSES.indexOf(body.status) >= 0)) return bad();
    if (typeof body.status_link_down !== "boolean") return bad();
    if (!Array.isArray(body.strips) || body.strips.length !== 2) return bad();
    var a = normalizeStrip(body.strips[0], STRIP_IDS[0]);
    var b = normalizeStrip(body.strips[1], STRIP_IDS[1]);
    if (!a || !b) return bad();
    return {
      ok: true,
      schema_version: 1,
      status: body.status,
      status_link_down: body.status_link_down,
      strips: [a, b],
    };
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) {
      return { ok: false, code: 0, error: E_UNREACH };
    }
    var reason = v.reason;
    var code = typeof v.code === "number" ? v.code : null;
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset", error: TOKEN_UNSET };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized" || code === 401 || code === 403) {
      return { ok: false, code: 401, error: UNAUTH };
    }
    if (reason === "not_found" || code === 404) return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "http_error") {
      var n = fin(code) && Number.isInteger(code) ? code : 0;
      return { ok: false, code: n, error: "LED mode unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && code === 200) return normalizeLedMode(v.body);
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function createLedModeState() {
    return { data: null, error: null, code: null, seen: false, receivedAt: null };
  }

  /** Relays keep rule: any error keeps last good data. */
  function stepLedMode(prev, input) {
    var p = prev || createLedModeState();
    if (!input || input.ok !== true) {
      var code = input && fin(input.code) ? input.code : 0;
      var err = input && typeof input.error === "string" ? input.error : E_UNREACH;
      if (code === 401) err = UNAUTH;
      return { data: p.data, error: err, code: code, seen: true, receivedAt: p.receivedAt };
    }
    return { data: input, error: null, code: 200, seen: true, receivedAt: Date.now() };
  }

  function rowModel(strip, forceStale) {
    var known = strip.mode !== "unknown";
    var stale = forceStale || strip.stale || !known;
    var word = !known ? "UNKNOWN" : (strip.mode === "christmas" ? "CHRISTMAS" : "SOLID");
    var src = known ? (strip.from_retained ? SRC_RETAINED : SRC_LIVE) : null;
    var age = known && strip.age_s != null ? fmtAge(strip.age_s) : null;
    var ageLine = known
      ? (src + (age ? SEP + "seen " + age + " ago" : ""))
      : NEVER;
    var rejectsNote = strip.rejects > 0 ? ("rejects " + strip.rejects) : null;
    var aria = STRIP_LABELS[strip.id] + ": " + (known ? strip.mode : "unknown")
      + (src ? ", " + src : "")
      + (age ? ", seen " + age + " ago" : "")
      + (stale && known ? ", stale, last known" : "")
      + (rejectsNote ? ", " + rejectsNote : "");
    return {
      id: strip.id,
      label: STRIP_LABELS[strip.id],
      mode: strip.mode,
      word: word,
      src: src,
      age: age,
      ageLine: ageLine,
      stale: stale,
      staleText: stale && known ? STALE_MARK : null,
      dim: stale,
      rejectsNote: rejectsNote,
      aria: aria,
    };
  }

  function buildLedModeCard(state) {
    var s = state || createLedModeState();
    var d = s.data;
    if (!d) {
      var loading = !s.seen;
      return {
        title: TITLE,
        caption: CAPTION,
        stateKey: loading ? "loading" : "error",
        banner: loading ? null : { text: s.error || E_UNREACH, tone: "amber" },
        rows: [],
        empty: true,
        dimAll: false,
        foot: null,
        aria: TITLE + ": " + (loading ? "loading" : (s.error || E_UNREACH)),
        loadingText: loading ? LOADING : (s.error || E_UNREACH),
      };
    }
    var banner = null;
    var stateKey = "ok";
    var forceStale = !!s.error || d.status_link_down || d.status !== "online";
    if (s.error) {
      banner = { text: s.error + KEEP_SUFFIX, tone: "amber" };
      stateKey = "kept";
    } else if (d.status_link_down) {
      banner = { text: BANNER_LINK, tone: "amber" };
      stateKey = "link-down";
    } else if (d.status === "offline") {
      banner = { text: BANNER_OFFLINE, tone: "amber" };
      stateKey = "offline";
    } else if (d.status == null) {
      banner = { text: BANNER_STATUS, tone: "muted" };
      stateKey = "status-unknown";
    }
    var rows = d.strips.map(function (strip) { return rowModel(strip, forceStale); });
    if (stateKey === "ok") {
      var anyStaleKnown = rows.some(function (r) { return r.stale && r.mode !== "unknown"; });
      if (anyStaleKnown) stateKey = "ok-stale";
    }
    var foot = s.receivedAt != null ? ("updated " + clockHms(s.receivedAt)) : null;
    var aria = TITLE + (banner ? ": " + banner.text : "") + "; " + rows.map(function (r) { return r.aria; }).join("; ");
    return {
      title: TITLE,
      caption: CAPTION,
      stateKey: stateKey,
      banner: banner,
      rows: rows,
      empty: false,
      dimAll: !!s.error || forceStale,
      foot: foot,
      aria: aria,
      loadingText: null,
    };
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderLedModeCard(host, card) {
    if (!host || !card) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    var key = JSON.stringify(card);
    if (host.__ledModeKey === key) return false;
    host.__ledModeKey = key;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-led-mode-card", "1");
    var body = host.querySelector("[role='group']") || host.querySelector(".dlm-body");
    if (!body) {
      body = el(doc, "div", "dlm-body");
      body.setAttribute("role", "group");
      host.appendChild(body);
    }
    body.setAttribute("aria-label", card.aria || TITLE);
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (card.banner) {
      var ban = el(doc, "p", "dlm-banner" + (card.banner.tone === "amber" ? " dlm-amber" : " dlm-muted"), card.banner.text);
      body.appendChild(ban);
    }
    if (card.empty) {
      body.appendChild(el(doc, "p", "dlm-msg" + (card.stateKey === "loading" ? " dlm-grey" : " dlm-amber"), card.loadingText || LOADING));
    } else {
      for (var i = 0; i < card.rows.length; i++) {
        var r = card.rows[i];
        var row = el(doc, "div", "dlm-row" + (r.dim ? " dlm-dim" : ""));
        row.setAttribute("data-strip", r.id);
        row.setAttribute("data-mode", r.mode);
        row.setAttribute("data-stale", r.stale ? "1" : "0");
        row.setAttribute("aria-label", r.aria);
        row.appendChild(el(doc, "div", "dlm-label", r.label));
        var badgeCls = "dlm-badge";
        if (r.mode === "christmas") badgeCls += " dlm-accent";
        else if (r.mode === "unknown") badgeCls += " dlm-grey";
        else badgeCls += " dlm-neutral";
        row.appendChild(el(doc, "div", badgeCls, r.word));
        row.appendChild(el(doc, "div", "dlm-src", r.ageLine));
        if (r.staleText) row.appendChild(el(doc, "div", "dlm-stale", r.staleText));
        if (r.rejectsNote) row.appendChild(el(doc, "div", "dlm-rejects", r.rejectsNote));
        body.appendChild(row);
      }
    }
    var foot = host.querySelector(".dlm-foot");
    if (foot) {
      foot.textContent = card.foot || "";
      foot.hidden = !card.foot;
    }
    return true;
  }

  function createLedModeController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createLedModeState();
    var timer;
    var gen = 0;
    var inflight = false;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      if (stopped || hidden() || inflight) return;
      inflight = true;
      var id = ++gen;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = fromInvoke(null); }
      inflight = false;
      if (id !== gen || stopped) return;
      state = stepLedMode(state, input);
      opts.onCard(buildLedModeCard(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, LED_MODE_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; gen += 1; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  global.LedMode = {
    LED_MODE_POLL_MS: LED_MODE_POLL_MS,
    TITLE: TITLE,
    CAPTION: CAPTION,
    STRIP_IDS: STRIP_IDS,
    TOP_KEYS: TOP_KEYS,
    STRIP_KEYS: STRIP_KEYS,
    exactKeys: exactKeys,
    normalizeLedMode: normalizeLedMode,
    fromInvoke: fromInvoke,
    createLedModeState: createLedModeState,
    stepLedMode: stepLedMode,
    buildLedModeCard: buildLedModeCard,
    renderLedModeCard: renderLedModeCard,
    createLedModeController: createLedModeController,
    fmtAge: fmtAge,
  };
})(typeof window !== "undefined" ? window : globalThis);
