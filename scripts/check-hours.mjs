#!/usr/bin/env node
/** CI: wiring guards first, then behavioural HoursBars + DOM checks. */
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

const html = fs.readFileSync(path.join(root, "src/index.html"), "utf8");
const main = fs.readFileSync(path.join(root, "src/main.js"), "utf8");
const lib = fs.readFileSync(path.join(root, "src-tauri/src/lib.rs"), "utf8");
const conf = fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json"), "utf8");
assert(html.includes('id="energy-hours"'), "energy-hours host");
assert(/id="energy-today"[\s\S]*?id="energy-hours"/.test(html), "strip under Today");
assert(html.includes("Magneto — v0.16.0"), "html title v1.52");
assert(conf.includes('"title": "Magneto — v0.16.0"'), "tauri window title v1.52");
assert(!conf.includes("v0.79"), "no v0.79 in tauri.conf");
assert(main.includes('await epick("hours")') && main.includes('invoke("fetch_mystique_energy_snapshot")'), "invoke hours (v1.20: via the energy snapshot)");
assert(main.includes("HoursBars.renderStrip"), "renderStrip call");
assert(lib.includes("fetch_mystique_energy_hours"), "rust command");
assert(lib.includes("clamps_negative_kwh") || lib.includes("kwh_raw"), "rust clamps negative");
assert(lib.includes("tolerates_malformed_yesterday") || lib.includes("tolerate"), "rust tolerates yesterday");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert(pkg.version === "0.16.0", "package 0.16.0");
const hoursPath = path.join(root, "src/hours.js");
assert(fs.existsSync(hoursPath), "src/hours.js present");

const src = fs.readFileSync(hoursPath, "utf8");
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
vm.runInNewContext(src, ctx, { filename: "hours.js" });
const HB = ctx.HoursBars;
assert(HB, "HoursBars global");

assert(HB.listHourStarts("2026-03-29").length === 23, "spring 23");
assert(HB.listHourStarts("2026-10-25").length === 25, "fall 25");
assert(HB.listHourStarts("2026-10-10").length === 24, "normal 24");

for (const [day, len] of [
  ["2026-03-29", 23],
  ["2026-10-10", 24],
  ["2026-10-25", 25],
]) {
  const frame = HB.listHourStarts(day);
  const slots = HB.axisLabelSlots(frame);
  assert(slots.some((s) => s.label === "00" && s.pct === 0), `${day} 00@0`);
  for (const h of ["06", "12", "18"]) {
    const s = slots.find((x) => x.label === h);
    const expectIdx = frame.findIndex((x) => x.includes(`T${h}:`));
    assert(s && s.idx === expectIdx && Math.abs(s.pct - (expectIdx / len) * 100) < 1e-9, `${day} ${h}`);
  }
}

const morning = HB.buildBarModel({
  tz: "Europe/Lisbon",
  today: {
    day: "2026-10-10",
    buckets: [
      { start: "2026-10-10T00:00:00+01:00", kwh: 0.1, wh: 100, partial: true, in_progress: false },
      { start: "2026-10-10T08:00:00+01:00", kwh: 0.3, wh: 280, partial: false, in_progress: true },
    ],
  },
});
assert(morning.bars.length === 24, "full frame 24");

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
const foldTips = dst.bars.filter((b) => b.start.includes("T01:")).map((b) => b.tooltip);
assert(JSON.stringify(foldTips) === JSON.stringify(["01:00–02:00 (+01:00) · 200 Wh", "01:00–02:00 (+00:00) · 100 Wh so far"]), "v0.96 fold tips exact (own offset each) " + JSON.stringify(foldTips));

const neg = HB.buildBarModel({
  tz: "Europe/Lisbon",
  today: {
    day: "2026-10-10",
    buckets: [{ start: "2026-10-10T08:00:00+01:00", kwh: -0.5, wh: 0, partial: false, in_progress: true }],
  },
});
assert(neg.bars.find((b) => b.in_progress).kwh === 0, "clamp neg");

assert(HB.buildBarModel({
  tz: "Europe/Lisbon",
  today: { day: "2026-10-10", buckets: [{ start: "2026-10-10T00:00:00+01:00", kwh: 0.1 }, null] },
}).ok, "null bucket");
assert(HB.buildBarModel({ tz: "Mars/Olympus", today: { day: "2026-10-10", buckets: [] } }).ok, "bad tz");

// DOM: success → error clears role/aria → success restores
const host = makeEl("div");
HB.renderStrip(host, morning);
assert(host.attrs.role === "group", "role after success (v0.95 group)");
assert(host.attrs["aria-label"], "aria after success");
const axis = host.children.find((c) => c.className === "hours-axis");
assert(axis, "axis el");
assert(axis.children.some((c) => c.attrs["data-axis-pct"] === "0"), "00 at 0%");
HB.renderStrip(host, HB.buildBarModel(null, { message: "hours unavailable" }));
assert(!host.attrs.role, "role cleared on error");
assert(!host.attrs["aria-label"], "aria cleared on error");
assert(host.children.some((c) => c.textContent === "hours unavailable"), "err text");
HB.renderStrip(host, morning);
assert(host.attrs.role === "group", "role restored (v0.95 group)");
assert(innerHTMLWrites.length === 0, "no innerHTML");

console.log(`OK check-hours.mjs (${n} asserts)`);
