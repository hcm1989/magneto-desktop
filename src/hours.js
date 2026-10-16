/**
 * v0.81 — hourly energy bars (pure model + DOM renderer).
 * API returns buckets only through current hour; client draws full Lisbon day frame.
 */
(function (global) {
  var TZ = "Europe/Lisbon";
  var PARTIAL_OPACITY = 0.4;
  var LIVE_OPACITY = 1;
  var EMPTY_OPACITY = 0.25;
  var SCALE_FLOOR = 1.0;
  var SCALE_STEP = 0.5;
  var CAPTION = "Today by hour";
  var WH_KWH_BOUNDARY = 1000;
  var LIVE_EDGE = "inset 0 1px 0 rgba(229, 231, 235, 0.6)";
  var GAP_BORDER = "1px dashed rgba(255, 255, 255, 0.18)";

  /** v0.95: exact Wh below 1 kWh, 2-decimal kWh from 1 kWh up. */
  function formatEnergyWh(wh) {
    var w = typeof wh === "number" && isFinite(wh) ? Math.max(0, Math.round(wh)) : 0;
    return w < WH_KWH_BOUNDARY ? w + " Wh" : (w / 1000).toFixed(2) + " kWh";
  }

  function listHourStarts(dayIso, timeZone) {
    timeZone = timeZone || TZ;
    var dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    });
    function parts(ms) {
      var arr = dtf.formatToParts(new Date(ms));
      var bag = {};
      for (var i = 0; i < arr.length; i++) bag[arr[i].type] = arr[i].value;
      var date = bag.year + "-" + bag.month + "-" + bag.day;
      var off = bag.timeZoneName || "GMT";
      var offset = "+00:00";
      if (off !== "GMT" && off !== "UTC") {
        var m = off.match(/GMT([+-])(\d+)(?::?(\d+))?/);
        if (m) {
          offset =
            m[1] +
            String(m[2]).padStart(2, "0") +
            ":" +
            String(m[3] || "0").padStart(2, "0");
        }
      }
      return {
        date: date,
        minute: +bag.minute,
        second: +bag.second,
        iso: date + "T" + bag.hour + ":" + bag.minute + ":" + bag.second + offset,
      };
    }
    var base = Date.parse(dayIso + "T00:00:00Z") - 6 * 3600 * 1000;
    var out = [];
    for (var i = 0; i < 48 * 60; i++) {
      var p = parts(base + i * 60 * 1000);
      if (p.date !== dayIso) continue;
      if (p.minute === 0 && p.second === 0) {
        if (!out.length || out[out.length - 1] !== p.iso) out.push(p.iso);
      }
    }
    return out;
  }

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
      if (typeof k === "number" && isFinite(k) && k > raw) raw = k;
    }
    var stepped = Math.ceil(raw / SCALE_STEP - 1e-12) * SCALE_STEP;
    var maxY = Math.max(SCALE_FLOOR, stepped || 0);
    return { maxY: maxY, label: maxY.toFixed(1) + " kWh" };
  }

  function hourLabelHH(startIso) {
    var m = String(startIso).match(/T(\d{2}):/);
    return m ? m[1] : "";
  }

  /** v1.04: one screen-reader sentence for the (aria-hidden) visual axis; DST-aware from the frame. */
  var AXIS_DESC_HEAD = "Hour marks 00, 06, 12 and 18";
  var AXIS_DESC_ID = "energy-hours-axis-desc";
  function offOf(s) {
    var m = String(s).match(/([+-]\d{2}:\d{2})$/);
    return m ? m[1] : "";
  }
  function axisDescFor(frame) {
    var n = frame && frame.length ? frame.length : 0;
    if (!n) return AXIS_DESC_HEAD + ".";
    var hh = [];
    for (var i = 0; i < n; i++) hh.push(hourLabelHH(frame[i]));
    if (n === 24) return AXIS_DESC_HEAD + "; 24 bars, one per hour from 00:00.";
    if (n === 23) {
      var miss = [];
      for (var h = 0; h < 24; h++) {
        var s2 = (h < 10 ? "0" : "") + h;
        if (hh.indexOf(s2) === -1) miss.push(s2);
      }
      if (miss.length === 1) return AXIS_DESC_HEAD + "; 23 bars, " + miss[0] + ":00 skipped (clocks forward).";
    }
    if (n === 25) {
      var dup = "";
      for (var j = 0; j < n; j++) {
        if (hh.indexOf(hh[j]) !== j) {
          dup = hh[j];
          break;
        }
      }
      var offs = [];
      for (var k = 0; dup && k < n; k++) if (hh[k] === dup) offs.push(offOf(frame[k]));
      if (offs.length === 2 && offs[0] && offs[1])
        return AXIS_DESC_HEAD + "; 25 bars, " + dup + ":00 twice (" + offs[0] + ", then " + offs[1] + ").";
    }
    return AXIS_DESC_HEAD + "; " + n + " bars.";
  }

  function axisLabelSlots(frame) {
    var n = frame.length || 1;
    var wanted = ["00", "06", "12", "18"];
    var out = [];
    for (var w = 0; w < wanted.length; w++) {
      var h = wanted[w];
      var idx = -1;
      for (var i = 0; i < frame.length; i++) {
        if (frame[i].indexOf("T" + h + ":") !== -1) {
          idx = i;
          break;
        }
      }
      if (idx >= 0) out.push({ label: h, idx: idx, pct: (idx / n) * 100 });
    }
    return out;
  }

  /** v0.97: hour named in the screen-reader summary; its own offset only on a DST day (23/25 slots). */
  function hourName(start, showOffset) {
    var offM = String(start).match(/([+-]\d{2}:\d{2})$/);
    var off = offM ? offM[1] : "";
    return hourLabelHH(start) + ":00" + (showOffset && off ? " (" + off + ")" : "");
  }

  /**
   * v0.96 tooltip (also the per-bar screen-reader label). One rule for every hour: the hour is
   * shown in its OWN UTC offset and ends 1 h later in that same offset. Offset only on a DST day.
   */
  function tooltipFor(bar, showOffset) {
    var hh = hourLabelHH(bar.start);
    var offM = String(bar.start).match(/([+-]\d{2}:\d{2})$/);
    var off = offM ? offM[1] : "";
    var end = String((parseInt(hh, 10) + 1) % 24).padStart(2, "0");
    var t = hh + ":00–" + end + ":00";
    if (showOffset && off) t += " (" + off + ")";
    if (bar.future) return t + " · later today";
    if (bar.gap) return t + " · no data";
    var wh =
      typeof bar.wh === "number" && isFinite(bar.wh)
        ? bar.wh
        : typeof bar.kwh === "number" && isFinite(bar.kwh)
          ? bar.kwh * 1000
          : 0;
    if (bar.in_progress) return t + " · " + formatEnergyWh(wh) + " so far";
    return t + " · " + formatEnergyWh(wh) + (bar.partial ? " · partial" : "");
  }

  function errModel(message) {
    return {
      ok: false,
      errorLine: message || "hours unavailable",
      bars: [],
      maxY: SCALE_FLOOR,
      maxLabel: SCALE_FLOOR.toFixed(1) + " kWh",
      day: null,
      axisLabels: [
        { label: "00", idx: 0, pct: 0 },
        { label: "06", idx: 6, pct: 25 },
        { label: "12", idx: 12, pct: 50 },
        { label: "18", idx: 18, pct: 75 },
      ],
      ariaLabel: "Hourly energy unavailable",
      textAlt: "Hourly energy unavailable.",
      axisDesc: AXIS_DESC_HEAD + ".",
    };
  }

  function buildBarModel(api, err) {
    try {
      return buildBarModelInner(api, err);
    } catch (e) {
      return errModel("hours unavailable");
    }
  }

  function buildBarModelInner(api, err) {
    if (err) return errModel(err.message || "hours unavailable");
    if (!api || typeof api !== "object" || !api.today || !Array.isArray(api.today.buckets)) {
      return errModel("hours unavailable");
    }
    var day = String(api.today.day || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return errModel("hours unavailable");
    var tz = resolveTz(typeof api.tz === "string" ? api.tz : TZ);
    var frame = listHourStarts(day, tz);
    var by = {};
    for (var i = 0; i < api.today.buckets.length; i++) {
      var b = api.today.buckets[i];
      if (b && typeof b.start === "string") by[b.start] = b;
    }
    var curStart = null;
    for (var j = 0; j < api.today.buckets.length; j++) {
      var bj = api.today.buckets[j];
      if (bj && bj.in_progress && typeof bj.start === "string") curStart = bj.start;
    }
    if (!curStart) {
      for (var r = api.today.buckets.length - 1; r >= 0; r--) {
        var br = api.today.buckets[r];
        if (br && typeof br.start === "string") {
          curStart = br.start;
          break;
        }
      }
    }
    var curIdx = curStart ? frame.indexOf(curStart) : -1;
    var bars = [];
    for (var k = 0; k < frame.length; k++) {
      var start = frame[k];
      var src = by[start];
      var future = curIdx >= 0 ? k > curIdx : false;
      if (!src) {
        bars.push({
          start: start,
          kwh: 0,
          wh: 0,
          partial: false,
          in_progress: false,
          empty: true,
          future: future,
          gap: !future,
          state: future ? "future" : "gap",
          opacity: EMPTY_OPACITY,
          heightPct: 0,
        });
        continue;
      }
      // v0.95: exact Wh when present (API kwh is rounded to tenths)
      var kwhApi = typeof src.kwh === "number" && isFinite(src.kwh) ? src.kwh : 0;
      if (kwhApi < 0) kwhApi = 0;
      var whOk = typeof src.wh === "number" && isFinite(src.wh);
      var wh = whOk ? Math.max(0, src.wh) : kwhApi * 1000;
      var kwh = wh / 1000;
      var inProg = !!src.in_progress;
      var partial = !!src.partial && !inProg;
      var empty = wh <= 0 && !inProg;
      var gap = partial && wh <= 0;
      bars.push({
        start: start,
        kwh: kwh,
        wh: wh,
        partial: partial,
        in_progress: inProg,
        empty: empty,
        future: false,
        gap: gap,
        state: inProg ? "live" : gap ? "gap" : empty ? "zero" : partial ? "partial" : "value",
        opacity: inProg ? LIVE_OPACITY : partial ? PARTIAL_OPACITY : LIVE_OPACITY,
        heightPct: 0,
      });
    }
    var sc = scaleMaxKwh(
      bars.map(function (x) {
        return x.kwh;
      }),
    );
    for (var m = 0; m < bars.length; m++) {
      bars[m].heightPct = sc.maxY > 0 ? Math.min(100, (bars[m].kwh / sc.maxY) * 100) : 0;
      bars[m].tooltip = tooltipFor(bars[m], frame.length !== 24);
    }
    var topped = bars
      .filter(function (x) {
        return x.kwh > 0;
      })
      .sort(function (a, b) {
        return b.kwh - a.kwh;
      })
      .slice(0, 3);
    var peaks = topped
      .map(function (x) {
        return hourName(x.start, frame.length !== 24) + " " + formatEnergyWh(x.wh);
      })
      .join(", ");
    return {
      ok: true,
      errorLine: null,
      bars: bars,
      maxY: sc.maxY,
      maxLabel: sc.label,
      day: day,
      axisLabels: axisLabelSlots(frame),
      axisDesc: axisDescFor(frame),
      ariaLabel: CAPTION + ", max " + sc.label + (peaks ? ", peaks " + peaks : ""),
      textAlt: topped.length
        ? "Top hours: " +
          topped
            .map(function (x) {
              return hourName(x.start, frame.length !== 24) + " " + formatEnergyWh(x.wh);
            })
            .join("; ") +
          "."
        : "No hourly energy yet.",
    };
  }

  /** DOM APIs only — never innerHTML. */
  function renderStrip(host, model) {
    if (!host) return;
    host.replaceChildren();
    host.setAttribute("data-energy-hours", "1");
    host.className = "energy-hours";
    if (!model || !model.ok) {
      host.removeAttribute("role");
      host.removeAttribute("aria-label");
      var p = document.createElement("p");
      p.className = "hours-err";
      p.style.margin = "8px 0 0";
      p.style.fontSize = "0.8rem";
      p.style.opacity = "0.55";
      p.style.color = "#9ca3af";
      p.textContent = (model && model.errorLine) || "hours unavailable";
      host.appendChild(p);
      return;
    }
    // v0.95: a labelled group whose bars stay reachable (list/listitem), not role=img
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", model.ariaLabel || "");
    host.setAttribute("aria-describedby", AXIS_DESC_ID);
    host.style.position = "relative";
    host.style.marginTop = "10px";

    var capEl = document.createElement("span");
    capEl.className = "hours-caption";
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
    maxEl.className = "hours-max";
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
    track.className = "hours-track";
    track.style.display = "flex";
    track.style.alignItems = "flex-end";
    track.style.gap = "2px";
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
      var isGap = b.state === "gap";
      var isSlot = b.future || (b.empty && b.kwh <= 0 && !b.in_progress);
      bar.style.flex = "1";
      bar.style.minWidth = "0";
      bar.style.alignSelf = "flex-end";
      bar.style.borderRadius = "2px 2px 0 0";
      bar.style.opacity = String(b.opacity);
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
      track.appendChild(bar);
    }
    host.appendChild(track);

    var axis = document.createElement("div");
    axis.className = "hours-axis";
    axis.style.position = "relative";
    axis.style.height = "1.1em";
    axis.style.marginTop = "4px";
    axis.style.fontSize = "0.7rem";
    axis.style.opacity = "0.45";
    axis.style.fontVariantNumeric = "tabular-nums";
    axis.setAttribute("aria-hidden", "true");
    var labels = model.axisLabels || [];
    for (var a = 0; a < labels.length; a++) {
      var item = labels[a];
      var lab = typeof item === "string" ? item : item.label;
      var pct = typeof item === "string" ? 0 : item.pct;
      var sp = document.createElement("span");
      sp.textContent = lab;
      sp.style.position = "absolute";
      sp.style.left = pct + "%";
      sp.setAttribute("data-axis-pct", String(pct));
      sp.setAttribute("data-axis-label", lab);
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
    alt.textContent = model.textAlt || "";
    host.appendChild(alt);

    // v1.04: the axis read once, as the group's description (aria-describedby); hidden as content.
    var desc = document.createElement("span");
    desc.className = "sr-only";
    desc.setAttribute("id", AXIS_DESC_ID);
    desc.setAttribute("aria-hidden", "true");
    desc.setAttribute("data-axis-desc", "1");
    desc.style.position = "absolute";
    desc.style.width = "1px";
    desc.style.height = "1px";
    desc.style.overflow = "hidden";
    desc.style.clip = "rect(0,0,0,0)";
    desc.textContent = model.axisDesc || AXIS_DESC_HEAD + ".";
    host.appendChild(desc);
  }

  var api = {
    TZ: TZ,
    PARTIAL_OPACITY: PARTIAL_OPACITY,
    LIVE_OPACITY: LIVE_OPACITY,
    EMPTY_OPACITY: EMPTY_OPACITY,
    SCALE_FLOOR: SCALE_FLOOR,
    SCALE_STEP: SCALE_STEP,
    CAPTION: CAPTION,
    WH_KWH_BOUNDARY: WH_KWH_BOUNDARY,
    formatEnergyWh: formatEnergyWh,
    listHourStarts: listHourStarts,
    resolveTz: resolveTz,
    scaleMaxKwh: scaleMaxKwh,
    axisLabelSlots: axisLabelSlots,
    AXIS_DESC_HEAD: AXIS_DESC_HEAD,
    AXIS_DESC_ID: AXIS_DESC_ID,
    axisDescFor: axisDescFor,
    tooltipFor: tooltipFor,
    buildBarModel: buildBarModel,
    renderStrip: renderStrip,
  };
  global.HoursBars = api;
})(typeof window !== "undefined" ? window : globalThis);
