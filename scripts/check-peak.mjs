#!/usr/bin/env node
/**
 * CI: v0.91 today's peak power line (desktop). Wiring (fail-on-main) + REAL src/peak.js model +
 * REAL main.js cadence in the vm harness: own 60 s chain (never the 12 s tick), Refresh fetches
 * and resets the chain, hidden pauses, textContent only, muted follows the power card.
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
const html = read("src/index.html");
const main = read("src/main.js");
const lib = read("src-tauri/src/lib.rs");
const conf = read("src-tauri/tauri.conf.json");

// --- Wiring (fail on main) ---
assert(html.includes("<title>Magneto — v0.26.0</title>") && conf.includes('"title": "Magneto — v0.26.0"'), "titles v1.52");
assert(/<p id="power" class="err">loading…<\/p>\s*(?:<!--[^]*?-->\s*)?<p id="power-peak"[^>]*>/.test(html), "#power-peak is the sibling right after #power (not inside it)");
assert(/<script src="offline\.js"><\/script>\s*<script src="peak\.js"><\/script>\s*(?:<script src="nearlimit\.js"><\/script>\s*)?(?:<script src="inputs\.js"><\/script>\s*)?(?:<script src="loadshed\.js"><\/script>\s*)?(?:<script src="loadshed-summary\.js"><\/script>\s*)?(?:<script src="bus\.js"><\/script>\s*)?(?:<script src="relays\.js"><\/script>\s*)?(?:<script src="link-health\.js"><\/script>\s*)?(?:<script src="window-cost\.js"><\/script>\s*)?(?:<script src="energy-daily\.js"><\/script>\s*)?(?:<script src="daily-cost\.js"><\/script>\s*)?(?:<script src="leaves-age\.js"><\/script>\s*)?(?:<script src="weeks-cost\.js"><\/script>\s*)?(?:<script src="energy-weeks\.js"><\/script>\s*)?(?:<script src="dht-stats\.js"><\/script>\s*)?(?:<script src="energy-months\.js"><\/script>\s*)?(?:<script src="integrity-card\.js"><\/script>\s*)?(?:<script src="energy-window\.js"><\/script>\s*)?(?:<script src="months-cost\.js"><\/script>\s*)?(?:<script src="midnights\.js"><\/script>\s*)?<script src="main\.js">/.test(html), "peak.js loaded before main.js");
assert(main.includes('invoke("fetch_mystique_power_peak")'), "main.js invokes fetch_mystique_power_peak");
assert(/peakTimer = setTimeout\([\s\S]*?\}, ms\);/.test(main) && main.includes("PEAK_POLL_MS"), "own setTimeout chain on PEAK_POLL_MS");
const refreshFn = main.slice(main.indexOf("async function refresh()"), main.indexOf("async function refresh()") + 400);
assert(!refreshFn.includes("Peak"), "12 s refresh() never fetches the peak");
assert(!/power-peak[\s\S]{0,200}innerHTML|PowerPeak[\s\S]{0,80}innerHTML/.test(main), "no innerHTML near the peak line");
assert(/async fn fetch_mystique_power_peak\(\)/.test(lib), "Rust command defined");
assert(/fetch_mystique_ingest,\s*fetch_mystique_power_peak,/.test(lib), "Rust command registered in generate_handler!");
const parse = lib.slice(lib.indexOf("pub fn parse_power_peak"), lib.indexOf("pub fn parse_power_peak") + 900);
assert(parse.includes(".as_f64()") && parse.includes("is_finite()"), "peak_w via as_f64() + is_finite");
assert(/status\.as_u16\(\) == 503[\s\S]{0,80}no peak yet/.test(lib), "503 → no peak yet");
assert(/status\.as_u16\(\) == 401[\s\S]{0,80}peak unavailable/.test(lib), "401 → peak unavailable");
assert(read(".github/workflows/ci.yml").includes("node scripts/check-peak.mjs"), "CI runs check-peak");
assert(read(".github/workflows/ci.yml").includes("cargo test --locked power_peak_parse"), "CI runs power_peak_parse");
assert(JSON.parse(read("package.json") || "{}").version === "0.26.0" && /"version": "0\.26\.0"/.test(conf) && /^version = "0\.26\.0"/m.test(read("src-tauri/Cargo.toml")), "packages stay 0.26.0");

// --- Model (real src/peak.js) ---
const ctx = { window: {}, Number, Math };
let P = null;
try {
  vm.createContext(ctx);
  vm.runInContext(read("src/peak.js"), ctx, { filename: "peak.js" });
  P = ctx.window.PowerPeak || null;
} catch {
  P = null;
}
assert(P != null, "src/peak.js exposes window.PowerPeak");
if (P) {
  const f = P.formatPeakW;
  assert(f(845) === "845 W" && f(999.4) === "999 W", "W below 1000");
  assert(f(999.6) === "1.0 kW" && f(1000) === "1.0 kW" && f(3184) === "3.2 kW", "kW at ≥1000 rounded, 1 dp");
  assert(f(NaN) === null && f(-1) === null && f("1") === null, "invalid → null");
  assert(P.PEAK_POLL_MS === 60000, "PEAK_POLL_MS 60 s");
  const ok = { ok: true, data: { peak_w: 3184, hhmm: "19:41", peak_at: "2026-10-15T19:41:05+01:00" } };
  assert(P.buildPeakLine(ok, { muted: false }).text === "Peak today 3.2 kW at 19:41", "fresh text");
  assert(P.buildPeakLine(ok, { muted: true }).opacity === 0.45, "muted opacity 0.45");
  assert(P.buildPeakLine({ ok: false, error: "no peak yet" }).text === "Peak today —", "error → dash");
}

// --- Cadence on the REAL main.js ---
const { loadRealMain } = await import("./main-harness.mjs");
let powerMode = "ok";
let peakMode = "ok";
const h = await loadRealMain(root, {
  invoke: async (cmd) => {
    if (cmd === "fetch_mystique_snapshot") {
      // v1.14: the power card reads the one Mystique snapshot invoke
      const no = (l) => ({ err: `no ${l} yet (FastAPI 503)` });
      return { power: powerMode === "stale" ? { err: "power_w stale: last update 20 s ago (ttl 12 s)" } : { ok: { power_w: 512 } },
        voltage: no("voltage_v"), current: no("current_a"), frequency: no("frequency_hz"), energy: no("energy_wh") };
    }
    if (cmd === "fetch_mystique_power_peak") {
      if (peakMode === "503") throw "no peak yet";
      return { peak_w: 3184, hhmm: "19:41", day: "2026-10-15", peak_at: "2026-10-15T19:41:05+01:00" };
    }
    throw new Error(cmd + " (FastAPI 503)");
  },
});
assert(!!h.els["power-peak"], "harness mounts the real #power-peak host");
const host = h.els["power-peak"] || { style: {}, textContent: "", title: "" };
const C = "fetch_mystique_power_peak";
await h.boot();
assert(h.count(C) === 1, "boot: 1 peak fetch");
assert(host.textContent === "Peak today 3.2 kW at 19:41", "boot: text rendered via textContent");
assert(host.title === "2026-10-15T19:41:05+01:00", "tooltip = peak_at");
assert(host.style.opacity === "0.65", "power fresh → opacity 0.65");
assert(!h.htmlWrites.some((w) => w.includes("Peak today")), "peak never written via innerHTML");
for (const t of [12, 24, 36]) {
  await h.advance(12_000);
  assert(h.count(C) === 1, `still 1 peak fetch at ${t} s (12 s tick does not fetch)`);
}
powerMode = "stale";
await h.advance(12_000); // 48 s tick runs with stale power
assert(h.count(C) === 1, "still 1 peak fetch at 48 s (12 s tick does not fetch)");
await h.advance(11_000); // 59 s
assert(h.count(C) === 1, "59 s: still 1");
assert(host.textContent === "Peak today 3.2 kW at 19:41" && host.style.opacity === "0.45", "power stale → same text, muted 0.45 (no refetch)");
await h.advance(1_000); // 60 s
assert(h.count(C) === 2, "60 s: 2nd peak fetch");
await h.advance(30_000); // 90 s
await h.clickRefresh();
assert(h.count(C) === 3, "Refresh → immediate peak fetch");
await h.advance(59_000); // 149 s: old schedule (120 s) must have been reset
assert(h.count(C) === 3, "Refresh reset the chain (no fetch at the old 120 s slot)");
await h.advance(1_000); // 150 s = click + 60 s
assert(h.count(C) === 4, "next fetch 60 s after Refresh");
await h.setHidden(true);
await h.advance(300_000);
assert(h.count(C) === 4, "hidden → no peak fetch");
peakMode = "503";
await h.setHidden(false);
assert(h.count(C) === 5, "visible again → immediate peak fetch");
assert(host.textContent === "Peak today —" && host.title === "no peak yet", "503 → dash, title");
assert(host.style.color === "#9ca3af", "dash muted grey, never red");

if (fails.length) {
  console.error(`check-peak: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-peak.mjs (${n} asserts)`);
