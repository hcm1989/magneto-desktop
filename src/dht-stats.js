/**
 * v1.52 — read-only Sabretooth DHT 1 h / 24 h card (window.DhtStats), Sabretooth group after "Sabretooth DHT",
 * before Relays. Display only: no button, link, input, tabindex or click handler. GET
 * /telemetry/sabretooth/dht/stats runs in Rust (fetch_sabretooth_dht_stats, src-tauri/src/lib.rs); the token
 * never reaches the webview. C1: a 503 shows `waiting` with no values and no keep-last-good.
 * (a) MODEL: magneto-web lib/dht-stats.mjs lines 11-253 @ 9d76ccc6 (file sha256 1ad4955f…7393), copied line for
 *     line with two spaces of indent, EXCEPT the four D1 lines :19, :27, :28, :142 (paper §5.3): one-decimal
 *     live values exist, so "1 °C / 1 % steps" and the whole-number tooltip sentence are dropped and the fmtV
 *     comment is reworded (fmtV itself is verbatim). The import at :9 is the one `var {…} = global.LinkHealth`
 *     line below; the export at :254-257 is the global.DhtStats object. scripts/check-dht-stats.mjs pins the
 *     de-indented block with that 4-line allow-list (P) and replays scripts/fixtures/leaf-dht-golden.json (G).
 * (b) fromInvoke: the Rust {code, body, timeout} → the web /api/dht-stats result (web lib/magneto.ts:1033-1050),
 *     including 503 → E_WAIT before the generic non-200 branch.
 * (c) renderDhtStatsCard: createElement / textContent only; texts from web app/sabretooth-dht-stats-card.tsx:88-128
 *     @ 9d76ccc6; colours are CSS classes in index.html's one <style>. Needs link-health.js loaded first.
 */
