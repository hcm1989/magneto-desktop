/**
 * v1.91 - read-only kWh for a Lisbon date range (window.EnergyWindow). Display only.
 * The GET runs in Rust (fetch_energy_window). This file has no network, no token, no timer.
 * Model port of magneto-web lib/energy-window.mjs @ 70fe70b33f768ca21f771293bef1182ec3ce761f,
 * plus the desktop deltas: caption (on the 1st), preset+range dedup, "this app", seq to Rust,
 * a total Lisbon clock, and a DOM renderer. formatDayLong and asOfClock match src/energy-months.js:100 and :111.
 * UNAUTH and TOKEN_UNSET are window.ErrText when that script loaded first, else the same literals.
 * seq guard line 143
 */
(function (global) {
  "use strict";
  var Err = global.ErrText || {};
  var UNAUTH = Err.UNAUTH || "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = Err.TOKEN_UNSET || "MAGNETO_API_TOKEN is not set";

  var MAX_DAYS = 400;
  var DATE_MIN = "2020-01-01";
  var DATE_MAX = "2100-12-31";
  var LISBON = "Europe/Lisbon";
  var DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  var AS_OF_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[+-][0-9]{2}:[0-9]{2}$/;
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#fbbf24";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var SEP = " \u00b7 ";
  var EM = "\u2014";
  var TITLE = "Energy in a date range \u00b7 read-only";
  var CAPTION = "Presets use the Europe/Lisbon calendar and end at yesterday. Until today's midnight reading is stored, Yesterday, Last 7 days, This month so far, and (on the 1st) Last month stay pending. The figure is the API's own kWh. Nothing is estimated.";
  var LOADING = "loading\u2026";
  var LABEL = "energy window";
  var E_OLD_API = "energy window needs magneto-api 0.122.0";
  var E_BAD = "energy window unavailable (bad payload)";
  var E_SCHEMA = "energy window: unsupported schema";
  var E_TIMEOUT = "energy window timeout";
  var E_UNREACH = "energy window unreachable";
  var E_WAIT = "no energy snapshots yet (FastAPI 503)";
  var E_TZ = "energy window unavailable (API timezone, HTTP 503)";
  var E_422 = "energy window: range rejected by the API (HTTP 422)";
  var E_400 = "energy window unavailable (HTTP 400)";
  var E_CLOCK = "energy window: Lisbon calendar unavailable";
  var OK_NOTE = "Difference of two stored midnight readings. Nothing is estimated.";
  var TZ_NOTE = "API calendar is not Europe/Lisbon: preset dates may be off by a day";
  var SKEW_PREFIX = "dates were computed by this app; the API's today is ";
  var HINT_OPEN = "ends today or later: not closed yet (Lisbon)";
  var HINT_FUTURE = "starts in the future";
  var RETENTION = "readings are kept 400 days";
  var BLIND = "Both boundary readings exist and no decrease was seen among the stored readings in this range. No decrease is vacuously true when no interior snapshot is stored. A reset during a gap in the stored days is not detected.";
  var R_MISSING = "missing snapshot";
  var R_DECREASED = "counter decreased";
  var REASON_ENTER = "enter both dates";
  var REASON_BAD = "bad date";
  var REASON_BOUNDS = "date out of bounds";
  var REASON_ORDER = "end before start";
  var REASON_LONG = "period too long";
  var STATUSES = ["ok", "partial", "pending", "unknown"];
  var BODY_KEYS = ["schema_version", "source", "tz", "as_of", "as_of_t", "today", "start", "end", "days", "status", "reason", "snap_start", "snap_end", "late", "wh", "kwh", "snapshots"];
  var SNAP_KEYS = ["wh", "t", "late", "date"];
  var STORE_KEYS = ["count", "first_day", "last_day", "retention_days"];
  var PRESET_ORDER = ["yesterday", "last7", "monthSoFar", "lastMonth"];
  var PRESET_LABEL = { yesterday: "Yesterday", last7: "Last 7 days", monthSoFar: "This month so far", lastMonth: "Last month" };
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var HTTP_RE = /^energy window unavailable \(HTTP ([1-5][0-9][0-9])\)$/;

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function pad4(n) { var s = String(n); while (s.length < 4) s = "0" + s; return s; }

  /** "1 Nov" from YYYY-MM-DD. Copy of src/energy-months.js formatDayShort. */
  function formatDayShort(ymd) {
    if (typeof ymd !== "string" || !DATE_RE.test(ymd)) return null;
    var n = Number(ymd.slice(5, 7));
    var d = Number(ymd.slice(8, 10));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    return d + " " + MONTH_NAMES[n - 1];
  }
  /** "1 Nov 2026". Copy of src/energy-months.js:100. */
  function formatDayLong(ymd) {
    var short = formatDayShort(ymd);
    if (!short || typeof ymd !== "string") return null;
    return short + " " + ymd.slice(0, 4);
  }
  /** "12:00". Copy of src/energy-months.js:111. */
  function asOfClock(asOf) {
    if (typeof asOf !== "string" || !AS_OF_RE.test(asOf)) return null;
    return asOf.slice(11, 16);
  }

  function ymdParts(s) {
    if (typeof s !== "string" || !DATE_RE.test(s)) return null;
    var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
    if (y < 1) return null;
    var t = new Date(0);
    t.setUTCFullYear(y, m - 1, d);
    t.setUTCHours(0, 0, 0, 0);
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return { y: y, m: m, d: d, ms: t.getTime() };
  }
  function formatYmd(ms) {
    var t = new Date(ms);
    return pad4(t.getUTCFullYear()) + "-" + pad2(t.getUTCMonth() + 1) + "-" + pad2(t.getUTCDate());
  }
  function addDays(ymd, n) {
    var p = ymdParts(ymd);
    if (!p || !fin(n) || !Number.isInteger(n)) return null;
    return formatYmd(p.ms + n * 86400000);
  }
  function inclusiveDays(start, end) {
    var a = ymdParts(start), b = ymdParts(end);
    if (!a || !b) return null;
    return Math.round((b.ms - a.ms) / 86400000) + 1;
  }

  /**
   * Europe/Lisbon calendar day, or null. Total: nowFn, the constructor, formatToParts and the parts
   * walk all sit in the try (N-134). A non-array parts value is null, never a throw.
   */
  function lisbonToday(nowMs) {
    try {
      if (typeof nowMs === "function") nowMs = nowMs();
      if (!fin(nowMs)) return null;
      var fmt = new Intl.DateTimeFormat("en-GB", { timeZone: LISBON, year: "numeric", month: "2-digit", day: "2-digit" });
      var parts = fmt.formatToParts(new Date(nowMs));
      if (!Array.isArray(parts)) return null;
      var map = {};
      for (var i = 0; i < parts.length; i++) {
        var part = parts[i];
        if (!part || typeof part !== "object") return null;
        map[part.type] = part.value;
      }
      if (!map.year || !map.month || !map.day) return null;
      var ymd = pad4(Number(map.year)) + "-" + map.month + "-" + map.day;
      return ymdParts(ymd) ? ymd : null;
    } catch (e) {
      return null;
    }
  }

  /** Wire seq base. isSafeInteger on the product (N-133), capped 2^32 below 2^53 so base + id stays exact (N-140); else 0. seq guard line 143 */
  function seqBase(nowMs) {
    var product = nowMs * 1024;
    if (Number.isSafeInteger(product) && product >= 0 && product <= Math.pow(2, 53) - Math.pow(2, 32)) return product;
    return 0;
  }

  function presets(today) {
    if (!ymdParts(today)) return null;
    var yest = addDays(today, -1);
    var first = today.slice(0, 8) + "01";
    var onFirst = today.slice(8) === "01";
    var prevEnd = addDays(first, -1);
    var prevStart = prevEnd.slice(0, 8) + "01";
    return {
      today: today,
      yesterday: { id: "yesterday", label: "Yesterday", start: yest, end: yest, disabled: false, scent: null },
      last7: { id: "last7", label: "Last 7 days", start: addDays(today, -7), end: yest, disabled: false, scent: "7 closed days" },
      monthSoFar: { id: "monthSoFar", label: "This month so far", start: onFirst ? null : first, end: onFirst ? null : yest, disabled: onFirst, scent: null },
      lastMonth: { id: "lastMonth", label: "Last month", start: prevStart, end: prevEnd, disabled: false, scent: null },
    };
  }

  function validateRange(start, end) {
    if (typeof start !== "string" || typeof end !== "string" || !ymdParts(start) || !ymdParts(end)) return { ok: false, reason: REASON_BAD };
    if (start < DATE_MIN || end > DATE_MAX || start > DATE_MAX || end < DATE_MIN) return { ok: false, reason: REASON_BOUNDS };
    if (end < start) return { ok: false, reason: REASON_ORDER };
    var days = inclusiveDays(start, end);
    if (days == null || days > MAX_DAYS) return { ok: false, reason: REASON_LONG };
    return { ok: true, start: start, end: end };
  }
  function customForm(start, end) {
    if (start == null || end == null || start === "" || end === "") return { ok: false, message: REASON_ENTER };
    var v = validateRange(start, end);
    if (!v.ok) return { ok: false, message: v.reason };
    return { ok: true, message: null, start: v.start, end: v.end };
  }
  function rangeHint(start, end, today) {
    if (!ymdParts(start) || !ymdParts(end) || !ymdParts(today)) return null;
    if (start > today) return HINT_FUTURE;
    if (end >= today) return HINT_OPEN;
    return null;
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function mapEnergyWindowHttp(status, detail) {
    if (status === 401) return { ok: false, code: 401 };
    if (status === 404) return { ok: false, code: 404, error: E_OLD_API };
    if (status === 422) return { ok: false, code: 422, error: E_422 };
    if (status === 400) return { ok: false, code: 400, error: E_400 };
    if (status === 503 && detail === "no energy snapshots yet") return { ok: false, code: 503, error: E_WAIT };
    if (status === 503 && detail === "timezone unavailable") return { ok: false, code: 503, error: E_TZ };
    return { ok: false, code: status, error: LABEL + " unavailable (HTTP " + status + ")" };
  }
  function canonReason(status, reason) {
    if (status !== "unknown") return null;
    return reason === R_MISSING ? R_MISSING : reason === R_DECREASED ? R_DECREASED : null;
  }
  function normSnap(v, expectDate) {
    if (v == null) return { ok: true, value: null };
    if (!obj(v)) return { ok: false };
    for (var i = 0; i < SNAP_KEYS.length; i++) if (!(SNAP_KEYS[i] in v)) return { ok: false };
    if (typeof v.wh !== "number" || !Number.isSafeInteger(v.wh) || v.wh < 0) return { ok: false };
    if (typeof v.t !== "string" || !AS_OF_RE.test(v.t)) return { ok: false };
    if (typeof v.late !== "boolean") return { ok: false };
    if (v.date !== expectDate || !ymdParts(v.date)) return { ok: false };
    return { ok: true, value: { wh: v.wh, t: v.t, late: v.late, date: v.date } };
  }

  function normalizeEnergyWindow(body, req) {
    // INV-1
    if (!obj(body)) return bad();
    for (var i = 0; i < BODY_KEYS.length; i++) if (!(BODY_KEYS[i] in body)) return bad();
    // /INV-1
    if (body.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    // INV-2
    if (!obj(req) || body.start !== req.start || body.end !== req.end) return bad();
    if (!ymdParts(body.start) || !ymdParts(body.end)) return bad();
    var days = inclusiveDays(body.start, body.end);
    if (body.days !== days) return bad();
    // /INV-2
    // INV-3
    if (STATUSES.indexOf(body.status) < 0) return bad();
    // /INV-3
    // INV-4
    if (!ymdParts(body.today) || typeof body.as_of !== "string" || asOfClock(body.as_of) === null) return bad();
    if (typeof body.source !== "string" || typeof body.tz !== "string") return bad();
    if (!fin(body.as_of_t)) return bad();
    if (typeof body.late !== "boolean") return bad();
    // /INV-4
    var end1 = addDays(body.end, 1);
    if (!end1) return bad();
    var ss = normSnap(body.snap_start, body.start);
    var se = normSnap(body.snap_end, end1);
    // INV-10
    if (!ss.ok || !se.ok) return bad();
    // /INV-10
    var sn = body.snapshots;
    if (!obj(sn)) return bad();
    for (var k = 0; k < STORE_KEYS.length; k++) if (!(STORE_KEYS[k] in sn)) return bad();
    // INV-11
    if (typeof sn.count !== "number" || !Number.isSafeInteger(sn.count) || sn.count < 1) return bad();
    if (!ymdParts(sn.first_day) || !ymdParts(sn.last_day)) return bad();
    if (sn.first_day > sn.last_day || sn.last_day > body.today) return bad();
    if (typeof sn.retention_days !== "number" || !Number.isSafeInteger(sn.retention_days) || sn.retention_days < 1) return bad();
    if (ss.value && (ss.value.date < sn.first_day || ss.value.date > sn.last_day)) return bad();
    if (se.value && (se.value.date < sn.first_day || se.value.date > sn.last_day)) return bad();
    // /INV-11
    var status = body.status;
    // INV-12 defence in depth; unreachable alone (EM17 equivalent, no row)
    if ((status === "ok" || status === "partial") && end1 > body.today) return bad();
    // /INV-12
    if (status === "ok" || status === "partial") {
      // INV-7a
      if (body.reason !== null) return bad();
      // /INV-7a
      // INV-5
      if (typeof body.wh !== "number" || !Number.isSafeInteger(body.wh) || body.wh < 0) return bad();
      if (!fin(body.kwh) || body.kwh < 0) return bad();
      if (Math.abs(body.kwh * 10 - Math.round(body.kwh * 10)) > 1e-6) return bad();
      // /INV-5
      // INV-6
      if (Math.round(body.kwh * 10) !== Math.round(body.wh / 100)) return bad();
      // /INV-6
      // INV-9
      if (!ss.value || !se.value) return bad();
      if (body.wh !== se.value.wh - ss.value.wh) return bad();
      if (ss.value.date !== body.start || se.value.date !== end1) return bad();
      // /INV-9
      // INV-8
      if (status === "ok" && (body.late !== false || ss.value.late || se.value.late)) return bad();
      if (status === "partial" && (body.late !== true || (!ss.value.late && !se.value.late))) return bad();
      // /INV-8
    } else {
      // INV-7b
      if (body.wh !== null || body.kwh !== null) return bad();
      if (status === "unknown") {
        if (body.reason !== null && typeof body.reason !== "string") return bad();
      } else if (body.reason !== null) return bad();
      // /INV-7b
    }
    return {
      ok: true,
      view: {
        tzLisbon: body.tz === LISBON,
        asOf: body.as_of,
        today: body.today,
        start: body.start,
        end: body.end,
        days: days,
        status: status,
        reason: canonReason(status, body.reason),
        snapStart: ss.value,
        snapEnd: se.value,
        late: body.late,
        wh: status === "ok" || status === "partial" ? body.wh : null,
        kwh: status === "ok" || status === "partial" ? body.kwh : null,
        snapshots: { count: sn.count, first: sn.first_day, last: sn.last_day },
      },
    };
  }

  function pickSnap(s) {
    if (s == null) return null;
    return { wh: s.wh, t: s.t, late: s.late, date: s.date };
  }
  function pickEnergyWindow(body) {
    var sn = body.snapshots;
    return {
      schema_version: body.schema_version,
      source: "",
      tz: body.tz === LISBON ? LISBON : "",
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      today: body.today,
      start: body.start,
      end: body.end,
      days: body.days,
      status: body.status,
      reason: canonReason(body.status, body.reason),
      snap_start: pickSnap(body.snap_start),
      snap_end: pickSnap(body.snap_end),
      late: body.late,
      wh: body.wh,
      kwh: body.kwh,
      snapshots: { count: sn.count, first_day: sn.first_day, last_day: sn.last_day, retention_days: sn.retention_days },
    };
  }

  function catchEnergyWindow(e, responded) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return E_TIMEOUT;
    if (responded === true) return E_BAD;
    if (e instanceof Error && e.message === TOKEN_UNSET) return TOKEN_UNSET;
    return E_UNREACH;
  }
  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH || e === E_WAIT || e === E_TZ || e === E_422 || e === E_400 || e === E_CLOCK || e === TOKEN_UNSET) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }

  /** Rust {code, body, reason} -> the input stepEnergyWindow reads. superseded is not an error. */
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
    if (reason === "tz") return { ok: false, code: 503, error: E_TZ };
    if (reason === "invalid_range") return { ok: false, code: 200, error: E_BAD };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) ? v.code : 0;
      if (n === 422) return { ok: false, code: 422, error: E_422 };
      if (n === 400) return { ok: false, code: 400, error: E_400 };
      if (n === 401) return { ok: false, code: 401 };
      if (!(n >= 100 && n <= 599)) return { ok: false, code: 0, error: E_UNREACH };
      return { ok: false, code: n, error: LABEL + " unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function createEnergyWindowState() {
    return {
      phase: "idle", presets: null, selected: "lastMonth", today: null,
      customStart: "", customEnd: "", range: null, data: null, error: null, code: null, inflight: null,
    };
  }
  function stepEnergyWindow(prev, event) {
    var p = prev || createEnergyWindowState();
    if (!event || !event.type) return p;
    if (event.type === "custom") {
      return {
        phase: p.phase, presets: p.presets, selected: p.selected, today: p.today,
        customStart: typeof event.start === "string" ? event.start : "",
        customEnd: typeof event.end === "string" ? event.end : "",
        range: p.range, data: p.data, error: p.error, code: p.code, inflight: p.inflight,
      };
    }
    if (event.type === "loading") {
      return {
        phase: "loading", presets: event.presets, selected: event.selected, today: event.today,
        customStart: p.customStart, customEnd: p.customEnd,
        range: { start: event.start, end: event.end },
        data: null, error: null, code: null,
        inflight: { start: event.start, end: event.end, selected: event.selected },
      };
    }
    if (event.type === "result") {
      if (p.inflight && (p.inflight.start !== event.start || p.inflight.end !== event.end)) return p;
      var input = event.input;
      if (input && input.superseded === true) return p;
      if (input && input.ok === true) {
        var n = normalizeEnergyWindow(input.body, { start: event.start, end: event.end });
        if (!n.ok) {
          return {
            phase: "error", presets: p.presets, selected: p.selected, today: p.today,
            customStart: p.customStart, customEnd: p.customEnd, range: p.range,
            data: null, error: n.error, code: n.code, inflight: null,
          };
        }
        return {
          phase: n.view.status, presets: p.presets, selected: p.selected, today: p.today,
          customStart: p.customStart, customEnd: p.customEnd,
          range: { start: n.view.start, end: n.view.end },
          data: n.view, error: null, code: 200, inflight: null,
        };
      }
      var err = safeError(input);
      var code = input && fin(input.code) ? input.code : 0;
      var phase = code === 401 ? "unauth" : err === E_WAIT ? "waiting" : "error";
      return {
        phase: phase, presets: p.presets, selected: p.selected, today: p.today,
        customStart: p.customStart, customEnd: p.customEnd, range: p.range,
        data: null, error: phase === "unauth" ? UNAUTH : err, code: code, inflight: null,
      };
    }
    return p;
  }

  function presetText(p) {
    if (p.disabled) return "This month so far \u00b7 from the 2nd";
    var text = p.label + SEP + (formatDayLong(p.start) || p.start) + " \u2013 " + (formatDayLong(p.end) || p.end);
    if (p.scent) text += SEP + p.scent;
    return text;
  }
  function headingOf(start, end) {
    var n = inclusiveDays(start, end);
    var noun = n === 1 ? "calendar day" : "calendar days";
    return (formatDayLong(start) || start) + " \u2013 " + (formatDayLong(end) || end) + SEP + n + " " + noun;
  }
  function valueOf(view) {
    if (!view) return null;
    if (view.status === "ok") return view.kwh.toFixed(1) + " kWh";
    if (view.status === "partial") return view.kwh.toFixed(1) + " kWh (partial)";
    return EM;
  }
  function lateSide(view) {
    var a = !!(view.snapStart && view.snapStart.late);
    var b = !!(view.snapEnd && view.snapEnd.late);
    if (a && b) return "both";
    if (a) return "start";
    return "end";
  }
  function pendingNote(view) {
    var end1 = addDays(view.end, 1);
    var shown = formatDayLong(end1) || end1;
    if (view.start > view.today) return "Starts in the future: waits for the midnight reading of " + shown + ".";
    if (end1 > view.today) return "Not closed yet: waits for the midnight reading of " + shown + ".";
    if (end1 === view.today && view.snapEnd == null) return "Waiting for today's midnight reading to be stored.";
    return "Pending.";
  }
  function unknownNote(view) {
    if (view.reason === R_DECREASED) return "No number: the meter counter went down inside this range (reset or rollover).";
    if (view.reason !== R_MISSING) return "No number.";
    var bits = ["No number: a midnight reading at a range boundary is not stored."];
    if (view.snapStart == null) bits.push("start reading " + view.start + " missing");
    if (view.snapEnd == null) bits.push("end reading " + addDays(view.end, 1) + " missing");
    bits.push("newest stored reading: " + view.snapshots.last);
    if (view.snapStart == null) bits.push("oldest stored reading: " + view.snapshots.first);
    return bits.join(" ");
  }
  function noteOf(view) {
    if (view.status === "ok") return OK_NOTE;
    if (view.status === "partial") return "A boundary reading was taken late (" + lateSide(view) + "). The figure can be slightly off.";
    if (view.status === "pending") return pendingNote(view);
    return unknownNote(view);
  }
  function snapAudit(label, snap) {
    if (snap == null) return label + ": not stored";
    var clock = asOfClock(snap.t) || EM;
    return label + ": " + snap.date + " " + snap.wh + " Wh " + clock + " late " + (snap.late ? "yes" : "no");
  }
  function auditOf(view) {
    var lines = [snapAudit("start reading", view.snapStart), snapAudit("end reading", view.snapEnd)];
    if (view.status === "ok" || view.status === "partial") lines.push("difference " + view.wh + " Wh");
    lines.push("readings stored: " + view.snapshots.first + " \u2026 " + view.snapshots.last + " (" + view.snapshots.count + ")");
    lines.push(BLIND);
    return lines;
  }
  function toneOf(phase) {
    if (phase === "ok") return "green";
    if (phase === "partial") return "amber";
    return "grey";
  }
  function toneColor(tone) {
    return tone === "green" ? C_GREEN : tone === "amber" ? C_AMBER : C_GREY;
  }

  function buildEnergyWindowCard(state) {
    var s = state || createEnergyWindowState();
    var form = customForm(s.customStart, s.customEnd);
    var hint = form.ok ? rangeHint(form.start, form.end, s.today) : null;
    var buttons = [];
    if (!s.presets) {
      for (var j = 0; j < PRESET_ORDER.length; j++) buttons.push({ id: PRESET_ORDER[j], text: PRESET_LABEL[PRESET_ORDER[j]], pressed: false, disabled: true });
    } else {
      for (var i = 0; i < PRESET_ORDER.length; i++) {
        var p = s.presets[PRESET_ORDER[i]];
        buttons.push({ id: p.id, text: presetText(p), pressed: s.selected === p.id, disabled: !!p.disabled });
      }
    }
    var d = s.data;
    var heading = null, value = null, note = null, footer = null, audit = null, tzNote = null, skewNote = null, pill = null;
    if (d) {
      heading = headingOf(d.start, d.end);
      value = valueOf(d);
      note = noteOf(d);
      pill = d.status;
      var clock = asOfClock(d.asOf);
      footer = "as of " + (clock || EM) + " (API time)";
      audit = auditOf(d);
      if (!d.tzLisbon) tzNote = TZ_NOTE;
      if (s.today && d.today !== s.today) skewNote = SKEW_PREFIX + d.today;
    } else if (s.phase === "loading" && s.range) {
      heading = headingOf(s.range.start, s.range.end);
    }
    var message = null;
    if (s.phase === "idle" || s.phase === "loading") message = LOADING;
    else if (!d && s.error) message = s.error;
    else if (s.phase === "invalid") message = form.message;
    var again = s.phase === "ok" || s.phase === "partial" || s.phase === "pending" || s.phase === "unknown" || s.phase === "error" || s.phase === "waiting" || s.phase === "unauth";
    var ariaBits = [TITLE];
    if (pill) ariaBits.push(pill);
    if (heading) ariaBits.push(heading);
    if (value) ariaBits.push(value);
    if (note) ariaBits.push(note);
    if (message) ariaBits.push(message);
    if (footer) ariaBits.push(footer);
    return {
      title: TITLE,
      stateKey: s.phase,
      tone: toneOf(s.phase),
      pill: pill,
      busy: s.phase === "loading",
      message: message,
      heading: heading,
      value: value,
      note: note,
      tzNote: tzNote,
      skewNote: skewNote,
      hint: hint,
      footer: footer,
      again: again,
      audit: audit,
      presets: buttons,
      customStart: s.customStart,
      customEnd: s.customEnd,
      clockNote: s.today == null && s.phase !== "idle" ? E_CLOCK : null,
      customMessage: form.message,
      applyDisabled: !form.ok,
      retention: RETENTION,
      caption: CAPTION,
      aria: ariaBits.join(SEP),
    };
  }

  function el(doc, tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }
  function renderEnergyWindowCard(host, card) {
    if (!host || !card) return;
    var doc = host.ownerDocument;
    if (!doc || !doc.createElement) return;
    host.setAttribute("data-state", card.stateKey);
    var caption = host.querySelector(".ew-caption");
    if (caption) caption.textContent = card.caption;
    var buttons = host.querySelectorAll("[data-preset]");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var id = b.getAttribute("data-preset");
      var spec = null;
      for (var j = 0; j < card.presets.length; j++) if (card.presets[j].id === id) spec = card.presets[j];
      if (!spec) continue;
      b.textContent = spec.text;
      b.disabled = !!spec.disabled;
      b.setAttribute("aria-pressed", spec.pressed ? "true" : "false");
    }
    var from = host.querySelector("#ew-from");
    var to = host.querySelector("#ew-to");
    if (from && from.value !== card.customStart) from.value = card.customStart;
    if (to && to.value !== card.customEnd) to.value = card.customEnd;
    var apply = host.querySelector("[data-apply]");
    if (apply) apply.disabled = !!card.applyDisabled;
    var customMsg = host.querySelector(".ew-custom-msg");
    if (customMsg) customMsg.textContent = card.customMessage || "";
    var ret = host.querySelector(".ew-retention");
    if (ret) ret.textContent = card.retention;
    var result = host.querySelector(".ew-result");
    if (result) {
      result.setAttribute("role", "group");
      result.setAttribute("aria-label", card.aria);
      result.setAttribute("aria-live", "polite");
      result.setAttribute("aria-busy", card.busy ? "true" : "false");
      if (!result.hasAttribute("tabindex")) result.setAttribute("tabindex", "-1");
      var kids = [];
      if (card.clockNote) kids.push(el(doc, "p", "ew-clock", card.clockNote));
      if (card.heading) kids.push(el(doc, "p", "ew-heading", card.heading));
      if (card.value) kids.push(el(doc, "p", "ew-value ew-" + card.tone, card.value));
      if (card.pill) kids.push(el(doc, "p", "ew-pill", card.pill));
      if (card.note) kids.push(el(doc, "p", "ew-note", card.note));
      if (card.message) kids.push(el(doc, "p", "ew-msg", card.message));
      if (card.hint) kids.push(el(doc, "p", "ew-hint", card.hint));
      if (card.tzNote) kids.push(el(doc, "p", "ew-tz", card.tzNote));
      if (card.skewNote) kids.push(el(doc, "p", "ew-skew", card.skewNote));
      if (card.footer) kids.push(el(doc, "p", "ew-foot", card.footer));
      result.replaceChildren.apply(result, kids);
    }
    var again = host.querySelector("[data-again]");
    if (again) {
      var focused = doc.activeElement === again;
      again.hidden = !card.again;
      again.textContent = "Check again";
      if (focused && again.hidden && result && typeof result.focus === "function") result.focus({ preventScroll: true });
    }
    var audit = host.querySelector(".ew-audit");
    if (audit) {
      var lines = [];
      if (card.audit) for (var a = 0; a < card.audit.length; a++) lines.push(el(doc, "p", "ew-audit-line", card.audit[a]));
      audit.replaceChildren.apply(audit, lines);
    }
  }

  /**
   * The Lisbon day, or null when the clock is unusable. N-141: a day whose four presets are not all inside
   * DATE_MIN..DATE_MAX (a dead RTC, 1970; or after 2100) is as unusable as a clock that throws: the same clock-down card.
   * The window comes from validateRange, so it cannot drift from DATE_MIN/DATE_MAX (the Rust bounds are the same literals, EW25).
   */
  function todayFrom(nowFn) {
    var t = lisbonToday(nowFn);
    var set = presets(t);
    if (!set) return null;
    for (var i = 0; i < PRESET_ORDER.length; i++) {
      var p = set[PRESET_ORDER[i]];
      if (!p.disabled && !validateRange(p.start, p.end).ok) return null;
    }
    return t;
  }

  /** One request at a time. Dedup key is preset + start + end. The seq check runs before any error mapping. */
  function createEnergyWindowController(opts) {
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createEnergyWindowState();
    var seq = 0;
    var stopped = false;
    var base = 0;
    try { base = seqBase(nowFn()); } catch (e0) { base = 0; }

    function emit() { opts.onCard(buildEnergyWindowCard(state), state); }
    function clockDown() {
      seq += 1;
      state = {
        phase: "error", presets: null, selected: state.selected, today: null,
        customStart: state.customStart, customEnd: state.customEnd, range: null,
        data: null, error: E_CLOCK, code: 0, inflight: null,
      };
      emit();
    }
    async function issue(start, end, selected, why, retried) {
      if (why !== "again" && state.inflight && state.inflight.selected === selected && state.inflight.start === start && state.inflight.end === end) return;
      var id = ++seq;
      var wire = base + id;
      var today = todayFrom(nowFn);
      state = stepEnergyWindow(state, { type: "loading", presets: presets(today), today: today, selected: selected, start: start, end: end });
      emit();
      var input = null;
      var threw = null;
      try {
        input = await opts.fetchFn(start, end, wire);
      } catch (e) {
        threw = e;
      }
      // seq check before error mapping (superseded / timeout of an older id is never shown)
      if (id !== seq || stopped) return;
      if (!threw && input && input.superseded === true) {
        if (!retried) return issue(start, end, selected, "again", true);
        input = { ok: false, code: 0, error: E_UNREACH };
      }
      if (threw) input = { ok: false, code: 0, error: threw.name === "TimeoutError" ? E_TIMEOUT : E_UNREACH };
      state = stepEnergyWindow(state, { type: "result", input: input, start: start, end: end });
      emit();
    }
    return {
      start: function () {
        var today = todayFrom(nowFn);
        var set0 = presets(today);
        if (!set0) { clockDown(); return; }
        var p = set0.lastMonth;
        return issue(p.start, p.end, "lastMonth", "mount");
      },
      stop: function () { stopped = true; seq += 1; },
      select: function (id) {
        var today = todayFrom(nowFn);
        var set = presets(today);
        if (!set) { clockDown(); return; }
        var p = set[id];
        if (!p || p.disabled) return;
        return issue(p.start, p.end, id, "preset");
      },
      setCustom: function (start, end) {
        state = stepEnergyWindow(state, { type: "custom", start: start, end: end });
        emit();
      },
      apply: function () {
        var form = customForm(state.customStart, state.customEnd);
        if (!form.ok) {
          if (!state.data) {
            state = {
              phase: "invalid", presets: state.presets, selected: state.selected, today: state.today,
              customStart: state.customStart, customEnd: state.customEnd, range: state.range,
              data: null, error: null, code: null, inflight: state.inflight,
            };
            emit();
          }
          return;
        }
        return issue(form.start, form.end, "custom", "apply");
      },
      again: function () {
        var today = todayFrom(nowFn);
        if (state.selected && state.selected !== "custom") {
          var setA = presets(today);
          if (!setA) { clockDown(); return; }
          var p = setA[state.selected];
          if (!p || p.disabled) return;
          return issue(p.start, p.end, state.selected, "again");
        }
        var form = customForm(state.customStart, state.customEnd);
        if (!form.ok) return;
        return issue(form.start, form.end, "custom", "again");
      },
      getState: function () { return state; },
    };
  }

  global.EnergyWindow = {
    MAX_DAYS: MAX_DAYS, DATE_MIN: DATE_MIN, DATE_MAX: DATE_MAX, LISBON: LISBON, DATE_RE: DATE_RE,
    TITLE: TITLE, CAPTION: CAPTION, LOADING: LOADING, LABEL: LABEL, UNAUTH: UNAUTH, TOKEN_UNSET: TOKEN_UNSET,
    E_OLD_API: E_OLD_API, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_TIMEOUT: E_TIMEOUT, E_UNREACH: E_UNREACH,
    E_WAIT: E_WAIT, E_TZ: E_TZ, E_422: E_422, E_400: E_400, E_CLOCK: E_CLOCK,
    OK_NOTE: OK_NOTE, TZ_NOTE: TZ_NOTE, SKEW_PREFIX: SKEW_PREFIX, HINT_OPEN: HINT_OPEN, HINT_FUTURE: HINT_FUTURE,
    RETENTION: RETENTION, BLIND: BLIND, R_MISSING: R_MISSING, R_DECREASED: R_DECREASED,
    REASON_ENTER: REASON_ENTER, REASON_BAD: REASON_BAD, REASON_BOUNDS: REASON_BOUNDS, REASON_ORDER: REASON_ORDER, REASON_LONG: REASON_LONG,
    PRESET_LABEL: PRESET_LABEL, C_GREEN: C_GREEN, C_AMBER: C_AMBER, C_NUM: C_NUM, C_MUTED: C_MUTED, C_GREY: C_GREY,
    formatDayLong: formatDayLong, asOfClock: asOfClock,
    lisbonToday: lisbonToday, addDays: addDays, inclusiveDays: inclusiveDays, presets: presets, seqBase: seqBase,
    validateRange: validateRange, customForm: customForm, rangeHint: rangeHint,
    mapEnergyWindowHttp: mapEnergyWindowHttp, normalizeEnergyWindow: normalizeEnergyWindow, pickEnergyWindow: pickEnergyWindow,
    catchEnergyWindow: catchEnergyWindow, safeError: safeError, fromInvoke: fromInvoke,
    createEnergyWindowState: createEnergyWindowState, stepEnergyWindow: stepEnergyWindow,
    buildEnergyWindowCard: buildEnergyWindowCard, renderEnergyWindowCard: renderEnergyWindowCard,
    toneColor: toneColor, createEnergyWindowController: createEnergyWindowController,
  };
})(typeof window !== "undefined" ? window : globalThis);
