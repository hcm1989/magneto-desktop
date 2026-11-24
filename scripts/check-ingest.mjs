#!/usr/bin/env node
/** CI: v0.83 ingest health — wiring + DOM + floor/uptime/gate (restored coverage). */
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

assert(html.includes('id="ingest-health"'), "ingest-health host");
assert(/id="energy-hours"[\s\S]*?id="ingest-health"/.test(html), "line under hours");
assert(html.includes("Magneto — v0.16.0"), "html title v1.52");
assert(!html.includes("Magneto — v0.81"), "no v0.81 html title");
assert(!conf.includes("v0.81"), "no v0.81 in tauri.conf");
assert(conf.includes('"title": "Magneto — v0.16.0"'), "tauri title v1.52");
assert(html.includes("ingest.js"), "ingest.js script");
assert(main.includes("fetch_mystique_ingest"), "invoke ingest");
assert(main.includes("loadIngestHealth"), "loadIngestHealth");
assert(main.includes("createApplyGate"), "main uses apply gate");
assert(main.includes("isCurrent"), "main ignores stale via isCurrent");
assert(main.includes("scheduleIngestHealth"), "30s schedule");

// Refresh-click, visibility, and DOMContentLoaded each chain load → schedule
assert(
  /addEventListener\("visibilitychange"[\s\S]*?loadIngestHealth\(\)\.then\(scheduleIngestHealth\)/.test(
    main,
  ),
  "visibilitychange wires loadIngestHealth.then(scheduleIngestHealth)",
);
assert(
  /getElementById\("refresh"\)[\s\S]*?loadIngestHealth\(\)\.then\(scheduleIngestHealth\)/.test(
    main,
  ),
  "Refresh click wires loadIngestHealth.then(scheduleIngestHealth)",
);
assert(
  /addEventListener\("DOMContentLoaded"[\s\S]*?loadIngestHealth\(\)\.then\(scheduleIngestHealth\)/.test(
    main,
  ),
  "DOMContentLoaded wires loadIngestHealth.then(scheduleIngestHealth)",
);
{
  const wires = [...main.matchAll(/loadIngestHealth\(\)\.then\(scheduleIngestHealth\)/g)];
  assert(wires.length >= 3, "≥3 loadIngestHealth().then(scheduleIngestHealth) call sites");
}

assert(lib.includes("fetch_mystique_ingest"), "rust command");
assert(lib.includes("parse_ingest_health_body"), "rust parse");
assert(lib.includes("as_f64()"), "uses as_f64");
assert(lib.includes("ingest_health_parse_tests"), "cargo tests module");

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert(pkg.version === "0.16.0", "package 0.16.0");

const src = fs.readFileSync(path.join(root, "src/ingest.js"), "utf8");
assert(!/innerHTML\s*=/.test(src), "ingest.js never assigns innerHTML");
assert(!/insertAdjacentHTML/.test(src), "ingest.js never uses insertAdjacentHTML");

const htmlWrites = [];
function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {},
    attrs: {},
    className: "",
    _tc: "",
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    replaceChildren(...nodes) {
      this.children = nodes.slice();
    },
    insertAdjacentHTML() {
      htmlWrites.push("insertAdjacentHTML");
    },
  };
  Object.defineProperty(el, "innerHTML", {
    get() {
      return this._ih || "";
    },
    set(v) {
      htmlWrites.push(String(v));
      this._ih = String(v);
    },
  });
  Object.defineProperty(el, "textContent", {
    get() {
      if (this._tc) return this._tc;
      return this.children
        .map((c) => c.textContent || c.text || c._tc || "")
        .join("");
    },
    set(v) {
      this._tc = String(v);
      this.children = [];
    },
  });
  return el;
}
const document = {
  createElement: (tag) => makeEl(tag),
  createTextNode: (s) => ({ nodeType: 3, text: String(s) }),
  getElementById: () => null,
};
const ctx = { window: {}, globalThis: {}, document, Math, isFinite };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);
const IH = ctx.IngestHealth || ctx.window.IngestHealth;
assert(IH, "IngestHealth global");
assert(IH.INGEST_POLL_MS === 30000, "poll 30s");

const floor = IH.formatLiveAge(30.4);
assert(floor.text === "live 30 s" && !floor.amber, "30.4 → live 30 s no amber");
const absurd = IH.formatUptime((IH.UPTIME_CAP_DAYS + 1) * 86400);
assert(absurd.text === "up —", "uptime cap");

const model = IH.buildIngestLine({
  uptime_s: 2 * 86400 + 4 * 3600,
  nonfinite_rejects: { power_w: 0 },
  coarse_hold: { messages: 5, episodes: 1 },
  rebaseline: { count: 0 },
  live_age_s: { energy_wh: 3 },
});
assert(model.ok, "model ok");
assert(
  model.plain === "live 3 s · rejects 0 · holds 1 · rebases 0 · up 2 d 4 h",
  "plain " + model.plain,
);

const stale = IH.buildIngestLine({
  uptime_s: 10,
  nonfinite_rejects: {},
  coarse_hold: { episodes: 0 },
  rebaseline: { count: 0 },
  live_age_s: { energy_wh: 45 },
});
assert(stale.tokens[0].amber, "stale amber");
assert(stale.tokens[0].text === "live 45 s", "stale live 45 s text");

const gate = IH.createApplyGate();
const a = gate.start();
const b = gate.start();
assert(!gate.isCurrent(a) && gate.isCurrent(b), "stale gate");

const host = makeEl("p");
IH.renderIngestLine(host, model);
assert(host.attrs["data-ingest-health"] === "1", "marker");
assert(htmlWrites.length === 0, "no innerHTML/insertAdjacentHTML writes");
assert(host.children.length >= 5, "token spans");

// Rendering unavailable clears the previous line
IH.renderIngestLine(host, IH.buildIngestLine(null, { unavailable: true }));
assert(host.children.length === 0, "unavailable clears previous token children");
assert(
  host.textContent === "health unavailable" || host._tc === "health unavailable",
  "unavailable text",
);
assert(htmlWrites.length === 0, "unavailable path still no HTML injection");

console.log(`ok ${n} checks`);
