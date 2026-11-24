/**
 * v1.60 — Mystique power receive continuity (window.Continuity).
 * normalizeContinuity, sumAbsDiff, sumExceeds and continuityDisplay are the
 * magneto-web lib/continuity.mjs @ f2826685 port (constants and those functions).
 * catchContinuity adapts the Rust error string through ErrText.safe. The schema
 * string is kept whole. DOM writes are textContent / createElement only.
 * main.js owns the 30000 ms poll. The path is a Rust constant.
 */
(function (global) {
  "use strict";

  var CONTINUITY_POLL_MS = 30000;
  var CONTINUITY_WINDOW_S = 3600;
  var LABEL = "continuity";
  var E_SCHEMA = "continuity: unsupported schema";
  var E_BAD = "continuity unavailable (bad payload)";
  var E_TIMEOUT = "continuity timeout";
  var E_UNREACH = "continuity unreachable";
  var TITLE = "Mystique continuity \u00b7 read-only";
  var N1_NOTE = "A link blip under the 15 s grace can still count as a disconnect (API N1).";
  var CAPTION = "Receive continuity, not Mystique uptime. " + N1_NOTE;
  var API_SIDE_LABEL = "API-side \u2014 not Mystique\u2019s fault";
  var SUM_NOTE = "sum check: covered_s differs from online_s + gap_s + api_gap_s";
  var SUM_TOLERANCE_S = 0.1;
  var SUM_EPS = 1e-9;
  var SOURCE = "magneto-api live receive of power_w";
  var WAITING_RE = /^no .+ yet \(FastAPI 503\)$/;
  var C_GREY = "#6b7280";
  var C_RED = "#f0a8a8";
  var DOT = " \u00b7 ";
  // v1.75: session stats row (same rules and texts as magneto-web v1.74 lib/continuity.mjs).
  var SES_LABEL = "Sessions";
  var SES_NONE = "none ended in this window";
  var SES_BAD = "session stats unavailable (bad payload)";
  var SES_NOTE = "Ended = closed by a receive disconnect inside this window; the open session (footer) and a run cut by an API-side gap or a stale tail are not counted.";
  var SES_KEYS = ["min_s", "median_s", "max_s", "last_s"];

  function fin(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function obj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function count(v) {
    return typeof v === "number" && Number.isInteger(v) && v >= 0;
  }

  function dur(v) {
    return fin(v) && v >= 0;
  }

  /** API number at the precision JSON.parse already holds. */
  function apiNum(n) {
    return JSON.stringify(n);
  }

  /** v1.75: < 60 s -> API number + " s"; else floored "<m>m <ss>s"; no hours (3600 -> "60m 00s"). */
  function fmtSessionS(s) {
    if (s < 60) return apiNum(s) + " s";
    var t = Math.floor(s), m = Math.floor(t / 60), sec = t - m * 60;
    return m + "m " + (sec < 10 ? "0" : "") + sec + "s";
  }

  function has(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /** v1.75: API window.sessions -> {state ok|none|bad}. A bad shape never fails the card. */
  function normalizeSessions(ses, coveredS) {
    if (!obj(ses) || !count(ses.complete)) return { state: "bad" };
    for (var i = 0; i < SES_KEYS.length; i++) if (!has(ses, SES_KEYS[i])) return { state: "bad" };
    if (ses.complete === 0) {
      for (var j = 0; j < SES_KEYS.length; j++) if (ses[SES_KEYS[j]] !== null) return { state: "bad" };
      return { state: "none", complete: 0 };
    }
    var cap = coveredS + SUM_TOLERANCE_S + SUM_EPS;
    for (var k = 0; k < SES_KEYS.length; k++) {
      var x = ses[SES_KEYS[k]];
      if (!fin(x) || x < 0 || x > cap || Math.round(x * 10) / 10 !== x) return { state: "bad" };
    }
    if (!(ses.min_s <= ses.median_s && ses.median_s <= ses.max_s && ses.min_s <= ses.last_s && ses.last_s <= ses.max_s)) return { state: "bad" };
    return { state: "ok", complete: ses.complete, min_s: ses.min_s, median_s: ses.median_s, max_s: ses.max_s, last_s: ses.last_s };
  }

  function sessionsText(v) {
    if (!v || v.state === "bad") return SES_BAD;
    if (v.state === "none") return SES_NONE;
    return v.complete + " ended" + DOT + "min " + fmtSessionS(v.min_s) + DOT + "median " + fmtSessionS(v.median_s) + DOT + "max " + fmtSessionS(v.max_s) + DOT + "last " + fmtSessionS(v.last_s);
  }

  /**
   * |covered_s - (online_s + gap_s + api_gap_s)| > 0.1 + 1e-9.
   * A published 0.1000000002 stays inside the tolerance.
   */
  function sumAbsDiff(covered, online, gap, apiGap) {
    return Math.abs(covered - (online + gap + apiGap));
  }

  function sumExceeds(covered, online, gap, apiGap) {
    return sumAbsDiff(covered, online, gap, apiGap) > SUM_TOLERANCE_S + SUM_EPS;
  }

  /** API body → view, or a fixed error. schema_version other than 1 yields E_SCHEMA and no numbers. */
  function normalizeContinuity(body) {
    if (!obj(body)) return { ok: false, error: E_BAD };
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    var w = body.window;
    var ring = body.ring;
    if (!obj(w) || !obj(ring) || !obj(w.sessions)) return { ok: false, error: E_BAD };
    if (typeof body.source !== "string" || body.source.length === 0) return { ok: false, error: E_BAD };
    if (typeof body.as_of !== "string" || body.as_of.length === 0) return { ok: false, error: E_BAD };
    if (!dur(body.gap_threshold_s)) return { ok: false, error: E_BAD };
    if (!dur(w.window_s) || !dur(w.covered_s) || typeof w.complete !== "boolean") return { ok: false, error: E_BAD };
    if (!dur(w.online_s) || !dur(w.gap_s) || !dur(w.api_gap_s)) return { ok: false, error: E_BAD };
    if (!count(w.disconnects) || !count(w.api_gaps) || !count(w.sessions.open)) return { ok: false, error: E_BAD };
    if (typeof ring.truncated !== "boolean") return { ok: false, error: E_BAD };
    var coverageStart = w.coverage_start;
    if (!(typeof coverageStart === "string" || fin(coverageStart))) return { ok: false, error: E_BAD };
    var sumNote = sumExceeds(w.covered_s, w.online_s, w.gap_s, w.api_gap_s) ? SUM_NOTE : null;
    return {
      ok: true,
      source: body.source,
      asOf: body.as_of,
      gapThresholdS: body.gap_threshold_s,
      truncated: ring.truncated,
      sumNote: sumNote,
      window: {
        window_s: w.window_s,
        coverage_start: coverageStart,
        covered_s: w.covered_s,
        complete: w.complete,
        online_s: w.online_s,
        gap_s: w.gap_s,
        api_gaps: w.api_gaps,
        api_gap_s: w.api_gap_s,
        disconnects: w.disconnects,
        open: w.sessions.open,
      },
      sessions: normalizeSessions(w.sessions, w.covered_s),
    };
  }

  /** Lines for a successful card. Null when the view is not ok, so a schema error has no numbers. */
  function continuityDisplay(view) {
    if (!view || view.ok !== true) return null;
    var w = view.window;
    var complete = w.complete ? "yes" : "no";
    var coverage = apiNum(w.covered_s) + " / " + apiNum(w.window_s) + " s" + DOT + "complete " + complete;
    if (view.truncated) coverage += DOT + "truncated";
    if (view.truncated || w.complete === false) {
      coverage += DOT + "coverage_start " + w.coverage_start;
    }
    return {
      coverage: coverage,
      disconnects: apiNum(w.disconnects) + DOT + apiNum(w.gap_s) + " s" + DOT + "receive holes",
      n1: N1_NOTE,
      apiSide: apiNum(w.api_gaps) + DOT + apiNum(w.api_gap_s) + " s" + DOT + API_SIDE_LABEL,
      source: view.source,
      footer: view.asOf + DOT + apiNum(view.gapThresholdS) + DOT + "open " + apiNum(w.open),
      sumNote: view.sumNote,
      truncated: view.truncated,
      complete: w.complete,
      sessions: sessionsText(view.sessions),
      sessionsState: view.sessions && view.sessions.state ? view.sessions.state : "bad",
      sessionsNote: view.sessions && (view.sessions.state === "ok" || view.sessions.state === "none") ? SES_NOTE : null,
    };
  }

  function rawText(e) {
    if (e && typeof e === "object" && typeof e.message === "string" && e.message) return e.message;
    if (e == null) return "";
    return String(e);
  }

  /** Rust error string. Fixed shapes pass through ErrText.safe. The schema string is kept whole. */
  function catchContinuity(e) {
    var s = String(rawText(e)).trim();
    if (s === E_SCHEMA) return s;
    var et = global.ErrText;
    if (et && typeof et.safe === "function") return et.safe(s, LABEL);
    return E_UNREACH;
  }

  function errorColor(text) {
    return WAITING_RE.test(String(text == null ? "" : text)) ? C_GREY : C_RED;
  }

  function addLine(host, text, className, color) {
    if (!text) return;
    var p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    if (color) p.style.color = color;
    host.appendChild(p);
  }

  /** textContent / createElement only. The title is rebuilt so a clear paints no leftover numbers. */
  function paintContinuity(host, view) {
    if (!host || typeof host.replaceChildren !== "function") return;
    host.replaceChildren();
    var h = document.createElement("h2");
    h.textContent = TITLE;
    host.appendChild(h);
    if (!view || view.ok !== true) {
      addLine(host, (view && view.error) || "loading\u2026", "ct-line", view && view.color);
      return;
    }
    var d = continuityDisplay(view);
    if (!d) {
      addLine(host, E_BAD, "ct-line", C_RED);
      return;
    }
    addLine(host, CAPTION, "ct-muted", null);
    addLine(host, d.coverage, "ct-line", null);
    addLine(host, d.disconnects, "ct-line", null);
    addLine(host, d.apiSide, "ct-line", null);
    addLine(host, SES_LABEL + DOT + d.sessions, "ct-line ct-sessions ct-sessions-" + d.sessionsState, null);
    if (d.sessionsNote) addLine(host, d.sessionsNote, "ct-muted ct-sessions-note", null);
    addLine(host, d.source, "ct-line", null);
    if (d.sumNote) addLine(host, d.sumNote, "ct-muted", "#9ca3af");
    addLine(host, d.footer, "ct-line", null);
  }

  global.Continuity = {
    CONTINUITY_POLL_MS: CONTINUITY_POLL_MS,
    CONTINUITY_WINDOW_S: CONTINUITY_WINDOW_S,
    LABEL: LABEL,
    CAPTION: CAPTION,
    N1: N1_NOTE,
    N1_NOTE: N1_NOTE,
    API_SIDE: API_SIDE_LABEL,
    API_SIDE_LABEL: API_SIDE_LABEL,
    E_SCHEMA: E_SCHEMA,
    E_BAD: E_BAD,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    SUM_TOL: SUM_TOLERANCE_S + SUM_EPS,
    SUM_TOLERANCE_S: SUM_TOLERANCE_S,
    SUM_EPS: SUM_EPS,
    SUM_NOTE: SUM_NOTE,
    SOURCE: SOURCE,
    TITLE: TITLE,
    WAITING_RE: WAITING_RE,
    C_GREY: C_GREY,
    C_RED: C_RED,
    apiNum: apiNum,
    sumAbsDiff: sumAbsDiff,
    sumExceeds: sumExceeds,
    normalizeContinuity: normalizeContinuity,
    continuityDisplay: continuityDisplay,
    catchContinuity: catchContinuity,
    errorColor: errorColor,
    paintContinuity: paintContinuity,
    SES_LABEL: SES_LABEL,
    SES_NONE: SES_NONE,
    SES_BAD: SES_BAD,
    SES_NOTE: SES_NOTE,
    fmtSessionS: fmtSessionS,
    normalizeSessions: normalizeSessions,
  };
})(typeof window !== "undefined" ? window : globalThis);
