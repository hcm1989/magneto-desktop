/**
 * v1.60 — Mystique power receive continuity (window.Continuity). Read-only.
 * Constants, normalizer (normalizeContinuity, sumAbsDiff / sumExceeds) and display
 * (continuityDisplay) follow the accepted v1.60 paper r4 / web continuity card.
 * catchContinuity adapts the Rust error string through ErrText.safe (the schema
 * string is kept whole: ErrText.safe has no PASS shape for it).
 * DOM writes are textContent / createElement only.
 * main.js owns the 30000 ms poll (paused while hidden). The path is a Rust constant.
 */
(function (global) {
  "use strict";

  var CONTINUITY_POLL_MS = 30000;
  var CONTINUITY_WINDOW_S = 3600;
  var CAPTION = "Receive continuity, not Mystique uptime.";
  var N1 = "A link blip under the 15 s grace can still count as a disconnect (API N1).";
  var API_SIDE = "API-side — not Mystique\u2019s fault";
  var E_SCHEMA = "continuity: unsupported schema";
  var E_BAD = "continuity unavailable (bad payload)";
  var SUM_TOL = 0.1 + 1e-9;
  var SUM_NOTE = "sum check: covered_s differs from online_s + gap_s + api_gap_s";
  var SOURCE = "magneto-api live receive of power_w";
  var TITLE = "Mystique continuity \u00b7 read-only";
  var WAITING_RE = /^no .+ yet \(FastAPI 503\)$/;
  var C_GREY = "#6b7280";
  var C_RED = "#f0a8a8";

  function fin(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function nonNeg(v) {
    return fin(v) && v >= 0;
  }

  function obj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }

  function intNonNeg(v) {
    return typeof v === "number" && Number.isInteger(v) && v >= 0;
  }

  function num(v) {
    if (!fin(v)) return null;
    var s = JSON.stringify(v);
    return typeof s === "string" ? s : null;
  }

  /** |covered_s − (online_s + gap_s + api_gap_s)|. Null when a part is not a finite number. */
  function sumAbsDiff(w) {
    if (!obj(w)) return null;
    if (!fin(w.covered_s) || !fin(w.online_s) || !fin(w.gap_s) || !fin(w.api_gap_s)) return null;
    return Math.abs(w.covered_s - (w.online_s + w.gap_s + w.api_gap_s));
  }

  /** Soft check only. True when the absolute difference is greater than 0.1 + 1e-9. */
  function sumExceeds(w) {
    var d = sumAbsDiff(w);
    return d != null && d > SUM_TOL;
  }

  function normalizeContinuity(body) {
    if (!obj(body)) return { ok: false, error: E_BAD };
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    var w = body.window;
    var ring = body.ring;
    if (!obj(w) || !obj(ring) || !obj(w.sessions)) return { ok: false, error: E_BAD };
    if (typeof body.source !== "string" || !body.source) return { ok: false, error: E_BAD };
    if (typeof body.as_of !== "string") return { ok: false, error: E_BAD };
    if (typeof w.coverage_start !== "string" || !w.coverage_start) return { ok: false, error: E_BAD };
    if (!nonNeg(body.gap_threshold_s) || !nonNeg(w.window_s) || !nonNeg(w.covered_s) || !nonNeg(w.online_s) || !nonNeg(w.gap_s) || !nonNeg(w.api_gap_s) || !nonNeg(w.max_gap_s)) {
      return { ok: false, error: E_BAD };
    }
    if (typeof w.complete !== "boolean" || typeof ring.truncated !== "boolean") return { ok: false, error: E_BAD };
    if (!intNonNeg(w.disconnects) || !intNonNeg(w.api_gaps) || !intNonNeg(w.sessions.open)) {
      return { ok: false, error: E_BAD };
    }
    return {
      ok: true,
      source: body.source,
      as_of: body.as_of,
      gap_threshold_s: body.gap_threshold_s,
      window: w,
      ring: ring,
      sumAbsDiff: sumAbsDiff(w),
      sumExceeds: sumExceeds(w),
    };
  }

  function errorColor(text) {
    return WAITING_RE.test(String(text == null ? "" : text)) ? C_GREY : C_RED;
  }

  function continuityDisplay(model) {
    if (!model || model.ok !== true) {
      var err = (model && model.error) || E_BAD;
      return { ok: false, error: err, color: errorColor(err), lines: [] };
    }
    var w = model.window;
    var ring = model.ring;
    var covered = num(w.covered_s);
    var windowS = num(w.window_s);
    var gap = num(w.gap_s);
    var apiGap = num(w.api_gap_s);
    var thresh = num(model.gap_threshold_s);
    var open = num(w.sessions.open);
    if (covered == null || windowS == null || gap == null || apiGap == null || thresh == null || open == null) {
      return { ok: false, error: E_BAD, color: C_RED, lines: [] };
    }
    var coverage = covered + " / " + windowS + " s · " + w.coverage_start + " · complete " + (w.complete ? "yes" : "no");
    if (!w.complete) coverage += " · incomplete";
    if (ring.truncated) coverage += " · truncated";
    var lines = [
      { kind: "caption", text: CAPTION },
      { kind: "coverage", text: coverage },
      { kind: "disconnects", text: "receive holes " + String(w.disconnects) + " · " + gap + " s" },
      { kind: "n1", text: N1 },
      { kind: "api", text: String(w.api_gaps) + " · " + apiGap + " s" },
      { kind: "api-label", text: API_SIDE },
      { kind: "source", text: model.source },
    ];
    if (model.sumExceeds) lines.push({ kind: "sum", text: SUM_NOTE });
    lines.push({ kind: "footer", text: model.as_of + " · " + thresh + " · open " + open });
    return { ok: true, error: null, color: null, lines: lines };
  }

  function rawText(e) {
    if (e && typeof e === "object" && typeof e.message === "string" && e.message) return e.message;
    if (e == null) return "";
    return String(e);
  }

  /** Fixed shapes pass through ErrText.safe. The schema string is not one of those shapes, so it is kept whole. */
  function catchContinuity(e) {
    var s = String(rawText(e)).trim();
    if (s === E_SCHEMA) return s;
    var et = global.ErrText;
    if (et && typeof et.safe === "function") return et.safe(s, "continuity");
    return "continuity unreachable";
  }

  function addLine(host, text, className, color) {
    if (!text) return;
    var p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    if (color) p.style.color = color;
    host.appendChild(p);
  }

  function lineClass(kind) {
    if (kind === "caption" || kind === "n1" || kind === "api-label" || kind === "sum") return "ct-muted";
    return "ct-line";
  }

  /** textContent / createElement only. The title is rebuilt so a clear paints no leftover numbers. */
  function paintContinuity(host, view) {
    if (!host || typeof host.replaceChildren !== "function") return;
    host.replaceChildren();
    var h = document.createElement("h2");
    h.textContent = TITLE;
    host.appendChild(h);
    if (!view || view.ok !== true) {
      addLine(host, (view && view.error) || "loading…", "ct-line", view && view.color);
      return;
    }
    var lines = view.lines || [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || !line.text) continue;
      var cls = lineClass(line.kind);
      if (line.kind === "coverage" && line.text.indexOf("truncated") >= 0) cls = "ct-line";
      addLine(host, line.text, cls, line.kind === "sum" ? "#9ca3af" : null);
    }
  }

  global.Continuity = {
    CONTINUITY_POLL_MS: CONTINUITY_POLL_MS,
    CONTINUITY_WINDOW_S: CONTINUITY_WINDOW_S,
    CAPTION: CAPTION,
    N1: N1,
    API_SIDE: API_SIDE,
    E_SCHEMA: E_SCHEMA,
    E_BAD: E_BAD,
    SUM_TOL: SUM_TOL,
    SUM_NOTE: SUM_NOTE,
    SOURCE: SOURCE,
    TITLE: TITLE,
    WAITING_RE: WAITING_RE,
    C_GREY: C_GREY,
    C_RED: C_RED,
    sumAbsDiff: sumAbsDiff,
    sumExceeds: sumExceeds,
    normalizeContinuity: normalizeContinuity,
    continuityDisplay: continuityDisplay,
    catchContinuity: catchContinuity,
    errorColor: errorColor,
    paintContinuity: paintContinuity,
  };
})(typeof window !== "undefined" ? window : globalThis);
