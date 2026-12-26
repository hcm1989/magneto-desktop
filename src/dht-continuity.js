/**
 * v1.127 - read-only Sabretooth DHT continuity card (window.DhtContinuity).
 * Display only. The GET runs in Rust (fetch_sabretooth_dht_continuity).
 * This file has no network and no token. Validator uses order-free exactKeys at
 * every object level. createElement / textContent only. Own 30 s chain, paused
 * while hidden. parseIso is local so the module can load before link-health.js.
 */
(function (global) {
  "use strict";
  var DHT_CONTINUITY_POLL_MS = 30000;
  var WINDOW_DEFAULT = 3600;
  var WINDOW_MIN = 60;
  var WINDOW_MAX = 86400;
  var LIMIT_DEFAULT = 200;
  var LIMIT_MIN = 1;
  var LIMIT_MAX = 500;
  var LISBON = "Europe/Lisbon";
  var LISBON_LABEL = " (Lisbon)";
  var SOURCE = "dht_stats_ring";
  var ORDER = "newest_first";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TITLE = "Sabretooth DHT \u00b7 continuity \u00b7 read-only";
  var CAPTION = "Receive holes in DHT temperature and humidity as classified by magneto-api, not Sabretooth uptime.";
  var LOADING = "loading\u2026";
  var WAITING = "no live dht samples yet (FastAPI 503)";
  var EMPTY_WINDOW = "no receive holes in this window";
  var NO_SAMPLES = "no samples in this window";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var E_OLD_API = "dht continuity needs magneto-api 0.132.0";
  var E_BAD = "dht continuity unavailable (bad payload)";
  var E_SCHEMA = "dht continuity: unsupported schema";
  var E_TIMEOUT = "dht continuity timeout";
  var E_UNREACH = "dht continuity unreachable";
  var E_422 = "dht continuity: query rejected by the API (HTTP 422)";
  var VALID_KINDS = ["api_gap", "sensor_gap"];
  var WINDOW_PRESETS = [
    { id: "15m", windowS: 900, text: "15 min" },
    { id: "1h", windowS: 3600, text: "1 h" },
    { id: "6h", windowS: 21600, text: "6 h" },
    { id: "24h", windowS: 86400, text: "24 h" },
  ];
  var LIMIT_PRESETS = [
    { id: "50", limit: 50, text: "50" },
    { id: "200", limit: 200, text: "200" },
    { id: "500", limit: 500, text: "500" },
  ];
  var TOP_KEYS = ["schema_version", "source", "topics", "as_of", "as_of_t", "gap_threshold_s", "window_s", "limit", "counter", "api_mqtt", "window", "ring", "order", "truncated", "limit_truncated", "ring_truncated", "temperature_c", "humidity_pct"];
  var TOPICS_KEYS = ["temperature_c", "humidity_pct"];
  var COUNTER_KEYS = ["boot_t", "start", "uptime_s", "memory_only", "reset_on_restart"];
  var API_MQTT_KEYS = ["link", "down_for_s", "grace_s"];
  var WINDOW_KEYS = ["window_s", "covered_s", "complete"];
  var RING_KEYS = ["cap", "kept_temperature_c", "kept_humidity_pct", "truncated_24h"];
  var FIELD_KEYS = ["samples", "first_sample_t", "last_sample_t", "last_age_s", "open", "total_gaps", "returned", "api_gaps", "sensor_gaps", "gap_s", "api_gap_s", "max_gap_s", "truncated", "limit_truncated", "ring_truncated", "gaps"];
  var ITEM_KEYS = ["seq", "kind", "start", "end", "t0", "t1", "dur_s", "start_age_s", "open"];
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var ROW_PREVIEW = 8;

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function intGe1(v) { return typeof v === "number" && Number.isInteger(v) && v >= 1; }
  function finGe0(v) { return fin(v) && v >= 0; }
  function finGt0(v) { return fin(v) && v > 0; }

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

  function topicOk(s) {
    if (typeof s !== "string" || s.length < 1 || s.length > 128) return false;
    if (s.indexOf("/") < 0) return false;
    if (/\s/.test(s)) return false;
    if (s.indexOf("#") >= 0 || s.indexOf("+") >= 0) return false;
    return true;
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
    if (!finGe0(row.dur_s) || Math.abs(row.dur_s - (row.t1 - row.t0)) > 0.15) return null;
    if (!finGe0(row.start_age_s)) return null;
    if (typeof row.open !== "boolean") return null;
    return {
      seq: row.seq, kind: row.kind, start: row.start, end: row.end,
      t0: row.t0, t1: row.t1, dur_s: row.dur_s, start_age_s: row.start_age_s, open: row.open,
    };
  }

  function normField(field, limit) {
    if (!exactKeys(field, FIELD_KEYS)) return null;
    if (!intGe0(field.samples)) return null;
    if (field.samples === 0) {
      if (field.first_sample_t !== null || field.last_sample_t !== null || field.last_age_s !== null) return null;
    } else {
      if (!fin(field.first_sample_t) || !fin(field.last_sample_t) || !fin(field.last_age_s)) return null;
    }
    if (typeof field.open !== "boolean") return null;
    if (!intGe0(field.total_gaps) || !intGe0(field.returned) || !intGe0(field.api_gaps) || !intGe0(field.sensor_gaps)) return null;
    if (!finGe0(field.gap_s) || !finGe0(field.api_gap_s)) return null;
    if (!(field.max_gap_s === null || finGe0(field.max_gap_s))) return null;
    if ((field.max_gap_s === null) !== (field.total_gaps === 0)) return null;
    if (typeof field.truncated !== "boolean" || typeof field.limit_truncated !== "boolean" || typeof field.ring_truncated !== "boolean") return null;
    if (!Array.isArray(field.gaps) || field.returned !== field.gaps.length) return null;
    if (field.returned !== Math.min(limit, field.total_gaps)) return null;
    if (field.limit_truncated !== (field.total_gaps > limit)) return null;
    if (field.truncated !== (field.limit_truncated || field.ring_truncated)) return null;
    if (field.api_gaps + field.sensor_gaps !== field.total_gaps) return null;
    var out = [], prev = null, i, row;
    for (i = 0; i < field.gaps.length; i++) {
      row = normItem(field.gaps[i], prev);
      if (!row) return null;
      if (row.open === true && i !== 0) return null;
      prev = row.seq;
      out.push(row);
    }
    if (out.length && out[0].seq !== field.total_gaps) return null;
    if (field.open === true) {
      if (field.returned < 1) return null;
      if (!out.length || out[0].seq !== field.total_gaps || out[0].open !== true) return null;
    } else {
      for (i = 0; i < out.length; i++) if (out[i].open === true) return null;
    }
    return {
      samples: field.samples, first_sample_t: field.first_sample_t, last_sample_t: field.last_sample_t,
      last_age_s: field.last_age_s, open: field.open, total_gaps: field.total_gaps, returned: field.returned,
      api_gaps: field.api_gaps, sensor_gaps: field.sensor_gaps, gap_s: field.gap_s, api_gap_s: field.api_gap_s,
      max_gap_s: field.max_gap_s, truncated: field.truncated, limit_truncated: field.limit_truncated,
      ring_truncated: field.ring_truncated, gaps: out,
    };
  }

  function normalizeDhtContinuity(body, expectedWindowS, expectedLimit) {
    if (!obj(body)) return bad();
    if (!Number.isInteger(body.schema_version)) return bad();
    if (body.schema_version !== 1) return schema();
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.source !== SOURCE) return bad();
    if (!exactKeys(body.topics, TOPICS_KEYS)) return bad();
    if (!topicOk(body.topics.temperature_c) || !topicOk(body.topics.humidity_pct)) return bad();
    if (!isoOk(body.as_of) || !fin(body.as_of_t)) return bad();
    if (!finGt0(body.gap_threshold_s)) return bad();
    if (!Number.isInteger(body.window_s) || body.window_s < WINDOW_MIN || body.window_s > WINDOW_MAX) return bad();
    if (!Number.isInteger(body.limit) || body.limit < LIMIT_MIN || body.limit > LIMIT_MAX) return bad();
    if (expectedWindowS != null && body.window_s !== expectedWindowS) return bad();
    if (expectedLimit != null && body.limit !== expectedLimit) return bad();
    if (body.order !== ORDER) return bad();
    if (typeof body.truncated !== "boolean" || typeof body.limit_truncated !== "boolean" || typeof body.ring_truncated !== "boolean") return bad();
    var c = body.counter, a = body.api_mqtt, w = body.window, r = body.ring;
    if (!exactKeys(c, COUNTER_KEYS)) return bad();
    if (!exactKeys(a, API_MQTT_KEYS)) return bad();
    if (!exactKeys(w, WINDOW_KEYS)) return bad();
    if (!exactKeys(r, RING_KEYS)) return bad();
    if (!exactKeys(body.temperature_c, FIELD_KEYS)) return bad();
    if (!exactKeys(body.humidity_pct, FIELD_KEYS)) return bad();
    if (!fin(c.boot_t) || !isoOk(c.start) || !finGe0(c.uptime_s)) return bad();
    if (c.memory_only !== true || c.reset_on_restart !== true) return bad();
    if (a.link !== "up" && a.link !== "down") return bad();
    if (!(a.down_for_s === null || finGe0(a.down_for_s))) return bad();
    if (!finGe0(a.grace_s)) return bad();
    if (w.window_s !== body.window_s) return bad();
    if (!finGe0(w.covered_s) || typeof w.complete !== "boolean") return bad();
    if (!intGe0(r.cap) || !intGe0(r.kept_temperature_c) || !intGe0(r.kept_humidity_pct) || typeof r.truncated_24h !== "boolean") return bad();
    var temp = normField(body.temperature_c, body.limit);
    var hum = normField(body.humidity_pct, body.limit);
    if (!temp || !hum) return bad();
    if (body.limit_truncated !== (temp.limit_truncated || hum.limit_truncated)) return bad();
    if (body.ring_truncated !== (temp.ring_truncated || hum.ring_truncated)) return bad();
    if (body.truncated !== (body.limit_truncated || body.ring_truncated)) return bad();
    return {
      ok: true,
      schema_version: 1,
      source: SOURCE,
      topics: { temperature_c: body.topics.temperature_c, humidity_pct: body.topics.humidity_pct },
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
      window: { window_s: w.window_s, covered_s: w.covered_s, complete: w.complete },
      ring: {
        cap: r.cap, kept_temperature_c: r.kept_temperature_c,
        kept_humidity_pct: r.kept_humidity_pct, truncated_24h: r.truncated_24h,
      },
      order: ORDER,
      truncated: body.truncated,
      limit_truncated: body.limit_truncated,
      ring_truncated: body.ring_truncated,
      temperature_c: temp,
      humidity_pct: hum,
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
      return { ok: false, code: n, error: "dht continuity unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && code === 200) return normalizeDhtContinuity(v.body, expectedWindowS, expectedLimit);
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

  function createDhtContinuityState() {
    return { data: null, error: null, code: null, seen: false, windowS: WINDOW_DEFAULT, limit: LIMIT_DEFAULT, kept: false };
  }

  function clearDhtContinuityQuery(prev, windowS, limit) {
    return { data: null, error: null, code: null, seen: false, windowS: windowS, limit: limit, kept: false };
  }

  function stepDhtContinuity(prev, input) {
    var p = prev || createDhtContinuityState();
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

  function fieldView(id, field, windowS) {
    var badges = [];
    var i;
    var kinds = {};
    for (i = 0; i < field.gaps.length; i++) kinds[field.gaps[i].kind] = true;
    if (kinds.api_gap) badges.push({ id: "api_gap", text: "api_gap" });
    if (kinds.sensor_gap) badges.push({ id: "sensor_gap", text: "sensor_gap" });
    if (field.total_gaps === 0) badges.push({ id: "no_gaps", text: "no_gaps" });
    if (field.open === true) badges.push({ id: "open", text: "open" });
    if (field.limit_truncated) badges.push({ id: "limit_truncated", text: "limit truncated" });
    if (field.ring_truncated) badges.push({ id: "ring_truncated", text: "ring truncated" });
    var last = field.samples === 0 ? NO_SAMPLES : ("last " + field.last_age_s + " s ago");
    var maxGap = field.max_gap_s === null ? DASH : (field.max_gap_s + " s");
    var summary = field.returned + " / " + field.total_gaps + " holes in " + windowS + " s" + SEP +
      "samples " + field.samples + SEP + last + SEP +
      "api_gaps " + field.api_gaps + SEP +
      "sensor_gaps " + field.sensor_gaps + SEP +
      "gap " + field.gap_s + " s" + SEP +
      "api gap " + field.api_gap_s + " s" + SEP +
      "max " + maxGap;
    var rows = [];
    for (i = 0; i < field.gaps.length; i++) rows.push(rowView(field.gaps[i]));
    var message = field.total_gaps === 0 ? EMPTY_WINDOW : (field.samples === 0 ? NO_SAMPLES : null);
    return { id: id, label: id, summary: summary, badges: badges, rows: rows, message: message };
  }

  function isWaitingText(err) {
    return err === WAITING;
  }

  function buildDhtContinuityCard(state) {
    var s = state || createDhtContinuityState();
    var d = s.data;
    var windows = WINDOW_PRESETS.map(function (p) {
      return { id: p.id, windowS: p.windowS, text: p.text, pressed: s.windowS === p.windowS };
    });
    var limits = LIMIT_PRESETS.map(function (p) {
      return { id: p.id, limit: p.limit, text: p.text, pressed: s.limit === p.limit };
    });
    var base = {
      title: TITLE, caption: CAPTION, windowS: s.windowS, limit: s.limit,
      windows: windows, limits: limits, badges: [], fields: [], summary: null, rows: [],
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
    var noGaps = d.temperature_c.total_gaps === 0 && d.humidity_pct.total_gaps === 0;
    if (noGaps) badges.push({ id: "no_gaps", text: "no_gaps" });
    if (s.kept) badges.push({ id: "kept", text: "kept" });
    if (s.error) badges.push({ id: isWaitingText(s.error) ? "waiting" : "error", text: isWaitingText(s.error) ? "waiting" : "error" });
    var temp = fieldView("temperature_c", d.temperature_c, d.window_s);
    var hum = fieldView("humidity_pct", d.humidity_pct, d.window_s);
    var rows = temp.rows.concat(hum.rows);
    var summary = temp.summary + SEP + hum.summary;
    var message = noGaps ? EMPTY_WINDOW : (d.temperature_c.samples === 0 && d.humidity_pct.samples === 0 ? NO_SAMPLES : null);
    var error = s.error || null;
    var waiting = isWaitingText(error);
    var stateKey = s.error ? (s.kept ? "kept" : waiting ? "waiting" : "error") : noGaps ? "no_gaps" : "ok";
    var aria = TITLE + (message ? SEP + message : "") + SEP + summary + (error ? SEP + error : "");
    return {
      title: TITLE, caption: CAPTION, windowS: s.windowS, limit: s.limit,
      windows: windows, limits: limits, badges: badges, fields: [temp, hum], summary: summary, rows: rows,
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

  function appendRows(doc, wrap, rows, dim) {
    var i, shown = rows.length > ROW_PREVIEW ? ROW_PREVIEW : rows.length;
    for (i = 0; i < shown; i++) {
      var r = rows[i];
      var row = el(doc, "div", "ddc-row" + (dim ? " ddc-dim" : ""));
      row.setAttribute("data-seq", String(r.seq));
      row.setAttribute("data-kind", r.kind);
      row.setAttribute("aria-label", r.aria);
      row.appendChild(el(doc, "span", "ddc-seq", "#" + r.seq));
      row.appendChild(el(doc, "span", "ddc-kind", r.kind));
      if (r.open) row.appendChild(el(doc, "span", "ddc-open", "open"));
      row.appendChild(el(doc, "span", "ddc-stamp", r.start + " \u2013 " + r.end));
      row.appendChild(el(doc, "span", "ddc-dur", r.dur_s + " s"));
      wrap.appendChild(row);
    }
    if (rows.length > ROW_PREVIEW) {
      var more = el(doc, "details", "ddc-more");
      more.appendChild(el(doc, "summary", null, "More holes (" + (rows.length - ROW_PREVIEW) + ")"));
      for (i = ROW_PREVIEW; i < rows.length; i++) {
        var rr = rows[i];
        var extra = el(doc, "div", "ddc-row" + (dim ? " ddc-dim" : ""));
        extra.setAttribute("data-seq", String(rr.seq));
        extra.setAttribute("data-kind", rr.kind);
        extra.setAttribute("aria-label", rr.aria);
        extra.appendChild(el(doc, "span", "ddc-seq", "#" + rr.seq));
        extra.appendChild(el(doc, "span", "ddc-kind", rr.kind));
        if (rr.open) extra.appendChild(el(doc, "span", "ddc-open", "open"));
        extra.appendChild(el(doc, "span", "ddc-stamp", rr.start + " \u2013 " + rr.end));
        extra.appendChild(el(doc, "span", "ddc-dur", rr.dur_s + " s"));
        more.appendChild(extra);
      }
      wrap.appendChild(more);
    }
  }

  function renderDhtContinuityCard(host, card) {
    if (!host || !card) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-dht-continuity", "1");
    var body = host.querySelector("[role='group']") || host.querySelector(".ddc-body");
    if (!body) {
      body = el(doc, "div", "ddc-body");
      body.setAttribute("role", "group");
      host.appendChild(body);
    }
    body.setAttribute("aria-label", card.aria || TITLE);
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    var presets = el(doc, "div", "ddc-presets");
    presets.setAttribute("role", "group");
    presets.setAttribute("aria-label", "DHT continuity query presets");
    var i, btn;
    for (i = 0; i < card.windows.length; i++) {
      btn = el(doc, "button", "ddc-preset", card.windows[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-window-preset", String(card.windows[i].windowS));
      btn.setAttribute("aria-pressed", card.windows[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    for (i = 0; i < card.limits.length; i++) {
      btn = el(doc, "button", "ddc-preset", card.limits[i].text);
      btn.setAttribute("type", "button");
      btn.setAttribute("data-limit-preset", String(card.limits[i].limit));
      btn.setAttribute("aria-pressed", card.limits[i].pressed ? "true" : "false");
      presets.appendChild(btn);
    }
    body.appendChild(presets);
    if (card.error) body.appendChild(el(doc, "p", "ddc-banner " + (card.waiting ? "ddc-grey" : "ddc-amber"), card.error));
    if (card.badges && card.badges.length) {
      var badges = el(doc, "div", "ddc-badges");
      for (i = 0; i < card.badges.length; i++) {
        badges.appendChild(el(doc, "span", "ddc-badge", card.badges[i].text));
      }
      body.appendChild(badges);
    }
    if (card.fields && card.fields.length) {
      for (i = 0; i < card.fields.length; i++) {
        var f = card.fields[i];
        var block = el(doc, "div", "ddc-field" + (card.dim ? " ddc-dim" : ""));
        block.setAttribute("data-field", f.id);
        block.appendChild(el(doc, "p", "ddc-summary", f.label + SEP + f.summary));
        if (f.badges && f.badges.length) {
          var fb = el(doc, "div", "ddc-badges");
          for (var j = 0; j < f.badges.length; j++) fb.appendChild(el(doc, "span", "ddc-badge", f.badges[j].text));
          block.appendChild(fb);
        }
        if (f.message) block.appendChild(el(doc, "p", "ddc-msg", f.message));
        var wrap = el(doc, "div", "ddc-rows" + (card.dim ? " ddc-dim" : ""));
        appendRows(doc, wrap, f.rows, card.dim);
        block.appendChild(wrap);
        body.appendChild(block);
      }
    } else if (card.summary) {
      body.appendChild(el(doc, "p", "ddc-summary", card.summary));
    }
    if (card.message && card.message !== card.error) {
      body.appendChild(el(doc, "p", "ddc-msg" + (card.loading || card.waiting ? " ddc-grey" : " ddc-amber"), card.message));
    } else if (card.message && !card.error) {
      body.appendChild(el(doc, "p", "ddc-msg" + (card.loading || card.waiting ? " ddc-grey" : ""), card.message));
    }
    return true;
  }

  function createDhtContinuityPoller(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createDhtContinuityState();
    var timer;
    var gen = 0;
    var inflight = false;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() { opts.onCard(buildDhtContinuityCard(state), state); }

    async function issue() {
      if (stopped || hidden() || inflight) return;
      inflight = true;
      var id = ++gen;
      var input;
      try { input = await opts.fetchFn(state.windowS, state.limit); } catch (e) { input = fromInvoke(null); }
      if (id !== gen || stopped) return;
      inflight = false;
      state = stepDhtContinuity(state, input);
      emit();
    }

    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await issue();
        schedule();
      }, DHT_CONTINUITY_POLL_MS);
    };
    var kick = async function () { clearT(timer); await issue(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };

    function bumpAndClear(windowS, limit) {
      gen += 1;
      inflight = false;
      state = clearDhtContinuityQuery(state, windowS, limit);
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

  global.DhtContinuity = {
    DHT_CONTINUITY_POLL_MS: DHT_CONTINUITY_POLL_MS,
    WINDOW_DEFAULT: WINDOW_DEFAULT, WINDOW_MIN: WINDOW_MIN, WINDOW_MAX: WINDOW_MAX,
    LIMIT_DEFAULT: LIMIT_DEFAULT, LIMIT_MIN: LIMIT_MIN, LIMIT_MAX: LIMIT_MAX,
    TITLE: TITLE, CAPTION: CAPTION, TOP_KEYS: TOP_KEYS, TOPICS_KEYS: TOPICS_KEYS, COUNTER_KEYS: COUNTER_KEYS,
    API_MQTT_KEYS: API_MQTT_KEYS, WINDOW_KEYS: WINDOW_KEYS, RING_KEYS: RING_KEYS,
    FIELD_KEYS: FIELD_KEYS, ITEM_KEYS: ITEM_KEYS, VALID_KINDS: VALID_KINDS,
    WINDOW_PRESETS: WINDOW_PRESETS, LIMIT_PRESETS: LIMIT_PRESETS,
    WAITING: WAITING, E_422: E_422, E_UNREACH: E_UNREACH, E_TIMEOUT: E_TIMEOUT, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_OLD_API: E_OLD_API,
    exactKeys: exactKeys, normalizeDhtContinuity: normalizeDhtContinuity,
    fromInvoke: fromInvoke, createDhtContinuityState: createDhtContinuityState,
    clearDhtContinuityQuery: clearDhtContinuityQuery, stepDhtContinuity: stepDhtContinuity,
    buildDhtContinuityCard: buildDhtContinuityCard, renderDhtContinuityCard: renderDhtContinuityCard,
    createDhtContinuityPoller: createDhtContinuityPoller, lisbonStamp: lisbonStamp,
  };
})(typeof window !== "undefined" ? window : globalThis);
