/**
 * v1.100 - read-only weekly EUR cost card (window.WeeksCost), Mystique group, after Energy cost by month
 * and before midnight readings. Display only: no write, no MQTT. The weeks/cost read runs in Rust
 * (fetch_energy_weeks_cost); the token never reaches the webview. Rust returns only {code, body, reason}.
 *
 * Model port of magneto-web lib/weeks-cost.mjs @ 6d36a3ee (v1.99). Displayed EUR, kWh and day counts
 * are the API's own values. Validation may cross-check that priced rows add up; a mismatch is a bad
 * payload, never a number on screen. Own 300 s chain. Chip choice is not persisted.
 */
(function (global) {
  "use strict";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var POLL_MS = 300000;
  var KEEP_FAILS = 2;
  var STALE_MS = 900000;
  var WEEKS_DEFAULT = 8;
  var WEEKS_MAX = 57;
  var WEEK_CHOICES = [8, 13, 26, 57];
  var RECENT_N = 3;
  var HOST_ID = "weeks-cost";
  var LABEL = "weeks cost";
  var TITLE = "Energy cost by week \u00b7 read-only";
  var CAPTION = "Each ISO week's kWh priced by the API (energy + daily power), no VAT. A week the API cannot price shows a dash, never 0.";
  var TOOLTIP = "Euros per ISO week from the API's priced weekly energy (read-only). Pending and unknown weeks are not priced. Information only, not a bill.";
  var LOADING = "loading\u2026";
  var E_OLD_API = "weeks cost needs magneto-api 0.124.0";
  var E_BAD = "weeks cost unavailable (bad payload)";
  var E_SCHEMA = "weeks cost: unsupported schema";
  var E_TIMEOUT = "weeks cost timeout";
  var E_UNREACH = "weeks cost unreachable";
  var E_WAIT = "no energy snapshots yet (FastAPI 503)";
  var E_TZ = "weeks cost unavailable (API timezone, HTTP 503)";
  var STALE_PILL = "stale";
  var VACUOUS_NOTE = "no priced week yet \u00b7 waiting for Monday snapshots";
  var PENDING_NOTE = "pending \u00b7 waiting for Monday reading";
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#fbbf24";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var HTTP_RE = /^weeks cost unavailable \(HTTP ([1-5]\d\d)\)$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var WEEK_RE = /^(\d{4})-W(\d{2})$/;
  var STATUSES = ["ok", "partial", "in_progress", "pending", "unknown"];
  var R_MISSING = "missing snapshot";
  var R_DECREASED = "counter decreased";
  var BODY_KEYS = ["schema_version", "as_of", "today", "weeks_requested", "prices", "snapshots", "weeks", "totals"];
  var ROW_KEYS = ["week", "start_day", "end_day", "days_in_week", "days_covered", "status", "reason", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
  var TOTAL_KEYS = ["weeks_ok", "weeks_partial", "weeks_in_progress", "weeks_pending", "weeks_unknown", "weeks_priced", "weeks_unpriced",
    "kwh", "energy_eur", "power_eur", "total_eur"];
  var DAY_MS = 86400000;
  var SEP = " \u00b7 ";
  var EM = "\u2014";
  var EN = "\u2013";
  var NBSP = "\u00a0";
  var LISBON = " (Lisbon)";
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function intIn(v, lo, hi) { return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi; }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function choiceOk(n) { return WEEK_CHOICES.indexOf(n) >= 0; }
  function loadingText(n) { return "loading " + n + " weeks\u2026"; }

  function ymdOk(s) {
    if (typeof s !== "string" || !YMD_RE.test(s)) return false;
    var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
    var t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function dayNumber(ymd) {
    if (!ymdOk(ymd)) return null;
    return Math.round(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / DAY_MS);
  }
  function weekday(n) { return (new Date(n * DAY_MS).getUTCDay() + 6) % 7; }
  function isoWeekLabel(ymd) {
    var n = dayNumber(ymd);
    if (n == null) return null;
    var thursday = n - weekday(n) + 3;
    var isoYear = new Date(thursday * DAY_MS).getUTCFullYear();
    var jan4 = Math.round(Date.UTC(isoYear, 0, 4) / DAY_MS);
    var week1Monday = jan4 - weekday(jan4);
    var week = 1 + Math.floor((n - weekday(n) - week1Monday) / 7);
    var ys = String(isoYear);
    while (ys.length < 4) ys = "0" + ys;
    var ws = String(week);
    if (ws.length < 2) ws = "0" + ws;
    return ys + "-W" + ws;
  }
  function weekSpan(startYmd, endYmd) {
    var a = dayNumber(startYmd);
    var b = dayNumber(endYmd);
    if (a == null || b == null) return null;
    var sy = startYmd.slice(0, 4);
    var ey = endYmd.slice(0, 4);
    var sm = Number(startYmd.slice(5, 7));
    var em = Number(endYmd.slice(5, 7));
    var sd = Number(startYmd.slice(8, 10));
    var ed = Number(endYmd.slice(8, 10));
    if (sy !== ey) return sd + " " + MONTH_NAMES[sm - 1] + " " + sy + " " + EN + " " + ed + " " + MONTH_NAMES[em - 1] + " " + ey;
    if (sm !== em) return sd + " " + MONTH_NAMES[sm - 1] + " " + EN + " " + ed + " " + MONTH_NAMES[em - 1];
    return sd + EN + ed + " " + MONTH_NAMES[sm - 1];
  }
  function cents(v) {
    if (!fin(v) || v < 0) return null;
    var c = Math.round(v * 100);
    return Math.abs(v * 100 - c) < 1e-6 ? c : null;
  }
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
  function fmtRate(v) {
    if (!fin(v) || v <= 0) return EM;
    var t = Math.round(v * 10000);
    return Math.floor(t / 10000) + "," + String(10000 + (t % 10000)).slice(1);
  }
  function fmtKwh1(v) { return fin(v) ? v.toFixed(1) : EM; }
  function bad() { return { ok: false, code: 200, error: E_BAD }; }
  function canonReason(status, reason) {
    if (status !== "unknown") return null;
    return reason === R_MISSING ? R_MISSING : reason === R_DECREASED ? R_DECREASED : null;
  }
  function kwhTenth(v) {
    return fin(v) && v >= 0 && Math.abs(v * 10 - Math.round(v * 10)) <= 1e-6;
  }
  function asOfMs(asOf) {
    if (typeof asOf !== "string" || asOf.length < 19) return null;
    var ms = Date.parse(asOf);
    return Number.isFinite(ms) ? ms : null;
  }
  function lisbonHm(ms) {
    if (!fin(ms)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(new Date(ms));
    } catch (e) {
      return null;
    }
  }
  function lisbonHms(ms) {
    if (!fin(ms)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date(ms));
    } catch (e) {
      return null;
    }
  }

  function normRow(r) {
    if (!obj(r)) return null;
    for (var j = 0; j < ROW_KEYS.length; j++) if (!(ROW_KEYS[j] in r)) return null;
    var s = dayNumber(r.start_day);
    var e = dayNumber(r.end_day);
    if (s == null || e == null) return null;
    if (weekday(s) !== 0 || e - s !== 6) return null;
    if (typeof r.week !== "string" || r.week !== isoWeekLabel(r.start_day) || !WEEK_RE.test(r.week)) return null;
    if (r.days_in_week !== 7) return null;
    if (STATUSES.indexOf(r.status) < 0) return null;
    var allNull = r.energy_eur === null && r.power_eur === null && r.total_eur === null;
    if (r.status === "pending" || r.status === "unknown") {
      if (r.wh !== null || r.kwh !== null || r.days_covered !== null || !allNull) return null;
      if (r.status !== "unknown" && r.reason !== null) return null;
      if (r.reason !== null && typeof r.reason !== "string") return null;
      var reason = canonReason(r.status, r.reason);
      if (r.status === "unknown" && reason === null) return null;
      return {
        week: r.week, startDay: r.start_day, endDay: r.end_day, status: r.status, reason: reason,
        daysCovered: null, daysInWeek: 7, kwh: null, energyC: null, powerC: null, totalC: null,
      };
    }
    if (r.reason !== null) return null;
    if (!intIn(r.wh, 0, 9007199254740991) || !kwhTenth(r.kwh)) return null;
    if (Math.round(r.kwh * 10) !== Math.round(r.wh / 100)) return null;
    if (!intIn(r.days_covered, 0, 7)) return null;
    if ((r.status === "ok" || r.status === "partial") && r.days_covered !== 7) return null;
    if (r.status === "in_progress" && r.days_covered > 6) return null;
    if (r.days_covered === 0) {
      if (!allNull) return null;
      return {
        week: r.week, startDay: r.start_day, endDay: r.end_day, status: r.status, reason: null,
        daysCovered: 0, daysInWeek: 7, kwh: r.kwh, energyC: null, powerC: null, totalC: null,
      };
    }
    var ec = cents(r.energy_eur), pc = cents(r.power_eur), tc = cents(r.total_eur);
    if (ec === null || pc === null || tc === null || ec + pc !== tc) return null;
    return {
      week: r.week, startDay: r.start_day, endDay: r.end_day, status: r.status, reason: null,
      daysCovered: r.days_covered, daysInWeek: 7, kwh: r.kwh, energyC: ec, powerC: pc, totalC: tc,
    };
  }

  function normalizeWeeksCost(body, requested) {
    if (!obj(body)) return bad();
    for (var i = 0; i < BODY_KEYS.length; i++) if (!(BODY_KEYS[i] in body)) return bad();
    if (body.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    if (!intIn(requested, 1, WEEKS_MAX)) return bad();
    if (!ymdOk(body.today) || asOfMs(body.as_of) === null) return bad();
    if (body.weeks_requested !== requested) return bad();
    var pr = body.prices;
    if (!obj(pr) || !fin(pr.energy_eur_per_kwh) || pr.energy_eur_per_kwh <= 0 || !fin(pr.power_eur_per_day) || pr.power_eur_per_day <= 0) return bad();
    if (pr.vat_included !== false) return bad();
    var sn = body.snapshots;
    if (!obj(sn) || !intIn(sn.count, 1, 9007199254740991) || !ymdOk(sn.first_day) || !ymdOk(sn.last_day)) return bad();
    if (sn.first_day > sn.last_day || sn.last_day > body.today) return bad();
    if (!Array.isArray(body.weeks) || body.weeks.length !== requested) return bad();
    var todayN = dayNumber(body.today);
    var rows = [];
    var counts = { ok: 0, partial: 0, in_progress: 0, pending: 0, unknown: 0 };
    var priced = 0, sumT = 0, sumE = 0, sumP = 0, sumK = 0;
    var prev = null;
    for (var k = 0; k < requested; k++) {
      var row = normRow(body.weeks[k]);
      if (!row) return bad();
      var s = dayNumber(row.startDay);
      if (prev != null && s !== prev + 7) return bad();
      prev = s;
      var current = k === requested - 1;
      if (current && (row.status === "ok" || row.status === "partial")) return bad();
      if (!current && row.status === "in_progress") return bad();
      counts[row.status] += 1;
      if (row.totalC !== null) {
        priced += 1;
        sumT += row.totalC;
        sumE += row.energyC;
        sumP += row.powerC;
        sumK += Math.round(row.kwh * 10);
      }
      rows.push(row);
    }
    var last = rows[rows.length - 1];
    var ls = dayNumber(last.startDay);
    if (!(ls <= todayN && todayN <= ls + 6)) return bad();
    var t = body.totals;
    if (!obj(t)) return bad();
    for (var q = 0; q < TOTAL_KEYS.length; q++) if (!(TOTAL_KEYS[q] in t)) return bad();
    if (t.weeks_ok !== counts.ok || t.weeks_partial !== counts.partial || t.weeks_in_progress !== counts.in_progress) return bad();
    if (t.weeks_pending !== counts.pending || t.weeks_unknown !== counts.unknown) return bad();
    if (t.weeks_priced !== priced || t.weeks_unpriced !== requested - priced) return bad();
    var totals;
    if (priced === 0) {
      if (t.kwh !== null || t.energy_eur !== null || t.power_eur !== null || t.total_eur !== null) return bad();
      totals = { priced: 0, unpriced: requested, kwh: null, energyC: null, powerC: null, totalC: null };
    } else {
      if (!kwhTenth(t.kwh) || Math.round(t.kwh * 10) !== sumK) return bad();
      if (cents(t.total_eur) !== sumT || cents(t.energy_eur) !== sumE || cents(t.power_eur) !== sumP) return bad();
      totals = { priced: priced, unpriced: requested - priced, kwh: t.kwh, energyC: sumE, powerC: sumP, totalC: sumT };
    }
    return {
      ok: true,
      view: {
        today: body.today, asOf: body.as_of, asOfMs: asOfMs(body.as_of), requested: requested,
        prices: { kwh: pr.energy_eur_per_kwh, day: pr.power_eur_per_day },
        snapshots: { count: sn.count, first: sn.first_day, last: sn.last_day },
        rows: rows, counts: counts, totals: totals,
      },
    };
  }

  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH || e === E_WAIT || e === E_TZ || e === TOKEN_UNSET) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }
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
  function createWeeksCostState() {
    return { data: null, error: null, code: null, fails: 0, seen: false, acceptedMono: null, acceptedWall: null, everGood: false, requested: WEEKS_DEFAULT };
  }
  function clockOf(now) {
    if (now && fin(now.mono) && fin(now.wall)) return { mono: now.mono, wall: now.wall };
    var mono = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    return { mono: mono, wall: Date.now() };
  }
  function stepWeeksCost(prev, input, now, requested) {
    var p = prev || createWeeksCostState();
    var clock = clockOf(now);
    var asked = intIn(requested, 1, WEEKS_MAX) ? requested : p.requested;
    if (input && input.ok === true) input = normalizeWeeksCost(input.body, asked);
    if (input && input.ok === true) {
      return { data: input.view, error: null, code: 200, fails: 0, seen: true, acceptedMono: clock.mono, acceptedWall: clock.wall, everGood: true, requested: asked };
    }
    var code = input && fin(input.code) ? input.code : 0;
    var err = safeError(input);
    if (code === 401) {
      return { data: null, error: UNAUTH, code: 401, fails: KEEP_FAILS + 1, seen: true, acceptedMono: null, acceptedWall: null, everGood: false, requested: asked };
    }
    if (!keepable(input, err)) {
      return { data: null, error: err, code: code, fails: KEEP_FAILS + 1, seen: true, acceptedMono: null, acceptedWall: p.acceptedWall, everGood: p.everGood, requested: asked };
    }
    var fails = p.fails + 1;
    var drop = fails > KEEP_FAILS || !p.data;
    return {
      data: drop ? null : p.data, error: err, code: code, fails: fails, seen: true,
      acceptedMono: drop ? null : p.acceptedMono, acceptedWall: p.acceptedWall, everGood: p.everGood, requested: asked,
    };
  }
  function toneColor(tone) { return tone === "green" ? C_GREEN : tone === "amber" ? C_AMBER : C_GREY; }
  function leadingGap(view) {
    var n = 0;
    var rows = view.rows;
    for (var i = 0; i < rows.length - 1; i++) {
      var row = rows[i];
      if (row.status === "unknown" && row.reason === R_MISSING && row.startDay < view.snapshots.first) n += 1;
      else break;
    }
    return n;
  }
  function buildRow(r) {
    var span = weekSpan(r.startDay, r.endDay) || r.week;
    var head = r.week + SEP + span;
    if (r.totalC === null) {
      var note;
      if (r.status === "pending") note = PENDING_NOTE;
      else if (r.status === "unknown") note = r.reason ? "unknown" + SEP + r.reason : "unknown" + SEP + "not priced";
      else note = "in progress" + SEP + "no full day yet";
      return {
        key: r.week, label: head, value: EM, note: note, muted: true, status: r.status,
        title: r.week + SEP + note, aria: head + ", not priced, " + note,
        kwh: EM, days: r.daysCovered === 0 ? "0" : EM, energy: EM, power: EM, total: EM,
      };
    }
    var bits = [fmtKwh1(r.kwh) + " kWh", r.daysCovered + " d"];
    if (r.status === "partial") bits.push("late snapshot");
    if (r.status === "in_progress") bits.push("so far");
    var note2 = bits.join(SEP);
    var total = fmtEurCents(r.totalC);
    var split = fmtEurCents(r.energyC) + " energy + " + fmtEurCents(r.powerC) + " power";
    return {
      key: r.week, label: head, value: total, note: note2, muted: false, status: r.status,
      title: r.week + SEP + split + SEP + note2, aria: head + ", " + total + ", " + split + ", " + note2,
      kwh: fmtKwh1(r.kwh), days: String(r.daysCovered), energy: fmtEurCents(r.energyC), power: fmtEurCents(r.powerC), total: total,
    };
  }
  function blank(stateKey, message, extra) {
    var e = extra || {};
    return {
      title: TITLE, stateKey: stateKey, greyed: false, tone: "grey", pill: null, recent: [], older: [], olderLabel: null,
      collapsed: null, message: message, total: null, footer: null, prices: null, kept: null, lastGood: e.lastGood || null,
      staleNote: null, caption: CAPTION, tooltip: TOOLTIP, switching: null, requested: e.requested || WEEKS_DEFAULT,
      aria: TITLE + ": " + (e.aria || message),
    };
  }
  function ageSec(s, nowMono) {
    if (fin(s.acceptedMono) && fin(nowMono)) return Math.max(0, Math.round((nowMono - s.acceptedMono) / 1000));
    return 0;
  }
  function lastGoodLine(wall) {
    var hms = lisbonHms(wall);
    return hms ? "last good " + hms + LISBON : null;
  }
  function buildWeeksCostCard(state, nowMono, extra) {
    var s = state || createWeeksCostState();
    var x = extra || {};
    var d = s.data;
    if (!s.seen && !x.switching) return blank("loading", LOADING, { aria: "loading", requested: s.requested });
    if (!d) {
      var err = s.error || E_UNREACH;
      if (err === UNAUTH || s.code === 401) return blank("unauth", UNAUTH, { aria: UNAUTH, requested: s.requested });
      if (err === E_WAIT) return blank("waiting", E_WAIT, { aria: E_WAIT, requested: s.requested });
      var lastGood = s.everGood && fin(s.acceptedWall) ? lastGoodLine(s.acceptedWall) : null;
      return blank("error", err, { lastGood: lastGood, aria: err + (lastGood ? SEP + lastGood : ""), requested: s.requested });
    }
    var kept = !!s.error;
    var age = ageSec(s, nowMono);
    var old = !kept && fin(nowMono) && fin(s.acceptedMono) && nowMono - s.acceptedMono > STALE_MS;
    var gap = leadingGap(d);
    var skip = gap >= 2 ? gap : 0;
    var shown = [];
    for (var i = d.rows.length - 1; i >= skip; i--) shown.push(buildRow(d.rows[i]));
    var collapsed = null;
    if (skip > 0) {
      var a = d.rows[0].week;
      var b = d.rows[skip - 1].week;
      collapsed = { count: skip, text: skip + " earlier weeks before history (" + a + " " + EN + " " + b + ")" + SEP + "no Monday reading" };
    }
    var empty = d.totals.priced === 0;
    var switching = typeof x.switching === "number" ? x.switching : null;
    var pill = kept || old ? STALE_PILL : d.totals.priced + " of " + d.requested + " priced";
    var total = empty ? null
      : d.totals.priced + " of " + d.requested + " weeks priced" + SEP + fmtKwh1(d.totals.kwh) + " kWh" + SEP
        + fmtEurCents(d.totals.totalC) + " (" + fmtEurCents(d.totals.energyC) + " energy + " + fmtEurCents(d.totals.powerC) + " power)";
    var asHm = lisbonHm(d.asOfMs);
    var footer = asHm === null ? "as of " + EM + LISBON : "as of " + asHm + LISBON;
    var prices = "EDP tariff (ex-VAT): " + fmtRate(d.prices.kwh) + NBSP + "\u20ac/kWh + " + fmtRate(d.prices.day) + NBSP + "\u20ac/day" + SEP + "bill-check rounding";
    var keptLine = null;
    if (kept) keptLine = (s.error || E_UNREACH) + SEP + (lastGoodLine(s.acceptedWall) || "last good none") + SEP + age + " s ago";
    else if (old) keptLine = "not refreshed for " + age + " s" + SEP + (lastGoodLine(s.acceptedWall) || "last good none");
    var staleNote = d.snapshots.last < d.today
      ? "newest reading " + d.snapshots.last + " (today " + d.today + ")" + SEP + "no reading since"
      : null;
    var message = empty ? VACUOUS_NOTE : null;
    var recentN = d.requested >= 8 ? RECENT_N : shown.length;
    var recent = shown.slice(0, recentN);
    var older = shown.slice();
    var olderLabel = "All " + d.requested + " weeks" + SEP + "week by week";
    var ariaBits = [pill, empty ? message : total, shown[0] ? shown[0].aria : "", footer, prices];
    if (keptLine) ariaBits.push(keptLine);
    if (staleNote) ariaBits.push(staleNote);
    if (collapsed) ariaBits.push(collapsed.text);
    if (switching) ariaBits.push("loading " + switching + " weeks\u2026");
    return {
      title: TITLE, stateKey: switching ? "switching" : kept ? "kept" : old ? "stale" : empty ? "empty" : "ok",
      greyed: kept || old || !!switching, tone: kept || old ? "amber" : empty ? "grey" : "green", pill: pill,
      recent: recent, older: older, olderLabel: olderLabel, collapsed: collapsed, message: message, total: empty ? null : total, footer: footer, prices: prices,
      kept: keptLine, lastGood: null, staleNote: staleNote, caption: CAPTION, tooltip: TOOLTIP,
      switching: switching ? "loading " + switching + " weeks\u2026" : null,
      requested: d.requested, aria: TITLE + ": " + ariaBits.filter(Boolean).join(SEP),
    };
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
    var reason = v.reason;
    if (reason === "superseded") return { superseded: true };
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset" };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized") return { ok: false, code: 401 };
    if (reason === "not_found") return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "wait") return { ok: false, code: 503, error: E_WAIT };
    if (reason === "tz") return { ok: false, code: 503, error: E_TZ };
    if (reason === "invalid_weeks") return { ok: false, code: 200, error: E_BAD };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) && v.code >= 100 && v.code <= 599 ? v.code : 0;
      if (n === 0) return null;
      return { ok: false, code: n, error: "weeks cost unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return null;
  }

  function cappedSeq(nowMs, id) {
    var base = 0;
    try {
      var helper = global.EnergyWindow && global.EnergyWindow.seqBase;
      if (typeof helper === "function") base = helper(nowMs);
    } catch (e) {
      base = 0;
    }
    if (typeof base !== "number" || !Number.isSafeInteger(base) || base < 0) base = 0;
    var wire = base + id;
    if (!Number.isSafeInteger(wire) || wire < 0) return 0;
    return wire;
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function rowEl(doc, r) {
    var li = el(doc, "li", r.muted ? "wc-row wc-muted" : "wc-row wc-num");
    li.setAttribute("data-status", r.status);
    li.setAttribute("title", r.title);
    li.setAttribute("aria-label", r.aria);
    li.appendChild(el(doc, "span", "wc-label", r.label));
    li.appendChild(el(doc, "span", "wc-value", r.value));
    if (r.note) li.appendChild(el(doc, "span", "wc-note", r.note));
    return li;
  }
  function listEl(doc, rows, label) {
    var ul = el(doc, "ul", "wc-list");
    ul.setAttribute("aria-label", label);
    for (var i = 0; i < rows.length; i++) ul.appendChild(rowEl(doc, rows[i]));
    return ul;
  }
  function paintChips(host, weeks) {
    if (!host || typeof host.querySelectorAll !== "function") return;
    var buttons = host.querySelectorAll("[data-weeks]");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var n = Number(b.getAttribute("data-weeks"));
      b.setAttribute("aria-pressed", n === weeks ? "true" : "false");
    }
  }

  function renderWeeksCostCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._wcKey === key) return false;
    host._wcKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    host.setAttribute("data-tone", card.tone || "");
    host.setAttribute("title", card.tooltip || TOOLTIP);
    paintChips(host, card.requested || WEEKS_DEFAULT);
    var h2 = host.querySelector("#weeks-cost-title");
    if (h2) h2.textContent = card.title;
    var pill = host.querySelector(".wc-pill");
    if (pill) {
      pill.textContent = card.pill || "";
      pill.hidden = !card.pill;
      pill.className = "wc-pill " + (card.tone === "green" ? "wc-green" : card.tone === "amber" ? "wc-amber" : "wc-grey");
    }
    var cap = host.querySelector(".wc-caption");
    if (cap) cap.textContent = card.caption;
    var body = host.querySelector(".wc-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var wasOpen = !!(host._wcDet && host._wcDet.open === true);
    var hadFocus = !!(host._wcSum && doc && doc.activeElement === host._wcSum);
    host._wcDet = null;
    host._wcSum = null;
    var kids = [];
    if (card.switching) kids.push(el(doc, "p", "wc-msg wc-loading", card.switching));
    if (card.recent.length > 0) {
      var data = el(doc, "div", card.stateKey === "switching" ? "wc-data wc-switch" : (card.greyed ? "wc-data wc-dim" : "wc-data"));
      if (card.staleNote) data.appendChild(el(doc, "p", "wc-foot wc-amber", card.staleNote));
      if (card.collapsed) data.appendChild(el(doc, "p", "wc-foot", card.collapsed.text));
      data.appendChild(listEl(doc, card.recent, "Cost by week, newest first"));
      if (card.older.length > 0) {
        var det = el(doc, "details", "wc-older");
        var sum = el(doc, "summary", "wc-sum", card.olderLabel);
        det.appendChild(sum);
        host._wcSum = sum;
        if (card.collapsed) det.appendChild(el(doc, "p", "wc-foot", card.collapsed.text));
        var table = el(doc, "table", "wc-table");
        var thead = el(doc, "thead");
        var hr = el(doc, "tr");
        var heads = ["week", "kWh", "days", "energy", "power", "total"];
        for (var h = 0; h < heads.length; h++) hr.appendChild(el(doc, "th", h === 0 ? "wc-th" : "wc-th wc-right", heads[h]));
        thead.appendChild(hr);
        table.appendChild(thead);
        var tbody = el(doc, "tbody");
        for (var i = 0; i < card.older.length; i++) {
          var r = card.older[i];
          var tr = el(doc, "tr");
          tr.setAttribute("data-status", r.status);
          tr.setAttribute("title", r.title);
          tr.setAttribute("aria-label", r.aria);
          tr.appendChild(el(doc, "td", "wc-td", r.label));
          tr.appendChild(el(doc, "td", "wc-td wc-right", r.kwh));
          tr.appendChild(el(doc, "td", "wc-td wc-right", r.days));
          tr.appendChild(el(doc, "td", "wc-td wc-right", r.energy));
          tr.appendChild(el(doc, "td", "wc-td wc-right", r.power));
          tr.appendChild(el(doc, "td", "wc-td wc-right", r.total));
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        det.appendChild(table);
        data.appendChild(det);
        if (wasOpen) det.open = true;
        host._wcDet = det;
      }
      kids.push(data);
    }
    if (card.message) {
      var isBad = card.stateKey === "error" || card.stateKey === "unauth";
      var quiet = card.message === E_OLD_API;
      kids.push(el(doc, "p", card.stateKey === "loading" || card.stateKey === "switching" ? "wc-msg wc-loading" : (quiet ? "wc-msg wc-grey" : (isBad ? "wc-msg wc-err" : "wc-msg")), card.message));
    }
    if (card.total) kids.push(el(doc, "p", "wc-total", card.total));
    if (card.lastGood) kids.push(el(doc, "p", "wc-foot", card.lastGood));
    if (card.footer) kids.push(el(doc, "p", "wc-foot", card.footer));
    if (card.prices) kids.push(el(doc, "p", "wc-foot", card.prices));
    if (card.kept) kids.push(el(doc, "p", "wc-foot", card.kept));
    body.replaceChildren.apply(body, kids);
    if (hadFocus && host._wcSum && typeof host._wcSum.focus === "function") host._wcSum.focus({ preventScroll: true });
    return true;
  }

  function createWeeksCostScheduler(opts) {
    opts = opts || {};
    var state = {
      disabled: false, wanted: false, pending: null, gen: 0, timer: null,
      lastState: createWeeksCostState(), weeks: WEEKS_DEFAULT, nextId: 0, lastWire: 0, switching: false,
    };
    var booted = false;
    function doc() { return opts.document || (typeof document !== "undefined" ? document : null); }
    function win() { return opts.window || (typeof window !== "undefined" ? window : global); }
    function nav() { return opts.navigator || (typeof navigator !== "undefined" ? navigator : { onLine: true }); }
    function nowMs() {
      try {
        var n = typeof opts.now === "function" ? opts.now() : Date.now();
        return fin(n) ? n : 0;
      } catch (e) { return 0; }
    }
    function nowFn() { return (opts.nowFn || clockOf)(); }
    function later(fn, ms) { return (opts.setTimeout || setTimeout)(fn, ms); }
    function cancel(id) { if (id != null) (opts.clearTimeout || clearTimeout)(id); }
    function hostEl() {
      if (typeof opts.host === "function") return opts.host();
      var d = doc();
      if (!d || typeof d.getElementById !== "function") return null;
      var host = d.getElementById(HOST_ID);
      return host && host.id === HOST_ID ? host : null;
    }
    function eligible() {
      if (state.disabled) return false;
      var d = doc();
      if (d && d.hidden) return false;
      if (nav() && nav().onLine === false) return false;
      return true;
    }
    function publish() {
      var card = buildWeeksCostCard(state.lastState, nowFn().mono, state.switching ? { switching: state.weeks } : {});
      if (typeof opts.onCard === "function") opts.onCard(card, state.lastState);
      else {
        var host = hostEl();
        if (host) renderWeeksCostCard(host, card);
      }
    }
    function bump(keep) {
      state.gen += 1;
      if (state.timer != null) cancel(state.timer);
      state.timer = null;
      if (keep && state.lastState.data) {
        state.switching = true;
        publish();
      } else if (!keep) {
        state.switching = false;
      }
    }
    function armPoll() {
      if (state.disabled || !eligible() || state.wanted || state.pending !== null || state.timer !== null) return;
      state.timer = later(function () {
        state.timer = null;
        requestLoad();
      }, POLL_MS);
    }
    function apply(result, asked) {
      var now = nowFn();
      state.lastState = stepWeeksCost(state.lastState, result, now, asked);
      state.switching = false;
      publish();
    }
    function settle(captured, raw, thrown) {
      var current = captured.gen === state.gen && captured.id === state.nextId && !state.disabled;
      if (state.pending === captured.id) state.pending = null;
      if (!current) {
        tryStart();
        return;
      }
      if (!thrown) {
        var packed = fromInvoke(raw);
        if (packed && packed.superseded) {
          tryStart();
          armPoll();
          return;
        }
        apply(packed, captured.weeks);
      } else apply(null, captured.weeks);
      tryStart();
      armPoll();
    }
    function tryStart() {
      if (!(state.wanted && eligible() && state.pending === null)) return;
      var id = state.nextId + 1;
      state.nextId = id;
      state.pending = id;
      state.wanted = false;
      var wire = cappedSeq(nowMs(), id);
      state.lastWire = wire;
      if (!state.lastState.data) publish();
      var captured = { id: id, gen: state.gen, weeks: state.weeks, wire: wire };
      var p;
      try { p = opts.invoke(state.weeks, wire); } catch (e) { p = Promise.reject(e); }
      Promise.resolve(p).then(
        function (body) { settle(captured, body, false); },
        function () { settle(captured, null, true); }
      );
    }
    function requestLoad() {
      if (state.disabled) return;
      state.wanted = true;
      tryStart();
    }
    function setWeeks(n) {
      if (state.disabled || !choiceOk(n) || n === state.weeks) return false;
      state.weeks = n;
      bump(true);
      requestLoad();
      return true;
    }
    function onVis() {
      var d = doc();
      if (d && d.hidden) bump(false);
      else {
        if (state.lastState.seen) publish();
        requestLoad();
      }
    }
    function onOff() { bump(false); }
    function onOn() { requestLoad(); }
    function unmount() {
      state.disabled = true;
      state.wanted = false;
      bump(false);
      var d = doc();
      var w = win();
      if (d) d.removeEventListener("visibilitychange", onVis);
      if (w) {
        w.removeEventListener("online", onOn);
        w.removeEventListener("offline", onOff);
        w.removeEventListener("pagehide", unmount);
      }
    }
    function boot() {
      if (booted) return;
      booted = true;
      requestLoad();
    }
    var d0 = doc();
    var w0 = win();
    if (d0) d0.addEventListener("visibilitychange", onVis);
    if (w0) {
      w0.addEventListener("online", onOn);
      w0.addEventListener("offline", onOff);
      w0.addEventListener("pagehide", unmount);
    }
    if (d0 && d0.readyState === "complete") boot();
    else if (w0) w0.addEventListener("DOMContentLoaded", boot);
    else boot();

    return {
      setWeeks: setWeeks,
      unmount: unmount,
      requestLoad: requestLoad,
      getPending: function () { return state.pending; },
      getGen: function () { return state.gen; },
      getWeeks: function () { return state.weeks; },
      getWire: function () { return state.lastWire; },
      getState: function () { return state.lastState; },
    };
  }

  global.WeeksCost = {
    POLL_MS: POLL_MS,
    KEEP_FAILS: KEEP_FAILS,
    STALE_MS: STALE_MS,
    WEEKS_DEFAULT: WEEKS_DEFAULT,
    WEEKS_MAX: WEEKS_MAX,
    WEEK_CHOICES: WEEK_CHOICES,
    RECENT_N: RECENT_N,
    HOST_ID: HOST_ID,
    LABEL: LABEL,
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
    STALE_PILL: STALE_PILL,
    VACUOUS_NOTE: VACUOUS_NOTE,
    PENDING_NOTE: PENDING_NOTE,
    C_GREEN: C_GREEN,
    C_AMBER: C_AMBER,
    C_NUM: C_NUM,
    C_MUTED: C_MUTED,
    C_GREY: C_GREY,
    choiceOk: choiceOk,
    loadingText: loadingText,
    dayNumber: dayNumber,
    isoWeekLabel: isoWeekLabel,
    weekSpan: weekSpan,
    fmtEurCents: fmtEurCents,
    fmtEur: fmtEur,
    fmtRate: fmtRate,
    fmtKwh1: fmtKwh1,
    lisbonHm: lisbonHm,
    lisbonHms: lisbonHms,
    canonReason: canonReason,
    normalizeWeeksCost: normalizeWeeksCost,
    safeError: safeError,
    keepable: keepable,
    createWeeksCostState: createWeeksCostState,
    stepWeeksCost: stepWeeksCost,
    leadingGap: leadingGap,
    buildWeeksCostCard: buildWeeksCostCard,
    toneColor: toneColor,
    fromInvoke: fromInvoke,
    cappedSeq: cappedSeq,
    renderWeeksCostCard: renderWeeksCostCard,
    createWeeksCostScheduler: createWeeksCostScheduler,
  };
})(typeof window !== "undefined" ? window : globalThis);
