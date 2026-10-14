/**
 * v0.87 — calm offline banner (pure model + DOM renderer). textContent / createElement only —
 * never innerHTML. Display only; inputs come from the Rust command fetch_offline_status.
 */
(function (global) {
  var OFFLINE_POLL_MS = 30000;
  var RAISE_S = 120;
  var CLEAR_S = 60;
  var RAISE_POLLS = 2;
  var C_AMBER = "#f0d78c";
  var C_MUTED = "#9ca3af";
  var UNAVAILABLE = "status unavailable";
  var SEP = " · ";
  var MYSTIQUE_LEAVES = ["power_w", "voltage_v", "current_a", "frequency_hz", "energy_wh"];

  function finiteAge(v) {
    return typeof v === "number" && isFinite(v) ? Math.max(0, v) : null;
  }

  /** Benje v0.87: FRESHEST Mystique leaf (min of non-null ages); all null → null. */
  function mystiqueAge(liveAges) {
    var best = null;
    if (!liveAges || typeof liveAges !== "object") return null;
    for (var i = 0; i < MYSTIQUE_LEAVES.length; i++) {
      var a = finiteAge(liveAges[MYSTIQUE_LEAVES[i]]);
      if (a != null && (best == null || a < best)) best = a;
    }
    return best;
  }

  function sabretoothAge(liveAges) {
    return liveAges && typeof liveAges === "object" ? finiteAge(liveAges.dht) : null;
  }

  function formatOfflineFor(ageS) {
    if (ageS == null) return "offline";
    var mins = Math.floor(ageS / 60);
    if (mins < 1) return "offline";
    if (mins < 60) return "offline " + mins + " min";
    return "offline " + Math.floor(mins / 60) + " h";
  }

  function newDevice() {
    return { offline: false, streak: 0, age: null };
  }

  function createOfflineState() {
    return { mystique: newDevice(), sabretooth: newDevice(), unavailable: false, seen: false };
  }

  /** bad → streak++ (raise at RAISE_POLLS); good → clear at once; otherwise hold. */
  function stepDevice(prev, age, bad, good) {
    var d = { offline: prev.offline, streak: prev.streak, age: age };
    if (bad) {
      d.streak = prev.streak + 1;
      if (d.streak >= RAISE_POLLS) d.offline = true;
    } else {
      d.streak = 0;
      if (good) d.offline = false;
    }
    return d;
  }

  /**
   * One poll. input: {ok:true, live_age_s:{...}, sabretooth_status:"online"|"offline"|null} | {ok:false}
   * Error/401 → frozen state + unavailable (no flip, no streak change).
   */
  function stepOffline(state, input) {
    if (!input || input.ok !== true) {
      return {
        mystique: state.mystique,
        sabretooth: state.sabretooth,
        unavailable: true,
        seen: true,
      };
    }
    var ages = input.live_age_s;
    var mAge = mystiqueAge(ages);
    var sAge = sabretoothAge(ages);
    var st = input.sabretooth_status;
    var m = stepDevice(
      state.mystique,
      mAge,
      mAge != null && mAge >= RAISE_S,
      mAge != null && mAge < CLEAR_S,
    );
    var s = stepDevice(
      state.sabretooth,
      sAge,
      st === "offline" || (sAge != null && sAge >= RAISE_S),
      (st === "online" && (sAge == null || sAge < CLEAR_S)) ||
        (st !== "offline" && sAge != null && sAge < CLEAR_S),
    );
    return { mystique: m, sabretooth: s, unavailable: false, seen: true };
  }

  /** {tokens:[{text, amber}], visible} — names muted, "offline N" amber, never red. */
  function buildOfflineLine(state) {
    var tokens = [];
    var parts = [
      ["Mystique", state.mystique],
      ["Sabretooth", state.sabretooth],
    ];
    for (var i = 0; i < parts.length; i++) {
      var d = parts[i][1];
      if (!d.offline) continue;
      if (tokens.length) tokens.push({ text: SEP, amber: false });
      tokens.push({ text: parts[i][0] + " ", amber: false });
      tokens.push({ text: formatOfflineFor(d.age), amber: true });
    }
    if (state.unavailable) {
      if (tokens.length) tokens.push({ text: SEP, amber: false });
      tokens.push({ text: UNAVAILABLE, amber: false });
    }
    var text = tokens.map(function (t) { return t.text; }).join("");
    return { tokens: tokens, visible: tokens.length > 0, text: text };
  }

  /**
   * v0.88: render into the always-mounted live region (role=status, aria-live=polite).
   * Empty → ZERO space (height/margin/padding 0). Identical text → no DOM write (no re-announce).
   * Only "offline N min" is amber. textContent / createElement only.
   */
  function renderOfflineLine(host, line) {
    if (!host) return false;
    var visible = !!(line && line.visible);
    var text = visible ? line.text : "";
    if (host.__offlineText === text) return false;
    host.__offlineText = text;
    host.replaceChildren();
    host.setAttribute("data-offline-banner", "1");
    host.style.fontSize = "0.8rem";
    host.style.fontVariantNumeric = "tabular-nums";
    host.style.padding = "0";
    host.style.border = "0";
    if (!visible) {
      host.setAttribute("data-empty", "1");
      host.style.margin = "0";
      host.style.height = "0";
      host.style.overflow = "hidden";
      return true;
    }
    host.removeAttribute("data-empty");
    host.style.margin = "-0.25rem 0 0.75rem";
    host.style.height = "";
    host.style.overflow = "";
    for (var i = 0; i < line.tokens.length; i++) {
      var t = line.tokens[i];
      var span = document.createElement("span");
      span.textContent = t.text;
      span.style.color = t.amber ? C_AMBER : C_MUTED;
      span.style.opacity = t.amber ? "1" : "0.55";
      host.appendChild(span);
    }
    return true;
  }

  global.OfflineBanner = {
    OFFLINE_POLL_MS: OFFLINE_POLL_MS,
    RAISE_S: RAISE_S,
    CLEAR_S: CLEAR_S,
    RAISE_POLLS: RAISE_POLLS,
    C_AMBER: C_AMBER,
    C_MUTED: C_MUTED,
    UNAVAILABLE: UNAVAILABLE,
    MYSTIQUE_LEAVES: MYSTIQUE_LEAVES,
    mystiqueAge: mystiqueAge,
    sabretoothAge: sabretoothAge,
    formatOfflineFor: formatOfflineFor,
    createOfflineState: createOfflineState,
    stepOffline: stepOffline,
    buildOfflineLine: buildOfflineLine,
    renderOfflineLine: renderOfflineLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
