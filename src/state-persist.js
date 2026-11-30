/**
 * v1.82 — read-only state-saving card (window.StatePersist). Display only: no button,
 * no write, no MQTT. GET /state/persist runs in Rust (fetch_state_persist); the token
 * never reaches the webview. Texts are the web card's constants. The card does not use ErrText.safe.
 *
 * The model and the 30 s controller are a port of magneto-web lib/state-persist.mjs
 * @ d7161d9320f8cd946e011d21e35061a39a542e44 (lines 7-355), minus pickStatePersist,
 * classId, classify and catchStatePersist. Those jobs are Rust's (11 keys and the
 * last_error category) and fromInvoke's (reason to the input stepStatePersist reads).
 * UNAUTH and TOKEN_UNSET are the errtext.js constants.
 */
(function (global) {
  "use strict";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";

  var STATE_PERSIST_POLL_MS = 30000;
  var KEEP_FAILS = 3;
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#f0d78c";
  var C_NUM = "#e5e7eb";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var OPACITY_STALE = 0.6;
  var SEP = " \u00b7 ";
  var TITLE = "State saving \u00b7 read-only";
  var OFF_LINE = "State saving is off on this API. Information only, not an error.";
  var FRESH_LINE = "no write yet this run";
  var OLD_WRITE = "no successful write for over 2 min";
  var RECOVERED = "recovered: last write ok";
  var SKIP_TIP = "Normally 0: every save has a new timestamp.";
  var E_OLD_API = "state saving needs magneto-api 0.119.0";
  var E_BAD = "state saving unavailable (bad payload)";
  var E_TIMEOUT = "state saving timeout";
  var E_UNREACH = "state saving unreachable";
  var TOOLTIP = "State saving counters from the API memory (read-only). Counts reset when the API restarts. Information only.";
  var LOADING = "loading\u2026";
  var KEYS = ["enabled", "interval_s", "writes_ok", "writes_failed", "skipped_unchanged", "bytes_last", "bytes_total", "last_write_t", "last_write_age_s", "last_error", "last_error_t"];
  var ID_TEXT = {
    permission: "permission denied",
    missing: "folder missing",
    notdir: "not a folder",
    os: "disk or system error",
    other: "other error",
  };
  var NF = new Intl.NumberFormat("en-GB");
  var HTTP_RE = /^state saving unavailable \(HTTP ([1-5]\d\d)\)$/;

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function intGe0(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /** Category id for a value the browser already holds (an id, or anything else → other). No class names. */
  function errorId(v) {
    if (v === null) return null;
    if (typeof v !== "string") return false;
    if (Object.prototype.hasOwnProperty.call(ID_TEXT, v)) return v;
    return "other";
  }


  function bad() { return { ok: false, code: 200, error: E_BAD }; }

  /** API or picked body → {ok:true, ...} or {ok:false, code:200, error}. Missing key or wrong kind → E_BAD.
   * Extra keys are ignored. I1: last_error is null exactly when last_error_t is null. */
  function normalizeStatePersist(body) {
    if (!obj(body)) return bad();
    for (var i = 0; i < KEYS.length; i++) if (!(KEYS[i] in body)) return bad();
    if (typeof body.enabled !== "boolean") return bad();
    if (!fin(body.interval_s) || body.interval_s <= 0) return bad();
    if (!intGe0(body.writes_ok) || !intGe0(body.writes_failed) || !intGe0(body.skipped_unchanged) || !intGe0(body.bytes_total)) return bad();
    if (!(body.bytes_last === null || intGe0(body.bytes_last))) return bad();
    if (!(body.last_write_t === null || (fin(body.last_write_t) && body.last_write_t > 0))) return bad();
    if (!(body.last_write_age_s === null || (fin(body.last_write_age_s) && body.last_write_age_s >= 0))) return bad();
    if (!(body.last_error_t === null || (fin(body.last_error_t) && body.last_error_t > 0))) return bad();
    var id = errorId(body.last_error);
    if (id === false) return bad();
    if ((body.last_error === null) !== (body.last_error_t === null)) return bad();
    return {
      ok: true,
      enabled: body.enabled,
      intervalS: body.interval_s,
      writesOk: body.writes_ok,
      writesFailed: body.writes_failed,
      skipped: body.skipped_unchanged,
      bytesLast: body.bytes_last,
      bytesTotal: body.bytes_total,
      lastWriteT: body.last_write_t,
      lastWriteAgeS: body.last_write_age_s,
      errorId: id,
      lastErrorT: body.last_error_t,
    };
  }


  /** Error texts the card may show: fixed strings only (a proxy body can never inject text). */
  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    if (input && input.kind === "token_unset") return TOKEN_UNSET;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_TIMEOUT || e === E_UNREACH || e === TOKEN_UNSET) return e;
    if (HTTP_RE.test(e)) return e;
    return E_UNREACH;
  }

  function keepable(input, err) {
    if (!input) return true;
    if (input.kind === "token_unset") return false;
    var code = fin(input.code) ? input.code : 0;
    if (code === 401) return false;
    if (err === TOKEN_UNSET || err === E_BAD || err === E_OLD_API || err === UNAUTH) return false;
    if (err === E_TIMEOUT || err === E_UNREACH) return true;
    var m = HTTP_RE.exec(err);
    if (!m) return false;
    var n = Number(m[1]);
    return n === 502 || n === 503 || n === 504;
  }

  function createStatePersistState() {
    return { data: null, error: null, code: null, fails: 0, seen: false, acceptedMono: null, acceptedWall: null, everGood: false };
  }

  function clockOf(now) {
    if (now && fin(now.mono) && fin(now.wall)) return { mono: now.mono, wall: now.wall };
    var mono = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
    return { mono: mono, wall: Date.now() };
  }

  /** input: {ok:true, body} or {ok:false, code, error?} or {ok:false, code:0, kind:"token_unset"} or null.
   * now (optional): {mono, wall} so tests can drive the kept-age clock. A 401 drops last good at once.
   * Bad payload, 404, 500 and a missing token do not keep. Timeout, unreachable and 502/503/504 keep for KEEP_FAILS polls. */
  function stepStatePersist(prev, input, now) {
    var p = prev || createStatePersistState();
    var clock = clockOf(now);
    if (input && input.ok === true) input = normalizeStatePersist(input.body);
    if (input && input.ok === true) {
      return {
        data: input, error: null, code: 200, fails: 0, seen: true,
        acceptedMono: clock.mono, acceptedWall: clock.wall, everGood: true,
      };
    }
    var code = input && fin(input.code) ? input.code : 0;
    var err = safeError(input);
    if (code === 401) {
      return { data: null, error: UNAUTH, code: 401, fails: KEEP_FAILS + 1, seen: true, acceptedMono: null, acceptedWall: null, everGood: false };
    }
    if (!keepable(input, err)) {
      return {
        data: null, error: err, code: code, fails: KEEP_FAILS + 1, seen: true,
        acceptedMono: null, acceptedWall: p.acceptedWall, everGood: p.everGood,
      };
    }
    var fails = p.fails + 1;
    var drop = fails > KEEP_FAILS || !p.data;
    return {
      data: drop ? null : p.data,
      error: err,
      code: code,
      fails: fails,
      seen: true,
      acceptedMono: drop ? null : p.acceptedMono,
      acceptedWall: p.acceptedWall,
      everGood: p.everGood,
    };
  }

  function fmtInterval(s) {
    if (Number.isInteger(s)) return "every " + s + " s";
    var t = Math.round(s * 10) / 10;
    if (Number.isInteger(t)) return "every " + t + " s";
    return "every " + t.toFixed(1) + " s";
  }

  function fmtBytes(n) {
    if (n === null) return "none";
    if (n < 1000) return NF.format(n) + " B";
    if (n < 1000000) return (Math.round(n / 100) / 10).toFixed(1) + " kB";
    return (Math.round(n / 100000) / 10).toFixed(1) + " MB";
  }

  function fmtHmsMs(ms) {
    var d = new Date(ms);
    return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function fmtHmsS(s) {
    if (s === null) return "none";
    return fmtHmsMs(s * 1000);
  }

  function fmtAge(s) {
    if (!fin(s) || s < 0) return null;
    if (s < 120) return Math.round(s) + " s";
    var totalMin = Math.round(s / 60);
    if (totalMin < 60) return totalMin + " min";
    var h = Math.floor(totalMin / 60);
    var m = totalMin - h * 60;
    return h + " h " + m + " min";
  }

  function line(text, muted, title) {
    return { text: text, muted: !!muted, title: title || null };
  }

  function toneColor(tone) {
    if (tone === "green") return C_GREEN;
    if (tone === "amber") return C_AMBER;
    return C_GREY;
  }

  function blank(stateKey, message, extra) {
    var e = extra || {};
    return {
      title: TITLE, stateKey: stateKey, greyed: false, tone: "grey", pill: null, lines: [],
      message: message, footer: null, lastGood: e.lastGood || null, tooltip: TOOLTIP,
      aria: TITLE + ": " + (e.aria || message),
    };
  }

  /**
   * state → card model. nowMono is the browser monotonic clock (performance.now) used for the kept age.
   * No API string is interpolated; last_error is a category id mapped to a fixed phrase.
   */
  function buildStatePersistCard(state, nowMono) {
    var s = state || createStatePersistState();
    var d = s.data;
    if (!s.seen) return blank("loading", LOADING, { aria: "loading" });
    if (!d) {
      var err = s.error || E_UNREACH;
      if (err === UNAUTH || s.code === 401) return blank("unauth", UNAUTH, { aria: UNAUTH });
      var lastGood = s.everGood && fin(s.acceptedWall) ? "last good " + fmtHmsMs(s.acceptedWall) : null;
      var ariaErr = err + (lastGood ? SEP + lastGood : "");
      return blank("error", err, { lastGood: lastGood, aria: ariaErr });
    }
    var kept = !!s.error;
    var lines = [];
    var ariaBits = [];
    if (!d.enabled) {
      ariaBits.push("off", OFF_LINE);
      var off = {
        title: TITLE, stateKey: kept ? "kept" : "disabled", greyed: kept, tone: "grey", pill: "off", lines: [],
        message: OFF_LINE, footer: null, lastGood: null, tooltip: TOOLTIP, aria: "",
      };
      if (kept) off.footer = keptFooter(s, nowMono);
      off.aria = TITLE + ": " + ariaBits.join(SEP) + (off.footer ? SEP + off.footer : "");
      return off;
    }
    var amber = d.errorId !== null;
    var pill = amber ? "last write failed" : "on";
    var tone = amber ? "amber" : "green";
    lines.push(line(fmtInterval(d.intervalS), false, null));
    lines.push(line("Writes " + NF.format(d.writesOk) + " ok", false, null));
    lines.push(line(d.writesFailed === 0 ? "\u00b7 " + NF.format(0) + " failed" : "\u00b7 " + NF.format(d.writesFailed) + " failed since API start", false, null));
    if (d.writesFailed > 0 && d.errorId === null) lines.push(line(RECOVERED, true, null));
    lines.push(line("Skipped (unchanged) " + NF.format(d.skipped), false, SKIP_TIP));
    lines.push(line("Last size " + fmtBytes(d.bytesLast), d.bytesLast === null, null));
    lines.push(line("Written since API start " + fmtBytes(d.bytesTotal), false, null));
    var age = d.lastWriteT === null ? null : fmtAge(d.lastWriteAgeS);
    var writeLine = "Last write " + fmtHmsS(d.lastWriteT) + (age === null ? "" : " (" + age + " ago at fetch)");
    lines.push(line(writeLine, d.lastWriteT === null, null));
    if (d.writesOk === 0 && d.lastWriteT === null) lines.push(line(FRESH_LINE, true, null));
    if (d.writesOk > 0 && fin(d.lastWriteAgeS) && d.lastWriteAgeS > 150) lines.push(line(OLD_WRITE, true, null));
    var errText = d.errorId === null ? "none" : (ID_TEXT[d.errorId] || ID_TEXT.other);
    lines.push(line("Last error: " + errText, d.errorId === null, null));
    if (d.errorId !== null) lines.push(line("at " + fmtHmsS(d.lastErrorT), true, null));
    for (var i = 0; i < lines.length; i++) ariaBits.push(lines[i].text);
    var footer = kept ? keptFooter(s, nowMono) : null;
    if (footer) ariaBits.push(footer);
    return {
      title: TITLE, stateKey: kept ? "kept" : "ok", greyed: kept, tone: tone, pill: pill, lines: lines,
      message: null, footer: footer, lastGood: null, tooltip: TOOLTIP,
      aria: TITLE + ": " + pill + SEP + ariaBits.join(SEP),
    };
  }

  function keptFooter(s, nowMono) {
    var err = s.error || E_UNREACH;
    var when = fin(s.acceptedWall) ? fmtHmsMs(s.acceptedWall) : "none";
    var ageS = 0;
    if (fin(s.acceptedMono) && fin(nowMono)) ageS = Math.max(0, Math.round((nowMono - s.acceptedMono) / 1000));
    return err + SEP + "last good " + when + SEP + ageS + " s ago";
  }

  /** Own setTimeout chain (never the 12 s tick): fetch at start, then every STATE_PERSIST_POLL_MS; paused
   * while hidden; one fetch on visible; out-of-order replies dropped. */
  function createStatePersistController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var nowFn = opts.nowFn || clockOf;
    var state = createStatePersistState();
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
      state = stepStatePersist(state, input, now);
      opts.onCard(buildStatePersistCard(state, now.mono), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, STATE_PERSIST_POLL_MS);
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
   * Rust {code, body, reason}, or null when invoke rejected, -> the value stepStatePersist reads.
   * Reason-first. Success is only reason === null with a 200 object body.
   * Any other reason, including a missing one, stays null (unreachable, keepable).
   */
  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
    var reason = v.reason;
    if (reason === "token_unset") return { ok: false, code: 0, kind: "token_unset" };
    if (reason === "timeout") return { ok: false, code: 0, error: E_TIMEOUT };
    if (reason === "unreachable") return { ok: false, code: 0, error: E_UNREACH };
    if (reason === "unauthorized") return { ok: false, code: 401 };
    if (reason === "not_found") return { ok: false, code: 404, error: E_OLD_API };
    if (reason === "http_error") {
      var n = fin(v.code) ? v.code : 0;
      return { ok: false, code: n, error: "state saving unavailable (HTTP " + n + ")" };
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

  function toneClass(tone) {
    if (tone === "green") return "sp-green";
    if (tone === "amber") return "sp-amber";
    return "sp-grey";
  }

  /** Draw into #state-persist. Text nodes only. An identical card writes nothing. */
  function renderStatePersistCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._spKey === key) return false;
    host._spKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    host.setAttribute("data-tone", card.tone || "");
    var h2 = host.querySelector("#state-persist-title");
    if (h2) h2.textContent = card.title;
    var pill = host.querySelector(".sp-pill");
    if (pill) {
      pill.textContent = card.pill || "";
      pill.hidden = !card.pill;
      pill.className = "sp-pill " + toneClass(card.tone);
    }
    var body = host.querySelector(".sp-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var kids = [];
    if (card.lines.length > 0) {
      var data = el(doc, "div", card.greyed ? "sp-data sp-dim" : "sp-data");
      data.setAttribute("aria-hidden", "true");
      for (var i = 0; i < card.lines.length; i++) {
        var ln = card.lines[i];
        var p = el(doc, "p", ln.muted ? "sp-line sp-muted" : "sp-line sp-num", ln.text);
        if (ln.title) p.setAttribute("title", ln.title);
        data.appendChild(p);
      }
      kids.push(data);
    }
    if (card.message) {
      kids.push(el(doc, "p", card.stateKey === "loading" ? "sp-msg sp-loading" : "sp-msg", card.message));
    }
    if (card.lastGood) kids.push(el(doc, "p", "sp-line sp-muted", card.lastGood));
    if (card.footer) kids.push(el(doc, "p", "sp-foot sp-muted", card.footer));
    body.replaceChildren.apply(body, kids);
    return true;
  }

  global.StatePersist = {
    STATE_PERSIST_POLL_MS: STATE_PERSIST_POLL_MS,
    KEEP_FAILS: KEEP_FAILS,
    C_GREEN: C_GREEN,
    C_AMBER: C_AMBER,
    C_NUM: C_NUM,
    C_MUTED: C_MUTED,
    C_GREY: C_GREY,
    OPACITY_STALE: OPACITY_STALE,
    TITLE: TITLE,
    UNAUTH: UNAUTH,
    TOKEN_UNSET: TOKEN_UNSET,
    OFF_LINE: OFF_LINE,
    FRESH_LINE: FRESH_LINE,
    OLD_WRITE: OLD_WRITE,
    RECOVERED: RECOVERED,
    SKIP_TIP: SKIP_TIP,
    E_OLD_API: E_OLD_API,
    E_BAD: E_BAD,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    TOOLTIP: TOOLTIP,
    LOADING: LOADING,
    KEYS: KEYS,
    normalizeStatePersist: normalizeStatePersist,
    safeError: safeError,
    keepable: keepable,
    createStatePersistState: createStatePersistState,
    stepStatePersist: stepStatePersist,
    buildStatePersistCard: buildStatePersistCard,
    keptFooter: keptFooter,
    toneColor: toneColor,
    fromInvoke: fromInvoke,
    renderStatePersistCard: renderStatePersistCard,
    createStatePersistController: createStatePersistController,
  };
})(typeof window !== "undefined" ? window : globalThis);
