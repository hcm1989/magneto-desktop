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

  function tooltipFor(bar, nextStart) {
    var hh = hourLabelHH(bar.start);
    var end = nextStart ? hourLabelHH(nextStart) : String((parseInt(hh, 10) + 1) % 24).padStart(2, "0");
    var offM = String(bar.start).match(/([+-]\d{2}:\d{2})$/);
    var off = offM ? offM[1] : "";
    var t = hh + ":00–" + end + ":00";
    if (off) t += " (" + off + ")";
    var kShow =
      typeof bar.kwh === "number" && isFinite(bar.kwh) ? Number(bar.kwh).toFixed(1) : "0.0";
    var s = t + " · " + kShow + " kWh";
    if (bar.in_progress) s += " · in progress";
    else if (bar.partial) s += " · partial";
    if (bar.future) s += " · future";
    return s;
  }

  function buildBarModel(api, err) {
    if (err) {
      return {
        ok: false,
        errorLine: err.message || "hours unavailable",
        bars: [],
        maxY: SCALE_FLOOR,
        maxLabel: SCALE_FLOOR.toFixed(1) + " kWh",
        day: null,
        axisLabels: ["00", "06", "12", "18"],
        ariaLabel: "Hourly energy unavailable",
        textAlt: "Hourly energy unavailable.",
      };
    }
    if (!api || typeof api !== "object" || !api.today || !Array.isArray(api.today.buckets)) {
      return buildBarModel(null, { message: "hours unavailable" });
    }
    var day = String(api.today.day || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      return buildBarModel(null, { message: "hours unavailable" });
    }
    var tz = typeof api.tz === "string" ? api.tz : TZ;
    var frame = listHourStarts(day, tz);
    var by = {};
    for (var i = 0; i < api.today.buckets.length; i++) {
      var b = api.today.buckets[i];
      if (b && typeof b.start === "string") by[b.start] = b;
    }
    var curStart = null;
    for (var j = 0; j < api.today.buckets.length; j++) {
      if (api.today.buckets[j] && api.today.buckets[j].in_progress) {
        curStart = api.today.buckets[j].start;
      }
    }
    if (!curStart && api.today.buckets.length) {
      curStart = api.today.buckets[api.today.buckets.length - 1].start;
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
          opacity: EMPTY_OPACITY,
          heightPct: 0,
        });
        continue;
      }
      var kwh = typeof src.kwh === "number" && isFinite(src.kwh) ? src.kwh : 0;
      var inProg = !!src.in_progress;
      var partial = !!src.partial && !inProg;
      bars.push({
        start: start,
        kwh: kwh,
        wh: typeof src.wh === "number" ? src.wh : 0,
        partial: partial,
        in_progress: inProg,
        empty: kwh <= 0 && !inProg,
        future: false,
        opacity: inProg ? LIVE_OPACITY : partial ? PARTIAL_OPACITY : LIVE_OPACITY,
        heightPct: 0,
      });
    }
    var sc = scaleMaxKwh(bars.map(function (b) { return b.kwh; }));
    for (var m = 0; m < bars.length; m++) {
      bars[m].heightPct = sc.maxY > 0 ? Math.min(100, (bars[m].kwh / sc.maxY) * 100) : 0;
      bars[m].tooltip = tooltipFor(bars[m], frame[m + 1]);
    }
    var topped = bars.filter(function (b) { return b.kwh > 0; }).sort(function (a, b) { return b.kwh - a.kwh; }).slice(0, 3);
    var peaks = topped.map(function (b) { return hourLabelHH(b.start) + ":00 " + Number(b.kwh).toFixed(1) + " kWh"; }).join(", ");
    return {
      ok: true,
      errorLine: null,
      bars: bars,
      maxY: sc.maxY,
      maxLabel: sc.label,
      day: day,
      axisLabels: ["00", "06", "12", "18"],
      ariaLabel: "Today hourly energy, max " + sc.label + (peaks ? ", peaks " + peaks : ""),
      textAlt: topped.length
        ? "Top hours: " + topped.map(function (b) { return hourLabelHH(b.start) + ":00 " + Number(b.kwh).toFixed(1) + " kWh"; }).join("; ") + "."
        : "No hourly energy yet.",
    };
  }

  /** DOM APIs only — never innerHTML. */
  function renderStrip(host, model) {
    if (!host) return;
    host.replaceChildren();
    host.setAttribute("data-energy-hours", "1");
    host.className = "energy-hours";
    if (!model.ok) {
      var p = document.createElement("p");
      p.className = "hours-err";
      p.style.margin = "8px 0 0";
      p.style.fontSize = "0.8rem";
      p.style.opacity = "0.55";
      p.style.color = "#9ca3af";
      p.textContent = model.errorLine || "hours unavailable";
      host.appendChild(p);
      return;
    }
    host.setAttribute("role", "img");
    host.setAttribute("aria-label", model.ariaLabel || "");
    host.style.position = "relative";
    host.style.marginTop = "10px";

    var maxEl = document.createElement("span");
    maxEl.className = "hours-max";
    maxEl.style.position = "absolute";
    maxEl.style.top = "0";
    maxEl.style.right = "0";
    maxEl.style.fontSize = "0.65rem";
    maxEl.style.opacity = "0.5";
    maxEl.style.fontVariantNumeric = "tabular-nums";
    maxEl.textContent = model.maxLabel;
    host.appendChild(maxEl);

    var track = document.createElement("div");
    track.className = "hours-track";
    track.style.display = "flex";
    track.style.alignItems = "flex-end";
    track.style.gap = "2px";
    track.style.height = "56px";
    track.style.borderBottom = "1px solid rgba(255,255,255,0.12)";
    track.style.paddingTop = "14px";

    for (var i = 0; i < model.bars.length; i++) {
      var b = model.bars[i];
      var bar = document.createElement("div");
      bar.title = b.tooltip || "";
      bar.setAttribute("aria-label", b.tooltip || "");
      var isSlot = b.future || (b.empty && b.kwh <= 0 && !b.in_progress);
      bar.style.flex = "1";
      bar.style.minWidth = "0";
      bar.style.alignSelf = "flex-end";
      bar.style.borderRadius = "2px 2px 0 0";
      bar.style.opacity = String(b.opacity);
      if (isSlot) {
        bar.style.height = "2px";
        bar.style.background = "transparent";
        bar.style.boxShadow = "inset 0 0 0 1px rgba(255,255,255,0.08)";
      } else {
        var h = Math.max(b.heightPct, b.kwh > 0 || b.in_progress ? 4 : 0);
        bar.style.height = h + "%";
        bar.style.background = b.in_progress
          ? "rgba(110, 231, 168, 0.85)"
          : "rgba(110, 231, 168, 0.55)";
      }
      track.appendChild(bar);
    }
    host.appendChild(track);

    var axis = document.createElement("div");
    axis.style.display = "flex";
    axis.style.justifyContent = "space-between";
    axis.style.marginTop = "4px";
    axis.style.fontSize = "0.7rem";
    axis.style.opacity = "0.45";
    axis.style.fontVariantNumeric = "tabular-nums";
    var labels = model.axisLabels || ["00", "06", "12", "18"];
    for (var a = 0; a < labels.length; a++) {
      var sp = document.createElement("span");
      sp.textContent = labels[a];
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
  }

  var api = {
    TZ: TZ,
    PARTIAL_OPACITY: PARTIAL_OPACITY,
    LIVE_OPACITY: LIVE_OPACITY,
    SCALE_FLOOR: SCALE_FLOOR,
    listHourStarts: listHourStarts,
    scaleMaxKwh: scaleMaxKwh,
    tooltipFor: tooltipFor,
    buildBarModel: buildBarModel,
    renderStrip: renderStrip,
  };
  global.HoursBars = api;
})(typeof window !== "undefined" ? window : globalThis);
