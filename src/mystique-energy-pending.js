/**
 * v1.136 - read-only Mystique Energy Pending (window.MystiqueEnergyPending).
 * Display only. The GET runs in Rust (fetch_mystique_energy_pending, zero arguments).
 * This file has no network and no token. Validator is fail-closed on schema_version !== 1.
 * createElement / textContent only. Own 60 s chain, paused while hidden.
 */
(function (global) {
  "use strict";
  var MYSTIQUE_PENDING_POLL_MS = 60000;
  var OPACITY_KEPT = 0.65;
  var C_PRIMARY = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_SUBTLE = "#6b7280";
  var PREFIX = "Energy pending";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var LOADING = PREFIX + " \u2026";
  var FOOTER = "Read-only pending candidate \u2014 this view never expires, clears, or accepts a candidate.";
  var TOP_KEYS = [
    "schema_version", "pending", "meter_masked", "accepted_last_wh", "base_wh", "latest_wh",
    "delta_from_accepted_wh", "direction", "count", "confirm_min_count", "confirm_min_span_s",
    "carry_over_s", "first_t", "last_t", "span_s", "age_s", "idle_s", "confirm_span_remaining_s",
    "expire_remaining_s", "expired",
  ];
  var DIRECTIONS = ["up", "down", "flat"];
  var CANDIDATE_NULLABLE_WHEN_IDLE = [
    "base_wh", "latest_wh", "delta_from_accepted_wh", "direction", "first_t", "last_t",
    "span_s", "age_s", "idle_s", "confirm_span_remaining_s", "expire_remaining_s",
  ];
  var ERR_DETAIL = {
    token: "API token not configured",
    unauthorized: "unauthorized \u2014 check MAGNETO_API_TOKEN",
    notfound: "endpoint not found (FastAPI 404)",
    waiting: "waiting (API 503)",
    bad_reply: "bad reply from Magneto API",
    offline: "Magneto API offline",
  };
  var KEPT_SHORT = {
    token: "token",
    unauthorized: "unauthorized",
    notfound: "not found",
    waiting: "waiting",
    bad_reply: "bad reply",
    offline: "offline",
  };

  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function safeInt(v) { return typeof v === "number" && Number.isInteger(v) && Number.isSafeInteger(v); }
  function intOrNull(v) { return v === null || safeInt(v); }
  function finiteNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function finiteOrNull(v) { return v === null || finiteNum(v); }
  function nonNegOrNull(v) { return v === null || (finiteNum(v) && v >= 0); }
  function nonNeg(v) { return finiteNum(v) && v >= 0; }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function expectedDirection(delta) {
    if (delta > 0) return "up";
    if (delta < 0) return "down";
    return "flat";
  }

  function normalizeMystiqueEnergyPending(raw) {
    if (!exactKeys(raw, TOP_KEYS)) return null;
    if (raw.schema_version !== 1) return null;
    if (typeof raw.pending !== "boolean" || typeof raw.meter_masked !== "boolean" || typeof raw.expired !== "boolean") return null;
    if (!intOrNull(raw.accepted_last_wh) || !intOrNull(raw.base_wh) || !intOrNull(raw.latest_wh) || !intOrNull(raw.delta_from_accepted_wh)) return null;
    if (!safeInt(raw.count) || raw.count < 0) return null;
    if (!safeInt(raw.confirm_min_count) || raw.confirm_min_count < 1) return null;
    if (!nonNeg(raw.confirm_min_span_s) || !nonNeg(raw.carry_over_s)) return null;
    if (!(raw.direction === null || DIRECTIONS.indexOf(raw.direction) >= 0)) return null;
    if (!finiteOrNull(raw.first_t) || !finiteOrNull(raw.last_t)) return null;
    if (!nonNegOrNull(raw.span_s) || !nonNegOrNull(raw.age_s) || !nonNegOrNull(raw.idle_s)) return null;
    if (!nonNegOrNull(raw.confirm_span_remaining_s) || !nonNegOrNull(raw.expire_remaining_s)) return null;
    if (raw.pending === false) {
      if (raw.meter_masked !== false || raw.count !== 0 || raw.expired !== false) return null;
      for (var i = 0; i < CANDIDATE_NULLABLE_WHEN_IDLE.length; i++) {
        if (raw[CANDIDATE_NULLABLE_WHEN_IDLE[i]] !== null) return null;
      }
    } else {
      if (raw.count < 1) return null;
      if (raw.base_wh === null || raw.latest_wh === null || raw.first_t === null || raw.last_t === null) return null;
      if (raw.span_s === null || raw.age_s === null || raw.idle_s === null) return null;
      if (raw.confirm_span_remaining_s === null || raw.expire_remaining_s === null) return null;
      if (!(raw.latest_wh >= raw.base_wh) || !(raw.last_t >= raw.first_t)) return null;
      if (!(raw.confirm_span_remaining_s <= raw.confirm_min_span_s) || !(raw.expire_remaining_s <= raw.carry_over_s)) return null;
    }
    if (raw.meter_masked !== (raw.pending && raw.accepted_last_wh !== null)) return null;
    if (raw.pending && raw.accepted_last_wh !== null) {
      if (raw.base_wh === null) return null;
      var delta = raw.base_wh - raw.accepted_last_wh;
      if (raw.delta_from_accepted_wh !== delta) return null;
      if (raw.direction !== expectedDirection(delta)) return null;
    } else if (raw.delta_from_accepted_wh !== null || raw.direction !== null) {
      return null;
    }
    if (raw.expired === true && !(raw.pending === true && raw.expire_remaining_s === 0)) return null;
    return {
      schema_version: 1,
      pending: raw.pending,
      meter_masked: raw.meter_masked,
      accepted_last_wh: raw.accepted_last_wh,
      base_wh: raw.base_wh,
      latest_wh: raw.latest_wh,
      delta_from_accepted_wh: raw.delta_from_accepted_wh,
      direction: raw.direction,
      count: raw.count,
      confirm_min_count: raw.confirm_min_count,
      confirm_min_span_s: raw.confirm_min_span_s,
      carry_over_s: raw.carry_over_s,
      first_t: raw.first_t,
      last_t: raw.last_t,
      span_s: raw.span_s,
      age_s: raw.age_s,
      idle_s: raw.idle_s,
      confirm_span_remaining_s: raw.confirm_span_remaining_s,
      expire_remaining_s: raw.expire_remaining_s,
      expired: raw.expired,
    };
  }

  function fromInvoke(env) {
    if (env == null || typeof env !== "object" || Array.isArray(env)) {
      return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
    }
    var reason = env.reason;
    if (env.code === 200 && reason === null) {
      var data = normalizeMystiqueEnergyPending(env.body);
      if (!data) return { ok: false, kind: "bad_reply", detail: ERR_DETAIL.bad_reply };
      return { ok: true, data: data };
    }
    if (reason === "token_unset") return { ok: false, kind: "token", detail: ERR_DETAIL.token };
    if (reason === "unauthorized") return { ok: false, kind: "unauthorized", detail: ERR_DETAIL.unauthorized };
    if (reason === "not_found") return { ok: false, kind: "notfound", detail: ERR_DETAIL.notfound };
    if (reason === "waiting") return { ok: false, kind: "waiting", detail: ERR_DETAIL.waiting };
    if (reason === "bad_json") return { ok: false, kind: "bad_reply", detail: ERR_DETAIL.bad_reply };
    return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
  }

  function createMystiqueEnergyPendingState() {
    return { data: null, err: null, kept: false, updatedAt: null, seen: false };
  }

  function stepMystiqueEnergyPending(prev, input, now) {
    var p = prev || createMystiqueEnergyPendingState();
    if (!input || input.ok !== true) {
      var err = input && typeof input.detail === "string" ? input : { kind: "offline", detail: ERR_DETAIL.offline };
      if (p.data !== null) {
        return { data: p.data, err: err, kept: true, updatedAt: p.updatedAt, seen: true };
      }
      return { data: null, err: err, kept: false, updatedAt: p.updatedAt, seen: true };
    }
    return { data: input.data, err: null, kept: false, updatedAt: now, seen: true };
  }

  function fmtDelta(delta) {
    if (delta > 0) return "+" + delta;
    return String(delta);
  }

  function fmtSec(v) {
    var n = Number(v);
    var scaled = Math.round(n * 1000) / 1000;
    var s = String(scaled);
    if (s.indexOf(".") < 0) s += ".0";
    else s = s.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ".0");
    if (s.indexOf(".") < 0) s += ".0";
    return s;
  }

  function summaryForData(d) {
    var text = PREFIX;
    if (d.pending === false) {
      text += SEP + "idle";
      if (d.accepted_last_wh === null) text += SEP + "no accepted baseline";
      else text += SEP + "accepted " + d.accepted_last_wh + " Wh";
      return text;
    }
    text += SEP + d.count + "/" + d.confirm_min_count;
    if (d.accepted_last_wh === null) {
      text += SEP + "no accepted baseline";
    } else {
      text += SEP + d.direction + " " + fmtDelta(d.delta_from_accepted_wh) + " Wh";
    }
    if (d.meter_masked === true) text += SEP + "meter masked";
    if (d.expired === true) text += SEP + "expired";
    else if (d.count >= d.confirm_min_count && d.confirm_span_remaining_s > 0) text += SEP + "waiting span";
    return text;
  }

  function errorSummary(err) {
    if (err && err.kind === "waiting") return PREFIX + SEP + "waiting (API 503)";
    var detail = err && err.detail ? err.detail : ERR_DETAIL.offline;
    return PREFIX + SEP + "unavailable (" + detail + ")";
  }

  function buildMystiqueEnergyPendingView(state) {
    var s = state || createMystiqueEnergyPendingState();
    if (!s.seen) {
      return { summary: LOADING, data: null, err: null, kept: false, opacity: 1 };
    }
    if (s.err && !s.data) {
      return { summary: errorSummary(s.err), data: null, err: s.err, kept: false, opacity: 1 };
    }
    var summary = s.data ? summaryForData(s.data) : LOADING;
    if (s.kept && s.err) {
      var shortR = KEPT_SHORT[s.err.kind] || "offline";
      summary += SEP + "kept (" + shortR + ")";
    }
    return {
      summary: summary, data: s.data, err: s.err, kept: !!s.kept,
      opacity: s.kept ? OPACITY_KEPT : 1,
    };
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function yn(v) { return v ? "yes" : "no"; }
  function whOrDash(v) { return v === null ? DASH : String(v) + " Wh"; }
  function secOrDash(v) { return v === null ? DASH : fmtSec(v) + " s"; }

  function addRow(doc, dl, label, value) {
    dl.appendChild(el(doc, "dt", "mep-k", label));
    dl.appendChild(el(doc, "dd", "mep-v", value));
  }

  function renderMystiqueEnergyPending(host, view) {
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
    var body = host.querySelector(".mep-body");
    if (!body) {
      body = el(doc, "div", "mep-body");
      host.appendChild(body);
    }
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (!view.data) {
      if (view.err) body.appendChild(el(doc, "p", "mep-muted", view.summary.replace(PREFIX + SEP, "")));
      body.appendChild(el(doc, "p", "mep-foot", FOOTER));
      return true;
    }
    var d = view.data;
    var dl = el(doc, "dl", "mep-dl");
    addRow(doc, dl, "Pending", yn(d.pending));
    addRow(doc, dl, "Meter masked", yn(d.meter_masked));
    addRow(doc, dl, "Accepted", whOrDash(d.accepted_last_wh));
    addRow(doc, dl, "Candidate base", whOrDash(d.base_wh));
    addRow(doc, dl, "Candidate latest", whOrDash(d.latest_wh));
    addRow(doc, dl, "Delta from accepted", d.delta_from_accepted_wh === null ? DASH : fmtDelta(d.delta_from_accepted_wh) + " Wh");
    addRow(doc, dl, "Direction", d.direction === null ? DASH : d.direction);
    addRow(doc, dl, "Confirmations", d.count + " of " + d.confirm_min_count);
    addRow(doc, dl, "Span", d.span_s === null ? DASH : fmtSec(d.span_s) + " s of " + fmtSec(d.confirm_min_span_s) + " s");
    addRow(doc, dl, "Confirm span remaining", secOrDash(d.confirm_span_remaining_s));
    addRow(doc, dl, "Age", secOrDash(d.age_s));
    addRow(doc, dl, "Idle", secOrDash(d.idle_s));
    addRow(doc, dl, "Carry-over", fmtSec(d.carry_over_s) + " s");
    addRow(doc, dl, "Expire remaining", secOrDash(d.expire_remaining_s));
    addRow(doc, dl, "Expired", yn(d.expired));
    body.appendChild(dl);
    body.appendChild(el(doc, "p", "mep-foot", FOOTER));
    return true;
  }

  function createMystiqueEnergyPendingController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createMystiqueEnergyPendingState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() {
      if (opts.onView) opts.onView(buildMystiqueEnergyPendingView(state), state);
    }
    var poll = async function () {
      if (stopped || hidden()) return;
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = { ok: false, kind: "offline", detail: ERR_DETAIL.offline }; }
      if (id !== seq || stopped) return;
      state = stepMystiqueEnergyPending(state, input, nowFn());
      emit();
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, MYSTIQUE_PENDING_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () {
        if (doc) doc.addEventListener("visibilitychange", onVis);
        emit();
        if (hidden()) return;
        await kick();
      },
      stop: function () {
        stopped = true;
        seq += 1;
        clearT(timer);
        if (doc) doc.removeEventListener("visibilitychange", onVis);
      },
      getState: function () { return state; },
    };
  }

  global.MystiqueEnergyPending = {
    MYSTIQUE_PENDING_POLL_MS: MYSTIQUE_PENDING_POLL_MS,
    OPACITY_KEPT: OPACITY_KEPT,
    C_PRIMARY: C_PRIMARY, C_MUTED: C_MUTED, C_SUBTLE: C_SUBTLE,
    PREFIX: PREFIX, TOP_KEYS: TOP_KEYS, DIRECTIONS: DIRECTIONS,
    CANDIDATE_NULLABLE_WHEN_IDLE: CANDIDATE_NULLABLE_WHEN_IDLE,
    FOOTER: FOOTER, DASH: DASH, LOADING: LOADING,
    exactKeys: exactKeys,
    normalizeMystiqueEnergyPending: normalizeMystiqueEnergyPending,
    fromInvoke: fromInvoke,
    createMystiqueEnergyPendingState: createMystiqueEnergyPendingState,
    stepMystiqueEnergyPending: stepMystiqueEnergyPending,
    buildMystiqueEnergyPendingView: buildMystiqueEnergyPendingView,
    renderMystiqueEnergyPending: renderMystiqueEnergyPending,
    createMystiqueEnergyPendingController: createMystiqueEnergyPendingController,
    summaryForData: summaryForData,
    fmtSec: fmtSec,
  };
})(typeof window !== "undefined" ? window : globalThis);
