/**
 * v1.109 - read-only daily energy cost EUR (window.DailyCost). Display only.
 * The GET runs in Rust (fetch_energy_daily_cost). This file has no network, no token, no timer.
 * Model port of magneto-web lib/daily-cost.mjs at 35df328c, plus the desktop deltas:
 * 31d on mount, seq to Rust, Lisbon clocks labelled (Lisbon), fmtRateDot (Q4), and a DOM renderer.
 * Displayed EUR and prices are the API's own values. Zero tariff math.
 * Placement (N-1): src/index.html is 945 lines on 8d147442; #energy-daily closes at :697;
 * scripts energy-daily.js / leaves-age.js sit at :933 / :934. This card mounts after :697.
 */
(function (global) {
  "use strict";
  var Err = global.ErrText || {};
  var UNAUTH = Err.UNAUTH || "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = Err.TOKEN_UNSET || "MAGNETO_API_TOKEN is not set";

  var DAYS_DEFAULT = 31;
  var DAYS_MIN = 1;
  var DAYS_MAX = 399;
  var LISBON = "Europe/Lisbon";
  var SOURCE = "magneto-api Lisbon-midnight energy_wh snapshots";
  var DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
  var AS_OF_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[+-][0-9]{2}:[0-9]{2}$/;
  var DAYS_RE = /^(?:[1-9]|[1-9][0-9]|[1-3][0-9]{2})$/;
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#fbbf24";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var SEP = " \u00b7 ";
  var EM = "\u2014";
  var NBSP = "\u00a0";
  var LISBON_LABEL = " (Lisbon)";
  var TITLE = "Daily energy cost (EUR) \u00b7 read-only";
  var CAPTION = "Lisbon-midnight snapshot history priced by the API (energy + daily power), no VAT. Today stays pending until the next midnight reading is stored. Nothing is estimated.";
  var LOADING = "loading\u2026";
  var LABEL = "daily cost";
  var HOST_ID = "daily-cost";
  var E_OLD_API = "daily cost needs magneto-api 0.127.0";
  var E_BAD = "daily cost unavailable (bad payload)";
  var E_SCHEMA = "daily cost: unsupported schema";
  var E_TIMEOUT = "daily cost timeout";
  var E_UNREACH = "daily cost unreachable";
  var E_WAIT = "no energy snapshots yet (FastAPI 503)";
  var E_TZ = "daily cost unavailable (API timezone, HTTP 503)";
  var E_422 = "daily cost: days rejected by the API (HTTP 422)";
  var E_400 = "daily cost unavailable (HTTP 400)";
  var E_INVALID = "daily cost: days must be 1..399";
  var BLIND = "A day with both midnight snapshots present reports ok or partial even if an intra-day meter reset occurred between midnights. That no-decrease result is vacuously true for a one-day window with no interior snapshot.";
  var VACUOUS = "no priced day yet \u2014 headline total is vacuously empty, not 0,00 \u20ac";
  var STALE_NOTE = "newest stored midnight is before today";
  var R_MISSING = "missing snapshot";
  var R_DECREASED = "counter decreased";
  var STATUSES = ["ok", "partial", "unknown", "pending"];
  var BODY_KEYS = ["schema_version", "source", "tz", "as_of", "as_of_t", "today", "days_requested", "prices", "snapshots", "days", "totals"];
  var PRICE_KEYS = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
  var STORE_KEYS = ["count", "first_day", "last_day", "retention_days"];
  var ROW_KEYS = ["day", "status", "reason", "late", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
  var TOTAL_KEYS = ["days_ok", "days_partial", "days_pending", "days_unknown", "days_priced", "days_unpriced", "kwh", "energy_eur", "power_eur", "total_eur"];
  var ROUNDING = "per day, half-up to 0.01: energy = kwh x price, power = 1 x price, total = energy + power";
  var DAILY_PRESETS = [7, 31, 90, 399];
  var HTTP_RE = /^daily cost unavailable \(HTTP ([1-5][0-9][0-9])\)$/;
  var PREVIEW_N = 7;

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function pad4(n) { var s = String(n); while (s.length < 4) s = "0" + s; return s; }

  function ymdParts(s) {
    if (typeof s !== "string" || !DATE_RE.test(s)) return null;
    var y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
    if (y < 1) return null;
    var t = new Date(0);
    t.setUTCFullYear(y, m - 1, d);
    t.setUTCHours(0, 0, 0, 0);
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return { y: y, m: m, d: d, ms: t.getTime() };
  }

  function formatYmd(ms) {
    var t = new Date(ms);
    return pad4(t.getUTCFullYear()) + "-" + pad2(t.getUTCMonth() + 1) + "-" + pad2(t.getUTCDate());
  }

  function addDays(ymd, n) {
    var p = ymdParts(ymd);
    if (!p || !fin(n) || !Number.isInteger(n)) return null;
    return formatYmd(p.ms + n * 86400000);
  }

  function exactKeys(v, keys) {
    if (!obj(v)) return false;
    var got = Object.keys(v);
    if (got.length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!(keys[i] in v)) return false;
    return true;
  }

  function keysInOrder(v, keys) {
    if (!exactKeys(v, keys)) return false;
    var got = Object.keys(v);
    for (var i = 0; i < keys.length; i++) if (got[i] !== keys[i]) return false;
    return true;
  }

  function parseDailyDays(values) {
    if (!Array.isArray(values)) return null;
    if (values.length === 0) return DAYS_DEFAULT;
    if (values.length > 1) return null;
    var raw = values[0];
    if (typeof raw !== "string" || !DAYS_RE.test(raw)) return null;
    var n = Number(raw);
    if (!Number.isInteger(n) || n < DAYS_MIN || n > DAYS_MAX) return null;
    return n;
  }

  function cents(v) {
    if (!fin(v) || v < 0) return null;
    var c = Math.round(v * 100);
    return Math.abs(v * 100 - c) < 1e-6 ? c : null;
  }

  function fmtEurCents(c) {
    var a = Math.abs(c);
    var ip = String(Math.floor(a / 100));
    var fp = pad2(a % 100);
    if (ip.length >= 5) {
      var out = "";
      while (ip.length > 3) { out = NBSP + ip.slice(-3) + out; ip = ip.slice(0, -3); }
      ip = ip + out;
    }
    return ip + "," + fp + NBSP + "\u20ac";
  }

  function fmtEur(v) {
    if (v == null) return EM;
    var c = cents(v);
    return c === null ? EM : fmtEurCents(c);
  }

  function fmtRateDot(v) {
    if (!fin(v) || v <= 0) return EM;
    return String(v);
  }

  function tariffCaption(prices) {
    if (!prices) return null;
    return "EDP tariff (ex-VAT): " + fmtRateDot(prices.kwh) + " \u20ac/kWh + " + fmtRateDot(prices.day) + " \u20ac/day" + SEP + "no VAT";
  }

  function fmtKwh(v) {
    return fin(v) && v >= 0 ? v.toFixed(1) + " kWh" : EM;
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
        timeZone: LISBON, hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(new Date(ms));
    } catch (e) {
      return null;
    }
  }

  function lisbonHms(ms) {
    if (!fin(ms)) return null;
    try {
      return new Intl.DateTimeFormat("en-GB", {
        timeZone: LISBON, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
      }).format(new Date(ms));
    } catch (e) {
      return null;
    }
  }

  function formatLisbonClock(iso) {
    var ms = typeof iso === "number" ? iso : asOfMs(iso);
    if (ms == null) return null;
    var hm = lisbonHm(ms);
    return hm ? hm + LISBON_LABEL : null;
  }

  function lastGoodLine(wall) {
    var hms = lisbonHms(wall);
    return hms ? "last good " + hms + LISBON_LABEL : null;
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }

  function mapDailyCostHttp(status, detail) {
    if (status === 401) return { ok: false, code: 401 };
    if (status === 404) return { ok: false, code: 404, error: E_OLD_API };
    if (status === 422) return { ok: false, code: 422, error: E_422 };
    if (status === 400) return { ok: false, code: 400, error: E_400 };
    if (status === 503 && detail === "no energy snapshots yet") return { ok: false, code: 503, error: E_WAIT };
    if (status === 503 && detail === "timezone unavailable") return { ok: false, code: 503, error: E_TZ };
    return { ok: false, code: status, error: LABEL + " unavailable (HTTP " + status + ")" };
  }

  function kwhParity(wh, kwh) {
    return fin(kwh) && kwh >= 0 && Math.abs(kwh - Math.round(wh / 100) / 10) < 1e-9;
  }

  function kwhTotalOk(v) {
    return typeof v === "number" && Number.isFinite(v) && v >= 0;
  }

  function kwhTenths(v) {
    if (!kwhTotalOk(v)) return null;
    var t = Math.round(v * 10);
    return Math.abs(v * 10 - t) <= 1e-6 ? t : null;
  }

  function normRow(row, expectDay, isLast, today) {
    if (!exactKeys(row, ROW_KEYS)) return null;
    if (row.day !== expectDay || !ymdParts(row.day)) return null;
    if (STATUSES.indexOf(row.status) < 0) return null;
    if (typeof row.late !== "boolean") return null;
    var status = row.status;
    var energyC = null, powerC = null, totalC = null;
    if (status === "ok" || status === "partial") {
      if (row.reason !== null) return null;
      if (typeof row.wh !== "number" || !Number.isSafeInteger(row.wh) || row.wh < 0) return null;
      if (!kwhParity(row.wh, row.kwh)) return null;
      energyC = cents(row.energy_eur);
      powerC = cents(row.power_eur);
      totalC = cents(row.total_eur);
      if (energyC === null || powerC === null || totalC === null) return null;
      if (energyC + powerC !== totalC) return null;
      if (status === "ok" && row.late !== false) return null;
      if (status === "partial" && row.late !== true) return null;
    } else if (status === "pending") {
      if (row.reason !== null) return null;
      if (row.wh !== null || row.kwh !== null || row.energy_eur !== null || row.power_eur !== null || row.total_eur !== null) return null;
    } else {
      if (row.reason !== R_MISSING && row.reason !== R_DECREASED) return null;
      if (row.wh !== null || row.kwh !== null || row.energy_eur !== null || row.power_eur !== null || row.total_eur !== null) return null;
    }
    if (isLast && (row.day !== today || status !== "pending")) return null;
    return {
      day: row.day,
      status: status,
      reason: status === "unknown" ? row.reason : null,
      late: row.late,
      wh: status === "ok" || status === "partial" ? row.wh : null,
      kwh: status === "ok" || status === "partial" ? row.kwh : null,
      energyC: energyC,
      powerC: powerC,
      totalC: totalC,
    };
  }

  function normalizeDailyCost(raw, wantDays) {
    if (!obj(raw)) return bad();
    if (!exactKeys(raw, BODY_KEYS)) return bad();
    if (raw.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    if (typeof raw.source !== "string" || raw.source !== SOURCE) return bad();
    if (raw.tz !== LISBON) return bad();
    if (typeof raw.as_of !== "string" || !AS_OF_RE.test(raw.as_of) || asOfMs(raw.as_of) == null) return bad();
    if (!fin(raw.as_of_t)) return bad();
    if (!ymdParts(raw.today)) return bad();
    if (typeof wantDays !== "number" || !Number.isInteger(wantDays) || wantDays < DAYS_MIN || wantDays > DAYS_MAX) return bad();
    if (typeof raw.days_requested !== "number" || !Number.isInteger(raw.days_requested) || raw.days_requested !== wantDays) return bad();
    var pr = raw.prices;
    if (!exactKeys(pr, PRICE_KEYS)) return bad();
    if (!fin(pr.energy_eur_per_kwh) || pr.energy_eur_per_kwh <= 0) return bad();
    if (!fin(pr.power_eur_per_day) || pr.power_eur_per_day <= 0) return bad();
    if (pr.source !== "bill_check") return bad();
    if (pr.vat_included !== false) return bad();
    if (pr.rounding !== ROUNDING) return bad();
    var sn = raw.snapshots;
    if (!exactKeys(sn, STORE_KEYS)) return bad();
    if (typeof sn.count !== "number" || !Number.isSafeInteger(sn.count) || sn.count < 1) return bad();
    if (!ymdParts(sn.first_day) || !ymdParts(sn.last_day)) return bad();
    if (sn.first_day > sn.last_day || sn.last_day > raw.today) return bad();
    if (sn.retention_days !== 400) return bad();
    if (!Array.isArray(raw.days) || raw.days.length !== raw.days_requested) return bad();
    var start = addDays(raw.today, 1 - raw.days_requested);
    if (!start) return bad();
    var rows = [];
    var counts = { ok: 0, partial: 0, unknown: 0, pending: 0 };
    var sumEnergyC = 0, sumPowerC = 0, sumTotalC = 0, sumK = 0, priced = 0;
    for (var i = 0; i < raw.days.length; i++) {
      var expect = addDays(start, i);
      var row = normRow(raw.days[i], expect, i === raw.days.length - 1, raw.today);
      if (!row) return bad();
      counts[row.status] += 1;
      if (row.status === "ok" || row.status === "partial") {
        priced += 1;
        sumEnergyC += row.energyC;
        sumPowerC += row.powerC;
        sumTotalC += row.totalC;
        var tenths = kwhTenths(row.kwh);
        if (tenths === null) return bad();
        sumK += tenths;
      }
      rows.push(row);
    }
    var tot = raw.totals;
    if (!keysInOrder(tot, TOTAL_KEYS)) return bad();
    var countKeys = ["days_ok", "days_partial", "days_pending", "days_unknown", "days_priced", "days_unpriced"];
    for (var t = 0; t < countKeys.length; t++) {
      var tv = tot[countKeys[t]];
      if (typeof tv !== "number" || !Number.isSafeInteger(tv) || tv < 0) return bad();
    }
    if (tot.days_ok !== counts.ok || tot.days_partial !== counts.partial || tot.days_unknown !== counts.unknown || tot.days_pending !== counts.pending) return bad();
    if (tot.days_ok + tot.days_partial + tot.days_unknown + tot.days_pending !== raw.days_requested) return bad();
    if (tot.days_priced !== priced || tot.days_unpriced !== raw.days_requested - priced) return bad();
    if (tot.days_priced !== tot.days_ok + tot.days_partial) return bad();
    var energyC = null, powerC = null, totalC = null;
    if (tot.days_priced === 0) {
      if (tot.kwh !== null || tot.energy_eur !== null || tot.power_eur !== null || tot.total_eur !== null) return bad();
    } else {
      if (!kwhTotalOk(tot.kwh)) return bad();
      energyC = cents(tot.energy_eur);
      powerC = cents(tot.power_eur);
      totalC = cents(tot.total_eur);
      if (energyC === null || powerC === null || totalC === null) return bad();
      if (energyC !== sumEnergyC || powerC !== sumPowerC || totalC !== sumTotalC) return bad();
      if (totalC !== energyC + powerC) return bad();
      if (sumK !== Math.round(tot.kwh * 10)) return bad();
    }
    return {
      ok: true,
      view: {
        asOf: raw.as_of,
        asOfMs: asOfMs(raw.as_of),
        today: raw.today,
        daysRequested: raw.days_requested,
        prices: { kwh: pr.energy_eur_per_kwh, day: pr.power_eur_per_day },
        snapshots: { count: sn.count, first: sn.first_day, last: sn.last_day, retention: sn.retention_days },
        days: rows,
        totals: {
          ok: tot.days_ok, partial: tot.days_partial, pending: tot.days_pending, unknown: tot.days_unknown,
          priced: tot.days_priced, unpriced: tot.days_unpriced,
          kwh: tot.days_priced === 0 ? null : tot.kwh,
          energyC: energyC, powerC: powerC, totalC: totalC,
        },
        stale: sn.last_day < raw.today,
      },
    };
  }

  function pickRow(row) {
    return {
      day: row.day, status: row.status, reason: row.reason, late: row.late, wh: row.wh, kwh: row.kwh,
      energy_eur: row.energy_eur, power_eur: row.power_eur, total_eur: row.total_eur,
    };
  }

  function pickDailyCost(body) {
    var days = [];
    for (var i = 0; i < body.days.length; i++) days.push(pickRow(body.days[i]));
    var sn = body.snapshots;
    var tot = body.totals;
    var pr = body.prices;
    return {
      schema_version: body.schema_version,
      source: SOURCE,
      tz: LISBON,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      today: body.today,
      days_requested: body.days_requested,
      prices: {
        energy_eur_per_kwh: pr.energy_eur_per_kwh,
        power_eur_per_day: pr.power_eur_per_day,
        source: "bill_check",
        vat_included: false,
        rounding: ROUNDING,
      },
      snapshots: { count: sn.count, first_day: sn.first_day, last_day: sn.last_day, retention_days: sn.retention_days },
      days: days,
      totals: {
        days_ok: tot.days_ok, days_partial: tot.days_partial, days_pending: tot.days_pending, days_unknown: tot.days_unknown,
        days_priced: tot.days_priced, days_unpriced: tot.days_unpriced,
        kwh: tot.kwh, energy_eur: tot.energy_eur, power_eur: tot.power_eur, total_eur: tot.total_eur,
      },
    };
  }

  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH || e === E_WAIT || e === E_TZ || e === E_422 || e === E_400 || e === E_INVALID || e === TOKEN_UNSET) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return { ok: false, code: 0, error: E_UNREACH };
    var reason = v.reason;
    if (reason === "superseded") return { superseded: true };
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset" };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized") return { ok: false, code: 401 };
    if (reason === "not_found") return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "wait") return { ok: false, code: 503, error: E_WAIT };
    if (reason === "tz") return { ok: false, code: 503, error: E_TZ };
    if (reason === "invalid_days") return { ok: false, code: 200, error: E_INVALID };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) ? v.code : 0;
      if (n === 422) return { ok: false, code: 422, error: E_422 };
      if (n === 400) return { ok: false, code: 400, error: E_400 };
      if (n === 401) return { ok: false, code: 401 };
      if (!(n >= 100 && n <= 599)) return { ok: false, code: 0, error: E_UNREACH };
      return { ok: false, code: n, error: LABEL + " unavailable (HTTP " + n + ")" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, code: 200, error: E_BAD };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return { ok: false, code: 0, error: E_UNREACH };
  }

  function reduceDailyGen(gen, event) {
    var g = typeof gen === "number" && Number.isInteger(gen) && gen >= 0 ? gen : 0;
    if (!event || event.type !== "bump") return g;
    return g + 1;
  }

  function createDailyCostState() {
    return {
      phase: "idle",
      days: DAYS_DEFAULT,
      custom: "",
      data: null,
      error: null,
      code: null,
      inflight: null,
      everGood: false,
      lastGoodWall: null,
    };
  }

  function stepDailyCost(prev, event) {
    var p = prev || createDailyCostState();
    if (!event || !event.type) return p;
    if (event.type === "custom") {
      return {
        phase: p.phase, days: p.days, custom: typeof event.value === "string" ? event.value : "",
        data: p.data, error: p.error, code: p.code, inflight: p.inflight,
        everGood: p.everGood, lastGoodWall: p.lastGoodWall,
      };
    }
    if (event.type === "loading") {
      return {
        phase: "loading", days: event.days, custom: p.custom,
        data: null, error: null, code: null, inflight: event.days,
        everGood: p.everGood, lastGoodWall: p.lastGoodWall,
      };
    }
    if (event.type === "result") {
      if (p.inflight !== event.days) return p;
      var input = event.input;
      if (input && input.ok === true) {
        var n = normalizeDailyCost(input.body, event.days);
        if (!n.ok) {
          return {
            phase: "error", days: p.days, custom: p.custom,
            data: null, error: n.error, code: n.code, inflight: null,
            everGood: p.everGood, lastGoodWall: p.lastGoodWall,
          };
        }
        var wall = fin(event.wall) ? event.wall : Date.now();
        return {
          phase: "ok", days: p.days, custom: p.custom,
          data: n.view, error: null, code: 200, inflight: null,
          everGood: true, lastGoodWall: wall,
        };
      }
      var err = safeError(input);
      var code = input && fin(input.code) ? input.code : 0;
      var unauth = code === 401 || (input && input.kind === "token_unset");
      var phase = unauth ? "unauth" : err === E_WAIT ? "waiting" : "error";
      return {
        phase: phase, days: p.days, custom: p.custom,
        data: null, error: unauth ? (input && input.kind === "token_unset" ? TOKEN_UNSET : UNAUTH) : err, code: code, inflight: null,
        everGood: unauth ? false : p.everGood,
        lastGoodWall: unauth ? null : p.lastGoodWall,
      };
    }
    return p;
  }

  function rowLabel(row) {
    var bits = [row.day];
    if (row.status === "ok" || row.status === "partial") {
      bits.push(fmtKwh(row.kwh));
      bits.push(fmtEurCents(row.energyC));
      bits.push(fmtEurCents(row.powerC));
      bits.push(fmtEurCents(row.totalC));
    } else {
      bits.push(EM);
    }
    if (row.status === "partial") bits.push("(partial)");
    else if (row.status === "pending") bits.push("pending");
    else if (row.status === "unknown") bits.push(row.reason || "unknown");
    return bits.join(SEP);
  }

  function newestFirst(days) {
    return days.slice().reverse();
  }

  function toneOf(phase, data) {
    if (phase === "ok" && data && data.totals.partial > 0) return "amber";
    if (phase === "ok") return "green";
    return "grey";
  }

  function toneColor(tone) {
    return tone === "green" ? C_GREEN : tone === "amber" ? C_AMBER : C_GREY;
  }

  function buildDailyCostCard(state) {
    var s = state || createDailyCostState();
    var buttons = [];
    for (var i = 0; i < DAILY_PRESETS.length; i++) {
      var n = DAILY_PRESETS[i];
      buttons.push({ id: String(n), days: n, text: n + "d", pressed: s.days === n, disabled: false });
    }
    var d = s.data;
    var heading = null;
    var counts = null;
    var value = null;
    var split = null;
    var rates = null;
    var preview = null;
    var table = null;
    var note = null;
    var stale = null;
    var footer = null;
    var lastGood = null;
    var audit = null;
    if (d) {
      heading = d.daysRequested + (d.daysRequested === 1 ? " day" : " days") + SEP + d.totals.priced + " priced";
      counts = d.totals.ok + " ok" + SEP + d.totals.partial + " partial" + SEP + d.totals.unknown + " unknown" + SEP + d.totals.pending + " pending";
      value = d.totals.priced === 0 ? EM : fmtEurCents(d.totals.totalC);
      split = d.totals.priced === 0 ? null : (fmtEurCents(d.totals.energyC) + " energy + " + fmtEurCents(d.totals.powerC) + " power");
      rates = tariffCaption(d.prices);
      var newest = newestFirst(d.days);
      preview = [];
      var lim = newest.length < PREVIEW_N ? newest.length : PREVIEW_N;
      for (var p = 0; p < lim; p++) preview.push({ day: newest[p].day, text: rowLabel(newest[p]), status: newest[p].status, partial: newest[p].status === "partial" });
      table = [];
      for (var t = 0; t < newest.length; t++) table.push({ day: newest[t].day, text: rowLabel(newest[t]), status: newest[t].status, partial: newest[t].status === "partial" });
      note = d.totals.priced === 0 ? VACUOUS : null;
      if (d.stale) stale = STALE_NOTE;
      var clock = formatLisbonClock(d.asOf);
      footer = "as of " + (clock ? clock.replace(LISBON_LABEL, "") : EM) + LISBON_LABEL;
      audit = [
        "readings stored: " + d.snapshots.first + " \u2026 " + d.snapshots.last + " (" + d.snapshots.count + ")",
        BLIND,
      ];
    }
    if (!d && s.everGood && fin(s.lastGoodWall) && s.phase !== "unauth") lastGood = lastGoodLine(s.lastGoodWall);
    var message = null;
    if (s.phase === "idle" || s.phase === "loading") message = LOADING;
    else if (!d && s.error) message = s.error;
    var again = s.phase === "ok" || s.phase === "error" || s.phase === "waiting" || s.phase === "unauth";
    var customParsed = parseDailyDays(s.custom === "" ? [] : [s.custom]);
    var ariaBits = [TITLE];
    if (heading) ariaBits.push(heading);
    if (counts) ariaBits.push(counts);
    if (value) ariaBits.push(value);
    if (split) ariaBits.push(split);
    if (rates) ariaBits.push(rates);
    if (note) ariaBits.push(note);
    if (message) ariaBits.push(message);
    if (footer) ariaBits.push(footer);
    if (lastGood) ariaBits.push(lastGood);
    return {
      title: TITLE,
      stateKey: s.phase,
      tone: toneOf(s.phase, d),
      busy: s.phase === "loading",
      message: message,
      heading: heading,
      counts: counts,
      value: value,
      split: split,
      rates: rates,
      preview: preview,
      table: table,
      note: note,
      stale: stale,
      footer: footer,
      lastGood: lastGood,
      again: again,
      audit: audit,
      presets: buttons,
      custom: s.custom,
      applyDisabled: s.custom !== "" && customParsed == null,
      caption: CAPTION,
      aria: ariaBits.join(SEP),
      days: s.days,
    };
  }

  function el(doc, tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function renderDailyCostCard(host, card) {
    if (!host || !card) return;
    var doc = host.ownerDocument;
    if (!doc || !doc.createElement) return;
    host.setAttribute("data-state", card.stateKey);
    var caption = host.querySelector(".dlc-caption");
    if (caption) caption.textContent = card.caption;
    var buttons = host.querySelectorAll("[data-preset]");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var id = b.getAttribute("data-preset");
      var spec = null;
      for (var j = 0; j < card.presets.length; j++) if (card.presets[j].id === id) spec = card.presets[j];
      if (!spec) continue;
      b.textContent = spec.text;
      b.disabled = !!spec.disabled;
      b.setAttribute("aria-pressed", spec.pressed ? "true" : "false");
    }
    var daysIn = host.querySelector("#dlc-days");
    if (daysIn && daysIn.value !== card.custom) daysIn.value = card.custom;
    var apply = host.querySelector("[data-apply]");
    if (apply) apply.disabled = !!card.applyDisabled;
    var result = host.querySelector(".dlc-result");
    if (result) {
      result.setAttribute("role", "group");
      result.setAttribute("aria-label", card.aria);
      result.setAttribute("aria-live", "polite");
      result.setAttribute("aria-busy", card.busy ? "true" : "false");
      if (!result.hasAttribute("tabindex")) result.setAttribute("tabindex", "-1");
      var kids = [];
      if (card.heading) kids.push(el(doc, "p", "dlc-heading", card.heading));
      if (card.counts) kids.push(el(doc, "p", "dlc-counts", card.counts));
      if (card.value) kids.push(el(doc, "p", "dlc-value dlc-" + card.tone, card.value));
      if (card.split) kids.push(el(doc, "p", "dlc-split", card.split));
      if (card.rates) kids.push(el(doc, "p", "dlc-rates", card.rates));
      if (card.preview) {
        for (var p = 0; p < card.preview.length; p++) {
          var prow = el(doc, "p", "dlc-row", card.preview[p].text);
          prow.setAttribute("data-day", card.preview[p].day);
          prow.setAttribute("data-status", card.preview[p].status);
          kids.push(prow);
        }
      }
      if (card.note) kids.push(el(doc, "p", "dlc-note", card.note));
      if (card.stale) kids.push(el(doc, "p", "dlc-stale", card.stale));
      if (card.message) kids.push(el(doc, "p", "dlc-msg", card.message));
      if (card.footer) kids.push(el(doc, "p", "dlc-foot", card.footer));
      if (card.lastGood) kids.push(el(doc, "p", "dlc-foot", card.lastGood));
      result.replaceChildren.apply(result, kids);
    }
    var again = host.querySelector("[data-again]");
    if (again) {
      var focused = doc.activeElement === again;
      again.hidden = !card.again;
      again.textContent = "Check again";
      if (focused && again.hidden && result && typeof result.focus === "function") result.focus({ preventScroll: true });
    }
    var all = host.querySelector(".dlc-all");
    if (all) {
      var lines = [];
      if (card.table) {
        for (var t = 0; t < card.table.length; t++) {
          var trow = el(doc, "p", "dlc-row", card.table[t].text);
          trow.setAttribute("data-day", card.table[t].day);
          trow.setAttribute("data-status", card.table[t].status);
          lines.push(trow);
        }
      }
      if (card.audit) for (var a = 0; a < card.audit.length; a++) lines.push(el(doc, "p", "dlc-audit-line", card.audit[a]));
      all.replaceChildren.apply(all, lines);
    }
  }

  function createDailyCostController(opts) {
    var wallFn = opts.wallFn || function () { return Date.now(); };
    var state = createDailyCostState();
    var gen = 0;
    var seq = 0;
    var stopped = false;

    function emit() { opts.onCard(buildDailyCostCard(state), state); }

    async function issue(days) {
      var id = reduceDailyGen(gen, { type: "bump" });
      gen = id;
      seq += 1;
      var wire = seq;
      state = stepDailyCost(state, { type: "loading", days: days });
      emit();
      var input = null;
      var threw = null;
      try {
        input = await opts.fetchFn(days, wire);
      } catch (e) {
        threw = e;
      }
      if (id !== gen || stopped) return;
      if (!threw && input && input.superseded === true) {
        input = { ok: false, code: 0, error: E_UNREACH };
      }
      if (threw) input = { ok: false, code: 0, error: threw.name === "TimeoutError" ? E_TIMEOUT : E_UNREACH };
      state = stepDailyCost(state, { type: "result", input: input, days: days, wall: wallFn() });
      emit();
    }

    return {
      start: function () { return issue(DAYS_DEFAULT); },
      stop: function () {
        stopped = true;
        gen = reduceDailyGen(gen, { type: "bump" });
      },
      select: function (days) {
        var n = typeof days === "number" ? days : parseDailyDays([String(days)]);
        if (n == null) return;
        return issue(n);
      },
      setCustom: function (value) {
        state = stepDailyCost(state, { type: "custom", value: value });
        emit();
      },
      apply: function () {
        var n = parseDailyDays(state.custom === "" ? [] : [state.custom]);
        if (n == null) return;
        return issue(n);
      },
      again: function () { return issue(state.days); },
      getState: function () { return state; },
      get gen() { return gen; },
    };
  }

  global.DailyCost = {
    DAYS_DEFAULT: DAYS_DEFAULT, DAYS_MIN: DAYS_MIN, DAYS_MAX: DAYS_MAX, LISBON: LISBON, SOURCE: SOURCE,
    DATE_RE: DATE_RE, DAYS_RE: DAYS_RE, TITLE: TITLE, CAPTION: CAPTION, LOADING: LOADING, LABEL: LABEL,
    HOST_ID: HOST_ID, UNAUTH: UNAUTH, TOKEN_UNSET: TOKEN_UNSET,
    E_OLD_API: E_OLD_API, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_TIMEOUT: E_TIMEOUT, E_UNREACH: E_UNREACH,
    E_WAIT: E_WAIT, E_TZ: E_TZ, E_422: E_422, E_400: E_400, E_INVALID: E_INVALID,
    BLIND: BLIND, VACUOUS: VACUOUS, STALE_NOTE: STALE_NOTE, R_MISSING: R_MISSING, R_DECREASED: R_DECREASED,
    BODY_KEYS: BODY_KEYS, PRICE_KEYS: PRICE_KEYS, STORE_KEYS: STORE_KEYS, ROW_KEYS: ROW_KEYS, TOTAL_KEYS: TOTAL_KEYS,
    DAILY_PRESETS: DAILY_PRESETS, ROUNDING: ROUNDING,
    C_GREEN: C_GREEN, C_AMBER: C_AMBER, C_NUM: C_NUM, C_MUTED: C_MUTED, C_GREY: C_GREY,
    parseDailyDays: parseDailyDays, fmtKwh: fmtKwh, fmtEur: fmtEur, fmtEurCents: fmtEurCents, fmtRateDot: fmtRateDot,
    tariffCaption: tariffCaption, formatLisbonClock: formatLisbonClock,
    lisbonHm: lisbonHm, lisbonHms: lisbonHms, newestFirst: newestFirst,
    mapDailyCostHttp: mapDailyCostHttp, normalizeDailyCost: normalizeDailyCost, pickDailyCost: pickDailyCost,
    safeError: safeError, fromInvoke: fromInvoke, reduceDailyGen: reduceDailyGen,
    createDailyCostState: createDailyCostState, stepDailyCost: stepDailyCost,
    buildDailyCostCard: buildDailyCostCard, renderDailyCostCard: renderDailyCostCard,
    toneColor: toneColor, createDailyCostController: createDailyCostController,
  };
})(typeof window !== "undefined" ? window : globalThis);