(function (global) {
  "use strict";
  var { KEEP_FAILS, C_NUM, C_MUTED, C_GREY, OPACITY_STALE, UNAUTH, parseIso, fmtTime, fmtDur } = global.LinkHealth; // = web :9 import from ./link-health.mjs
  // ---- MODEL (verbatim web lib/dht-stats.mjs) ----
  var DHT_STATS_POLL_MS = 30000; // own setTimeout chain: never the 12 s tick, never magneto-refresh
  var DHT_OLD_S = 30; // = the API's DHT TTL (api:app/mqtt_cache.py:183 DEFAULT_STALE_TTL_S); display only
  var SEP = " \u00b7 ";
  var DASH = "\u2014";
  var TITLE = "Sabretooth DHT \u00b7 1 h / 24 h";
  var WAITING = "waiting for the first live DHT sample";
  var NO_SAMPLES = "no samples in this window";
  var CAP_NOTE = "(memory cap reached)";
  var RESOLUTION = "DHT11 \u00b7 panel air at the sensor, not room";
  var E_OLD_API = "DHT stats need magneto-api 0.112.0";
  var E_BAD = "DHT stats unavailable (bad payload)";
  var E_SCHEMA = "DHT stats: unsupported schema";
  var E_TIMEOUT = "DHT stats timeout";
  var E_UNREACH = "DHT stats unreachable";
  var E_WAIT = "no live dht samples yet"; // server → client marker for the 503; never shown (WAITING is)
  var TOOLTIP = "Sabretooth DHT stats from the API's memory (read-only). Only live samples (retain=0) count; " +
    "everything resets when the API restarts. " +
    "A DHT11 reading is the air at the sensor inside the panel, not room ambient. " +
    "The heat line is display only: nothing acts on it.";
  var WINDOWS = [["1h", "1 h"], ["24h", "24 h"]];
  var FIELDS = [["temperature_c", "\u00b0C"], ["humidity_pct", "%RH"]];

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function cnt(v) { return typeof v === "number" && Number.isInteger(v) && v >= 0; }
  function finOrNull(v) { return v === null || fin(v); }
  function ageOrNull(v) { return v === null || (fin(v) && v >= 0); }
  function isoOrNull(v) { return v === null || !!parseIso(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  function normField(f) {
    if (!obj(f) || !cnt(f.samples) || !finOrNull(f.min) || !finOrNull(f.max) || !finOrNull(f.mean) ||
      !isoOrNull(f.min_at) || !isoOrNull(f.max_at)) return null;
    if (f.samples === 0) return { samples: 0, min: null, minAt: null, max: null, maxAt: null, mean: null };
    if (f.min === null || f.max === null || f.mean === null) return null;
    return { samples: f.samples, min: f.min, minAt: f.min_at, max: f.max, maxAt: f.max_at, mean: f.mean };
  }

  function normWindow(w) {
    if (!obj(w) || !cnt(w.window_s) || !fin(w.covered_s) || typeof w.complete !== "boolean" || !ageOrNull(w.max_gap_s)) return null;
    var t = normField(w.temperature_c), h = normField(w.humidity_pct);
    if (!t || !h) return null;
    return { windowS: w.window_s, coveredS: w.covered_s, complete: w.complete, maxGapS: w.max_gap_s, temperature_c: t, humidity_pct: h };
  }

  /** API body → {ok:true, ...} or {ok:false, code:200, error}. Strict on every consumed field (paper §3.2 C). */
  function normalizeDhtStats(body) {
    if (!obj(body)) return { ok: false, code: 200, error: E_BAD };
    if (body.schema_version !== 1) return { ok: false, code: 200, error: E_SCHEMA };
    var c = body.counter, a = body.api_mqtt, l = body.last, w = body.windows, r = body.ring;
    if (!obj(c) || !obj(a) || !obj(l) || !obj(w) || !obj(r) || !parseIso(c.start) || typeof c.memory_only !== "boolean" ||
      (a.link !== "up" && a.link !== "down") || !ageOrNull(a.down_for_s) || !finOrNull(l.temperature_c) ||
      !finOrNull(l.humidity_pct) || !ageOrNull(l.age_s) || typeof r.truncated_24h !== "boolean" ||
      !(r.cap === undefined || cnt(r.cap))) return { ok: false, code: 200, error: E_BAD };
    var wins = {};
    for (var i = 0; i < WINDOWS.length; i++) {
      var nw = normWindow(w[WINDOWS[i][0]]);
      if (!nw) return { ok: false, code: 200, error: E_BAD };
      wins[WINDOWS[i][0]] = nw;
    }
    return {
      ok: true,
      asOf: typeof body.as_of === "string" ? body.as_of : null,
      start: c.start,
      memoryOnly: c.memory_only,
      linkDown: a.link === "down",
      downForS: a.down_for_s,
      temp: l.temperature_c,
      rh: l.humidity_pct,
      ageS: l.age_s,
      windows: wins,
      truncated: r.truncated_24h,
      cap: cnt(r.cap) ? r.cap : null,
      kept: cnt(r.kept_temperature_c) ? r.kept_temperature_c : null,
    };
  }

  /** The consumed fields of a raw API body, in the API's own shape (the server sends only these). */
  function pickDhtStats(body) {
    var c = body.counter, a = body.api_mqtt, l = body.last, r = body.ring;
    var windows = {};
    WINDOWS.forEach(function (x) {
      var w = body.windows[x[0]];
      var out = { window_s: w.window_s, covered_s: w.covered_s, complete: w.complete, max_gap_s: w.max_gap_s };
      FIELDS.forEach(function (f) {
        var v = w[f[0]];
        out[f[0]] = { samples: v.samples, min: v.min, min_at: v.min_at, max: v.max, max_at: v.max_at, mean: v.mean };
      });
      windows[x[0]] = out;
    });
    return {
      schema_version: body.schema_version, as_of: body.as_of,
      counter: { start: c.start, memory_only: c.memory_only },
      api_mqtt: { link: a.link, down_for_s: a.down_for_s },
      last: { temperature_c: l.temperature_c, humidity_pct: l.humidity_pct, age_s: l.age_s },
      windows: windows,
      ring: { cap: r.cap, kept_temperature_c: r.kept_temperature_c, truncated_24h: r.truncated_24h },
    };
  }

  /** Error texts the card may show: fixed strings only (a proxy body can never inject text). */
  function safeError(input) {
    var code = input && fin(input.code) ? input.code : 0;
    if (code === 401) return UNAUTH;
    var e = input && typeof input.error === "string" ? input.error : "";
    if (e === E_OLD_API || e === E_BAD || e === E_SCHEMA || e === E_TIMEOUT || e === E_UNREACH) return e;
    if (/^DHT stats unavailable \(HTTP [1-5]\d\d\)$/.test(e)) return e;
    return E_UNREACH;
  }

  function createDhtStatsState() {
    return { data: null, error: null, code: null, fails: 0, seen: false, waiting: false, lastAsOf: null };
  }

  /** input: the /api/dht-stats result ({ok:true, body} or {ok:false, code, error}) or null.
   * C1: a 503 clears the data at once (no keep-last-good), keeps only the last as_of time and does not count
   * toward KEEP_FAILS. Every other failure (W6) keeps the last good data for up to KEEP_FAILS polls. */
  function stepDhtStats(prev, input) {
    var p = prev || createDhtStatsState();
    var lastAsOf = p.data ? p.data.asOf : p.lastAsOf;
    if (input && input.ok === true) input = normalizeDhtStats(input.body);
    if (input && input.ok !== true && input.code === 503) {
      return { data: null, error: null, code: 503, fails: 0, seen: true, waiting: true, lastAsOf: lastAsOf };
    }
    if (!input || input.ok !== true) {
      var fails = p.fails + 1;
      return { data: fails > KEEP_FAILS ? null : p.data, error: safeError(input), code: input && fin(input.code) ? input.code : 0,
        fails: fails, seen: true, waiting: false, lastAsOf: lastAsOf };
    }
    return { data: input, error: null, code: 200, fails: 0, seen: true, waiting: false, lastAsOf: input.asOf };
  }

  /** D1: integers print as-is, anything else to 1 decimal. */
  function fmtV(x) { return x === null ? DASH : Number.isInteger(x) ? String(x) : x.toFixed(1); }
  function fmtMean(x) { return x === null ? DASH : x.toFixed(1); }

  function fieldRow(wkey, wlabel, fkey, flabel, d) {
    var w = d.windows[wkey], f = w[fkey];
    var label = wlabel + " " + flabel;
    var note = null;
    if (!w.complete) note = d.truncated ? CAP_NOTE : "since " + fmtTime(d.start, d.asOf) + ", building " + wlabel;
    if (f.samples === 0) return { label: label, text: NO_SAMPLES, note: note, grey: true };
    var times = fkey === "temperature_c";
    var text = "min " + fmtV(f.min) + (times ? " (" + fmtTime(f.minAt, d.asOf) + ")" : "") + SEP +
      "max " + fmtV(f.max) + (times ? " (" + fmtTime(f.maxAt, d.asOf) + ")" : "") + SEP + "mean " + fmtMean(f.mean);
    return { label: label, text: text, note: note, grey: false };
  }

  /** Heat hint (n1, n3): always "24 h max <max> °C · display only"; "—" when the 24 h window has no sample. */
  function heatText(d) {
    return "24 h max " + fmtV(d.windows["24h"].temperature_c.max) + " \u00b0C" + SEP + "display only";
  }

  function emptyCard(stateKey, message, error, loading) {
    return { title: TITLE, empty: true, waiting: stateKey === "waiting", greyed: false, stateKey: stateKey, word: "", tone: "grey",
      sub: "", marker: null, rows: [], gap: "", heat: "", api: "", apiDown: false, resolution: "", footer: "",
      message: message, error: error, loading: loading, tooltip: TOOLTIP, aria: TITLE + ": " + (message || error || "loading") };
  }

  /**
   * state → card model. Stale (link down or last.age_s > DHT_OLD_S) greys the big values and adds a marker.
   * No colour depends on a temperature: the heat line is muted at any value.
   */
  function buildDhtStatsCard(state) {
    var s = state || createDhtStatsState();
    var d = s.data;
    if (!d) {
      if (!s.seen) return emptyCard("loading", null, null, true);
      if (s.waiting) return emptyCard("waiting", WAITING + (s.lastAsOf ? SEP + "last update " + fmtTime(s.lastAsOf, null) : ""), null, false);
      return emptyCard("error", null, s.error || E_UNREACH, false);
    }
    var old = d.ageS !== null && d.ageS > DHT_OLD_S;
    var stale = d.linkDown || old;
    var marker = d.linkDown ? "STALE" + SEP + "API broker link down" + (d.downForS !== null ? " " + fmtDur(d.downForS) : "")
      : old ? "STALE" + SEP + "no live sample for " + fmtDur(d.ageS) : null;
    var word = fmtV(d.temp) + " \u00b0C" + SEP + fmtV(d.rh) + " %RH";
    var sub = d.ageS === null ? "" : "updated " + fmtDur(d.ageS) + " ago";
    var rows = [];
    WINDOWS.forEach(function (w) { FIELDS.forEach(function (f) { rows.push(fieldRow(w[0], w[1], f[0], f[1], d)); }); });
    var gap = "1 h " + (d.windows["1h"].maxGapS === null ? DASH : fmtDur(d.windows["1h"].maxGapS)) + SEP +
      "24 h " + (d.windows["24h"].maxGapS === null ? DASH : fmtDur(d.windows["24h"].maxGapS));
    var heat = heatText(d);
    var api = d.linkDown ? "down" + (d.downForS !== null ? " " + fmtDur(d.downForS) : "") : "up";
    var footer = (d.memoryOnly ? "memory only" + SEP : "") + "since " + fmtTime(d.start, d.asOf);
    var rhTimes = WINDOWS.map(function (w) {
      var f = d.windows[w[0]].humidity_pct;
      return f.samples ? "%RH " + w[1] + " min at " + fmtTime(f.minAt, d.asOf) + ", max at " + fmtTime(f.maxAt, d.asOf) : null;
    }).filter(Boolean);
    var off = (parseIso(d.asOf) || parseIso(d.start) || {}).off;
    var tooltip = TOOLTIP + (rhTimes.length ? " " + rhTimes.join("; ") + "." : "") +
      (d.cap !== null && d.kept !== null ? " Memory ring " + d.kept + "/" + d.cap + "." : "") +
      " Times: API clock, UTC" + (off || DASH) + " (offset from the API string).";
    var error = s.error ? s.error + SEP + "last update " + fmtTime(d.asOf, null) : null;
    var aria = TITLE + ": " + word + (sub ? " " + sub : "") + (marker ? "; " + marker : "") + "; " +
      rows.map(function (r) { return r.label + " " + r.text + (r.note ? SEP + r.note : ""); }).join("; ") +
      (rhTimes.length ? "; " + rhTimes.join("; ") : "") + "; largest gap " + gap + "; heat " + heat +
      "; API broker link " + api + "; " + RESOLUTION + (error ? "; " + error : "");
    return { title: TITLE, empty: false, waiting: false, greyed: !!s.error, stateKey: s.error ? "kept" : stale ? "ok-stale" : "ok",
      word: word, tone: stale ? "grey" : "num", sub: sub, marker: marker, rows: rows, gap: gap, heat: heat, api: api,
      apiDown: d.linkDown, resolution: RESOLUTION, footer: footer, message: null, error: error, loading: false,
      tooltip: tooltip, aria: aria };
  }

  /** Big-value colour: neutral number colour, grey when stale. Never red / amber / green, at any temperature. */
  function toneColor(tone) {
    return tone === "num" ? C_NUM : C_GREY;
  }

  /** Own setTimeout chain (never the 12 s tick): same shape as createLinkHealthController. */
  function createDhtStatsController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var state = createDhtStatsState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = null; }
      if (id !== seq || stopped) return;
      state = stepDhtStats(state, input);
      opts.onCard(buildDhtStatsCard(state), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, DHT_STATS_POLL_MS);
    };
    var kick = async function () { clearT(timer); await poll(); schedule(); };
    var onVis = function () { clearT(timer); if (!hidden()) void kick(); };
    return {
      start: async function () { if (doc) doc.addEventListener("visibilitychange", onVis); await kick(); },
      stop: function () { stopped = true; clearT(timer); if (doc) doc.removeEventListener("visibilitychange", onVis); },
      getState: function () { return state; },
    };
  }

  // ---- /MODEL ----

  // ---- renderer texts (web app/sabretooth-dht-stats-card.tsx @ 9d76ccc6 :93, :112, :116, :120) ----
  var LOADING = "loading…";
  var L_GAP = "Largest gap";
  var L_HEAT = "Heat";
  var L_API = "API ↔ broker";

  /**
   * Rust result {code, body, timeout} → the input stepDhtStats gets on web from /api/dht-stats.
   * Fixed texts only: never the API's detail, never a Rust or thrown message. 503 → E_WAIT (C1) is mapped
   * before the generic non-200 branch, as on web.
   */
  function fromInvoke(r) {
    if (!obj(r)) return { ok: false, code: 0, error: E_UNREACH };
    var code = r.code;
    if (code === null || code === undefined) return { ok: false, code: 0, error: r.timeout === true ? E_TIMEOUT : E_UNREACH };
    if (typeof code !== "number" || !Number.isInteger(code)) return { ok: false, code: 0, error: E_UNREACH };
    if (code === 401) return { ok: false, code: 401, error: UNAUTH };
    if (code === 404) return { ok: false, code: 404, error: E_OLD_API };
    if (code === 503) return { ok: false, code: 503, error: E_WAIT };
    if (code !== 200) return { ok: false, code: code, error: "DHT stats unavailable (HTTP " + code + ")" };
    var n = normalizeDhtStats(r.body === undefined ? null : r.body);
    return n.ok ? { ok: true, body: pickDhtStats(r.body) } : n;
  }

  function el(doc, tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  /**
   * Draw a card from buildDhtStatsCard into the static #dht-stats markup (index.html). An identical card
   * writes nothing. The error line sits outside the dimmed wrapper (web :126). A waiting card is never dimmed.
   */
  function renderDhtStatsCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host._dsKey === key) return false;
    host._dsKey = key;
    var doc = host.ownerDocument || global.document;
    host.setAttribute("title", card.empty ? TOOLTIP : card.tooltip);
    host.setAttribute("data-state", card.stateKey);
    host.setAttribute("data-greyed", card.greyed ? "1" : "0");
    var h2 = host.querySelector("#dht-stats-title");
    if (h2 && h2.textContent !== TITLE) h2.textContent = TITLE;
    var foot = host.querySelector(".ds-foot");
    if (foot) {
      foot.textContent = card.empty ? "" : card.footer;
      foot.hidden = !!card.empty;
    }
    var body = host.querySelector(".ds-body");
    if (!body) return false;
    body.setAttribute("aria-label", card.aria);
    var kids = [];
    if (card.empty) {
      var quiet = card.loading || card.waiting;
      var msg = el(doc, "p", quiet ? "ds-msg ds-quiet" : "ds-msg", card.loading ? LOADING : card.waiting ? card.message : card.error);
      msg.setAttribute("aria-hidden", "true");
      kids.push(msg);
    } else {
      var data = el(doc, "div", card.greyed ? "ds-data ds-dim" : "ds-data");
      data.setAttribute("aria-hidden", "true");
      var wr = el(doc, "div", "ds-wordrow");
      wr.appendChild(el(doc, "span", card.tone === "num" ? "ds-word ds-num" : "ds-word ds-grey", card.word));
      wr.appendChild(el(doc, "span", "ds-sub", card.sub));
      data.appendChild(wr);
      if (card.marker) data.appendChild(el(doc, "p", "ds-mark", card.marker));
      var row = function (label, valCls, text, note) {
        var d = el(doc, "div", "ds-row");
        d.appendChild(el(doc, "span", "ds-key", label));
        var v = el(doc, "span", valCls, text);
        if (note) {
          v.textContent = "";
          v.appendChild(doc.createTextNode(String(text)));
          v.appendChild(el(doc, "span", "ds-note", SEP + note));
        }
        d.appendChild(v);
        data.appendChild(d);
      };
      for (var i = 0; i < card.rows.length; i++) {
        var r = card.rows[i];
        row(r.label, r.grey ? "ds-val ds-greyval" : "ds-val", r.text, r.note);
      }
      row(L_GAP, "ds-val", card.gap, null);
      row(L_HEAT, "ds-val ds-heat", card.heat, null);
      row(L_API, card.apiDown ? "ds-val ds-greyval" : "ds-val", card.api, null);
      data.appendChild(el(doc, "p", "ds-res", card.resolution));
      kids.push(data);
      if (card.error) {
        var er = el(doc, "p", "ds-err", card.error);
        er.setAttribute("aria-hidden", "true");
        kids.push(er);
      }
    }
    body.replaceChildren.apply(body, kids);
    return true;
  }

  global.DhtStats = {
    DHT_STATS_POLL_MS: DHT_STATS_POLL_MS, DHT_OLD_S: DHT_OLD_S, KEEP_FAILS: KEEP_FAILS, C_NUM: C_NUM, C_MUTED: C_MUTED,
    C_GREY: C_GREY, OPACITY_STALE: OPACITY_STALE, TITLE: TITLE, UNAUTH: UNAUTH, WAITING: WAITING, NO_SAMPLES: NO_SAMPLES,
    CAP_NOTE: CAP_NOTE, RESOLUTION: RESOLUTION, E_OLD_API: E_OLD_API, E_BAD: E_BAD, E_SCHEMA: E_SCHEMA, E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH, E_WAIT: E_WAIT, TOOLTIP: TOOLTIP, normalizeDhtStats: normalizeDhtStats, pickDhtStats: pickDhtStats,
    safeError: safeError, createDhtStatsState: createDhtStatsState, stepDhtStats: stepDhtStats, buildDhtStatsCard: buildDhtStatsCard,
    toneColor: toneColor, createDhtStatsController: createDhtStatsController, fromInvoke: fromInvoke,
    renderDhtStatsCard: renderDhtStatsCard,
  };
})(typeof window !== "undefined" ? window : globalThis);
