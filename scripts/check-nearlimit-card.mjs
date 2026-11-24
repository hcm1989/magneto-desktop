#!/usr/bin/env node
/**
 * CI: v1.25 near-limit line on the Mystique power card (desktop).
 *  - Shared golden scripts/fixtures/nearlimit-card-golden.json (generated from magneto-web
 *    lib/nearlimit.mjs at e64db7f; byte-identical in both repos) replayed through the REAL
 *    src/nearlimit.js → the desktop rule is identical (incl. the startRaised seed: latched past the window).
 *  - REAL main.js in the vm harness: #power-near shows the banner's exact tokens, hidden when power is
 *    stale or Mystique offline; textContent spans only; no new invoke; not a live region; ▲ aria-hidden.
 * Named FAILs, never a crash.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
function assert(cond, msg) { n++; if (!cond) { fails.push(msg); console.error("FAIL:", msg); } }
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");

// --- Shared golden through the REAL desktop model ---
const GOLD_SHA = "88e4cf9b17738144214375b3d6c37f39a6657b36cfa7a4f354c916df79e88b3c";
const raw = read("scripts/fixtures/nearlimit-card-golden.json");
assert(crypto.createHash("sha256").update(raw).digest("hex") === GOLD_SHA, "golden byte-identical to magneto-web's (generated from lib/nearlimit.mjs at e64db7f)");
let G = null;
try { G = JSON.parse(raw); } catch {}
assert(!!G && G.nearlimit_mjs_sha256 === "30f257ca8c7fff7580ac09ce98521c4ef83d2053719cc37cf2e2d8037ac19dca" && G.sequences.length >= 12, "golden from the pinned web nearlimit.mjs, >= 12 sequences");
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try { vm.createContext(sandbox); vm.runInContext(read("src/nearlimit.js"), sandbox, { filename: "nearlimit.js" }); M = sandbox.NearLimit || null; } catch {}
assert(!!M, "src/nearlimit.js loads");
if (G && M) {
  for (const [k, v] of Object.entries(G.constants)) assert(M[k] === v, `constant ${k} = ${v} (same as web)`);
  for (const s of G.sequences) {
    let st = null;
    s.polls.forEach((p, i) => {
      st = M.stepNear(st, p.input);
      const got = { raised: st.raised, by: st.by, text: M.buildNearTokens(st).map((t) => t.text).join("") };
      assert(JSON.stringify(got) === JSON.stringify(p.expect), `golden ${s.name}#${i}: got ${JSON.stringify(got)}`);
    });
  }
}

// --- Behaviour: REAL main.js in the harness ---
const { loadRealMain } = await import("./main-harness.mjs");
const T = 1_760_000_000;
const run = (t0, dur, w) => { const o = []; for (let t = 0; t <= dur; t += 2) o.push([t0 + t, w]); return o; };
let mode = "near";
const hist = () => {
  if (mode === "latched") { const s = [...run(T, 12, 3300), ...run(T + 14, 30, 2900)]; return { window_s: 3600, samples: s, min_w: 2900, max_w: 3300, now_w: 2900 }; }
  if (mode === "normal") return { window_s: 3600, samples: run(T, 40, 2410), min_w: 2410, max_w: 2410, now_w: 2410 };
  return { window_s: 3600, samples: run(T, 14, 3260), min_w: 3260, max_w: 3260, now_w: 3260 };
};
const stub = async (cmd) => {
  switch (cmd) {
    case "fetch_mystique_snapshot":
      return { power: mode === "stale" ? { err: "power_w stale: last update 20 s ago (ttl 12 s)" } : { ok: { power_w: hist().now_w } },
        voltage: { ok: { voltage_v: 231 } }, current: { ok: { current_a: 10 } }, frequency: { ok: { frequency_hz: 50 } }, energy: { ok: { energy_kwh: 1, energy_wh: 1000 } } };
    case "fetch_mystique_power_history": return hist();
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
  const el = h.els["power-near"];
  const banner = h.els["offline-banner"];
  const line = () => (el && !el.hidden ? el.text : "");
  const want = "▲Near limit 3.3 kW of 3.45 kVA · 14 s";
  assert(line() === want, "raised → #power-near shows the banner tokens: " + JSON.stringify(line()));
  assert(banner && "▲" + banner.text === line(), "card line text === banner near-limit text");
  const kids = el ? el.children : [];
  assert(kids.length > 0 && kids[0].textContent === "▲" && kids[0].getAttribute("aria-hidden") === "true", "▲ first, aria-hidden");
  const amber = kids.slice(1).filter((c) => c.style.color === "#f0d78c").map((c) => c.textContent);
  assert(amber.length === 1 && amber[0] === "3.3 kW", "only the number is amber: " + JSON.stringify(amber));
  assert(kids.every((c) => c.tagName === "SPAN"), "createElement spans only");
  assert(el && !el.getAttribute("aria-live") && !el.getAttribute("role"), "not a live region (the banner announces)");
  const before = h.htmlWrites.length;
  const snap0 = h.count("fetch_mystique_snapshot"), hist0 = h.count("fetch_mystique_power_history"), calls0 = h.calls.length;
  await h.advance(12_000);
  assert(h.count("fetch_mystique_snapshot") === snap0 + 1 && h.count("fetch_mystique_power_history") === hist0 + 1, "one snapshot + one history per 12 s load (unchanged)");
  assert(!h.calls.slice(calls0).some((c) => /near/.test(c.cmd)), "no near-limit invoke");
  mode = "latched";
  await h.advance(12_000);
  assert(line() === "▲Near limit 2.9 kW of 3.45 kVA", "latched 2900 W → still shown (hysteresis): " + JSON.stringify(line()));
  mode = "stale";
  await h.advance(12_000);
  assert(line() === "" && !!el && el.hidden === true, "power stale → hidden");
  mode = "normal";
  await h.advance(12_000);
  assert(line() === "", "normal 2410 W → hidden");
  mode = "near";
  await h.advance(12_000);
  assert(line() === want, "near again → shown");
  mode = "moff";
  await h.advance(61_000);
  assert(line() === "", "Mystique offline → hidden");
  assert(h.htmlWrites.length === before && !h.htmlWrites.some((w) => /Near limit|▲/.test(w)), "never innerHTML for the card line");
}

// --- Wiring ---
const html = read("src/index.html");
const main = read("src/main.js");
const iPow = html.indexOf('<p id="power" class="err">');
const iNear = html.indexOf('<p id="power-near"');
assert(iPow > 0 && iNear > iPow && iNear < html.indexOf('id="power-peak"'), "#power-near right after #power, before the peak line");
assert(/<p id="power-near"[^>]*\shidden[\s>]/.test(html) && !/<p id="power-near"[^>]*aria-live/.test(html), "#power-near starts hidden, no aria-live");
const fn = (main.match(/function renderPowerNear\([\s\S]*?\n\}/) || [""])[0];
assert(fn.length > 0 && !/innerHTML|insertAdjacentHTML/.test(fn) && /createElement\("span"\)/.test(fn), "renderPowerNear: createElement spans, textContent only");
assert(/renderOfflineLine\(host, line\);\s*renderPowerNear\(mOff\);/.test(main), "rendered with the banner (same state, no new chain)");
assert(!/setTimeout|setInterval|invoke\(/.test(fn), "no timer, no invoke");
assert(read(".github/workflows/ci.yml").includes("node scripts/check-nearlimit-card.mjs"), "CI runs check-nearlimit-card");
assert(html.includes("<title>Magneto — v0.16.0</title>") && read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v0.16.0"'), "titles v1.52");
assert(JSON.parse(read("package.json") || "{}").version === "0.16.0", "package 0.16.0");

if (fails.length) { console.error(`check-nearlimit-card: ${fails.length} of ${n} asserts FAILED`); process.exit(1); }
console.log(`OK check-nearlimit-card.mjs (${n} asserts)`);
