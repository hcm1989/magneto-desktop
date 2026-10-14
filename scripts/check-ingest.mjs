#!/usr/bin/env node
/** CI: v0.83 ingest health — wiring (fail-on-main) + DOM textContent renderer. */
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
assert(html.includes("Magneto — v0.83"), "html title v0.83");
assert(!html.includes("Magneto — v0.81"), "no v0.81 html title");
assert(conf.includes('"title": "Magneto — v0.83"'), "tauri title v0.83");
assert(html.includes("ingest.js"), "ingest.js script");
assert(main.includes("fetch_mystique_ingest"), "invoke ingest");
assert(main.includes("loadIngestHealth"), "loadIngestHealth");
assert(main.includes("scheduleIngestHealth"), "30s schedule");
assert(main.includes("loadIngestHealth().then(scheduleIngestHealth)"), "Refresh/vis wires ingest");
assert(lib.includes("fetch_mystique_ingest"), "rust command");
assert(lib.includes("parse_ingest_health_body"), "rust parse");
assert(lib.includes("as_f64()"), "uses as_f64");
assert(lib.includes("ingest_health_parse_tests"), "cargo tests module");

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert(pkg.version === "0.15.0", "package 0.15.0");

const src = fs.readFileSync(path.join(root, "src/ingest.js"), "utf8");
assert(!/innerHTML\s*=/.test(src), "ingest.js never assigns innerHTML");

const innerHTMLWrites = [];
function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {},
    attrs: {},
    className: "",
    textContent: "",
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
  Object.defineProperty(el, "textContent", {
    get() {
      return this._tc || "";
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

const host = makeEl("p");
IH.renderIngestLine(host, model);
assert(host.attrs["data-ingest-health"] === "1", "marker");
assert(innerHTMLWrites.length === 0, "no innerHTML writes");
assert(host.children.length >= 5, "token spans");

const errHost = makeEl("p");
IH.renderIngestLine(errHost, IH.buildIngestLine(null, { unavailable: true }));
assert(errHost.textContent === "health unavailable" || errHost._tc === "health unavailable", "unavailable");

console.log(`ok ${n} checks`);
