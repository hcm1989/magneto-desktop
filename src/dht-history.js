/**
 * v1.112 - read-only Sabretooth DHT history (window.DhtHistory). Display only.
 * The GET runs in Rust (fetch_sabretooth_dht_history). This file has no network, no token, no timer.
 * Model port of magneto-web lib/dht-history.mjs at 98b4f0ab, plus the desktop deltas:
 * 1 h on mount, seq to Rust, Lisbon clocks labelled (Lisbon), and a DOM + createElementNS renderer.
 * parseIso / fmtDur are read lazily from global.LinkHealth at call time (this script loads before link-health.js).
 * Validator uses exactKeys at every object level (order-free). Sample wall times are not required to be non-decreasing.
 */
(function (global) {
  "use strict";
  var Err = global.ErrText || {};
  var UNAUTH = Err.UNAUTH || "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = Err.TOKEN_UNSET || "MAGNETO_API_TOKEN is not set";

  var WINDOW_DEFAULT = 3600;
  var WINDOW_MIN = 60;
  var WINDOW_MAX = 86400;
  var WINDOW_RE = /^(?:[1-9][0-9]{1,4})$/;
  var LISBON = "Europe/Lisbon";
  var LISBON_LABEL = " (Lisbon)";
  var SOURCE = "dht_stats_ring";
  var GAP_S = 30;
  var OLD_S = 30;
  var SAMPLE_PREVIEW = 50;
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TITLE = "Sabretooth DHT \u00b7 history \u00b7 read-only";
  var RESOLUTION = "DHT11 \u00b7 1 \u00b0C / 1 % steps \u00b7 panel air at the sensor, not room";
  var WAITING = "waiting for the first live DHT sample";
  var NO_SAMPLES = "no samples in this window";
  var CAP_NOTE = "(memory cap reached)";
  var LOADING = "loading\u2026";
  var LABEL = "dht history";
  var HOST_ID = "dht-history";
  var E_OLD_API = "DHT history needs magneto-api 0.128.0";
  var E_BAD = "DHT history unavailable (bad payload)";
  var E_SCHEMA = "DHT history: unsupported schema";
  var E_TIMEOUT = "DHT history timeout";
  var E_UNREACH = "DHT history unreachable";
  var E_WAIT = "no live dht samples yet";
  var E_422 = "DHT history: window rejected by the API (HTTP 422)";
  var E_400 = "dht history unavailable (HTTP 400)";
  var HTTP_RE = /^DHT history unavailable \(HTTP ([1-5][0-9][0-9])\)$/;
  var PRESETS = [
    { id: "900", windowS: 900, text: "15 min" },
    { id: "3600", windowS: 3600, text: "1 h" },
    { id: "21600", windowS: 21600, text: "6 h" },
    { id: "86400", windowS: 86400, text: "24 h" },
  ];
  var PRESET_WINDOWS = [900, 3600, 21600, 86400];
  var TOP_KEYS = ["schema_version", "source", "as_of", "as_of_t", "window_s", "covered_s", "complete", "truncated", "counter", "api_mqtt", "last", "temperature_c", "humidity_pct", "ring"];
  var COUNTER_KEYS = ["boot_t", "start", "uptime_s", "memory_only", "reset_on_restart"];
  var MQTT_KEYS = ["link", "down_for_s", "grace_s"];
  var LAST_KEYS = ["temperature_c", "humidity_pct", "last_live_at", "last_live_at_t", "age_s"];
  var FIELD_KEYS = ["count", "min", "max", "last", "samples"];
  var RING_KEYS = ["cap", "kept_temperature_c", "kept_humidity_pct", "truncated_24h"];
  var CHART_W = 280;
  var CHART_H = 48;
  var CHART_PAD = 3;
  var SVG_NS = "http://www.w3.org/2000/svg";

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }

  function parseIso(s) {
    var LH = global.LinkHealth;
    return LH && typeof LH.parseIso === "function" ? LH.parseIso(s) : null;
  }
  function fmtDur(s) {
    var LH = global.LinkHealth;
    return LH && typeof LH.fmtDur === "function" ? LH.fmtDur(s) : DASH;
  }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function parseDhtHistoryWindow(values) {
    if (!Array.isArray(values)) return null;
    if (values.length === 0) return WINDOW_DEFAULT;
    if (values.length > 1) return null;
    var raw = values[0];
    if (typeof raw !== "string" || !WINDOW_RE.test(raw)) return null;
    var n = Number(raw);
    if (!Number.isInteger(n) || n < WINDOW_MIN || n > WINDOW_MAX) return null;
    return n;
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function schema() { return { ok: false, code: 200, error: E_SCHEMA }; }

  function normField(f) {
    if (!exactKeys(f, FIELD_KEYS)) return null;
    if (!intGe0(f.count) || !Array.isArray(f.samples) || f.samples.length !== f.count) return null;
    var i, s, vals = [];
    for (i = 0; i < f.samples.length; i++) {
      s = f.samples[i];
      if (!Array.isArray(s) || s.length !== 2) return null;
      if (!fin(s[0]) || !(s[0] > 0) || !fin(s[1])) return null;
      vals.push(s[1]);
    }
    if (f.count === 0) {
      if (f.min !== null || f.max !== null || f.last !== null) return null;
      return { count: 0, min: null, max: null, last: null, samples: [] };
    }
    if (!fin(f.min) || !fin(f.max) || !fin(f.last)) return null;
    if (f.min > f.max) return null;
    var seenMin = false, seenMax = false;
    for (i = 0; i < vals.length; i++) {
      if (vals[i] < f.min || vals[i] > f.max) return null;
      if (vals[i] === f.min) seenMin = true;
      if (vals[i] === f.max) seenMax = true;
    }
    if (!seenMin || !seenMax) return null;
    if (f.last !== f.samples[f.count - 1][1]) return null;
    var samples = [];
    for (i = 0; i < f.samples.length; i++) samples.push([f.samples[i][0], f.samples[i][1]]);
    return { count: f.count, min: f.min, max: f.max, last: f.last, samples: samples };
  }

  function normalizeDhtHistory(body, requestedWindowS) {
    if (!obj(body)) return bad();
    if (body.schema_version !== 1) return schema();
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.source !== SOURCE) return bad();
    if (!parseIso(body.as_of)) return bad();
    if (!fin(body.as_of_t) || !(body.as_of_t > 0)) return bad();
    if (!Number.isInteger(requestedWindowS) || body.window_s !== requestedWindowS) return bad();
    if (!fin(body.covered_s) || body.covered_s < 0 || body.covered_s > body.window_s + 0.05) return bad();
    if (typeof body.complete !== "boolean" || typeof body.truncated !== "boolean") return bad();
    if (body.truncated === true && body.complete !== false) return bad();
    var c = body.counter, a = body.api_mqtt, l = body.last, r = body.ring;
    if (!exactKeys(c, COUNTER_KEYS) || !exactKeys(a, MQTT_KEYS) || !exactKeys(l, LAST_KEYS) || !exactKeys(r, RING_KEYS)) return bad();
    if (!fin(c.boot_t) || !parseIso(c.start) || !fin(c.uptime_s) || c.uptime_s < 0) return bad();
    if (c.memory_only !== true || c.reset_on_restart !== true) return bad();
    if (a.link !== "up" && a.link !== "down") return bad();
    if (!(a.down_for_s === null || (fin(a.down_for_s) && a.down_for_s >= 0))) return bad();
    if ((a.link === "up") !== (a.down_for_s === null)) return bad();
    if (!fin(a.grace_s) || a.grace_s < 0) return bad();
    if (!(l.temperature_c === null || fin(l.temperature_c))) return bad();
    if (!(l.humidity_pct === null || fin(l.humidity_pct))) return bad();
    if (!parseIso(l.last_live_at) || !fin(l.last_live_at_t) || !(l.last_live_at_t > 0) || !fin(l.age_s) || l.age_s < 0) return bad();
    var t = normField(body.temperature_c), h = normField(body.humidity_pct);
    if (!t || !h) return bad();
    if (!Number.isInteger(r.cap) || !(r.cap > 0)) return bad();
    if (!intGe0(r.kept_temperature_c) || r.kept_temperature_c > r.cap) return bad();
    if (!intGe0(r.kept_humidity_pct) || r.kept_humidity_pct > r.cap) return bad();
    if (typeof r.truncated_24h !== "boolean") return bad();
    if (t.count > r.kept_temperature_c || h.count > r.kept_humidity_pct) return bad();
    if (r.kept_temperature_c + r.kept_humidity_pct < 1) return bad();
    if (l.temperature_c === null && r.kept_temperature_c !== 0) return bad();
    if (l.humidity_pct === null && r.kept_humidity_pct !== 0) return bad();
    if (l.temperature_c !== null && r.kept_temperature_c === 0) return bad();
    if (l.humidity_pct !== null && r.kept_humidity_pct === 0) return bad();
    return { ok: true, body: pickDhtHistory(body) };
  }

  function pickDhtHistory(body) {
    function field(f) {
      var samples = [], i;
      for (i = 0; i < f.samples.length; i++) samples.push([f.samples[i][0], f.samples[i][1]]);
      return { count: f.count, min: f.min, max: f.max, last: f.last, samples: samples };
    }
    return {
      schema_version: body.schema_version,
      source: body.source,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      window_s: body.window_s,
      covered_s: body.covered_s,
      complete: body.complete,
      truncated: body.truncated,
      counter: {
        boot_t: body.counter.boot_t,
        start: body.counter.start,
        uptime_s: body.counter.uptime_s,
        memory_only: body.counter.memory_only,
        reset_on_restart: body.counter.reset_on_restart,
      },
      api_mqtt: { link: body.api_mqtt.link, down_for_s: body.api_mqtt.down_for_s, grace_s: body.api_mqtt.grace_s },
      last: {
        temperature_c: body.last.temperature_c,
        humidity_pct: body.last.humidity_pct,
        last_live_at: body.last.last_live_at,
        last_live_at_t: body.last.last_live_at_t,
        age_s: body.last.age_s,
      },
      temperature_c: field(body.temperature_c),
      humidity_pct: field(body.humidity_pct),
      ring: {
        cap: body.ring.cap,
        kept_temperature_c: body.ring.kept_temperature_c,
        kept_humidity_pct: body.ring.kept_humidity_pct,
        truncated_24h: body.ring.truncated_24h,
      },
    };
  }

  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    if (code === 401) return UNAUTH;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH || e === TOKEN_UNSET || e === E_WAIT || e === E_422 || e === E_400) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return { ok: false, code: 0, error: E_UNREACH };
    var reason = v.reason;
    if (reason === "superseded") return { superseded: true };
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset" };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized") return { ok: false, code: 401 };
    if (reason === "not_found") return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "wait") return { ok: false, code: 503, error: E_WAIT };
    if (reason === "invalid_window") return { ok: false, code: 200, error: E_BAD };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) ? v.code : 0;
      if (n === 422) return { ok: false, code: 422, error: E_422 };
      if (n === 401 || n === 403) return { ok: false, code: 401 };
      if (!(n >= 100 && n <= 599)) return { ok: false, code: 0, error: E_UNREACH };
      return { ok: false, code: n, error: "DHT history unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function fmtV(x) {
    if (x === null || x === undefined) return DASH;
    if (!fin(x)) return DASH;
    return Number.isInteger(x) ? String(x) : x.toFixed(1);
  }

  function lisbonHm(epochS) {
    if (!fin(epochS)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: LISBON, hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(new Date(epochS * 1000));
    } catch (e) {
      return null;
    }
  }

  function lisbonHms(epochS) {
    if (!fin(epochS)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: LISBON, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date(epochS * 1000));
    } catch (e) {
      return null;
    }
  }

  function axisLabel(epochS) {
    var hm = lisbonHm(epochS);
    return hm ? hm + LISBON_LABEL : DASH;
  }

  function chartGeometry(samples, asOfT, windowS, ymin, ymax) {
    var t0 = asOfT - windowS;
    var t1 = asOfT;
    var dx = t1 - t0 || 1;
    var flat = !fin(ymin) || !fin(ymax) || ymin === ymax;
    var dy = flat ? 1 : ymax - ymin;
    function xOf(t) { return CHART_PAD + ((t - t0) / dx) * (CHART_W - 2 * CHART_PAD); }
    function yOf(v) {
      if (flat) return CHART_H / 2;
      return CHART_H - CHART_PAD - ((v - ymin) / dy) * (CHART_H - 2 * CHART_PAD);
    }
    var segs = [];
    if (!samples || !samples.length) {
      return { t0: t0, t1: t1, width: CHART_W, height: CHART_H, segments: segs, dots: [], interpolated: false };
    }
    var cur = [samples[0]];
    var i, dt;
    for (i = 1; i < samples.length; i++) {
      dt = samples[i][0] - samples[i - 1][0];
      if (dt > GAP_S || dt < 0) {
        segs.push(cur);
        cur = [samples[i]];
      } else {
        cur.push(samples[i]);
      }
    }
    segs.push(cur);
    var segments = [];
    var dots = [];
    for (i = 0; i < segs.length; i++) {
      var pts = segs[i].map(function (pt) { return { t: pt[0], v: pt[1], x: xOf(pt[0]), y: yOf(pt[1]) }; });
      if (pts.length === 1) dots.push(pts[0]);
      else segments.push(pts);
    }
    return { t0: t0, t1: t1, width: CHART_W, height: CHART_H, segments: segments, dots: dots, interpolated: false };
  }

  function timestampsOf(samples) {
    var out = [], i;
    for (i = 0; i < samples.length; i++) out.push(samples[i][0]);
    return out;
  }

  function sameTimestamps(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function pairSampleRows(tempField, humField) {
    var ts = tempField && tempField.samples ? tempField.samples : [];
    var hs = humField && humField.samples ? humField.samples : [];
    var paired = ts.length === hs.length && sameTimestamps(timestampsOf(ts), timestampsOf(hs));
    var rows = [];
    var i, t, h, stamp;
    if (paired) {
      for (i = ts.length - 1; i >= 0 && rows.length < SAMPLE_PREVIEW; i--) {
        stamp = lisbonHms(ts[i][0]);
        rows.push({
          paired: true,
          t: ts[i][0],
          text: (stamp || DASH) + LISBON_LABEL + SEP + fmtV(ts[i][1]) + SEP + fmtV(hs[i][1]),
        });
      }
      return { paired: true, rows: rows };
    }
    var mixed = [];
    for (i = 0; i < ts.length; i++) mixed.push({ t: ts[i][0], i: i, field: "t", v: ts[i][1] });
    for (i = 0; i < hs.length; i++) mixed.push({ t: hs[i][0], i: i, field: "h", v: hs[i][1] });
    mixed.sort(function (a, b) {
      if (a.t !== b.t) return b.t - a.t;
      if (a.field !== b.field) return a.field < b.field ? -1 : 1;
      return b.i - a.i;
    });
    for (i = 0; i < mixed.length && rows.length < SAMPLE_PREVIEW; i++) {
      t = mixed[i];
      stamp = lisbonHms(t.t);
      rows.push({
        paired: false,
        t: t.t,
        text: (stamp || DASH) + LISBON_LABEL + SEP + (t.field === "t" ? fmtV(t.v) + SEP + DASH : DASH + SEP + fmtV(t.v)),
      });
    }
    return { paired: false, rows: rows };
  }

  function createDhtHistoryState() {
    return {
      phase: "idle",
      windowS: WINDOW_DEFAULT,
      custom: "",
      data: null,
      error: null,
      code: null,
      inflight: null,
    };
  }

  function reduceDhtHistoryGen(gen, event) {
    if (event && event.type === "bump") return gen + 1;
    return gen;
  }

  function stepDhtHistory(prev, event) {
    var p = prev || createDhtHistoryState();
    if (!event || !event.type) return p;
    if (event.type === "custom") {
      return { phase: p.phase, windowS: p.windowS, custom: typeof event.value === "string" ? event.value : "", data: p.data, error: p.error, code: p.code, inflight: p.inflight };
    }
    if (event.type === "loading") {
      return { phase: "loading", windowS: event.windowS, custom: p.custom, data: null, error: null, code: null, inflight: event.windowS };
    }
    if (event.type === "result") {
      if (p.inflight !== event.windowS) return p;
      var input = event.input;
      if (input && input.ok === true) {
        var n = normalizeDhtHistory(input.body, event.windowS);
        if (!n.ok) {
          return { phase: "error", windowS: p.windowS, custom: p.custom, data: null, error: n.error, code: n.code, inflight: null };
        }
        return { phase: "ok", windowS: p.windowS, custom: p.custom, data: n.body, error: null, code: 200, inflight: null };
      }
      var err = safeError(input);
      var code = input && fin(input.code) ? input.code : 0;
      var unauth = code === 401 || (input && input.kind === "token_unset");
      var phase = unauth ? "unauth" : err === E_WAIT ? "waiting" : "error";
      return {
        phase: phase,
        windowS: p.windowS,
        custom: p.custom,
        data: null,
        error: unauth ? (input && input.kind === "token_unset" ? TOKEN_UNSET : UNAUTH) : err,
        code: code,
        inflight: null,
      };
    }
    return p;
  }

  function fieldReadout(field, unit) {
    if (!field || field.count === 0) return NO_SAMPLES;
    return "min " + fmtV(field.min) + " " + unit + SEP + "max " + fmtV(field.max) + " " + unit + SEP + "last " + fmtV(field.last) + " " + unit + SEP + field.count + " samples";
  }

  function buildDhtHistoryCard(state) {
    var s = state || createDhtHistoryState();
    var customParsed = s.custom === "" ? WINDOW_DEFAULT : parseDhtHistoryWindow([s.custom]);
    var buttons = PRESETS.map(function (p) {
      return { id: p.id, windowS: p.windowS, text: p.text, pressed: s.windowS === p.windowS, disabled: false };
    });
    var busy = s.phase === "loading";
    var emptyBase = {
      title: TITLE,
      resolution: RESOLUTION,
      stateKey: s.phase,
      busy: busy,
      windowS: s.windowS,
      presets: buttons,
      custom: s.custom,
      applyDisabled: s.custom !== "" && customParsed == null,
      message: null,
      error: null,
      again: false,
      waiting: false,
      charts: null,
      tempReadout: null,
      humReadout: null,
      status: null,
      axisStart: null,
      axisEnd: null,
      asOfRaw: null,
      samples: null,
      ringLine: null,
      aria: TITLE,
    };
    if (s.phase === "idle" || s.phase === "loading") {
      emptyBase.message = LOADING;
      emptyBase.aria = TITLE + SEP + LOADING;
      return emptyBase;
    }
    if (s.phase === "waiting") {
      emptyBase.waiting = true;
      emptyBase.message = WAITING;
      emptyBase.aria = TITLE + SEP + WAITING;
      return emptyBase;
    }
    if (s.phase === "error" || s.phase === "unauth") {
      emptyBase.error = s.error || E_UNREACH;
      emptyBase.message = emptyBase.error;
      emptyBase.again = true;
      emptyBase.aria = TITLE + SEP + emptyBase.error;
      return emptyBase;
    }
    var d = s.data;
    if (!d) {
      emptyBase.error = E_UNREACH;
      emptyBase.message = E_UNREACH;
      emptyBase.again = true;
      return emptyBase;
    }
    var bothEmpty = d.temperature_c.count === 0 && d.humidity_pct.count === 0;
    var statusBits = ["covered " + fmtDur(d.covered_s) + " of " + fmtDur(d.window_s)];
    if (d.complete === false) statusBits.push(d.truncated ? CAP_NOTE : "building");
    if (d.api_mqtt.link === "down") statusBits.push("STALE" + SEP + "API broker link down " + fmtDur(d.api_mqtt.down_for_s));
    if (d.last.age_s > OLD_S) statusBits.push("STALE" + SEP + "last live sample " + fmtDur(d.last.age_s) + " ago");
    var axisStart = axisLabel(d.as_of_t - d.window_s);
    var axisEnd = axisLabel(d.as_of_t);
    var tempChart = d.temperature_c.count === 0 ? null : chartGeometry(d.temperature_c.samples, d.as_of_t, d.window_s, d.temperature_c.min, d.temperature_c.max);
    var humChart = d.humidity_pct.count === 0 ? null : chartGeometry(d.humidity_pct.samples, d.as_of_t, d.window_s, d.humidity_pct.min, d.humidity_pct.max);
    var paired = pairSampleRows(d.temperature_c, d.humidity_pct);
    var ringLine = "ring kept " + d.ring.kept_temperature_c + "/" + d.ring.cap + " temp, " + d.ring.kept_humidity_pct + "/" + d.ring.cap + " rh";
    var message = null;
    if (bothEmpty) message = NO_SAMPLES + SEP + "last live " + fmtDur(d.last.age_s) + " ago";
    var aria = TITLE + SEP + "window " + d.window_s + " s" + SEP +
      "temperature " + fieldReadout(d.temperature_c, "\u00b0C") + SEP +
      "humidity " + fieldReadout(d.humidity_pct, "%RH") + SEP +
      statusBits.join(SEP) + SEP + axisStart + " to " + axisEnd;
    return {
      title: TITLE,
      resolution: RESOLUTION,
      stateKey: "ok",
      busy: false,
      windowS: s.windowS,
      presets: buttons,
      custom: s.custom,
      applyDisabled: s.custom !== "" && customParsed == null,
      message: message,
      error: null,
      again: false,
      waiting: false,
      charts: {
        temperature: tempChart,
        humidity: humChart,
        tempEmpty: d.temperature_c.count === 0,
        humEmpty: d.humidity_pct.count === 0,
      },
      tempReadout: fieldReadout(d.temperature_c, "\u00b0C"),
      humReadout: fieldReadout(d.humidity_pct, "%RH"),
      status: statusBits.join(SEP),
      axisStart: axisStart,
      axisEnd: axisEnd,
      asOfRaw: d.as_of,
      samples: paired,
      ringLine: ringLine,
      aria: aria,
      sampleCount: d.temperature_c.count + d.humidity_pct.count,
    };
  }

  function el(doc, tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function svgEl(doc, tag, attrs) {
    var node = doc.createElementNS(SVG_NS, tag);
    var k;
    for (k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, String(attrs[k]));
    return node;
  }

  function renderChart(doc, chart, label) {
    var svg = svgEl(doc, "svg", {
      xmlns: SVG_NS,
      viewBox: "0 0 " + chart.width + " " + chart.height,
      width: "100%",
      height: String(chart.height),
      "aria-hidden": "true",
      "data-chart": label,
    });
    var i, j, d, seg, pt;
    for (i = 0; i < chart.segments.length; i++) {
      seg = chart.segments[i];
      d = "";
      for (j = 0; j < seg.length; j++) {
        pt = seg[j];
        d += (j === 0 ? "M" : "L") + pt.x.toFixed(1) + "," + pt.y.toFixed(1) + (j === seg.length - 1 ? "" : " ");
      }
      svg.appendChild(svgEl(doc, "path", { d: d, fill: "none", stroke: C_NUM, "stroke-width": "1" }));
    }
    for (i = 0; i < chart.dots.length; i++) {
      pt = chart.dots[i];
      svg.appendChild(svgEl(doc, "circle", { cx: pt.x.toFixed(1), cy: pt.y.toFixed(1), r: "1.5", fill: C_NUM }));
    }
    return svg;
  }

  function renderDhtHistoryCard(host, card) {
    if (!host || !card) return;
    var doc = host.ownerDocument;
    if (!doc || !doc.createElement) return;
    host.setAttribute("data-state", card.stateKey);
    var caption = host.querySelector(".dhh-caption");
    if (caption) caption.textContent = card.resolution;
    var buttons = host.querySelectorAll("[data-preset]");
    var i, j, b, id, spec;
    for (i = 0; i < buttons.length; i++) {
      b = buttons[i];
      id = b.getAttribute("data-preset");
      spec = null;
      for (j = 0; j < card.presets.length; j++) if (card.presets[j].id === id) spec = card.presets[j];
      if (!spec) continue;
      b.textContent = spec.text;
      b.disabled = !!spec.disabled;
      b.setAttribute("aria-pressed", spec.pressed ? "true" : "false");
    }
    var winIn = host.querySelector("#dhh-window");
    if (winIn && winIn.value !== card.custom) winIn.value = card.custom;
    var apply = host.querySelector("[data-apply]");
    if (apply) apply.disabled = !!card.applyDisabled;
    var result = host.querySelector(".dhh-result");
    if (result) {
      result.setAttribute("role", "group");
      result.setAttribute("aria-label", card.aria);
      result.setAttribute("aria-live", "polite");
      result.setAttribute("aria-busy", card.busy ? "true" : "false");
      var kids = [];
      if (card.charts) {
        var wrap = el(doc, "div", "dhh-charts");
        wrap.setAttribute("aria-hidden", "true");
        if (card.charts.tempEmpty) wrap.appendChild(el(doc, "p", "dhh-empty", NO_SAMPLES));
        else if (card.charts.temperature) wrap.appendChild(renderChart(doc, card.charts.temperature, "temperature"));
        if (card.tempReadout) {
          var tr = el(doc, "p", "dhh-row", card.tempReadout);
          tr.setAttribute("data-readout", "temperature");
          wrap.appendChild(tr);
        }
        if (card.charts.humEmpty) wrap.appendChild(el(doc, "p", "dhh-empty", NO_SAMPLES));
        else if (card.charts.humidity) wrap.appendChild(renderChart(doc, card.charts.humidity, "humidity"));
        if (card.humReadout) {
          var hr = el(doc, "p", "dhh-row", card.humReadout);
          hr.setAttribute("data-readout", "humidity");
          wrap.appendChild(hr);
        }
        if (card.axisStart && card.axisEnd) {
          var axis = el(doc, "p", "dhh-axis");
          axis.setAttribute("data-axis", "1");
          axis.appendChild(el(doc, "span", "", card.axisStart));
          axis.appendChild(el(doc, "span", "", card.axisEnd));
          wrap.appendChild(axis);
        }
        kids.push(wrap);
      }
      if (card.status) {
        var st = el(doc, "p", "dhh-foot", card.status);
        st.setAttribute("data-status", "1");
        kids.push(st);
      }
      if (card.asOfRaw) {
        var ao = el(doc, "p", "dhh-foot", card.asOfRaw + LISBON_LABEL);
        ao.setAttribute("data-as-of", "1");
        kids.push(ao);
      }
      if (card.message) {
        var msg = el(doc, "p", card.waiting || card.stateKey === "loading" || card.stateKey === "idle" ? "dhh-msg dhh-grey" : "dhh-msg", card.message);
        kids.push(msg);
      }
      if (card.again) {
        var retry = el(doc, "button", "", "Retry");
        retry.setAttribute("type", "button");
        retry.setAttribute("data-again", "1");
        kids.push(retry);
      }
      result.replaceChildren.apply(result, kids);
    }
    var samples = host.querySelector("[data-samples]");
    if (samples) {
      var sum = samples.querySelector("summary");
      if (sum) sum.textContent = "Samples (" + (card.sampleCount != null ? card.sampleCount : (card.samples ? card.samples.rows.length : 0)) + ")";
      var box = samples.querySelector(".dhh-samples");
      if (box) {
        var lines = [];
        if (card.samples) {
          for (i = 0; i < card.samples.rows.length; i++) lines.push(el(doc, "p", "dhh-row", card.samples.rows[i].text));
        }
        if (card.ringLine) lines.push(el(doc, "p", "dhh-foot", card.ringLine));
        box.replaceChildren.apply(box, lines);
      }
      samples.hidden = !card.samples;
    }
  }

  function createDhtHistoryController(opts) {
    var state = createDhtHistoryState();
    var gen = 0;
    var seq = 0;
    var stopped = false;

    function emit() { opts.onCard(buildDhtHistoryCard(state), state); }

    async function issue(windowS) {
      var id = reduceDhtHistoryGen(gen, { type: "bump" });
      gen = id;
      seq += 1;
      var wire = seq;
      state = stepDhtHistory(state, { type: "loading", windowS: windowS });
      emit();
      var input = null;
      var threw = null;
      try {
        input = await opts.fetchFn(windowS, wire);
      } catch (e) {
        threw = e;
      }
      if (id !== gen || stopped) return;
      if (!threw && input && input.superseded === true) return;
      if (threw) input = { ok: false, code: 0, error: threw.name === "TimeoutError" ? E_TIMEOUT : E_UNREACH };
      state = stepDhtHistory(state, { type: "result", input: input, windowS: windowS });
      emit();
    }

    return {
      start: function () { return issue(WINDOW_DEFAULT); },
      stop: function () {
        stopped = true;
        gen = reduceDhtHistoryGen(gen, { type: "bump" });
      },
      select: function (windowS) {
        var n = typeof windowS === "number" ? windowS : parseDhtHistoryWindow([String(windowS)]);
        if (n == null) return;
        return issue(n);
      },
      setCustom: function (value) {
        state = stepDhtHistory(state, { type: "custom", value: value });
        emit();
      },
      apply: function () {
        var n = parseDhtHistoryWindow(state.custom === "" ? [] : [state.custom]);
        if (n == null) return;
        return issue(n);
      },
      refresh: function () { return issue(state.windowS); },
      again: function () { return issue(state.windowS); },
      getState: function () { return state; },
      get gen() { return gen; },
    };
  }

  global.DhtHistory = {
    WINDOW_DEFAULT: WINDOW_DEFAULT, WINDOW_MIN: WINDOW_MIN, WINDOW_MAX: WINDOW_MAX, WINDOW_RE: WINDOW_RE,
    LISBON: LISBON, LISBON_LABEL: LISBON_LABEL, SOURCE: SOURCE, GAP_S: GAP_S, OLD_S: OLD_S, SAMPLE_PREVIEW: SAMPLE_PREVIEW,
    C_NUM: C_NUM, C_MUTED: C_MUTED, C_GREY: C_GREY, TITLE: TITLE, RESOLUTION: RESOLUTION, WAITING: WAITING,
    NO_SAMPLES: NO_SAMPLES, CAP_NOTE: CAP_NOTE, LOADING: LOADING, LABEL: LABEL, HOST_ID: HOST_ID,
    UNAUTH: UNAUTH, TOKEN_UNSET: TOKEN_UNSET, E_OLD_API: E_OLD_API, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA,
    E_TIMEOUT: E_TIMEOUT, E_UNREACH: E_UNREACH, E_WAIT: E_WAIT, E_422: E_422, E_400: E_400,
    PRESETS: PRESETS, PRESET_WINDOWS: PRESET_WINDOWS, TOP_KEYS: TOP_KEYS, COUNTER_KEYS: COUNTER_KEYS,
    MQTT_KEYS: MQTT_KEYS, LAST_KEYS: LAST_KEYS, FIELD_KEYS: FIELD_KEYS, RING_KEYS: RING_KEYS,
    CHART_W: CHART_W, CHART_H: CHART_H,
    exactKeys: exactKeys, parseDhtHistoryWindow: parseDhtHistoryWindow, normalizeDhtHistory: normalizeDhtHistory,
    pickDhtHistory: pickDhtHistory, safeError: safeError, fromInvoke: fromInvoke, fmtV: fmtV,
    lisbonHm: lisbonHm, lisbonHms: lisbonHms, axisLabel: axisLabel, chartGeometry: chartGeometry,
    pairSampleRows: pairSampleRows, createDhtHistoryState: createDhtHistoryState,
    reduceDhtHistoryGen: reduceDhtHistoryGen, stepDhtHistory: stepDhtHistory,
    buildDhtHistoryCard: buildDhtHistoryCard, renderDhtHistoryCard: renderDhtHistoryCard,
    createDhtHistoryController: createDhtHistoryController,
  };
})(typeof window !== "undefined" ? window : globalThis);
