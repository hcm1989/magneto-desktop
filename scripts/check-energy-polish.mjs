/**
 * CI: v0.95 energy polish (desktop). REAL src/hours.js + src/days.js models, the REAL renderers on
 * an inspectable fake DOM, and the REAL main.js (scripts/main-harness.mjs) for the Today line and
 * the unchanged timers. Per-bar labels must be reachable (group/list/listitem, no role=img) and
 * equal the tooltip text.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

const log = [];
const ctx = { console, Intl, Date, Math, Number, String, Array, Object, JSON, isFinite, parseInt, document: { createElement: (t) => makeEl(t, log) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/hours.js"), ctx, { filename: "hours.js" });
vm.runInContext(read("src/days.js"), ctx, { filename: "days.js" });
const HB = ctx.HoursBars, DB = ctx.DaysBars;
const fn = (m, k) => (m && typeof m[k] === "function" ? m[k] : () => undefined);

// ---------- hours ----------
const day = "2026-10-15";
const st = (h) => `${day}T${String(h).padStart(2, "0")}:00:00+01:00`;
const WH = { 0: 40, 1: 40, 2: 35, 3: 30, 4: 30, 5: 45, 6: 120, 8: 999, 9: 1620 };
const buckets = [];
for (let h = 0; h <= 10; h++) {
  if (h === 7) buckets.push({ start: st(h), kwh: 0, wh: 0, partial: true, in_progress: false });
  else if (h === 10) buckets.push({ start: st(h), kwh: 0.3, wh: 310, partial: true, in_progress: true });
  else buckets.push({ start: st(h), kwh: Math.round(WH[h] / 100) / 10, wh: WH[h], partial: false, in_progress: false });
}
buckets[5].partial = true;
const hoursApi = { tz: "Europe/Lisbon", today: { day, buckets } };
const hm = fn(HB, "buildBarModel")(hoursApi);
const hb = (h) => hm.bars[h] || {};
assert(hm && hm.ok, "hours model ok");
eq(hb(1).tooltip, "01:00–02:00 · 40 Wh", "40 Wh hour tooltip");
eq(hb(9).tooltip, "09:00–10:00 · 1.62 kWh", "1.62 kWh hour tooltip");
eq(hb(8).tooltip, "08:00–09:00 · 999 Wh", "999 Wh stays Wh");
eq(hb(7).tooltip, "07:00–08:00 · no data", "gap tooltip");
eq(hb(10).tooltip, "10:00–11:00 · 310 Wh so far", "current hour tooltip");
eq(hb(13).tooltip, "13:00–14:00 · later today", "future tooltip");
eq(hb(5).tooltip, "05:00–06:00 · 45 Wh · partial", "partial hour with energy");
assert(hb(1).empty === false, "40 Wh hour is not empty");
eq(hb(1).wh, 40, "exact wh kept");
for (const [h, s] of [[7, "gap"], [10, "live"], [13, "future"], [9, "value"], [5, "partial"]]) eq(hb(h).state, s, `hour ${h} state`);
eq(fn(HB, "formatEnergyWh")(999), "999 Wh", "boundary 999 Wh");
eq(fn(HB, "formatEnergyWh")(1000), "1.00 kWh", "boundary 1.00 kWh");
eq(HB.CAPTION, "Today by hour", "hours caption");
assert(String(hm.ariaLabel).startsWith("Today by hour, max 2.0 kWh, peaks 09:00 1.62 kWh, 08:00 999 Wh"), `hours aria: ${hm.ariaLabel}`);
const zm = fn(HB, "buildBarModel")({ tz: "Europe/Lisbon", today: { day, buckets: [{ start: st(0), kwh: 0, wh: 0, partial: false, in_progress: false }, { start: st(1), kwh: 0, wh: 5, partial: false, in_progress: true }] } });
eq(zm.bars[0].state, "zero", "state zero");
eq(zm.bars[0].tooltip, "00:00–01:00 · 0 Wh", "zero tooltip");
const dstStarts = fn(HB, "listHourStarts")("2026-10-25", "Europe/Lisbon") || [];
eq(dstStarts.length, 25, "DST frame 25 slots");
const dm = fn(HB, "buildBarModel")({ tz: "Europe/Lisbon", today: { day: "2026-10-25", buckets: dstStarts.slice(0, 4).map((s, i) => ({ start: s, kwh: 0.1, wh: 100, partial: false, in_progress: i === 3 })) } });
eq(dm.bars[0].tooltip, "00:00–01:00 (+01:00) · 100 Wh", "DST day: offset shown");
eq(dm.bars[3].tooltip, "02:00–03:00 (+00:00) · 100 Wh so far", "DST day: live hour offset");

// ---------- days ----------
const daysApi = { tz: "Europe/Lisbon", days: [
  { day: "2026-10-09", wh: 9800, kwh: 9.8, partial: false, dst_hours: 24, today: false, in_progress: false },
  { day: "2026-10-10", wh: null, kwh: null, partial: true, dst_hours: 24, today: false, in_progress: false },
  { day: "2026-10-11", wh: 12400, kwh: 12.4, partial: false, dst_hours: 24, today: false, in_progress: false },
  { day: "2026-10-12", wh: 5100, kwh: 5.1, partial: true, dst_hours: 24, today: false, in_progress: false },
  { day: "2026-10-13", wh: 8000, kwh: 8.0, partial: false, dst_hours: 25, today: false, in_progress: false },
  { day: "2026-10-14", wh: 11200, kwh: 11.2, partial: false, dst_hours: 24, today: false, in_progress: false },
  { day: "2026-10-15", wh: 3300, kwh: 3.3, partial: true, dst_hours: 24, today: true, in_progress: true },
] };
const ym = fn(DB, "buildDayBarModel")(daysApi);
const yb = (i) => ym.bars[i] || {};
eq(yb(2).tooltip, "Sun 11 Oct · 12.4 kWh", "day tooltip");
eq(yb(1).tooltip, "Sat 10 Oct · no data", "missing day");
eq(yb(3).tooltip, "Mon 12 Oct · 5.1 kWh · partial", "partial day");
eq(yb(6).tooltip, "Thu 15 Oct · today · 3.3 kWh so far", "today so far (v1.05)");
eq(yb(4).tooltip, "Tue 13 Oct · 8.0 kWh · 25 h day (clocks back)", "DST suffix (v1.05)");
eq(yb(6).label, "Thu", "axis keeps Thu");
for (const [i, s] of [[1, "gap"], [6, "live"], [3, "partial"], [2, "value"]]) eq(yb(i).state, s, `day ${i} state`);
eq(DB.CAPTION, "Last 7 days", "days caption");
assert(String(ym.ariaLabel).startsWith("Last 7 days, max 12.5 kWh"), `days aria: ${ym.ariaLabel}`);

// ---------- REAL renderers: labels reachable and === tooltip ----------
function checkStrip(name, host, model, capText) {
  eq(host.attrs.role, "group", `${name}: container role=group (not img)`);
  eq(host.attrs["aria-label"], model.ariaLabel, `${name}: group label === model aria`);
  const track = host.children.find((c) => c.attrs.role === "list");
  assert(!!track, `${name}: track role=list`);
  const items = (track ? track.children : []).filter((c) => c.attrs.role === "listitem");
  eq(items.length, model.bars.length, `${name}: one listitem per bar`);
  items.forEach((el, i) => {
    assert(el.title && !("aria-label" in el.attrs), `${name} bar ${i}: title only, no aria-label (v1.09)`);
    eq(el.title, model.bars[i].tooltip, `${name} bar ${i}: name (title) === model tooltip`);
    eq(el.attrs["data-state"], model.bars[i].state, `${name} bar ${i}: data-state`);
    assert(!("aria-hidden" in el.attrs), `${name} bar ${i}: not aria-hidden`);
  });
  const cap = host.children.find((c) => c.attrs["data-caption"] === "1");
  eq(cap && cap.text, capText, `${name}: caption rendered`); // v1.40: .text = own text or the children's (days caption is a button)
  return items;
}
const hh = makeEl("div", log);
fn(HB, "renderStrip")(hh, hm);
const hi = checkStrip("hours", hh, hm, "Today by hour");
eq(hi[10] && hi[10].style.boxShadow, "inset 0 1px 0 rgba(229, 231, 235, 0.6)", "hours: live edge on in-progress bar");
eq(hi[7] && hi[7].style.height, "6px", "hours: gap 6px");
eq(hi[7] && hi[7].style.border, "1px dashed rgba(255, 255, 255, 0.18)", "hours: gap dashed");
assert(hi[1] && parseFloat(hi[1].style.height) >= 4, "hours: 40 Wh bar drawn (height ≥ 4%)");
const maxEl = hh.children.find((c) => c.className === "hours-max");
eq(maxEl && maxEl.textContent, "max 2.0 kWh", "hours: max label");
const dh = makeEl("div", log);
fn(DB, "renderStrip")(dh, ym);
const di = checkStrip("days", dh, ym, "Last 7 days");
eq(di[6] && di[6].style.boxShadow, "inset 0 1px 0 rgba(229, 231, 235, 0.6)", "days: live edge on today");
eq(di[1] && di[1].style.border, "1px dashed rgba(255, 255, 255, 0.18)", "days: missing day dashed");
eq(log.length, 0, "no innerHTML writes");

// ---------- REAL main.js: Today line tokens + unchanged cadence ----------
const stub = async (cmd) => {
  // v1.20: Energy today + hours ride one energy snapshot invoke
  if (cmd === "fetch_mystique_energy_snapshot") return { today: { ok: { today_kwh: 3.3, partial: true, since: "00:12", yesterday_kwh: 11.2, yesterday_partial: false } }, hours: { ok: hoursApi } };
  if (cmd === "fetch_mystique_energy_days") return daysApi;
  throw new Error(cmd + " offline in test");
};
let h = null;
try { h = await loadRealMain(root, { invoke: stub }); await h.boot(); await h.advance(1000); } catch (e) { h = null; }
assert(!!h, "harness booted");
if (h) {
  const t = h.els["energy-today"];
  const toks = (t.children || []).map((c) => (c.attrs ? [c.attrs["data-today-token"], c.textContent, c.style.whiteSpace] : ["text", c.textContent]));
  eq(JSON.stringify(toks), JSON.stringify([["today", "Today 3.3 kWh", "nowrap"], ["text", " "], ["yesterday", "· yesterday 11.2 kWh", "nowrap"], ["text", " "], ["since", "· counting since 00:12", "nowrap"]]), "Today line: nowrap tokens with a plain space (wrap point) between");
  const hostH = h.els["energy-hours"];
  eq(hostH.attrs.role, "group", "main: hours strip rendered as group");
  const hostD = h.els["energy-days"];
  eq(hostD.attrs.role, "group", "main: days strip rendered as group");
  const d0 = h.count("fetch_mystique_energy_days");
  await h.advance(300000);
  eq(h.count("fetch_mystique_energy_days") - d0, 1, "days: one fetch per 5 min (no 12 s hook)");
  eq(h.count("fetch_mystique_energy_hours") + h.count("fetch_mystique_energy_today"), 0, "hours strip rides the existing card load (no own timer; v1.20: the energy snapshot)");
}
const mainSrc = strip(read("src/main.js"));
eq((mainSrc.match(/setTimeout\(/g) || []).length, 7, "main.js: timer count (7, v1.56 adds the energy-cost chain)");
assert(/const AUTO_REFRESH_MS = 12000;/.test(mainSrc), "12 s tick unchanged");
assert(!/setTimeout|setInterval|magneto-refresh|addEventListener/.test(strip(read("src/hours.js")) + strip(read("src/days.js"))), "strip modules add no timers/hooks");
eq(DB.DAYS_POLL_MS, 300000, "DAYS_POLL_MS unchanged");

// ---------- titles / package ----------
const html = read("src/index.html");
assert(html.includes("<title>Magneto — v1.56</title>") && html.includes("<h1>Magneto — v1.56</h1>") && html.includes("web v1.51 · desktop v1.56"), "html titles v1.52");
assert(read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v1.56"'), "tauri title v1.52");
eq(JSON.parse(read("package.json")).version, "0.15.0", "package unchanged");

if (fails.length) {
  for (const f of fails) console.error("FAIL", f);
  console.error(`check-energy-polish: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`check-energy-polish: ${n} asserts OK`);
