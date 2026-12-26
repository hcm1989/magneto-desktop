/**
 * v1.124 - read-only Mystique power continuity gaps card (window.PowerContinuityGaps).
 * Display only. The GET runs in Rust (fetch_mystique_power_continuity_gaps).
 * This file has no network and no token. Validator uses order-free exactKeys at
 * every object level. createElement / textContent only. Own 30 s chain, paused
 * while hidden. parseIso is local so the module can load before link-health.js.
 */
(function (global) {
  "use strict";
  var GAPS_POLL_MS = 30000;
  var WINDOW_DEFAULT = 3600;
  var WINDOW_MIN = 60;
  var WINDOW_MAX = 3600;
  var LIMIT_DEFAULT = 200;
  var LIMIT_MIN = 1;
  var LIMIT_MAX = 500;
  var LISBON = "Europe/Lisbon";
  var LISBON_LABEL = " (Lisbon)";
  var SOURCE = "magneto-api live receive of power_w";
  var ORDER = "newest_first";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TITLE = "Mystique continuity \u00b7 gaps \u00b7 read-only";
  var CAPTION = "Receive holes in power_w as classified by magneto-api, not Mystique uptime.";
  var LOADING = "loading\u2026";
  var WAITING = "no power_w history yet (FastAPI 503)";
  var EMPTY_WINDOW = "no receive holes in this window";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var E_OLD_API = "continuity gaps need magneto-api 0.131.0";
  var E_BAD = "continuity gaps unavailable (bad payload)";
  var E_SCHEMA = "continuity gaps: unsupported schema";
  var E_TIMEOUT = "continuity gaps timeout";
  var E_UNREACH = "continuity gaps unreachable";
  var E_422 = "continuity gaps: query rejected by the API (HTTP 422)";
  var VALID_KINDS = ["api_gap", "disconnect", "gap"];
  var WINDOW_PRESETS = [
    { id: "5m", windowS: 300, text: "5m" },
    { id: "15m", windowS: 900, text: "15m" },
    { id: "30m", windowS: 1800, text: "30m" },
    { id: "1h", windowS: 3600, text: "1h" },
  ];
  var LIMIT_PRESETS = [
    { id: "50", limit: 50, text: "50" },
    { id: "200", limit: 200, text: "200" },
    { id: "500", limit: 500, text: "500" },
  ];
  var TOP_KEYS = ["schema_version", "source", "topic", "as_of", "as_of_t", "gap_threshold_s", "window_s", "limit", "counter", "api_mqtt", "window", "ring", "total_gaps", "returned", "truncated", "limit_truncated", "ring_truncated", "order", "gaps"];
  var COUNTER_KEYS = ["boot_t", "start", "uptime_s", "memory_only", "reset_on_restart"];
  var API_MQTT_KEYS = ["link", "down_for_s", "grace_s"];
  var WINDOW_KEYS = ["window_s", "coverage_start", "covered_s", "complete", "samples", "online_s", "gap_s", "api_gaps", "api_gap_s", "disconnects", "sessions", "max_gap_s"];
  var SESSION_KEYS = ["complete", "open", "last_s", "min_s", "median_s", "max_s"];
  var RING_KEYS = ["cap", "kept", "history_window_s", "truncated"];
  var ITEM_KEYS = ["seq", "kind", "start", "end", "t0", "t1", "dur_s", "start_age_s", "open"];
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function intGe1(v) { return typeof v === "number" && Number.isInteger(v) && v >= 1; }
  function finGe0(v) { return fin(v) && v >= 0; }
  function numOrNull(v) { return v === null || finGe0(v); }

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
  function isoOk(s) {
    var p = parseIso(s);
    return !!(p && p.off);
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function schema() { return { ok: false, code: 200, error: E_SCHEMA }; }

  function normItem(row, prevSeq) {
    if (!exactKeys(row, ITEM_KEYS)) return null;
    if (!intGe1(row.seq)) return null;
    if (prevSeq !== null && row.seq !== prevSeq - 1) return null;
    if (VALID_KINDS.indexOf(row.kind) < 0) return null;
    if (!isoOk(row.start) || !isoOk(row.end)) return null;
    if (!fin(row.t0) || !fin(row.t1) || row.t1 < row.t0) return null;
    if (!finGe0(row.dur_s) || Math.abs(row.dur_s - (row.t1 - row.t0)) > 1e-6) return null;
    if (!finGe0(row.start_age_s)) return null;
    if (typeof row.open !== "boolean") return null;
    return {
      seq: row.seq, kind: row.kind, start: row.start, end: row.end,
      t0: row.t0, t1: row.t1, dur_s: row.dur_s, start_age_s: row.start_age_s, open: row.open,
    };
  }

  function normalizeContinuityGaps(body, expectedWindowS, expectedLimit) {
    if (!obj(body)) return bad();
    if (!Number.isInteger(body.schema_version)) return bad();
    if (body.schema_version !== 1) return schema();
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.source !== SOURCE) return bad();
    if (typeof body.topic !== "string" || body.topic.length < 1 || body.topic.length > 128) return bad();
    if (!isoOk(body.as_of) || !fin(body.as_of_t)) return bad();
    if (!finGe0(body.gap_threshold_s)) return bad();
    if (!Number.isInteger(body.window_s) || body.window_s < WINDOW_MIN || body.window_s > WINDOW_MAX) return bad();
    if (!Number.isInteger(body.limit) || body.limit < LIMIT_MIN || body.limit > LIMIT_MAX) return bad();
    if (expectedWindowS != null && body.window_s !== expectedWindowS) return bad();
    if (expectedLimit != null && body.limit !== expectedLimit) return bad();
    if (!intGe0(body.total_gaps) || !intGe0(body.returned)) return bad();
    if (body.returned > body.limit || body.returned > body.total_gaps) return bad();
    if (body.returned !== Math.min(body.limit, body.total_gaps)) return bad();
    if (typeof body.truncated !== "boolean" || typeof body.limit_truncated !== "boolean" || typeof body.ring_truncated !== "boolean") return bad();
    if (body.limit_truncated !== (body.total_gaps > body.returned)) return bad();
    if (body.order !== ORDER) return bad();
    var c = body.counter, a = body.api_mqtt, w = body.window, r = body.ring, items = body.gaps;
    if (!exactKeys(c, COUNTER_KEYS)) return bad();
    if (!exactKeys(w, WINDOW_KEYS) || !exactKeys(w.sessions, SESSION_KEYS)) return bad();
    if (!exactKeys(r, RING_KEYS) || !exactKeys(a, API_MQTT_KEYS)) return bad();
    if (!fin(c.boot_t) || !isoOk(c.start) || !finGe0(c.uptime_s)) return bad();
    if (c.memory_only !== true || c.reset_on_restart !== true) return bad();
    if (a.link !== "up" && a.link !== "down") return bad();
    if (!(a.down_for_s === null || finGe0(a.down_for_s))) return bad();
    if (!finGe0(a.grace_s)) return bad();
    if (w.window_s !== body.window_s) return bad();
    if (!fin(w.coverage_start) || !finGe0(w.covered_s) || typeof w.complete !== "boolean") return bad();
    if (!intGe0(w.samples) || !finGe0(w.online_s) || !finGe0(w.gap_s) || !intGe0(w.api_gaps) || !finGe0(w.api_gap_s) || !intGe0(w.disconnects) || !finGe0(w.max_gap_s)) return bad();
    if (!intGe0(w.sessions.complete) || !intGe0(w.sessions.open)) return bad();
    if (!numOrNull(w.sessions.last_s) || !numOrNull(w.sessions.min_s) || !numOrNull(w.sessions.median_s) || !numOrNull(w.sessions.max_s)) return bad();
    if (!intGe0(r.cap) || !intGe0(r.kept) || !finGe0(r.history_window_s) || typeof r.truncated !== "boolean") return bad();
    if (body.ring_truncated !== r.truncated) return bad();
    if (body.truncated !== (body.limit_truncated || body.ring_truncated)) return bad();
    if (!Array.isArray(items) || items.length !== body.returned) return bad();
    var out = [], prev = null, i, row;
    for (i = 0; i < items.length; i++) {
      row = normItem(items[i], prev);
      if (!row) return bad();
      if (row.open === true && i !== 0) return bad();
      if (row.open === true && w.sessions.open !== 0) return bad();
      if (row.open === true && row.seq !== body.total_gaps) return bad();
      if (row.open === true && row.t1 !== body.as_of_t) return bad();
      prev = row.seq;
      out.push(row);
    }
    if (out.length && out[0].seq !== body.total_gaps) return bad();
    if (w.sessions.open === 0 && body.total_gaps >= 1) {
      if (!out.length || out[0].open !== true) return bad();
    }
    return {
      ok: true,
      schema_version: 1,
      source: SOURCE,
      topic: body.topic,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      gap_threshold_s: body.gap_threshold_s,
      window_s: body.window_s,
      limit: body.limit,
      counter: {
        boot_t: c.boot_t, start: c.start, uptime_s: c.uptime_s,
        memory_only: true, reset_on_restart: true,
      },
      api_mqtt: { link: a.link, down_for_s: a.down_for_s, grace_s: a.grace_s },
      window: {
        window_s: w.window_s, coverage_start: w.coverage_start, covered_s: w.covered_s,
        complete: w.complete, samples: w.samples, online_s: w.online_s, gap_s: w.gap_s,
        api_gaps: w.api_gaps, api_gap_s: w.api_gap_s, disconnects: w.disconnects,
        sessions: {
          complete: w.sessions.complete, open: w.sessions.open, last_s: w.sessions.last_s,
          min_s: w.sessions.min_s, median_s: w.sessions.median_s, max_s: w.sessions.max_s,
        },
        max_gap_s: w.max_gap_s,
      },
      ring: { cap: r.cap, kept: r.kept, history_window_s: r.history_window_s, truncated: r.truncated },
      total_gaps: body.total_gaps,
      returned: body.returned,
      truncated: body.truncated,
      limit_truncated: body.limit_truncated,
      ring_truncated: body.ring_truncated,
      order: ORDER,
      gaps: out,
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
    if (reason === "waiting") return { ok: false, code: 503, error: WAITING, isWaiting: true };
    if (reason === "invalid_window" || reason === "invalid_limit" || code === 422) {
      return { ok: false, code: 422, error: E_422 };
    }
    if (reason === "http_error") {
      var n = fin(code) && Number.isInteger(code) ? code : 0;
      if (n === 422) return { ok: false, code: 422, error: E_422 };
      return { ok: false, code: n, error: "continuity gaps unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && code === 200) return normalizeContinuityGaps(v.body, expectedWindowS, expectedLimit);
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

  function createGapsState() {
    return { data: null, error: null, code: null, seen: false, windowS: WINDOW_DEFAULT, limit: LIMIT_DEFAULT, kept: false };
  }

  function clearGapsQuery(prev, windowS, limit) {
    return { data: null, error: null, code: null, seen: false, windowS: windowS, limit: limit, kept: false };
  }

  function stepGaps(prev, input) {
    var p = prev || createGapsState();
    if (!input || input.ok !== true) {
      var code = input && fin(input.code) ? input.code : 0;
      var err = input && typeof input.error === "string" ? input.error : E_UNREACH;
      if (code === 401) err = UNAUTH;
      if (input && input.kind === "token_unset") err = TOKEN_UNSET;
      if (input && (input.isWaiting || input.error === WAITING || code === 503 && input.error === WAITING)) err = WAITING;
      return { data: p.data, error: err, code: code, seen: true, windowS: p.windowS, limit: p.limit, kept: !!p.data };
    }
    return { data: input, error: null, code: 200, seen: true, windowS: p.windowS, limit: p.limit, kept: false };
  }

  function rowView(item) {
    var start = lisbonStamp(item.t0) || DASH;
    var end = lisbonStamp(item.t1) || DASH;
    var text = "#" + item.seq + SEP + item.kind + SEP + start + SEP + end + SEP + item.dur_s + " s" + (item.open ? SEP + "open" : "");
    return {
      seq: item.seq, kind: item.kind, open: item.open, start: start, end: end, dur_s: item.dur_s, text: text,
      aria: "seq " + item.seq + ", " + item.kind + ", " + item.dur_s + " s" + (item.open ? ", open" : ""),
    };
  }

  function isWaitingText(err) {
    return err === WAITING;
  }

  function buildGapsCard(state) {
    var s = state || createGapsState();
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
      waiting: false, stateKey: "loading", aria: TITLE,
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
      base.waiting = isWaitingText(base.error);
      base.stateKey = base.waiting ? "waiting" : "error";
      base.badges = [{ id: base.waiting ? "waiting" : "error", text: base.waiting ? "waiting" : "error" }];
      base.aria = TITLE + SEP + base.error;
      return base;
    }
    var badges = [];
    if (d.api_mqtt.link === "down") badges.push({ id: "link_down", text: "link down" });
    if (d.limit_truncated) badges.push({ id: "limit_truncated", text: "limit truncated" });
    if (d.ring_truncated) badges.push({ id: "ring_truncated", text: "ring truncated" });
    var noGaps = d.total_gaps === 0;
    if (noGaps) badges.push({ id: "no_gaps", text: "no_gaps" });
    if (s.kept) badges.push({ id: "kept", text: "kept" });
    if (s.error) badges.push({ id: isWaitingText(s.error) ? "waiting" : "error", text: isWaitingText(s.error) ? "waiting" : "error" });
    var summary = d.returned + " / " + d.total_gaps + " holes in " + d.window_s + " s" + SEP +
      "link " + d.api_mqtt.link;
    var rows = [];
    var i;
    for (i = 0; i < d.gaps.length; i++) rows.push(rowView(d.gaps[i]));
    var message = noGaps ? EMPTY_WINDOW : null;
    var error = s.error || null;
    var waiting = isWaitingText(error);
    var stateKey = s.error ? (s.kept ? "kept" : waiting ? "waiting" : "error") : noGaps ? "no_gaps" : "ok";
    var aria = TITLE + (message ? SEP + message : "") + SEP + summary + (error ? SEP + error : "");
    return {
      title: TITLE, caption: CAPTION, windowS: s.windowS, limit: s.limit,
      windows: windows, limits: limits, badges: badges, summary: summary, rows: rows,
      message: message, error: error, kept: !!s.kept, dim: !!s.error, loading: false, empty: false,
      waiting: waiting, stateKey: stateKey, aria: aria,
    };
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderGapsCard(host, card) {
    if (!host || !card) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-power-continuity-gaps", "1");
    var body = host.querySelector("[role='group']") || host.querySelector(".pcg-body");
    if (!body) {
      body = el(doc, "div", "pcg-body");
      body.setAttribute("role", "group");
      host.appendChild(body);
    }
    body.setAttribute("aria-label", card.aria || TITLE);
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    var presets = el(doc, "div", "pcg-presets");
    presets.setAttribute("role", "group");
    presets.setAttribute("aria-label", "Continuity gaps query presets");
    var i, btn;
    for (i = 0; i < card.windows.length; i++) {
      btn = el(doc, "button", "pcg-preset", card.windows[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-window-preset", String(card.windows[i].windowS));
      btn.setAttribute("aria-pressed", card.windows[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    for (i = 0; i < card.limits.length; i++) {
      btn = el(doc, "button", "pcg-preset", card.limits[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-limit-preset", String(card.limits[i].limit));
      btn.setAttribute("aria-pressed", card.limits[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    body.appendChild(presets);
    if (card.error) body.appendChild(el(doc, "p", "pcg-banner " + (card.waiting ? "pcg-grey" : "pcg-amber"), card.error));
    if (card.badges && card.badges.length) {
      var badges = el(doc, "div", "pcg-badges");
      for (i = 0; i < card.badges.length; i++) {
        badges.appendChild(el(doc, "span", "pcg-badge", card.badges[i].text));
      }
      body.appendChild(badges);
    }
    if (card.summary) body.appendChild(el(doc, "p", "pcg-summary", card.summary));
    if (card.message && card.message !== card.error) {
      body.appendChild(el(doc, "p", "pcg-msg" + (card.loading || card.waiting ? " pcg-grey" : " pcg-amber"), card.message));
    } else if (card.message && !card.error) {
      body.appendChild(el(doc, "p", "pcg-msg" + (card.loading || card.waiting ? " pcg-grey" : ""), card.message));
    }
    var wrap = el(doc, "div", "pcg-rows" + (card.dim ? " pcg-dim" : ""));
    for (i = 0; i < card.rows.length; i++) {
      var r = card.rows[i];
      var row = el(doc, "div", "pcg-row" + (card.dim ? " pcg-dim" : ""));
      row.setAttribute("data-seq", String(r.seq));
      row.setAttribute("data-kind", r.kind);
      row.setAttribute("aria-label", r.aria);
      row.appendChild(el(doc, "span", "pcg-seq", "#" + r.seq));
      row.appendChild(el(doc, "span", "pcg-kind", r.kind));
      if (r.open) row.appendChild(el(doc, "span", "pcg-open", "open"));
      row.appendChild(el(doc, "span", "pcg-stamp", r.start + " \u2013 " + r.end));
      row.appendChild(el(doc, "span", "pcg-dur", r.dur_s + " s"));
      wrap.appendChild(row);
    }
    body.appendChild(wrap);
    return true;
  }

  function createGapsPoller(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createGapsState();
    var timer;
    var gen = 0;
    var inflight = false;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() { opts.onCard(buildGapsCard(state), state); }

    async function issue() {
      if (stopped || hidden() || inflight) return;
      inflight = true;
      var id = ++gen;
      var input;
      try { input = await opts.fetchFn(state.windowS, state.limit); } catch (e) { input = fromInvoke(null); }
      if (id !== gen || stopped) return;
      inflight = false;
      state = stepGaps(state, input);
      emit();
    }

    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await issue();
        schedule();
      }, GAPS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await issue(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };

    function bumpAndClear(windowS, limit) {
      gen += 1;
      inflight = false;
      state = clearGapsQuery(state, windowS, limit);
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

  global.PowerContinuityGaps = {
    GAPS_POLL_MS: GAPS_POLL_MS,
    WINDOW_DEFAULT: WINDOW_DEFAULT, WINDOW_MIN: WINDOW_MIN, WINDOW_MAX: WINDOW_MAX,
    LIMIT_DEFAULT: LIMIT_DEFAULT, LIMIT_MIN: LIMIT_MIN, LIMIT_MAX: LIMIT_MAX,
    TITLE: TITLE, CAPTION: CAPTION, TOP_KEYS: TOP_KEYS, COUNTER_KEYS: COUNTER_KEYS,
    API_MQTT_KEYS: API_MQTT_KEYS, WINDOW_KEYS: WINDOW_KEYS, SESSION_KEYS: SESSION_KEYS,
    RING_KEYS: RING_KEYS, ITEM_KEYS: ITEM_KEYS, VALID_KINDS: VALID_KINDS,
    WINDOW_PRESETS: WINDOW_PRESETS, LIMIT_PRESETS: LIMIT_PRESETS,
    WAITING: WAITING, E_422: E_422, E_UNREACH: E_UNREACH, E_TIMEOUT: E_TIMEOUT, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_OLD_API: E_OLD_API,
    exactKeys: exactKeys, normalizeContinuityGaps: normalizeContinuityGaps,
    fromInvoke: fromInvoke, createGapsState: createGapsState,
    clearGapsQuery: clearGapsQuery, stepGaps: stepGaps,
    buildGapsCard: buildGapsCard, renderGapsCard: renderGapsCard,
    createGapsPoller: createGapsPoller, lisbonStamp: lisbonStamp,
  };
})(typeof window !== "undefined" ? window : globalThis);
