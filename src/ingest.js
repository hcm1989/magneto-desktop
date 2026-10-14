/**
 * v0.83 — ingest health line (pure model + DOM renderer; textContent only).
 */
(function (global) {
  var INGEST_POLL_MS = 30000;
  var LIVE_STALE_S = 30;
  var UPTIME_CAP_DAYS = 9999;
  var C_AMBER = "#f0d78c";
  var C_MUTED = "#9ca3af";
  var UNAVAILABLE = "health unavailable";

  function formatLiveAge(age) {
    if (age == null || typeof age !== "number" || !isFinite(age)) {
      return { text: "live —", amber: false };
    }
    var a = Math.max(0, age);
    if (a < 60) {
      var sec = Math.floor(a);
      return { text: "live " + sec + " s", amber: sec > LIVE_STALE_S };
    }
    return { text: "live " + Math.floor(a / 60) + " m", amber: true };
  }

  function formatRejects(rejects) {
    var n = 0;
    if (rejects && typeof rejects === "object") {
      Object.keys(rejects).forEach(function (k) {
        var v = rejects[k];
        if (typeof v === "number" && isFinite(v)) n += Math.max(0, Math.floor(v));
      });
    }
    return { text: "rejects " + n, amber: n > 0 };
  }

  function formatHolds(episodes) {
    var n =
      typeof episodes === "number" && isFinite(episodes)
        ? Math.max(0, Math.floor(episodes))
        : 0;
    return { text: "holds " + n, amber: n > 0 };
  }

  function formatRebases(count) {
    var n =
      typeof count === "number" && isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    return { text: "rebases " + n, amber: n > 0 };
  }

  function formatUptime(uptimeS) {
    var s =
      typeof uptimeS === "number" && isFinite(uptimeS) ? Math.max(0, uptimeS) : 0;
    var daysTotal = Math.floor(s / 86400);
    if (daysTotal > UPTIME_CAP_DAYS) {
      return { text: "up —", amber: false };
    }
    if (s < 3600) return { text: "up " + Math.floor(s / 60) + " m", amber: false };
    var days = daysTotal;
    var hours = Math.floor((s % 86400) / 3600);
    if (days > 0) {
      if (hours > 0) return { text: "up " + days + " d " + hours + " h", amber: false };
      return { text: "up " + days + " d", amber: false };
    }
    return { text: "up " + hours + " h", amber: false };
  }

  function buildIngestLine(body, opts) {
    opts = opts || {};
    if (opts.unavailable || body == null || typeof body !== "object") {
      return {
        ok: false,
        plain: UNAVAILABLE,
        tokens: [{ text: UNAVAILABLE, amber: false }],
      };
    }
    var ages = body.live_age_s && typeof body.live_age_s === "object" ? body.live_age_s : {};
    var energyAge = ages.energy_wh;
    var ageNum =
      typeof energyAge === "number" && isFinite(energyAge) ? energyAge : null;
    var coarse =
      body.coarse_hold && typeof body.coarse_hold === "object" ? body.coarse_hold : {};
    var reb =
      body.rebaseline && typeof body.rebaseline === "object" ? body.rebaseline : {};
    var tokens = [
      formatLiveAge(ageNum),
      formatRejects(body.nonfinite_rejects),
      formatHolds(coarse.episodes),
      formatRebases(reb.count),
      formatUptime(body.uptime_s),
    ];
    return {
      ok: true,
      tokens: tokens,
      plain: tokens
        .map(function (t) {
          return t.text;
        })
        .join(" · "),
    };
  }

  function createApplyGate() {
    var seq = 0;
    return {
      start: function () {
        seq += 1;
        return seq;
      },
      isCurrent: function (id) {
        return id === seq;
      },
    };
  }

  /** Render into host using textContent / createElement only (no innerHTML). */
  function renderIngestLine(host, model) {
    if (!host) return;
    host.setAttribute("data-ingest-health", "1");
    host.style.margin = "8px 0 0";
    host.style.fontSize = "0.8rem";
    host.style.fontVariantNumeric = "tabular-nums";
    host.style.opacity = "";
    host.style.color = "";
    host.replaceChildren();
    if (!model || !model.ok) {
      host.style.color = C_MUTED;
      host.style.opacity = "0.55";
      host.textContent = (model && model.plain) || UNAVAILABLE;
      return;
    }
    model.tokens.forEach(function (t, i) {
      if (i > 0) {
        var sep = document.createElement("span");
        sep.textContent = " · ";
        sep.style.color = C_MUTED;
        sep.style.opacity = "0.55";
        host.appendChild(sep);
      }
      var span = document.createElement("span");
      span.textContent = t.text;
      if (t.amber) {
        span.style.color = C_AMBER;
        span.style.opacity = "1";
      } else {
        span.style.color = C_MUTED;
        span.style.opacity = "0.55";
      }
      host.appendChild(span);
    });
  }

  global.IngestHealth = {
    INGEST_POLL_MS: INGEST_POLL_MS,
    LIVE_STALE_S: LIVE_STALE_S,
    UPTIME_CAP_DAYS: UPTIME_CAP_DAYS,
    UNAVAILABLE: UNAVAILABLE,
    C_AMBER: C_AMBER,
    buildIngestLine: buildIngestLine,
    formatLiveAge: formatLiveAge,
    formatUptime: formatUptime,
    createApplyGate: createApplyGate,
    renderIngestLine: renderIngestLine,
  };
})(typeof window !== "undefined" ? window : globalThis);
