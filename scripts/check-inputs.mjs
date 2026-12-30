#!/usr/bin/env node
/**
 * CI: v0.93 read-only Sentinel inputs line (desktop). Wiring + REAL src/inputs.js model (mode never
 * invented, 503 → —, Sabretooth offline / link down → greyed last known, no age logic, never red,
 * input-state wording) + REAL main.js in the vm harness: own 5 s chain, never the 12 s tick,
 * paused while hidden, Refresh fetches now, textContent only. Failures are collected, never a crash.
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
const lib = read("src/inputs.js");
const rs = read("src-tauri/src/lib.rs");
const pkg = JSON.parse(read("package.json") || "{}");
assert(html.includes("<title>Magneto — v0.31.1</title>") && conf.includes('"title": "Magneto — v0.31.1"'), "titles v1.52");
assert(pkg.version === "0.31.1", "package version unchanged 0.31.1");
assert(lib.length > 0, "src/inputs.js exists");
assert(/<script src="inputs\.js"><\/script>\s*(?:<script src="loadshed\.js"><\/script>\s*)?(?:<script src="loadshed-summary\.js"><\/script>\s*)?(?:<script src="bus\.js"><\/script>\s*)?(?:<script src="relays\.js"><\/script>\s*)?(?:<script src="link-health\.js"><\/script>\s*)?(?:<script src="window-cost\.js"><\/script>\s*)?(?:<script src="energy-daily\.js"><\/script>\s*)?(?:<script src="daily-cost\.js"><\/script>\s*)?(?:<script src="leaves-age\.js"><\/script>\s*)?(?:<script src="weeks-cost\.js"><\/script>\s*)?(?:<script src="energy-weeks\.js"><\/script>\s*)?(?:<script src="dht-stats\.js"><\/script>\s*)?(?:<script src="energy-months\.js"><\/script>\s*)?(?:<script src="integrity-card\.js"><\/script>\s*)?(?:<script src="energy-window\.js"><\/script>\s*)?(?:<script src="months-cost\.js"><\/script>\s*)?(?:<script src="midnights\.js"><\/script>\s*)?<script src="main\.js">/.test(html), "inputs.js loaded before main.js");
assert(/aria-label="Sentinel" open>\s*<summary>[\s\S]*?<\/summary>\s*(?:<!--[\s\S]*?-->\s*)?<p id="sentinel-inputs"[^>]*>[^<]*<\/p>\s*(?:<p id="sentinel-loadshed"[^>]*>[^<]*<\/p>\s*)?(?:<p id="sentinel-loadshed-summary"[^>]*>[^<]*<\/p>\s*)?(?:<details id="sentinel-loadshed-table"[^>]*>[\s\S]*?<\/details>\s*)?<div class="mg-grid">/.test(html), "#sentinel-inputs at the top of the Sentinel group");
assert(/async fn fetch_sentinel_inputs\(\)/.test(rs) && /fetch_offline_status,\s*fetch_sentinel_inputs,/.test(rs), "Tauri command fetch_sentinel_inputs registered");
const rsi = rs.slice(rs.indexOf("const INPUT_LEAVES"), rs.indexOf("async fn fetch_mystique_ingest"));
assert(/const INPUT_LEAVES: \[&str; 11\] = \["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "manual", "auto"\];/.test(rsi), "exactly k1..k9 + manual + auto");
assert(rsi.includes('const INPUTS_BATCH_PATH: &str = "/telemetry/sabretooth/sentinel/inputs";') && rsi.includes("get_input(INPUTS_BATCH_PATH.to_string())") && !rsi.includes('format!("/telemetry/sabretooth/sentinel/{n}")'), "v1.08: batch route only (no 12-call fan-out)");
assert(/\.as_str\(\)\)\s*\.filter\(\|s\| \*s == "ON" \|\| \*s == "OFF"\)/.test(rsi), "Rust parses exact ON/OFF strings");
assert(!/relay\/|\/set|\.post\(|\.put\(|\.patch\(|\.delete\(|ENABLE_RELAYS/.test(rsi.replace(/^\s*\/\/.*$/gm, "")), "Rust: GET only, no relay, no /set, no writes");
assert(/if code == 504 \{\s*link_down\.push\(n\.to_string\(\)\);/.test(rsi), "504 → link_down (last known kept)");
assert(!/innerHTML/.test(lib.replace(/\/\*[\s\S]*?\*\//g, "")) && /span\.textContent = t\.text;/.test(lib), "renderer: textContent only");
assert(/invoke\("fetch_sentinel_inputs"\)/.test(main) && !/invoke\("(?!fetch_sabretooth_relays")[^"]*relay/.test(main), "main.js invokes fetch_sentinel_inputs only");

// --- Model (real code) ---
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try {
  vm.createContext(sandbox);
  vm.runInContext(lib, sandbox, { filename: "inputs.js" });
  M = sandbox.SentinelInputs || null;
} catch {}
// --- Model (real code) ---
const has = !!(M && M.stepInputs && M.buildInputsLine && M.deriveMode);
assert(has, "model loads");
const st = (inp, prev = null) => (has ? M.stepInputs(prev, inp) : null);
const line = (s) => (has ? M.buildInputsLine(s) : { text: "", tokens: [], greyed: false, mode: null });
const ON9 = { k1: "ON", k2: "OFF", k3: "ON", k4: "OFF", k5: "OFF", k6: "OFF", k7: "OFF", k8: "OFF", k9: "ON" };
const inp = (extra = {}, leaves = {}) => ({ ok: true, status: "online", status_link_down: false, link_down: [], leaves: { ...ON9, manual: "ON", auto: "OFF", ...leaves }, ...extra });
const L0 = line(st(inp()));
assert(L0.text === "Inputs K1 on · K2 off · K3 on · K4 off · K5 off · K6 off · K7 off · K8 off · K9 on   manual on · auto off → manual", "all 9 K mapped in order + manual: " + JSON.stringify(L0.text));
assert(!L0.greyed, "online → not greyed");
assert(has && M.deriveMode("ON", "OFF") === "manual", "manual ON + auto OFF → manual");
assert(has && M.deriveMode("OFF", "ON") === "auto", "auto ON + manual OFF → auto");
assert(has && M.deriveMode("ON", "ON") === "unknown", "both ON → unknown (never pick)");
assert(has && M.deriveMode("OFF", "OFF") === "unknown", "both OFF → unknown (never pick)");
assert(has && M.deriveMode(null, "ON") === "—" && M.deriveMode("ON", "x") === "—", "missing / junk → —");
assert(line(st(inp({}, { manual: "ON", auto: "ON" }))).text.endsWith("manual on · auto on → unknown"), "both ON line shows unknown");
const modeTok = line(st(inp({}, { manual: "OFF", auto: "OFF" }))).tokens.at(-1);
assert(!!modeTok && modeTok.text === " → unknown" && modeTok.on === null, "unknown mode is muted");
assert(line(st(inp({}, { k4: null }))).text.includes("K4 —"), "503 leaf → K4 —");
assert(!line(st(inp({}, { k4: null }))).text.includes("K4 off"), "503 is never shown as off");
assert(line(st(inp({}, { k5: "closed" }))).text.includes("K5 —"), "junk payload → —");
const off = line(st(inp({ status: "offline" })));
assert(off.greyed && off.text.endsWith(" · Sabretooth offline, last known") && off.text.includes("K1 on"), "Sabretooth offline → greyed, last known values");
const prev = st(inp());
const ld = line(st(inp({ status: null, status_link_down: true, link_down: ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "manual", "auto"] }, Object.fromEntries(Object.keys({ ...ON9, manual: 1, auto: 1 }).map((k) => [k, null]))), prev));
assert(ld.greyed && ld.text.includes("K1 on") && ld.text.includes("K9 on") && ld.text.endsWith(" · link down, last known"), "link down (504) → last known values kept, greyed: " + JSON.stringify(ld.text));
const un = line(st({ ok: false }));
assert(un.text === "inputs unavailable" && !un.greyed, "401 / error → inputs unavailable");
assert(line(st(inp(), st({ ok: false }))).text.startsWith("Inputs K1 on"), "recovers after unavailable");
const old = line(st(inp({ updated_at: Date.now() / 1000 - 7200, age_s: 7200 })));
assert(!old.greyed && old.text === L0.text, "2 h-old retained values render normally while online (no age / TTL)");
assert(!/\bage\b|ttl|Date\.now|_s\b.*>/i.test(lib.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "model has no age / TTL logic");
const colors = has ? L0.tokens.map((t) => M.tokenColor(t)) : [];
assert(colors.length > 0 && colors.every((c) => c === M.C_ON || c === M.C_MUTED), "only plain / muted colours");
assert(has && M.tokenColor({ on: false }) === M.C_MUTED && M.tokenColor({ on: true }) === M.C_ON, "on plain, off muted");
assert(!/#ef4444|#f0a8a8|#f0d78c|C_RED|C_AMBER|"red"|amber/i.test(lib.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "never red / amber");
assert(!/closed|contactor|relay|coil/i.test(L0.text + off.text + ld.text), "wording is input state (no closed / relay / coil)");
assert(!/relay\/|\/set\b|ENABLE_RELAYS|method:\s*"(POST|PUT|PATCH|DELETE)"|publish\(/i.test(lib.replace(/^\s*\/\/.*$/gm, "")), "display only: no relay, no /set, no ENABLE_RELAYS, no writes, no publish");

assert(has && M.INPUTS_POLL_MS === 5000, "own 5 s chain");

// --- Controller edge cases (REAL createInputsController from src/inputs.js, fake clock) ---
function fakeClock() {
  let now = 0;
  let seq = 0;
  const q = new Map();
  return {
    now: () => now,
    setTimeoutFn: (fn, ms) => { const id = ++seq; q.set(id, { fn, at: now + ms }); return id; },
    clearTimeoutFn: (id) => { q.delete(id); },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, e] of q) if (e.at <= end && (!next || e.at < next[1].at)) next = [id, e];
        if (!next) break;
        q.delete(next[0]);
        now = next[1].at;
        await next[1].fn();
        for (let k = 0; k < 10; k++) await Promise.resolve();
      }
      now = end;
    },
  };
}
const flushQ = async () => { for (let k = 0; k < 20; k++) await Promise.resolve(); };
if (M && M.createInputsController) {
  {
    const c2 = fakeClock();
    const d2 = { hidden: false, addEventListener() {}, removeEventListener() {} };
    const at2 = [];
    let release;
    const ctl = M.createInputsController({
      fetchFn: () => { at2.push(c2.now()); return at2.length === 2 ? new Promise((r) => { release = () => r(inp()); }) : Promise.resolve(inp()); },
      onLine: () => {},
      doc: d2, setTimeoutFn: c2.setTimeoutFn, clearTimeoutFn: c2.clearTimeoutFn,
    });
    await ctl.start();
    const tick = c2.advance(5_000);
    await flushQ();
    d2.hidden = true;
    release();
    await tick;
    await c2.advance(60_000);
    assert(at2.length === 2, "cadence: hidden during an in-flight fetch → no further polls");
    ctl.stop();
  }
  {
    const c3 = fakeClock();
    const lines = [];
    let slow;
    let k3 = 0;
    const ctl = M.createInputsController({
      fetchFn: () => { k3++; return k3 === 1 ? new Promise((r) => { slow = () => r(inp()); }) : Promise.resolve({ ok: false }); },
      onLine: (l) => lines.push(l.text),
      setTimeoutFn: c3.setTimeoutFn, clearTimeoutFn: c3.clearTimeoutFn,
    });
    void ctl.start();
    await flushQ();
    await ctl.refresh();
    slow();
    await flushQ();
    assert(lines.join("|") === "inputs unavailable", "cadence: older reply dropped: " + lines.join("|"));
    ctl.stop();
  }
} else {
  assert(false, "controller: createInputsController exists");
}

// --- Cadence: REAL main.js in the vm harness ---
const { loadRealMain } = await import("./main-harness.mjs");
const ON9b = { k1: "ON", k2: "OFF", k3: "ON", k4: "OFF", k5: "OFF", k6: "OFF", k7: "OFF", k8: "OFF", k9: "ON", manual: "ON", auto: "OFF" };
let sabre = "online";
const stub = async (cmd) => {
  if (cmd === "fetch_sentinel_inputs") return { status: sabre, status_link_down: false, leaves: ON9b, link_down: [] };
  throw "not stubbed";
};
let h = null;
try { h = await loadRealMain(root, { invoke: stub }); await h.boot(); } catch { h = null; }
assert(!!h, "harness boots the real main.js");
if (h) {
  const host = h.els["sentinel-inputs"];
  const txt = () => (host ? host.text : "");
  const t0 = h.callTimes("fetch_sentinel_inputs");
  assert(t0.join() === "0", "cadence: one inputs fetch at boot: " + t0.join());
  assert(txt() === "Inputs K1 on · K2 off · K3 on · K4 off · K5 off · K6 off · K7 off · K8 off · K9 on   manual on · auto off → manual", "boot renders the line: " + JSON.stringify(txt()));
  const SI = h.ctx.SentinelInputs || {};
  assert(!!host && host.children.length > 0 && host.children.every((c) => c.style.color === SI.C_ON || c.style.color === SI.C_MUTED), "DOM: plain / muted only");
  assert(!!host && h.section.children.includes(host), "host sits inside the cards (Sentinel group)");
  await h.advance(5_000);
  assert(h.callTimes("fetch_sentinel_inputs").join() === "0,5000", "cadence: 5 s: " + h.callTimes("fetch_sentinel_inputs").join());
  await h.advance(5_000);
  assert(h.callTimes("fetch_sentinel_inputs").join() === "0,5000,10000", "cadence: 10 s");
  const k1Before = h.count("fetch_sabretooth_sentinel_k1");
  const snapBefore = h.count("fetch_sentinel_snapshot");
  await h.advance(2_000);
  assert(h.callTimes("fetch_sentinel_inputs").length === 3, "cadence: nothing extra at the 12 s tick");
  // v1.11: the 12 s load reads its raw K1 card from the ONE snapshot invoke, never the single k1 command
  assert(h.count("fetch_sentinel_snapshot") === snapBefore + 1 && h.count("fetch_sabretooth_sentinel_k1") === k1Before, "12 s load still fetches its raw K1 card (via the snapshot)");
  sabre = "offline";
  await h.advance(3_000);
  assert(txt().endsWith(" · Sabretooth offline, last known") && host.style.opacity === "0.45", "offline → greyed on the next 5 s poll");
  await h.setHidden(true);
  const hid = h.count("fetch_sentinel_inputs");
  await h.advance(60_000);
  assert(h.count("fetch_sentinel_inputs") === hid, "cadence: paused while hidden");
  await h.setHidden(false);
  assert(h.count("fetch_sentinel_inputs") === hid + 1, "cadence: one fetch on visible");
  sabre = "online";
  const r0 = h.count("fetch_sentinel_inputs");
  await h.clickRefresh();
  assert(h.count("fetch_sentinel_inputs") === r0 + 1 && host.style.opacity === "1", "Refresh fetches inputs now");
}

if (fails.length) {
  console.error(`check-inputs: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-inputs.mjs (${n} asserts)`);
