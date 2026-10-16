/** v0.86 — 7-day energy bars (Europe/Lisbon). DOM APIs only — never innerHTML. */
(function (global) {
  var TZ = "Europe/Lisbon";
  var PARTIAL_OPACITY = 0.4;
  var LIVE_OPACITY = 1;
  var EMPTY_OPACITY = 0.25;
  var SCALE_FLOOR = 5.0;
  var SCALE_STEP = 2.5;
  var DAYS_POLL_MS = 300000;
  var UNAVAILABLE = "days unavailable";
  var WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var CAPTION = "Last 7 days";
  var LIVE_EDGE = "inset 0 1px 0 rgba(229, 231, 235, 0.6)";
  var GAP_BORDER = "1px dashed rgba(255, 255, 255, 0.18)";

  function resolveTz(tz) {
    if (typeof tz !== "string" || !tz) return TZ;
    if (tz === TZ) return TZ;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
      return tz;
    } catch (e) {
      return TZ;
    }
  }

  function scaleMaxKwh(kwhList) {
    var raw = 0;
    for (var i = 0; i < kwhList.length; i++) {
      var k = kwhList[i];
      if (typeof k === "number" && Number.isFinite(k) && k > raw) raw = k;
    }
    var stepped = Math.ceil(raw / SCALE_STEP - 1e-12) * SCALE_STEP;
    var maxY = Math.max(SCALE_FLOOR, stepped || 0);
    return { maxY: maxY, label: maxY.toFixed(1) + " kWh" };
  }

  /**
   * v0.87 (Benje rider): weekday from getUTCDay on the YYYY-MM-DD string itself (already a Lisbon
   * calendar day — no tz conversion). Impossible dates (2026-02-30) → "—". timeZone ignored.
   */
  function weekdayShort(dayIso, timeZone) {
    if (typeof dayIso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dayIso)) return "—";
    var d = new Date(dayIso + "T00:00:00Z");
    if (!isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== dayIso) return "—";
    return WEEKDAY_SHORT[d.getUTCDay()] || "—";
  }

  /** v0.95: "Sun 11 Oct" for a YYYY-MM-DD Lisbon calendar day (same no-TZ rule as weekdayShort). */
  function dayLabel(dayIso) {
    var wd = weekdayShort(dayIso);
    if (wd === "—") return "—";
    return wd + " " + Number(dayIso.slice(8, 10)) + " " + MONTH_SHORT[Number(dayIso.slice(5, 7)) - 1];
  }

  /** v0.95 tooltip (also the per-bar screen-reader label): "Sun 11 Oct · 12.4 kWh" (+ flags). */
  function tooltipFor(bar) {
    var day = dayLabel(typeof bar.day === "string" ? bar.day : "");
    // v1.05: DST days say which way the clocks moved; today says "today".
    var dst = bar.dst_hours === 25 ? " · 25 h day (clocks back)" : bar.dst_hours === 23 ? " · 23 h day (clocks forward)" : "";
    if (bar.empty || bar.kwh == null || !Number.isFinite(bar.kwh)) return day + " · no data" + dst;
    var kShow = Number(bar.kwh).toFixed(1);
    if (bar.in_progress) return day + " · today · " + kShow + " kWh so far" + dst;
    return day + " · " + kShow + " kWh" + (bar.partial ? " · partial" : "") + dst;
  }

  /** v1.05: id of the one sr-only week sentence the group points to (aria-describedby). */
  var WEEK_DESC_ID = "energy-days-desc";

  /** v1.05: one screen-reader sentence for the week: range, today (by flag, not position), DST day. */
  function weekDescFor(bars) {
    var list = bars && bars.length ? bars : [];
    var n = list.length;
    var first = n ? dayLabel(list[0].day) : "—";
    var last = n ? dayLabel(list[n - 1].day) : "—";
    var s = first !== "—" && last !== "—" ? n + " days, " + first + " to " + last : n + " days";
    for (var i = 0; i < n; i++) {
      if (list[i] && (list[i].in_progress || list[i].today)) {
        if (dayLabel(list[i].day) !== "—") s += "; " + dayLabel(list[i].day) + " is today, in progress";
        break;
      }
    }
    for (var j = 0; j < n; j++) {
      var b = list[j];
      if (!b || (b.dst_hours !== 23 && b.dst_hours !== 25)) continue;
      var dl = dayLabel(b.day);
      if (dl === "—") continue;
      s += "; " + dl + (b.in_progress || b.today ? " has " : " had ") + b.dst_hours + " hours (" + (b.dst_hours === 25 ? "clocks back" : "clocks forward") + ")";
    }
    return s + ".";
  }

  function errorModel(message) {
    return {
      ok: false,
      errorLine: message || UNAVAILABLE,
      bars: [],
      maxY: SCALE_FLOOR,
      maxLabel: SCALE_FLOOR.toFixed(1) + " kWh",
      axisLabels: [],
      ariaLabel: "Weekly energy unavailable",
      textAlt: "Weekly energy unavailable.",
      textAltSr: "Weekly energy unavailable.",
      weekDesc: "",
    };
  }

  function buildDayBarModel(api, err) {
    try {
      return buildDayBarModelInner(api, err);
    } catch (e) {
      return errorModel(err && err.message ? err.message : UNAVAILABLE);
    }
  }

  function buildDayBarModelInner(api, err) {
    if (err) return errorModel(err.message || UNAVAILABLE);
    if (!api || typeof api !== "object" || !Array.isArray(api.days)) {
      return errorModel(UNAVAILABLE);
    }
    var tz = resolveTz(typeof api.tz === "string" ? api.tz : TZ);
    var rows = api.days;
    if (!rows.length) return errorModel(UNAVAILABLE);

    var bars = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== "object") {
        bars.push({
          day: "unknown-" + i,
          kwh: null,
          wh: null,
          partial: true,
          in_progress: false,
          today: false,
          empty: true,
          dst_hours: 24,
          opacity: EMPTY_OPACITY,
          heightPct: 0,
          marker: false,
          label: "—",
          state: "gap",
          tooltip: "— · no data",
        });
        continue;
      }
      var day = typeof row.day === "string" ? row.day : "unknown-" + i;
      var dst_hours =
        typeof row.dst_hours === "number" && Number.isFinite(row.dst_hours)
          ? Math.trunc(row.dst_hours)
          : 24;
      var in_progress = Boolean(row.in_progress || row.today);
      var kwh =
        typeof row.kwh === "number" && Number.isFinite(row.kwh) ? row.kwh : null;
      if (kwh != null && kwh < 0) kwh = 0;
      var empty = kwh == null;
      var partial = Boolean(row.partial) && !in_progress && !empty;
      var bar = {
        day: day,
        kwh: kwh,
        wh: typeof row.wh === "number" && Number.isFinite(row.wh) ? row.wh : null,
        partial: partial,
        in_progress: in_progress,
        today: Boolean(row.today),
        empty: empty,
        dst_hours: dst_hours,
        opacity: empty
          ? EMPTY_OPACITY
          : in_progress
            ? LIVE_OPACITY
            : partial
              ? PARTIAL_OPACITY
              : LIVE_OPACITY,
        heightPct: 0,
        marker: partial,
        label: weekdayShort(day, tz),
        state: empty ? "gap" : in_progress ? "live" : partial ? "partial" : "value",
        tooltip: "",
      };
      bar.tooltip = tooltipFor(bar);
      bars.push(bar);
    }

    var sc = scaleMaxKwh(
      bars.map(function (b) {
        return typeof b.kwh === "number" && Number.isFinite(b.kwh) ? b.kwh : 0;
      }),
    );
    for (var j = 0; j < bars.length; j++) {
      var kk = typeof bars[j].kwh === "number" && Number.isFinite(bars[j].kwh) ? bars[j].kwh : 0;
      bars[j].heightPct = sc.maxY > 0 ? Math.min(100, (kk / sc.maxY) * 100) : 0;
    }

    var axisLabels = bars.map(function (b, idx) {
      return {
        label: b.label,
        idx: idx,
        pct: bars.length > 0 ? ((idx + 0.5) / bars.length) * 100 : 0,
      };
    });

    var topped = bars
      .filter(function (b) {
        return typeof b.kwh === "number" && b.kwh > 0;
      })
      .sort(function (a, b) {
        return b.kwh - a.kwh;
      })
      .slice(0, 3);

    return {
      ok: true,
      errorLine: null,
      bars: bars,
      maxY: sc.maxY,
      maxLabel: sc.label,
      axisLabels: axisLabels,
      ariaLabel:
        "Last " +
        bars.length +
        " days, max " +
        sc.label +
        (topped.length
          ? ", peaks " +
            topped
              .map(function (b) {
                return b.label + " " + Number(b.kwh).toFixed(1) + " kWh";
              })
              .join(", ")
          : ""),
      textAlt: topped.length
        ? "Top days: " +
          topped
            .map(function (b) {
              return b.day + " " + Number(b.kwh).toFixed(1) + " kWh";
            })
            .join("; ") +
          "."
        : "No daily energy yet.",
      // v1.05 (Benje): screen readers hear "Mon 12 Oct"; the ISO textAlt text above stays unchanged.
      textAltSr: topped.length
        ? "Top days: " +
          topped
            .map(function (b) {
              return dayLabel(b.day) + " " + Number(b.kwh).toFixed(1) + " kWh";
            })
            .join("; ") +
          "."
        : "No daily energy yet.",
      weekDesc: weekDescFor(bars),
    };
  }

  /** DOM APIs only — never innerHTML / insertAdjacentHTML. */
  function renderStrip(host, model) {
    if (!host) return;
    host.replaceChildren();
    host.setAttribute("data-energy-days", "1");
    host.className = "energy-days";
    if (!model || !model.ok) {
      host.removeAttribute("role");
      host.removeAttribute("aria-label");
      host.removeAttribute("aria-describedby");
      var p = document.createElement("p");
      p.className = "days-err";
      p.style.margin = "8px 0 0";
      p.style.fontSize = "0.8rem";
      p.style.opacity = "0.55";
      p.style.color = "#9ca3af";
      p.textContent = (model && model.errorLine) || UNAVAILABLE;
      host.appendChild(p);
      return;
    }
    // v0.95: a labelled group whose bars stay reachable (list/listitem), not role=img
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", model.ariaLabel || "");
    host.setAttribute("aria-describedby", WEEK_DESC_ID);
    host.style.position = "relative";
    host.style.marginTop = "10px";

    var capEl = document.createElement("span");
    capEl.className = "days-caption";
    capEl.setAttribute("data-caption", "1");
    capEl.setAttribute("aria-hidden", "true");
    capEl.style.position = "absolute";
    capEl.style.top = "0";
    capEl.style.left = "0";
    capEl.style.fontSize = "0.65rem";
    capEl.style.opacity = "0.5";
    capEl.textContent = CAPTION;
    host.appendChild(capEl);

    var maxEl = document.createElement("span");
    maxEl.className = "days-max";
    maxEl.style.position = "absolute";
    maxEl.style.top = "0";
    maxEl.style.right = "0";
    maxEl.style.fontSize = "0.65rem";
    maxEl.style.opacity = "0.5";
    maxEl.style.fontVariantNumeric = "tabular-nums";
    maxEl.setAttribute("aria-hidden", "true");
    maxEl.textContent = "max " + model.maxLabel;
    host.appendChild(maxEl);

    var track = document.createElement("div");
    track.className = "days-track";
    track.style.display = "flex";
    track.style.alignItems = "flex-end";
    track.style.gap = "4px";
    track.style.height = "56px";
    track.style.borderBottom = "1px solid rgba(255,255,255,0.12)";
    track.style.paddingTop = "14px";
    track.setAttribute("role", "list");

    for (var i = 0; i < model.bars.length; i++) {
      var b = model.bars[i];
      var bar = document.createElement("div");
      bar.setAttribute("role", "listitem");
      bar.title = b.tooltip || "";
      bar.setAttribute("aria-label", b.tooltip || "");
      bar.setAttribute("data-state", b.state || "");
      bar.setAttribute("data-day", b.day);
      bar.setAttribute("data-partial", b.partial ? "1" : "0");
      bar.setAttribute("data-today", b.today || b.in_progress ? "1" : "0");
      bar.style.flex = "1";
      bar.style.minWidth = "0";
      bar.style.alignSelf = "flex-end";
      bar.style.borderRadius = "2px 2px 0 0";
      bar.style.opacity = String(b.opacity);
      bar.style.position = "relative";
      var isGap = b.state === "gap";
      var isSlot = b.empty;
      if (isGap) {
        bar.style.height = "6px";
        bar.style.boxSizing = "border-box";
        bar.style.background = "transparent";
        bar.style.border = GAP_BORDER;
      } else if (isSlot) {
        bar.style.height = "2px";
        bar.style.background = "transparent";
        bar.style.boxShadow = "inset 0 0 0 1px rgba(255,255,255,0.08)";
      } else {
        var h = Math.max(b.heightPct, b.kwh > 0 || b.in_progress ? 4 : 0);
        bar.style.height = h + "%";
        bar.style.background = b.in_progress
          ? "rgba(110, 231, 168, 0.85)"
          : "rgba(110, 231, 168, 0.55)";
        if (b.in_progress) bar.style.boxShadow = LIVE_EDGE;
      }
      if (b.marker) {
        var mk = document.createElement("span");
        mk.setAttribute("data-partial-marker", "1");
        mk.style.position = "absolute";
        mk.style.top = "-6px";
        mk.style.left = "50%";
        mk.style.transform = "translateX(-50%)";
        mk.style.width = "4px";
        mk.style.height = "4px";
        mk.style.borderRadius = "50%";
        mk.style.background = "#9ca3af";
        mk.style.opacity = "0.85";
        bar.appendChild(mk);
      }
      track.appendChild(bar);
    }
    host.appendChild(track);

    var axis = document.createElement("div");
    axis.className = "days-axis";
    axis.style.display = "flex";
    axis.style.gap = "4px";
    axis.style.marginTop = "4px";
    axis.style.fontSize = "0.7rem";
    axis.style.opacity = "0.45";
    axis.style.fontVariantNumeric = "tabular-nums";
    axis.setAttribute("aria-hidden", "true");
    for (var a = 0; a < model.bars.length; a++) {
      var sp = document.createElement("span");
      sp.textContent = model.bars[a].label;
      sp.setAttribute("data-axis-label", model.bars[a].label);
      sp.setAttribute("data-day", model.bars[a].day);
      sp.style.flex = "1";
      sp.style.textAlign = "center";
      sp.style.minWidth = "0";
      axis.appendChild(sp);
    }
    host.appendChild(axis);

    var alt = document.createElement("p");
    alt.className = "sr-only";
    alt.style.position = "absolute";
    alt.style.width = "1px";
    alt.style.height = "1px";
    alt.style.overflow = "hidden";
    alt.style.clip = "rect(0,0,0,0)";
    alt.setAttribute("aria-hidden", "true");
    alt.setAttribute("data-text-alt", "1");
    alt.textContent = model.textAlt || "";
    host.appendChild(alt);

    // v1.05 (Benje): screen readers hear the "Mon 12 Oct" copy; the ISO node above is hidden from them.
    var srTop = document.createElement("span");
    srTop.className = "sr-only";
    srTop.setAttribute("data-text-alt-sr", "1");
    srTop.style.position = "absolute";
    srTop.style.width = "1px";
    srTop.style.height = "1px";
    srTop.style.overflow = "hidden";
    srTop.style.clip = "rect(0,0,0,0)";
    srTop.textContent = model.textAltSr || "";
    host.appendChild(srTop);

    // v1.05: the week sentence, read once as the group's description (aria-describedby).
    var desc = document.createElement("span");
    desc.className = "sr-only";
    desc.setAttribute("id", WEEK_DESC_ID);
    desc.setAttribute("aria-hidden", "true");
    desc.setAttribute("data-week-desc", "1");
    desc.style.position = "absolute";
    desc.style.width = "1px";
    desc.style.height = "1px";
    desc.style.overflow = "hidden";
    desc.style.clip = "rect(0,0,0,0)";
    desc.textContent = model.weekDesc || "";
    host.appendChild(desc);
  }

  global.DaysBars = {
    TZ: TZ,
    CAPTION: CAPTION,
    dayLabel: dayLabel,
    PARTIAL_OPACITY: PARTIAL_OPACITY,
    LIVE_OPACITY: LIVE_OPACITY,
    EMPTY_OPACITY: EMPTY_OPACITY,
    SCALE_FLOOR: SCALE_FLOOR,
    SCALE_STEP: SCALE_STEP,
    DAYS_POLL_MS: DAYS_POLL_MS,
    UNAVAILABLE: UNAVAILABLE,
    resolveTz: resolveTz,
    scaleMaxKwh: scaleMaxKwh,
    weekdayShort: weekdayShort,
    tooltipFor: tooltipFor,
    WEEK_DESC_ID: WEEK_DESC_ID,
    weekDescFor: weekDescFor,
    buildDayBarModel: buildDayBarModel,
    renderStrip: renderStrip,
  };
})(typeof window !== "undefined" ? window : globalThis);
