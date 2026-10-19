/**
 * v1.29 (R1-desktop) — read-only Relays card (window.RelayState). Display only.
 * v1.32: + panel selector (box_mode) ported line for line from magneto-web lib/relays.mjs @ 29e4bc6
 * (sha256 bc172c3e9b99371a4e03105328c1fc53b94b45c7b4082a8c7f1ca66d3ec9264c).
 * The model block between the MODEL markers is ported line for line from magneto-web lib/relays.mjs @ d564dc4
 * (sha256 5e79786521c403ee730ef2238781ff48d12409bdf77c9d437c9063f75c1c594d); pinned by the shared golden
 * scripts/fixtures/relays-golden.json. Plus: fromInvoke (the Rust command's {code, body, timeout} → the
 * web fetcher's result) and a textContent / createElement renderer. Never innerHTML; no controls.
 */
(function (global) {
  "use strict";
  // ---- MODEL (verbatim web lib/relays.mjs) ----
  var RELAYS_POLL_MS = 10000; // own setTimeout chain: never the 12 s tick, never magneto-refresh
  var RELAY_IDS = ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"];
  var C_ON = "#e5e7eb";
  var C_ACCENT = "#7dd3fc";
  var C_MUTED = "#9ca3af";
  var C_GREY = "#6b7280";
  var C_AMBER = "#f0d78c";
  var OPACITY_STALE = 0.6;
  var DASH = "\u2014";
  var SEP = " \u00b7 ";
  var HONEST = "Reported by board" + SEP + "coil not verified";
  var SRC_LIVE = "live";
  var SRC_RETAINED = "last known (retained)";
  var UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var TOOLTIP = "Relay state as reported by Sabretooth over MQTT (read-only). The API cannot see whether the board is armed, so ON/OFF is the board's report, not a measured coil.";

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }

  /** API body → {ok:true, status, linkDown, relays[16]} or {ok:false, error}. Strict: 16 ids in order. */
  function normalizeRelays(body) {
    if (!body || typeof body !== "object" || !Array.isArray(body.relays) || body.relays.length !== 16) {
      return { ok: false, code: 200, error: "relay state unavailable (bad payload)" };
    }
    var out = [];
    for (var i = 0; i < 16; i++) {
      var e = body.relays[i];
      if (!e || e.id !== RELAY_IDS[i] || typeof e.name !== "string") {
        return { ok: false, code: 200, error: "relay state unavailable (bad payload)" };
      }
      var st = e.state === "ON" || e.state === "OFF" ? e.state : "unknown";
      out.push({ id: e.id, name: e.name.slice(0, 24), state: st, lastSeenT: fin(e.last_seen_t) ? e.last_seen_t : null,
        retained: e.from_retained === true, stale: e.stale !== false || st === "unknown" });
    }
    var status = body.status === "online" || body.status === "offline" ? body.status : null;
    var res = { ok: true, status: status, linkDown: body.status_link_down === true, relays: out };
    // v1.31: box selector (api 0.108.0). Key added ONLY when the body carries box_mode, so every
    // v1.27-shaped body normalises byte-identically (shared desktop golden, v1.29).
    if (Object.prototype.hasOwnProperty.call(body, "box_mode")) res.box = normalizeBoxMode(body.box_mode);
    return res;
  }

  // ---- v1.31: panel selector (box_mode) ----
  var BOX_MODES = ["manual", "auto", "invalid", "unknown"];
  var BOX_TITLE = "Panel selector";
  var BOX_TOOLTIP = "Panel Manual/Auto selector as reported by Sabretooth (two inputs, read-only). Manual is the panel hand switch that overrides everything. There are no per-relay switches. The API cannot see coils, so this line says nothing about whether a coil is energised.";
  function onOff(v) { return v === "ON" || v === "OFF" ? v : null; }

  /** box_mode → {mode, manual, auto, stale}. A mode the two bits cannot produce is shown as unknown. */
  function normalizeBoxMode(bm) {
    if (!bm || typeof bm !== "object") return { mode: "unknown", manual: null, auto: null, stale: true };
    var m = onOff(bm.manual), a = onOff(bm.auto);
    var mode = BOX_MODES.indexOf(bm.mode) >= 0 ? bm.mode : "unknown";
    var fits = mode === "unknown" ||
      (mode === "manual" && m === "ON" && a === "OFF") ||
      (mode === "auto" && a === "ON" && m === "OFF") ||
      (mode === "invalid" && m != null && m === a);
    return { mode: fits ? mode : "unknown", manual: m, auto: a, stale: bm.stale !== false };
  }

  /**
   * state → {title, word, sub, mode, stale, lit:{manual, auto}, aria} | null (no data yet).
   * Stale (API stale, status not online, link down, fetch error, or an API without box_mode) dims and
   * keeps the last value. Never a per-relay claim; never says the selector gates a coil.
   */
  function buildBoxLine(state) {
    var s = state || createRelaysState();
    var d = s.data;
    if (!d) return null;
    var b = d.box || { mode: "unknown", manual: null, auto: null, stale: true };
    var stale = b.stale || !!s.error || d.linkDown || d.status !== "online";
    var word, sub;
    if (b.mode === "manual") { word = "Manual"; sub = "panel hand switch" + SEP + "overrides everything"; }
    else if (b.mode === "auto") { word = "Auto"; sub = "panel selector on auto"; }
    else if (b.mode === "invalid") { word = "invalid (both/neither)"; sub = b.manual === "ON" ? "manual ON + auto ON" : "manual OFF + auto OFF"; }
    else { word = "unknown"; sub = d.box ? "selector not reported since connect" : "selector not served by this API"; }
    // invalid both ON lights both segments, invalid both OFF lights none (both/neither)
    var both = b.mode === "invalid" && b.manual === "ON";
    var lit = { manual: b.mode === "manual" || both, auto: b.mode === "auto" || both };
    var aria = BOX_TITLE + ": " + word + SEP + sub + (stale ? ", stale, last known" : "") + ", reported by board";
    var staleText = stale ? (b.mode === "unknown" ? "STALE" : "STALE" + SEP + "last known") : null;
    return { title: BOX_TITLE, word: word, sub: sub, mode: b.mode, stale: stale, staleText: staleText, lit: lit, aria: aria };
  }

  function createRelaysState() {
    return { data: null, error: null, code: null, seen: false };
  }

  /** input: normalized result ({ok:true,...} | {ok:false, code, error}) or null (fetch threw). */
  function stepRelays(prev, input) {
    var p = prev || createRelaysState();
    if (!input || input.ok !== true) {
      var code = input && fin(input.code) ? input.code : 0;
      var err = code === 401 ? UNAUTH : (input && typeof input.error === "string" ? input.error : "relay state unreachable");
      return { data: p.data, error: err, code: code, seen: true };
    }
    return { data: input, error: null, code: 200, seen: true };
  }

  function fmtAge(s) {
    if (!fin(s) || s < 0) return null;
    if (s < 60) return Math.floor(s) + " s";
    if (s < 3600) return Math.floor(s / 60) + " min";
    if (s < 86400) return Math.floor(s / 3600) + " h";
    return Math.floor(s / 86400) + " d";
  }

  /**
   * → {title, honest, banner:{text, tone:"amber"|"muted"}|null, summary, cells[16], greyed, empty}.
   * cell: {id, name, state, word, src, age, stale, aria}. Wording stays "reported by board"; never claims the coil state.
   */
  function buildRelayCard(state, nowS) {
    var s = state || createRelaysState();
    var d = s.data;
    var banner = null;
    if (!d) {
      var text = s.seen ? (s.error || "relay state unavailable") : "relay state …";
      return { title: "Relays", honest: HONEST, banner: { text: text, tone: s.error ? "amber" : "muted" }, summary: "", cells: [], greyed: false, empty: true };
    }
    var forceStale = !!s.error || d.linkDown || d.status !== "online";
    if (s.error) banner = { text: s.error + SEP + "showing last known", tone: "amber" };
    else if (d.linkDown) banner = { text: "API link to broker down" + SEP + "last known, all stale", tone: "amber" };
    else if (d.status === "offline") banner = { text: "Sabretooth offline" + SEP + "last known, all stale", tone: "amber" };
    else if (d.status == null) banner = { text: "Sabretooth status unknown" + SEP + "all stale", tone: "muted" };
    var on = 0, off = 0, unk = 0, stale = 0, unverified = 0;
    var cells = d.relays.map(function (r) {
      var st = forceStale || r.stale;
      if (r.state === "ON") on++; else if (r.state === "OFF") off++; else unk++;
      if (st) stale++;
      if (!forceStale && r.stale && r.state !== "unknown") unverified++;
      var known = r.state !== "unknown";
      var src = known ? (r.retained ? SRC_RETAINED : SRC_LIVE) : null;
      var age = known && r.lastSeenT != null ? fmtAge(nowS - r.lastSeenT) : null;
      var word = known ? r.state : DASH;
      var aria = r.name + ": " + (known ? r.state : "unknown") + (src ? ", " + src : "") + (age ? ", seen " + age + " ago" : "") + (st ? ", stale" : "") + ", reported by board";
      return { id: r.id, name: r.name, state: r.state, word: word, src: src, age: age, stale: st, aria: aria };
    });
    if (!banner && unk === 16) banner = { text: "no relay state reported yet", tone: "muted" };
    else if (!banner && unverified > 0) banner = { text: unverified + " not re-reported since reconnect" + SEP + "stale until the board republishes", tone: "muted" };
    var summary = on + " ON" + SEP + off + " OFF" + (unk ? SEP + unk + " unknown" : "") + (stale ? SEP + stale + " stale" : "");
    return { title: "Relays", honest: HONEST, banner: banner, summary: summary, cells: cells, greyed: forceStale, empty: false };
  }

  /** Own setTimeout chain (never the 12 s tick): fetch at start, then every RELAYS_POLL_MS; paused while hidden. */
  function createRelaysController(opts) {
    var doc = opts.doc || null;
    var setT = opts.setTimeoutFn || setTimeout;
    var clearT = opts.clearTimeoutFn || clearTimeout;
    var now = opts.nowFn || function () { return Date.now() / 1000; };
    var state = createRelaysState();
    var timer;
    var seq = 0;
    var stopped = false;
    var hidden = function () { return !!(doc && doc.hidden); };
    var poll = async function () {
      var id = ++seq;
      var input;
      try { input = await opts.fetchFn(); } catch (e) { input = null; }
      if (id !== seq || stopped) return;
      state = stepRelays(state, input);
      opts.onCard(buildRelayCard(state, now()), state);
    };
    var schedule = function () {
      clearT(timer);
      if (stopped || hidden()) return;
      timer = setT(async function () {
        if (stopped || hidden()) return;
        await poll();
        schedule();
      }, RELAYS_POLL_MS);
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

  var UNAUTH_TEXT = UNAUTH;

  /** Rust fetch_sabretooth_relays → exactly what web lib/magneto.ts fetchSabretoothRelays returns. */
  function fromInvoke(r) {
    if (!r || typeof r !== "object") return { ok: false, code: 0, error: "relay state unreachable" };
    var code = typeof r.code === "number" ? r.code : null;
    if (code == null) return { ok: false, code: 0, error: r.timeout === true ? "relay state timeout" : "relay state unreachable" };
    if (code === 401) return { ok: false, code: 401, error: UNAUTH_TEXT };
    if (code !== 200) return { ok: false, code: code, error: "relay state unavailable (HTTP " + code + ")" };
    return normalizeRelays(r.body);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** textContent / createElement only. Identical card → no DOM write. Returns true when it wrote. */
  function renderRelayCard(host, card) {
    if (!host || !card) return false;
    var key = JSON.stringify(card);
    if (host.__relayKey === key) return false;
    host.__relayKey = key;
    if (card.greyed) host.setAttribute("data-greyed", "1");
    else host.removeAttribute("data-greyed");
    var sum = host.querySelector(".relay-sum");
    if (sum) sum.textContent = card.summary || "";
    var ban = host.querySelector(".relay-banner");
    if (ban) {
      ban.textContent = card.banner ? card.banner.text : "";
      ban.hidden = !card.banner;
      ban.style.color = card.banner && card.banner.tone === "amber" ? C_AMBER : C_MUTED;
    }
    var list = host.querySelector(".relay-grid");
    if (!list) return true;
    list.replaceChildren();
    list.hidden = card.empty;
    for (var i = 0; i < card.cells.length; i++) {
      var x = card.cells[i];
      var li = el("li", x.stale ? "relay-cell stale" : "relay-cell");
      li.setAttribute("data-relay", x.id);
      li.setAttribute("data-state", x.state);
      if (x.stale) li.setAttribute("data-stale", "1");
      li.setAttribute("aria-label", x.aria);
      li.style.borderLeftColor = x.state === "ON" ? C_ACCENT : x.state === "OFF" ? "#3b4652" : "#2a3540";
      li.style.opacity = x.stale ? String(OPACITY_STALE) : "1";
      var nm = el("div", "relay-name", x.name); nm.setAttribute("aria-hidden", "true"); li.appendChild(nm);
      var w = el("div", "relay-word", x.word); w.setAttribute("aria-hidden", "true");
      w.style.color = x.state === "ON" ? C_ON : x.state === "OFF" ? C_MUTED : C_GREY;
      if (x.stale) w.appendChild(el("span", "relay-stale", "STALE"));
      li.appendChild(w);
      var sub = el("div", "relay-sub", x.src ? x.src + (x.age ? " \u00b7 " + x.age : "") : "never reported");
      sub.setAttribute("aria-hidden", "true"); li.appendChild(sub);
      list.appendChild(li);
    }
    return true;
  }

  /** v1.32: panel selector strip, mirrors web v1.31 app/relay-state-card.tsx. createElement / textContent only. */
  function renderBoxLine(host, line) {
    if (!host) return false;
    var key = JSON.stringify(line);
    if (host.__boxKey === key) return false;
    host.__boxKey = key;
    host.replaceChildren();
    host.hidden = !line;
    if (!line) return true;
    host.className = line.stale ? "box-line stale" : "box-line";
    host.setAttribute("data-box-mode", line.mode);
    if (line.stale) host.setAttribute("data-stale", "1"); else host.removeAttribute("data-stale");
    host.setAttribute("aria-label", line.aria);
    host.setAttribute("title", BOX_TOOLTIP);
    host.style.opacity = line.stale ? String(OPACITY_STALE) : "1";
    var t = el("span", "box-title", line.title); t.setAttribute("aria-hidden", "true"); host.appendChild(t);
    var seg = el("span", "box-seg" + (line.mode === "invalid" ? " invalid" : line.mode === "unknown" ? " unknown" : ""));
    seg.setAttribute("aria-hidden", "true");
    seg.appendChild(el("span", line.lit.manual ? "lit" : "", "Manual"));
    seg.appendChild(el("span", line.lit.auto ? "lit" : "", "Auto"));
    host.appendChild(seg);
    var w = el("span", "box-word", line.word); w.setAttribute("aria-hidden", "true");
    w.style.color = line.mode === "invalid" ? C_AMBER : line.mode === "unknown" ? C_GREY : C_ON;
    host.appendChild(w);
    var sub = el("span", "box-sub", line.sub); sub.setAttribute("aria-hidden", "true"); host.appendChild(sub);
    if (line.staleText) { var st = el("span", "box-stale", line.staleText); st.setAttribute("aria-hidden", "true"); host.appendChild(st); }
    return true;
  }

  global.RelayState = {
    RELAYS_POLL_MS: RELAYS_POLL_MS, RELAY_IDS: RELAY_IDS, HONEST: HONEST, SRC_LIVE: SRC_LIVE, SRC_RETAINED: SRC_RETAINED,
    UNAUTH: UNAUTH, TOOLTIP: TOOLTIP, normalizeRelays: normalizeRelays, createRelaysState: createRelaysState,
    stepRelays: stepRelays, fmtAge: fmtAge, buildRelayCard: buildRelayCard, createRelaysController: createRelaysController,
    fromInvoke: fromInvoke, renderRelayCard: renderRelayCard,
    BOX_TITLE: BOX_TITLE, BOX_TOOLTIP: BOX_TOOLTIP, normalizeBoxMode: normalizeBoxMode, buildBoxLine: buildBoxLine, renderBoxLine: renderBoxLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
