/**
 * v1.133 - read-only Load-Shed Dry-Run Table (window.SentinelLoadshedTable).
 * Display only. The GET runs in Rust (fetch_loadshed_dryrun_table, zero arguments).
 * This file has no network and no token. Validator is fail-closed on dryrun !== true.
 * createElement / textContent only. Own 60 s chain, paused while hidden.
 */
(function (global) {
  "use strict";
  var LOADSHED_TABLE_POLL_MS = 60000;
  var OPACITY_KEPT = 0.65;
  var C_PRIMARY = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_SUBTLE = "#6b7280";
  var PREFIX = "Load-shed table (dry run)";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var ARROW = " \u2192 ";
  var LOADING = PREFIX + " \u2026";
  var FOOTER = "Read-only dry-run priority table \u2014 never-shed loads are omitted; no relays are toggled.";
  var TOP_KEYS = ["mode", "config_error", "table_n", "held_reason", "dryrun", "entries"];
  var ENTRY_KEYS = ["shed_order", "slot", "k", "label", "min_off_s", "min_on_s"];
  var HELD_LABEL = {
    no_table: "no table",
    mode_manual: "mode manual",
    link_down: "link down",
    sabretooth_offline: "Sabretooth offline",
    mode_unknown: "mode unknown",
    power_stale: "power stale",
    flap_cap: "hourly cap",
  };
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

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function heldLabel(reason) {
    if (reason == null) return DASH;
    if (HELD_LABEL[reason]) return HELD_LABEL[reason];
    return String(reason).replace(/_/g, " ");
  }

  function kRelay(k) {
    return typeof k === "string" && k.length ? k.toUpperCase() : DASH;
  }

  function normalizeLoadshedDryrunTable(raw) {
    if (!exactKeys(raw, TOP_KEYS)) return null;
    if (raw.mode !== "off" && raw.mode !== "dryrun") return null;
    if (raw.dryrun !== true) return null;
    if (!(raw.config_error === null || (typeof raw.config_error === "string" && raw.config_error.length > 0))) return null;
    if (!(raw.held_reason === null || (typeof raw.held_reason === "string" && raw.held_reason.length > 0))) return null;
    if (!intGe(raw.table_n, 0)) return null;
    if (!Array.isArray(raw.entries)) return null;
    if (raw.mode === "off" && (raw.entries.length !== 0 || raw.table_n !== 0)) return null;
    if (raw.mode === "dryrun" && raw.entries.length !== raw.table_n) return null;
    var seenK = {};
    var entries = [];
    for (var i = 0; i < raw.entries.length; i++) {
      var e = raw.entries[i];
      if (!exactKeys(e, ENTRY_KEYS)) return null;
      if (!intGe(e.shed_order, 1) || !intGe(e.slot, 1)) return null;
      if (typeof e.k !== "string" || e.k.length < 1) return null;
      if (typeof e.label !== "string") return null;
      if (!intGe(e.min_off_s, 0) || !intGe(e.min_on_s, 0)) return null;
      if (i > 0 && !(e.shed_order > raw.entries[i - 1].shed_order)) return null;
      if (seenK[e.k]) return null;
      seenK[e.k] = true;
      entries.push({
        shed_order: e.shed_order, slot: e.slot, k: e.k, label: e.label,
        min_off_s: e.min_off_s, min_on_s: e.min_on_s,
      });
    }
    return {
      mode: raw.mode, config_error: raw.config_error, table_n: raw.table_n,
      held_reason: raw.held_reason, dryrun: true, entries: entries,
    };
  }

  function fromInvoke(env) {
    if (env == null || typeof env !== "object" || Array.isArray(env)) {
      return { ok: false, kind: "offline", detail: ERR_DETAIL.offline };
    }
    var reason = env.reason;
    if (env.code === 200 && reason === null) {
      var data = normalizeLoadshedDryrunTable(env.body);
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

  function createLoadshedTableState() {
    return { data: null, err: null, kept: false, updatedAt: null, seen: false };
  }

  function stepLoadshedTable(prev, input, now) {
    var p = prev || createLoadshedTableState();
    if (!input || input.ok !== true) {
      var err = input && typeof input.detail === "string" ? input : { kind: "offline", detail: ERR_DETAIL.offline };
      if (p.data !== null) {
        return { data: p.data, err: err, kept: true, updatedAt: p.updatedAt, seen: true };
      }
      return { data: null, err: err, kept: false, updatedAt: p.updatedAt, seen: true };
    }
    return { data: input.data, err: null, kept: false, updatedAt: now, seen: true };
  }

  function relayChain(entries) {
    var bits = [];
    for (var i = 0; i < entries.length; i++) bits.push(kRelay(entries[i].k));
    return bits.join(ARROW);
  }

  function summaryForData(d) {
    var text = PREFIX;
    if (d.mode === "off") {
      if (d.config_error) text += SEP + "off" + SEP + "config error: " + d.config_error;
      else text += SEP + "off (0 loads)";
    } else if (d.entries.length === 0) {
      text += SEP + "0 loads";
      if (d.config_error) text += SEP + "config error: " + d.config_error;
      if (d.held_reason) text += SEP + "held: " + heldLabel(d.held_reason);
    } else {
      text += SEP + d.entries.length + " loads (" + relayChain(d.entries) + ")";
      if (d.held_reason) text += SEP + "held: " + heldLabel(d.held_reason);
    }
    return text;
  }

  function errorSummary(err) {
    if (err && err.kind === "waiting") return PREFIX + SEP + "waiting (API 503)";
    var detail = err && err.detail ? err.detail : ERR_DETAIL.offline;
    return PREFIX + SEP + "unavailable (" + detail + ")";
  }

  function buildLoadshedTableView(state) {
    var s = state || createLoadshedTableState();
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
    if (s.data && s.data.entries.length === 0) {
      if (s.data.mode === "off" && s.data.config_error) emptyNote = "Load-shed is off; config error: " + s.data.config_error + ".";
      else if (s.data.mode === "off") emptyNote = "Load-shed is off; no priority table is loaded.";
      else if (s.data.config_error === "bad_table") emptyNote = "Dry-run table is empty; config error: bad_table.";
      else if (s.data.held_reason === "no_table") emptyNote = "No dry-run priority table is loaded.";
      else emptyNote = "Dry-run priority table is empty.";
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

  function renderLoadshedTable(host, view) {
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
    var body = host.querySelector(".lt-body");
    if (!body) {
      body = el(doc, "div", "lt-body");
      host.appendChild(body);
    }
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (!view.data) {
      if (view.err) body.appendChild(el(doc, "p", "lt-muted", view.summary.replace(PREFIX + SEP, "")));
      body.appendChild(el(doc, "p", "lt-foot", FOOTER));
      return true;
    }
    var d = view.data;
    var meta = "Mode: " + d.mode + SEP + "Dry-run: yes" + SEP + "Loaded: " + d.table_n + SEP + "Held: " + heldLabel(d.held_reason);
    if (d.config_error) meta += SEP + "Config error: " + d.config_error;
    body.appendChild(el(doc, "p", "lt-meta", meta));
    if (d.entries.length > 0) {
      var table = el(doc, "table", "lt-table");
      var thead = el(doc, "thead");
      var hr = el(doc, "tr");
      var cols = ["#", "Slot", "Relay", "Label", "Min off", "Min on"];
      for (var c = 0; c < cols.length; c++) hr.appendChild(el(doc, "th", "", cols[c]));
      thead.appendChild(hr);
      table.appendChild(thead);
      var tb = el(doc, "tbody");
      for (var i = 0; i < d.entries.length; i++) {
        var e = d.entries[i];
        var tr = el(doc, "tr");
        tr.appendChild(el(doc, "td", "", String(e.shed_order)));
        tr.appendChild(el(doc, "td", "", String(e.slot)));
        tr.appendChild(el(doc, "td", "", kRelay(e.k)));
        tr.appendChild(el(doc, "td", "", e.label === "" ? DASH : e.label));
        tr.appendChild(el(doc, "td", "", String(e.min_off_s) + " s"));
        tr.appendChild(el(doc, "td", "", String(e.min_on_s) + " s"));
        tb.appendChild(tr);
      }
      table.appendChild(tb);
      body.appendChild(table);
    } else if (view.emptyNote) {
      body.appendChild(el(doc, "p", "lt-muted", view.emptyNote));
    }
    body.appendChild(el(doc, "p", "lt-foot", FOOTER));
    return true;
  }

  function createLoadshedTableController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || function () { return Date.now(); };
    var state = createLoadshedTableState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() {
      if (opts.onView) opts.onView(buildLoadshedTableView(state), state);
    }
    var poll = async function () {
      if (stopped || hidden()) return;
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = { ok: false, kind: "offline", detail: ERR_DETAIL.offline }; }
      if (id !== seq || stopped) return;
      state = stepLoadshedTable(state, input, nowFn());
      emit();
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, LOADSHED_TABLE_POLL_MS);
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

  global.SentinelLoadshedTable = {
    LOADSHED_TABLE_POLL_MS: LOADSHED_TABLE_POLL_MS,
    OPACITY_KEPT: OPACITY_KEPT,
    C_PRIMARY: C_PRIMARY, C_MUTED: C_MUTED, C_SUBTLE: C_SUBTLE,
    PREFIX: PREFIX, TOP_KEYS: TOP_KEYS, ENTRY_KEYS: ENTRY_KEYS,
    FOOTER: FOOTER, DASH: DASH, LOADING: LOADING,
    exactKeys: exactKeys, heldLabel: heldLabel, kRelay: kRelay,
    normalizeLoadshedDryrunTable: normalizeLoadshedDryrunTable,
    fromInvoke: fromInvoke,
    createLoadshedTableState: createLoadshedTableState,
    stepLoadshedTable: stepLoadshedTable,
    buildLoadshedTableView: buildLoadshedTableView,
    renderLoadshedTable: renderLoadshedTable,
    createLoadshedTableController: createLoadshedTableController,
    summaryForData: summaryForData,
  };
})(typeof window !== "undefined" ? window : globalThis);
