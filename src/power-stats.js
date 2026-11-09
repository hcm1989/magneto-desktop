/**
 * v1.63 — Mystique power stats (window.PowerStats).
 * Constants, normalizePowerStats, formatWatts, formatSeconds, formatLocalTime,
 * railPositions and powerStatsLines follow the v1.62 web card. The one wording
 * delta is the stale note ("this app"). catchPowerStats matches the fixed set
 * only. paintPowerStats is textContent / createElement. The scheduler owns its
 * poll, its freshness timer and its visibility / online / offline listeners.
 */
(function (global) {
  "use strict";

  var POLL_MS = 30000;
  var FRESH_MS = 60000;
  var HOST_ID = "mystique-power-stats";
  var TITLE = "Mystique power stats \u00b7 read-only";
  var CAPTION = "Sample stats of received power_w readings in watts, not energy (kWh) and not time-weighted. May include readings restored after an API restart; the origin of the latest reading is not known.";
  var STALE_NOTE = "snapshot older than 60 s (monotonic, this app)";
  var E_SCHEMA = "power stats: unsupported schema";
  var E_BAD = "power stats unavailable (bad payload)";
  var E_TIMEOUT = "power stats timeout";
  var E_UNREACH = "power stats unreachable";
  var E_UNAVAILABLE = "power stats unavailable";
  var E_UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var E_TOKEN = "MAGNETO_API_TOKEN is not set";
  var E_CLIENT = "http client unavailable";
  var E_WAITING = "no power_w history yet (FastAPI 503)";
  var HTTP_RE = /^power stats unavailable \(HTTP [1-5][0-9]{2}\)$/;
  var TOPIC_FRESH = "Topic receive fresh at API snapshot";
  var TOPIC_STALE = "Topic receive not fresh at API snapshot";
  var C_CYAN = "#7dd3fc";
  var C_GREY = "#6b7280";
  var C_RED = "#f0a8a8";
  var DOT = " \u00b7 ";
  var ALLOW = {};
  ALLOW[E_TIMEOUT] = 1;
  ALLOW[E_UNREACH] = 1;
  ALLOW[E_BAD] = 1;
  ALLOW[E_SCHEMA] = 1;
  ALLOW[E_UNAUTH] = 1;
  ALLOW[E_TOKEN] = 1;
  ALLOW[E_CLIENT] = 1;
  ALLOW[E_UNAVAILABLE] = 1;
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

  function formatWatts(w) {
    if (!fin(w)) return null;
    var s = w.toFixed(1);
    if (s.charAt(0) === "-") s = "\u2212" + s.slice(1);
    return s;
  }

  function formatSeconds(n) {
    if (!fin(n)) return null;
    var neg = n < 0;
    var a = Math.abs(n);
    var text;
    if (a < 60) {
      text = a.toFixed(1) + " s";
    } else {
      var m = Math.floor(a / 60);
      var rem = a - m * 60;
      var y = Number.isInteger(rem) ? String(rem) : rem.toFixed(1);
      text = m + "m " + y + "s";
    }
    return neg ? "\u2212" + text : text;
  }

  function formatLocalTime(t) {
    if (!fin(t)) return null;
    var d = new Date(t * 1000);
    if (isNaN(d.getTime())) return null;
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  /**
   * Range rail, same as web railPositions. Scale by s = max(|min|, |max|)
   * before interpolating so a pair at ±1e308 stays finite. s === 0 or a
   * non-finite scale is one centred tick. Equal ends are one centred tick.
   * A non-finite position omits the rail. Positions are clamped to [0, 100].
   */
  function railPositions(min, max, xs) {
    var s = Math.max(Math.abs(min), Math.abs(max));
    if (s === 0 || !Number.isFinite(s)) return { kind: "center", positions: [50] };
    var a = min / s;
    var b = max / s;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { kind: "omit", positions: [] };
    if (b === a) return { kind: "center", positions: [50] };
    var values = Array.isArray(xs) && xs.length ? xs : [min, max];
    var positions = [];
    var i;
    for (i = 0; i < values.length; i++) {
      var x = values[i];
      if (!fin(x)) return { kind: "omit", positions: [] };
      var v = x / s;
      var pos = ((v - a) / (b - a)) * 100;
      if (!Number.isFinite(pos)) return { kind: "omit", positions: [] };
      positions.push(Math.min(100, Math.max(0, pos)));
    }
    return { kind: "ticks", positions: positions };
  }

  function bad() {
    return { ok: false, error: E_BAD };
  }

  function normalizePowerStats(body, requestedWindowS) {
    if (!obj(body)) return bad();
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    if (typeof body.source !== "string" || typeof body.topic !== "string" || typeof body.as_of !== "string") return bad();
    if (!fin(body.as_of_t)) return bad();
    if (!intIn(body.window_s, 60, 3600) || body.window_s !== requestedWindowS) return bad();
    if (!(typeof body.samples === "number" && Number.isInteger(body.samples) && body.samples >= 1)) return bad();
    var c = body.coverage;
    var w = body.w;
    var last = body.last;
    var link = body.api_mqtt;
    var pers = body.persistence;
    if (!obj(c) || !obj(w) || !obj(last) || !obj(link) || !obj(pers)) return bad();
    if (!fin(c.first_t) || !fin(c.last_t) || !fin(c.span_s) || c.first_t > c.last_t) return bad();
    if (body.samples === 1) {
      if (c.largest_gap_s !== null) return bad();
    } else if (!fin(c.largest_gap_s)) return bad();
    if (!fin(w.min) || !fin(w.min_t) || !fin(w.max) || !fin(w.max_t)) return bad();
    if (!fin(w.mean) || !fin(w.median) || !fin(w.p95)) return bad();
    if (!(w.min <= w.median && w.min <= w.mean && w.min <= w.p95)) return bad();
    if (!(w.median <= w.max && w.mean <= w.max && w.p95 <= w.max)) return bad();
    if (!fin(last.w) || !fin(last.t) || !fin(last.age_s) || typeof last.live !== "boolean") return bad();
    if (link.link === "up") {
      if (link.down_for_s !== null) return bad();
    } else if (link.link === "down") {
      if (!fin(link.down_for_s)) return bad();
    } else return bad();
    if (typeof pers.ring_persist_capable !== "boolean") return bad();
    if (typeof pers.restored_samples_included !== "boolean") return bad();
    return {
      ok: true,
      source: body.source,
      topic: body.topic,
      asOf: body.as_of,
      asOfT: body.as_of_t,
      windowS: body.window_s,
      samples: body.samples,
      firstT: c.first_t,
      lastT: c.last_t,
      spanS: c.span_s,
      largestGapS: c.largest_gap_s,
      min: w.min,
      minT: w.min_t,
      max: w.max,
      maxT: w.max_t,
      mean: w.mean,
      median: w.median,
      p95: w.p95,
      lastW: last.w,
      lastSampleT: last.t,
      ageS: last.age_s,
      live: last.live,
      link: link.link,
      downForS: link.down_for_s,
      ringPersistCapable: pers.ring_persist_capable,
      restored: pers.restored_samples_included,
    };
  }

  function powerStatsLines(view) {
    if (!view || view.ok !== true) return null;
    var latestW = formatWatts(view.lastW);
    var age = formatSeconds(view.ageS);
    var latestT = formatLocalTime(view.lastSampleT);
    var minW = formatWatts(view.min);
    var maxW = formatWatts(view.max);
    var minT = formatLocalTime(view.minT);
    var maxT = formatLocalTime(view.maxT);
    var mean = formatWatts(view.mean);
    var median = formatWatts(view.median);
    var p95 = formatWatts(view.p95);
    var span = formatSeconds(view.spanS);
    var win = formatSeconds(view.windowS);
    var gap = view.largestGapS == null ? "\u2014 s" : formatSeconds(view.largestGapS);
    var snap = formatLocalTime(view.asOfT);
    var down = view.link === "down" ? formatSeconds(view.downForS) : "";
    if ([latestW, age, latestT, minW, maxW, minT, maxT, mean, median, p95, span, win, gap, snap, down].some(function (x) { return x == null; })) {
      return null;
    }
    var link = view.link === "down"
      ? "API\u21c4MQTT down " + down + " at snapshot \u2014 API-side"
      : null;
    return {
      latest: latestW + " W" + DOT + age + " before API snapshot" + DOT + latestT,
      topic: view.live ? TOPIC_FRESH : TOPIC_STALE,
      topicFresh: view.live === true,
      topicLive: view.live === true,
      range: minW + " \u2013 " + maxW + " W",
      rangeTitle: minT + " \u2013 " + maxT,
      typical: mean + DOT + median + DOT + p95 + " W",
      coverage: view.samples + " samples" + DOT + "span " + span + " of " + win + DOT + "largest gap " + gap,
      link: link,
      caption: CAPTION,
      footer: "API snapshot " + snap + DOT + view.source,
      stale: STALE_NOTE,
    };
  }

  function rawText(e) {
    if (e && typeof e === "object" && typeof e.message === "string" && e.message) return e.message;
    if (e == null) return "";
    return String(e);
  }

  function catchPowerStats(e) {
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

  function addRail(host, view) {
    if (!view) return;
    var marks = [view.min, view.max, view.lastW, view.mean, view.median, view.p95];
    if (view.min <= 0 && view.max >= 0) marks.push(0);
    var rail = null;
    try { rail = railPositions(view.min, view.max, marks); } catch (e) { rail = null; }
    if (!rail || rail.kind === "omit" || !rail.positions || rail.positions.length === 0) return;
    var box = document.createElement("div");
    box.className = "ps-rail";
    box.setAttribute("data-power-stats-rail", "1");
    var i;
    for (i = 0; i < rail.positions.length; i++) {
      var tick = document.createElement("i");
      tick.className = "ps-tick";
      tick.style.left = rail.positions[i].toFixed(4) + "%";
      box.appendChild(tick);
    }
    host.appendChild(box);
  }

  function addToggles(host, windowS, onWindow) {
    var bar = document.createElement("div");
    bar.className = "ps-toggles";
    function btn(label, value) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ps-toggle";
      b.textContent = label;
      b.setAttribute("aria-pressed", windowS === value ? "true" : "false");
      b.setAttribute("data-power-stats-window", String(value));
      if (typeof onWindow === "function") {
        b.addEventListener("click", function () { onWindow(value); });
      }
      bar.appendChild(b);
    }
    btn("15 min", 900);
    btn("1 h", 3600);
    host.appendChild(bar);
  }

  /**
   * model.kind: ok | stale | refreshing | waiting | error.
   * Text nodes only. A failed rail does not remove the rows.
   */
  function paintPowerStats(host, model) {
    if (!host || typeof host.replaceChildren !== "function") return;
    host.replaceChildren();
    var h = document.createElement("h2");
    h.textContent = TITLE;
    host.appendChild(h);
    var kind = model && model.kind;
    var windowS = model && (model.windowS === 900 || model.windowS === 3600) ? model.windowS : 3600;
    addToggles(host, windowS, model && model.onWindow);
    if (kind === "ok" || kind === "stale") {
      host.className = kind === "stale" ? "watts stale-snap" : "watts";
      var lines = powerStatsLines(model.view);
      if (!lines) {
        host.className = "err";
        addLine(host, E_BAD, "ps-line", C_RED);
        return;
      }
      addLine(host, CAPTION, "ps-muted", null);
      var latest = addLine(host, "LATEST IN WINDOW  " + lines.latest, "ps-line ps-latest", null);
      latest.setAttribute("data-ps-row", "latest");
      var topic = addLine(host, "TOPIC  " + lines.topic, "ps-line ps-topic", lines.topicFresh ? C_CYAN : C_GREY);
      topic.setAttribute("data-ps-row", "topic");
      var range = addLine(host, "RANGE  " + lines.range, "ps-line ps-range", null);
      range.setAttribute("data-ps-row", "range");
      range.title = lines.rangeTitle;
      addRail(host, model.view);
      var typical = addLine(host, "TYPICAL  " + lines.typical, "ps-line ps-typical", null);
      typical.setAttribute("data-ps-row", "typical");
      var cov = addLine(host, "COVERAGE  " + lines.coverage, "ps-line ps-coverage", null);
      cov.setAttribute("data-ps-row", "coverage");
      if (lines.link) {
        var link = addLine(host, "LINK  " + lines.link, "ps-line ps-link", null);
        link.setAttribute("data-ps-row", "link");
      }
      if (kind === "stale") addLine(host, lines.stale, "ps-muted ps-stale", null);
      var foot = addLine(host, lines.footer, "ps-muted ps-footer", null);
      foot.setAttribute("data-ps-row", "footer");
      return;
    }
    if (kind === "waiting") {
      host.className = "waiting";
      addLine(host, (model && model.error) || E_WAITING, "ps-line", C_GREY);
      return;
    }
    if (kind === "refreshing") {
      host.className = "waiting";
      addLine(host, "refreshing\u2026", "ps-line ps-refreshing", C_GREY);
      return;
    }
    host.className = "err";
    addLine(host, (model && model.error) || E_UNREACH, "ps-line", C_RED);
  }

  function hostEl() {
    var host = document.getElementById(HOST_ID);
    if (!host || host.id !== HOST_ID) return null;
    return host;
  }

  function createPowerStatsScheduler(opts) {
    opts = opts || {};
    var state = {
      disabled: false,
      wanted: false,
      pending: null,
      gen: 0,
      timer: null,
      freshTimer: null,
      acceptedAt: null,
      windowS: 3600,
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
      return p && typeof p.now === "function" ? p.now() : Date.now();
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
      model.onWindow = state.disabled ? null : setWindow;
      model.windowS = state.windowS;
      paintPowerStats(host, model);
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
      state.gen += 1;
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
        var view = normalizePowerStats(result.body, captured.windowS);
        if (view.ok) applyOk(view);
        else applyErr(view.error);
      } else {
        applyErr(catchPowerStats(result.error));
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
      var captured = { id: id, gen: state.gen, windowS: state.windowS };
      var p;
      inTryStart = true;
      try {
        p = opts.invoke(captured.windowS);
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
    function setWindow(windowS) {
      if (state.disabled) return;
      if (windowS !== 900 && windowS !== 3600) return;
      if (windowS === state.windowS) return;
      state.windowS = windowS;
      bumpGen();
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
      setWindow: setWindow,
      getWindow: function () { return state.windowS; },
      getPending: function () { return state.pending; },
      inTryStart: function () { return inTryStart; },
      armedIds: function () { return armed.slice(); },
      clearedIds: function () { return cleared.slice(); },
    };
  }

  global.PowerStats = {
    POLL_MS: POLL_MS,
    FRESH_MS: FRESH_MS,
    HOST_ID: HOST_ID,
    TITLE: TITLE,
    CAPTION: CAPTION,
    STALE_NOTE: STALE_NOTE,
    E_SCHEMA: E_SCHEMA,
    E_BAD: E_BAD,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    E_UNAVAILABLE: E_UNAVAILABLE,
    E_UNAUTH: E_UNAUTH,
    E_TOKEN: E_TOKEN,
    E_CLIENT: E_CLIENT,
    E_WAITING: E_WAITING,
    HTTP_RE: HTTP_RE,
    TOPIC_FRESH: TOPIC_FRESH,
    TOPIC_STALE: TOPIC_STALE,
    C_CYAN: C_CYAN,
    C_GREY: C_GREY,
    C_RED: C_RED,
    formatWatts: formatWatts,
    formatSeconds: formatSeconds,
    formatLocalTime: formatLocalTime,
    railPositions: railPositions,
    normalizePowerStats: normalizePowerStats,
    powerStatsLines: powerStatsLines,
    catchPowerStats: catchPowerStats,
    paintPowerStats: paintPowerStats,
    createPowerStatsScheduler: createPowerStatsScheduler,
  };
})(typeof window !== "undefined" ? window : globalThis);
