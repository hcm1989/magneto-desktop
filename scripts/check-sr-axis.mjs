/**
 * CI: v1.04 hour-strip axis for screen readers. The visual 00 06 12 18 row is aria-hidden; the group
 * gets aria-describedby → one aria-hidden sr-only sentence (DST-aware). Per-bar labels, list/listitem,
 * group label, textAlt and axis positions byte-identical to v1.03 (golden recorded on main 5e22791).
 * REAL src/hours.js + REAL renderStrip on the fake DOM (textContent/setAttribute only).
 * GEN=1 prints the golden instead of checking.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
const H = ctx.HoursBars;
const DAYS = ["2026-10-15", "2026-10-25", "2027-03-28", "2026-03-29"];
const body = (day) => {
  const fr = H.listHourStarts(day, "Europe/Lisbon");
  return { tz: "Europe/Lisbon", today: { day, buckets: fr.slice(0, 14).map((start, i) => { const wh = [90, 900, 800, 40, 35, 30, 80, 150, 0, 700, 1240, 420, 260, 120][i]; return { start, kwh: Math.round(wh / 100) / 10, wh, partial: wh === 0, in_progress: i === 13 }; }) } };
};
const render = (m) => { const host = makeEl("div", log); H.renderStrip(host, m); return host; };
const kids = (h) => h.children;
const core = (h) => {
  const list = kids(h).find((c) => c.attrs.role === "list");
  const axis = kids(h).find((c) => c.className === "hours-axis");
  const alt = kids(h).find((c) => c.tagName === "P" && c.className === "sr-only");
  return {
    group: [h.attrs.role || null, h.attrs["aria-label"] || null],
    items: list ? list.children.map((b) => [b.attrs.role, b.title, ("aria-label" in b.attrs ? "ARIA-LABEL-PRESENT" : b.title), b.attrs["data-state"]] /* v1.09: name = title (no aria-label) */) : null,
    axisPct: axis ? axis.children.map((s) => [s.attrs["data-axis-label"], s.attrs["data-axis-pct"], s.textContent]) : null,
    textAlt: alt ? alt.textContent : null,
  };
};
const models = Object.fromEntries(DAYS.map((d) => [d, H.buildBarModel(body(d))]));
const hosts = Object.fromEntries(DAYS.map((d) => [d, render(models[d])]));
const GOLD_P = "scripts/fixtures/sr-axis-golden.json";
if (process.env.GEN === "1") { console.log(JSON.stringify(Object.fromEntries(DAYS.map((d) => [d, core(hosts[d])])), null, 1)); process.exit(0); }
const GOLD = JSON.parse(read(GOLD_P));
const HEAD = "Hour marks 00, 06, 12 and 18";
const WANT = {
  "2026-10-15": `${HEAD}; 24 bars, one per hour from 00:00.`,
  "2026-10-25": `${HEAD}; 25 bars, 01:00 twice (+01:00, then +00:00).`,
  "2027-03-28": `${HEAD}; 23 bars, 01:00 skipped (clocks forward).`,
  "2026-03-29": `${HEAD}; 23 bars, 01:00 skipped (clocks forward).`,
};
const descOf = (h) => kids(h).find((c) => c.attrs && c.attrs["data-axis-desc"] === "1");
// T1 model sentence exact per day, and in the unavailable model
for (const d of DAYS) eq(models[d] && models[d].axisDesc, WANT[d], `T1 ${d} model axisDesc`);
const err = H.buildBarModel(null);
eq(err.axisDesc, `${HEAD}.`, "T1 error model axisDesc");
// T2 derived from the frame, not hard-coded (synthetic frames)
const f24 = H.listHourStarts("2026-10-15", "Europe/Lisbon");
eq(typeof H.axisDescFor === "function" && H.axisDescFor(f24.filter((s) => !s.includes("T02:"))), `${HEAD}; 23 bars, 02:00 skipped (clocks forward).`, "T2 synthetic 23 h skips 02");
const f25 = f24.slice(0, 4).concat([f24[3].replace("+01:00", "-05:00")], f24.slice(4));
eq(typeof H.axisDescFor === "function" && H.axisDescFor(f25), `${HEAD}; 25 bars, 03:00 twice (+01:00, then -05:00).`, "T2 synthetic 25 h 03 twice, frame order");
eq(typeof H.axisDescFor === "function" && H.axisDescFor([]), `${HEAD}.`, "T2 empty frame");
// T3 rendered: group describedby → one aria-hidden sr-only span carrying the sentence; axis aria-hidden
for (const d of DAYS) {
  const h = hosts[d];
  const desc = descOf(h);
  const axis = kids(h).find((c) => c.className === "hours-axis");
  eq(h.attrs["aria-describedby"], "energy-hours-axis-desc", `T3 ${d} group aria-describedby`);
  eq(desc && desc.attrs.id, "energy-hours-axis-desc", `T3 ${d} desc id`);
  eq(desc && desc.attrs["aria-hidden"], "true", `T3 ${d} desc aria-hidden (read once, as description)`);
  eq(desc && desc.textContent, WANT[d], `T3 ${d} rendered desc text`);
  eq(desc && desc.style.clip, "rect(0,0,0,0)", `T3 ${d} desc visually hidden`);
  eq(axis && axis.attrs["aria-hidden"], "true", `T3 ${d} axis aria-hidden`);
}
// T4 a11y core byte-identical to main + description present
for (const d of DAYS) {
  eq(JSON.stringify(core(hosts[d])), JSON.stringify(GOLD[d]), `T4 ${d} a11y core === v1.03`);
  assert(descOf(hosts[d]) && descOf(hosts[d]).textContent.startsWith(HEAD), `T4 ${d} description present`);
}
// T5 single id, axis has no role, order: list, axis, alt, desc; aria-label not the description
for (const d of DAYS) {
  const h = hosts[d];
  const ids = kids(h).filter((c) => c.attrs.id === "energy-hours-axis-desc").length;
  eq(ids, 1, `T5 ${d} exactly one desc id`);
  const order = kids(h).map((c) => c.attrs.role === "list" ? "list" : c.className === "hours-axis" ? "axis" : c.attrs["data-axis-desc"] ? "desc" : c.tagName === "P" ? "alt" : "-").filter((x) => x !== "-").join(",");
  eq(order, "list,axis,alt,desc", `T5 ${d} order`);
  const axis = kids(h).find((c) => c.className === "hours-axis");
  assert(axis && !("role" in axis.attrs), `T5 ${d} axis has no role`);
  assert(!String(h.attrs["aria-label"]).includes(HEAD), `T5 ${d} aria-label is not the axis sentence`);
}
eq(log.length, 0, "T5 no innerHTML writes");
// T6 pins: titles v1.04, package 0.15.0, no timers in hours.js
const html = read("src/index.html");
assert(html.includes("<title>Magneto — v1.52</title>") && html.includes("<h1>Magneto — v1.52</h1>") && html.includes("web v1.51 · desktop v1.52"), "T6 html titles v1.52");
assert(read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v1.52"'), "T6 tauri title v1.52");
eq(JSON.parse(read("package.json")).version, "0.15.0", "T6 package 0.15.0");
const src = strip(read("src/hours.js"));
assert(!/setInterval|setTimeout|magneto-refresh|innerHTML/.test(src), "T6 hours.js: no timers/refresh/innerHTML");
assert(/aria-describedby/.test(src), "T6 hours.js sets aria-describedby");
if (fails.length) { for (const f of fails) console.error("FAIL", f); console.error(`check-sr-axis: ${fails.length}/${n} failed`); process.exit(1); }
console.log(`check-sr-axis: ${n} asserts OK`);
