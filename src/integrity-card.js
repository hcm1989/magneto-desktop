/**
 * v1.73 — Mystique energy integrity card (window.IntegrityCard). Display only: no button,
 * no write, no MQTT. GET /telemetry/mystique/ingest runs in Rust (fetch_mystique_integrity);
 * the token never reaches the webview. Texts are a closed map. The card does not use ErrText.safe.
 * Model follows the v1.72 contract (r3c): same rows, same "ago" rule, same 8 reasons.
 */
(function (global) {
  "use strict";
  var INTEGRITY_POLL_MS = 30000;
  var KEEP_FAILS = 3;
  var C_GREEN = "#6ee7a8";
  var C_AMBER = "#f0d78c";
  var C_MUTED = "#9ca3af";
  var C_NUM = "#e5e7eb";
  var OPACITY_GREYED = 0.6;
  var TITLE = "MYSTIQUE // ENERGY INTEGRITY";
  var SEP = " . ";
  var DASH = "--";
  var CELL_CAP = 999999;
  var FUTURE_S = 5;
  var UPTIME_CAP_DAYS = 9999;
  var LABEL = "ingest integrity";
  var TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var E_TIMEOUT = LABEL + " timeout";
  var E_UNREACH = LABEL + " unreachable";
  var E_BAD = LABEL + " unavailable (bad payload)";
  var E_UNKNOWN = LABEL + " unavailable";
  var E_OLD = LABEL + ": needs a newer magneto-api";
  var LOADING = "loading...";
  var INTEGRITY_REASONS = [
    "token_unset",
    "timeout",
    "unreachable",
    "unauthorized",
    "not_found",
    "http_error",
    "bad_json",
    "bad_payload",
  ];
  var REASON_SET = Object.create(null);
  for (var ri = 0; ri < INTEGRITY_REASONS.length; ri++) REASON_SET[INTEGRITY_REASONS[ri]] = true;

  var CELLS = [
    ["P", "power_w"],
    ["V", "voltage_v"],
    ["A", "current_a"],
    ["Hz", "frequency_hz"],
    ["Wh", "energy_wh"],
    ["T", "dht_temperature_c"],
    ["RH", "dht_humidity_pct"],
  ];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function plain(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  /** Finite whole number >= 0, or null. -0 counts as 0. Same test as the cells. */
  function whole(v) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return null;
    return v === 0 ? 0 : v;
  }

  function cellOf(v) {
    var n = whole(v);
    if (n === null) return { text: DASH, amber: false, hot: false };
    if (n > CELL_CAP) return { text: "999999+", amber: true, hot: true };
    return { text: String(n), amber: n > 0, hot: n > 0 };
  }

  function numText(v) {
    var n = whole(v);
    return n === null ? DASH : String(n);
  }

  function deltaText(v) {
    if (typeof v !== "number" || !Number.isInteger(v)) return DASH;
    if (v === 0) return "+0";
    return v > 0 ? "+" + v : String(v);
  }

  function whText(v) {
    if (typeof v !== "number" || !Number.isInteger(v)) return DASH;
    return String(v === 0 ? 0 : v);
  }

  function reasonWord(v) {
    return v === "decrease" || v === "jump" ? v : "other";
  }

  function gapText(v) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return DASH;
    if (Number.isInteger(v)) return String(v === 0 ? 0 : v);
    return String(Math.round(v * 1000) / 1000);
  }

  function absorbedWord(v) {
    if (v === true) return "absorbed";
    if (v === false) return "not absorbed";
    return DASH;
  }

  function stepText(v) {
    if (typeof v !== "number" || !Number.isInteger(v)) return DASH;
    return String(v === 0 ? 0 : v);
  }

  /** Buckets: under 1 h in minutes, then hours, then days. A non-finite value is 0. Above 9999 d is "up --". */
  function formatUp(uptimeS) {
    var s = fin(uptimeS) ? Math.max(0, uptimeS) : 0;
    var days = Math.floor(s / 86400);
    if (days > UPTIME_CAP_DAYS) return "up " + DASH;
    if (s < 3600) return "up " + Math.floor(s / 60) + " m";
    var hours = Math.floor((s % 86400) / 3600);
    if (days > 0) return hours > 0 ? "up " + days + " d " + hours + " h" : "up " + days + " d";
    return "up " + hours + " h";
  }

  /** ago = boot_t + uptime_s - t. More than 5 s in the future is "--". 0..5 s in the future is "0 s ago". */
  function formatAgo(boot, uptime, t) {
    if (!fin(boot) || !fin(uptime) || !fin(t)) return DASH;
    var future = t - (boot + uptime);
    if (!Number.isFinite(future)) return DASH;
    if (future > FUTURE_S) return DASH;
    if (future >= 0) return "0 s ago";
    var sec = Math.floor(boot + uptime - t);
    if (sec < 60) return sec + " s ago";
    var mins = Math.floor(sec / 60);
    if (mins < 60) return mins + " m ago";
    var hours = Math.floor(sec / 3600);
    if (hours < 24) return hours + " h ago";
    return Math.floor(sec / 86400) + " d ago";
  }

  function httpLine(status) {
    if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) {
      return LABEL + " unavailable (HTTP " + status + ")";
    }
    return E_UNKNOWN;
  }

  /** Closed map. A non-null reason is decided before code is read. Never an API or thrown string. */
  function errorText(input) {
    if (input == null || typeof input !== "object") return E_UNREACH;
    var reason = input.reason;
    if (typeof reason !== "string" || !REASON_SET[reason]) return E_UNKNOWN;
    if (reason === "token_unset") return TOKEN_UNSET;
    if (reason === "timeout") return E_TIMEOUT;
    if (reason === "unreachable") return E_UNREACH;
    if (reason === "unauthorized") return UNAUTH;
    if (reason === "not_found") return E_OLD;
    if (reason === "http_error") return httpLine(input.status);
    if (reason === "bad_json" || reason === "bad_payload") return E_BAD;
    return E_UNKNOWN;
  }

  function failKind(input) {
    if (input == null || typeof input !== "object") return "unreachable";
    var reason = input.reason;
    if (typeof reason !== "string" || !REASON_SET[reason]) return "unavailable";
    if (reason === "bad_json") return "bad_payload";
    return reason;
  }

  /**
   * API body to rows. A missing, negative or non-integer counter is "--".
   * A reject above 999999 is "999999+" and counts as > 0. Unknown keys are dropped.
   */
  function normalizeIntegrity(body) {
    var b = plain(body) ? body : {};
    var rejects = plain(b.nonfinite_rejects) ? b.nonfinite_rejects : {};
    var cells = [];
    var hot = false;
    var allZero = true;
    for (var i = 0; i < CELLS.length; i++) {
      var label = CELLS[i][0];
      var key = CELLS[i][1];
      var present = Object.prototype.hasOwnProperty.call(rejects, key);
      var cell = cellOf(present ? rejects[key] : undefined);
      cells.push({ label: label, text: cell.text, amber: cell.amber });
      if (cell.hot) hot = true;
      if (!(present && whole(rejects[key]) === 0)) allZero = false;
    }
    var reb = plain(b.rebaseline) ? b.rebaseline : null;
    var countRaw = reb ? reb.count : undefined;
    var countN = whole(countRaw);
    if (countN !== null && countN > 0) hot = true;
    if (countN !== 0) allZero = false;
    var hold = plain(b.coarse_hold) ? b.coarse_hold : null;
    var msgN = hold ? whole(hold.messages) : null;
    var epN = hold ? whole(hold.episodes) : null;
    if (msgN !== null && msgN > 0) hot = true;
    if (epN !== null && epN > 0) hot = true;
    if (msgN !== 0) allZero = false;
    if (epN !== 0) allZero = false;

    var tick = hot ? "EVENTS" : allZero ? "CLEAN" : "PARTIAL";
    var lines = [];
    var last = reb && plain(reb.last) ? reb.last : null;
    var rebText = "REBASELINE " + numText(countRaw);
    if (last) {
      rebText += SEP + "last " + reasonWord(last.reason) + " " + deltaText(last.delta_wh) +
        " Wh (" + whText(last.from_wh) + " -> " + whText(last.to_wh) + " Wh) " +
        formatAgo(b.boot_t, b.uptime_s, last.t);
    }
    lines.push({ text: rebText, amber: countN !== null && countN > 0, muted: false });

    var holdText = "COARSE HOLD " + numText(hold ? hold.messages : undefined) + " msg / " +
      numText(hold ? hold.episodes : undefined) + " ep";
    if (hold && hold.last_t !== null && hold.last_t !== undefined) {
      holdText += SEP + "last " + formatAgo(b.boot_t, b.uptime_s, hold.last_t);
    }
    lines.push({ text: holdText, amber: epN !== null && epN > 0, muted: false });

    var fineSeen = b.fine_seen;
    if (fineSeen === true) lines.push({ text: "rEa+ FINE seen", amber: false, muted: false });
    else if (fineSeen === false) lines.push({ text: "rEa+ FINE not seen yet", amber: false, muted: true });
    else lines.push({ text: "rEa+ FINE " + DASH, amber: false, muted: true });

    var absorb = plain(b.last_absorb) ? b.last_absorb : null;
    if (absorb) {
      lines.push({
        text: "absorb " + stepText(absorb.step_wh) + " Wh gap " + gapText(absorb.gap_s) + " s " +
          absorbedWord(absorb.absorbed) + " " + formatAgo(b.boot_t, b.uptime_s, absorb.t),
        amber: false,
        muted: false,
      });
    }

    var lastTNull = !hold || hold.last_t === null || hold.last_t === undefined;
    var fresh = tick === "CLEAN" && fineSeen === false && !last && !absorb && lastTNull;
    if (fresh) {
      var secs = fin(b.uptime_s) ? Math.floor(Math.max(0, b.uptime_s)) : 0;
      lines.push({ text: "no events since API start (up " + secs + " s)", amber: false, muted: true });
    }

    var footer = "since API start" + SEP + formatUp(b.uptime_s) + SEP + "counters reset when the API restarts";
    var kind = fresh ? "empty" : tick === "CLEAN" ? "clean" : tick === "EVENTS" ? "events" : "partial";
    return { kind: kind, tick: tick, cells: cells, lines: lines, footer: footer };
  }

  function createIntegrityState() {
    return { data: null, error: null, fails: 0, seen: false, kind: null };
  }

  /** input: {ok:true, data} | {ok:false, status?, reason?} | null (invoke rejected). */
  function stepIntegrity(prev, input) {
    var p = prev || createIntegrityState();
    if (input && input.ok === true) {
      return { data: normalizeIntegrity(input.data), error: null, fails: 0, seen: true, kind: null };
    }
    var fails = p.fails + 1;
    var keep = !!(p.data && fails <= KEEP_FAILS);
    return {
      data: keep ? p.data : null,
      error: errorText(input),
      fails: fails,
      seen: true,
      kind: failKind(input),
    };
  }

  function tickColor(tick) {
    if (tick === "CLEAN") return C_GREEN;
    if (tick === "EVENTS") return C_AMBER;
    return C_MUTED;
  }

  function viewOf(state) {
    var s = state || createIntegrityState();
    var d = s.data;
    if (!s.seen) {
      return {
        title: TITLE, tick: "", tickColor: C_MUTED, cells: [], lines: [], footer: "",
        error: null, loading: true, loadingText: LOADING, empty: true, greyed: false,
        stateKey: "loading", aria: TITLE + ": loading",
      };
    }
    if (!d) {
      var err = s.error || E_UNREACH;
      return {
        title: TITLE, tick: "", tickColor: C_MUTED, cells: [], lines: [], footer: "",
        error: err, loading: false, loadingText: "", empty: true, greyed: false,
        stateKey: s.kind || "unavailable", aria: TITLE + ": " + err,
      };
    }
    var parts = [TITLE, d.tick];
    for (var i = 0; i < d.cells.length; i++) parts.push(d.cells[i].label + " " + d.cells[i].text);
    for (var j = 0; j < d.lines.length; j++) parts.push(d.lines[j].text);
    parts.push(d.footer);
    if (s.error) parts.push(s.error);
    return {
      title: TITLE, tick: d.tick, tickColor: tickColor(d.tick), cells: d.cells, lines: d.lines, footer: d.footer,
      error: s.error, loading: false, loadingText: "", empty: false, greyed: !!s.error,
      stateKey: d.kind, aria: parts.join(", "),
    };
  }

  /**
   * Pure model. A controller state (it has `seen`) draws that state, including loading.
   * Anything else is one Rust {code, body, reason} value, or null when invoke rejected,
   * drawn from a fresh card (no previous good row).
   */
  function buildIntegrityCard(input) {
    if (input && typeof input === "object" && Object.prototype.hasOwnProperty.call(input, "seen")) {
      return viewOf(input);
    }
    return viewOf(stepIntegrity(null, fromInvoke(input)));
  }

  /**
   * Rust {code, body, reason} or null -> the value stepIntegrity reads.
   * Reason-first: a non-null reason decides before code is read.
   * {code:200, body:null, reason:null} is bad_payload. Invoke rejected (null) stays null.
   */
  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return null;
    var reason = v.reason;
    var code = v.code;
    if (reason !== null && reason !== undefined) {
      return { ok: false, reason: reason, status: code };
    }
    if (code === 200) {
      var body = v.body;
      if (!plain(body) || typeof body.uptime_s !== "number" || !Number.isFinite(body.uptime_s)) {
        return { ok: false, reason: "bad_payload", status: 200 };
      }
      return { ok: true, data: body };
    }
    return { ok: false, reason: null, status: code };
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  function tickClass(tick) {
    if (tick === "CLEAN") return "ig-green";
    if (tick === "EVENTS") return "ig-amber";
    return "ig-muted";
  }

  function cellClass(text, amber) {
    if (amber) return "ig-amber";
    if (text === DASH) return "ig-muted";
    return "ig-green";
  }

  function lineClass(ln) {
    if (ln.amber) return "ig-amber";
    if (ln.muted) return "ig-muted";
    return "ig-num";
  }

  /** Draw into the static #mystique-integrity markup. Text nodes only. An identical card writes nothing. */
  function renderIntegrityCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._igKey === key) return false;
    host._igKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    var h2 = host.querySelector("#mystique-integrity-title");
    if (h2) h2.textContent = card.title;
    var tick = host.querySelector(".ig-tick");
    if (tick) {
      tick.textContent = card.tick || "";
      tick.hidden = !card.tick;
      tick.className = "ig-tick " + tickClass(card.tick);
    }
    var body = host.querySelector(".ig-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var kids = [];
    if (card.loading) {
      kids.push(el(doc, "p", "ig-msg ig-loading", card.loadingText));
    } else if (card.empty) {
      kids.push(el(doc, "p", "ig-msg", card.error));
    } else {
      var data = el(doc, "div", card.greyed ? "ig-data ig-dim" : "ig-data");
      data.setAttribute("aria-hidden", "true");
      var strip = el(doc, "div", "ig-strip");
      for (var i = 0; i < card.cells.length; i++) {
        var c = card.cells[i];
        var cell = el(doc, "div", "ig-cell");
        cell.appendChild(el(doc, "span", "ig-lab", c.label));
        cell.appendChild(el(doc, "span", "ig-n " + cellClass(c.text, c.amber), c.text));
        strip.appendChild(cell);
      }
      data.appendChild(strip);
      for (var j = 0; j < card.lines.length; j++) {
        data.appendChild(el(doc, "p", "ig-line " + lineClass(card.lines[j]), card.lines[j].text));
      }
      data.appendChild(el(doc, "p", "ig-foot", card.footer));
      kids.push(data);
      if (card.error) kids.push(el(doc, "p", "ig-err", card.error));
    }
    body.replaceChildren.apply(body, kids);
    return true;
  }

  /** Own 30 s chain. Paused while hidden. One fetch when shown again. Stale replies dropped. */
  function createIntegrityController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createIntegrityState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var raw;
      try { raw = await opts.fetchFn(); } catch (e) { raw = null; }
      if (id !== seq || stopped) return;
      state = stepIntegrity(state, fromInvoke(raw));
      opts.onCard(buildIntegrityCard(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, INTEGRITY_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  global.IntegrityCard = {
    INTEGRITY_POLL_MS: INTEGRITY_POLL_MS,
    KEEP_FAILS: KEEP_FAILS,
    C_GREEN: C_GREEN,
    C_AMBER: C_AMBER,
    C_MUTED: C_MUTED,
    C_NUM: C_NUM,
    OPACITY_GREYED: OPACITY_GREYED,
    TITLE: TITLE,
    INTEGRITY_REASONS: INTEGRITY_REASONS,
    TOKEN_UNSET: TOKEN_UNSET,
    UNAUTH: UNAUTH,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    E_BAD: E_BAD,
    E_UNKNOWN: E_UNKNOWN,
    E_OLD: E_OLD,
    LOADING: LOADING,
    normalizeIntegrity: normalizeIntegrity,
    createIntegrityState: createIntegrityState,
    stepIntegrity: stepIntegrity,
    buildIntegrityCard: buildIntegrityCard,
    fromInvoke: fromInvoke,
    renderIntegrityCard: renderIntegrityCard,
    createIntegrityController: createIntegrityController,
  };
})(typeof window !== "undefined" ? window : globalThis);
