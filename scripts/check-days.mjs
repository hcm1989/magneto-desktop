#!/usr/bin/env node
/** CI: v0.86 7-day bars — wiring (fail-on-main) + DaysBars + innerHTML trap + 5 min poll. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
let n = 0;
const fails = [];
function assert(cond, msg) {
  n++;
  if (!cond) {
    fails.push(msg);
    console.error("FAIL:", msg);
  }
}
process.on("beforeExit", () => {
  if (fails.length) {
    console.error(`check-days: ${fails.length} of ${n} asserts FAILED`);
    process.exit(1);
  }
});

const html = fs.readFileSync(path.join(root, "src/index.html"), "utf8");
const main = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
const lib = fs.readFileSync(path.join(root, "src-tauri/src/lib.rs"), "utf8");
const conf = fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json"), "utf8");

assert(html.includes('id="energy-days"'), "energy-days host");
assert(
  /id="energy-hours"[\s\S]*?id="energy-days"[\s\S]*?id="ingest-health"/.test(html),
  "days after hours before ingest",
);
assert(html.includes("days.js"), "days.js script");
assert(html.includes("Magneto — v0.16.0"), "html title v1.52");
assert(conf.includes('"title": "Magneto — v0.16.0"'), "tauri window title v1.52");
assert(main.includes("fetch_mystique_energy_days"), "invoke days");
assert(main.includes("loadEnergyDays"), "loadEnergyDays");
assert(main.includes("scheduleEnergyDays"), "scheduleEnergyDays");
assert(main.includes("DaysBars.renderStrip"), "renderStrip call");
assert(main.includes("DAYS_POLL_MS") || main.includes("300000"), "5 min poll");
// Refresh wires days
assert(/refresh"\)\.addEventListener[\s\S]*?loadEnergyDays/.test(main), "Refresh loads days");
// Must NOT call fetch_mystique_energy_days inside the 12s load()/refresh body exclusively —
// ensure daysTimer is separate from AUTO_REFRESH_MS chain
assert(main.includes("AUTO_REFRESH_MS = 12000") || main.includes("AUTO_REFRESH_MS = 12_000") || main.includes("const AUTO_REFRESH_MS = 12000"), "12s still present for cockpit");
assert(main.includes("clearTimeout(daysTimer)"), "days timer cleared on visibility");
assert(lib.includes("fetch_mystique_energy_days"), "rust command");
assert(lib.includes("parse_energy_days_body"), "rust parse");
assert(lib.includes("as_f64()"), "as_f64 present");
assert(lib.includes("mod energy_days_parse_tests"), "cargo days tests module");

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert(pkg.version === "0.16.0", "package 0.16.0");

const daysPath = path.join(root, "src/days.js");
assert(fs.existsSync(daysPath), "src/days.js present");
const src = fs.readFileSync(daysPath, "utf8");
assert(!/\.innerHTML\s*=/.test(src), "days.js source has no innerHTML assign");
assert(!/\.insertAdjacentHTML\s*\(/.test(src), "days.js source has no insertAdjacentHTML call");
assert(/SCALE_FLOOR\s*=\s*5/.test(src), "mutation: SCALE_FLOOR=5");
assert(/SCALE_STEP\s*=\s*2\.5/.test(src), "mutation: SCALE_STEP=2.5");
assert(/DAYS_POLL_MS\s*=\s*300000/.test(src), "mutation: DAYS_POLL_MS");

const innerHTMLWrites = [];
const insertAdjWrites = [];
function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {},
    attrs: {},
    className: "",
    title: "",
    textContent: "",
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
    getAttribute(k) {
      return this.attrs[k];
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    replaceChildren(...nodes) {
      this.children = nodes.slice();
    },
    removeChild(c) { // v1.42 F: renderStrip keeps the toggle and removes its siblings
      const i = this.children.indexOf(c);
      if (i < 0) throw new Error("removeChild: not a child");
      this.children.splice(i, 1);
      return c;
    },
    insertAdjacentHTML(pos, html) {
      insertAdjWrites.push({ pos, html: String(html) });
    },
  };
  Object.defineProperty(el, "innerHTML", {
    get() {
      return this._ih || "";
    },
    set(v) {
      innerHTMLWrites.push(String(v));
      this._ih = String(v);
    },
  });
  return el;
}
const document = { createElement: (tag) => makeEl(tag), getElementById: () => null };
const ctx = { window: {}, globalThis: {}, document };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx, { filename: "days.js" });
const DB = ctx.DaysBars;
assert(DB, "DaysBars global");
assert(DB.SCALE_FLOOR === 5.0, "floor 5");
assert(DB.SCALE_STEP === 2.5, "step 2.5");
assert(DB.DAYS_POLL_MS === 300000, "cadence: DAYS_POLL_MS is 300000 not 12000");
assert(DB.weekdayShort("2026-10-12") === "Mon", "Mon");
assert(DB.weekdayShort("2026-10-14") === "Wed", "Wed");
// v0.87 riders (Benje): weekday from getUTCDay on the date string; impossible dates → em dash
assert(DB.weekdayShort("2026-02-30") === "—", "rider: impossible 2026-02-30 → —");
assert(DB.weekdayShort("2026-13-01") === "—", "rider: impossible month 13 → —");
assert(DB.weekdayShort("2025-02-29") === "—", "rider: non-leap 02-29 → —");
assert(DB.weekdayShort("2024-02-29") === "Thu", "rider: leap 2024-02-29 Thu");
assert(DB.weekdayShort("2026-03-29") === "Sun" && DB.weekdayShort("2026-10-25") === "Sun", "rider: DST days Sun");
{
  const body = src.slice(src.indexOf("function weekdayShort"), src.indexOf("function tooltipFor"));
  assert(body.includes("getUTCDay") && !body.includes("Intl.DateTimeFormat"), "rider: weekday via getUTCDay, no Intl");
}

const sc = DB.scaleMaxKwh([0.3]);
assert(sc.maxY === 5.0, "floor when under");
assert(DB.scaleMaxKwh([6.1]).maxY === 7.5, "step 2.5");

const sample = {
  tz: "Europe/Lisbon",
  as_of: "2026-10-14T19:00:00+01:00",
  days_requested: 7,
  days: [
    { day: "2026-10-08", day_start: "x", wh: 12000, kwh: 12.0, partial: false, dst_hours: 24, today: false, in_progress: false },
    { day: "2026-10-09", day_start: "x", wh: null, kwh: null, partial: true, dst_hours: 24, today: false, in_progress: false },
    { day: "2026-10-10", day_start: "x", wh: 5000, kwh: 5.0, partial: true, dst_hours: 24, today: false, in_progress: false },
    { day: "2026-10-11", day_start: "x", wh: 8000, kwh: 8.0, partial: false, dst_hours: 24, today: false, in_progress: false },
    { day: "2026-10-12", day_start: "x", wh: 9000, kwh: 9.0, partial: false, dst_hours: 24, today: false, in_progress: false },
    { day: "2026-10-13", day_start: "x", wh: 7000, kwh: 7.0, partial: false, dst_hours: 25, today: false, in_progress: false },
    { day: "2026-10-14", day_start: "x", wh: 3000, kwh: 3.0, partial: true, dst_hours: 24, today: true, in_progress: true },
  ],
};
const m = DB.buildDayBarModel(sample);
assert(m.ok && m.bars.length === 7, "7 bars");
assert(m.bars[1].empty, "null empty");
assert(m.bars[2].partial && m.bars[2].marker && m.bars[2].opacity === 0.4, "partial");
assert(m.bars[6].in_progress && m.bars[6].opacity === 1, "today bright");
assert(m.bars[5].tooltip.includes("25 h day"), "DST tip");
assert(m.bars[2].tooltip === "Sat 10 Oct · 5.0 kWh · partial", "date+kWh tip (v0.95 Sat 10 Oct)");

const host = makeEl("div");
DB.renderStrip(host, m);
assert(host.attrs["data-energy-days"] === "1", "marker");
assert(host.attrs.role === "group", "role (v0.95 group)");
const track = host.children.find((c) => c.className === "days-track");
assert(track && track.children.length === 7, "7 DOM bars");
assert(track.children.some((c) => c.children.some((x) => x.attrs["data-partial-marker"] === "1")), "marker el");
DB.renderStrip(host, DB.buildDayBarModel(null, { message: "days unavailable" }));
assert(!host.attrs.role, "role cleared");
assert(host.children.some((c) => c.textContent === "days unavailable"), "err text");
assert(innerHTMLWrites.length === 0, "no innerHTML writes");
assert(insertAdjWrites.length === 0, "no insertAdjacentHTML writes");

// v0.87 rider (Benje): cadence on the REAL main.js (index.html script order) with fake timers —
// no rebuilt scheduler. Days: boot, 5 min, 10 min; never on the 12 s tick; visible + Refresh.
{
  const { loadRealMain } = await import("./main-harness.mjs");
  const h = await loadRealMain(root, { invoke: async (cmd) => { throw new Error(cmd + " (FastAPI 503)"); } });
  const D = "fetch_mystique_energy_days";
  await h.boot();
  assert(h.count(D) === 1, "cadence(main.js): days fetch at t=0");
  await h.advance(12_000);
  assert(h.count(D) === 1 && h.count("fetch_health") >= 2, "cadence(main.js): no days fetch on the 12 s tick");
  await h.advance(300_000 - 12_000);
  assert(h.count(D) === 2 && h.callTimes(D)[1] === 300_000, "cadence(main.js): days at 5 min");
  await h.advance(300_000);
  assert(h.count(D) === 3 && h.callTimes(D)[2] === 600_000, "cadence(main.js): days at 10 min");
  await h.setHidden(true);
  await h.advance(900_000);
  assert(h.count(D) === 3, "cadence(main.js): paused while hidden");
  await h.setHidden(false);
  assert(h.count(D) === 4, "cadence(main.js): one days fetch on visible");
  await h.clickRefresh();
  assert(h.count(D) === 5, "cadence(main.js): one days fetch on Refresh");
}

// Mutation-check key wiring
assert(main.includes("loadEnergyDays().then(scheduleEnergyDays)"), "mutation: DOMContentLoaded days");
assert(lib.includes('energy/days?days=7'), "mutation: rust hits ?days=7");

if (!fails.length) console.log(`OK check-days.mjs (${n} asserts)`);
