/**
 * v1.85 - read-only midnight-readings card (window.Midnights), Mystique group, after the monthly card.
 * Display only: no button, no write, no MQTT. GET /telemetry/mystique/energy/midnights?days=31 runs in Rust
 * (fetch_midnights); the token never reaches the webview. Rust returns only {code, body, reason}: the consumed keys,
 * a closed reason set, never an API error string, a path, an env value or a token.
 *
 * The model and the 300 s controller are a port of magneto-web lib/midnights.mjs
 * @ b1a538583986e3361786a8ac65f1747f67c1c6f4 (lines 9-346), minus mapMidnightsHttp, pickMidnights and
 * catchMidnights. Those jobs are Rust's (status map, 503 detail match, consumed keys) and fromInvoke's
 * (reason to the input stepMidnights reads). UNAUTH and TOKEN_UNSET are the errtext.js constants.
 * formatDayShort, formatDayLong and asOfClock are copies of src/energy-months.js (same text; check DM2 pins it).
 */
(function (global) {
  "use strict";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";

  var MIDNIGHTS_POLL_MS = 300000;
  var KEEP_FAILS = 3;
  var DAYS = 31;
  var RECENT_N = 7;
  var C_GREEN = "#6ee7a8";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var OPACITY_STALE = 0.6;
  var SEP = " \u00b7 ";
  var EM = "\u2014";
  var TITLE = "Midnight meter readings \u00b7 read-only";
  var CAPTION = "Meter energy reading stored at each Lisbon midnight (the API's snapshots). Readings only: not daily use, no totals, no euros.";
  var TOOLTIP = "Midnight energy readings from the API's stored snapshots (read-only). A day with no snapshot shows no reading. Information only.";
  var LOADING = "loading\u2026";
  var E_OLD_API = "midnights needs magneto-api 0.120.0";
  var E_BAD = "midnights unavailable (bad payload)";
  var E_SCHEMA = "midnights: unsupported schema";
  var E_TIMEOUT = "midnights timeout";
  var E_UNREACH = "midnights unreachable";
  var E_WAIT = "no energy snapshots yet (FastAPI 503)";
  var E_TZ = "midnights unavailable (API timezone, HTTP 503)";
  var LABEL = "midnights";
  var HTTP_RE = /^midnights unavailable \(HTTP ([1-5]\d\d)\)$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var AS_OF_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
  var T_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/;
  var WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var BODY_KEYS = ["schema_version", "as_of", "today", "days_requested", "stored", "days", "totals"];
  var ROW_KEYS = ["date", "wh", "kwh", "t", "late"];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 9007199254740991; }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function formatDayShort(ymd) {
    if (typeof ymd !== "string" || !YMD_RE.test(ymd)) return null;
    var n = Number(ymd.slice(5, 7));
    var d = Number(ymd.slice(8, 10));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    return d + " " + MONTH_NAMES[n - 1];
  }
  function formatDayLong(ymd) {
    var short = formatDayShort(ymd);
    if (!short || typeof ymd !== "string") return null;
    return short + " " + ymd.slice(0, 4);
  }
  function asOfClock(asOf) {
    if (typeof asOf !== "string" || !AS_OF_RE.test(asOf)) return null;
    return asOf.slice(11, 16);
  }

  /** YYYY-MM-DD that is a real calendar day, else null. Returns a UTC ms. */
  function ymdMs(s) {
    if (typeof s !== "string" || !YMD_RE.test(s)) return null;
    var ms = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    var d = new Date(ms);
    if (d.getUTCFullYear() !== Number(s.slice(0, 4)) || d.getUTCMonth() !== Number(s.slice(5, 7)) - 1 || d.getUTCDate() !== Number(s.slice(8, 10))) return null;
    return ms;
  }
  function ymdOf(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  /** Reading in kWh, one decimal, half-up from the integer Wh (no float rounding): 5354392 -> "5354.4". */
  function fmtKwh1(wh) {
    var tenths = Math.floor((wh + 50) / 100);
    return Math.floor(tenths / 10) + "." + (tenths % 10);
  }
  /** Exact reading, three decimals, same digits as the API's kwh: 5169920 -> "5169.920". */
  function fmtKwh3(wh) {
    var r = wh % 1000;
    return Math.floor(wh / 1000) + "." + (r < 10 ? "00" : r < 100 ? "0" : "") + r;
  }
  function dayLabel(ymd) {
    var ms = ymdMs(ymd);
    var short = formatDayShort(ymd);
    if (ms === null || !short) return null;
    return WEEK[new Date(ms).getUTCDay()] + " " + short;
  }

  function bad() { return { ok: false, code: 200, error: E_BAD }; }

  /** API or picked body -> {ok:true, view} or {ok:false, code:200, error}. Missing key, wrong kind, a gap or an
   * inconsistent count -> E_BAD (schema_version other than 1 -> E_SCHEMA). Extra keys are ignored. */
  function normalizeMidnights(body) {
    if (!obj(body)) return bad();
    for (var i = 0; i < BODY_KEYS.length; i++) if (!(BODY_KEYS[i] in body)) return bad();
    if (body.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    var todayMs = ymdMs(body.today);
    if (todayMs === null) return bad();
    if (asOfClock(body.as_of) === null) return bad();
    if (body.days_requested !== DAYS) return bad();
    var st = body.stored;
    if (!obj(st) || !intGe0(st.count)) return bad();
    var firstMs = ymdMs(st.first_day);
    var lastMs = ymdMs(st.last_day);
    if (firstMs === null || lastMs === null || firstMs > lastMs || lastMs > todayMs) return bad();
    if (!Array.isArray(body.days) || body.days.length !== DAYS) return bad();
    var rows = [];
    var present = 0;
    var late = 0;
    for (var k = 0; k < DAYS; k++) {
      var r = body.days[k];
      if (!obj(r)) return bad();
      for (var j = 0; j < ROW_KEYS.length; j++) if (!(ROW_KEYS[j] in r)) return bad();
      if (r.date !== ymdOf(todayMs - (DAYS - 1 - k) * 86400000)) return bad();
      if (r.wh === null) {
        if (r.kwh !== null || r.t !== null || r.late !== null) return bad();
        rows.push({ date: r.date, wh: null, t: null, late: null });
        continue;
      }
      if (!intGe0(r.wh) || !fin(r.kwh) || Math.abs(r.kwh - r.wh / 1000) > 0.0006) return bad();
      if (typeof r.t !== "string" || !T_RE.test(r.t) || typeof r.late !== "boolean") return bad();
      if (ymdMs(r.t.slice(0, 10)) === null) return bad();
      present += 1;
      if (r.late) late += 1;
      rows.push({ date: r.date, wh: r.wh, t: r.t, late: r.late });
    }
    var tot = body.totals;
    if (!obj(tot) || tot.present !== present || tot.missing !== DAYS - present || tot.late !== late) return bad();
    if (st.count < present) return bad();
    return {
      ok: true,
      view: {
        today: body.today, asOf: body.as_of, requested: DAYS,
        stored: { count: st.count, first: st.first_day, last: st.last_day },
        rows: rows, totals: { present: present, missing: DAYS - present, late: late },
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

  function createMidnightsState() {
    return { data: null, error: null, code: null, fails: 0, seen: false, acceptedMono: null, acceptedWall: null, everGood: false };
  }

  function clockOf(now) {
    if (now && fin(now.mono) && fin(now.wall)) return { mono: now.mono, wall: now.wall };
    var mono = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    return { mono: mono, wall: Date.now() };
  }

  /** input: {ok:true, body} or {ok:false, code, error?} or {ok:false, code:0, kind:"token_unset"} or null.
   * 401 drops last good at once. Bad payload, schema, 404, 500, the 503 waiting / timezone answers and a missing token
   * do not keep (the data on screen would be wrong or gone). Timeout, unreachable and 502/503/504 keep for KEEP_FAILS polls. */
  function stepMidnights(prev, input, now) {
    var p = prev || createMidnightsState();
    var clock = clockOf(now);
    if (input && input.ok === true) input = normalizeMidnights(input.body);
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

  function toneColor(tone) { return tone === "green" ? C_GREEN : C_GREY; }

  /** One display row from a validated row. All text is built here from validated numbers and date text. */
  function buildRow(r, today) {
    var label = dayLabel(r.date);
    var isToday = r.date === today;
    var head = label + (isToday ? SEP + "today" : "");
    var longDay = formatDayLong(r.date);
    if (r.wh === null) {
      var gone = isToday ? "no reading yet" : "no reading";
      return {
        key: r.date, label: head, value: EM, note: gone, muted: true,
        title: r.date + SEP + gone, aria: longDay + ", " + gone,
      };
    }
    var m = T_RE.exec(r.t);
    var tDay = m[1];
    var tHm = m[2];
    var note = null;
    if (tDay !== r.date) note = "read " + tHm + " on " + (formatDayShort(tDay) || tDay);
    else if (r.late) note = "late, read " + tHm;
    var exact = fmtKwh3(r.wh);
    return {
      key: r.date, label: head, value: fmtKwh1(r.wh) + " kWh", note: note, muted: false,
      title: r.date + SEP + exact + " kWh" + SEP + r.wh + " Wh" + SEP + "read " + r.t,
      aria: longDay + ", " + exact + " kWh" + (note ? ", " + note : ""),
    };
  }

  function blank(stateKey, message, extra) {
    var e = extra || {};
    return {
      title: TITLE, stateKey: stateKey, greyed: false, tone: "grey", pill: null, recent: [], older: [], olderLabel: null,
      message: message, footer: null, stored: null, kept: null, lastGood: e.lastGood || null, caption: CAPTION, tooltip: TOOLTIP,
      aria: TITLE + ": " + (e.aria || message),
    };
  }

  function keptFooter(s, nowMono) {
    var err = s.error || E_UNREACH;
    var when = fin(s.acceptedWall) ? fmtHmsMs(s.acceptedWall) : "none";
    var ageS = 0;
    if (fin(s.acceptedMono) && fin(nowMono)) ageS = Math.max(0, Math.round((nowMono - s.acceptedMono) / 1000));
    return err + SEP + "last good " + when + SEP + ageS + " s ago";
  }

  function footerOf(v) {
    var bits = [v.totals.missing + " missing"];
    if (v.totals.late > 0) bits.push(v.totals.late + " late");
    var clock = asOfClock(v.asOf);
    bits.push(clock === null ? "as of " + EM : "as of " + clock);
    return bits.join(SEP);
  }

  /** state -> card model. nowMono is the webview monotonic clock (performance.now) used for the kept age.
   * Rows are newest first (today on top); the API sends them oldest first. */
  function buildMidnightsCard(state, nowMono) {
    var s = state || createMidnightsState();
    var d = s.data;
    if (!s.seen) return blank("loading", LOADING, { aria: "loading" });
    if (!d) {
      var err = s.error || E_UNREACH;
      if (err === UNAUTH || s.code === 401) return blank("unauth", UNAUTH, { aria: UNAUTH });
      if (err === E_WAIT) return blank("waiting", E_WAIT, { aria: E_WAIT });
      var lastGood = s.everGood && fin(s.acceptedWall) ? "last good " + fmtHmsMs(s.acceptedWall) : null;
      return blank("error", err, { lastGood: lastGood, aria: err + (lastGood ? SEP + lastGood : "") });
    }
    var kept = !!s.error;
    var rows = [];
    for (var i = d.rows.length - 1; i >= 0; i--) rows.push(buildRow(d.rows[i], d.today));
    var empty = d.totals.present === 0;
    var pill = d.totals.present + " of " + d.requested + " days";
    var footer = footerOf(d);
    var storedLine = d.stored.count + " stored" + SEP + (formatDayLong(d.stored.first) || d.stored.first) + " to " + (formatDayLong(d.stored.last) || d.stored.last);
    var keptLine = kept ? keptFooter(s, nowMono) : null;
    var recent = empty ? [] : rows.slice(0, RECENT_N);
    var older = empty ? [] : rows.slice(RECENT_N);
    var message = empty ? "No midnight reading in the last " + d.requested + " days. Newest stored: " + (formatDayLong(d.stored.last) || d.stored.last) + "." : null;
    var ariaBits = [pill, empty ? message : "newest " + rows[0].aria, footer, storedLine];
    if (keptLine) ariaBits.push(keptLine);
    return {
      title: TITLE, stateKey: kept ? "kept" : (empty ? "empty" : "ok"), greyed: kept, tone: empty ? "grey" : "green", pill: pill,
      recent: recent, older: older, olderLabel: older.length > 0 ? "Earlier " + older.length + " days" : null,
      message: message, footer: footer, stored: storedLine, kept: keptLine, lastGood: null,
      caption: CAPTION, tooltip: TOOLTIP, aria: TITLE + ": " + ariaBits.join(SEP),
    };
  }

  /** Own setTimeout chain (never the 12 s tick): fetch at start, then every MIDNIGHTS_POLL_MS; paused while hidden;
   * one fetch on visible; out-of-order replies dropped. */
  function createMidnightsController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || clockOf;
    var state = createMidnightsState();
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
      state = stepMidnights(state, input, now);
      opts.onCard(buildMidnightsCard(state, now.mono), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, MIDNIGHTS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  /**
   * Rust {code, body, reason}, or null when invoke rejected, -> the value stepMidnights reads (the web proxy's
   * result shapes, lib/magneto.ts fetchMidnights). Reason-first. Success is only reason === null with a 200 object
   * body. Any other reason, including a missing one, stays null (unreachable, keepable).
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
      return { ok: false, code: n, error: "midnights unavailable (HTTP " + n + ")" };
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
    var li = el(doc, "li", r.muted ? "md-row md-muted" : "md-row md-num");
    li.setAttribute("title", r.title);
    li.setAttribute("aria-label", r.aria);
    li.appendChild(el(doc, "span", "md-label", r.label));
    li.appendChild(el(doc, "span", "md-value", r.value));
    if (r.note) li.appendChild(el(doc, "span", "md-note", r.note));
    return li;
  }

  function listEl(doc, rows, label) {
    var ul = el(doc, "ul", "md-list");
    ul.setAttribute("aria-label", label);
    for (var i = 0; i < rows.length; i++) ul.appendChild(rowEl(doc, rows[i]));
    return ul;
  }

  /** Draw into #midnights. Text nodes only. An identical card writes nothing. The one <details> only folds the
   * older rows (all rows stay in the DOM), as on the web card. */
  function renderMidnightsCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._mdKey === key) return false;
    host._mdKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    host.setAttribute("data-tone", card.tone || "");
    host.setAttribute("title", card.tooltip || TOOLTIP);
    var h2 = host.querySelector("#midnights-title");
    if (h2) h2.textContent = card.title;
    var pill = host.querySelector(".md-pill");
    if (pill) {
      pill.textContent = card.pill || "";
      pill.hidden = !card.pill;
      pill.className = "md-pill " + (card.tone === "green" ? "md-green" : "md-grey");
    }
    var cap = host.querySelector(".md-caption");
    if (cap) cap.textContent = card.caption;
    var body = host.querySelector(".md-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var kids = [];
    if (card.recent.length > 0) {
      var data = el(doc, "div", card.greyed ? "md-data md-dim" : "md-data");
      data.appendChild(listEl(doc, card.recent, "Midnight readings, newest first"));
      if (card.older.length > 0) {
        var det = el(doc, "details", "md-older");
        det.appendChild(el(doc, "summary", "md-sum", card.olderLabel));
        det.appendChild(listEl(doc, card.older, "Earlier midnight readings, newest first"));
        data.appendChild(det);
      }
      kids.push(data);
    }
    if (card.message) {
      var bad = card.stateKey === "error" || card.stateKey === "unauth";
      kids.push(el(doc, "p", card.stateKey === "loading" ? "md-msg md-loading" : (bad ? "md-msg md-err" : "md-msg"), card.message));
    }
    if (card.lastGood) kids.push(el(doc, "p", "md-foot", card.lastGood));
    if (card.footer) kids.push(el(doc, "p", "md-foot", card.footer));
    if (card.stored) kids.push(el(doc, "p", "md-foot", card.stored));
    if (card.kept) kids.push(el(doc, "p", "md-foot", card.kept));
    body.replaceChildren.apply(body, kids);
    return true;
  }

  global.Midnights = {
    MIDNIGHTS_POLL_MS: MIDNIGHTS_POLL_MS,
    KEEP_FAILS: KEEP_FAILS,
    DAYS: DAYS,
    RECENT_N: RECENT_N,
    C_GREEN: C_GREEN,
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
    formatDayShort: formatDayShort,
    formatDayLong: formatDayLong,
    asOfClock: asOfClock,
    fmtKwh1: fmtKwh1,
    fmtKwh3: fmtKwh3,
    dayLabel: dayLabel,
    normalizeMidnights: normalizeMidnights,
    safeError: safeError,
    keepable: keepable,
    createMidnightsState: createMidnightsState,
    stepMidnights: stepMidnights,
    buildMidnightsCard: buildMidnightsCard,
    keptFooter: keptFooter,
    toneColor: toneColor,
    fromInvoke: fromInvoke,
    renderMidnightsCard: renderMidnightsCard,
    createMidnightsController: createMidnightsController,
  };
})(typeof window !== "undefined" ? window : globalThis);
