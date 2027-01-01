/**
 * v1.121 - read-only Sabretooth link-health transitions card (window.LinkHealthTransitions).
 * Display only. The GET runs in Rust (fetch_sabretooth_link_health_transitions).
 * This file has no network and no token. Validator uses order-free exactKeys at
 * every object level. createElement / textContent only. Own 30 s chain, paused
 * while hidden. parseIso / fmtDur are read lazily from global.LinkHealth, with a
 * local fallback so the module can load before link-health.js.
 */
(function (global) {
  "use strict";
  var TRANSITIONS_POLL_MS = 30000;
  var WINDOW_DEFAULT = 86400;
  var WINDOW_MIN = 60;
  var WINDOW_MAX = 86400;
  var LIMIT_DEFAULT = 200;
  var LIMIT_MIN = 1;
  var LIMIT_MAX = 500;
  var LISBON = "Europe/Lisbon";
  var LISBON_LABEL = " (Lisbon)";
  var SOURCE = "sabretooth_link_ring";
  var ORDER = "newest_first";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var ARROW = "\u2192";
  var TITLE = "Sabretooth link \u00b7 transitions \u00b7 read-only";
  var CAPTION = "Memory-only ring (resets on API restart; LWT can arrive up to ~45 s after loss).";
  var LOADING = "loading\u2026";
  var WAITING = "waiting for first Sabretooth status";
  var EMPTY_WINDOW = "no transitions in this window";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var E_OLD_API = "link-health transitions need magneto-api 0.130.0";
  var E_BAD = "link-health transitions unavailable (bad payload)";
  var E_SCHEMA = "link-health transitions: unsupported schema";
  var E_TIMEOUT = "link-health transitions timeout";
  var E_UNREACH = "link-health transitions unreachable";
  var E_422 = "link-health transitions: query rejected by the API (HTTP 422)";
  var STATES = ["online", "offline", "stale", "unknown"];
  var REASONS = ["never_seen", "api_mqtt_link_down", "not_seen_since_reconnect"];
  var VALID_KINDS = ["flip_online", "flip_offline", "baseline_online", "baseline_offline", "api_down", "api_up"];
  var COUNTED_KINDS = ["flip_online", "flip_offline"];
  var FROM_TO = ["online", "offline", "unknown"];
  var WINDOW_PRESETS = [
    { id: "15m", windowS: 900, text: "15m" },
    { id: "1h", windowS: 3600, text: "1h" },
    { id: "6h", windowS: 21600, text: "6h" },
    { id: "24h", windowS: 86400, text: "24h" },
  ];
  var LIMIT_PRESETS = [
    { id: "50", limit: 50, text: "50" },
    { id: "200", limit: 200, text: "200" },
    { id: "500", limit: 500, text: "500" },
  ];
  var TOP_KEYS = ["schema_version", "source", "topic", "as_of", "as_of_t", "state", "stale_reason", "window_s", "limit", "covered_s", "complete", "total_in_window", "returned", "truncated", "limit_truncated", "ring_truncated", "order", "counter", "api_mqtt", "ring", "transitions"];
  var COUNTER_KEYS = ["boot_t", "start", "uptime_s", "first_status_at", "memory_only", "reset_on_restart"];
  var API_MQTT_KEYS = ["link", "down_for_s", "grace_s", "disconnects_total"];
  var RING_KEYS = ["cap", "kept", "truncated_24h"];
  var ITEM_KEYS = ["seq", "at", "t", "age_s", "kind", "counted", "from_state", "to_state", "api_down_before", "api_down_after"];
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function intGe1(v) { return typeof v === "number" && Number.isInteger(v) && v >= 1; }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function parseIsoLocal(s) {
    if (typeof s !== "string" || s.length > 40) return null;
    var m = ISO_RE.exec(s);
    if (!m) return null;
    var mo = Number(m[2]);
    if (mo < 1 || mo > 12) return null;
    if (Number(m[4]) > 23 || Number(m[5]) > 59) return null;
    return { date: m[1] + "-" + m[2] + "-" + m[3], day: Number(m[3]) + " " + MONTHS[mo - 1], hm: m[4] + ":" + m[5],
      off: m[6] === undefined ? null : m[6] === "Z" ? "+00:00" : m[6] };
  }
  function parseIso(s) {
    var LH = global.LinkHealth;
    if (LH && typeof LH.parseIso === "function") return LH.parseIso(s);
    return parseIsoLocal(s);
  }
  function fmtDurLocal(s) {
    if (!fin(s) || s < 0) return DASH;
    if (s < 60) return Math.round(s) + " s";
    if (s < 3600) return Math.round(s / 60) + " min";
    var h = Math.floor(s / 3600), mi = Math.round((s - h * 3600) / 60);
    if (mi === 60) { h += 1; mi = 0; }
    return h + " h" + (mi ? " " + (mi < 10 ? "0" : "") + mi + " min" : "");
  }
  function fmtDur(s) {
    var LH = global.LinkHealth;
    if (LH && typeof LH.fmtDur === "function") return LH.fmtDur(s);
    return fmtDurLocal(s);
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function schema() { return { ok: false, code: 200, error: E_SCHEMA }; }
  function countedOf(kind) { return kind === "flip_online" || kind === "flip_offline"; }

  function normItem(row, prevSeq) {
    if (!exactKeys(row, ITEM_KEYS)) return null;
    if (!intGe1(row.seq)) return null;
    if (prevSeq !== null && !(row.seq < prevSeq)) return null;
    if (!parseIso(row.at)) return null;
    if (!fin(row.t)) return null;
    if (!fin(row.age_s) || row.age_s < 0) return null;
    if (VALID_KINDS.indexOf(row.kind) < 0) return null;
    if (typeof row.counted !== "boolean" || row.counted !== countedOf(row.kind)) return null;
    if (FROM_TO.indexOf(row.from_state) < 0 || FROM_TO.indexOf(row.to_state) < 0) return null;
    if (typeof row.api_down_before !== "boolean" || typeof row.api_down_after !== "boolean") return null;
    return {
      seq: row.seq, at: row.at, t: row.t, age_s: row.age_s, kind: row.kind, counted: row.counted,
      from_state: row.from_state, to_state: row.to_state,
      api_down_before: row.api_down_before, api_down_after: row.api_down_after,
    };
  }

  function normalizeLinkHealthTransitions(body, expectedWindowS, expectedLimit) {
    if (!obj(body)) return bad();
    if (!Number.isInteger(body.schema_version)) return bad();
    if (body.schema_version !== 1) return schema();
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.source !== SOURCE) return bad();
    if (typeof body.topic !== "string" || body.topic.length < 1 || body.topic.length > 128) return bad();
    if (!parseIso(body.as_of) || !fin(body.as_of_t)) return bad();
    if (STATES.indexOf(body.state) < 0) return bad();
    if (!(body.stale_reason === null || REASONS.indexOf(body.stale_reason) >= 0)) return bad();
    if (body.state === "unknown" && body.stale_reason !== "never_seen") return bad();
    if (body.state === "stale" && body.stale_reason !== "api_mqtt_link_down" && body.stale_reason !== "not_seen_since_reconnect") return bad();
    if ((body.state === "online" || body.state === "offline") && body.stale_reason !== null) return bad();
    if (!Number.isInteger(body.window_s) || body.window_s < WINDOW_MIN || body.window_s > WINDOW_MAX) return bad();
    if (!Number.isInteger(body.limit) || body.limit < LIMIT_MIN || body.limit > LIMIT_MAX) return bad();
    if (expectedWindowS != null && body.window_s !== expectedWindowS) return bad();
    if (expectedLimit != null && body.limit !== expectedLimit) return bad();
    if (!fin(body.covered_s) || body.covered_s < 0) return bad();
    if (typeof body.complete !== "boolean") return bad();
    if (!intGe0(body.total_in_window) || !intGe0(body.returned)) return bad();
    if (body.returned > body.limit || body.returned > body.total_in_window) return bad();
    if (typeof body.truncated !== "boolean" || typeof body.limit_truncated !== "boolean" || typeof body.ring_truncated !== "boolean") return bad();
    if (body.truncated !== (body.limit_truncated || body.ring_truncated)) return bad();
    if (body.order !== ORDER) return bad();
    var c = body.counter, a = body.api_mqtt, r = body.ring, items = body.transitions;
    if (!exactKeys(c, COUNTER_KEYS) || !exactKeys(a, API_MQTT_KEYS) || !exactKeys(r, RING_KEYS)) return bad();
    if (!fin(c.boot_t) || !parseIso(c.start) || !fin(c.uptime_s) || c.uptime_s < 0) return bad();
    if (!(c.first_status_at === null || parseIso(c.first_status_at))) return bad();
    if (c.memory_only !== true || c.reset_on_restart !== true) return bad();
    if (a.link !== "up" && a.link !== "down") return bad();
    if (!(a.down_for_s === null || (fin(a.down_for_s) && a.down_for_s >= 0))) return bad();
    if ((a.link === "up") !== (a.down_for_s === null)) return bad();
    if (!fin(a.grace_s) || a.grace_s < 0) return bad();
    if (!intGe0(a.disconnects_total)) return bad();
    if (!intGe1(r.cap) || !intGe0(r.kept) || r.kept > r.cap) return bad();
    if (typeof r.truncated_24h !== "boolean") return bad();
    if (!Array.isArray(items) || items.length !== body.returned) return bad();
    var out = [], prev = null, i, row;
    for (i = 0; i < items.length; i++) {
      row = normItem(items[i], prev);
      if (!row) return bad();
      prev = row.seq;
      out.push(row);
    }
    return {
      ok: true,
      schema_version: 1,
      source: SOURCE,
      topic: body.topic,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      state: body.state,
      stale_reason: body.stale_reason,
      window_s: body.window_s,
      limit: body.limit,
      covered_s: body.covered_s,
      complete: body.complete,
      total_in_window: body.total_in_window,
      returned: body.returned,
      truncated: body.truncated,
      limit_truncated: body.limit_truncated,
      ring_truncated: body.ring_truncated,
      order: ORDER,
      counter: {
        boot_t: c.boot_t, start: c.start, uptime_s: c.uptime_s, first_status_at: c.first_status_at,
        memory_only: true, reset_on_restart: true,
      },
      api_mqtt: { link: a.link, down_for_s: a.down_for_s, grace_s: a.grace_s, disconnects_total: a.disconnects_total },
      ring: { cap: r.cap, kept: r.kept, truncated_24h: r.truncated_24h },
      transitions: out,
    };
  }

  function fromInvoke(v, expectedWindowS, expectedLimit) {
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
    if (reason === "invalid_window" || reason === "invalid_limit" || code === 422) {
      return { ok: false, code: 422, error: E_422 };
    }
    if (reason === "http_error") {
      var n = fin(code) && Number.isInteger(code) ? code : 0;
      if (n === 422) return { ok: false, code: 422, error: E_422 };
      return { ok: false, code: n, error: "link-health transitions unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && code === 200) return normalizeLinkHealthTransitions(v.body, expectedWindowS, expectedLimit);
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function lisbonStamp(epochS) {
    if (!fin(epochS)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: LISBON, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date(epochS * 1000)) + LISBON_LABEL;
    } catch (e) {
      return null;
    }
  }

  function createTransitionsState() {
    return { data: null, error: null, code: null, seen: false, windowS: WINDOW_DEFAULT, limit: LIMIT_DEFAULT, kept: false };
  }

  function clearTransitionsQuery(prev, windowS, limit) {
    return { data: null, error: null, code: null, seen: false, windowS: windowS, limit: limit, kept: false };
  }

  function stepTransitions(prev, input) {
    var p = prev || createTransitionsState();
    if (!input || input.ok !== true) {
      var code = input && fin(input.code) ? input.code : 0;
      var err = input && typeof input.error === "string" ? input.error : E_UNREACH;
      if (code === 401) err = UNAUTH;
      if (input && input.kind === "token_unset") err = TOKEN_UNSET;
      return { data: p.data, error: err, code: code, seen: true, windowS: p.windowS, limit: p.limit, kept: !!p.data };
    }
    return { data: input, error: null, code: 200, seen: true, windowS: p.windowS, limit: p.limit, kept: false };
  }

  function rowView(item) {
    var stamp = lisbonStamp(item.t) || DASH;
    var age = fmtDur(item.age_s);
    var counted = item.counted ? "counted" : "uncounted";
    var trans = item.from_state + " " + ARROW + " " + item.to_state;
    var apiDown = item.api_down_before || item.api_down_after;
    var text = "#" + item.seq + SEP + stamp + SEP + age + " ago" + SEP + item.kind + SEP + counted + SEP + trans + (apiDown ? SEP + "api_down" : "");
    return {
      seq: item.seq, kind: item.kind, counted: item.counted, stamp: stamp, age: age,
      from_state: item.from_state, to_state: item.to_state, apiDown: apiDown, text: text,
      aria: "seq " + item.seq + ", " + item.kind + ", " + counted + ", " + item.from_state + " to " + item.to_state,
    };
  }

  function buildTransitionsCard(state) {
    var s = state || createTransitionsState();
    var d = s.data;
    var windows = WINDOW_PRESETS.map(function (p) {
      return { id: p.id, windowS: p.windowS, text: p.text, pressed: s.windowS === p.windowS };
    });
    var limits = LIMIT_PRESETS.map(function (p) {
      return { id: p.id, limit: p.limit, text: p.text, pressed: s.limit === p.limit };
    });
    var base = {
      title: TITLE, caption: CAPTION, windowS: s.windowS, limit: s.limit,
      windows: windows, limits: limits, badges: [], summary: null, rows: [],
      message: null, error: null, kept: false, dim: false, loading: false, empty: true,
      stateKey: "loading", aria: TITLE,
    };
    if (!d) {
      if (!s.seen) {
        base.loading = true;
        base.message = LOADING;
        base.stateKey = "loading";
        base.aria = TITLE + SEP + LOADING;
        return base;
      }
      base.error = s.error || E_UNREACH;
      base.message = base.error;
      base.stateKey = "error";
      base.badges = [{ id: "error", text: "error" }];
      base.aria = TITLE + SEP + base.error;
      return base;
    }
    var badges = [];
    badges.push({ id: d.state, text: d.state });
    if (d.stale_reason !== null) badges.push({ id: "stale_reason", text: "stale: " + d.stale_reason });
    if (d.api_mqtt.link === "down") badges.push({ id: "link_down", text: "link_down (" + fmtDur(d.api_mqtt.down_for_s) + ")" });
    if (d.limit_truncated) badges.push({ id: "limit_truncated", text: "showing " + d.returned + " of " + d.total_in_window });
    if (d.ring_truncated) badges.push({ id: "ring_truncated", text: "ring cap " + d.ring.cap + " evicted older events" });
    if (d.truncated) badges.push({ id: "truncated", text: "truncated" });
    var cold = d.state === "unknown" && d.stale_reason === "never_seen" && d.covered_s === 0;
    var emptyWin = !cold && d.total_in_window === 0;
    if (cold) badges.push({ id: "cold_start", text: "cold_start" });
    if (emptyWin) badges.push({ id: "empty", text: "empty" });
    if (s.kept) badges.push({ id: "kept", text: "kept" });
    if (s.error) badges.push({ id: "error", text: "error" });
    var summary = d.returned + " / " + d.total_in_window + " in " + d.window_s + " s" + SEP +
      "covered " + fmtDur(d.covered_s) + " (" + (d.complete ? "complete" : "building") + ")" + SEP +
      "ring " + d.ring.kept + "/" + d.ring.cap;
    var rows = [];
    var i;
    for (i = 0; i < d.transitions.length; i++) rows.push(rowView(d.transitions[i]));
    var message = null;
    if (cold) message = WAITING;
    else if (emptyWin) message = EMPTY_WINDOW;
    var error = s.error || null;
    var stateKey = s.error ? "kept" : cold ? "cold_start" : emptyWin ? "empty" : d.state;
    var aria = TITLE + SEP + d.state + (message ? SEP + message : "") + SEP + summary + (error ? SEP + error : "");
    return {
      title: TITLE, caption: CAPTION, windowS: s.windowS, limit: s.limit,
      windows: windows, limits: limits, badges: badges, summary: summary, rows: rows,
      message: message, error: error, kept: !!s.kept, dim: !!s.error, loading: false, empty: false,
      stateKey: stateKey, aria: aria,
    };
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderTransitionsCard(host, card) {
    if (!host || !card) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-link-health-transitions", "1");
    var body = host.querySelector("[role='group']") || host.querySelector(".lht-body");
    if (!body) {
      body = el(doc, "div", "lht-body");
      body.setAttribute("role", "group");
      host.appendChild(body);
    }
    body.setAttribute("aria-label", card.aria || TITLE);
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    var presets = el(doc, "div", "lht-presets");
    presets.setAttribute("role", "group");
    presets.setAttribute("aria-label", "Transitions query presets");
    var i, btn;
    for (i = 0; i < card.windows.length; i++) {
      btn = el(doc, "button", "lht-preset", card.windows[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-window-preset", String(card.windows[i].windowS));
      btn.setAttribute("aria-pressed", card.windows[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    for (i = 0; i < card.limits.length; i++) {
      btn = el(doc, "button", "lht-preset", card.limits[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-limit-preset", String(card.limits[i].limit));
      btn.setAttribute("aria-pressed", card.limits[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    body.appendChild(presets);
    if (card.error) body.appendChild(el(doc, "p", "lht-banner lht-amber", card.error));
    if (card.badges && card.badges.length) {
      var badges = el(doc, "div", "lht-badges");
      for (i = 0; i < card.badges.length; i++) {
        badges.appendChild(el(doc, "span", "lht-badge", card.badges[i].text));
      }
      body.appendChild(badges);
    }
    if (card.summary) body.appendChild(el(doc, "p", "lht-summary", card.summary));
    if (card.message) body.appendChild(el(doc, "p", "lht-msg" + (card.loading ? " lht-grey" : " lht-amber"), card.message));
    var wrap = el(doc, "div", "lht-rows" + (card.dim ? " lht-dim" : ""));
    for (i = 0; i < card.rows.length; i++) {
      var r = card.rows[i];
      var row = el(doc, "div", "lht-row" + (card.dim ? " lht-dim" : ""));
      row.setAttribute("data-seq", String(r.seq));
      row.setAttribute("data-kind", r.kind);
      row.setAttribute("aria-label", r.aria);
      row.appendChild(el(doc, "span", "lht-seq", "#" + r.seq));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-stamp", r.stamp));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-age", r.age + " ago"));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-kind", r.kind));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-counted", r.counted ? "counted" : "uncounted"));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-trans", r.from_state + " " + ARROW + " " + r.to_state));
      if (r.apiDown) {
        row.appendChild(el(doc, "span", "lht-sep", SEP));
        row.appendChild(el(doc, "span", "lht-apidown", "api_down"));
      }
      wrap.appendChild(row);
    }
    body.appendChild(wrap);
    return true;
  }

  function createTransitionsPoller(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createTransitionsState();
    var timer;
    var gen = 0;
    var inflight = false;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() { opts.onCard(buildTransitionsCard(state), state); }

    async function issue() {
      if (stopped || hidden() || inflight) return;
      inflight = true;
      var id = ++gen;
      var input;
      try { input = await opts.fetchFn(state.windowS, state.limit); } catch (e) { input = fromInvoke(null); }
      if (id !== gen || stopped) return;
      inflight = false;
      state = stepTransitions(state, input);
      emit();
    }

    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await issue();
        schedule();
      }, TRANSITIONS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await issue(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };

    function bumpAndClear(windowS, limit) {
      gen += 1;
      inflight = false;
      state = clearTransitionsQuery(state, windowS, limit);
      emit();
    }

    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; gen += 1; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      selectWindow: function (windowS) {
        var n = typeof windowS === "number" ? windowS : Number(windowS);
        if (!Number.isInteger(n) || n < WINDOW_MIN || n > WINDOW_MAX) return;
        bumpAndClear(n, state.limit);
        return kick();
      },
      selectLimit: function (limit) {
        var n = typeof limit === "number" ? limit : Number(limit);
        if (!Number.isInteger(n) || n < LIMIT_MIN || n > LIMIT_MAX) return;
        bumpAndClear(state.windowS, n);
        return kick();
      },
      getState: function () { return state; },
      get gen() { return gen; },
    };
  }

  global.LinkHealthTransitions = {
    TRANSITIONS_POLL_MS: TRANSITIONS_POLL_MS,
    WINDOW_DEFAULT: WINDOW_DEFAULT, WINDOW_MIN: WINDOW_MIN, WINDOW_MAX: WINDOW_MAX,
    LIMIT_DEFAULT: LIMIT_DEFAULT, LIMIT_MIN: LIMIT_MIN, LIMIT_MAX: LIMIT_MAX,
    TITLE: TITLE, CAPTION: CAPTION, TOP_KEYS: TOP_KEYS, COUNTER_KEYS: COUNTER_KEYS,
    API_MQTT_KEYS: API_MQTT_KEYS, RING_KEYS: RING_KEYS, ITEM_KEYS: ITEM_KEYS,
    VALID_KINDS: VALID_KINDS, COUNTED_KINDS: COUNTED_KINDS,
    WINDOW_PRESETS: WINDOW_PRESETS, LIMIT_PRESETS: LIMIT_PRESETS,
    E_422: E_422, E_UNREACH: E_UNREACH, E_TIMEOUT: E_TIMEOUT, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_OLD_API: E_OLD_API,
    exactKeys: exactKeys, normalizeLinkHealthTransitions: normalizeLinkHealthTransitions,
    fromInvoke: fromInvoke, createTransitionsState: createTransitionsState,
    clearTransitionsQuery: clearTransitionsQuery, stepTransitions: stepTransitions,
    buildTransitionsCard: buildTransitionsCard, renderTransitionsCard: renderTransitionsCard,
    createTransitionsPoller: createTransitionsPoller, lisbonStamp: lisbonStamp, fmtDur: fmtDur,
  };
})(typeof window !== "undefined" ? window : globalThis);
