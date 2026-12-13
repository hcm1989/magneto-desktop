/**
 * v1.97 — Mystique energy by ISO week (window.EnergyWeeks).
 * Model port of magneto-web lib/energy-weeks.mjs at 234e2eef (v1.96), with the desktop deltas:
 * Rust allowlist 8/13/26/57, a seq slot (abort in Rust) plus the JS echo check, and
 * "energy weeks unavailable (HTTP n)". The wire seq reuses EnergyWindow.seqBase (v1.94 cap).
 * No network and no token. DOM is textContent / createElement. Patterns are CSS classes.
 */
(function (global) {
  "use strict";

  var POLL_MS = 300000;
  var FRESH_MS = 600000;
  var HOST_ID = "energy-weeks";
  var WEEKS_DEFAULT = 8;
  var WEEKS_MAX = 57;
  var WEEK_CHOICES = [8, 13, 26, 57];
  var VALUES_MAX_BARS = 13;
  var LABEL = "energy weeks";
  var TITLE = "Mystique energy by ISO week \u00b7 read-only";
  var CAPTION =
    "ISO weeks, Monday 00:00 to Monday 00:00 (Lisbon), from the API's midnight energy_wh snapshots. " +
    "The current week runs to the last midnight, not live. No totals, no euros.";
  var STALE_NOTE = "snapshot older than 600 s (monotonic, this app)";
  var VACUOUS_NOTE = "no complete week yet \u00b7 nothing to chart";
  var E_SCHEMA = "energy weeks: unsupported schema";
  var E_BAD = "energy weeks unavailable (bad payload)";
  var E_TIMEOUT = "energy weeks timeout";
  var E_UNREACH = "energy weeks unreachable";
  var E_OLD_API = "energy weeks need magneto-api 0.123.0 (HTTP 404)";
  var E_TZ = "energy weeks: API timezone unavailable (HTTP 503)";
  var E_WAITING = "no energy snapshots yet (FastAPI 503)";
  var E_UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  var E_TOKEN = "MAGNETO_API_TOKEN is not set";
  var MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var STATUSES = { ok: 1, partial: 1, unknown: 1, pending: 1, in_progress: 1 };
  var REASONS = { "missing snapshot": 1, "counter decreased": 1 };
  var WEEK_RE = /^(\d{4})-W(\d{2})$/;
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  var AS_OF_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
  var OFFSET_RE = /([+-])(\d{2}):(\d{2})$/;
  var TOTAL_KEYS = ["weeks_ok", "weeks_partial", "weeks_unknown", "weeks_pending", "weeks_in_progress"];
  var DAY_MS = 86400000;
  var DOT = " \u00b7 ";
  var EM = "\u2014";
  var EN = "\u2013";

  function fin(v) { return typeof v === "number" && Number.isFinite(v); }
  function obj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
  function intIn(v, lo, hi) { return typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi; }
  function bad() { return { ok: false, error: E_BAD }; }
  function choiceOk(n) { return WEEK_CHOICES.indexOf(n) >= 0; }
  function loadingText(n) { return "loading " + n + " weeks..."; }
  function httpLine(code) { return LABEL + " unavailable (HTTP " + code + ")"; }

  function dayNumber(ymd) {
    if (typeof ymd !== "string" || !YMD_RE.test(ymd)) return null;
    var y = Number(ymd.slice(0, 4));
    var m = Number(ymd.slice(5, 7));
    var d = Number(ymd.slice(8, 10));
    var ms = Date.UTC(y, m - 1, d);
    var back = new Date(ms);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
    return Math.round(ms / DAY_MS);
  }

  function weekday(n) { return (new Date(n * DAY_MS).getUTCDay() + 6) % 7; }

  function isoWeekLabel(ymd) {
    var n = dayNumber(ymd);
    if (n == null) return null;
    var thursday = n - weekday(n) + 3;
    var isoYear = new Date(thursday * DAY_MS).getUTCFullYear();
    var jan4 = Math.round(Date.UTC(isoYear, 0, 4) / DAY_MS);
    var week1Monday = jan4 - weekday(jan4);
    var week = 1 + Math.floor((n - weekday(n) - week1Monday) / 7);
    var ys = String(isoYear);
    while (ys.length < 4) ys = "0" + ys;
    var ws = String(week);
    if (ws.length < 2) ws = "0" + ws;
    return ys + "-W" + ws;
  }

  function weekSpan(startYmd, endYmd) {
    var a = dayNumber(startYmd);
    var b = dayNumber(endYmd);
    if (a == null || b == null) return null;
    var sy = startYmd.slice(0, 4);
    var ey = endYmd.slice(0, 4);
    var sm = Number(startYmd.slice(5, 7));
    var em = Number(endYmd.slice(5, 7));
    var sd = Number(startYmd.slice(8, 10));
    var ed = Number(endYmd.slice(8, 10));
    if (sy !== ey) return sd + " " + MONTH_NAMES[sm - 1] + " " + sy + " " + EN + " " + ed + " " + MONTH_NAMES[em - 1] + " " + ey;
    if (sm !== em) return sd + " " + MONTH_NAMES[sm - 1] + " " + EN + " " + ed + " " + MONTH_NAMES[em - 1];
    return sd + EN + ed + " " + MONTH_NAMES[sm - 1];
  }

  function weekTick(label, prevLabel) {
    var m = WEEK_RE.exec(typeof label === "string" ? label : "");
    if (!m) return null;
    var p = WEEK_RE.exec(typeof prevLabel === "string" ? prevLabel : "");
    if (p && p[1] !== m[1]) return "W" + m[2] + " " + m[1].slice(2);
    return "W" + m[2];
  }

  function formatDayShort(ymd) {
    if (typeof ymd !== "string" || !YMD_RE.test(ymd)) return null;
    var n = Number(ymd.slice(5, 7));
    var d = Number(ymd.slice(8, 10));
    if (!Number.isInteger(n) || n < 1 || n > 12) return null;
    if (!Number.isInteger(d) || d < 1 || d > 31) return null;
    return d + " " + MONTH_NAMES[n - 1];
  }

  function formatDayLong(ymd) {
    var short = formatDayShort(ymd);
    if (!short || typeof ymd !== "string") return null;
    return short + " " + ymd.slice(0, 4);
  }

  function formatKwh1(n) {
    if (!fin(n)) return null;
    return n.toFixed(1);
  }

  function asOfClock(asOf) {
    if (typeof asOf !== "string" || !AS_OF_RE.test(asOf)) return null;
    return asOf.slice(11, 16);
  }

  function offsetMinutes(t) {
    var m = OFFSET_RE.exec(typeof t === "string" ? t : "");
    if (!m) return null;
    var v = Number(m[2]) * 60 + Number(m[3]);
    return m[1] === "-" ? -v : v;
  }

  function clockChange(row) {
    if (!row || !row.snap_start || !row.snap_end) return null;
    var a = offsetMinutes(row.snap_start.t);
    var b = offsetMinutes(row.snap_end.t);
    if (a == null || b == null || a === b) return null;
    if (row.status === "ok" || row.status === "partial") return { hours: 168 - (b - a) / 60 };
    return { hours: null };
  }

  function normSnap(v) {
    if (v === null) return { ok: true, value: null };
    if (!obj(v)) return { ok: false };
    if (typeof v.wh !== "number" || !Number.isInteger(v.wh) || v.wh < 0) return { ok: false };
    if (typeof v.t !== "string" || v.t.length === 0) return { ok: false };
    if (dayNumber(v.date) == null) return { ok: false };
    if (typeof v.late !== "boolean") return { ok: false };
    return { ok: true, value: { wh: v.wh, t: v.t, late: v.late, date: v.date } };
  }

  function normRow(row) {
    if (!obj(row)) return null;
    var s = dayNumber(row.start_day);
    var e = dayNumber(row.end_day);
    if (s == null || e == null) return null;
    if (weekday(s) !== 0 || e - s !== 6) return null;
    if (typeof row.week !== "string" || row.week !== isoWeekLabel(row.start_day)) return null;
    if (row.days_in_week !== 7) return null;
    if (!STATUSES[row.status]) return null;
    if (row.reason !== null && typeof row.reason !== "string") return null;
    if (row.days_covered !== null && !intIn(row.days_covered, 0, 7)) return null;
    var start = normSnap(row.snap_start);
    var end = normSnap(row.snap_end);
    if (!start.ok || !end.ok) return null;
    if (row.wh !== null && (typeof row.wh !== "number" || !Number.isInteger(row.wh) || row.wh < 0)) return null;
    var numeric = row.status === "ok" || row.status === "partial" || row.status === "in_progress";
    if (numeric) {
      if (!fin(row.kwh) || row.kwh < 0 || row.wh === null) return null;
      if (Math.abs(row.kwh - row.wh / 1000) > 0.05 + 1e-9) return null;
      if (row.reason !== null || !start.value || !end.value) return null;
      if (start.value.date !== row.start_day) return null;
      if (row.status === "in_progress") {
        if (!intIn(row.days_covered, 0, 6)) return null;
        if (dayNumber(end.value.date) !== s + row.days_covered) return null;
        if (row.days_covered === 0 && (row.wh !== 0 || row.kwh !== 0)) return null;
      } else {
        if (row.days_covered !== 7 || dayNumber(end.value.date) !== s + 7) return null;
        var late = start.value.late || end.value.late;
        if ((row.status === "partial") !== late) return null;
      }
    } else {
      if (row.kwh !== null || row.wh !== null || row.days_covered !== null) return null;
      if (row.status === "unknown" && !REASONS[row.reason]) return null;
      if (row.status === "pending" && row.reason !== null) return null;
    }
    return {
      week: row.week,
      start_day: row.start_day,
      end_day: row.end_day,
      days_in_week: 7,
      days_covered: row.days_covered,
      status: row.status,
      reason: row.reason,
      snap_start: start.value,
      snap_end: end.value,
      wh: row.wh,
      kwh: numeric ? row.kwh : null,
    };
  }

  function normalizeEnergyWeeks(body, requested) {
    if (!obj(body)) return bad();
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    if (!intIn(requested, 1, WEEKS_MAX)) return bad();
    if (typeof body.source !== "string" || typeof body.tz !== "string" || typeof body.as_of !== "string") return bad();
    if (!fin(body.as_of_t)) return bad();
    var today = dayNumber(body.today);
    if (today == null) return bad();
    if (body.weeks_requested !== requested) return bad();
    if (!Array.isArray(body.weeks) || body.weeks.length !== requested) return bad();
    var snaps = body.snapshots;
    if (!obj(snaps)) return bad();
    if (!intIn(snaps.count, 1, 1000000)) return bad();
    var first = dayNumber(snaps.first_day);
    var last = dayNumber(snaps.last_day);
    if (first == null || last == null || first > last || last > today) return bad();
    if (!intIn(snaps.retention_days, 1, 100000)) return bad();
    var weeks = [];
    var prev = null;
    var i;
    for (i = 0; i < body.weeks.length; i++) {
      var next = normRow(body.weeks[i]);
      if (!next) return bad();
      var s = dayNumber(next.start_day);
      if (prev != null && s !== prev + 7) return bad();
      prev = s;
      var current = i === body.weeks.length - 1;
      if (current && (next.status === "ok" || next.status === "partial")) return bad();
      if (!current && next.status === "in_progress") return bad();
      weeks.push(next);
    }
    var lastRow = weeks[weeks.length - 1];
    var ls = dayNumber(lastRow.start_day);
    if (!(ls <= today && today <= ls + 6)) return bad();
    var totalsIn = body.totals;
    if (!obj(totalsIn)) return bad();
    var totals = {};
    for (i = 0; i < TOTAL_KEYS.length; i++) {
      var key = TOTAL_KEYS[i];
      if (!intIn(totalsIn[key], 0, WEEKS_MAX)) return bad();
      var status = key.slice("weeks_".length);
      var count = 0;
      var j;
      for (j = 0; j < weeks.length; j++) if (weeks[j].status === status) count += 1;
      if (count !== totalsIn[key]) return bad();
      totals[key] = totalsIn[key];
    }
    return {
      ok: true,
      schema_version: 1,
      source: body.source,
      tz: body.tz,
      as_of: body.as_of,
      as_of_t: body.as_of_t,
      today: body.today,
      weeks_requested: requested,
      snapshots: {
        count: snaps.count,
        first_day: snaps.first_day,
        last_day: snaps.last_day,
        retention_days: snaps.retention_days,
      },
      weeks: weeks,
      totals: totals,
    };
  }

  function leadingGap(view) {
    var n = 0;
    var rows = view.weeks.slice(0, -1);
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.status === "unknown" && row.reason === "missing snapshot" && row.start_day < view.snapshots.first_day) n += 1;
      else break;
    }
    return n;
  }

  function footerLine(view) {
    var pairs = [
      [view.totals.weeks_ok, "ok"],
      [view.totals.weeks_partial, "partial"],
      [view.totals.weeks_unknown, "unknown"],
      [view.totals.weeks_pending, "pending"],
      [view.totals.weeks_in_progress, "in progress"],
    ];
    var bits = [];
    var i;
    for (i = 0; i < pairs.length; i++) if (pairs[i][0] > 0) bits.push(pairs[i][0] + " " + pairs[i][1]);
    var clock = asOfClock(view.as_of);
    var asOf = clock == null ? "as of " + EM : "as of " + clock;
    return bits.length === 0 ? asOf : bits.join(DOT) + DOT + asOf;
  }

  function rowText(row, today) {
    var span = weekSpan(row.start_day, row.end_day);
    var zeroDay = row.status === "in_progress" && row.days_covered === 0;
    var kwhText = zeroDay ? null : formatKwh1(row.kwh);
    var cc = clockChange(row);
    var ccText = cc == null ? "" : cc.hours == null ? DOT + "clock change this week" : DOT + "clock change (" + cc.hours + " h)";
    var detail;
    if (row.status === "ok") detail = kwhText + " kWh" + DOT + "7 days" + ccText;
    else if (row.status === "partial") detail = kwhText + " kWh" + DOT + "partial (late Monday reading)" + ccText;
    else if (row.status === "in_progress") {
      var to = formatDayShort(row.snap_end && row.snap_end.date);
      var head = zeroDay ? "no full day yet" : kwhText + " kWh so far";
      detail = head + DOT + row.days_covered + " of 7 days (to " + to + " 00:00)" + ccText;
    } else if (row.status === "unknown") detail = "unknown" + DOT + row.reason;
    else {
      var short = formatDayShort(today);
      detail = short ? "pending" + DOT + "waiting for the " + short + " reading" : "pending" + DOT + "waiting for the next reading";
    }
    return { span: span, kwhText: kwhText, detail: detail };
  }

  function energyWeeksLines(view) {
    if (!view || view.ok !== true || !Array.isArray(view.weeks) || view.weeks.length === 0) return null;
    var gap = leadingGap(view);
    var skip = gap >= 2 ? gap : 0;
    var shownRows = view.weeks.slice(skip);
    var values = [];
    var i;
    for (i = 0; i < shownRows.length; i++) values.push(shownRows[i].kwh);
    var max = 0;
    var saw = false;
    for (i = 0; i < values.length; i++) {
      if (!fin(values[i])) continue;
      saw = true;
      if (values[i] > max) max = values[i];
    }
    var flat = !saw || max === 0;
    var heights = [];
    for (i = 0; i < values.length; i++) heights.push(!flat && fin(values[i]) ? (values[i] / max) * 100 : null);
    var n = shownRows.length;
    var step = n <= VALUES_MAX_BARS ? 1 : Math.ceil(n / VALUES_MAX_BARS);
    var bars = [];
    var table = [];
    for (i = 0; i < view.weeks.length; i++) {
      var row = view.weeks[i];
      var t = rowText(row, view.today);
      if (!t.span) return null;
      var numbered = row.status === "ok" || row.status === "partial" || (row.status === "in_progress" && row.days_covered !== 0);
      if (numbered && t.kwhText == null) return null;
      table.push({ week: row.week, span: t.span, detail: t.detail, status: row.status, collapsed: i < skip });
    }
    for (i = 0; i < n; i++) {
      var shown = shownRows[i];
      var text = rowText(shown, view.today);
      var prev = i > 0 ? shownRows[i - 1].week : null;
      var tick = weekTick(shown.week, prev);
      if (!tick) return null;
      var slot = shown.status === "ok" ? "solid" : shown.status === "in_progress" ? "progress" : shown.status;
      bars.push({
        week: shown.week,
        tick: tick,
        tickShown: (n - 1 - i) % step === 0,
        title: shown.week + DOT + text.span + DOT + text.detail,
        aria: shown.week + ", " + text.span + ", " + text.detail,
        kwhText: text.kwhText,
        mark: text.kwhText == null ? EM : text.kwhText,
        valueShown: n <= VALUES_MAX_BARS,
        status: shown.status,
        slot: slot,
        heightPct: shown.kwh == null ? null : flat ? 0 : heights[i],
      });
    }
    var collapsed = null;
    if (skip > 0) {
      var a = view.weeks[0].week;
      var b = view.weeks[skip - 1].week;
      collapsed = { count: skip, text: skip + " earlier weeks before history (" + a + " " + EN + " " + b + ")" + DOT + "no Monday reading" };
    }
    var numeric = false;
    for (i = 0; i < view.weeks.length; i++) if (view.weeks[i].kwh != null) numeric = true;
    var firstDay = view.snapshots.first_day;
    var historyNote = firstDay > view.weeks[0].start_day && formatDayLong(firstDay) ? "history starts " + formatDayLong(firstDay) : null;
    var staleNote = view.snapshots.last_day < view.today
      ? "newest reading " + formatDayShort(view.snapshots.last_day) + " (today " + formatDayShort(view.today) + ")" + DOT + "no reading since"
      : null;
    var tzNote = view.tz === "Europe/Lisbon" ? null : "weeks in " + view.tz + " (MAGNETO_TZ)";
    var heading = view.weeks.length === 1
      ? "1 week" + DOT + view.weeks[0].week
      : view.weeks_requested + " weeks" + DOT + view.weeks[0].week + " " + EN + " " + view.weeks[view.weeks.length - 1].week;
    return {
      heading: heading,
      bars: bars,
      table: table,
      collapsed: collapsed,
      flat: flat,
      vacuous: !numeric,
      vacuousNote: numeric ? null : VACUOUS_NOTE,
      footer: footerLine(view),
      historyNote: historyNote,
      staleNote: staleNote,
      tzNote: tzNote,
      caption: CAPTION,
    };
  }

  function fromInvoke(v) {
    if (v == null || typeof v !== "object" || Array.isArray(v)) return { ok: false, error: E_UNREACH, tone: "red" };
    var reason = v.reason;
    if (reason === "superseded") return { superseded: true };
    if (reason === "token_unset") return { ok: false, error: E_TOKEN, tone: "red" };
    if (reason === "timeout") return { ok: false, error: E_TIMEOUT, tone: "red" };
    if (reason === "unreachable") return { ok: false, error: E_UNREACH, tone: "red" };
    if (reason === "unauthorized") return { ok: false, error: E_UNAUTH, tone: "red" };
    if (reason === "not_found") return { ok: false, error: E_OLD_API, tone: "grey" };
    if (reason === "wait") return { ok: false, error: E_WAITING, tone: "grey" };
    if (reason === "tz") return { ok: false, error: E_TZ, tone: "red" };
    if (reason === "invalid_weeks") return { ok: false, error: E_BAD, tone: "red" };
    if (reason === "http_error") {
      var n = fin(v.code) && Number.isInteger(v.code) ? v.code : 0;
      if (!(n >= 100 && n <= 599)) return { ok: false, error: E_UNREACH, tone: "red" };
      return { ok: false, error: httpLine(n), tone: "red" };
    }
    if (reason === "bad_json" || reason === "bad_payload") return { ok: false, error: E_BAD, tone: "red" };
    if (reason === null && v.code === 200 && obj(v.body)) return { ok: true, body: v.body };
    return { ok: false, error: E_UNREACH, tone: "red" };
  }

  /** v1.94 capped seq. The helper lives in energy-window.js; this calls it and does not copy it. */
  function cappedSeq(nowMs, id) {
    var base = 0;
    try {
      var helper = global.EnergyWindow && global.EnergyWindow.seqBase;
      if (typeof helper === "function") base = helper(nowMs);
    } catch (e) {
      base = 0;
    }
    if (typeof base !== "number" || !Number.isSafeInteger(base) || base < 0) base = 0;
    var wire = base + id;
    if (!Number.isSafeInteger(wire) || wire < 0) return 0;
    return wire;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function paintChips(host, weeks) {
    if (!host || typeof host.querySelectorAll !== "function") return;
    var buttons = host.querySelectorAll("[data-weeks]");
    var i;
    for (i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var n = Number(b.getAttribute("data-weeks"));
      b.setAttribute("aria-pressed", n === weeks ? "true" : "false");
    }
  }

  function addNote(body, text, className) {
    if (text) body.appendChild(el("p", className, text));
  }

  function paintChart(body, lines, dim) {
    var chart = el("div", dim ? "ekw-chart ekw-dim" : "ekw-chart", null);
    if (lines.collapsed) chart.appendChild(el("p", "ekw-fold", lines.collapsed.text));
    if (!lines.vacuous) {
      var list = el("div", "ekw-bars", null);
      list.setAttribute("role", "list");
      var i;
      for (i = 0; i < lines.bars.length; i++) {
        var bar = lines.bars[i];
        var item = el("div", "ekw-item", null);
        item.setAttribute("role", "listitem");
        item.setAttribute("aria-label", bar.aria);
        item.setAttribute("title", bar.title);
        var slot = el("div", "ekw-slot ekw-" + bar.slot, null);
        slot.setAttribute("aria-hidden", "true");
        if (bar.heightPct != null) {
          var fill = el("div", "ekw-fill", null);
          fill.style.height = bar.heightPct + "%";
          fill.setAttribute("aria-hidden", "true");
          if (bar.slot === "partial") {
            var cap = el("div", "ekw-cap", null);
            cap.setAttribute("aria-hidden", "true");
            fill.appendChild(cap);
          }
          slot.appendChild(fill);
        }
        var markText = bar.mark;
        if (bar.kwhText != null && !bar.valueShown) markText = "";
        var mark = el("span", "ekw-mark", markText);
        var tick = el("span", "ekw-tick", bar.tickShown ? bar.tick : "");
        item.appendChild(slot);
        item.appendChild(mark);
        item.appendChild(tick);
        list.appendChild(item);
      }
      chart.appendChild(list);
    }
    addNote(chart, lines.footer, "ekw-footer");
    var details = el("details", "ekw-table", null);
    details.appendChild(el("summary", null, "Week by week"));
    var table = el("table", null, null);
    var tbody = el("tbody", null, null);
    if (lines.collapsed) {
      var fold = el("tr", "ekw-folded", null);
      fold.appendChild(el("td", null, lines.collapsed.text));
      tbody.appendChild(fold);
    }
    var r;
    for (r = 0; r < lines.table.length; r++) {
      var row = lines.table[r];
      if (row.collapsed) continue;
      var tr = el("tr", "ekw-" + row.status, null);
      tr.appendChild(el("td", null, row.week));
      tr.appendChild(el("td", null, row.span));
      tr.appendChild(el("td", null, row.detail));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    details.appendChild(table);
    chart.appendChild(details);
    body.appendChild(chart);
  }

  function paintEnergyWeeks(host, model) {
    if (!host || typeof host.querySelector !== "function") return;
    var body = host.querySelector(".ekw-body");
    if (!body || typeof body.replaceChildren !== "function") return;
    var kind = model && model.kind;
    var weeks = model && model.weeks;
    if (weeks == null && model && model.view) weeks = model.view.weeks_requested;
    if (weeks == null) weeks = WEEKS_DEFAULT;
    paintChips(host, weeks);
    body.replaceChildren();
    if (kind === "error") {
      body.className = "ekw-body";
      body.setAttribute("aria-busy", "false");
      var tone = model && model.tone === "grey" ? "ekw-msg ekw-grey" : "ekw-msg ekw-red";
      body.appendChild(el("p", tone, (model && model.error) || E_UNREACH));
      return;
    }
    if (kind === "refreshing" || kind === "switching") {
      body.className = "ekw-body";
      body.setAttribute("aria-busy", "true");
      body.appendChild(el("p", "ekw-loading ekw-grey", model && model.loading ? model.loading : loadingText(weeks)));
      if (kind === "switching" && model.view) {
        var dimLines = energyWeeksLines(model.view);
        if (dimLines) paintChart(body, dimLines, true);
      }
      return;
    }
    if (kind === "data" || kind === "stale") {
      body.className = "ekw-body";
      body.setAttribute("aria-busy", "false");
      var lines = energyWeeksLines(model.view);
      if (!lines) {
        body.appendChild(el("p", "ekw-msg ekw-red", E_BAD));
        return;
      }
      body.appendChild(el("p", "ekw-caption", CAPTION));
      body.appendChild(el("p", "ekw-heading", lines.heading));
      addNote(body, lines.historyNote, "ekw-note");
      addNote(body, lines.tzNote, "ekw-note");
      addNote(body, lines.staleNote, "ekw-note ekw-amber");
      if (lines.vacuous) addNote(body, lines.vacuousNote, "ekw-note");
      paintChart(body, lines, kind === "stale");
      if (kind === "stale") addNote(body, STALE_NOTE, "ekw-note ekw-stale");
      return;
    }
    body.className = "ekw-body";
    body.appendChild(el("p", "ekw-loading ekw-grey", loadingText(WEEKS_DEFAULT)));
  }

  function createEnergyWeeksScheduler(opts) {
    opts = opts || {};
    var state = {
      disabled: false,
      wanted: false,
      pending: null,
      gen: 0,
      timer: null,
      freshTimer: null,
      acceptedAt: null,
      nextId: 0,
      weeks: WEEKS_DEFAULT,
      lastView: null,
      lastWire: 0,
    };
    var inTryStart = false;
    var booted = false;

    function doc() { return opts.document || document; }
    function win() { return opts.window || window; }
    function nav() { return opts.navigator || navigator; }
    function nowMs() {
      try {
        var n = typeof opts.now === "function" ? opts.now() : Date.now();
        return fin(n) ? n : 0;
      } catch (e) {
        return 0;
      }
    }
    function perfNow() {
      var p = opts.performance || (typeof performance !== "undefined" ? performance : null);
      return p && typeof p.now === "function" ? p.now() : 0;
    }
    function later(fn, ms) { return (opts.setTimeout || setTimeout)(fn, ms); }
    function cancel(id) { if (id != null) (opts.clearTimeout || clearTimeout)(id); }
    function hostEl() {
      if (typeof opts.host === "function") return opts.host();
      var host = doc().getElementById(HOST_ID);
      return host && host.id === HOST_ID ? host : null;
    }
    function eligible() {
      if (state.disabled) return false;
      if (doc().hidden) return false;
      if (nav().onLine === false) return false;
      return true;
    }
    function paint(model) {
      var host = hostEl();
      if (!host) return;
      paintEnergyWeeks(host, model);
    }
    function paintLoading(keep) {
      if (keep && state.lastView) paint({ kind: "switching", view: state.lastView, weeks: state.weeks, loading: loadingText(state.weeks) });
      else paint({ kind: "refreshing", weeks: state.weeks, loading: loadingText(state.weeks) });
    }
    function bump(keep) {
      state.gen += 1;
      if (state.timer != null) cancel(state.timer);
      state.timer = null;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = null;
      state.acceptedAt = null;
      paintLoading(keep === true);
    }
    function applyOk(view) {
      var stamp = perfNow();
      state.acceptedAt = stamp;
      state.lastView = view;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = later(function () {
        state.freshTimer = null;
        if (state.acceptedAt === stamp) paint({ kind: "stale", view: view, weeks: state.weeks });
      }, FRESH_MS);
      paint({ kind: "data", view: view, weeks: state.weeks });
    }
    function applyErr(text, tone) {
      state.acceptedAt = null;
      state.lastView = null;
      if (state.freshTimer != null) cancel(state.freshTimer);
      state.freshTimer = null;
      paint({ kind: "error", error: text, tone: tone || "red", weeks: state.weeks });
    }
    function armPoll() {
      if (state.disabled || !eligible() || state.wanted || state.pending !== null || state.timer !== null) return;
      state.timer = later(function () {
        state.timer = null;
        requestLoad();
      }, POLL_MS);
    }
    function settle(captured, raw, thrown) {
      var current = captured.gen === state.gen && captured.id === state.nextId && !state.disabled;
      if (state.pending === captured.id) state.pending = null;
      if (!current) {
        tryStart();
        return;
      }
      if (!thrown) {
        var packed = fromInvoke(raw);
        if (packed.superseded) {
          tryStart();
          armPoll();
          return;
        }
        if (packed.ok) {
          var view = normalizeEnergyWeeks(packed.body, captured.weeks);
          if (view.ok && view.weeks_requested === captured.weeks) applyOk(view);
          else applyErr(view.ok ? E_BAD : view.error, "red");
        } else applyErr(packed.error, packed.tone);
      } else applyErr(E_UNREACH, "red");
      tryStart();
      armPoll();
    }
    function tryStart() {
      if (!(state.wanted && eligible() && state.pending === null)) return;
      var id = state.nextId + 1;
      state.nextId = id;
      state.pending = id;
      state.wanted = false;
      var wire = cappedSeq(nowMs(), id);
      state.lastWire = wire;
      if (state.acceptedAt == null) paintLoading(state.lastView != null);
      var captured = { id: id, gen: state.gen, weeks: state.weeks, wire: wire };
      var p;
      inTryStart = true;
      try {
        p = opts.invoke(state.weeks, wire);
      } catch (e) {
        p = Promise.reject(e);
      } finally {
        inTryStart = false;
      }
      Promise.resolve(p).then(
        function (body) { settle(captured, body, false); },
        function () { settle(captured, null, true); }
      );
    }
    function requestLoad() {
      if (state.disabled) return;
      state.wanted = true;
      tryStart();
    }
    function setWeeks(n) {
      if (state.disabled || !choiceOk(n) || n === state.weeks) return false;
      state.weeks = n;
      bump(true);
      requestLoad();
      return true;
    }
    function onVis() {
      if (doc().hidden) bump(false);
      else requestLoad();
    }
    function onOff() { bump(false); }
    function onOn() { requestLoad(); }
    function unmount() {
      state.disabled = true;
      state.wanted = false;
      bump(false);
      doc().removeEventListener("visibilitychange", onVis);
      win().removeEventListener("online", onOn);
      win().removeEventListener("offline", onOff);
      win().removeEventListener("pagehide", unmount);
    }
    function boot() {
      if (booted) return;
      booted = true;
      requestLoad();
    }
    doc().addEventListener("visibilitychange", onVis);
    win().addEventListener("online", onOn);
    win().addEventListener("offline", onOff);
    win().addEventListener("pagehide", unmount);
    if (doc().readyState === "complete") boot();
    else win().addEventListener("DOMContentLoaded", boot);

    return {
      setWeeks: setWeeks,
      unmount: unmount,
      requestLoad: requestLoad,
      getPending: function () { return state.pending; },
      getGen: function () { return state.gen; },
      getWeeks: function () { return state.weeks; },
      getWire: function () { return state.lastWire; },
      inTryStart: function () { return inTryStart; },
    };
  }

  global.EnergyWeeks = {
    POLL_MS: POLL_MS,
    FRESH_MS: FRESH_MS,
    HOST_ID: HOST_ID,
    WEEKS_DEFAULT: WEEKS_DEFAULT,
    WEEKS_MAX: WEEKS_MAX,
    WEEK_CHOICES: WEEK_CHOICES,
    VALUES_MAX_BARS: VALUES_MAX_BARS,
    LABEL: LABEL,
    TITLE: TITLE,
    CAPTION: CAPTION,
    STALE_NOTE: STALE_NOTE,
    VACUOUS_NOTE: VACUOUS_NOTE,
    E_SCHEMA: E_SCHEMA,
    E_BAD: E_BAD,
    E_TIMEOUT: E_TIMEOUT,
    E_UNREACH: E_UNREACH,
    E_OLD_API: E_OLD_API,
    E_TZ: E_TZ,
    E_WAITING: E_WAITING,
    E_UNAUTH: E_UNAUTH,
    E_TOKEN: E_TOKEN,
    loadingText: loadingText,
    httpLine: httpLine,
    choiceOk: choiceOk,
    dayNumber: dayNumber,
    isoWeekLabel: isoWeekLabel,
    weekSpan: weekSpan,
    weekTick: weekTick,
    clockChange: clockChange,
    formatDayShort: formatDayShort,
    formatKwh1: formatKwh1,
    asOfClock: asOfClock,
    normalizeEnergyWeeks: normalizeEnergyWeeks,
    leadingGap: leadingGap,
    energyWeeksLines: energyWeeksLines,
    fromInvoke: fromInvoke,
    paintEnergyWeeks: paintEnergyWeeks,
    createEnergyWeeksScheduler: createEnergyWeeksScheduler,
    cappedSeq: cappedSeq,
  };
})(typeof window !== "undefined" ? window : globalThis);
