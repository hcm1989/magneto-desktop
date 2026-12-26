#!/usr/bin/env node
/**
 * CI: v0.92 calm near-limit warning (desktop) — wiring + REAL src/nearlimit.js model (10 s hold,
 * 9.9 s does not warn, gap ≤ 6 s, 2760 W / 60 s clear, S = V·I fallback, stale → cleared) +
 * REAL main.js in the vm harness: inputs come from load()'s existing invokes (no new command),
 * same "Device status" banner line, stale power on the next 12 s load → gone. Display only.
 * Failures are collected (named FAIL lines) so a run on main reports behaviour, not a crash.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
let n = 0;
const fails = [];
function assert(cond, msg) {
  n++;
  if (!cond) {
    fails.push(msg);
    console.error("FAIL:", msg);
  }
}
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");

// --- Wiring ---
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
const main = read("src/main.js");
const lib = read("src/nearlimit.js");
const rs = read("src-tauri/src/lib.rs");
const pkg = JSON.parse(read("package.json") || "{}");
assert(html.includes("<title>Magneto — v0.26.0</title>") && conf.includes('"title": "Magneto — v0.26.0"'), "titles v1.52");
assert(pkg.version === "0.26.0", "package version unchanged 0.26.0");
assert(lib.length > 0, "src/nearlimit.js exists");
assert(/<script src="nearlimit\.js"><\/script>\s*(?:<script src="inputs\.js"><\/script>\s*)?(?:<script src="loadshed\.js"><\/script>\s*)?(?:<script src="loadshed-summary\.js"><\/script>\s*)?(?:<script src="bus\.js"><\/script>\s*)?(?:<script src="relays\.js"><\/script>\s*)?(?:<script src="link-health\.js"><\/script>\s*)?(?:<script src="window-cost\.js"><\/script>\s*)?(?:<script src="energy-daily\.js"><\/script>\s*)?(?:<script src="daily-cost\.js"><\/script>\s*)?(?:<script src="leaves-age\.js"><\/script>\s*)?(?:<script src="weeks-cost\.js"><\/script>\s*)?(?:<script src="energy-weeks\.js"><\/script>\s*)?(?:<script src="dht-stats\.js"><\/script>\s*)?(?:<script src="energy-months\.js"><\/script>\s*)?(?:<script src="integrity-card\.js"><\/script>\s*)?(?:<script src="energy-window\.js"><\/script>\s*)?(?:<script src="months-cost\.js"><\/script>\s*)?(?:<script src="midnights\.js"><\/script>\s*)?<script src="main\.js">/.test(html), "nearlimit.js loaded before main.js");
assert(/<p id="offline-banner"[^>]*aria-label="Device status"/.test(html), "banner labelled 'Device status'");
const iBanner = html.indexOf('id="offline-banner"');
assert(iBanner > 0 && html.indexOf('id="cockpit-cards"') > iBanner, "banner stays outside #cockpit-cards (silent mode never desaturates it)");
assert(/await Promise\.allSettled\(tasks\);\s*applyNearLimit\(near\);/.test(main), "near-limit applied after load()'s tasks");
assert(/mpick\("power"\);\s*near\.power_ok = true;/.test(main), "power_ok only after a successful power read (v1.14 snapshot; 504 → catch)");
assert(/near\.now_w = hist\.now_w;/.test(main) && /near\.v_ok = true;/.test(main) && /near\.i_ok = true;/.test(main), "history / voltage / current feed near-limit");
assert(/withNearLimit\(base, nearState, mOff\)/.test(main), "banner line joins near-limit (offline first, Mystique offline → none)");
assert(!/fetch_near|near_limit/.test(rs) && !/invoke\("[^"]*near/.test(main), "no new Rust command / invoke");
assert(!/setTimeout|setInterval|innerHTML/.test(lib), "model: no timer, no innerHTML");
assert(!/sentinel|relay|shed/i.test(lib.replace(/^\/\*\*[\s\S]*?\*\//, "")) && !/invoke\(/.test(lib), "display only: no writes, no relays, no Sentinel, no shedding");
assert(!/#ef4444|"red"|C_RED/.test(lib), "never red");

// --- Model (real code) ---
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try {
  vm.createContext(sandbox);
  vm.runInContext(lib, sandbox, { filename: "nearlimit.js" });
  M = sandbox.NearLimit || null;
} catch {}
const has = !!(M && M.scanPower && M.stepNear && M.withNearLimit);
assert(has, "model loads");
const scan = (s) => (has ? M.scanPower(s) : { raised: false, w: null, heldS: null });
const step = (p, i) => (has ? M.stepNear(p, i) : { raised: false, by: null });
const toks = (st) => (has ? M.buildNearTokens(st) : []);
const text = (st) => toks(st).map((t) => t.text).join("");
const ser = (t0, ts, w) => ts.map((t) => [t0 + t, w]);
const run = (t0, dur, step2, w) => { const o = []; for (let t = 0; t <= dur + 1e-9; t += step2) o.push([t0 + t, w]); return o; };

assert(has && M.CONTRACTED_VA === 3450 && M.WARN_W === 3105 && M.CLEAR_W === 2760, "constants 3450 / 3105 / 2760");
assert(has && M.HOLD_S === 10 && M.CLEAR_HOLD_S === 60 && M.MAX_GAP_S === 6, "hold 10 s, clear 60 s, gap 6 s");
const T0 = 1_760_000_000;
assert(!scan(ser(T0, [0, 2, 4, 6, 8, 9.9], 3200)).raised, "9.9 s held does not warn");
assert(scan(ser(T0, [0, 2, 4, 6, 8, 10], 3200)).raised, "10 s held warns");
assert(!scan(run(T0, 8, 2, 3200)).raised, "8 s at 2 s cadence (5 samples) does not warn");
assert(scan(run(T0, 10, 2, 3200)).raised, "10 s at 2 s cadence (6 samples, 5 intervals) warns");
assert(!scan(run(T0, 30, 2, 3104.9)).raised, "3104.9 W never warns");
assert(scan(run(T0, 10, 2, 3105)).raised, "3105 W held 10 s warns");
assert(!scan(ser(T0, [0, 2, 9, 11], 3300)).raised, "7 s gap inside the hold → no warning");
assert(scan(ser(T0, [0, 6, 10], 3300)).raised, "6 s gap is allowed");
assert(!scan([...run(T0, 20, 2, 3300), [T0 + 27, 3300]]).raised, "gap > 6 s after a raise resets (never warn across missing data)");
assert(!scan([...run(T0, 4, 2, 3300), [T0 + 6, 3000], ...run(T0 + 8, 8, 2, 3300)]).raised, "a dip below 3105 restarts the hold");
assert(!scan([...run(T0, 12, 2, 3300), [T0 + 14, NaN], ...run(T0 + 16, 4, 2, 3300)]).raised, "a bad sample resets");
assert(!scan([...run(T0, 12, 2, 3300), [T0 + 14, -5]]).raised, "a negative sample resets");
const up = run(T0, 12, 2, 3300);
assert(scan([...up, ...run(T0 + 14, 120, 2, 2900)]).raised, "latched between 2760 and 3105");
assert(scan([...up, ...run(T0 + 14, 58, 2, 2700)]).raised, "below 2760 for 58 s → still raised");
assert(!scan([...up, ...run(T0 + 14, 60, 2, 2700)]).raised, "below 2760 for 60 s → cleared");
assert(scan([...up, ...run(T0 + 14, 40, 2, 2700), [T0 + 56, 2900], ...run(T0 + 58, 40, 2, 2700)]).raised, "a 2900 W sample restarts the clear hold");
assert(scan(ser(T0, [0, 2, 4, 6, 8, 10], 3200)).heldS === 10, "heldS = 10");
assert(scan([3, "x"]).raised === false && scan(null).raised === false, "junk input never warns");

const hi = run(T0, 14, 2, 3260);
const fresh = (samples, extra = {}) => ({ power_ok: true, now_w: samples[samples.length - 1][1], samples, v_ok: false, voltage_v: null, i_ok: false, current_a: null, ...extra });
let st = step(null, fresh(hi));
assert(st.raised && st.by === "W", "fresh history held → raised by W");
assert(text(st) === "Near limit 3.3 kW of 3.45 kVA · 14 s", "text W: " + text(st));
assert(text(step(null, fresh(run(T0, 80, 2, 3260)))) === "Near limit 3.3 kW of 3.45 kVA · 1 min", "held ≥ 60 s → min");
const tk = toks(st);
assert(tk.length === 4 && tk.filter((t) => t.amber).length === 1 && tk[1].amber && tk[1].text === "3.3 kW", "only the number is amber");
assert(text(step(null, fresh([...up, ...run(T0 + 14, 20, 2, 2900)]))) === "Near limit 2.9 kW of 3.45 kVA", "latched text, no hold suffix");
assert(!step(st, { ...fresh(hi), power_ok: false }).raised, "power 504 (stale) mid-warning → cleared");
assert(!step(st, { ...fresh(hi), now_w: null }).raised, "now_w null → cleared");
assert(!step(st, null).raised, "error → cleared");
assert(!step(st, { ...fresh(hi), samples: [] }).raised, "no samples → cleared");
const cleared = step(st, { ...fresh(hi), power_ok: false });
assert(!step(cleared, fresh(run(T0, 8, 2, 3260))).raised, "after stale, needs a full 10 s again");
// S = V·I fallback (Q1)
const low = run(T0, 14, 2, 2500);
const sIn = (v, i, extra = {}) => fresh(low, { v_ok: true, voltage_v: v, i_ok: true, current_a: i, ...extra });
let s1 = step(null, sIn(230, 13.6));
assert(!s1.raised, "S 3128 VA on one poll → not yet");
let s2 = step(s1, sIn(230, 13.6));
assert(s2.raised && s2.by === "VA", "S ≥ 3105 VA on two consecutive fresh polls → raised by VA");
assert(text(s2) === "Near limit 3.1 kVA of 3.45 kVA", "text VA: " + text(s2));
assert(!step(s1, sIn(230, 13.6, { v_ok: false })).raised, "voltage stale → no S fallback");
assert(!step(s1, sIn(230, 13.6, { i_ok: false })).raised, "current stale → no S fallback");
assert(step(s2, sIn(230, 13.0)).raised, "S 2990 VA latched");
assert(!step(s2, sIn(230, 11.9)).raised, "S 2737 VA clears");
assert(!step(step(null, sIn(230, 13.6)), sIn(230, 13.0)).raised, "streak needs two ≥ 3105 VA in a row");
assert(!step(s2, { ...sIn(230, 13.6), power_ok: false }).raised, "power stale clears the S fallback too");
assert(step(s1, fresh(hi, { v_ok: true, voltage_v: 230, i_ok: true, current_a: 13.6 })).by === "W", "W wins when both hold");
// Banner join (Q2)
const offLine = { tokens: [{ text: "Sabretooth ", amber: false }, { text: "offline 5 min", amber: true }] };
const j = has ? M.withNearLimit(offLine, st, false) : { text: "" };
assert(j.text === "Sabretooth offline 5 min · Near limit 3.3 kW of 3.45 kVA · 14 s", "offline first, then near-limit: " + j.text);
assert(has && M.withNearLimit(offLine, st, true).text === "Sabretooth offline 5 min", "Mystique offline → no near-limit tokens");
assert(has && M.withNearLimit({ tokens: [] }, st, false).visible === true, "near-limit alone makes the line visible");
assert(has && M.withNearLimit({ tokens: [] }, M.createNearState(), false).visible === false, "nothing → empty line");

// --- Cadence: REAL main.js in the vm harness ---
const { loadRealMain } = await import("./main-harness.mjs");
const nowT = 1_760_000_000;
let mode = "near";
const hiS = run(nowT, 14, 2, 3260);
const stub = async (cmd) => {
  switch (cmd) {
    case "fetch_mystique_snapshot": // v1.14: the five Mystique cards from one invoke
      return { power: mode === "stale" ? { err: "power_w stale: last update 20 s ago (ttl 12 s)" } : { ok: { power_w: 3260 } },
        voltage: { ok: { voltage_v: 231 } }, current: { ok: { current_a: 14.1 } },
        frequency: { ok: { frequency_hz: 50 } }, energy: { ok: { energy_kwh: 1, energy_wh: 1000 } } };
    case "fetch_mystique_power_history":
      return { window_s: 3600, samples: hiS, min_w: 3260, max_w: 3260, now_w: 3260 };
    case "fetch_offline_status":
      if (mode === "moff") return { live_age_s: { power_w: 200, voltage_v: 200, current_a: 200, frequency_hz: 200, energy_wh: 200, dht: 4 }, sabretooth_status: "online" };
      return { live_age_s: { power_w: 1, voltage_v: 3, current_a: 3, frequency_hz: 3, energy_wh: 3, dht: 4 }, sabretooth_status: "online" };
    default: throw "not stubbed";
  }
};
let h = null;
try { h = await loadRealMain(root, { invoke: stub }); await h.boot(); } catch { h = null; }
assert(!!h, "harness boots the real main.js");
if (h) {
  const banner = h.els["offline-banner"];
  const txt = () => (banner ? banner.text : "");
  assert(!!banner && h.mainEl.children.includes(banner), "real #offline-banner host outside the cards");
  assert(txt() === "Near limit 3.3 kW of 3.45 kVA · 14 s", "first load renders the near-limit line: " + JSON.stringify(txt()));
  const amberSpans = banner ? banner.children.filter((c) => c.style.color === (h.ctx.OfflineBanner || {}).C_AMBER) : [];
  assert(amberSpans.length === 1 && amberSpans[0].textContent === "3.3 kW", "only the number is amber in the DOM");
  const known = new Set(["fetch_mystique_snapshot", "fetch_mystique_power_history", "fetch_offline_status"]);
  const powerAt0 = h.count("fetch_mystique_snapshot");
  await h.advance(12_000);
  assert(h.count("fetch_mystique_snapshot") === powerAt0 + 1, "one Mystique snapshot invoke per 12 s load (v1.14)");
  assert(h.count("fetch_mystique_power") + h.count("fetch_mystique_voltage") + h.count("fetch_mystique_current") === 0, "no V / I / power single invokes (v1.14), none for near-limit");
  assert(!h.calls.some((c) => /near/.test(c.cmd)), "no near-limit invoke");
  assert(h.calls.every((c) => known.has(c.cmd) || !/mystique_power|voltage|current/.test(c.cmd) || c.cmd === "fetch_mystique_power_peak" || c.cmd === "fetch_mystique_power_stats" || c.cmd === "fetch_mystique_power_continuity_gaps" || c.cmd === "fetch_sabretooth_dht_continuity"), "only existing commands");
  mode = "stale";
  await h.advance(12_000);
  assert(txt() === "", "stale power on the next 12 s load → line gone (never warn on stale)");
  mode = "near";
  await h.advance(12_000);
  assert(txt().startsWith("Near limit 3.3 kW"), "fresh again → back");
  await h.setHidden(true);
  const hidCount = h.count("fetch_mystique_snapshot");
  await h.advance(120_000);
  assert(h.count("fetch_mystique_snapshot") === hidCount, "paused while hidden (no near-limit polling of its own)");
  await h.setHidden(false);
  assert(h.count("fetch_mystique_snapshot") === hidCount + 1, "visible → load now");
  mode = "moff";
  await h.advance(61_000); // two 30 s banner polls with Mystique ages ≥ 120 s → offline raised
  assert(txt() === "Mystique offline 3 min", "Mystique offline → offline token only, no near-limit: " + JSON.stringify(txt()));
}

if (fails.length) {
  console.error(`check-nearlimit: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-nearlimit.mjs (${n} asserts)`);
