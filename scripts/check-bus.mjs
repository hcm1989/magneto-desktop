#!/usr/bin/env node
/**
 * CI: v0.94 read-only Mystique bus health line (desktop). Wiring + REAL src/bus.js model (rejects per
 * 10 min window, ≥3 → degraded, any rebase → degraded, coarse holds ignored, restart re-baseline,
 * stale > 30 s, 401/503 unavailable, unreachable last known, neutral colours) + REAL controller with a
 * fake clock + cadence on the REAL main.js harness: own 30 s chain, never the 12 s tick, paused while
 * hidden, Refresh fetches once. Failures are collected (named FAIL lines), never a crash.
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
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

// --- Wiring ---
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
const main = read("src/main.js");
const lib = read("src/bus.js");
const pkg = JSON.parse(read("package.json") || "{}");
assert(html.includes("<title>Magneto — v0.26.0</title>") && conf.includes('"title": "Magneto — v0.26.0"'), "titles v1.52");
assert(pkg.version === "0.26.0", "package version unchanged 0.26.0");
assert(lib.length > 0, "src/bus.js exists");
assert(/<script src="bus\.js"><\/script>\s*(?:<script src="relays\.js"><\/script>\s*)?(?:<script src="link-health\.js"><\/script>\s*)?(?:<script src="window-cost\.js"><\/script>\s*)?(?:<script src="energy-daily\.js"><\/script>\s*)?(?:<script src="daily-cost\.js"><\/script>\s*)?(?:<script src="leaves-age\.js"><\/script>\s*)?(?:<script src="weeks-cost\.js"><\/script>\s*)?(?:<script src="energy-weeks\.js"><\/script>\s*)?(?:<script src="dht-stats\.js"><\/script>\s*)?(?:<script src="energy-months\.js"><\/script>\s*)?(?:<script src="integrity-card\.js"><\/script>\s*)?(?:<script src="energy-window\.js"><\/script>\s*)?(?:<script src="months-cost\.js"><\/script>\s*)?(?:<script src="midnights\.js"><\/script>\s*)?<script src="main\.js">/.test(html), "bus.js loaded before main.js");
assert(/<p id="ingest-health"><\/p>\s*(?:<!--[\s\S]*?-->\s*)?<p id="bus-health" data-bus-health="1" aria-label="Mystique bus health"[^>]*>Bus …<\/p>/.test(html), "#bus-health directly under the v0.83 ingest line");
const mb = main.slice(main.indexOf("function startBusHealth"), main.indexOf("// v0.52: auto-refresh"));
assert(/invoke\("fetch_mystique_ingest"\)/.test(mb) && (mb.match(/invoke\(/g) || []).length === 1, "reuses the existing fetch_mystique_ingest command only");
assert(!/relay\/|\/set\b|publish|ENABLE_RELAYS/.test(strip(mb + lib)), "read-only: no relay, set, publish");
assert(!/AUTO_REFRESH_MS|magneto-refresh|refresh\(\)/.test(strip(lib)) && !/startBusHealth|busCtrl/.test(main.slice(main.indexOf("async function refresh()"), main.indexOf("async function refresh()") + 1500)), "never hooks the 12 s tick / magneto-refresh");
assert(!/innerHTML/.test(strip(lib)) && /span\.textContent = t\.text;/.test(lib), "renderer: textContent only");
assert(!/#f0d78c|#f0a8a8|#6ee7a8|\bamber\b|\bred\b/i.test(strip(lib + mb)), "never red / amber / green");

// --- Model (real code) ---
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try {
  vm.createContext(sandbox);
  vm.runInContext(lib, sandbox, { filename: "bus.js" });
  M = sandbox.MystiqueBus || null;
} catch {}
assert(!!(M && M.stepBus && M.createBusController), "model loads");
// On main lib/bus does not exist. Stand-in = what main renders for bus health: nothing, and no bus
// chain (so every model / cadence assert fails on behaviour, never with an ImportError crash).
const MAIN_STANDIN = {
  createBusState: () => ({}), stepBus: () => ({}), buildBusLine: () => ({ text: "", tokens: [], greyed: false }),
  tokenColor: () => "", MYSTIQUE_AGE_KEYS: [],
  createBusController: () => ({ start: async () => {}, refresh: async () => {}, stop() {}, getPolls: () => 0, getState: () => ({}) }),
};
// ---- shared model tests (same in web + desktop check-bus) ----
function body(u, R, B, opt) {
  opt = opt || {};
  const age = "age" in opt ? opt.age : 2;
  const ages = { power_w: age, voltage_v: age, current_a: age, frequency_hz: age, energy_wh: age, dht: "dht" in opt ? opt.dht : 1 };
  return {
    boot_t: opt.boot ?? 1000, uptime_s: u,
    nonfinite_rejects: { power_w: R, voltage_v: 0, current_a: 0, frequency_hz: 0, energy_wh: 0, dht_temperature_c: 0, dht_humidity_pct: 0 },
    fine_seen: true, last_absorb: null,
    coarse_hold: { messages: opt.holds ?? 0, episodes: opt.holds ?? 0, last_t: null },
    rebaseline: { count: B, last: null }, live_age_s: ages,
  };
}
function runModel(M) {
  const ok = (d) => ({ ok: true, data: d });
  const seq = (inputs) => { let s = M.createBusState(); for (const i of inputs) s = M.stepBus(s, i); return M.buildBusLine(s); };
  // constants
  assert(M.BUS_POLL_MS === 30000, "BUS_POLL_MS 30000");
  assert(M.WINDOW_S === 600, "window 600 s");
  assert(M.REJECTS_DEGRADED === 3, "degraded at 3 rejects");
  assert(M.LIVE_STALE_S === 30, "stale > 30 s");
  assert(!M.MYSTIQUE_AGE_KEYS.includes("dht") && M.MYSTIQUE_AGE_KEYS.length === 5, "5 Mystique ages, not dht");
  // states
  assert(M.buildBusLine(M.createBusState()).text === "Bus \u2026", "loading Bus …");
  assert(seq([ok(body(100, 0, 0))]).text === "Bus \u2014 \u00b7 baselining", "first poll baselining");
  const healthy = [];
  for (let u = 0; u <= 600; u += 30) healthy.push(ok(body(1000 + u, 5, 0)));
  assert(seq(healthy).text === "Bus ok \u00b7 0 rejects / 10 min", "ok 0 rejects / 10 min: " + seq(healthy).text);
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 0, 0))]).text === "Bus ok \u00b7 0 rejects / 1 min", "partial window min 1");
  assert(seq([ok(body(100, 0, 0)), ok(body(280, 0, 0))]).text === "Bus ok \u00b7 0 rejects / 3 min", "partial window / 3 min");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 1, 0))]).text === "Bus ok \u00b7 1 reject / 1 min", "singular 1 reject stays ok");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 2, 0))]).text === "Bus ok \u00b7 2 rejects / 1 min", "2 rejects ok");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 3, 0))]).text === "Bus degraded \u00b7 3 rejects / 1 min", "3 rejects degraded");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 4, 0))]).text === "Bus degraded \u00b7 4 rejects / 1 min", "4 rejects degraded");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 0, 1))]).text === "Bus degraded \u00b7 0 rejects / 1 min \u00b7 1 rebase", "1 rebase degraded");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 4, 2))]).text === "Bus degraded \u00b7 4 rejects / 1 min \u00b7 2 rebases", "plural rebases");
  assert(seq([ok(body(100, 0, 0, { holds: 0 })), ok(body(130, 0, 0, { holds: 50 }))]).text.startsWith("Bus ok"), "coarse holds not counted");
  // rolling window: 4 rejects at u=130, then quiet until > 10 min later → ok
  const roll = [ok(body(100, 0, 0)), ok(body(130, 4, 0))];
  for (let u = 160; u <= 760; u += 30) roll.push(ok(body(u, 4, 0)));
  assert(seq(roll).text === "Bus ok \u00b7 0 rejects / 10 min", "reject older than 10 min drops out: " + seq(roll).text);
  const roll2 = roll.slice(0, roll.length - 2);
  assert(seq(roll2).text.startsWith("Bus degraded"), "still degraded inside the window");
  // restart / re-baseline
  const R1 = [ok(body(500, 9, 1)), ok(body(530, 9, 1))];
  assert(seq(R1.concat([ok(body(540, 9, 1, { boot: 2000 }))])).text === "Bus \u2014 \u00b7 API restarted, re-baselining", "restart via boot_t");
  assert(seq(R1.concat([ok(body(20, 9, 1))])).text === "Bus \u2014 \u00b7 API restarted, re-baselining", "restart via uptime drop");
  assert(seq(R1.concat([ok(body(560, 0, 1))])).text === "Bus \u2014 \u00b7 API restarted, re-baselining", "restart via counter decrease");
  const after = seq(R1.concat([ok(body(20, 0, 0, { boot: 2000 })), ok(body(50, 0, 0, { boot: 2000 }))]));
  assert(after.text === "Bus ok \u00b7 0 rejects / 1 min", "after restart: new baseline, never negative: " + after.text);
  // stale / quiet
  const st = seq([ok(body(100, 0, 0)), ok(body(130, 9, 0, { age: 45 }))]);
  assert(st.text === "Bus quiet \u00b7 no Mystique data for 45 s" && st.greyed, "stale beats degraded, greyed");
  assert(seq([ok(body(100, 0, 0, { age: 30 })), ok(body(130, 0, 0, { age: 30.9 }))]).text.startsWith("Bus ok"), "30.9 s not stale");
  assert(seq([ok(body(100, 0, 0, { age: 130 }))]).text === "Bus quiet \u00b7 no Mystique data for 2 m", "minutes when >= 60 s");
  assert(seq([ok(body(100, 0, 0, { age: null }))]).text === "Bus quiet \u00b7 no live Mystique data since API start", "no live since start");
  assert(seq([ok(body(100, 0, 0)), ok(body(130, 0, 0, { dht: 999 }))]).text.startsWith("Bus ok"), "dht age ignored");
  // errors
  assert(seq([{ ok: false, error: "health unavailable", status: 401 }]).text === "bus health unavailable", "401 unavailable");
  assert(seq([{ ok: false, error: "health unavailable", status: 503 }]).text === "bus health unavailable", "503 unavailable");
  assert(seq([ok({ uptime_s: "x" })]).text === "bus health unavailable", "invalid body unavailable");
  const nf = body(100, 0, 0); nf.nonfinite_rejects.power_w = NaN;
  assert(seq([ok(nf)]).text === "bus health unavailable", "non-finite counter rejected");
  const unr = seq([ok(body(100, 0, 0)), ok(body(130, 4, 0)), { ok: false, error: "health unavailable", status: 0 }]);
  assert(unr.text === "Bus degraded \u00b7 4 rejects / 1 min \u00b7 API unreachable, last known" && unr.greyed, "unreachable keeps last text + suffix, greyed");
  const unr2 = seq([ok(body(100, 0, 0)), ok(body(130, 0, 0)), null, null]);
  assert(unr2.text === "Bus ok \u00b7 0 rejects / 1 min \u00b7 API unreachable, last known", "thrown fetch = unreachable; suffix once");
  const back = seq([ok(body(100, 0, 0)), null, ok(body(130, 0, 0))]);
  assert(back.text === "Bus ok \u00b7 0 rejects / 1 min" && !back.greyed, "ring kept across unreachable; recovers");
  // colours
  const toks = seq([ok(body(100, 0, 0)), ok(body(130, 4, 0))]).tokens;
  const cols = new Set(toks.map((t) => M.tokenColor(t).toLowerCase()));
  assert([...cols].every((c) => c === "#e5e7eb" || c === "#9ca3af"), "neutral colours only");
  assert(toks.some((t) => t.role === "verdict" && t.text === "degraded"), "verdict word highlighted");
}
async function runController(M) {
  // REAL controller with fake timers: own 30 s chain, hidden pause, one fetch on visible, sequence gate
  let now = 0; const timers = new Map(); let tid = 0;
  const setT = (fn, ms) => { timers.set(++tid, { fn, at: now + ms }); return tid; };
  const clearT = (id) => timers.delete(id);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  const adv = async (ms) => { const end = now + ms; for (;;) { let n = null; for (const [i, t] of timers) if (t.at <= end && (!n || t.at < n[1].at)) n = [i, t]; if (!n) break; timers.delete(n[0]); now = n[1].at; await n[1].fn(); await flush(); } now = end; };
  const L = {}; const doc = { hidden: false, addEventListener: (t, f) => { L[t] = f; }, removeEventListener() {} };
  const times = []; let u = 1000;
  const ctrl = M.createBusController({ fetchFn: async () => { times.push(now); u += 30; return { ok: true, data: body(u, 0, 0) }; }, onLine: () => {}, doc, setTimeoutFn: setT, clearTimeoutFn: clearT });
  await ctrl.start(); await flush();
  assert(times.length === 1 && times[0] === 0, "cadence: one fetch at start");
  await adv(12000); assert(times.length === 1, "cadence: nothing at the 12 s tick");
  await adv(12000); assert(times.length === 1, "cadence: nothing at 24 s");
  await adv(6000); assert(times.length === 2 && times[1] === 30000, "cadence: 30 s");
  await adv(30000); assert(times.length === 3 && times[2] === 60000, "cadence: 60 s");
  doc.hidden = true; if (L.visibilitychange) L.visibilitychange(); await flush();
  await adv(120000); assert(times.length === 3, "cadence: paused while hidden");
  doc.hidden = false; if (L.visibilitychange) L.visibilitychange(); await flush();
  assert(times.length === 4, "cadence: one fetch on visible");
  await adv(29999); assert(times.length === 4, "cadence: chain restarts from visible");
  await adv(1); assert(times.length === 5, "cadence: 30 s after visible");
  assert(ctrl.getPolls() === 5, "getPolls counts polls");
  ctrl.stop(); await adv(90000); assert(times.length === 5, "stop ends the chain");
  // sequence gate: a slow first reply must not overwrite a newer one
  const seen = []; let resolveSlow; let n = 0;
  const c2 = M.createBusController({
    fetchFn: () => (++n === 1 ? new Promise((r) => { resolveSlow = r; }) : Promise.resolve({ ok: true, data: body(500, 7, 0) })),
    onLine: (l) => seen.push(l.text), doc: null, setTimeoutFn: setT, clearTimeoutFn: clearT,
  });
  void c2.start(); await flush(); await c2.refresh(); await flush();
  if (resolveSlow) resolveSlow({ ok: true, data: body(100, 0, 0) }); await flush();
  assert(seen.length === 1 && seen[0] === "Bus \u2014 \u00b7 baselining", "stale reply dropped (sequence gate)");
  c2.stop();
  // hidden while a fetch is in flight: the chain must not re-arm after the reply
  let rel; let k = 0; const hdoc = { hidden: false, addEventListener: (t, f) => { hdoc.f = f; }, removeEventListener() {} };
  const c3 = M.createBusController({ fetchFn: () => (++k === 1 ? new Promise((r) => { rel = r; }) : Promise.resolve({ ok: true, data: body(200, 0, 0) })), onLine: () => {}, doc: hdoc, setTimeoutFn: setT, clearTimeoutFn: clearT });
  void c3.start(); await flush();
  hdoc.hidden = true; if (hdoc.f) hdoc.f(); await flush();
  if (rel) rel({ ok: true, data: body(100, 0, 0) }); await flush();
  await adv(120000);
  assert(k === 1, "cadence: hidden mid-fetch → no re-arm (" + k + " fetches)");
  c3.stop();
}
const MM = M && M.stepBus ? M : MAIN_STANDIN;
runModel(MM);
await runController(MM);

// --- Cadence + DOM on the REAL main.js (index.html script order) ---
const { loadRealMain } = await import("./main-harness.mjs");
let up = 1000;
let mode = "ok";
const stub = async (cmd) => {
  if (cmd === "fetch_mystique_ingest") {
    up += 30;
    if (mode === "down") throw "mystique ingest connect timeout";
    if (mode === "401") throw "unauthorized (check MAGNETO_API_TOKEN)";
    return body(up, mode === "bad" ? 4 : 0, 0);
  }
  throw "not stubbed";
};
let h = null;
try { h = await loadRealMain(root, { invoke: stub }); await h.boot(); } catch { h = null; }
assert(!!h, "harness boots the real main.js");
if (h) {
  const polls = () => vm.runInContext("typeof busCtrl !== 'undefined' && busCtrl ? busCtrl.getPolls() : 0", h.ctx);
  const host = h.els["bus-health"];
  const txt = () => (host ? host.text : "");
  assert(polls() === 1, "cadence: one bus fetch at boot: " + polls());
  assert(txt() === "Bus \u2014 \u00b7 baselining", "boot renders baselining: " + JSON.stringify(txt()));
  assert(!!host && h.section.children.includes(host), "host sits in the Mystique cards");
  await h.advance(12_000);
  assert(polls() === 1, "cadence: nothing at the 12 s tick");
  await h.advance(12_000);
  assert(polls() === 1, "cadence: nothing at 24 s");
  await h.advance(6_000);
  assert(polls() === 2, "cadence: 30 s");
  assert(/^Bus ok · 0 rejects \/ \d+ min$/.test(txt()), "30 s → ok line: " + JSON.stringify(txt()));
  const MBx = h.ctx.MystiqueBus || {};
  assert(!!host && host.children.length > 0 && host.children.every((c) => c.style.color === MBx.C_VERDICT || c.style.color === MBx.C_MUTED), "DOM: neutral colours only");
  mode = "bad";
  await h.advance(30_000);
  assert(polls() === 3 && txt().startsWith("Bus degraded"), "60 s → degraded on new rejects: " + JSON.stringify(txt()));
  mode = "down";
  await h.advance(30_000);
  assert(txt().endsWith(" · API unreachable, last known") && host.style.opacity === "0.45", "network error → last known, greyed");
  mode = "401";
  await h.advance(30_000);
  assert(txt() === "bus health unavailable", "401 → unavailable");
  mode = "ok";
  await h.setHidden(true);
  const hid = polls();
  await h.advance(120_000);
  assert(polls() === hid, "cadence: paused while hidden");
  await h.setHidden(false);
  assert(polls() === hid + 1, "cadence: one fetch on visible");
  const r0 = polls();
  await h.clickRefresh();
  assert(polls() === r0 + 1, "Refresh fetches the bus line now");
  await h.advance(29_999);
  assert(polls() === r0 + 1, "Refresh resets the 30 s chain");
  await h.advance(1);
  assert(polls() === r0 + 2, "30 s after Refresh");
  assert(h.htmlWrites.length === 0, "no innerHTML writes");
}

if (fails.length) {
  console.error(`check-bus: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-bus.mjs (${n} asserts)`);
