#!/usr/bin/env node
/** CI: behavioural HoursBars checks via vm + minimal DOM shim. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
let n = 0;
function assert(cond, msg) {
  n++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

const src = fs.readFileSync(path.join(root, "src", "hours.js"), "utf8");
const innerHTMLWrites = [];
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
const document = {
  createElement: (tag) => makeEl(tag),
  getElementById: () => null,
};
const ctx = { window: {}, globalThis: {}, document };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx, { filename: "hours.js" });
const HB = ctx.HoursBars || ctx.window.HoursBars;
assert(HB, "HoursBars global");

assert(HB.listHourStarts("2026-03-29").length === 23, "spring 23");
assert(HB.listHourStarts("2026-10-25").length === 25, "fall 25");
assert(HB.listHourStarts("2026-10-10").length === 24, "normal 24");

const morningApi = {
  tz: "Europe/Lisbon",
  today: {
    day: "2026-10-10",
    buckets: [
      { start: "2026-10-10T00:00:00+01:00", kwh: 0.1, wh: 100, partial: true, in_progress: false },
      { start: "2026-10-10T08:00:00+01:00", kwh: 0.3, wh: 280, partial: false, in_progress: true },
    ],
  },
};
const morning = HB.buildBarModel(morningApi);
assert(morning.bars.length === 24, "full frame 24");
assert(morning.bars.filter((b) => b.future).length >= 10, "future empties");
assert(morning.bars.find((b) => b.in_progress).opacity === HB.LIVE_OPACITY, "live opacity");
assert(
  morning.bars.find((b) => b.start.includes("T00:00")).opacity === HB.PARTIAL_OPACITY,
  "partial dim",
);

assert(HB.scaleMaxKwh([0.1, 0.3]).label === "1.0 kWh", "floor");
assert(HB.scaleMaxKwh([1.2]).label === "1.5 kWh", "1.5");

const tip = HB.tooltipFor(
  { start: "2026-10-10T14:00:00+01:00", kwh: 0.1, partial: true, in_progress: false },
  "2026-10-10T15:00:00+01:00",
);
assert(tip.includes("0.1 kWh"), "tooltip 0.1");

const dst = HB.buildBarModel({
  tz: "Europe/Lisbon",
  today: {
    day: "2026-10-25",
    buckets: [
      { start: "2026-10-25T01:00:00+01:00", kwh: 0.2, wh: 200, partial: false, in_progress: false },
      { start: "2026-10-25T01:00:00+00:00", kwh: 0.1, wh: 100, partial: false, in_progress: true },
    ],
  },
});
assert(dst.bars.length === 25, "dst 25 bars");
const tips = dst.bars.filter((b) => b.start.includes("T01:")).map((b) => b.tooltip);
assert(tips.some((t) => t.includes("+01:00")) && tips.some((t) => t.includes("+00:00")), "dst tips");

const host = makeEl("div");
HB.renderStrip(host, morning);
assert(host.attrs["data-energy-hours"] === "1", "data attr");
assert(host.attrs.role === "img", "role img");
assert(innerHTMLWrites.length === 0, "no innerHTML writes");

const errHost = makeEl("div");
HB.renderStrip(errHost, HB.buildBarModel(null, { message: "hours unavailable" }));
assert(errHost.children.some((c) => c.textContent === "hours unavailable"), "err line");
assert(innerHTMLWrites.length === 0, "still no innerHTML");

const html = fs.readFileSync(path.join(root, "src/index.html"), "utf8");
assert(html.includes("hours.js"), "hours.js script");
assert(html.includes("Magneto — v0.81"), "title v0.81");
assert(html.includes('id="energy-hours"'), "energy-hours host");
assert(html.includes("saturate(0.22)"), "silent saturate");
assert(html.includes("section[data-bill-alert]"), "bill exemption");
const main = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
assert(main.includes("fetch_mystique_energy_hours"), "invoke hours");
assert(main.includes("HoursBars.renderStrip"), "renderStrip call");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert(pkg.version === "0.15.0", "package 0.15.0");
const lib = fs.readFileSync(path.join(root, "src-tauri/src/lib.rs"), "utf8");
assert(lib.includes("fetch_mystique_energy_hours"), "rust command");
assert(lib.includes("parse_energy_hours_body"), "parse helper");

console.log(`OK check-hours.mjs (${n} asserts)`);
