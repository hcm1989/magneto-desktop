/**
 * v1.66 — Mystique energy by month (window.EnergyMonths).
 * Constants, month ticks, normalise and energyMonthsLines follow
 * magneto-web lib/energy-months.mjs blob 3613130692e33c50c8064c71e2b07908304a18a5.
 * The one wording delta is the stale note ("this app"). catchEnergyMonths matches
 * the fixed set only. paintEnergyMonths is textContent / createElement. The
 * scheduler owns its poll, its freshness timer and its visibility listeners.
 * No kWh sum and no euros. Months stay 12.
 */
(function (global) {
  "use strict";

  var POLL_MS = 300000;
  var FRESH_MS = 600000;
  var HOST_ID = "mystique-energy-months";
  var TITLE = "Mystique energy by month \u00b7 read-only";
  var CAPTION =
    "Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. " +
    "The current month runs to the last midnight, not live. No totals, no euros.";
  var STALE_NOTE = "snapshot older than 600 s (monotonic, this app)";
  var REFRESHING = "refreshing\u2026";
  var MONTHS_FIXED = 12;
  var MONTHS_RE = /^(?:[1-9]|1[0-3])$/;
  var E_SCHEMA = "energy months: unsupported schema";
  var E_BAD = "energy months unavailable (bad payload)";
  var E_TIMEOUT = "energy months timeout";
  var E_UNREACH = "energy months unreachable";
  var E_UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var E_TOKEN = "MAGNETO_API_TOKEN is not set";
  var E_CLIENT = "http client unavailable";
  var E_WAITING = "no energy snapshots yet (FastAPI 503)";
  var HTTP_RE = /^energy months unavailable \(HTTP [1-5][0-9]{2}\)$/;
  var C_CYAN = "#7dd3fc";
  var C_GREY = "#6b7280";
  var C_RED = "#f0a8a8";
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var STATUSES = { ok: 1, partial: 1, unknown: 1, pending: 1, in_progress: 1 };
  var MONTH_RE = /^\d{4}-\d{2}$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var AS_OF_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
  var TOTAL_KEYS = ["months_ok", "months_partial", "months_unknown", "months_pending", "months_in_progress"];
  var DOT = " \u00b7 ";
  var EM = "\u2014";
  var ALLOW = {};
  ALLOW[E_TIMEOUT] = 1;
  ALLOW[E_UNREACH] = 1;
  ALLOW[E_BAD] = 1;
  ALLOW[E_SCHEMA] = 1;
  ALLOW[E_UNAUTH] = 1;
  ALLOW[E_TOKEN] = 1;
  ALLOW[E_CLIENT] = 1;
  ALLOW[E_WAITING] = 1;

  function fin(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function obj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function intIn(v, lo, hi) {
    return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  }

  function bad() {
    return { ok: false, error: E_BAD };
  }

  function monthIndex(ym) {
    if (typeof ym !== "string" || !MONTH_RE.test(ym)) return null;
    var n = Number(ym.slice(5, 7));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    return n;
  }

  function monthTick(ym) {
    var n = monthIndex(ym);
    if (n == null) return null;
    var name = MONTH_NAMES[n - 1];
    if (n === 1) return name + " " + ym.slice(2, 4);
    return name;
  }

  function monthHeading(ym) {
    var n = monthIndex(ym);
    if (n == null) return null;
    return MONTH_NAMES[n - 1] + " " + ym.slice(0, 4);
  }

  function formatDayShort(ymd) {
    if (typeof ymd !== "string" || !YMD_RE.test(ymd)) return null;
    var n = Number(ymd.slice(5, 7));
    var d = Number(ymd.slice(8, 10));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    return d + " " + MONTH_NAMES[n - 1];
  }

  function formatDayLong(ymd) {
    var short = formatDayShort(ymd);
    if (!short || typeof ymd !== "string") return null;
    return short + " " + ymd.slice(0, 4);
  }

  function formatKwh1(n) {
    if (!fin(n)) return null;
    return n.toFixed(1);
  }

  function asOfClock(asOf) {
    if (typeof asOf !== "string" || !AS_OF_RE.test(asOf)) return null;
    return asOf.slice(11, 16);
  }

  function normSnap(v) {
    if (v === null) return { ok: true, value: null };
    if (!obj(v)) return { ok: false };
    if (typeof v.wh !== "number" || !Number.isInteger(v.wh) || v.wh < 0) return { ok: false };
    if (typeof v.t !== "string" || v.t.length === 0) return { ok: false };
    if (typeof v.date !== "string" || !YMD_RE.test(v.date)) return { ok: false };
    if (typeof v.late !== "boolean") return { ok: false };
    return { ok: true, value: { wh: v.wh, t: v.t, late: v.late, date: v.date } };
  }

  function normRow(row) {
    if (!obj(row)) return null;
    if (monthIndex(row.month) == null) return null;
    if (typeof row.start_day !== "string" || !YMD_RE.test(row.start_day)) return null;
    if (typeof row.end_day !== "string" || !YMD_RE.test(row.end_day)) return null;
    if (!intIn(row.days_in_month, 28, 31)) return null;
    if (row.days_covered !== null && !intIn(row.days_covered, 0, 31)) return null;
    if (!STATUSES[row.status]) return null;
    if (row.reason !== null && typeof row.reason !== "string") return null;
    var start = normSnap(row.snap_start);
    var end = normSnap(row.snap_end);
    if (!start.ok || !end.ok) return null;
    if (row.wh !== null && (typeof row.wh !== "number" || !Number.isInteger(row.wh) || row.wh < 0)) return null;
    var numeric = row.status === "ok" || row.status === "partial" || row.status === "in_progress";
    if (numeric) {
      if (!fin(row.kwh) || row.kwh < 0) return null;
      if (row.reason !== null) return null;
      if (!intIn(row.days_covered, 0, row.days_in_month)) return null;
    } else if (row.kwh !== null) return null;
    if (row.status === "unknown") {
      if (row.reason !== "missing snapshot" && row.reason !== "counter decreased") return null;
      if (row.days_covered !== null) return null;
    }
    if (row.status === "pending") {
      if (row.reason !== null || row.days_covered !== null) return null;
    }
    return {
      month: row.month,
      start_day: row.start_day,
      end_day: row.end_day,
      days_in_month: row.days_in_month,
      days_covered: row.days_covered,
      status: row.status,
      reason: row.reason,
      snap_start: start.value,
      snap_end: end.value,
      wh: row.wh,
      kwh: numeric ? row.kwh : null,
    };
  }

  function normalizeEnergyMonths(body, requested) {
    if (!obj(body)) return bad();
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    if (requested !== MONTHS_FIXED) return bad();
    if (typeof body.source !== "string" || typeof body.tz !== "string" || typeof body.as_of !== "string") return bad();
    if (!fin(body.as_of_t)) return bad();
    if (typeof body.today !== "string" || !YMD_RE.test(body.today)) return bad();
    if (body.months_requested !== MONTHS_FIXED) return bad();
    if (!Array.isArray(body.months) || body.months.length !== MONTHS_FIXED) return bad();
    var snaps = body.snapshots;
    if (!obj(snaps)) return bad();
    if (!intIn(snaps.count, 0, 1000000)) return bad();
    if (typeof snaps.first_day !== "string" || !YMD_RE.test(snaps.first_day)) return bad();
    if (typeof snaps.last_day !== "string" || !YMD_RE.test(snaps.last_day)) return bad();
    if (!intIn(snaps.retention_days, 1, 100000)) return bad();
    var months = [];
    var prev = "";
    var i;
    for (i = 0; i < body.months.length; i++) {
      var next = normRow(body.months[i]);
      if (!next) return bad();
      if (prev && next.month <= prev) return bad();
      prev = next.month;
      months.push(next);
    }
    if (months[months.length - 1].month !== body.today.slice(0, 7)) return bad();
    var totalsIn = body.totals;
    if (!obj(totalsIn)) return bad();
    var totals = {};
    var counted = 0;
    for (i = 0; i < TOTAL_KEYS.length; i++) {
      var key = TOTAL_KEYS[i];
      if (!intIn(totalsIn[key], 0, MONTHS_FIXED)) return bad();
      totals[key] = totalsIn[key];
      counted = counted + totalsIn[key];
    }
    if (counted !== months.length) return bad();
    return {
      ok: true,
      schema_version: 1,
      source: body.source,
      tz: body.tz,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      today: body.today,
      months_requested: MONTHS_FIXED,
      snapshots: {
        count: snaps.count,
        first_day: snaps.first_day,
        last_day: snaps.last_day,
        retention_days: snaps.retention_days,
      },
      months: months,
      totals: totals,
    };
  }

  function scaleHeights(values) {
    var max = 0;
    var saw = false;
    var i;
    for (i = 0; i < values.length; i++) {
      var v = values[i];
      if (!fin(v)) continue;
      saw = true;
      if (v > max) max = v;
    }
    if (!saw || max === 0) {
      var flatHeights = [];
      for (i = 0; i < values.length; i++) flatHeights.push(null);
      return { flat: true, max: 0, heights: flatHeights };
    }
    var heights = [];
    for (i = 0; i < values.length; i++) {
      heights.push(fin(values[i]) ? (values[i] / max) * 100 : null);
    }
    return { flat: false, max: max, heights: heights };
  }

  function pendingTitle(today) {
    var short = formatDayShort(today);
    if (!short) return "pending \u00b7 waiting for the next reading";
    return "pending \u00b7 waiting for the " + short + " reading";
  }

  function historyNote(view) {
    var first = view.snapshots.first_day;
    var start = view.months[0] && view.months[0].start_day;
    if (typeof first !== "string" || typeof start !== "string" || first <= start) return null;
    var long = formatDayLong(first);
    if (!long) return null;
    return "history starts " + long;
  }

  function footerLine(view) {
    var pairs = [
      [view.totals.months_ok, "ok"],
      [view.totals.months_partial, "partial"],
      [view.totals.months_unknown, "unknown"],
      [view.totals.months_pending, "pending"],
      [view.totals.months_in_progress, "in progress"],
    ];
    var bits = [];
    var i;
    for (i = 0; i < pairs.length; i++) {
      if (pairs[i][0] > 0) bits.push(pairs[i][0] + " " + pairs[i][1]);
    }
    var clock = asOfClock(view.as_of);
    var asOf = clock == null ? "as of " + EM : "as of " + clock;
    if (bits.length === 0) return asOf;
    return bits.join(DOT) + DOT + asOf;
  }

  function energyMonthsLines(view) {
    if (!view || view.ok !== true) return null;
    var kwhs = [];
    var i;
    for (i = 0; i < view.months.length; i++) kwhs.push(view.months[i].kwh);
    var scale = scaleHeights(kwhs);
    var bars = [];
    for (i = 0; i < view.months.length; i++) {
      var row = view.months[i];
      var heading = monthHeading(row.month);
      var tick = monthTick(row.month);
      var kwhText = formatKwh1(row.kwh);
      if (!heading || !tick) return null;
      var title;
      var aria;
      var slot;
      if (row.status === "ok") {
        if (kwhText == null) return null;
        title = heading + DOT + kwhText + " kWh" + DOT + row.days_in_month + " days";
        aria = heading + ", " + kwhText + " kWh, ok";
        slot = "solid";
      } else if (row.status === "partial") {
        if (kwhText == null) return null;
        title = heading + DOT + kwhText + " kWh" + DOT + "partial (late snapshot)";
        aria = heading + ", " + kwhText + " kWh, partial";
        slot = "partial";
      } else if (row.status === "in_progress") {
        if (kwhText == null || row.days_covered == null) return null;
        title = heading + DOT + kwhText + " kWh so far" + DOT + row.days_covered + " of " + row.days_in_month + " days";
        aria = heading + ", " + kwhText + " kWh, in progress";
        slot = "progress";
      } else if (row.status === "unknown") {
        title = "unknown \u00b7 " + row.reason;
        aria = heading + ", " + title;
        slot = "unknown";
      } else if (row.status === "pending") {
        title = pendingTitle(view.today);
        aria = heading + ", " + title;
        slot = "pending";
      } else return null;
      var heightPct = row.kwh == null ? null : scale.flat ? 40 : scale.heights[i];
      bars.push({
        month: row.month,
        tick: tick,
        heading: heading,
        title: title,
        aria: aria,
        kwhText: kwhText,
        mark: kwhText == null ? EM : kwhText,
        status: row.status,
        slot: slot,
        heightPct: heightPct,
      });
    }
    return {
      bars: bars,
      flat: scale.flat,
      footer: footerLine(view),
      historyNote: historyNote(view),
      caption: CAPTION,
    };
  }

  function rawText(e) {
    if (e && typeof e === "object" && typeof e.message === "string" && e.message) return e.message;
    if (e == null) return "";
    return String(e);
  }

  function catchEnergyMonths(e) {
    var s = String(rawText(e)).trim();
    if (ALLOW[s] || HTTP_RE.test(s)) return s;
    return E_UNREACH;
  }

  function addLine(host, text, className, color) {
    var p = document.createElement("p");
    p.className = className;
    p.textContent = text == null ? "" : String(text);
    if (color) p.style.color = color;
    host.appendChild(p);
    return p;
  }

  function paintEnergyMonths(host, model) {
    if (!host || typeof host.replaceChildren !== "function") return;
    host.replaceChildren();
    var h = document.createElement("h2");
    h.textContent = TITLE;
    host.appendChild(h);
    var kind = model && model.kind;
    if (kind === "ok" || kind === "stale") {
      host.className = kind === "stale" ? "energy-months stale-snap" : "watts";
      var lines = energyMonthsLines(model.view);
      if (!lines) {
        host.className = "err";
        addLine(host, E_BAD, "em-line", C_RED);
        return;
      }
      addLine(host, CAPTION, "em-muted", null);
      if (lines.historyNote) addLine(host, lines.historyNote, "em-muted em-history", null);
      var list = document.createElement("div");
      list.className = "em-bars";
      list.setAttribute("role", "list");
      var i;
      for (i = 0; i < lines.bars.length; i++) {
        var bar = lines.bars[i];
        var item = document.createElement("div");
        item.className = "em-item";
        item.setAttribute("role", "listitem");
        item.setAttribute("aria-label", bar.aria);
        item.setAttribute("title", bar.title);
        var slot = document.createElement("div");
        slot.className = "em-slot em-" + bar.slot;
        slot.setAttribute("aria-hidden", "true");
        if (bar.heightPct != null) {
          var fill = document.createElement("div");
          fill.className = "em-fill";
          fill.style.height = bar.heightPct + "%";
          fill.setAttribute("aria-hidden", "true");
          if (bar.slot === "partial") {
            var cap = document.createElement("div");
            cap.className = "em-cap";
            cap.setAttribute("aria-hidden", "true");
            fill.appendChild(cap);
          }
          slot.appendChild(fill);
        } else {
          var dash = document.createElement("span");
          dash.className = "em-dash";
          dash.textContent = EM;
          dash.setAttribute("aria-hidden", "true");
          slot.appendChild(dash);
        }
        var mark = document.createElement("span");
        mark.className = "em-mark";
        mark.textContent = bar.mark;
        var tick = document.createElement("span");
        tick.className = "em-tick";
        tick.textContent = bar.tick;
        item.appendChild(slot);
        item.appendChild(mark);
        item.appendChild(tick);
        list.appendChild(item);
      }
      host.appendChild(list);
      addLine(host, lines.footer, "em-muted em-footer", null);
      if (model.view && typeof model.view.source === "string") {
        addLine(host, model.view.source, "em-muted em-source", null);
      }
      if (kind === "stale") addLine(host, STALE_NOTE, "em-muted em-stale", null);
      return;
    }
    if (kind === "waiting") {
      host.className = "waiting";
      addLine(host, (model && model.error) || E_WAITING, "em-line", C_GREY);
      return;
    }
    if (kind === "refreshing") {
      host.className = "waiting";
      addLine(host, REFRESHING, "em-line em-refreshing", C_GREY);
      return;
    }
    host.className = "err";
    addLine(host, (model && model.error) || E_UNREACH, "em-line", C_RED);
  }

  function hostEl() {
    var host = document.getElementById(HOST_ID);
    if (!host || host.id !== HOST_ID) return null;
    return host;
  }

  function createEnergyMonthsScheduler(opts) {
    opts = opts || {};
    var state = {
      disabled: false,
      wanted: false,
      pending: null,
      gen: 0,
      timer: null,
      freshTimer: null,
      acceptedAt: null,
      nextId: 0,
    };
    var inTryStart = false;
    var armed = [];
    var cleared = [];
    var booted = false;

    function doc() { return opts.document || document; }
    function win() { return opts.window || window; }
    function nav() { return opts.navigator || navigator; }
    function perfNow() {
      var p = opts.performance || (typeof performance !== "undefined" ? performance : null);
      return p && typeof p.now === "function" ? p.now() : 0;
    }
    function later(fn, ms) {
      var id = (opts.setTimeout || setTimeout)(fn, ms);
      armed.push(id);
      return id;
    }
    function cancel(id) {
      if (id == null) return;
      cleared.push(id);
      (opts.clearTimeout || clearTimeout)(id);
    }
    function eligible() {
      if (state.disabled) return false;
      if (doc().hidden) return false;
      if (nav().onLine === false) return false;
      return true;
    }
    function paint(model) {
      var host = typeof opts.host === "function" ? opts.host() : hostEl();
      if (!host) return;
      paintEnergyMonths(host, model);
    }
    function paintRefreshing() {
      paint({ kind: "refreshing" });
    }
    function invalidateFreshness() {
      state.acceptedAt = null;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = null;
      paintRefreshing();
    }
    function bumpGen() {
      state.gen = state.gen + 1;
      if (state.timer != null) cancel(state.timer);
      state.timer = null;
      invalidateFreshness();
    }
    function applyOk(view) {
      var stamp = perfNow();
      state.acceptedAt = stamp;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = later(function () {
        state.freshTimer = null;
        if (state.acceptedAt === stamp) paint({ kind: "stale", view: view });
      }, FRESH_MS);
      paint({ kind: "ok", view: view });
    }
    function applyErr(text) {
      state.acceptedAt = null;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = null;
      if (text === E_WAITING) paint({ kind: "waiting", error: text });
      else paint({ kind: "error", error: text });
    }
    function armPoll() {
      if (state.disabled || !eligible() || state.wanted || state.pending !== null || state.timer !== null) return;
      state.timer = later(function () {
        state.timer = null;
        requestLoad();
      }, POLL_MS);
    }
    function settle(captured, result) {
      var current = captured.gen === state.gen && !state.disabled;
      if (state.pending === captured.id) state.pending = null;
      if (!current) {
        tryStart();
        return;
      }
      if (result.ok) {
        var view = normalizeEnergyMonths(result.body, MONTHS_FIXED);
        if (view.ok) applyOk(view);
        else applyErr(view.error);
      } else {
        applyErr(catchEnergyMonths(result.error));
      }
      tryStart();
      armPoll();
    }
    function tryStart() {
      if (!(state.wanted && eligible() && state.pending === null)) return;
      var id = state.nextId + 1;
      state.nextId = id;
      state.pending = id;
      state.wanted = false;
      if (state.acceptedAt == null) paintRefreshing();
      var captured = { id: id, gen: state.gen };
      var p;
      inTryStart = true;
      try {
        p = opts.invoke();
      } catch (e) {
        p = Promise.reject(e);
      } finally {
        inTryStart = false;
      }
      Promise.resolve(p).then(
        function (body) { settle(captured, { ok: true, body: body }); },
        function (err) { settle(captured, { ok: false, error: err }); }
      );
    }
    function requestLoad() {
      state.wanted = true;
      tryStart();
    }
    function refresh() {
      if (state.disabled) return;
      if (state.timer != null) cancel(state.timer);
      state.timer = null;
      requestLoad();
    }
    function onVis() {
      if (doc().hidden) bumpGen();
      else requestLoad();
    }
    function onOff() { bumpGen(); }
    function onOn() { requestLoad(); }
    function unmount() {
      state.disabled = true;
      state.wanted = false;
      bumpGen();
      doc().removeEventListener("visibilitychange", onVis);
      win().removeEventListener("online", onOn);
      win().removeEventListener("offline", onOff);
      win().removeEventListener("pagehide", unmount);
    }
    function boot() {
      if (booted) return;
      booted = true;
      requestLoad();
    }
    doc().addEventListener("visibilitychange", onVis);
    win().addEventListener("online", onOn);
    win().addEventListener("offline", onOff);
    win().addEventListener("pagehide", unmount);
    if (doc().readyState === "complete") boot();
    else win().addEventListener("DOMContentLoaded", boot);

    return {
      refresh: refresh,
      unmount: unmount,
      getPending: function () { return state.pending; },
      getGen: function () { return state.gen; },
      inTryStart: function () { return inTryStart; },
      armedIds: function () { return armed.slice(); },
      clearedIds: function () { return cleared.slice(); },
    };
  }

  global.EnergyMonths = {
    POLL_MS: POLL_MS,
    FRESH_MS: FRESH_MS,
    HOST_ID: HOST_ID,
    TITLE: TITLE,
    CAPTION: CAPTION,
    STALE_NOTE: STALE_NOTE,
    REFRESHING: REFRESHING,
    MONTHS_FIXED: MONTHS_FIXED,
    MONTHS_RE: MONTHS_RE,
    E_SCHEMA: E_SCHEMA,
    E_BAD: E_BAD,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    E_UNAUTH: E_UNAUTH,
    E_TOKEN: E_TOKEN,
    E_CLIENT: E_CLIENT,
    E_WAITING: E_WAITING,
    HTTP_RE: HTTP_RE,
    C_CYAN: C_CYAN,
    C_GREY: C_GREY,
    C_RED: C_RED,
    monthTick: monthTick,
    monthHeading: monthHeading,
    formatDayShort: formatDayShort,
    formatDayLong: formatDayLong,
    formatKwh1: formatKwh1,
    asOfClock: asOfClock,
    normalizeEnergyMonths: normalizeEnergyMonths,
    scaleHeights: scaleHeights,
    energyMonthsLines: energyMonthsLines,
    catchEnergyMonths: catchEnergyMonths,
    paintEnergyMonths: paintEnergyMonths,
    createEnergyMonthsScheduler: createEnergyMonthsScheduler,
  };
})(typeof window !== "undefined" ? window : globalThis);
