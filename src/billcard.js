/**
 * v0.76 Mystique bill-check card helpers (display-only).
 * Signed deltas use U+2212 MINUS. Zero kWh → "0"; zero euro → "€0.00".
 */
(function (global) {
  var BILL_CHECK_MS = 300000;
  var MINUS = "\u2212";
  var MAX_BILLS = 3;
  var MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  var C_GREY = "#6b7280";
  var C_AMBER = "#f0d78c";
  var C_RED = "#f0a8a8";
  var C_GREEN = "#6ee7a8";

  function addOneDayYmd(ymd) {
    if (typeof ymd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    var p = ymd.split("-");
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    dt.setUTCDate(dt.getUTCDate() + 1);
    var mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    var dd = String(dt.getUTCDate()).padStart(2, "0");
    return dt.getUTCFullYear() + "-" + mm + "-" + dd;
  }
  function formatDayShort(ymd) {
    if (typeof ymd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
    var p = ymd.split("-");
    var month = MONTHS[+p[1] - 1];
    if (!month) return null;
    return +p[2] + " " + month;
  }
  function endPlusOneDate(bill) {
    if (bill && bill.snap_end_plus_1 && typeof bill.snap_end_plus_1.date === "string")
      return bill.snap_end_plus_1.date;
    if (bill && typeof bill.end === "string") return addOneDayYmd(bill.end);
    return null;
  }
  function pendingCopy(bill) {
    var ymd = endPlusOneDate(bill);
    var short = ymd ? formatDayShort(ymd) : null;
    if (short) return "pending · waiting for the " + short + " reading";
    return "pending · waiting for the next reading";
  }
  function formatKwh(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    if (Math.floor(v) === v) return String(v);
    return v.toFixed(1);
  }
  function eurCents(v) { return Math.round(Number(v) * 100); }
  function formatEur(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    var cents = eurCents(v);
    var neg = cents < 0;
    var a = Math.abs(cents);
    var whole = Math.floor(a / 100);
    var frac = String(a % 100).padStart(2, "0");
    return (neg ? MINUS : "") + "€" + whole + "." + frac;
  }
  function formatSignedKwh(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    if (v === 0) return "0";
    var body = formatKwh(Math.abs(v));
    return v > 0 ? "+" + body : MINUS + body;
  }
  function formatSignedEur(v) {
    if (typeof v !== "number" || !isFinite(v)) return null;
    if (Math.round(v * 100) === 0) return "€0.00";
    var cents = Math.abs(eurCents(v));
    var whole = Math.floor(cents / 100);
    var frac = String(cents % 100).padStart(2, "0");
    var body = "€" + whole + "." + frac;
    return v > 0 ? "+" + body : MINUS + body;
  }
  function statusCopy(bill) {
    var st = bill && bill.status;
    if (st === "ok") return "ok";
    if (st === "partial") return "partial (late snapshot)";
    if (st === "pending") return pendingCopy(bill);
    if (st === "unknown") {
      return bill.reason ? "unknown · " + bill.reason : "unknown";
    }
    if (st === "invalid") {
      return bill.reason ? "invalid · " + bill.reason : "invalid";
    }
    return String(st || "unknown");
  }
  function isYmd(s) {
    return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
  }
  function selectBills(bills) {
    if (!Array.isArray(bills)) return [];
    var copy = bills.slice();
    copy.sort(function (a, b) {
      var aeOk = isYmd(a && a.end);
      var beOk = isYmd(b && b.end);
      if (aeOk !== beOk) return aeOk ? -1 : 1;
      var ae = aeOk ? a.end : "";
      var be = beOk ? b.end : "";
      if (ae !== be) return be < ae ? -1 : 1;
      var as = isYmd(a && a.start) ? a.start : "";
      var bs = isYmd(b && b.start) ? b.start : "";
      return bs < as ? -1 : bs > as ? 1 : 0;
    });
    return copy.slice(0, MAX_BILLS);
  }
  function toneForBillCheck(result) {
    if (!result) return "red";
    if (result.ok === false) {
      var e = String(result.error || "");
      if (e.indexOf("no bills yet") !== -1) return "grey";
      if (e.indexOf("bills invalid") !== -1) return "amber";
      return "red";
    }
    return null;
  }
  function toneForVerdict(verdict) {
    if (verdict === "within tolerance") return "green";
    if (verdict === "check") return "amber";
    return null;
  }
  function colorForTone(tone) {
    if (tone === "grey") return C_GREY;
    if (tone === "amber") return C_AMBER;
    if (tone === "red") return C_RED;
    if (tone === "green") return C_GREEN;
    return undefined;
  }

  global.BillCard = {
    BILL_CHECK_MS: BILL_CHECK_MS,
    MINUS: MINUS,
    MAX_BILLS: MAX_BILLS,
    addOneDayYmd: addOneDayYmd,
    formatDayShort: formatDayShort,
    endPlusOneDate: endPlusOneDate,
    pendingCopy: pendingCopy,
    formatKwh: formatKwh,
    formatEur: formatEur,
    formatSignedKwh: formatSignedKwh,
    formatSignedEur: formatSignedEur,
    statusCopy: statusCopy,
    selectBills: selectBills,
    toneForBillCheck: toneForBillCheck,
    toneForVerdict: toneForVerdict,
    colorForTone: colorForTone,
    C_GREY: C_GREY,
    C_AMBER: C_AMBER,
    C_RED: C_RED,
    C_GREEN: C_GREEN,
  };
})(typeof window !== "undefined" ? window : globalThis);
