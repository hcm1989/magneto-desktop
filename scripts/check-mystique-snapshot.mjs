#!/usr/bin/env node
/**
 * CI: v1.14 the five Mystique cards (power, voltage, current, frequency, energy) from ONE fetch_mystique_snapshot
 * invoke per render (desktop).
 * Rust side: `cargo test --locked mystique_snap_` (expects 5 passed) runs the REAL fetch_mystique_snapshot AND the REAL
 * five single-route commands (removed in v1.15; results frozen in the fixture) against one fake API, M01–M14, compares them card by
 * card (accepted: V1 link-down text without "(grace G s)", V2 transport error names the snapshot URL) and pins the
 * results in scripts/fixtures/mystique-results.json.
 * Here, the REAL src/*.js in the fake-DOM harness:
 * G1 golden: class, text and value HTML of the five cards (+ the €/h line under power), the Mystique strip light and the
 *    fault ticker, M01–M14 (M12 in cargo only) === the DOM recorded on main 567a95a with its five single invokes fed the
 *    fixture's "singles" (GEN=1 → scripts/fixtures/mystique-dom.json). M06/M07 differ only by V1.
 * G2 one fetch_mystique_snapshot per render, 0 of the five single invokes; 9 invokes in load(); a second render (12 s
 *    tick) makes exactly one more; no timer / listener of its own.
 * G3 pins: v1.15 the five commands, registrations and Ok structs removed; the five card tasks' DOM code byte-identical to main (only the
 *    invoke → mpick line changed); the new code writes no HTML; locked prices (src/eurh.js) untouched; fixtures sha256;
 *    titles v1.14; 0.15.0. Named FAILs, never a crash.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GEN = process.env.GEN === "1";
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

const KEYS = ["power", "voltage", "current", "frequency", "energy"];
const CMD = (k) => `fetch_mystique_${k}`;
const cases = JSON.parse(read("scripts/fixtures/mystique-results.json") || "{}").cases || {};
const IDS = ["M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M10", "M11", "M13", "M14"];
const V1 = new Set(["M06", "M07"]);

function richEl(tag) {
  const html = [];
  const el = makeEl(tag, html); // innerHTML writes land in html
  el.className = "";
  el._html = html;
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
      if (!GEN && cmd === "fetch_mystique_snapshot") return Promise.resolve(JSON.parse(JSON.stringify(c.snapshot)));
      const k = KEYS.find((x) => CMD(x) === cmd);
      if (GEN && k) { const r = c.singles[k]; return "err" in r ? Promise.reject(r.err) : Promise.resolve(r.ok); }
      return Promise.reject(`${cmd} not stubbed`);
    },
  });
  for (const k of KEYS) h.els[k] = richEl("p");
  const L = { "ms-mqtt": "MQTT", "ms-myst": "Mystique", "ms-sabre": "Sabretooth", "ms-sent": "Sentinel", "ms-apo": "Apocalypse" };
  for (const [i, lb] of Object.entries(L)) h.els[i] = light(lb);
  const ticker = richEl("p"); ticker.hidden = true; h.els["fault-ticker"] = ticker;
  await h.boot();
  await h.advance(1000);
  const dom = {
    cards: Object.fromEntries(KEYS.map((k) => { const e = h.els[k]; return [k, [e.className, e.textContent, e._html, e.children.map((x) => [x.className, x.textContent, x.title || ""])]]; })),
    htmlWrites: h.htmlWrites.length + KEYS.reduce((a, k) => a + h.els[k]._html.length, 0),
    strip: [h.els["ms-myst"]._v.textContent, h.els["ms-myst"]._v.style.color, h.els["ms-myst"].title],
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
  if (id === "M01") h1 = r.h;
}
if (GEN) {
  if (fails.length) { for (const f of fails) console.log("FAIL " + f); process.exit(1); }
  fs.writeFileSync(path.join(root, "scripts/fixtures/mystique-dom.json"), JSON.stringify({ _source: "magneto-desktop 567a95a GEN=1 (five single invokes)", doms }, null, 1) + "\n");
  console.log("GEN wrote scripts/fixtures/mystique-dom.json");
  process.exit(0);
}
const G = JSON.parse(read("scripts/fixtures/mystique-dom.json") || "{}");
eq(G._source, "magneto-desktop 567a95a GEN=1 (five single invokes)", "G1 golden recorded on main 567a95a");
const noGrace = (x) => JSON.parse(JSON.stringify(x).replace(/ \(grace 15 s\)/g, ""));
// v1.34: the value spans are built with createElement / textContent instead of innerHTML. Both sides are reduced to the
// same rendered form: [class, text, nodes], where nodes = the golden's innerHTML markup parsed into its spans
// [class, text, title] followed by the appended children (main), or simply the element's children (v1.34).
// The golden file itself is unchanged (sha pinned in G3). Markup the parser does not recognise fails the compare.
const ent = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const spansOf = (markup) => {
  const out = [];
  const rest = markup.replace(/<span(?: class="([^"<>]*)")?>([^<>]*)<\/span>/g, (_, c, t) => { out.push([c || "", ent(t), ""]); return ""; });
  return rest === "" ? out : [["UNPARSED", markup, ""]];
};
const norm = (card) => [card[0], card[1], [...spansOf((card[2] || []).join("")), ...(card[3] || []).map((x) => [x[0] || "", x[1], x[2] || ""])]];
for (const id of IDS) {
  const g = G.doms && G.doms[id], d = doms[id];
  if (!g || !d) { assert(false, `G1 ${id} golden + render present`); continue; }
  const want = V1.has(id) ? noGrace(g) : g;
  for (const k of KEYS) eq(JSON.stringify(norm(d.cards[k])), JSON.stringify(norm(want.cards[k])), `G1 ${id} card ${k} (class, text, rendered spans + children) === main${V1.has(id) ? " minus (grace G s)" : ""}`);
  eq(d.htmlWrites, 0, `G1 ${id} v1.34 no innerHTML writes`);
  eq(JSON.stringify(d.strip), JSON.stringify(want.strip), `G1 ${id} Mystique strip light === main`);
  eq(JSON.stringify(d.ticker), JSON.stringify(want.ticker), `G1 ${id} fault ticker === main`);
}
const gd = (id, k) => (G.doms && G.doms[id] && G.doms[id].cards[k]) || [];
assert(JSON.stringify(gd("M01", "power")[2]) === JSON.stringify(['<span>2410.5</span><span class="unit">W</span>']), "G1 golden sanity: M01 decimal power 2410.5 (Q3)");
eq(gd("M01", "power")[3].length, 1, "G1 golden sanity: M01 €/h line under power");
eq(gd("M05", "voltage")[1], "no voltage_v yet (FastAPI 503)", "G1 golden sanity: M05 503 text");
eq(gd("M07", "energy")[1], "energy_wh stale: mqtt link down 40 s (grace 15 s)", "G1 golden sanity: M07 main link text");
eq(doms.M07 && doms.M07.cards.energy[1], "energy_wh stale: mqtt link down 40 s", "G1 V1: M07 branch link text");
eq(gd("M02", "power")[0], "stale", "G1 golden sanity: M02 power stale class");

// G2 request count
if (h1) {
  eq(h1.count("fetch_mystique_snapshot"), 1, "G2 one Mystique snapshot invoke per render");
  eq(KEYS.reduce((a, k) => a + h1.count(CMD(k)), 0), 0, "G2 0 of the five single invokes in the render");
  await h1.advance(12000);
  eq(h1.count("fetch_mystique_snapshot"), 2, "G2 12 s tick: exactly one more snapshot invoke");
  eq(KEYS.reduce((a, k) => a + h1.count(CMD(k)), 0), 0, "G2 12 s tick: still 0 single invokes");
}
const js = read("src/main.js");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const load = strip(js.slice(js.indexOf("async function load() {"), js.indexOf("\n}\n", js.indexOf("async function load() {"))));
eq((load.match(/invoke\("/g) || []).length, 8, "G2 8 invokes in load() (v1.20: energy snapshot)");
eq((load.match(/invoke\("fetch_mystique_snapshot"\)/g) || []).length, 1, "G2 one Mystique snapshot invoke in load()");
eq((load.match(/mpick\("/g) || []).length, 5, "G2 five cards read the shared Mystique snapshot");
eq(KEYS.filter((k) => load.includes(`"${CMD(k)}"`)).length, 0, "G2 load() names none of the five single commands");
eq((strip(js).match(/fetch_mystique_snapshot/g) || []).length, 1, "G2 Mystique snapshot only in load() (no timer / listener of its own)");
// G3 pins
const rs = read("src-tauri/src/lib.rs");
const reg = rs.slice(rs.indexOf("generate_handler!["), rs.indexOf("])", rs.indexOf("generate_handler![")));
for (const k of KEYS) {
  assert(!new RegExp(`\\b${CMD(k)},`).test(reg) && !new RegExp(`async fn ${CMD(k)}\\(`).test(rs), `G3 ${CMD(k)} removed: not registered, no async fn (v1.15)`);
}
for (const st of ["PowerOk", "VoltageOk", "CurrentOk", "FrequencyOk", "EnergyOk"]) assert(!new RegExp(`\\bstruct ${st}\\b`).test(rs), `G3 struct ${st} removed (v1.15)`);
assert(/\bfetch_mystique_snapshot,/.test(reg), "G3 fetch_mystique_snapshot registered");
const fm = rs.slice(rs.indexOf("async fn fetch_mystique_snapshot"), rs.indexOf("\n}\n", rs.indexOf("async fn fetch_mystique_snapshot")));
assert(fm.includes("MYSTIQUE_SNAPSHOT_PATH") && !/fetch_mystique_(power|voltage|current|frequency|energy)\(/.test(fm), "G3 no fallback to a single command");
const def = js.slice(js.indexOf("const msnap = "), js.indexOf("const healthEl"));
assert(def.length > 0 && !/innerHTML|insertAdjacentHTML|outerHTML|textContent|setTimeout|addEventListener/.test(def), "G3 new snapshot code writes no DOM and adds no timer / listener");
// v1.34: each task's one innerHTML statement became one valueSpans(...) call (and the power task's sparkline clear
// became svgHost.replaceChildren()); reversing exactly those lines must give main's bytes back.
const V134 = {
  power: ['valueSpans(powerEl, [[`${power.power_w}`], ["W", "unit"]]);', 'powerEl.innerHTML =\n      `<span>${power.power_w}</span><span class="unit">W</span>`;'],
  voltage: ['valueSpans(voltageEl, [[`${v.voltage_v.toFixed(2)}`], ["V", "unit"]]);', 'voltageEl.innerHTML =\n      `<span>${v.voltage_v.toFixed(2)}</span><span class="unit">V</span>`;'],
  current: ['valueSpans(currentEl, [[`${v.current_a.toFixed(3)}`], ["A", "unit"]]);', 'currentEl.innerHTML =\n      `<span>${v.current_a.toFixed(3)}</span><span class="unit">A</span>`;'],
  frequency: ['valueSpans(frequencyEl, [[`${v.frequency_hz.toFixed(2)}`], ["Hz", "unit"]]);', 'frequencyEl.innerHTML =\n      `<span>${v.frequency_hz.toFixed(2)}</span><span class="unit">Hz</span>`;'],
  energy: ['valueSpans(energyEl, [[`${v.energy_kwh.toFixed(3)}`], ["kWh", "unit"]]);', 'energyEl.innerHTML =\n      `<span>${v.energy_kwh.toFixed(3)}</span><span class="unit">kWh</span>`;'],
};
const MAIN_TASKS = { power: "82b072757bdf6fff32814483538622db62d36b8f480a758e2c5f6a69d6071a3c", voltage: "5471eb7d70d941adae0f9aadd17054bd8c36b4094dc442bee6862157e46f42a8", current: "a71f7c75eeccf954cbbaed72d4067a66953bbc4c70feb798c5d157b4a12d1950", frequency: "7b2373c1fdc44c600820d7d0f3b3617e9a36611e4dde4c7c7c984599d3b2cad4", energy: "0425b7f65ab37e12913277895b06672ee237a380a86edd23c47e3347f3d32605" };
// v1.48: undo only the friendly-error lines (ErrText.ok / .fail / .safe), so the pin still proves the rest is main's bytes
const v148back = (t) => t.replace(/\n\s*ErrText\.ok\(\w+\);/g, "").replace(/^(\s*)ErrText\.fail\((\w+), e, errClass\(e\)\);$/gm, "$1$2.className = errClass(e);\n$1$2.textContent = String(e);").replace(/ErrText\.safe\(e, "[^"]+"\)/g, "String(e)");
for (const k of KEYS) {
  const i = js.indexOf(`await mpick("${k}");`);
  const t = i < 0 ? "" : js.slice(js.lastIndexOf("tasks.push((async () => {", i), js.indexOf("})());", i));
  eq(t.split(V134[k][0]).length - 1, 1, `G3 ${k} card task: exactly one v1.34 valueSpans line`);
  eq(sha(v148back(t).replace(`await mpick("${k}");`, `await invoke("${CMD(k)}");`).replace(V134[k][0], V134[k][1]).replace(k === "power" ? "svgHost.replaceChildren();" : "\u0000", 'svgHost.innerHTML = "";')), MAIN_TASKS[k], `G3 ${k} card task byte-identical to main except the invoke → mpick and v1.34 innerHTML → valueSpans lines`);
}
eq(sha(read("src/eurh.js")), "8635f5c6b8dcb90ef93667bf75f4b8503bb42ddafb83cf665e435c12b42eaa65", "G3 locked prices src/eurh.js byte-identical to main 567a95a");
eq(sha(read("scripts/fixtures/mystique-dom.json")), "60ee6995d02700ae67d993f8a0b60fdbf1f7f84dda287b92eab5579b151ccd3c", "G3 mystique-dom.json pinned (recorded on main 567a95a)");
eq(sha(read("scripts/fixtures/mystique-results.json")), "fb5fb2c2a5f050cbf91b107e1d987eda95c1264a346c3bac95b6697e855e5a53", "G3 mystique-results.json pinned (cargo mystique_snap_e2e)");
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
assert(html.includes("<title>Magneto — v1.60</title>") && html.includes("<h1>Magneto — v1.60</h1>") && html.includes("web v1.51 · desktop v1.60") && conf.includes('"title": "Magneto — v1.60"'), "G3 titles v1.52");
eq(JSON.parse(read("package.json") || "{}").version, "0.15.0", "G3 package 0.15.0");
assert(/^version = "0\.15\.0"$/m.test(read("src-tauri/Cargo.toml")) && JSON.parse(conf || "{}").version === "0.15.0", "G3 Cargo + tauri.conf 0.15.0");

if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`check-mystique-snapshot: ${fails.length} of ${n} asserts FAILED`); process.exit(1); }
console.log(`check-mystique-snapshot: ${n} asserts OK`);
