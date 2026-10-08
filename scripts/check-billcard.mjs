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
assert(fs.readFileSync(path.join(root, "src", "index.html"), "utf8").includes("v0.76"), "title v0.76");
assert(fs.readFileSync(path.join(root, "src-tauri", "src", "lib.rs"), "utf8").includes("fetch_mystique_bill_check"), "rust invoke");

console.log(`check-billcard: ok (${n} asserts)`);
