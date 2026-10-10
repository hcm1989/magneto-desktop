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

  function tooltipFor(bar, nextStart) {
    var hh = hourLabelHH(bar.start);
    var end = "??";
    var offM = String(bar.start).match(/([+-]\d{2}:\d{2})$/);
    var off = offM ? offM[1] : "";
    if (nextStart) {
      end = hourLabelHH(nextStart);
      var nextOffM = String(nextStart).match(/([+-]\d{2}:\d{2})$/);
      var nextOff = nextOffM ? nextOffM[1] : "";
      if (end === hh && nextOff) {
        end = String((parseInt(end, 10) + 1) % 24).padStart(2, "0");
        off = nextOff;
      }
    } else {
      end = String((parseInt(hh, 10) + 1) % 24).padStart(2, "0");
    }
    var t = hh + ":00–" + end + ":00";
    if (off) t += " (" + off + ")";
    var kRaw =
      typeof bar.kwh === "number" && isFinite(bar.kwh) ? Math.max(0, bar.kwh) : 0;
    var kShow = Number(kRaw).toFixed(1);
    var s = t + " · " + kShow + " kWh";
    if (bar.in_progress) s += " · in progress";
    else if (bar.partial) s += " · partial";
    if (bar.future) s += " · future";
    return s;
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
          opacity: EMPTY_OPACITY,
          heightPct: 0,
        });
        continue;
      }
      var kwh = typeof src.kwh === "number" && isFinite(src.kwh) ? src.kwh : 0;
      if (kwh < 0) kwh = 0;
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
    var sc = scaleMaxKwh(
      bars.map(function (x) {
        return x.kwh;
      }),
    );
    for (var m = 0; m < bars.length; m++) {
      bars[m].heightPct = sc.maxY > 0 ? Math.min(100, (bars[m].kwh / sc.maxY) * 100) : 0;
      bars[m].tooltip = tooltipFor(bars[m], frame[m + 1]);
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
        return hourLabelHH(x.start) + ":00 " + Number(x.kwh).toFixed(1) + " kWh";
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
      ariaLabel: "Today hourly energy, max " + sc.label + (peaks ? ", peaks " + peaks : ""),
      textAlt: topped.length
        ? "Top hours: " +
          topped
            .map(function (x) {
              return hourLabelHH(x.start) + ":00 " + Number(x.kwh).toFixed(1) + " kWh";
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
    axis.className = "hours-axis";
    axis.style.position = "relative";
    axis.style.height = "1.1em";
    axis.style.marginTop = "4px";
    axis.style.fontSize = "0.7rem";
    axis.style.opacity = "0.45";
    axis.style.fontVariantNumeric = "tabular-nums";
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
  }

  var api = {
    TZ: TZ,
    PARTIAL_OPACITY: PARTIAL_OPACITY,
    LIVE_OPACITY: LIVE_OPACITY,
    EMPTY_OPACITY: EMPTY_OPACITY,
    SCALE_FLOOR: SCALE_FLOOR,
    SCALE_STEP: SCALE_STEP,
    listHourStarts: listHourStarts,
    resolveTz: resolveTz,
    scaleMaxKwh: scaleMaxKwh,
    axisLabelSlots: axisLabelSlots,
    tooltipFor: tooltipFor,
    buildBarModel: buildBarModel,
    renderStrip: renderStrip,
  };
  global.HoursBars = api;
})(typeof window !== "undefined" ? window : globalThis);
