/**
 * v1.130 - read-only Mystique energy hours cost card (window.HoursCost).
 * Display only. The GET runs in Rust (fetch_mystique_energy_hours_cost, zero arguments).
 * This file has no network and no token. Validator uses order-free exactKeys at
 * four object levels. createElement / textContent only. Own 30 s chain, paused
 * while hidden. Server energy_eur and prices are displayed verbatim.
 */
(function (global) {
  "use strict";
  var HOURS_COST_POLL_MS = 30000;
  var LISBON = "Europe/Lisbon";
  var TITLE = "Mystique energy hours cost \u00b7 read-only";
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var LOADING = "loading\u2026";
  var WAIT_WH = "no energy_wh yet (FastAPI 503)";
  var WAIT_HOURS = "no energy hours yet (FastAPI 503)";
  var STALE = "hours cost stale (FastAPI 504)";
  var UNAUTH = "unauthorized (FastAPI 401)";
  var TOKEN_UNSET = "API token not set";
  var E_OLD_API = "hours cost needs magneto-api 0.133.0";
  var E_BAD = "hours cost unavailable (bad payload)";
  var E_SCHEMA = "hours cost: unsupported schema";
  var E_TIMEOUT = "hours cost timeout";
  var E_UNREACH = "hours cost unreachable";
  var YDAY_NONE = "Yesterday: no data yet";
  var LOWER = "lower bound";
  var KEPT = "kept";
  var STANDING = "energy only \u2014 standing charge is per day; day-level cost cards stay authoritative";
  var TOP_KEYS = ["schema_version", "tz", "as_of", "prices", "today", "yesterday"];
  var PRICE_KEYS = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
  var DAY_KEYS = ["day", "day_start", "total", "partial", "since", "hours_priced", "hours_unpriced", "hours_partial", "energy_eur", "lower_bound", "buckets"];
  var BUCKET_KEYS = ["start", "kwh", "wh", "partial", "in_progress", "energy_eur"];
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function finGe0(v) { return fin(v) && v >= 0; }
  function finGt0(v) { return fin(v) && v > 0; }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function isoParts(s) {
    if (typeof s !== "string" || s.length > 40) return null;
    var m = ISO_RE.exec(s);
    if (!m) return null;
    if (Number(m[2]) < 1 || Number(m[2]) > 12) return null;
    if (Number(m[4]) > 23 || Number(m[5]) > 59) return null;
    return { hm: m[4] + ":" + m[5], off: m[6] === "Z" ? "+00:00" : m[6], date: m[1] + "-" + m[2] + "-" + m[3] };
  }
  function isoOk(s) { return !!isoParts(s); }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function schema() { return { ok: false, code: 200, error: E_SCHEMA }; }

  function formatEur(v) {
    if (v === null) return DASH;
    if (!fin(v)) return DASH;
    return "\u20ac" + v.toFixed(2);
  }

  function hourLabel(start, buckets) {
    var p = isoParts(start);
    if (!p) return DASH;
    var dup = 0, i, q;
    for (i = 0; i < buckets.length; i++) {
      q = isoParts(buckets[i].start);
      if (q && q.hm === p.hm) dup += 1;
    }
    if (dup > 1) return p.hm + " (" + p.off + ")";
    return p.hm;
  }

  function normBucket(row) {
    if (!exactKeys(row, BUCKET_KEYS)) return null;
    if (!isoOk(row.start)) return null;
    if (!finGe0(row.kwh) || !intGe0(row.wh)) return null;
    if (typeof row.partial !== "boolean" || typeof row.in_progress !== "boolean") return null;
    if (row.energy_eur === null) {
      if (row.wh > 0) return null;
      if (row.wh === 0 && row.partial === false) return null;
    } else {
      if (!fin(row.energy_eur) || row.energy_eur < 0) return null;
      if (row.wh === 0 && row.partial === true) return null;
      if (row.wh === 0 && row.partial === false && row.energy_eur !== 0) return null;
    }
    return {
      start: row.start, kwh: row.kwh, wh: row.wh, partial: row.partial,
      in_progress: row.in_progress, energy_eur: row.energy_eur,
    };
  }

  function normDay(day) {
    if (!exactKeys(day, DAY_KEYS)) return null;
    if (typeof day.day !== "string" || !DAY_RE.test(day.day)) return null;
    if (!isoOk(day.day_start)) return null;
    if (!finGe0(day.total) || typeof day.partial !== "boolean") return null;
    if (!(day.since === null || (typeof day.since === "string" && day.since.length > 0))) return null;
    if (!intGe0(day.hours_priced) || !intGe0(day.hours_unpriced) || !intGe0(day.hours_partial)) return null;
    if (!(day.energy_eur === null || (fin(day.energy_eur) && day.energy_eur >= 0))) return null;
    if (typeof day.lower_bound !== "boolean") return null;
    if (!Array.isArray(day.buckets) || day.buckets.length < 1 || day.buckets.length > 25) return null;
    var out = [], i, b, priced = 0, partialN = 0;
    for (i = 0; i < day.buckets.length; i++) {
      b = normBucket(day.buckets[i]);
      if (!b) return null;
      if (b.energy_eur !== null) priced += 1;
      if (b.partial === true) partialN += 1;
      out.push(b);
    }
    if (day.hours_priced + day.hours_unpriced !== day.buckets.length) return null;
    if (day.hours_priced !== priced) return null;
    if (day.hours_partial !== partialN) return null;
    if (day.lower_bound !== (day.hours_unpriced > 0 || day.hours_partial > 0)) return null;
    if ((day.energy_eur === null) !== (day.hours_priced === 0)) return null;
    return {
      day: day.day, day_start: day.day_start, total: day.total, partial: day.partial, since: day.since,
      hours_priced: day.hours_priced, hours_unpriced: day.hours_unpriced, hours_partial: day.hours_partial,
      energy_eur: day.energy_eur, lower_bound: day.lower_bound, buckets: out,
    };
  }

  function normalizeHoursCost(body) {
    if (!obj(body)) return bad();
    if (!Number.isInteger(body.schema_version)) return bad();
    if (body.schema_version !== 1) return schema();
    if (!exactKeys(body, TOP_KEYS)) return bad();
    if (body.tz !== LISBON) return bad();
    if (!isoOk(body.as_of)) return bad();
    if (!exactKeys(body.prices, PRICE_KEYS)) return bad();
    var p = body.prices;
    if (!finGt0(p.energy_eur_per_kwh) || !finGe0(p.power_eur_per_day)) return bad();
    if (typeof p.source !== "string" || p.source.length < 1) return bad();
    if (typeof p.vat_included !== "boolean") return bad();
    if (typeof p.rounding !== "string" || p.rounding.length < 1) return bad();
    var today = normDay(body.today);
    if (!today) return bad();
    var yesterday = null;
    if (body.yesterday !== null) {
      yesterday = normDay(body.yesterday);
      if (!yesterday) return bad();
    }
    return {
      ok: true,
      schema_version: 1,
      tz: LISBON,
      as_of: body.as_of,
      prices: {
        energy_eur_per_kwh: p.energy_eur_per_kwh,
        power_eur_per_day: p.power_eur_per_day,
        source: p.source,
        vat_included: p.vat_included,
        rounding: p.rounding,
      },
      today: today,
      yesterday: yesterday,
    };
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) {
      return { ok: false, code: 0, error: E_UNREACH };
    }
    var reason = v.reason;
    var code = typeof v.code === "number" ? v.code : null;
    var kind = v.detailKind;
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset", error: TOKEN_UNSET };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized" || code === 401 || code === 403) {
      return { ok: false, code: 401, error: UNAUTH };
    }
    if (reason === "not_found" || code === 404) return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "waiting" && kind === "no_energy_wh") {
      return { ok: false, code: 503, error: WAIT_WH, isWaiting: true };
    }
    if (reason === "waiting" && kind === "no_energy_hours") {
      return { ok: false, code: 503, error: WAIT_HOURS, isWaiting: true };
    }
    if (reason === "waiting") return { ok: false, code: 503, error: WAIT_WH, isWaiting: true };
    if (reason === "stale" || code === 504) return { ok: false, code: 504, error: STALE, isStale: true };
    if (reason === "http_error") {
      var n = fin(code) && Number.isInteger(code) ? code : 0;
      return { ok: false, code: n, error: "hours cost unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && code === 200) return normalizeHoursCost(v.body);
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function createHoursCostState() {
    return { data: null, error: null, code: null, seen: false, kept: false, yesterdayOpen: false };
  }

  function isWaitingText(err) {
    return err === WAIT_WH || err === WAIT_HOURS;
  }

  function stepHoursCost(prev, input) {
    var p = prev || createHoursCostState();
    if (!input || input.ok !== true) {
      var code = input && fin(input.code) ? input.code : 0;
      var err = input && typeof input.error === "string" ? input.error : E_UNREACH;
      if (code === 401) err = UNAUTH;
      if (input && input.kind === "token_unset") err = TOKEN_UNSET;
      if (input && input.isWaiting) err = input.error;
      if (input && input.isStale) err = STALE;
      return {
        data: p.data, error: err, code: code, seen: true, kept: !!p.data, yesterdayOpen: !!p.yesterdayOpen,
      };
    }
    return {
      data: input, error: null, code: 200, seen: true, kept: false, yesterdayOpen: !!p.yesterdayOpen,
    };
  }

  function dayRows(day) {
    var rows = [], i, b;
    for (i = 0; i < day.buckets.length; i++) {
      b = day.buckets[i];
      rows.push({
        start: b.start,
        label: hourLabel(b.start, day.buckets),
        eur: formatEur(b.energy_eur),
        unpriced: b.energy_eur === null,
        in_progress: b.in_progress,
        partial: b.partial,
      });
    }
    return rows;
  }

  function daySummary(prefix, day) {
    var bits = [prefix + " " + day.day, formatEur(day.energy_eur)];
    if (day.lower_bound === true) bits.push(LOWER);
    bits.push(day.hours_priced + "/" + day.buckets.length + "h priced");
    return bits.join(SEP);
  }

  function buildHoursCostCard(state) {
    var s = state || createHoursCostState();
    var d = s.data;
    var base = {
      title: TITLE, note: null, todaySummary: null, todayRows: [], yesterdaySummary: null,
      yesterdayRows: [], yesterdayOpen: !!s.yesterdayOpen, yesterdayMissing: false,
      error: null, kept: false, dim: false, loading: false, waiting: false, stale: false,
      stateKey: "loading", aria: TITLE, badges: [],
    };
    if (!d) {
      if (!s.seen) {
        base.loading = true;
        base.message = LOADING;
        base.stateKey = "loading";
        base.aria = TITLE + SEP + LOADING;
        return base;
      }
      base.error = s.error || E_UNREACH;
      base.message = base.error;
      base.waiting = isWaitingText(base.error);
      base.stale = base.error === STALE;
      base.stateKey = base.waiting ? "waiting" : base.stale ? "stale" : "error";
      base.aria = TITLE + SEP + base.error;
      return base;
    }
    var note = String(d.prices.energy_eur_per_kwh) + " \u20ac/kWh ex-VAT" + SEP + STANDING;
    var badges = [];
    if (d.today.lower_bound === true) badges.push({ id: "lower_bound", text: LOWER });
    if (s.kept) badges.push({ id: "kept", text: KEPT });
    var error = s.error || null;
    var waiting = isWaitingText(error);
    var stale = error === STALE;
    var stateKey = error ? (s.kept ? "kept" : waiting ? "waiting" : stale ? "stale" : "error") : "ok";
    var ySummary = d.yesterday === null ? YDAY_NONE : daySummary("Yesterday", d.yesterday);
    var yRows = d.yesterday === null ? [] : dayRows(d.yesterday);
    return {
      title: TITLE,
      note: note,
      todaySummary: daySummary("Today", d.today),
      todayRows: dayRows(d.today),
      yesterdaySummary: ySummary,
      yesterdayRows: yRows,
      yesterdayOpen: !!s.yesterdayOpen,
      yesterdayMissing: d.yesterday === null,
      error: error,
      kept: !!s.kept,
      dim: !!error,
      loading: false,
      waiting: waiting,
      stale: stale,
      stateKey: stateKey,
      badges: badges,
      message: null,
      aria: TITLE + SEP + daySummary("Today", d.today) + (error ? SEP + error : ""),
    };
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function appendRows(doc, wrap, rows, dim) {
    var i, r, row;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      row = el(doc, "div", "hc-row" + (dim ? " hc-dim" : "") + (r.unpriced ? " hc-unpriced" : ""));
      row.setAttribute("data-start", r.start);
      row.appendChild(el(doc, "span", "hc-hm", r.label));
      row.appendChild(el(doc, "span", "hc-eur", r.eur));
      wrap.appendChild(row);
    }
  }

  function renderHoursCostCard(host, card) {
    if (!host || !card) return false;
    var doc = host.ownerDocument || global.document;
    if (!doc || typeof doc.createElement !== "function") return false;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-hours-cost", "1");
    var body = host.querySelector("[role='group']") || host.querySelector(".hc-body");
    if (!body) {
      body = el(doc, "div", "hc-body");
      body.setAttribute("role", "group");
      host.appendChild(body);
    }
    body.setAttribute("aria-label", card.aria || TITLE);
    if (typeof body.replaceChildren === "function") body.replaceChildren();
    else while (body.firstChild) body.removeChild(body.firstChild);
    if (card.note) body.appendChild(el(doc, "p", "hc-note", card.note));
    if (card.error) {
      var tone = card.waiting ? "hc-wait" : card.stale ? "hc-stale" : "hc-err";
      body.appendChild(el(doc, "p", "hc-banner " + tone, card.error));
    }
    if (card.badges && card.badges.length) {
      var badges = el(doc, "div", "hc-badges");
      var i;
      for (i = 0; i < card.badges.length; i++) {
        badges.appendChild(el(doc, "span", "hc-badge", card.badges[i].text));
      }
      body.appendChild(badges);
    }
    if (card.todaySummary) {
      body.appendChild(el(doc, "p", "hc-summary" + (card.dim ? " hc-dim" : ""), card.todaySummary));
      var tw = el(doc, "div", "hc-rows" + (card.dim ? " hc-dim" : ""));
      appendRows(doc, tw, card.todayRows, card.dim);
      body.appendChild(tw);
    }
    if (card.yesterdayMissing) {
      body.appendChild(el(doc, "p", "hc-muted", YDAY_NONE));
    } else if (card.yesterdaySummary) {
      body.appendChild(el(doc, "p", "hc-summary" + (card.dim ? " hc-dim" : ""), card.yesterdaySummary));
      var btn = el(doc, "button", "hc-toggle", card.yesterdayOpen ? "Hide hours" : "Show hours");
      btn.setAttribute("type", "button");
      btn.setAttribute("data-hours-cost-toggle", "yesterday");
      btn.setAttribute("aria-expanded", card.yesterdayOpen ? "true" : "false");
      body.appendChild(btn);
      if (card.yesterdayOpen) {
        var yw = el(doc, "div", "hc-rows hc-yday" + (card.dim ? " hc-dim" : ""));
        appendRows(doc, yw, card.yesterdayRows, card.dim);
        body.appendChild(yw);
      }
    }
    if (card.loading) body.appendChild(el(doc, "p", "hc-msg hc-grey", LOADING));
    return true;
  }

  function createHoursCostController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createHoursCostState();
    var timer;
    var gen = 0;
    var inflight = false;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    function emit() { opts.onCard(buildHoursCostCard(state), state); }

    async function issue() {
      if (stopped || hidden() || inflight) return;
      inflight = true;
      var id = ++gen;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = fromInvoke(null); }
      if (id !== gen || stopped) return;
      inflight = false;
      state = stepHoursCost(state, input);
      emit();
    }

    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await issue();
        schedule();
      }, HOURS_COST_POLL_MS);
    };
    var kick = async function () { clearT(timer); await issue(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };

    function bump() {
      gen += 1;
      inflight = false;
    }

    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; gen += 1; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      refresh: function () { bump(); return kick(); },
      toggleYesterday: function () {
        state = {
          data: state.data, error: state.error, code: state.code, seen: state.seen,
          kept: state.kept, yesterdayOpen: !state.yesterdayOpen,
        };
        emit();
      },
      getState: function () { return state; },
      get gen() { return gen; },
    };
  }

  global.HoursCost = {
    HOURS_COST_POLL_MS: HOURS_COST_POLL_MS,
    TITLE: TITLE,
    TOP_KEYS: TOP_KEYS,
    PRICE_KEYS: PRICE_KEYS,
    DAY_KEYS: DAY_KEYS,
    BUCKET_KEYS: BUCKET_KEYS,
    WAIT_WH: WAIT_WH,
    WAIT_HOURS: WAIT_HOURS,
    STALE: STALE,
    UNAUTH: UNAUTH,
    TOKEN_UNSET: TOKEN_UNSET,
    DASH: DASH,
    exactKeys: exactKeys,
    normalizeHoursCost: normalizeHoursCost,
    fromInvoke: fromInvoke,
    formatEur: formatEur,
    hourLabel: hourLabel,
    createHoursCostState: createHoursCostState,
    stepHoursCost: stepHoursCost,
    buildHoursCostCard: buildHoursCostCard,
    renderHoursCostCard: renderHoursCostCard,
    createHoursCostController: createHoursCostController,
  };
})(typeof window !== "undefined" ? window : globalThis);
