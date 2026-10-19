#!/usr/bin/env node
/**
 * CI: v1.20 Energy today card + hours strip from ONE fetch_mystique_energy_snapshot invoke per render (desktop),
 * i.e. one GET /telemetry/mystique/energy/snapshot?days=1 (magneto-api 0.105.0) instead of /energy/today + /energy/hours.
 * Rust side: `cargo test --locked energy_snap_` runs the REAL fetch_mystique_energy_snapshot AND the REAL kept single commands
 * against one fake API, E01–E20, and compares them with their results frozen on main be2ad7b (scripts/fixtures/energy-singles.json;
 * accepted: V1 link-down text without "(grace G s)", V2 a transport error names the snapshot URL).
 * Here, the REAL src/*.js in the fake-DOM harness:
 * G1 golden: the full Energy today card + hours strip DOM (class, text, attrs, style, children, recursively), E01–E20 (E16 in
 *    cargo only) === the DOM recorded on main be2ad7b with its two single invokes fed the frozen singles (GEN=1 →
 *    scripts/fixtures/energy-dom.json). E06 differs only by V1.
 * G2 one fetch_mystique_energy_snapshot per render, 0 single energy invokes; 8 invokes in load(); a 12 s tick makes exactly
 *    one more; days strip keeps its own fetch_mystique_energy_days; no timer / listener of its own.
 * G3 pins: the two single commands kept + registered (uncalled); the snapshot path pins days=1, no fallback; textContent only
 *    (no HTML writes); locked prices (src/eurh.js) untouched; strip module untouched; fixtures sha256; titles v1.20; 0.15.0.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain } from "./main-harness.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GEN = process.env.GEN === "1";
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const cases = JSON.parse(read("scripts/fixtures/energy-singles.json") || "{}").cases || {};
const IDS = ["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08", "E09", "E10", "E11", "E12", "E13", "E14", "E15", "E17", "E18", "E19", "E20"];
const V1 = new Set(["E06"]);
const noGrace = (x) => JSON.parse(JSON.stringify(x).replace(/ \(grace 15 s\)/g, ""));

function ser(e) {
  if (!e || typeof e !== "object") return e;
  const o = { tag: e.tagName || "#text", cls: e.className || "", text: e.textContent || "" };
  if (e.attrs && Object.keys(e.attrs).length) o.attrs = e.attrs;
  if (e.style && Object.keys(e.style).length) o.style = e.style;
  if (e.title) o.title = e.title;
  if (e.hidden) o.hidden = true;
  if (e.children && e.children.length) o.kids = e.children.map(ser);
  return o;
}

async function render(id) {
  const c = cases[id];
  if (!c) return null;
  const s = GEN ? c.singles : (V1.has(id) ? noGrace(c.singles) : c.singles);
  const h = await loadRealMain(root, {
    invoke: (cmd) => {
      if (GEN && cmd === "fetch_mystique_energy_today") return "err" in s.today ? Promise.reject(s.today.err) : Promise.resolve(s.today.ok);
      if (GEN && cmd === "fetch_mystique_energy_hours") return "err" in s.hours ? Promise.reject(s.hours.err) : Promise.resolve(s.hours.ok);
      // branch: the snapshot command answers exactly what cargo energy_snap_e2e proves it returns (== frozen singles, V1 applied)
      if (!GEN && cmd === "fetch_mystique_energy_snapshot") return Promise.resolve(JSON.parse(JSON.stringify(s)));
      return Promise.reject(`${cmd} not stubbed`);
    },
  });
  await h.boot();
  await h.advance(1000);
  return { h, dom: { today: ser(h.els["energy-today"]), hours: ser(h.els["energy-hours"]), htmlWrites: h.htmlWrites.length } };
}

const doms = {};
let h1 = null;
for (const id of IDS) {
  let r = null;
  try { r = await render(id); } catch (e) { assert(false, `G1 ${id} render crashed: ${e && e.message}`); }
  if (!r) { assert(false, `G1 ${id} fixture present`); continue; }
  doms[id] = r.dom;
  if (id === "E01") h1 = r.h;
}
const SRC = "magneto-desktop be2ad7b GEN=1 (two single energy invokes fed the frozen singles)";
if (GEN) {
  if (fails.length) { for (const f of fails) console.log("FAIL " + f); process.exit(1); }
  fs.writeFileSync(path.join(root, "scripts/fixtures/energy-dom.json"), JSON.stringify({ _source: SRC, doms }, null, 1) + "\n");
  console.log("GEN wrote scripts/fixtures/energy-dom.json");
  process.exit(0);
}
const G = JSON.parse(read("scripts/fixtures/energy-dom.json") || "{}");
eq(G._source, SRC, "G1 golden recorded on main be2ad7b");
for (const id of IDS) {
  const g = G.doms && G.doms[id], d = doms[id];
  if (!g || !d) { assert(false, `G1 ${id} golden + render present`); continue; }
  const want = V1.has(id) ? noGrace(g) : g;
  eq(JSON.stringify(d.today), JSON.stringify(want.today), `G1 ${id} Energy today card DOM === main${V1.has(id) ? " minus (grace G s)" : ""}`);
  eq(JSON.stringify(d.hours), JSON.stringify(want.hours), `G1 ${id} hours strip DOM === main`);
  eq(d.htmlWrites, 0, `G1 ${id} no HTML writes (textContent only)`);
}
const gd = (id) => (G.doms && G.doms[id]) || { today: {}, hours: {} };
eq(gd("E05").today.text, "no energy_wh yet (FastAPI 503)", "G1 golden sanity: E05 503 text");
eq(gd("E06").today.text, "energy_wh stale: mqtt link down 40 s (grace 15 s)", "G1 golden sanity: E06 main link text");
eq(doms.E06 && doms.E06.today.text, "energy_wh stale: mqtt link down 40 s", "G1 V1: E06 branch link text");
eq(gd("E07").today.cls, "stale", "G1 golden sanity: E07 stale class");
assert(JSON.stringify(gd("E03").hours).includes("hours unavailable"), "G1 golden sanity: E03 strip says hours unavailable");
assert(JSON.stringify(gd("E01").today).includes("Today 9.8 kWh"), "G1 golden sanity: E01 Today 9.8 kWh");

// G2 request count
if (h1) {
  eq(h1.count("fetch_mystique_energy_snapshot"), 1, "G2 one energy snapshot invoke per render");
  eq(h1.count("fetch_mystique_energy_today") + h1.count("fetch_mystique_energy_hours"), 0, "G2 0 single energy invokes in the render");
  await h1.advance(12000);
  eq(h1.count("fetch_mystique_energy_snapshot"), 2, "G2 12 s tick: exactly one more energy snapshot invoke");
  eq(h1.count("fetch_mystique_energy_today") + h1.count("fetch_mystique_energy_hours"), 0, "G2 12 s tick: still 0 single energy invokes");
}
const js = read("src/main.js");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const load = strip(js.slice(js.indexOf("async function load() {"), js.indexOf("\n}\n", js.indexOf("async function load() {"))));
eq((load.match(/invoke\("/g) || []).length, 8, "G2 8 invokes in load()");
eq((load.match(/invoke\("fetch_mystique_energy_snapshot"\)/g) || []).length, 1, "G2 one energy snapshot invoke in load()");
eq((load.match(/epick\("/g) || []).length, 2, "G2 today + hours read the shared energy snapshot");
assert(!/"fetch_mystique_energy_(today|hours)"/.test(strip(js)), "G2 main.js names neither single energy command");
eq((strip(js).match(/fetch_mystique_energy_snapshot/g) || []).length, 1, "G2 energy snapshot only in load() (no timer / listener of its own)");
assert(/invoke\("fetch_mystique_energy_days"/.test(strip(js)), "G2 days strip keeps its own fetch_mystique_energy_days (300 s)");
// G3 pins
const rs = read("src-tauri/src/lib.rs");
const reg = rs.slice(rs.indexOf("generate_handler!["), rs.indexOf("])", rs.indexOf("generate_handler![")));
for (const c of ["fetch_mystique_energy_today", "fetch_mystique_energy_hours", "fetch_mystique_energy_days"]) assert(new RegExp(`\\b${c},`).test(reg) && new RegExp(`async fn ${c}\\(`).test(rs), `G3 ${c} kept + registered`);
assert(/\bfetch_mystique_energy_snapshot,/.test(reg), "G3 fetch_mystique_energy_snapshot registered");
assert(rs.includes('const ENERGY_SNAPSHOT_PATH: &str = "/telemetry/mystique/energy/snapshot?days=1";'), "G3 path pins days=1");
const fm = rs.slice(rs.indexOf("async fn fetch_mystique_energy_snapshot"), rs.indexOf("\n}\n", rs.indexOf("async fn fetch_mystique_energy_snapshot")));
assert(fm.includes("ENERGY_SNAPSHOT_PATH") && !/fetch_mystique_energy_(today|hours|days)\(/.test(fm) && !/energy\/(today|hours|days)/.test(fm), "G3 no fallback to a single command / route");
const def = js.slice(js.indexOf("const esnap = "), js.indexOf("const healthEl"));
assert(def.length > 0 && !/innerHTML|insertAdjacentHTML|outerHTML|textContent|setTimeout|addEventListener/.test(def), "G3 new snapshot code writes no DOM and adds no timer / listener");
eq(sha(read("src/eurh.js")), "8635f5c6b8dcb90ef93667bf75f4b8503bb42ddafb83cf665e435c12b42eaa65", "G3 locked prices src/eurh.js byte-identical");
eq(sha(read("src/hours.js")), "2c9baa2be974fca049bb3d591fc4e69ae2dc76d867cebbd7606df2dce5ef17a9", "G3 src/hours.js (strip + screen-reader labels) byte-identical to main be2ad7b");
eq(sha(read("scripts/fixtures/energy-singles.json")), "b4f49ff7f6fa5fa87ef807e4998b3c559e7de863e8bc4cd344d9214fbc26741b", "G3 energy-singles.json pinned (recorded on main be2ad7b)");
eq(sha(read("scripts/fixtures/energy-dom.json")), "6169395de3cbf303082ca618415dc839f8e28d84607f1fb4fd78de549015e84f", "G3 energy-dom.json pinned (recorded on main be2ad7b)");
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
assert(html.includes("<title>Magneto — v1.34</title>") && html.includes("<h1>Magneto — v1.34</h1>") && html.includes("web v1.31 · desktop v1.34") && conf.includes('"title": "Magneto — v1.34"'), "G3 titles v1.34");
eq(JSON.parse(read("package.json") || "{}").version, "0.15.0", "G3 package 0.15.0");
assert(/^version = "0\.15\.0"$/m.test(read("src-tauri/Cargo.toml")) && JSON.parse(conf || "{}").version === "0.15.0", "G3 Cargo + tauri.conf 0.15.0");

if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`check-energy-snapshot: ${fails.length} of ${n} asserts FAILED`); process.exit(1); }
console.log(`check-energy-snapshot: ${n} asserts OK`);
