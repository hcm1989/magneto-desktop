/** v0.86 — 7-day energy bars (Europe/Lisbon); v1.40 adds the 30-day view. DOM APIs only — never innerHTML. */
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
  // v1.40: 30-day view (days=31 = 30 completed Lisbon days + today), parity with web v1.39.
  /** The only ranges the client asks for (Rust allowlists the same two). */
  var DAYS_RANGES = [7, 31];
  /** Webview localStorage key; only "31" is ever stored, 7 = key removed. */
  var DAYS_RANGE_KEY = "magneto.desktop.daysRange";
  var CAPTION_30 = "30 days + today";
  /** Visible label spacing on the 31-bar axis: today and every 7th day back. */
  var AXIS_EVERY = 7;
  var AVG_LINE = "1px dashed rgba(125, 211, 252, 0.55)";
  var TRACK_TOP = 14;
  var TRACK_H = 56;
  /** v1.42 P: pending multiplies each dimmed element's own opacity (web v1.41 parity). */
  var PENDING_OPACITY = 0.5;
  /** v1.42 L (Q1): first-load line, shown with the toggle before the first response lands. */
  var LOADING = "\u2026";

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

  /** v1.40: anything that is not exactly the number 31 is the default 7. */
  function normalizeDaysRange(x) {
    return x === 31 ? 31 : 7;
  }

  /** v1.40: stored pick → 7 | 31. Missing / junk / null storage / throwing storage → 7. */
  function readStoredRange(storage) {
    try {
      return storage && storage.getItem(DAYS_RANGE_KEY) === "31" ? 31 : 7;
    } catch (e) {
      return 7;
    }
  }

  /** v1.40: 31 stores "31"; anything else removes the key. Never throws. */
  function writeStoredRange(storage, range) {
    try {
      if (!storage) return;
      if (range === 31) storage.setItem(DAYS_RANGE_KEY, "31");
      else storage.removeItem(DAYS_RANGE_KEY);
    } catch (e) {
      /* storage unavailable: the pick just is not remembered */
    }
  }

  function barWh(b) {
    if (typeof b.wh === "number" && Number.isFinite(b.wh)) return Math.max(0, Math.round(b.wh));
    if (typeof b.kwh === "number" && Number.isFinite(b.kwh)) return Math.max(0, Math.round(b.kwh * 1000));
    return 0;
  }

  /**
   * v1.40 (web lib/days.mjs summarizeWindow): today (in progress) is drawn but never counted.
   * Σ = completed days with data (partial included); avg = complete (non-partial) days only. Integer Wh.
   */
  function summarizeWindow(bars) {
    var list = Array.isArray(bars) ? bars : [];
    var done = list.filter(function (b) { return b && !b.in_progress; });
    var withData = done.filter(function (b) {
      return !b.empty && typeof b.kwh === "number" && Number.isFinite(b.kwh);
    });
    var complete = withData.filter(function (b) { return !b.partial; });
    var totalWh = withData.reduce(function (s, b) { return s + barWh(b); }, 0);
    var fullWh = complete.reduce(function (s, b) { return s + barWh(b); }, 0);
    return {
      days: done.length,
      withData: withData.length,
      complete: complete.length,
      missing: done.length - withData.length,
      partial: withData.length - complete.length,
      totalKwh: totalWh / 1000,
      avgKwh: complete.length ? fullWh / complete.length / 1000 : null,
    };
  }

  function copyBar(b, label) {
    var o = {};
    for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) o[k] = b[k];
    o.label = label;
    return o;
  }

  /**
   * v1.40: the 30 d model from a 7 d-style model. N4: never writes m or its bars (new bar objects,
   * new axisLabels). N1: peaks / Top days from completed, non-partial days only.
   */
  function withWindow(m) {
    var src = m.bars;
    var n = src.length;
    var bars = src.map(function (b, idx) {
      var shown = (n - 1 - idx) % AXIS_EVERY === 0;
      var valid = typeof b.day === "string" && dayLabel(b.day) !== "—";
      return copyBar(b, shown ? (valid ? String(Number(b.day.slice(8, 10))) : "—") : "");
    });
    var axisLabels = bars.map(function (b, idx) {
      return { label: b.label, idx: idx, pct: n > 0 ? ((idx + 0.5) / n) * 100 : 0 };
    });
    var w = summarizeWindow(bars);
    var totalTxt = w.totalKwh.toFixed(1);
    var avgTxt = w.avgKwh == null ? "—" : w.avgKwh.toFixed(1);
    var windowTokens = ["Σ " + totalTxt + " kWh", "avg " + avgTxt + " kWh/day", w.complete + "/" + w.days + " full days"];
    var done = bars.filter(function (b) { return !b.in_progress; });
    var first = done.length ? dayLabel(done[0].day) : "—";
    var last = done.length ? dayLabel(done[done.length - 1].day) : "—";
    var range = first !== "—" && last !== "—" ? ", " + first + " to " + last : "";
    var windowSr = w.days === 0
      ? "No completed days yet; today not included."
      : w.days + " completed days" + range + ": total " + totalTxt + " kWh; " +
        (w.avgKwh == null
          ? "average unknown, no full days"
          : "average " + avgTxt + " kWh per full day over " + w.complete + " full days") +
        "; " + w.missing + " missing, " + w.partial + " partial; today not included.";
    var topped = bars
      .filter(function (b) {
        return !b.in_progress && !b.today && !b.partial && !b.empty && typeof b.kwh === "number" && b.kwh > 0;
      })
      .sort(function (a, b) { return b.kwh - a.kwh; })
      .slice(0, 3);
    var peaks = topped.map(function (b) { return dayLabel(b.day) + " " + Number(b.kwh).toFixed(1) + " kWh"; }).join(", ");
    var out = {};
    for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) out[k] = m[k];
    out.bars = bars;
    out.axisLabels = axisLabels;
    // 5 Tuesdays in 31 bars: peaks name the date, not just the weekday.
    out.ariaLabel = "Last 30 days and today, max " + m.maxLabel + (peaks ? ", peaks " + peaks : "");
    out.textAlt = topped.length
      ? "Top days: " + topped.map(function (b) { return b.day + " " + Number(b.kwh).toFixed(1) + " kWh"; }).join("; ") + "."
      : "No daily energy yet.";
    out.textAltSr = topped.length
      ? "Top days: " + topped.map(function (b) { return dayLabel(b.day) + " " + Number(b.kwh).toFixed(1) + " kWh"; }).join("; ") + "."
      : "No daily energy yet.";
    out.range = 31;
    out.caption = CAPTION_30;
    out.window = w;
    out.windowTokens = windowTokens;
    out.windowLine = windowTokens.join(" · ");
    out.windowSr = windowSr;
    out.avgPct = w.avgKwh == null || !(m.maxY > 0) ? null : Math.min(100, (w.avgKwh / m.maxY) * 100);
    return out;
  }

  function buildDayBarModel(api, err, opts) {
    try {
      var m = buildDayBarModelInner(api, err);
      return opts && opts.range === 31 && m.ok ? withWindow(m) : m;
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

  /**
   * v1.40: caption text + two gear pips (web app/energy-days-strip.tsx capBtn / pips). The pips are
   * empty, so the button's textContent stays exactly "Last 7 days" in 7 d.
   */
  function fillToggle(btn, range) {
    var r = normalizeDaysRange(range);
    btn.replaceChildren();
    var txt = document.createElement("span");
    txt.setAttribute("aria-hidden", "true");
    txt.style.opacity = "0.5";
    txt.textContent = r === 31 ? CAPTION_30 : CAPTION;
    btn.appendChild(txt);
    btn.setAttribute("data-days-toggle", String(r));
    btn.setAttribute(
      "aria-label",
      r === 31 ? "30 days and today, show last 7 days" : "Last 7 days, show 30 days and today",
    );
    var pips = document.createElement("span");
    pips.setAttribute("aria-hidden", "true");
    pips.style.display = "inline-flex";
    pips.style.alignItems = "center";
    pips.style.gap = "3px";
    for (var i = 0; i < DAYS_RANGES.length; i++) {
      var on = DAYS_RANGES[i] === r;
      var pip = document.createElement("span");
      pip.setAttribute("data-pip", String(DAYS_RANGES[i]));
      pip.style.display = "inline-block";
      pip.style.width = on ? "10px" : "4px";
      pip.style.height = "4px";
      pip.style.borderRadius = "2px";
      pip.style.background = on ? "rgba(110, 231, 168, 0.85)" : "rgba(255, 255, 255, 0.3)";
      pips.appendChild(pip);
    }
    btn.appendChild(pips);
  }

  /**
   * v1.40: the caption is the 7 d / 30 d switch; padding + negative offset = ≥24 px target, text stays
   * put. No listener here (strip modules add no hooks): main.js handles the click on the host.
   */
  function appendToggle(host, range, keep) {
    // v1.42 F (Q3): the kept toggle is refilled in place, so focus stays on it (no focus() call).
    if (keep) {
      fillToggle(keep, range);
      return keep;
    }
    var btn = document.createElement("button");
    btn.setAttribute("type", "button");
    btn.className = "days-toggle";
    btn.setAttribute("data-caption", "1");
    btn.style.position = "absolute";
    btn.style.top = "-7px";
    btn.style.left = "-8px";
    btn.style.padding = "7px 8px";
    btn.style.minHeight = "24px";
    btn.style.boxSizing = "border-box";
    btn.style.margin = "0";
    btn.style.border = "0";
    btn.style.background = "transparent";
    btn.style.color = "inherit";
    btn.style.font = "inherit";
    btn.style.fontSize = "0.65rem";
    btn.style.lineHeight = "1";
    btn.style.cursor = "pointer";
    btn.style.display = "inline-flex";
    btn.style.alignItems = "center";
    btn.style.gap = "6px";
    btn.style.zIndex = "2";
    fillToggle(btn, range);
    host.appendChild(btn);
    return btn;
  }

  /**
   * v1.40 N3: pending cue while the other range loads. Caption + pips show the target at once; the old
   * bars stay but dim to 0.5 (no layout jump). renderStrip clears it when the current result lands.
   */
  function setPending(host, range) {
    if (!host) return;
    host.setAttribute("aria-busy", "true");
    host.setAttribute("data-pending", "1");
    var kids = host.children || [];
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (!c || !c.getAttribute) continue;
      if (c.getAttribute("data-days-toggle") != null) fillToggle(c, range);
      else if (
        c.getAttribute("data-dim") == null &&
        (c.getAttribute("role") === "list" || c.getAttribute("data-avg-line") === "1" ||
          c.className === "days-err" || c.className === "days-max")
      ) {
        // v1.42 P: multiply (list 0.5, avg 0.5, max 0.25, err / loading 0.275); once per element
        var base = parseFloat(c.style.opacity);
        if (!(base >= 0)) base = 1;
        c.setAttribute("data-dim", "1");
        c.style.opacity = String(Math.round(base * PENDING_OPACITY * 1000) / 1000);
      }
    }
  }

  /** v1.42 F: the host's own toggle (a direct child), if it already has one. */
  function toggleOf(host) {
    var kids = host.children || [];
    for (var i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].getAttribute && kids[i].getAttribute("data-days-toggle") != null) return kids[i];
    }
    return null;
  }

  /**
   * DOM APIs only — never innerHTML / insertAdjacentHTML.
   * v1.42 F: an existing toggle node is kept and only its siblings are removed (replaceChildren would
   * re-insert it and drop focus to the page). v1.42 L: opts.loading renders the first-load state.
   */
  function renderStrip(host, model, opts) {
    if (!host) return;
    var o = opts || {};
    var keep = toggleOf(host);
    if (keep) {
      var old = Array.prototype.slice.call(host.children);
      for (var k = 0; k < old.length; k++) {
        if (old[k] !== keep) host.removeChild(old[k]);
      }
    } else {
      host.replaceChildren();
    }
    host.removeAttribute("aria-busy");
    host.removeAttribute("data-pending");
    host.setAttribute("data-energy-days", "1");
    host.className = "energy-days";
    var range = model && model.ok ? normalizeDaysRange(model.range) : normalizeDaysRange(o.range);
    // v1.42 J (Q2): one top margin in every branch, so the toggle never shifts between states
    host.style.position = "relative";
    host.style.marginTop = "10px";
    if (!model || !model.ok) {
      host.removeAttribute("role");
      host.removeAttribute("aria-label");
      host.removeAttribute("aria-describedby");
      // v1.40 N2 (Q2 = both ranges): the switch stays, so the other range is one click away.
      appendToggle(host, range, keep);
      var p = document.createElement("p");
      p.className = "days-err";
      if (o.loading) p.setAttribute("data-loading", "1");
      p.style.margin = "8px 0 0";
      p.style.fontSize = "0.8rem";
      p.style.opacity = "0.55";
      p.style.color = "#9ca3af";
      p.style.paddingTop = "14px";
      p.textContent = o.loading ? LOADING : (model && model.errorLine) || UNAVAILABLE;
      host.appendChild(p);
      return;
    }
    // v0.95: a labelled group whose bars stay reachable (list/listitem), not role=img
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", model.ariaLabel || "");
    host.setAttribute("aria-describedby", WEEK_DESC_ID);

    var wide = range === 31;
    appendToggle(host, range, keep);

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

    if (wide && typeof model.avgPct === "number" && Number.isFinite(model.avgPct)) {
      var avgEl = document.createElement("span");
      avgEl.setAttribute("aria-hidden", "true");
      avgEl.setAttribute("data-avg-line", "1");
      avgEl.style.position = "absolute";
      avgEl.style.left = "0";
      avgEl.style.right = "0";
      avgEl.style.top = TRACK_TOP + TRACK_H - Math.round((model.avgPct / 100) * TRACK_H) + "px";
      avgEl.style.borderTop = AVG_LINE;
      avgEl.style.pointerEvents = "none";
      avgEl.style.zIndex = "1";
      host.appendChild(avgEl);
    }

    var track = document.createElement("div");
    track.className = "days-track";
    track.style.display = "flex";
    track.style.alignItems = "flex-end";
    track.style.gap = wide ? "2px" : "4px";
    track.style.height = "56px";
    track.style.borderBottom = "1px solid rgba(255,255,255,0.12)";
    track.style.paddingTop = "14px";
    track.setAttribute("role", "list");

    for (var i = 0; i < model.bars.length; i++) {
      var b = model.bars[i];
      var bar = document.createElement("div");
      bar.setAttribute("role", "listitem");
      bar.title = b.tooltip || "";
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
    axis.style.gap = wide ? "2px" : "4px";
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
      if (wide) {
        // Thinned labels ("16") are wider than a 5 px bar: centre them so they overflow both sides evenly.
        sp.style.display = "flex";
        sp.style.justifyContent = "center";
        sp.style.position = "relative";
        sp.style.whiteSpace = "nowrap";
        var dh = model.bars[a].dst_hours;
        if (dh === 23 || dh === 25) {
          var tick = document.createElement("span");
          tick.setAttribute("data-dst-tick", String(dh));
          tick.style.position = "absolute";
          tick.style.top = "-4px";
          tick.style.left = "50%";
          tick.style.width = "1px";
          tick.style.height = "4px";
          tick.style.background = "rgba(125, 211, 252, 0.85)";
          sp.appendChild(tick);
        }
      }
      axis.appendChild(sp);
    }
    host.appendChild(axis);

    if (wide && model.windowTokens) {
      var wl = document.createElement("div");
      wl.className = "days-window";
      wl.setAttribute("aria-hidden", "true");
      wl.setAttribute("data-window-line", "1");
      wl.style.marginTop = "6px";
      wl.style.fontSize = "0.7rem";
      wl.style.opacity = "0.6";
      wl.style.letterSpacing = "0.04em";
      wl.style.fontVariantNumeric = "tabular-nums";
      for (var t = 0; t < model.windowTokens.length; t++) {
        if (t > 0) {
          var sep = document.createElement("span");
          sep.textContent = " · ";
          wl.appendChild(sep);
        }
        var tok = document.createElement("span");
        tok.style.whiteSpace = "nowrap";
        tok.textContent = model.windowTokens[t];
        wl.appendChild(tok);
      }
      host.appendChild(wl);
    }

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

    if (wide && model.windowSr) {
      var wsr = document.createElement("span");
      wsr.className = "sr-only";
      wsr.setAttribute("data-window-sr", "1");
      wsr.style.position = "absolute";
      wsr.style.width = "1px";
      wsr.style.height = "1px";
      wsr.style.overflow = "hidden";
      wsr.style.clip = "rect(0,0,0,0)";
      wsr.textContent = model.windowSr;
      host.appendChild(wsr);
    }
  }

  global.DaysBars = {
    TZ: TZ,
    CAPTION: CAPTION,
    CAPTION_30: CAPTION_30,
    DAYS_RANGES: DAYS_RANGES,
    DAYS_RANGE_KEY: DAYS_RANGE_KEY,
    AXIS_EVERY: AXIS_EVERY,
    normalizeDaysRange: normalizeDaysRange,
    readStoredRange: readStoredRange,
    writeStoredRange: writeStoredRange,
    summarizeWindow: summarizeWindow,
    withWindow: withWindow,
    setPending: setPending,
    dayLabel: dayLabel,
    PARTIAL_OPACITY: PARTIAL_OPACITY,
    LIVE_OPACITY: LIVE_OPACITY,
    EMPTY_OPACITY: EMPTY_OPACITY,
    SCALE_FLOOR: SCALE_FLOOR,
    SCALE_STEP: SCALE_STEP,
    DAYS_POLL_MS: DAYS_POLL_MS,
    UNAVAILABLE: UNAVAILABLE,
    LOADING: LOADING,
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
