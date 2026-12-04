/**
 * v1.88 - read-only energy cost by month card (window.MonthsCost), Mystique group, after the monthly kWh card and
 * before the midnight readings card. Display only: no button, no write, no MQTT. The months/cost read (months=12, a
 * Rust constant) runs in Rust (fetch_months_cost); the token never reaches the webview. Rust returns only
 * {code, body, reason}: the consumed keys, the two canonical unknown-row reasons or null, a closed reason set, never
 * an API error string, a path, an env value or a token.
 *
 * The model and the 300 s controller are a port of magneto-web lib/months-cost.mjs
 * @ 77100494ddbe0b3641000a3a1d695cdfa49f9c59 (v1.87, lines 10-435), minus mapMonthsCostHttp, pickMonthsCost and
 * catchMonthsCost. Those jobs are Rust's (status map, 503 detail match, consumed keys, canonical reason) and
 * fromInvoke's (reason to the input stepMonthsCost reads). monthHeading and asOfClock are copies of web
 * lib/energy-months.mjs (same text; check MC16 pins the whole card against the web golden). The local clock label is
 * " (this computer)" where the web says " (this browser)"; everything else is the web text.
 */
(function (global) {
  "use strict";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";

  var MONTHS_COST_POLL_MS = 300000;
  var KEEP_FAILS = 2;
  var MONTHS = 12;
  var RECENT_N = 3;
  var STALE_MS = 900000;
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#fbbf24";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var OPACITY_STALE = 0.6;
  var SEP = " \u00b7 ";
  var EM = "\u2014";
  var NBSP = "\u00a0";
  var LOCAL = " (this computer)";
  var API_TZ = " (API time)";
  var TITLE = "Energy cost by month \u00b7 read-only";
  var CAPTION = "Each month's kWh priced by the API (energy + daily power), no VAT. A month the API cannot price shows a dash, never 0.";
  var TOOLTIP = "Euros per calendar month from the API's priced monthly energy (read-only). Pending and unknown months are not priced. Information only, not a bill.";
  var LOADING = "loading\u2026";
  var E_OLD_API = "months cost needs magneto-api 0.121.0";
  var E_BAD = "months cost unavailable (bad payload)";
  var E_SCHEMA = "months cost: unsupported schema";
  var E_TIMEOUT = "months cost timeout";
  var E_UNREACH = "months cost unreachable";
  var E_WAIT = "no energy snapshots yet (FastAPI 503)";
  var E_TZ = "months cost unavailable (API timezone, HTTP 503)";
  var LABEL = "months cost";
  var STALE_PILL = "stale";
  var HTTP_RE = /^months cost unavailable \(HTTP ([1-5]\d\d)\)$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var YM_RE = /^\d{4}-\d{2}$/;
  var AS_OF_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var STATUSES = ["ok", "partial", "in_progress", "pending", "unknown"];
  var R_MISSING = "missing snapshot";
  var R_DECREASED = "counter decreased";
  var BODY_KEYS = ["schema_version", "as_of", "today", "months_requested", "prices", "snapshots", "months", "totals"];
  var ROW_KEYS = ["month", "start_day", "end_day", "days_in_month", "days_covered", "status", "reason", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
  var TOTAL_KEYS = ["months_ok", "months_partial", "months_in_progress", "months_pending", "months_unknown", "months_priced", "months_unpriced",
    "kwh", "energy_eur", "power_eur", "total_eur"];
  var EUR_KEYS = ["energy_eur", "power_eur", "total_eur"];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function intIn(v, lo, hi) { return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi; }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymdOk(s) {
    if (typeof s !== "string" || !YMD_RE.test(s)) return false;
    var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function daysIn(ym) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function shiftYm(ym, delta) {
    var idx = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + delta;
    var y = Math.floor(idx / 12);
    return (y < 1000 ? "0" : "") + y + "-" + pad(idx - y * 12 + 1);
  }
  /** "Oct 2026" from YYYY-MM (web lib/energy-months.mjs monthHeading). */
  function monthHeading(ym) {
    if (typeof ym !== "string" || !YM_RE.test(ym)) return null;
    var n = Number(ym.slice(5, 7));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    return MONTH_NAMES[n - 1] + " " + ym.slice(0, 4);
  }
  /** "12:00" from the API's as_of (web lib/energy-months.mjs asOfClock). */
  function asOfClock(asOf) {
    if (typeof asOf !== "string" || !AS_OF_RE.test(asOf)) return null;
    return asOf.slice(11, 16);
  }
  /** EUR value with at most 2 decimals -> integer cents, else null (a 3-decimal or non-finite value is a bad payload). */
  function cents(v) {
    if (!fin(v) || v < 0) return null;
    var c = Math.round(v * 100);
    return Math.abs(v * 100 - c) < 1e-6 ? c : null;
  }

  /** pt-PT euros from integer cents, the same text Intl.NumberFormat("pt-PT", EUR) gives (decimal comma, NBSP before the sign,
   * NBSP grouping only from 5 integer digits): 5646 -> "56,46 €", 123450 -> "1234,50 €", 1234567 -> "12 345,67 €". */
  function fmtEurCents(c) {
    var neg = c < 0;
    var a = Math.abs(c);
    var ip = String(Math.floor(a / 100));
    var fp = pad(a % 100);
    if (ip.length >= 5) {
      var out = "";
      while (ip.length > 3) { out = NBSP + ip.slice(-3) + out; ip = ip.slice(0, -3); }
      ip = ip + out;
    }
    return (neg ? "-" : "") + ip + "," + fp + NBSP + "\u20ac";
  }
  function fmtEur(v) { var c = cents(v); return c === null ? EM : fmtEurCents(c); }
  /** Tariff with 4 decimals and a comma: 0.1638 -> "0,1638". */
  function fmtRate(v) {
    if (!fin(v) || v <= 0) return EM;
    var t = Math.round(v * 10000);
    return Math.floor(t / 10000) + "," + String(10000 + (t % 10000)).slice(1);
  }
  function fmtKwh1(v) { return fin(v) ? v.toFixed(1) : EM; }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }

  /** The only two reason texts the API sends. An exact === compare: no object lookup, so "constructor", "__proto__"
   * or "toString" can never map to text. Anything else is null. */
  function canonReason(status, reason) {
    if (status !== "unknown") return null;
    return reason === R_MISSING ? R_MISSING : reason === R_DECREASED ? R_DECREASED : null;
  }

  function normRow(r, ym) {
    if (!obj(r)) return null;
    for (var j = 0; j < ROW_KEYS.length; j++) if (!(ROW_KEYS[j] in r)) return null;
    if (r.month !== ym || r.start_day !== ym + "-01") return null;
    var dim = daysIn(ym);
    if (r.days_in_month !== dim || r.end_day !== ym + "-" + pad(dim) || !ymdOk(r.end_day)) return null;
    if (STATUSES.indexOf(r.status) < 0) return null;
    var e = [];
    for (var k = 0; k < EUR_KEYS.length; k++) e.push(r[EUR_KEYS[k]]);
    var allNull = e[0] === null && e[1] === null && e[2] === null;
    var reason = null;
    if (r.status === "pending" || r.status === "unknown") {
      if (r.wh !== null || r.kwh !== null || r.days_covered !== null || !allNull) return null;
      if (r.reason !== null && typeof r.reason !== "string") return null;
      reason = canonReason(r.status, r.reason);
      return { month: ym, status: r.status, reason: reason, daysCovered: null, daysInMonth: dim, kwh: null, energyC: null, powerC: null, totalC: null };
    }
    if (r.reason !== null) return null;
    if (!intIn(r.wh, 0, 9007199254740991) || !fin(r.kwh) || r.kwh < 0) return null;
    if (Math.abs(r.kwh * 10 - Math.round(r.kwh * 10)) > 1e-6 || Math.round(r.kwh * 10) !== Math.round(r.wh / 100)) return null;
    if (!intIn(r.days_covered, 0, dim)) return null;
    if ((r.status === "ok" || r.status === "partial") && r.days_covered !== dim) return null;
    if (r.days_covered === 0) {
      if (!allNull) return null;
      return { month: ym, status: r.status, reason: null, daysCovered: 0, daysInMonth: dim, kwh: r.kwh, energyC: null, powerC: null, totalC: null };
    }
    var ec = cents(e[0]), pc = cents(e[1]), tc = cents(e[2]);
    if (ec === null || pc === null || tc === null || ec + pc !== tc) return null;
    return { month: ym, status: r.status, reason: null, daysCovered: r.days_covered, daysInMonth: dim, kwh: r.kwh, energyC: ec, powerC: pc, totalC: tc };
  }

  /** API or picked body -> {ok:true, view} or {ok:false, code:200, error}. A missing key, a wrong kind, a gap in the months,
   * an EUR that is set where the API cannot price (or null where it can), or totals that do not add up -> E_BAD
   * (schema_version other than 1 -> E_SCHEMA). Extra keys are ignored. */
  function normalizeMonthsCost(body) {
    if (!obj(body)) return bad();
    for (var i = 0; i < BODY_KEYS.length; i++) if (!(BODY_KEYS[i] in body)) return bad();
    if (body.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    if (!ymdOk(body.today) || asOfClock(body.as_of) === null) return bad();
    if (body.months_requested !== MONTHS) return bad();
    var pr = body.prices;
    if (!obj(pr) || !fin(pr.energy_eur_per_kwh) || pr.energy_eur_per_kwh <= 0 || !fin(pr.power_eur_per_day) || pr.power_eur_per_day <= 0) return bad();
    if (pr.vat_included !== false) return bad();
    var sn = body.snapshots;
    if (!obj(sn) || !intIn(sn.count, 1, 9007199254740991) || !ymdOk(sn.first_day) || !ymdOk(sn.last_day)) return bad();
    if (sn.first_day > sn.last_day || sn.last_day > body.today) return bad();
    if (!Array.isArray(body.months) || body.months.length !== MONTHS) return bad();
    var thisYm = body.today.slice(0, 7);
    var rows = [];
    var counts = { ok: 0, partial: 0, in_progress: 0, pending: 0, unknown: 0 };
    var priced = 0, sumT = 0, sumE = 0, sumP = 0, sumK = 0;
    for (var k = 0; k < MONTHS; k++) {
      var ym = shiftYm(thisYm, k - (MONTHS - 1));
      if (!YM_RE.test(ym)) return bad();
      var row = normRow(body.months[k], ym);
      if (!row) return bad();
      if (row.status === "in_progress" && ym !== thisYm) return bad();
      counts[row.status] += 1;
      if (row.totalC !== null) { priced += 1; sumT += row.totalC; sumE += row.energyC; sumP += row.powerC; sumK += Math.round(row.kwh * 10); }
      rows.push(row);
    }
    var t = body.totals;
    if (!obj(t)) return bad();
    for (var q = 0; q < TOTAL_KEYS.length; q++) if (!(TOTAL_KEYS[q] in t)) return bad();
    if (t.months_ok !== counts.ok || t.months_partial !== counts.partial || t.months_in_progress !== counts.in_progress) return bad();
    if (t.months_pending !== counts.pending || t.months_unknown !== counts.unknown) return bad();
    if (t.months_priced !== priced || t.months_unpriced !== MONTHS - priced) return bad();
    var totals;
    if (priced === 0) {
      if (t.kwh !== null || t.energy_eur !== null || t.power_eur !== null || t.total_eur !== null) return bad();
      totals = { priced: 0, unpriced: MONTHS, kwh: null, energyC: null, powerC: null, totalC: null };
    } else {
      if (!fin(t.kwh) || t.kwh < 0 || Math.abs(t.kwh * 10 - Math.round(t.kwh * 10)) > 1e-6 || Math.round(t.kwh * 10) !== sumK || cents(t.total_eur) !== sumT || cents(t.energy_eur) !== sumE || cents(t.power_eur) !== sumP) return bad();
      totals = { priced: priced, unpriced: MONTHS - priced, kwh: t.kwh, energyC: sumE, powerC: sumP, totalC: sumT };
    }
    return {
      ok: true,
      view: {
        today: body.today, asOf: body.as_of, requested: MONTHS,
        prices: { kwh: pr.energy_eur_per_kwh, day: pr.power_eur_per_day },
        snapshots: { count: sn.count, first: sn.first_day, last: sn.last_day },
        rows: rows, counts: counts, totals: totals,
      },
    };
  }

  /** Error texts the card may show: fixed strings only (an invoke value can never inject text). */
  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH || e === E_WAIT || e === E_TZ || e === TOKEN_UNSET) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }

  /** Transport trouble keeps the last good table (greyed, stale pill) for KEEP_FAILS polls: timeout, unreachable, 502/503/504
   * other than the two fixed 503 answers. Everything else drops it (the data would be wrong or gone). */
  function keepable(input, err) {
    if (!input) return true;
    if (input.kind === "token_unset") return false;
    var code = fin(input.code) ? input.code : 0;
    if (code === 401) return false;
    if (err === E_TIMEOUT || err === E_UNREACH) return true;
    var m = HTTP_RE.exec(err);
    if (!m) return false;
    var n = Number(m[1]);
    return n === 502 || n === 503 || n === 504;
  }

  function createMonthsCostState() {
    return { data: null, error: null, code: null, fails: 0, seen: false, acceptedMono: null, acceptedWall: null, everGood: false };
  }

  function clockOf(now) {
    if (now && fin(now.mono) && fin(now.wall)) return { mono: now.mono, wall: now.wall };
    var mono = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    return { mono: mono, wall: Date.now() };
  }

  /** input: {ok:true, body} or {ok:false, code, error?} or {ok:false, code:0, kind:"token_unset"} or null.
   * 401 drops last good at once. Bad payload, schema, 404, 500, the 503 waiting / timezone answers and a missing token
   * do not keep. Timeout, unreachable and 502/503/504 keep for KEEP_FAILS polls and drop at the next. */
  function stepMonthsCost(prev, input, now) {
    var p = prev || createMonthsCostState();
    var clock = clockOf(now);
    if (input && input.ok === true) input = normalizeMonthsCost(input.body);
    if (input && input.ok === true) {
      return { data: input.view, error: null, code: 200, fails: 0, seen: true, acceptedMono: clock.mono, acceptedWall: clock.wall, everGood: true };
    }
    var code = input && fin(input.code) ? input.code : 0;
    var err = safeError(input);
    if (code === 401) {
      return { data: null, error: UNAUTH, code: 401, fails: KEEP_FAILS + 1, seen: true, acceptedMono: null, acceptedWall: null, everGood: false };
    }
    if (!keepable(input, err)) {
      return { data: null, error: err, code: code, fails: KEEP_FAILS + 1, seen: true, acceptedMono: null, acceptedWall: p.acceptedWall, everGood: p.everGood };
    }
    var fails = p.fails + 1;
    var drop = fails > KEEP_FAILS || !p.data;
    return {
      data: drop ? null : p.data, error: err, code: code, fails: fails, seen: true,
      acceptedMono: drop ? null : p.acceptedMono, acceptedWall: p.acceptedWall, everGood: p.everGood,
    };
  }

  function fmtHmsMs(ms) {
    var d = new Date(ms);
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function toneColor(tone) { return tone === "green" ? C_GREEN : tone === "amber" ? C_AMBER : C_GREY; }

  var UNPRICED_PENDING = "pending \u00b7 waiting for a midnight snapshot";
  var UNPRICED_UNKNOWN = "unknown \u00b7 not priced";

  /** One display row from a validated row. All text is built here from validated numbers, the month text and fixed strings. */
  function buildRow(r, thisYm) {
    var head = (monthHeading(r.month) || r.month) + (r.month === thisYm ? SEP + "this month" : "");
    if (r.totalC === null) {
      var note;
      if (r.status === "pending") note = UNPRICED_PENDING;
      else if (r.status === "unknown") note = r.reason ? "unknown \u00b7 " + r.reason : UNPRICED_UNKNOWN;
      else note = "in progress \u00b7 no full day yet";
      return { key: r.month, label: head, value: EM, note: note, muted: true, status: r.status, title: r.month + SEP + note, aria: head + ", not priced, " + note };
    }
    var bits = [fmtKwh1(r.kwh) + " kWh", r.daysCovered + " d"];
    if (r.status === "partial") bits.push("late snapshot");
    if (r.status === "in_progress") bits.push("so far");
    var note2 = bits.join(SEP);
    var total = fmtEurCents(r.totalC);
    var split = "energy " + fmtEurCents(r.energyC) + " + power " + fmtEurCents(r.powerC);
    return {
      key: r.month, label: head, value: total, note: note2, muted: false, status: r.status,
      title: r.month + SEP + split + SEP + note2, aria: head + ", " + total + ", " + split + ", " + note2,
    };
  }

  function blank(stateKey, message, extra) {
    var e = extra || {};
    return {
      title: TITLE, stateKey: stateKey, greyed: false, tone: "grey", pill: null, recent: [], older: [], olderLabel: null,
      message: message, total: null, footer: null, prices: null, kept: null, lastGood: e.lastGood || null, caption: CAPTION, tooltip: TOOLTIP,
      aria: TITLE + ": " + (e.aria || message),
    };
  }

  function ageSec(s, nowMono) {
    if (fin(s.acceptedMono) && fin(nowMono)) return Math.max(0, Math.round((nowMono - s.acceptedMono) / 1000));
    return 0;
  }

  function unpricedBits(c) {
    var b = [];
    if (c.pending) b.push(c.pending + " pending");
    if (c.unknown) b.push(c.unknown + " unknown");
    return b;
  }

  /** state -> card model. nowMono is the webview monotonic clock (performance.now): it drives the stale badge and kept age.
   * Rows are newest first (this month on top); the API sends them oldest first. Progressive disclosure: RECENT_N rows show,
   * the other MONTHS - RECENT_N sit in one native <details>. */
  function buildMonthsCostCard(state, nowMono) {
    var s = state || createMonthsCostState();
    var d = s.data;
    if (!s.seen) return blank("loading", LOADING, { aria: "loading" });
    if (!d) {
      var err = s.error || E_UNREACH;
      if (err === UNAUTH || s.code === 401) return blank("unauth", UNAUTH, { aria: UNAUTH });
      if (err === E_WAIT) return blank("waiting", E_WAIT, { aria: E_WAIT });
      var lastGood = s.everGood && fin(s.acceptedWall) ? "last good " + fmtHmsMs(s.acceptedWall) + LOCAL : null;
      return blank("error", err, { lastGood: lastGood, aria: err + (lastGood ? SEP + lastGood : "") });
    }
    var kept = !!s.error;
    var age = ageSec(s, nowMono);
    var old = !kept && fin(nowMono) && fin(s.acceptedMono) && nowMono - s.acceptedMono > STALE_MS;
    var thisYm = d.today.slice(0, 7);
    var rows = [];
    for (var i = d.rows.length - 1; i >= 0; i--) rows.push(buildRow(d.rows[i], thisYm));
    var empty = d.totals.priced === 0;
    var un = unpricedBits(d.counts);
    var pill = kept || old ? STALE_PILL : d.totals.priced + " of " + d.requested + " priced";
    var total = empty ? null : "Total " + fmtEurCents(d.totals.totalC) + SEP + d.totals.priced + (d.totals.priced === 1 ? " priced month" : " priced months") + SEP + fmtKwh1(d.totals.kwh) + " kWh";
    var clock = asOfClock(d.asOf);
    var footer = (un.length ? un.join(SEP) + " (not in the total)" + SEP : "") + (clock === null ? "as of " + EM : "as of " + clock + API_TZ);
    var prices = fmtRate(d.prices.kwh) + NBSP + "\u20ac/kWh + " + fmtRate(d.prices.day) + NBSP + "\u20ac/day" + SEP + "no VAT";
    var keptLine = null;
    if (kept) keptLine = (s.error || E_UNREACH) + SEP + "last good " + (fin(s.acceptedWall) ? fmtHmsMs(s.acceptedWall) + LOCAL : "none") + SEP + age + " s ago";
    else if (old) keptLine = "not refreshed for " + age + " s" + SEP + "last good " + (fin(s.acceptedWall) ? fmtHmsMs(s.acceptedWall) + LOCAL : "none");
    var message = null;
    if (empty) {
      var parts = un.slice();
      if (d.counts.in_progress) parts.push(d.counts.in_progress + " in progress");
      message = "No month can be priced yet (" + parts.join(", ") + "). The total stays blank, not 0.";
    }
    var recent = empty ? [] : rows.slice(0, RECENT_N);
    var older = empty ? [] : rows.slice(RECENT_N);
    var ariaBits = [pill, empty ? message : total, "newest " + rows[0].aria, footer, prices];
    if (keptLine) ariaBits.push(keptLine);
    return {
      title: TITLE, stateKey: kept ? "kept" : old ? "stale" : empty ? "empty" : "ok", greyed: kept || old,
      tone: kept || old ? "amber" : empty ? "grey" : "green", pill: pill,
      recent: recent, older: older, olderLabel: older.length > 0 ? "Earlier " + older.length + " months" : null,
      message: message, total: total, footer: footer, prices: prices, kept: keptLine, lastGood: null,
      caption: CAPTION, tooltip: TOOLTIP, aria: TITLE + ": " + ariaBits.join(SEP),
    };
  }

  /** Own setTimeout chain (never the 12 s tick): fetch at start, then every MONTHS_COST_POLL_MS; paused while hidden;
   * on visible the card is rebuilt at once (the stale badge shows while the refetch is in flight), then one fetch;
   * out-of-order replies dropped. */
  function createMonthsCostController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || clockOf;
    var state = createMonthsCostState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = null; }
      if (id !== seq || stopped) return;
      var now = nowFn();
      state = stepMonthsCost(state, input, now);
      opts.onCard(buildMonthsCostCard(state, now.mono), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, MONTHS_COST_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () {
      clearT(timer);
      if (hidden() || stopped) return;
      if (state.seen) opts.onCard(buildMonthsCostCard(state, nowFn().mono), state);
      void kick();
    };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  /**
   * Rust {code, body, reason}, or null when invoke rejected, -> the value stepMonthsCost reads (the web proxy's
   * result shapes, magneto-web lib/magneto.ts fetchMonthsCost). Reason-first. Success is only reason === null with a
   * 200 object body. Any other reason, including a missing one, stays null (unreachable, keepable).
   */
  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
    var reason = v.reason;
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset" };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized") return { ok: false, code: 401 };
    if (reason === "not_found") return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "wait") return { ok: false, code: 503, error: E_WAIT };
    if (reason === "tz") return { ok: false, code: 503, error: E_TZ };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) && v.code >= 100 && v.code <= 599 ? v.code : 0;
      if (n === 0) return null;
      return { ok: false, code: n, error: "months cost unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return null;
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  function rowEl(doc, r) {
    var li = el(doc, "li", r.muted ? "mc-row mc-muted" : "mc-row mc-num");
    li.setAttribute("data-status", r.status);
    li.setAttribute("title", r.title);
    li.setAttribute("aria-label", r.aria);
    li.appendChild(el(doc, "span", "mc-label", r.label));
    li.appendChild(el(doc, "span", "mc-value", r.value));
    if (r.note) li.appendChild(el(doc, "span", "mc-note", r.note));
    return li;
  }

  function listEl(doc, rows, label) {
    var ul = el(doc, "ul", "mc-list");
    ul.setAttribute("aria-label", label);
    for (var i = 0; i < rows.length; i++) ul.appendChild(rowEl(doc, rows[i]));
    return ul;
  }

  /** Draw into #months-cost. Text nodes only (createElement + textContent; no HTML string). An identical card writes
   * nothing. The one <details> only folds the older rows (all rows stay in the DOM), as on the web card.
   * v1.88 r2 (M-1): the text rebuild makes a new <details>, so its open state is carried from the node of the previous
   * render (host._mcDet). On the web React keeps the one node, so the fold stays open across polls, ok -> kept and
   * ok -> stale; it closes only when the rows go away (error or empty), as there.
   * v1.88 N-73: the rebuild also removes the focused <summary> (keyboard focus fell back to <body>). The focus is read
   * before the rebuild (host._mcSum) and given to the new <summary>, without scrolling. */
  function renderMonthsCostCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._mcKey === key) return false;
    host._mcKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    host.setAttribute("data-tone", card.tone || "");
    host.setAttribute("title", card.tooltip || TOOLTIP);
    var h2 = host.querySelector("#months-cost-title");
    if (h2) h2.textContent = card.title;
    var pill = host.querySelector(".mc-pill");
    if (pill) {
      pill.textContent = card.pill || "";
      pill.hidden = !card.pill;
      pill.className = "mc-pill " + (card.tone === "green" ? "mc-green" : card.tone === "amber" ? "mc-amber" : "mc-grey");
    }
    var cap = host.querySelector(".mc-caption");
    if (cap) cap.textContent = card.caption;
    var body = host.querySelector(".mc-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var wasOpen = !!(host._mcDet && host._mcDet.open === true);
    var hadFocus = !!(host._mcSum && doc && doc.activeElement === host._mcSum);
    host._mcDet = null;
    host._mcSum = null;
    var kids = [];
    if (card.recent.length > 0) {
      var data = el(doc, "div", card.greyed ? "mc-data mc-dim" : "mc-data");
      data.appendChild(listEl(doc, card.recent, "Energy cost by month, newest first"));
      if (card.older.length > 0) {
        var det = el(doc, "details", "mc-older");
        var sum = el(doc, "summary", "mc-sum", card.olderLabel);
        det.appendChild(sum);
        host._mcSum = sum;
        det.appendChild(listEl(doc, card.older, "Earlier months, newest first"));
        data.appendChild(det);
        if (wasOpen) det.open = true;
        host._mcDet = det;
      }
      kids.push(data);
    }
    if (card.message) {
      var isBad = card.stateKey === "error" || card.stateKey === "unauth";
      kids.push(el(doc, "p", card.stateKey === "loading" ? "mc-msg mc-loading" : (isBad ? "mc-msg mc-err" : "mc-msg"), card.message));
    }
    if (card.total) kids.push(el(doc, "p", "mc-total", card.total));
    if (card.lastGood) kids.push(el(doc, "p", "mc-foot", card.lastGood));
    if (card.footer) kids.push(el(doc, "p", "mc-foot", card.footer));
    if (card.prices) kids.push(el(doc, "p", "mc-foot", card.prices));
    if (card.kept) kids.push(el(doc, "p", "mc-foot", card.kept));
    body.replaceChildren.apply(body, kids);
    if (hadFocus && host._mcSum && typeof host._mcSum.focus === "function") host._mcSum.focus({ preventScroll: true });
    return true;
  }

  global.MonthsCost = {
    MONTHS_COST_POLL_MS: MONTHS_COST_POLL_MS,
    KEEP_FAILS: KEEP_FAILS,
    MONTHS: MONTHS,
    RECENT_N: RECENT_N,
    STALE_MS: STALE_MS,
    C_GREEN: C_GREEN,
    C_AMBER: C_AMBER,
    C_NUM: C_NUM,
    C_MUTED: C_MUTED,
    C_GREY: C_GREY,
    OPACITY_STALE: OPACITY_STALE,
    TITLE: TITLE,
    CAPTION: CAPTION,
    TOOLTIP: TOOLTIP,
    LOADING: LOADING,
    UNAUTH: UNAUTH,
    TOKEN_UNSET: TOKEN_UNSET,
    E_OLD_API: E_OLD_API,
    E_BAD: E_BAD,
    E_SCHEMA: E_SCHEMA,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    E_WAIT: E_WAIT,
    E_TZ: E_TZ,
    LABEL: LABEL,
    STALE_PILL: STALE_PILL,
    LOCAL: LOCAL,
    monthHeading: monthHeading,
    asOfClock: asOfClock,
    fmtEurCents: fmtEurCents,
    fmtEur: fmtEur,
    fmtRate: fmtRate,
    normalizeMonthsCost: normalizeMonthsCost,
    safeError: safeError,
    keepable: keepable,
    createMonthsCostState: createMonthsCostState,
    stepMonthsCost: stepMonthsCost,
    buildMonthsCostCard: buildMonthsCostCard,
    toneColor: toneColor,
    createMonthsCostController: createMonthsCostController,
    fromInvoke: fromInvoke,
    renderMonthsCostCard: renderMonthsCostCard,
  };
})(typeof window !== "undefined" ? window : globalThis);
