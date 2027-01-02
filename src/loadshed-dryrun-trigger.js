(function (global) {
  "use strict";
  /**
   * v1.146 - read-only Load-Shed Dry-Run Trigger progress (window.LoadshedDryrunTrigger).
   * Ported from magneto-web de895652 lib/loadshed-dryrun-trigger.mjs (v1.144), with one deliberate deviation:
   * under a closed gate or boot, the Warn hold and Clear hold rows show no hold progress.
   * The GET runs in Rust (fetch_loadshed_dryrun_trigger, zero arguments). This file has no network and no token.
   * createElement / textContent only. Own 10 s chain, paused while hidden.
   */
  // Display only. Input = GET /loadshed/dryrun/trigger (magneto-api 0.138.0). No writes, no publish, no command path.
  // Countdown honesty: held_s / remaining_s are measured by the API to the LAST SAMPLE (app/loadshed_trigger.py:89-90).
  // Nothing here advances them with the browser clock; every progress figure is the API value as reported.

  var TRIGGER_POLL_MS = 10000;
  var CLIENT_TIMEOUT_MS = 10000;
  var OPACITY_KEPT = 0.65;
  var C_PRIMARY = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_SUBTLE = "#6b7280";
  var PREFIX = "Load-shed trigger (dry run, no relay moves)";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TOP_KEYS = [
    "schema_version", "mode", "config_error", "table_n", "gate", "held_reason", "dryrun", "as_of",
    "warn_w", "clear_w", "hold_s", "clear_hold_s", "max_gap_s", "last_w", "last_sample_age_s",
    "sample_gap_broken", "raised", "warn_run", "clear_run", "flap",
  ];
  var RUN_KEYS = ["active", "started_at", "held_s", "remaining_s", "met"];
  var FLAP_KEYS = [
    "sheds_last_hour", "max_sheds_per_hour", "window_s", "remaining_slots", "capped",
    "oldest_counted_age_s", "next_slot_free_in_s", "next_slot_free_at",
  ];
  var MODES = ["off", "dryrun"];
  var CONFIG_ERRORS = ["bad_mode", "bad_table"];
  var GATES = ["boot", "no_table", "link_down", "sabretooth_offline", "mode_manual", "mode_unknown", "power_stale", "ok"];
  var HELD_REASONS = ["no_table", "link_down", "sabretooth_offline", "mode_manual", "mode_unknown", "power_stale", "flap_cap"];
  var GATE_WORDS = {
    off: "dry run off",
    boot: "waiting for the first evaluation",
    no_table: "no priority table loaded",
    link_down: "MQTT link down",
    sabretooth_offline: "Sabretooth offline",
    mode_manual: "Sentinel in manual mode",
    mode_unknown: "Sentinel mode unknown",
    power_stale: "power reading stale",
    ok: "checks pass, dry run evaluating",
  };
  var BAD_REPLY = "bad reply from Magneto API";
  var UNAUTH_FALLBACK = "unauthorized \u2014 check MAGNETO_API_TOKEN";
  var TOKEN_UNSET = "API token not configured";
  var NOTFOUND = "trigger progress needs magneto-api 0.138.0";
  var WAITING = "waiting (API 503)";
  var OFFLINE = "Magneto API offline";
  var TIMEOUT = "Magneto API timeout";
  var FOOTER = "Dry run only \u2014 no relay moves. This view never sheds, restores, or commands a relay.";
  var EPS = 0.0015;

  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function safeInt(v) { return typeof v === "number" && Number.isSafeInteger(v); }
  function finiteNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function nonNegNum(v) { return finiteNum(v) && v >= 0; }
  function nullOrNonNeg(v) { return v === null || nonNegNum(v); }
  function near(a, b) { return Math.abs(a - b) <= EPS; }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function fail() { return { ok: false }; }

  function runOk(r, threshold) {
    if (!exactKeys(r, RUN_KEYS)) return false;
    if (typeof r.active !== "boolean" || typeof r.met !== "boolean") return false;
    if (!r.active) {
      return r.started_at === null && r.held_s === null && r.remaining_s === null && r.met === false;
    }
    if (!finiteNum(r.started_at)) return false;
    if (!nonNegNum(r.held_s) || !nonNegNum(r.remaining_s)) return false;
    if (!near(r.remaining_s, Math.max(0, threshold - r.held_s))) return false;
    if (r.met !== (r.held_s >= threshold)) return false;
    return true;
  }

  function flapOk(f) {
    if (!exactKeys(f, FLAP_KEYS)) return false;
    if (!safeInt(f.sheds_last_hour) || f.sheds_last_hour < 0) return false;
    if (!safeInt(f.max_sheds_per_hour) || f.max_sheds_per_hour < 1) return false;
    if (!nonNegNum(f.window_s) || !(f.window_s > 0)) return false;
    if (!safeInt(f.remaining_slots) || f.remaining_slots < 0) return false;
    if (typeof f.capped !== "boolean") return false;
    if (f.remaining_slots !== Math.max(0, f.max_sheds_per_hour - f.sheds_last_hour)) return false;
    if (f.capped !== (f.sheds_last_hour >= f.max_sheds_per_hour)) return false;
    if (f.sheds_last_hour === 0) {
      return f.oldest_counted_age_s === null && f.next_slot_free_in_s === null && f.next_slot_free_at === null;
    }
    if (!nonNegNum(f.oldest_counted_age_s) || !nonNegNum(f.next_slot_free_in_s)) return false;
    if (!finiteNum(f.next_slot_free_at)) return false;
    if (f.oldest_counted_age_s > f.window_s + EPS) return false;
    if (!near(f.next_slot_free_in_s, Math.min(f.window_s, Math.max(0, f.window_s - f.oldest_counted_age_s)))) return false;
    return true;
  }

  function copyRun(r) {
    return { active: r.active, started_at: r.started_at, held_s: r.held_s, remaining_s: r.remaining_s, met: r.met };
  }

  function copyData(raw) {
    var f = raw.flap;
    return {
      schema_version: 1,
      mode: raw.mode,
      config_error: raw.config_error,
      table_n: raw.table_n,
      gate: raw.gate,
      held_reason: raw.held_reason,
      dryrun: true,
      as_of: raw.as_of,
      warn_w: raw.warn_w,
      clear_w: raw.clear_w,
      hold_s: raw.hold_s,
      clear_hold_s: raw.clear_hold_s,
      max_gap_s: raw.max_gap_s,
      last_w: raw.last_w,
      last_sample_age_s: raw.last_sample_age_s,
      sample_gap_broken: raw.sample_gap_broken,
      raised: raw.raised,
      warn_run: copyRun(raw.warn_run),
      clear_run: copyRun(raw.clear_run),
      flap: {
        sheds_last_hour: f.sheds_last_hour,
        max_sheds_per_hour: f.max_sheds_per_hour,
        window_s: f.window_s,
        remaining_slots: f.remaining_slots,
        capped: f.capped,
        oldest_counted_age_s: f.oldest_counted_age_s,
        next_slot_free_in_s: f.next_slot_free_in_s,
        next_slot_free_at: f.next_slot_free_at,
      },
    };
  }

  function normalizeLoadshedDryrunTrigger(raw) {
    if (!exactKeys(raw, TOP_KEYS)) return fail();
    if (raw.schema_version !== 1) return fail();
    if (MODES.indexOf(raw.mode) < 0) return fail();
    if (!(raw.config_error === null || CONFIG_ERRORS.indexOf(raw.config_error) >= 0)) return fail();
    if (!safeInt(raw.table_n) || raw.table_n < 0) return fail();
    if (typeof raw.gate !== "string") return fail();
    if (!(raw.held_reason === null || HELD_REASONS.indexOf(raw.held_reason) >= 0)) return fail();
    if (raw.dryrun !== true) return fail();
    if (!finiteNum(raw.as_of)) return fail();
    if (!nonNegNum(raw.warn_w) || !nonNegNum(raw.clear_w)) return fail();
    if (!(raw.clear_w < raw.warn_w)) return fail();
    if (!nonNegNum(raw.hold_s) || !nonNegNum(raw.clear_hold_s) || !nonNegNum(raw.max_gap_s)) return fail();
    if (!nullOrNonNeg(raw.last_w)) return fail();
    if (!nullOrNonNeg(raw.last_sample_age_s)) return fail();
    if (typeof raw.sample_gap_broken !== "boolean") return fail();
    if (typeof raw.raised !== "boolean") return fail();
    if (!runOk(raw.warn_run, raw.hold_s)) return fail();
    if (!runOk(raw.clear_run, raw.clear_hold_s)) return fail();
    if (!flapOk(raw.flap)) return fail();

    if (raw.mode === "off") {
      if (raw.gate !== "off" || raw.held_reason !== null) return fail();
      if (raw.config_error !== null && raw.config_error !== "bad_mode") return fail();
    } else {
      if (GATES.indexOf(raw.gate) < 0) return fail();
      if (raw.config_error === "bad_mode") return fail();
    }
    if ((raw.last_w === null) !== (raw.last_sample_age_s === null)) return fail();
    if (raw.sample_gap_broken) {
      if (raw.warn_run.active || raw.clear_run.active || raw.raised) return fail();
      if (raw.last_w === null) return fail();
    }
    if (raw.warn_run.active && raw.clear_run.active) return fail();
    if (raw.held_reason === "flap_cap" && raw.gate !== "ok") return fail();
    return { ok: true, data: copyData(raw) };
  }

  function mapLoadshedDryrunTriggerHttp(status, body) {
    if (status === 200) {
      var n = normalizeLoadshedDryrunTrigger(body);
      if (n.ok) return { ok: true, data: n.data };
      return { ok: false, kind: "bad_reply", detail: BAD_REPLY };
    }
    if (status === 401 || status === 403) {
      void body;
      return { ok: false, kind: "unauthorized", detail: UNAUTH_FALLBACK };
    }
    if (status === 404) return { ok: false, kind: "notfound", detail: NOTFOUND };
    if (status === 500) return { ok: false, kind: "token", detail: TOKEN_UNSET };
    if (status === 503) return { ok: false, kind: "waiting", detail: WAITING };
    return { ok: false, kind: "offline", detail: OFFLINE };
  }

  function isTimeoutErr(e) {
    if (!e) return false;
    var n = e.name;
    return n === "TimeoutError" || n === "AbortError";
  }

  function catchLoadshedDryrunTrigger(err) {
    if (isTimeoutErr(err)) return { ok: false, kind: "timeout", detail: TIMEOUT };
    return { ok: false, kind: "offline", detail: OFFLINE };
  }

  var ERR_DETAIL = {
    token: TOKEN_UNSET,
    unauthorized: UNAUTH_FALLBACK,
    notfound: NOTFOUND,
    waiting: WAITING,
    bad_reply: BAD_REPLY,
    timeout: TIMEOUT,
    offline: OFFLINE,
  };

  // Rust envelope {code, body, reason, detailKind} from fetch_loadshed_dryrun_trigger.
  function fromInvoke(env) {
    if (env == null || typeof env !== "object" || Array.isArray(env)) {
      return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
    }
    var reason = env.reason;
    if (env.code === 200 && reason === null) {
      var n = normalizeLoadshedDryrunTrigger(env.body);
      if (n.ok) return { ok: true, data: n.data };
      return { ok: false, kind: "bad_reply", detail: ERR_DETAIL.bad_reply };
    }
    if (reason === "token_unset") return { ok: false, kind: "token", detail: ERR_DETAIL.token };
    if (reason === "unauthorized") return { ok: false, kind: "unauthorized", detail: ERR_DETAIL.unauthorized };
    if (reason === "not_found") return { ok: false, kind: "notfound", detail: ERR_DETAIL.notfound };
    if (reason === "waiting") return { ok: false, kind: "waiting", detail: ERR_DETAIL.waiting };
    if (reason === "bad_json") return { ok: false, kind: "bad_reply", detail: ERR_DETAIL.bad_reply };
    if (reason === "timeout") return { ok: false, kind: "timeout", detail: ERR_DETAIL.timeout };
    return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
  }

  function createLoadshedDryrunTriggerState() {
    return { data: null, err: null, kept: false, updatedAt: null, seen: false };
  }

  function stepLoadshedDryrunTrigger(prev, input, now) {
    var p = prev || createLoadshedDryrunTriggerState();
    var t = typeof now === "number" ? now : Date.now();
    if (input && input.ok === true && input.data) {
      return { data: input.data, err: null, kept: false, updatedAt: t, seen: true };
    }
    var kind = input && typeof input.kind === "string" ? input.kind : "offline";
    var detail = input && typeof input.detail === "string" ? input.detail : OFFLINE;
    if (p.data !== null) {
      return { data: p.data, err: { kind: kind, detail: detail }, kept: true, updatedAt: p.updatedAt, seen: true };
    }
    return { data: null, err: { kind: kind, detail: detail }, kept: false, updatedAt: p.updatedAt, seen: true };
  }

  function shortReason(err) {
    if (!err) return "error";
    if (err.kind === "waiting") return "waiting";
    if (err.kind === "unauthorized") return "unauthorized";
    if (err.kind === "token") return "token";
    if (err.kind === "notfound") return "not found";
    if (err.kind === "bad_reply") return "bad reply";
    if (err.kind === "timeout") return "timeout";
    return "offline";
  }

  function fmtSec(v) {
    if (v === null || v === undefined) return DASH;
    var s = Number(v).toFixed(3);
    while (s.indexOf(".") >= 0 && s.charAt(s.length - 1) === "0" && s.split(".")[1].length > 1) s = s.slice(0, -1);
    if (s.indexOf(".") < 0) s = s + ".0";
    return s + " s";
  }

  function fmtW(v) {
    if (v === null || v === undefined) return DASH;
    return Number(v).toFixed(1) + " W";
  }

  function yn(v) { return v ? "yes" : "no"; }

  function gateWords(d) {
    if (d.mode === "off") return d.config_error === "bad_mode" ? "dry run off (bad_mode)" : "dry run off";
    if (d.config_error === "bad_table" && d.gate === "no_table") return "priority table invalid (bad_table)";
    return GATE_WORDS[d.gate] || ("gate " + d.gate);
  }

  function zoneOf(d) {
    if (d.last_w === null) return "none";
    if (d.last_w >= d.warn_w) return "at_or_above_warn";
    if (d.last_w < d.clear_w) return "below_clear";
    return "between";
  }

  // Gate closed = dryrun and gate neither ok, off nor boot. Engine.tick() calls _reset_timers()
  // on every 5 s events tick while the gate is not ok (magneto-api eacce6b5 app/loadshed.py:145-146),
  // which clears last_w, both runs and raised (loadshed.py:56-62). boot = no tick has run yet.
  var GATE_CLOSED_RESET = "holds are reset on every 5 s check while this gate is closed";
  var BOOT_NOTE = "holds are not evaluated until the first check";
  function gateClosed(d) {
    return d.mode === "dryrun" && d.gate !== "ok" && d.gate !== "off" && d.gate !== "boot";
  }

  function readingPhrase(d) {
    if (d.last_w === null) return gateClosed(d) ? "no sample since the last check" : "no power sample yet";
    var z = zoneOf(d);
    var w = fmtW(d.last_w);
    if (z === "at_or_above_warn") return w + " at or above warn " + fmtW(d.warn_w);
    if (z === "below_clear") return w + " below clear " + fmtW(d.clear_w);
    return w + " between clear " + fmtW(d.clear_w) + " and warn " + fmtW(d.warn_w);
  }

  function holdPhrase(d) {
    if (d.mode === "off") return "";
    if (gateClosed(d)) return GATE_CLOSED_RESET;
    if (d.gate === "boot") return BOOT_NOTE;
    if (d.sample_gap_broken) return "holds reset by a sample gap";
    if (d.warn_run.active) {
      return "warn hold " + fmtSec(d.warn_run.held_s) + " of " + fmtSec(d.hold_s) + " at last sample" + (d.warn_run.met ? " (met)" : "");
    }
    if (d.clear_run.active) {
      if (d.raised) return "clear hold " + fmtSec(d.clear_run.held_s) + " of " + fmtSec(d.clear_hold_s) + " at last sample";
      return "below clear for " + fmtSec(d.clear_run.held_s) + " at last sample (not raised)";
    }
    if (d.raised) return "raised";
    return "no hold running";
  }

  function slotsPhrase(d) {
    var f = d.flap;
    var s = f.remaining_slots + " of " + f.max_sheds_per_hour + " hourly slots left";
    if (f.capped) s = "hourly cap reached" + SEP + s;
    return s;
  }

  function summaryForData(d) {
    var parts = [PREFIX, gateWords(d)];
    if (d.mode !== "off") {
      parts.push(readingPhrase(d));
      var h = holdPhrase(d);
      if (h) parts.push(h);
      if (d.gate === "ok" && d.raised && !d.sample_gap_broken && holdPhrase(d) !== "raised") parts.push("raised");
      parts.push(slotsPhrase(d));
    } else if (d.config_error === "bad_mode") {
      parts.push("config error: bad_mode");
    }
    return parts.join(SEP);
  }

  // v1.146 deviation from web v1.144: under a closed gate the engine resets the holds on every
  // 5 s check, and under boot no check has run yet, so the hold rows never show hold progress.
  var GATE_CLOSED_ROW = "no hold progress" + SEP + GATE_CLOSED_RESET;
  var BOOT_ROW = "no hold progress" + SEP + BOOT_NOTE;

  function runText(d, r, threshold) {
    if (gateClosed(d)) return GATE_CLOSED_ROW;
    if (d.mode === "dryrun" && d.gate === "boot") return BOOT_ROW;
    if (!r.active) return "not running";
    return "running" + SEP + fmtSec(r.held_s) + " of " + fmtSec(threshold) + " held at last sample" + SEP + fmtSec(r.remaining_s) + " remaining" + SEP + (r.met ? "met" : "not met");
  }

  function rowsForData(d) {
    if (!d) return [];
    var f = d.flap;
    return [
      { label: "Mode", value: d.mode },
      { label: "Gate", value: gateWords(d) + " (" + d.gate + ")" },
      { label: "Held reason", value: d.held_reason === null ? DASH : d.held_reason },
      { label: "Config error", value: d.config_error === null ? DASH : d.config_error },
      { label: "Loaded entries", value: String(d.table_n) },
      { label: "Last reading", value: readingPhrase(d) + (gateClosed(d) && d.last_w !== null ? " (since the last check)" : "") },
      { label: "Last sample age", value: d.last_sample_age_s === null ? DASH : fmtSec(d.last_sample_age_s) },
      { label: "Warn level", value: fmtW(d.warn_w) + " for " + fmtSec(d.hold_s) },
      { label: "Clear level", value: "below " + fmtW(d.clear_w) + " for " + fmtSec(d.clear_hold_s) },
      { label: "Sample gap broken", value: yn(d.sample_gap_broken) + " (gap over " + fmtSec(d.max_gap_s) + ")" },
      { label: "Raised", value: yn(d.raised) },
      { label: "Warn hold", value: runText(d, d.warn_run, d.hold_s) },
      { label: "Clear hold", value: runText(d, d.clear_run, d.clear_hold_s) },
      { label: "Hourly slots", value: f.remaining_slots + " of " + f.max_sheds_per_hour + " left" + SEP + f.sheds_last_hour + " counted in the last " + fmtSec(f.window_s) + (f.capped ? SEP + "capped" : "") },
      { label: "Next slot frees in", value: f.next_slot_free_in_s === null ? DASH : fmtSec(f.next_slot_free_in_s) + " (as of this reply)" },
      { label: "As of", value: String(d.as_of) },
    ];
  }

  function notesForData(d) {
    var notes = [];
    if (!d) return notes;
    if (d.mode === "off" && d.config_error === "bad_mode") notes.push("MAGNETO_LOADSHED is not off or dryrun, so the dry run stays off.");
    else if (d.mode === "off") notes.push("The load-shed dry run is off, so trigger progress is not evaluated.");
    if (d.mode === "dryrun" && d.gate === "no_table" && d.config_error === null) notes.push("No priority table is loaded; the dry run never decides to shed.");
    if (d.mode === "dryrun" && d.config_error === "bad_table") notes.push("The priority table is invalid; the dry run never decides to shed.");
    if (d.mode === "dryrun" && d.gate !== "ok" && d.gate !== "no_table" && d.gate !== "boot") notes.push("The gate is holding (" + gateWords(d) + "); the dry run does not decide while it holds.");
    if (d.sample_gap_broken) notes.push("The last sample is older than the " + fmtSec(d.max_gap_s) + " gap limit; both holds are reset and nothing is raised.");
    if (gateClosed(d)) notes.push("This gate is closed: every 5 s check resets the holds, the raised flag and the last reading, so the hold rows show no progress.");
    if (d.mode === "dryrun" && d.gate === "boot") notes.push("No check has run yet, so the gate is not known; holds are not evaluated until the first check.");
    if (d.gate === "ok" && d.clear_run.active && !d.raised) notes.push("The clear hold is running but the warning is not raised, so no restore is pending.");
    if (d.flap.capped) notes.push("The hourly shed cap is reached; further dry-run sheds wait for a slot.");
    notes.push("Hold progress is measured to the last sample, not to now, and is not advanced between replies.");
    return notes;
  }

  function progressOf(d) {
    if (!d || d.mode === "off") return { warn: null, clear: null };
    // Closed gates reset holds on every 5 s check, so a fraction would look like progress.
    // boot is not a closed gate, but the paper copy says holds are not evaluated until the first check,
    // so a progress fraction would contradict that copy.
    if (gateClosed(d) || d.gate === "boot") return { warn: null, clear: null };
    var w = d.warn_run.active && d.hold_s > 0 ? Math.min(1, d.warn_run.held_s / d.hold_s) : null;
    var c = d.clear_run.active && d.clear_hold_s > 0 ? Math.min(1, d.clear_run.held_s / d.clear_hold_s) : null;
    return { warn: w, clear: c };
  }

  function buildLoadshedDryrunTriggerView(state) {
    var s = state || createLoadshedDryrunTriggerState();
    var view = {
      summary: PREFIX + " \u2026",
      rows: [],
      notes: [],
      footer: FOOTER,
      kept: false,
      loading: !s.seen,
      error: null,
      opacity: 1,
      data: s.data,
      progress: { warn: null, clear: null },
      gate: null,
    };
    if (!s.seen) return view;
    if (s.data) {
      view.summary = summaryForData(s.data);
      view.rows = rowsForData(s.data);
      view.notes = notesForData(s.data);
      view.progress = progressOf(s.data);
      view.gate = s.data.gate;
    }
    if (s.err) {
      view.error = s.err;
      if (s.kept && s.data) {
        view.kept = true;
        view.opacity = OPACITY_KEPT;
        view.summary = summaryForData(s.data) + SEP + "kept (" + shortReason(s.err) + "), last data shown dimmed";
      } else if (s.err.kind === "waiting") {
        view.summary = PREFIX + SEP + WAITING;
      } else {
        view.summary = PREFIX + SEP + "unavailable (" + s.err.detail + ")";
      }
    }
    return view;
  }

  function createLoadshedDryrunTriggerController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createLoadshedDryrunTriggerState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () {
      if (!doc) return false;
      if (doc.visibilityState === "hidden") return true;
      if (doc.hidden === true) return true;
      return false;
    };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = catchLoadshedDryrunTrigger(e); }
      if (id !== seq || stopped) return;
      var now = nowFn();
      state = stepLoadshedDryrunTrigger(state, input, now);
      opts.onView(buildLoadshedDryrunTriggerView(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, TRIGGER_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { stopped = false; if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // One row = label + " · " + value, so textContent, innerText and a copy keep the fields apart.
  function renderLoadshedDryrunTrigger(host, view) {
    if (!host || !view) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    var summary = host.querySelector("summary");
    if (!summary) {
      summary = el(doc, "summary", "", view.summary);
      host.appendChild(summary);
    } else {
      summary.textContent = view.summary;
    }
    if (view.kept) host.setAttribute("data-kept", "1");
    else host.removeAttribute("data-kept");
    if (view.gate) host.setAttribute("data-gate", view.gate);
    else host.removeAttribute("data-gate");
    var body = host.querySelector(".lg-body");
    if (!body) {
      body = el(doc, "div", "lg-body");
      host.appendChild(body);
    }
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (view.rows.length > 0) {
      var dl = el(doc, "dl", "lg-dl");
      for (var i = 0; i < view.rows.length; i++) {
        var row = view.rows[i];
        var wrap = el(doc, "div", "lg-row");
        wrap.appendChild(el(doc, "dt", "lg-k", row.label));
        wrap.appendChild(el(doc, "span", "lg-sep", SEP));
        wrap.appendChild(el(doc, "dd", "lg-v", row.value));
        dl.appendChild(wrap);
      }
      body.appendChild(dl);
    } else if (view.error) {
      body.appendChild(el(doc, "p", "lg-muted", view.summary.slice(PREFIX.length + SEP.length)));
    }
    for (var j = 0; j < view.notes.length; j++) body.appendChild(el(doc, "p", "lg-note", view.notes[j]));
    body.appendChild(el(doc, "p", "lg-foot", view.footer));
    return true;
  }

  global.LoadshedDryrunTrigger = {
    TRIGGER_POLL_MS: TRIGGER_POLL_MS,
    CLIENT_TIMEOUT_MS: CLIENT_TIMEOUT_MS,
    OPACITY_KEPT: OPACITY_KEPT,
    PREFIX: PREFIX,
    SEP: SEP,
    DASH: DASH,
    TOP_KEYS: TOP_KEYS,
    RUN_KEYS: RUN_KEYS,
    FLAP_KEYS: FLAP_KEYS,
    FOOTER: FOOTER,
    GATE_CLOSED_ROW: GATE_CLOSED_ROW,
    BOOT_ROW: BOOT_ROW,
    gateClosed: gateClosed,
    progressOf: progressOf,
    normalizeLoadshedDryrunTrigger: normalizeLoadshedDryrunTrigger,
    mapLoadshedDryrunTriggerHttp: mapLoadshedDryrunTriggerHttp,
    fromInvoke: fromInvoke,
    createLoadshedDryrunTriggerState: createLoadshedDryrunTriggerState,
    stepLoadshedDryrunTrigger: stepLoadshedDryrunTrigger,
    buildLoadshedDryrunTriggerView: buildLoadshedDryrunTriggerView,
    renderLoadshedDryrunTrigger: renderLoadshedDryrunTrigger,
    createLoadshedDryrunTriggerController: createLoadshedDryrunTriggerController,
  };

})(typeof window !== "undefined" ? window : globalThis);
