/** v0.91 — today's peak power line (pure model + textContent render). Mirror of web lib/peak.mjs. */
(function () {
  var PEAK_POLL_MS = 60000;
  var DASH = "Peak today —";
  var C_MUTED = "#9ca3af";
  var OPACITY_FRESH = 0.65;
  var OPACITY_MUTED = 0.45;
  var HHMM_RE = /^\d{2}:\d{2}$/;

  /** <1000 W (rounded) as integer W, else kW 1 dp. Invalid → null. */
  function formatPeakW(w) {
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) return null;
    var r = Math.round(w);
    if (r < 1000) return r + " W";
    return (w / 1000).toFixed(1) + " kW";
  }

  /** result: {ok:true,data} | {ok:false,error} | null. opts.muted: power card stale/err/waiting. */
  function buildPeakLine(result, opts) {
    var muted = !!(opts && opts.muted);
    if (result && result.ok === true && result.data && typeof result.data === "object") {
      var d = result.data;
      var fmt = formatPeakW(d.peak_w);
      var hhmm = typeof d.hhmm === "string" && HHMM_RE.test(d.hhmm) ? d.hhmm : null;
      if (fmt != null && hhmm != null) {
        return {
          text: "Peak today " + fmt + " at " + hhmm,
          title: typeof d.peak_at === "string" ? d.peak_at : "",
          dash: false,
          opacity: muted ? OPACITY_MUTED : OPACITY_FRESH,
        };
      }
    }
    var err = result && result.ok === false && typeof result.error === "string" ? result.error : "no peak yet";
    return { text: DASH, title: err, dash: true, opacity: OPACITY_MUTED };
  }

  /** textContent / title / style only — never innerHTML. */
  function renderPeak(host, line) {
    if (!host || !line) return;
    if (host.textContent !== line.text) host.textContent = line.text;
    host.title = line.title || "";
    host.style.opacity = String(line.opacity);
    host.style.color = line.dash ? C_MUTED : "";
  }

  window.PowerPeak = {
    PEAK_POLL_MS: PEAK_POLL_MS,
    DASH: DASH,
    C_MUTED: C_MUTED,
    OPACITY_FRESH: OPACITY_FRESH,
    OPACITY_MUTED: OPACITY_MUTED,
    formatPeakW: formatPeakW,
    buildPeakLine: buildPeakLine,
    renderPeak: renderPeak,
  };
})();
