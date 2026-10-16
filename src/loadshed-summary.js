/**
 * v1.01 — read-only load-shed dry-run SUMMARY line (window.SentinelLoadshedSummary). Display only.
 * Same model + controller as magneto-web lib/loadshed-summary.mjs, plus a textContent renderer.
 */
(function (global) {
  "use strict";
  // Display only. Input = the existing GET /loadshed/dryrun/summary body (magneto-api v0.100,
  // app/loadshed_summary.py:202-229, app/mqtt_cache.py:888-897). No writes, no publish, no command path.
  var SUMMARY_POLL_MS = 60000; // shows minutes; API books held time per 5 s tick and saves every 60 s
  var KEEP_MS = 180000; // failed polls: keep last text up to 3 polls
  var OFFLINE_MS = 720000; // then "last update N min ago" up to 12 polls, then offline
  var C_ON = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var OPACITY_GREY = 0.45;
  var PREFIX = "Load-shed summary (dry run)";
  var SEP = " \u00b7 ";
  var TOOLTIP = "Load-shed dry-run summary (read-only). What magneto-api would have done; nothing is switched.";
  var REASONS = ["no_table", "link_down", "sabretooth_offline", "mode_manual", "mode_unknown", "power_stale", "flap_cap"];
  var REASON_LABEL = {
    no_table: "no table",
    link_down: "link down",
    sabretooth_offline: "Sabretooth offline",
    mode_manual: "mode manual",
    mode_unknown: "mode unknown",
    power_stale: "power stale",
    flap_cap: "hourly cap",
  };
  var ERR_TEXT = {
    offline: "unavailable (Magneto API offline)",
    unauthorized: "unavailable (unauthorized \u2014 check MAGNETO_API_TOKEN)",
    token: "unavailable (API token not configured)",
    waiting: "waiting (API 503)",
    notfound: "unavailable (summary needs magneto-api v0.100)",
    bad: "unavailable (bad reply)",
  };

  function kLabel(k) {
    return typeof k === "string" && /^k[1-9]$/.test(k) ? "K" + k.slice(1) : "K?";
  }

  function num(x) {
    return typeof x === "number" && isFinite(x) && x >= 0 ? x : 0;
  }

  /** 0 -> null; 1-59 s -> "<1 min"; < 1 h -> "N min" (floor); else "H h MM min". */
  function fmtHeld(s) {
    s = num(s);
    if (s <= 0) return null;
    if (s < 60) return "<1 min";
    if (s < 3600) return Math.floor(s / 60) + " min";
    var h = Math.floor(s / 3600);
    var m = Math.floor((s - h * 3600) / 60);
    return h + " h " + (m < 10 ? "0" : "") + m + " min";
  }

  /** "HH:MM" verbatim from the server-local ISO time (no client zone maths); + offset on DST days. */
  function hhmm(at, withOffset) {
    var m = typeof at === "string" ? /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}):\d{2}(?:\.\d+)?([+-]\d{2}:\d{2}|Z)$/.exec(at) : null;
    if (!m) return null;
    return withOffset ? m[1] + " " + (m[2] === "Z" ? "+00:00" : m[2]) : m[1];
  }

  function heldTotal(d) {
    var h = d && d.held_s && typeof d.held_s === "object" ? d.held_s : {};
    var t = 0;
    for (var i = 0; i < REASONS.length; i++) t += num(h[REASONS[i]]);
    return t;
  }

  function count(d, key) {
    return d && d[key] && typeof d[key] === "object" ? num(d[key].total) : 0;
  }

  function nonEmpty(d) {
    return !!d && (count(d, "would_shed") > 0 || count(d, "would_restore") > 0 || heldTotal(d) > 0);
  }

  function validDay(d) {
    return !!d && typeof d === "object" && typeof d.day === "string" && typeof d.today === "boolean" &&
      d.would_shed && typeof d.would_shed.total === "number" && d.would_restore && typeof d.would_restore.total === "number" &&
      d.held_s && typeof d.held_s === "object" && typeof d.day_s === "number" && typeof d.covered_s === "number";
  }

  var PARTIAL_GAP_S = 300; // v1.03: same 300 s as yesterday's " (partial)"

  /** v1.03: uncovered seconds today (covered clamped to [0, elapsed]); null = older API, omit. */
  function todayGap(d, elapsed) {
    if (typeof elapsed !== "number" || !isFinite(elapsed) || elapsed < 0) return null;
    var c = Math.min(Math.max(num(d.covered_s), 0), elapsed);
    return elapsed - c;
  }

  function dayPart(d, isToday, flagToday) {
    var ws = count(d, "would_shed");
    var wr = count(d, "would_restore");
    var held = fmtHeld(heldTotal(d));
    var parts = [];
    if (ws > 0) {
      var s = "would shed " + ws + "\u00d7";
      var lw = isToday ? d.last_would_shed : null;
      if (lw && typeof lw === "object") {
        var t = hhmm(lw.at, d.day_s !== 86400);
        s += " (last " + kLabel(lw.k) + (t ? " " + t : "") + ")";
      }
      parts.push(s);
    } else {
      parts.push("nothing would shed");
    }
    if (wr > 0) parts.push("would restore " + wr + "\u00d7");
    if (held) parts.push("held " + held);
    else if (isToday) parts.push("never held");
    var text = (isToday ? "Today: " : "Yesterday: ") + parts.join(SEP);
    if (!isToday && num(d.covered_s) < num(d.day_s) - 300) text += " (partial)";
    if (isToday && flagToday) text += " (partial)";
    return text;
  }

  function tipDay(d, label, elapsed) {
    var bits = [];
    var h = d.held_s || {};
    for (var i = 0; i < REASONS.length; i++) {
      var f = fmtHeld(h[REASONS[i]]);
      if (f) bits.push(REASON_LABEL[REASONS[i]] + " " + f);
    }
    var byk = d.would_shed && d.would_shed.by_k && typeof d.would_shed.by_k === "object" ? d.would_shed.by_k : {};
    Object.keys(byk).sort().forEach(function (k) { if (num(byk[k]) > 0) bits.push(kLabel(k) + " " + byk[k] + "\u00d7"); });
    var cs = typeof elapsed === "number" ? Math.min(num(d.covered_s), elapsed) : d.covered_s; // clamp to [0, elapsed]
    var cov = "covered " + (fmtHeld(cs) || "0 min");
    if (typeof elapsed === "number") cov += " of " + (fmtHeld(elapsed) || "0 min");
    bits.push(cov);
    return label + ": " + bits.join(SEP);
  }

  /** Summary body -> {text, on, title}. */
  function describe(b) {
    if (!b || typeof b !== "object" || !Array.isArray(b.days)) return { text: ERR_TEXT.bad, on: null, title: TOOLTIP };
    var today = null;
    var yday = null;
    for (var i = 0; i < b.days.length; i++) {
      var d = b.days[i];
      if (!validDay(d)) return { text: ERR_TEXT.bad, on: null, title: TOOLTIP };
      if (d.today) today = d;
      else yday = d;
    }
    if (!today) return { text: ERR_TEXT.bad, on: null, title: TOOLTIP };
    var off = b.mode !== "dryrun";
    var empty = num(today.covered_s) === 0 && !nonEmpty(today) && !(yday && (num(yday.covered_s) > 0 || nonEmpty(yday)));
    if (empty) {
      return { text: off ? "off (MAGNETO_LOADSHED off)" : "no dry-run data yet", on: null, title: TOOLTIP };
    }
    var gap = todayGap(today, b.today_elapsed_s);
    var flag = gap !== null && gap > PARTIAL_GAP_S && b.since_boot_partial !== true;
    var text = dayPart(today, true, flag);
    var title = TOOLTIP + "\n" + tipDay(today, "Today", gap === null ? undefined : b.today_elapsed_s);
    if (yday && nonEmpty(yday)) {
      text += SEP + dayPart(yday, false);
      title += "\n" + tipDay(yday, "Yesterday");
    }
    if (b.since_boot_partial === true) text += SEP + "partial (clock reset)";
    if (off) text += SEP + "off now";
    return { text: text, on: true, title: title };
  }

  function createSummaryState() {
    return { seen: false, last: null, lastOkAt: null, err: null };
  }

  /** input: {ok:true, body} | {ok:false, kind}; now in ms. */
  function stepSummary(prev, input, now) {
    var p = prev || createSummaryState();
    if (!input || input.ok !== true) {
      var kind = input && ERR_TEXT[input.kind] ? input.kind : "offline";
      return { seen: true, last: p.last, lastOkAt: p.lastOkAt, err: kind };
    }
    return { seen: true, last: input.body, lastOkAt: now, err: null };
  }

  function mkLine(rest, on, greyed, title) {
    var tokens = [{ text: PREFIX, on: null }, { text: SEP + rest, on: on }];
    return { tokens: tokens, greyed: greyed, text: PREFIX + SEP + rest, title: title || TOOLTIP };
  }

  /** {tokens:[{text,on}], greyed, text, title}. Greys only. Every line starts "Load-shed summary (dry run)". */
  function buildSummaryLine(state, now) {
    var s = state || createSummaryState();
    if (!s.seen) return { tokens: [{ text: PREFIX + " \u2026", on: null }], greyed: false, text: PREFIX + " \u2026", title: TOOLTIP };
    if (s.err) {
      var age = s.lastOkAt == null ? null : now - s.lastOkAt;
      if (s.err !== "offline" || age == null || age > OFFLINE_MS) return mkLine(ERR_TEXT[s.err], null, true);
      var d0 = describe(s.last);
      if (age <= KEEP_MS) return mkLine(d0.text, d0.on, false, d0.title);
      return mkLine(d0.text + SEP + "last update " + Math.floor(age / 60000) + " min ago", null, true, d0.title);
    }
    var d = describe(s.last);
    return mkLine(d.text, d.on, false, d.title);
  }

  function tokenColor(t) {
    return t.on === true ? C_ON : C_MUTED;
  }

  /**
   * Own setTimeout chain (never the 12 s tick, never magneto-refresh): fetch at start, then every
   * SUMMARY_POLL_MS; paused while hidden; one fetch on visible; out-of-order replies dropped.
   */
  function createSummaryController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createSummaryState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = { ok: false, kind: "offline" }; }
      if (id !== seq || stopped) return;
      var now = nowFn();
      state = stepSummary(state, input, now);
      opts.onLine(buildSummaryLine(state, now), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, SUMMARY_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  /** textContent / createElement only. Identical text -> no DOM write. */
  function renderSummaryLine(host, line) {
    if (!host || !line) return false;
    var key = line.text + (line.greyed ? "|g" : "") + "|" + (line.title || "");
    if (host.__summaryKey === key) return false;
    host.__summaryKey = key;
    host.replaceChildren();
    host.title = line.title || "";
    host.style.opacity = line.greyed ? String(OPACITY_GREY) : "1";
    if (line.greyed) host.setAttribute("data-greyed", "1");
    else host.removeAttribute("data-greyed");
    for (var i = 0; i < line.tokens.length; i++) {
      var t = line.tokens[i];
      var span = document.createElement("span");
      span.textContent = t.text;
      span.style.color = tokenColor(t);
      host.appendChild(span);
    }
    return true;
  }

  global.SentinelLoadshedSummary = {
    PARTIAL_GAP_S: PARTIAL_GAP_S, todayGap: todayGap,
    SUMMARY_POLL_MS: SUMMARY_POLL_MS, KEEP_MS: KEEP_MS, OFFLINE_MS: OFFLINE_MS,
    C_ON: C_ON, C_MUTED: C_MUTED, OPACITY_GREY: OPACITY_GREY, PREFIX: PREFIX, REASONS: REASONS, ERR_TEXT: ERR_TEXT,
    kLabel: kLabel, fmtHeld: fmtHeld, hhmm: hhmm, describe: describe, createSummaryState: createSummaryState,
    stepSummary: stepSummary, buildSummaryLine: buildSummaryLine, tokenColor: tokenColor,
    createSummaryController: createSummaryController, renderSummaryLine: renderSummaryLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
