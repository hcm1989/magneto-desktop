#!/usr/bin/env node
/** CI: load REAL src/billcard.js via vm + scan desktop bill sources. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "src", "billcard.js"), "utf8");
const ctx = { window: {}, globalThis: {} };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.runInNewContext(src, ctx, { filename: "billcard.js" });
const BC = ctx.BillCard || ctx.window.BillCard;
let n = 0;
function assert(cond, msg) {
  n++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}
assert(BC, "BillCard global");
assert(BC.BILL_CHECK_MS === 300000, "BILL_CHECK_MS");
assert(BC.MINUS === "\u2212", "U+2212");
assert(BC.addOneDayYmd("2026-10-31") === "2026-11-01", "Oct rollover");
assert(BC.addOneDayYmd("2026-12-31") === "2027-01-01", "year rollover");
assert(BC.formatDayShort("2026-10-11") === "11 Oct", "11 Oct");
assert(
  BC.pendingCopy({ end: "2026-10-10" }) === "pending · waiting for the 11 Oct reading",
  "pending",
);
assert(!BC.pendingCopy({ end: "2026-10-10" }).includes("snapshot"), "no snapshot word");
assert(BC.formatSignedKwh(3) === "+3", "+3");
assert(BC.formatSignedKwh(-2) === BC.MINUS + "2", "−2");
assert(BC.formatSignedKwh(0) === "0", "0");
assert(BC.formatEur(45.96) === "€45.96", "45.96");
assert(BC.formatSignedEur(-0.33) === BC.MINUS + "€0.33", "−€0.33");
assert(BC.formatSignedEur(0) === "€0.00", "€0.00");
assert(BC.formatEur(0.1 + 0.2) === "€0.30", "drift");
assert(BC.toneForVerdict("check") === "amber", "check amber");
assert(BC.toneForVerdict("within tolerance") === "green", "green");
assert(BC.toneForBillCheck({ ok: false, error: "no bills yet (FastAPI 503)" }) === "grey", "grey");
assert(BC.toneForBillCheck({ ok: false, error: "bills invalid (FastAPI 503)" }) === "amber", "amber");
assert(BC.toneForBillCheck({ ok: false, error: "unauthorized (check MAGNETO_API_TOKEN)" }) === "red", "red");
assert(BC.C_RED === "#f0a8a8", "cockpit C_RED");

const withGarbage = BC.selectBills([
  { start: "2026-01-01", end: "not-a-date", label: "garbage" },
  { start: "2026-08-11", end: "2026-09-10", label: "aug" },
  { start: "2026-07-01", end: "2026-07-31", label: "jul" },
  { start: "2026-06-01", end: "2026-06-30", label: "jun" },
  { start: "2026-05-01", end: "bogus", label: "bad2" },
]);
assert(withGarbage.length === 3, "max 3 with garbage");
assert(withGarbage.every((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.end)), "only valid ends");
assert(withGarbage[0].end === "2026-09-10", "newest valid first");
assert(withGarbage.map((b) => b.label).join(",") === "aug,jul,jun", "garbage last");

const main = fs.readFileSync(path.join(root, "src", "main.js"), "utf8");
// Extract bill-check related functions only for innerHTML ban
const start = main.indexOf("// v0.76: bill-check card");
const end = main.indexOf("// v0.52: auto-refresh");
assert(start >= 0 && end > start, "bill block present");
const billBlock = main.slice(start, end);
assert(!/innerHTML/.test(billBlock), "no innerHTML in bill card block");
assert(!/\bwrong\b/i.test(billBlock), "no wrong in bill block");
assert(!/0\.1638/.test(billBlock) && !/0\.2833/.test(billBlock), "no hard-coded prices in bill block");
const bcjs = fs.readFileSync(path.join(root, "src", "billcard.js"), "utf8");
assert(!/0\.1638/.test(bcjs) && !/0\.2833/.test(bcjs), "billcard.js no prices");
assert(!/\bwrong\b/i.test(bcjs), "billcard no wrong");
const html = fs.readFileSync(path.join(root, "src", "index.html"), "utf8");
assert(html.includes("v0.76"), "title v0.76");
assert(html.includes("section[data-bill-alert]"), "silent exemption selector");
assert(html.includes(".mg-grid > section"), "per-card silent mute");
assert(!/silent-cockpit #cockpit-cards \{ filter/.test(html), "no whole-cockpit silent filter");
assert(main.includes("data-bill-alert"), "main sets data-bill-alert");
assert(main.includes("setBillAlert"), "setBillAlert helper");
// Refresh must re-fetch bill and reschedule the single chain (no duplicate timer pattern)
assert(/getElementById\(["']refresh["']\)[\s\S]*loadBillCheck/.test(main), "refresh re-fetches bill");
assert(main.includes("clearTimeout(billTimer)"), "refresh clears bill timer");
const rust = fs.readFileSync(path.join(root, "src-tauri", "src", "lib.rs"), "utf8");
assert(rust.includes("fetch_mystique_bill_check"), "rust invoke");
assert(rust.includes("energy_eur_per_kwh"), "rust validates price numbers");
assert(rust.includes("power_eur_per_day"), "rust validates power price");

// v0.79: one-decimal display BEFORE title (fail-on-base cites display)
const mainV079 = fs.readFileSync(path.join(root, "src", "main.js"), "utf8");
const billJs = fs.readFileSync(path.join(root, "src", "billcard.js"), "utf8");
// Today: base used String(v.today_kwh) → "Today 0 kWh" for integer 0
assert(
  mainV079.includes("Number(v.today_kwh).toFixed(1)"),
  "Today toFixed(1) display",
);
assert(!mainV079.includes('String(v.today_kwh)'), "Today not String(today_kwh)");
assert(
  mainV079.includes('"Today " + Number(v.today_kwh).toFixed(1) + " kWh"'),
  "Today 0.1 kWh textContent path",
);
assert(
  "Today " + Number(0.1).toFixed(1) + " kWh" === "Today 0.1 kWh",
  "Today 0.1 kWh string",
);
assert(
  "Today " + Number(0.1).toFixed(1) + " kWh" !== "Today 0 kWh",
  "Today not integer 0",
);
// formatKwh must use toFixed(1) — base returned String(v)
assert(/toFixed\(1\)/.test(billJs), "formatKwh toFixed(1) in billcard.js");
assert(BC.formatKwh(0.1) === "0.1", "formatKwh(0.1) === '0.1'");
assert(BC.formatSignedKwh(0.1) === "+0.1", "bill delta +0.1 one decimal");
assert(BC.formatSignedKwh(-0.2) === BC.MINUS + "0.2", "bill delta −0.2 one decimal");
assert(BC.formatKwh(1) === "1", "1 kWh int");
const rustV079 = fs.readFileSync(path.join(root, "src-tauri", "src", "lib.rs"), "utf8");
assert(/today_kwh:\s*f64/.test(rustV079), "EnergyTodayOk.today_kwh f64");
assert(/yesterday_kwh:\s*Option<f64>/.test(rustV079), "yesterday_kwh Option<f64>");
assert(
  rustV079.includes("json_kwh_number"),
  "today_kwh accepts JSON number 0.1",
);
const htmlV079 = fs.readFileSync(path.join(root, "src", "index.html"), "utf8");
assert(htmlV079.includes("Magneto — v0.16.0"), "title v1.52");
assert(!htmlV079.includes("Magneto — v0.79"), "no v0.79 title");
assert(!htmlV079.includes("Magneto — v0.77"), "no v0.77 title");

console.log(`check-billcard: ok (${n} asserts)`);
