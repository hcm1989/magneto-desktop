/**
 * v1.139 - read-only Load-Shed Dry-Run Active (window.LoadshedDryrunActive).
 * Display only. The GET runs in Rust (fetch_loadshed_dryrun_active, zero arguments).
 * This file has no network and no token. Validator is fail-closed on schema_version !== 1.
 * createElement / textContent only. Own 60 s chain, paused while hidden.
 */
(function (global) {
  "use strict";
  var LOADSHED_ACTIVE_POLL_MS = 60000;
  var OPACITY_KEPT = 0.65;
  var C_PRIMARY = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_SUBTLE = "#6b7280";
  var PREFIX = "Load-shed active (dry run)";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var LOADING = PREFIX + " \u2026";
  var FOOTER = "Read-only dry-run would-shed set \u2014 this view never sheds, restores, or commands a relay.";
  var EMPTY_NOTE = "No loads are currently in the dry-run would-shed set.";
  var NO_TABLE_NOTE = "No priority table is loaded; the dry-run would-shed set is empty.";
  var TOP_KEYS = [
    "schema_version", "mode", "config_error", "table_n", "gate", "held_reason", "dryrun", "as_of",
    "active_n", "settle_s", "restore_cooldown_s", "clear_hold_s", "max_gap_s", "last_shed_age_s",
    "last_restore_age_s", "next_restore_k", "restore_blockers", "restore_ready", "min_on_blocked", "active",
  ];
  var ENTRY_KEYS = [
    "shed_seq", "shed_order", "slot", "k", "label", "min_off_s", "min_on_s", "shed_at", "dwell_s",
    "min_off_remaining_s", "min_off_met", "next_restore",
  ];
  var BLOCK_KEYS = ["k", "shed_order", "restored_at", "since_restore_s", "min_on_s", "min_on_remaining_s"];
  var BLOCKER_ORDER = ["gate", "raised", "clear_run", "restore_cooldown", "settle", "min_off"];
  var MODES = ["off", "dryrun"];
  var CONFIG_ERRORS = ["bad_mode", "bad_table"];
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
  function intGe(v, n) { return safeInt(v) && v >= n; }
  function finiteNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function nonNeg(v) { return finiteNum(v) && v >= 0; }
  function nonNegOrNull(v) { return v === null || nonNeg(v); }
  function nonemptyStr(v) { return typeof v === "string" && v.length > 0; }
  function strOrNull(v) { return v === null || nonemptyStr(v); }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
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

  function yn(v) { return v ? "yes" : "no"; }
  function secOrDash(v) { return v === null ? DASH : fmtSec(v) + " s"; }
  function strOrDash(v) { return v === null ? DASH : String(v); }

  function normalizeLoadshedDryrunActive(raw) {
    if (!exactKeys(raw, TOP_KEYS)) return null;
    if (raw.schema_version !== 1) return null;
    if (MODES.indexOf(raw.mode) < 0) return null;
    if (!(raw.config_error === null || CONFIG_ERRORS.indexOf(raw.config_error) >= 0)) return null;
    if (!intGe(raw.table_n, 0) || !intGe(raw.active_n, 0)) return null;
    if (!nonemptyStr(raw.gate)) return null;
    if (!strOrNull(raw.held_reason) || !strOrNull(raw.next_restore_k)) return null;
    if (raw.dryrun !== true) return null;
    if (!finiteNum(raw.as_of)) return null;
    if (!nonNeg(raw.settle_s) || !nonNeg(raw.restore_cooldown_s) || !nonNeg(raw.clear_hold_s) || !nonNeg(raw.max_gap_s)) return null;
    if (!nonNegOrNull(raw.last_shed_age_s) || !nonNegOrNull(raw.last_restore_age_s)) return null;
    if (typeof raw.restore_ready !== "boolean") return null;
    if (!Array.isArray(raw.restore_blockers) || !Array.isArray(raw.min_on_blocked) || !Array.isArray(raw.active)) return null;

    var lastPos = -1;
    var exclusive = 0;
    for (var b = 0; b < raw.restore_blockers.length; b++) {
      var blk = raw.restore_blockers[b];
      if (typeof blk !== "string") return null;
      var pos = BLOCKER_ORDER.indexOf(blk);
      if (pos < 0 || pos <= lastPos) return null;
      lastPos = pos;
      if (blk === "gate" || blk === "raised" || blk === "clear_run") exclusive += 1;
    }
    if (exclusive > 1) return null;

    var active = [];
    var seenK = {};
    for (var i = 0; i < raw.active.length; i++) {
      var e = raw.active[i];
      if (!exactKeys(e, ENTRY_KEYS)) return null;
      if (!intGe(e.shed_seq, 1) || !intGe(e.shed_order, 1) || !intGe(e.slot, 1)) return null;
      if (!nonemptyStr(e.k) || typeof e.label !== "string") return null;
      if (!intGe(e.min_off_s, 0) || !intGe(e.min_on_s, 0)) return null;
      if (!finiteNum(e.shed_at) || !nonNeg(e.dwell_s) || !nonNeg(e.min_off_remaining_s)) return null;
      if (typeof e.min_off_met !== "boolean" || typeof e.next_restore !== "boolean") return null;
      if (seenK[e.k]) return null;
      seenK[e.k] = true;
      active.push({
        shed_seq: e.shed_seq, shed_order: e.shed_order, slot: e.slot, k: e.k, label: e.label,
        min_off_s: e.min_off_s, min_on_s: e.min_on_s, shed_at: e.shed_at, dwell_s: e.dwell_s,
        min_off_remaining_s: e.min_off_remaining_s, min_off_met: e.min_off_met, next_restore: e.next_restore,
      });
    }

    var blocked = [];
    var blockedK = {};
    for (var j = 0; j < raw.min_on_blocked.length; j++) {
      var m = raw.min_on_blocked[j];
      if (!exactKeys(m, BLOCK_KEYS)) return null;
      if (!nonemptyStr(m.k) || !intGe(m.shed_order, 1)) return null;
      if (!nonNeg(m.restored_at) || !nonNeg(m.since_restore_s) || !intGe(m.min_on_s, 0)) return null;
      if (!(finiteNum(m.min_on_remaining_s) && m.min_on_remaining_s > 0)) return null;
      if (seenK[m.k] || blockedK[m.k]) return null;
      blockedK[m.k] = true;
      blocked.push({
        k: m.k, shed_order: m.shed_order, restored_at: m.restored_at,
        since_restore_s: m.since_restore_s, min_on_s: m.min_on_s, min_on_remaining_s: m.min_on_remaining_s,
      });
    }

    if (raw.active_n !== active.length) return null;
    if (raw.active_n > raw.table_n) return null;
    for (var s = 0; s < active.length; s++) {
      if (active[s].shed_seq !== s + 1) return null;
      var wantNext = s === active.length - 1;
      if (active[s].next_restore !== wantNext) return null;
    }
    if (active.length === 0) {
      if (raw.next_restore_k !== null) return null;
    } else if (raw.next_restore_k !== active[active.length - 1].k) {
      return null;
    }
    if (raw.restore_ready !== (raw.active_n > 0 && raw.restore_blockers.length === 0)) return null;
    if (raw.active_n === 0 && raw.restore_blockers.length !== 0) return null;
    var hasMinOff = raw.restore_blockers.indexOf("min_off") >= 0;
    var tailUnmet = active.length > 0 && active[active.length - 1].min_off_met === false;
    if (hasMinOff !== tailUnmet) return null;

    if (raw.mode !== "dryrun") {
      if (raw.gate !== "off" || raw.held_reason !== null) return null;
      if (active.length !== 0 || blocked.length !== 0 || raw.active_n !== 0) return null;
      if (raw.next_restore_k !== null || raw.restore_blockers.length !== 0 || raw.restore_ready !== false) return null;
      if (raw.last_shed_age_s !== null || raw.last_restore_age_s !== null) return null;
    }

    return {
      schema_version: 1,
      mode: raw.mode,
      config_error: raw.config_error,
      table_n: raw.table_n,
      gate: raw.gate,
      held_reason: raw.held_reason,
      dryrun: true,
      as_of: raw.as_of,
      active_n: raw.active_n,
      settle_s: raw.settle_s,
      restore_cooldown_s: raw.restore_cooldown_s,
      clear_hold_s: raw.clear_hold_s,
      max_gap_s: raw.max_gap_s,
      last_shed_age_s: raw.last_shed_age_s,
      last_restore_age_s: raw.last_restore_age_s,
      next_restore_k: raw.next_restore_k,
      restore_blockers: raw.restore_blockers.slice(),
      restore_ready: raw.restore_ready,
      min_on_blocked: blocked,
      active: active,
    };
  }

  function fromInvoke(env) {
    if (env == null || typeof env !== "object" || Array.isArray(env)) {
      return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
    }
    var reason = env.reason;
    if (env.code === 200 && reason === null) {
      var data = normalizeLoadshedDryrunActive(env.body);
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

  function createLoadshedDryrunActiveState() {
    return { data: null, err: null, kept: false, updatedAt: null, seen: false };
  }

  function stepLoadshedDryrunActive(prev, input, now) {
    var p = prev || createLoadshedDryrunActiveState();
    if (!input || input.ok !== true) {
      var err = input && typeof input.detail === "string" ? input : { kind: "offline", detail: ERR_DETAIL.offline };
      if (p.data !== null) {
        return { data: p.data, err: err, kept: true, updatedAt: p.updatedAt, seen: true };
      }
      return { data: null, err: err, kept: false, updatedAt: p.updatedAt, seen: true };
    }
    return { data: input.data, err: null, kept: false, updatedAt: now, seen: true };
  }

  function summaryForData(d) {
    var text = PREFIX;
    if (d.mode === "off") {
      text += SEP + "off" + SEP + "0 active";
    } else {
      text += SEP + d.active_n + " active";
    }
    if (d.next_restore_k !== null) text += SEP + "next restore " + d.next_restore_k;
    if (d.restore_blockers.length > 0) text += SEP + "blocked: " + d.restore_blockers.join(", ");
    if (d.restore_ready === true) text += SEP + "restore ready";
    if (d.min_on_blocked.length > 0) text += SEP + d.min_on_blocked.length + " min-on blocked";
    if (d.active_n === 0 && d.mode === "dryrun") text += SEP + "gate " + d.gate;
    if (d.held_reason !== null) text += SEP + "held: " + d.held_reason;
    if (d.config_error) text += SEP + "config error: " + d.config_error;
    return text;
  }

  function errorSummary(err) {
    if (err && err.kind === "waiting") return PREFIX + SEP + "waiting (API 503)";
    var detail = err && err.detail ? err.detail : ERR_DETAIL.offline;
    return PREFIX + SEP + "unavailable (" + detail + ")";
  }

  function buildLoadshedDryrunActiveView(state) {
    var s = state || createLoadshedDryrunActiveState();
    if (!s.seen) {
      return { summary: LOADING, data: null, err: null, kept: false, opacity: 1, emptyNote: null };
    }
    if (s.err && !s.data) {
      return { summary: errorSummary(s.err), data: null, err: s.err, kept: false, opacity: 1, emptyNote: null };
    }
    var summary = s.data ? summaryForData(s.data) : LOADING;
    if (s.kept && s.err) {
      var shortR = KEPT_SHORT[s.err.kind] || "offline";
      summary += SEP + "kept (" + shortR + ")";
    }
    var emptyNote = null;
    if (s.data && s.data.active.length === 0) {
      emptyNote = s.data.gate === "no_table" ? NO_TABLE_NOTE : EMPTY_NOTE;
    }
    return {
      summary: summary, data: s.data, err: s.err, kept: !!s.kept,
      opacity: s.kept ? OPACITY_KEPT : 1, emptyNote: emptyNote,
    };
  }

  function el(doc, tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function addRow(doc, dl, label, value) {
    dl.appendChild(el(doc, "dt", "la-k", label));
    dl.appendChild(el(doc, "dd", "la-v", value));
  }

  function renderLoadshedDryrunActive(host, view) {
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
    var body = host.querySelector(".la-body");
    if (!body) {
      body = el(doc, "div", "la-body");
      host.appendChild(body);
    }
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (!view.data) {
      if (view.err) body.appendChild(el(doc, "p", "la-muted", view.summary.replace(PREFIX + SEP, "")));
      body.appendChild(el(doc, "p", "la-foot", FOOTER));
      return true;
    }
    var d = view.data;
    var dl = el(doc, "dl", "la-dl");
    addRow(doc, dl, "Mode", d.mode);
    addRow(doc, dl, "Gate", d.gate);
    addRow(doc, dl, "Held", strOrDash(d.held_reason));
    addRow(doc, dl, "Config error", strOrDash(d.config_error));
    addRow(doc, dl, "Loaded", String(d.table_n));
    addRow(doc, dl, "Active", String(d.active_n));
    addRow(doc, dl, "Next restore", strOrDash(d.next_restore_k));
    addRow(doc, dl, "Restore blockers", d.restore_blockers.length ? d.restore_blockers.join(", ") : DASH);
    addRow(doc, dl, "Restore ready", yn(d.restore_ready));
    addRow(doc, dl, "Last shed age", secOrDash(d.last_shed_age_s));
    addRow(doc, dl, "Last restore age", secOrDash(d.last_restore_age_s));
    addRow(doc, dl, "Settle", fmtSec(d.settle_s) + " s");
    addRow(doc, dl, "Restore cooldown", fmtSec(d.restore_cooldown_s) + " s");
    addRow(doc, dl, "Clear hold", fmtSec(d.clear_hold_s) + " s");
    addRow(doc, dl, "Max gap", fmtSec(d.max_gap_s) + " s");
    addRow(doc, dl, "As of", String(d.as_of));
    body.appendChild(dl);
    if (d.active.length > 0) {
      var table = el(doc, "table", "la-table");
      var thead = el(doc, "thead");
      var hr = el(doc, "tr");
      var cols = ["#", "Order", "Slot", "K", "Label", "Dwell", "Min off", "Min off remaining", "Min off met", "Next restore"];
      for (var c = 0; c < cols.length; c++) hr.appendChild(el(doc, "th", "", cols[c]));
      thead.appendChild(hr);
      table.appendChild(thead);
      var tb = el(doc, "tbody");
      for (var i = 0; i < d.active.length; i++) {
        var e = d.active[i];
        var tr = el(doc, "tr");
        tr.appendChild(el(doc, "td", "", String(e.shed_seq)));
        tr.appendChild(el(doc, "td", "", String(e.shed_order)));
        tr.appendChild(el(doc, "td", "", String(e.slot)));
        tr.appendChild(el(doc, "td", "", e.k));
        tr.appendChild(el(doc, "td", "", e.label === "" ? DASH : e.label));
        tr.appendChild(el(doc, "td", "", fmtSec(e.dwell_s) + " s"));
        tr.appendChild(el(doc, "td", "", fmtSec(e.min_off_s) + " s"));
        tr.appendChild(el(doc, "td", "", fmtSec(e.min_off_remaining_s) + " s"));
        tr.appendChild(el(doc, "td", "", yn(e.min_off_met)));
        tr.appendChild(el(doc, "td", "", e.next_restore ? "yes" : DASH));
        tb.appendChild(tr);
      }
      table.appendChild(tb);
      body.appendChild(table);
    } else if (view.emptyNote) {
      body.appendChild(el(doc, "p", "la-muted", view.emptyNote));
    }
    if (d.min_on_blocked.length > 0) {
      var ul = el(doc, "ul", "la-minon");
      for (var j = 0; j < d.min_on_blocked.length; j++) {
        var row = d.min_on_blocked[j];
        ul.appendChild(el(doc, "li", "", row.k + SEP + "restored " + fmtSec(row.since_restore_s) + " s ago" + SEP + fmtSec(row.min_on_remaining_s) + " s of " + fmtSec(row.min_on_s) + " s remaining"));
      }
      body.appendChild(ul);
    }
    body.appendChild(el(doc, "p", "la-foot", FOOTER));
    return true;
  }

  function createLoadshedDryrunActiveController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createLoadshedDryrunActiveState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() {
      if (opts.onView) opts.onView(buildLoadshedDryrunActiveView(state), state);
    }
    var poll = async function () {
      if (stopped || hidden()) return;
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = { ok: false, kind: "offline", detail: ERR_DETAIL.offline }; }
      if (id !== seq || stopped) return;
      state = stepLoadshedDryrunActive(state, input, nowFn());
      emit();
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, LOADSHED_ACTIVE_POLL_MS);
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

  global.LoadshedDryrunActive = {
    LOADSHED_ACTIVE_POLL_MS: LOADSHED_ACTIVE_POLL_MS,
    OPACITY_KEPT: OPACITY_KEPT,
    C_PRIMARY: C_PRIMARY, C_MUTED: C_MUTED, C_SUBTLE: C_SUBTLE,
    PREFIX: PREFIX, TOP_KEYS: TOP_KEYS, ENTRY_KEYS: ENTRY_KEYS, BLOCK_KEYS: BLOCK_KEYS,
    BLOCKER_ORDER: BLOCKER_ORDER, MODES: MODES, CONFIG_ERRORS: CONFIG_ERRORS,
    FOOTER: FOOTER, DASH: DASH, LOADING: LOADING,
    exactKeys: exactKeys,
    normalizeLoadshedDryrunActive: normalizeLoadshedDryrunActive,
    fromInvoke: fromInvoke,
    createLoadshedDryrunActiveState: createLoadshedDryrunActiveState,
    stepLoadshedDryrunActive: stepLoadshedDryrunActive,
    buildLoadshedDryrunActiveView: buildLoadshedDryrunActiveView,
    renderLoadshedDryrunActive: renderLoadshedDryrunActive,
    createLoadshedDryrunActiveController: createLoadshedDryrunActiveController,
    summaryForData: summaryForData,
    fmtSec: fmtSec,
  };
})(typeof window !== "undefined" ? window : globalThis);
