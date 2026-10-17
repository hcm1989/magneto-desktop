/**
 * CI: v0.97 hour-strip screen-reader summary names each peak hour with its own offset on DST days
 * (real API frames); normal days byte-identical. REAL src/hours.js + REAL renderStrip.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { makeEl } from "./main-harness.mjs";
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
const { buildBarModel, listHourStarts, renderStrip } = ctx.HoursBars;
const FX = JSON.parse(fs.readFileSync(path.join(root, "scripts/fixtures/dst-frames.json"), "utf8"));
assert(/magneto-api@1f2a274 app\/energy_hours\.py list_hour_starts/.test(FX._source || ""), "fixture provenance: real API code");
const WH = {
  "2026-10-25": [90, 900, 800, 40, 35, 30, 80, 150, 0, 700, 1240, 420, 260],
  "2027-03-28": [900, 60, 55, 40, 35, 30, 80, 150, 0, 700, 1240, 420, 260],
  "2026-10-15": [90, 60, 55, 40, 35, 30, 80, 150, 0, 700, 1240, 420, 260],
};
const body = (day) => ({ tz: "Europe/Lisbon", today: { day, buckets: WH[day].map((wh, i) => ({ start: FX.frames[day][i], kwh: Math.round(wh / 100) / 10, wh, partial: wh === 0, in_progress: i === 12 })) } });
const WANT = {
  "2026-10-25": {
    aria: "Today by hour, max 1.5 kWh, peaks 09:00 (+00:00) 1.24 kWh, 01:00 (+01:00) 900 Wh, 01:00 (+00:00) 800 Wh",
    alt: "Top hours: 09:00 (+00:00) 1.24 kWh; 01:00 (+01:00) 900 Wh; 01:00 (+00:00) 800 Wh.",
  },
  "2027-03-28": {
    aria: "Today by hour, max 1.5 kWh, peaks 11:00 (+01:00) 1.24 kWh, 00:00 (+00:00) 900 Wh, 10:00 (+01:00) 700 Wh",
    alt: "Top hours: 11:00 (+01:00) 1.24 kWh; 00:00 (+00:00) 900 Wh; 10:00 (+01:00) 700 Wh.",
  },
  // normal day: byte-identical to v0.96 (the literal pre-change strings)
  "2026-10-15": {
    aria: "Today by hour, max 1.5 kWh, peaks 10:00 1.24 kWh, 09:00 700 Wh, 11:00 420 Wh",
    alt: "Top hours: 10:00 1.24 kWh; 09:00 700 Wh; 11:00 420 Wh.",
  },
};
const models = {};
for (const day of Object.keys(WANT)) {
  eq(JSON.stringify(listHourStarts(day, "Europe/Lisbon")), JSON.stringify(FX.frames[day]), `${day}: client frame === API frame`);
  const m = buildBarModel(body(day));
  models[day] = m;
  assert(m && m.ok, `${day}: model ok`);
  eq(m.ariaLabel, WANT[day].aria, `${day}: aria exact`);
  eq(m.textAlt, WANT[day].alt, `${day}: textAlt exact`);
}
// every named peak carries its own bar's offset on DST days
for (const day of ["2026-10-25", "2027-03-28"]) {
  const named = [...String(models[day].ariaLabel).matchAll(/(\d{2}):00 \(([+-]\d{2}:\d{2})\) /g)].map((x) => `${x[1]}${x[2]}`);
  eq(named.length, 3, `${day}: all 3 peaks named with offset`);
  const top = [...models[day].bars].filter((b) => b.kwh > 0).sort((a, b) => b.kwh - a.kwh).slice(0, 3).map((b) => `${b.start.slice(11, 13)}${b.start.slice(-6)}`);
  eq(JSON.stringify(named), JSON.stringify(top), `${day}: each peak offset === its bar start offset`);
}
assert(models["2026-10-25"].ariaLabel.includes("01:00 (+01:00) 900 Wh") && models["2026-10-25"].ariaLabel.includes("01:00 (+00:00) 800 Wh"), "fall-back: the two 01:00 hours are told apart");
// normal day: no offset anywhere (aria, textAlt, tooltips)
const nm = models["2026-10-15"];
assert(!/\(\+|\(-/.test(nm.ariaLabel + nm.textAlt + nm.bars.map((b) => b.tooltip).join("|")), "normal day: no offset anywhere");

for (const day of Object.keys(WANT)) {
  const host = makeEl("div", log);
  renderStrip(host, models[day]);
  eq(host.attrs["aria-label"], WANT[day].aria, `${day}: rendered host aria-label`);
  const alt = host.children.find((c) => c.className === "sr-only");
  eq(alt && alt.textContent, WANT[day].alt, `${day}: rendered sr-only text`);
}
eq(log.length, 0, "no innerHTML writes");
const html = read("src/index.html");
assert(html.includes("<title>Magneto — v1.12</title>") && html.includes("<h1>Magneto — v1.12</h1>") && html.includes("web v1.12 · desktop v1.12"), "html titles v1.12");
assert(read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v1.12"'), "tauri title v1.12");
eq(JSON.parse(read("package.json")).version, "0.15.0", "package unchanged");
assert(!/setTimeout|setInterval/.test(strip(read("src/hours.js"))), "no timers in hours.js");

if (fails.length) {
  for (const f of fails) console.error("FAIL", f);
  console.error(`check-sr-dst: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`check-sr-dst: ${n} asserts OK`);
