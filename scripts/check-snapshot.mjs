#!/usr/bin/env node
/**
 * CI: v1.11 Sentinel cards from ONE fetch_sentinel_snapshot invoke per render (desktop).
 * Rust side: `cargo test --locked snapshot_` (expects 6 passed) runs the REAL fetch_sentinel_snapshot and the 25
 * REAL single-route commands (main f0e7ef9's code, unchanged) against one fake API, S01–S12, and pins
 * scripts/fixtures/snapshot-results.json ({singles, snapshot} per state) to both.
 * Here, the REAL src/*.js in the fake-DOM harness:
 * G1 golden: card text + class (colour) of the 25 cards, the Sabretooth + Sentinel strip lights (value, colour,
 *    tip) and the fault ticker (labels + tones), S01–S12 === the DOM recorded on main f0e7ef9 with its 25 per-leaf
 *    invokes (GEN=1 → scripts/fixtures/snapshot-dom.json). S12 differs only by the snapshot URL in the reqwest
 *    text (accepted, pinned).
 * G2 one fetch_sentinel_snapshot per render, 0 of the 25 per-leaf invokes; 13 invokes in load(); a second render
 *    (12 s tick) makes exactly one more; no extra timer / listener.
 * G3 pins: the 25 commands stay registered; textContent only in the 25 card tasks; titles v1.11; 0.15.0;
 *    /inputs code untouched. Named FAILs, never a crash.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const GEN = process.env.GEN === "1";

const LEAVES = ["door", "manual", "auto", "cmd-230v", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "kb",
  "k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "id1"];
const CMD = (k) => (k === "status" ? "fetch_sabretooth_status" : `fetch_sabretooth_sentinel_${k.replace("-", "_")}`);
const ELID = (k) => (k === "cmd-230v" ? "cmd230v" : k);
const KEYS = ["status", ...LEAVES];
const cases = JSON.parse(read("scripts/fixtures/snapshot-results.json") || "{}").cases || {};
const IDS = ["S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09", "S10", "S11", "S12"];

function richEl(tag) {
  const el = makeEl(tag, []);
  el.className = "";
  el.classList = {
    contains: (c) => el.className.split(/\s+/).includes(c),
    toggle: (c, on) => { const s = new Set(el.className.split(/\s+/).filter(Boolean)); (on ?? !s.has(c)) ? s.add(c) : s.delete(c); el.className = [...s].join(" "); },
    add: (c) => el.classList.toggle(c, true), remove: (c) => el.classList.toggle(c, false),
  };
  el.contains = () => true;
  el.querySelector = () => null;
  return el;
}
function light(label) {
  const el = richEl("div"); const dot = richEl("span"); const mval = richEl("p"); const mlbl = richEl("div");
  mlbl.textContent = label; mval.textContent = "…";
  el.querySelector = (s) => (s === ".dot" ? dot : s === ".mval" ? mval : s === ".mlbl" ? mlbl : null);
  el._v = mval;
  return el;
}

async function render(id) {
  const c = cases[id];
  if (!c) return null;
  const h = await loadRealMain(root, {
    invoke: (cmd) => {
      if (cmd === "fetch_sentinel_snapshot") return Promise.resolve(JSON.parse(JSON.stringify(c.snapshot)));
      const k = KEYS.find((x) => CMD(x) === cmd);
      if (k) { const r = c.singles[k]; return "err" in r ? Promise.reject(r.err) : Promise.resolve(r.ok); }
      return Promise.reject(`${cmd} not stubbed`);
    },
  });
  for (const k of KEYS) h.els[ELID(k)] = richEl("p");
  const L = { "ms-mqtt": "MQTT", "ms-myst": "Mystique", "ms-sabre": "Sabretooth", "ms-sent": "Sentinel", "ms-apo": "Apocalypse" };
  for (const [i, lb] of Object.entries(L)) h.els[i] = light(lb);
  const ticker = richEl("p"); ticker.hidden = true; h.els["fault-ticker"] = ticker;
  await h.boot();
  await h.advance(1000);
  const dom = {
    cards: Object.fromEntries(KEYS.map((k) => [k, [h.els[ELID(k)].className, h.els[ELID(k)].textContent]])),
    strip: Object.fromEntries(["ms-sabre", "ms-sent"].map((i) => [i, [h.els[i]._v.textContent, h.els[i]._v.style.color, h.els[i].title]])),
    ticker: { hidden: ticker.hidden, items: ticker.children.filter((b) => b.className === "fault-ticker-btn").map((b) => [b.textContent, b.attrs["data-tone"] || ""]) },
  };
  return { h, dom };
}

const doms = {};
let h1 = null;
for (const id of IDS) {
  let r = null;
  try { r = await render(id); } catch (e) { assert(false, `G1 ${id} render crashed: ${e && e.message}`); }
  if (!r) { assert(false, `G1 ${id} fixture present`); continue; }
  doms[id] = r.dom;
  if (id === "S01") h1 = r.h;
}
if (GEN) {
  fs.writeFileSync(path.join(root, "scripts/fixtures/snapshot-dom.json"), JSON.stringify({ _source: "magneto-desktop f0e7ef9 GEN=1 (25 per-leaf invokes)", doms }, null, 1) + "\n");
  console.log("check-snapshot: GEN wrote scripts/fixtures/snapshot-dom.json");
  process.exit(0);
}
const G = JSON.parse(read("scripts/fixtures/snapshot-dom.json") || "{}").doms || {};
const snapUrl = (s) => s.replace(/\/telemetry\/sabretooth\/(status|sentinel\/[a-z0-9-]+)\)/g, "/telemetry/sabretooth/sentinel/snapshot)");
for (const id of IDS) {
  const g = G[id], d = doms[id];
  if (!g || !d) { assert(false, `G1 ${id} golden + render present`); continue; }
  for (const k of KEYS) {
    const want = id === "S12" ? g.cards[k].map(snapUrl) : g.cards[k];
    eq(JSON.stringify(d.cards[k]), JSON.stringify(want), `G1 ${id} card ${k} (class, text) === main`);
  }
  const fix = (x) => (id === "S12" ? JSON.parse(snapUrl(JSON.stringify(x))) : x);
  eq(JSON.stringify(d.strip), JSON.stringify(fix(g.strip)), `G1 ${id} strip (Sabretooth, Sentinel) === main`);
  eq(JSON.stringify(d.ticker), JSON.stringify(fix(g.ticker)), `G1 ${id} fault ticker === main`);
}
assert(G.S01 && G.S01.strip["ms-sent"][0] === "24 ok", "G1 golden sanity: S01 Sentinel 24 ok");
assert(G.S04 && G.S04.cards.door[1] === "door HTTP 504" && G.S05.cards.kb[1] === "no sentinel kb yet (FastAPI 503)", "G1 golden sanity: S04 504 / S05 kb 503");
assert(doms.S12 && /status fetch failed: .*\/telemetry\/sabretooth\/sentinel\/snapshot\)/.test(doms.S12.cards.status[1]), "G1 S12 pinned: network error names the snapshot URL");

// G2 request count
if (h1) {
  eq(h1.count("fetch_sentinel_snapshot"), 1, "G2 one snapshot invoke per render");
  eq(KEYS.reduce((a, k) => a + h1.count(CMD(k)), 0), 0, "G2 0 per-leaf invokes in the render");
  await h1.advance(12000);
  eq(h1.count("fetch_sentinel_snapshot"), 2, "G2 12 s tick: exactly one more snapshot invoke");
  eq(KEYS.reduce((a, k) => a + h1.count(CMD(k)), 0), 0, "G2 12 s tick: still 0 per-leaf invokes");
}
const js = read("src/main.js");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const load = strip(js.slice(js.indexOf("async function load() {"), js.indexOf("\n}\n", js.indexOf("async function load() {"))));
eq((load.match(/invoke\("/g) || []).length, 13, "G2 13 invokes in load()");
eq((load.match(/invoke\("fetch_sentinel_snapshot"\)/g) || []).length, 1, "G2 one snapshot invoke in load()");
eq((load.match(/pick\("/g) || []).length, 25, "G2 25 cards read the shared snapshot");
eq(KEYS.filter((k) => load.includes(`"${CMD(k)}"`)).length, 0, "G2 load() names none of the 25 per-leaf commands");
eq((strip(js).match(/fetch_sentinel_snapshot/g) || []).length, 1, "G2 snapshot only in load() (no timer / listener of its own)");
// G3 pins
const rs = read("src-tauri/src/lib.rs");
const reg = rs.slice(rs.indexOf("generate_handler!["), rs.indexOf("])", rs.indexOf("generate_handler![")));
eq(KEYS.filter((k) => reg.includes(CMD(k) + ",") || reg.includes(CMD(k) + "\n")).length, 25, "G3 the 25 single-route commands stay registered");
assert(reg.includes("fetch_sentinel_snapshot"), "G3 fetch_sentinel_snapshot registered");
for (const k of KEYS) {
  const i = load.indexOf(`pick("${k}")`);
  const task = i < 0 ? "" : load.slice(i, load.indexOf("})());", i));
  assert(i >= 0 && !/innerHTML|insertAdjacentHTML|outerHTML/.test(task), `G3 ${k} card task: textContent only`);
}
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
assert(html.includes("<title>Magneto — v1.11</title>") && html.includes("<h1>Magneto — v1.11</h1>") && conf.includes('"title": "Magneto — v1.11"'), "G3 titles v1.11");
eq(JSON.parse(read("package.json") || "{}").version, "0.15.0", "G3 package 0.15.0");
const inp = rs.slice(rs.indexOf("const INPUTS_BATCH_PATH"), rs.indexOf("#[tauri::command]", rs.indexOf("async fn fetch_sentinel_inputs")));
eq(crypto.createHash("sha256").update(inp).digest("hex"), "162cb6a6c9bc70f9af948f8801098c4b6a14cf0a9a18fc690ad6f0a888c2cefd", "G3 /inputs Rust code sha256 === main f0e7ef9");

if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`check-snapshot: ${fails.length} of ${n} asserts FAILED`); process.exit(1); }
console.log(`check-snapshot: ${n} asserts OK`);
