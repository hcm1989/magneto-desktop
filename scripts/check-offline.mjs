#!/usr/bin/env node
/**
 * CI: v0.87 calm offline banner — wiring + OfflineBanner model (threshold, hysteresis, Benje
 * min-age rule, text, never red, error freeze) + DOM (textContent only) + cadence on the REAL
 * main.js (fake timers): boot, 30 s, 60 s; none at 12/24 s; one on visible; one on Refresh.
 * Failures are collected (named FAIL lines) so a run on main reports behaviour, not a crash.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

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
const main = read("src/main.js");
const lib = read("src-tauri/src/lib.rs");
assert(/id="energy-days"><\/div>\s*<p id="ingest-health">/.test(html) && (html.match(/id="offline-banner"/g) || []).length === 1, "v0.88: in-card spot removed (ingest line alone), one banner host");
assert(/<script src="ingest\.js"><\/script>\s*<script src="offline\.js"><\/script>\s*(?:<script src="peak\.js"><\/script>\s*)?(?:<script src="nearlimit\.js"><\/script>\s*)?(?:<script src="inputs\.js"><\/script>\s*)?(?:<script src="loadshed\.js"><\/script>\s*)?(?:<script src="loadshed-summary\.js"><\/script>\s*)?(?:<script src="bus\.js"><\/script>\s*)?(?:<script src="relays\.js"><\/script>\s*)?(?:<script src="link-health\.js"><\/script>\s*)?(?:<script src="window-cost\.js"><\/script>\s*)?(?:<script src="energy-daily\.js"><\/script>\s*)?(?:<script src="daily-cost\.js"><\/script>\s*)?(?:<script src="leaves-age\.js"><\/script>\s*)?(?:<script src="weeks-cost\.js"><\/script>\s*)?(?:<script src="energy-weeks\.js"><\/script>\s*)?(?:<script src="dht-stats\.js"><\/script>\s*)?(?:<script src="energy-months\.js"><\/script>\s*)?(?:<script src="integrity-card\.js"><\/script>\s*)?(?:<script src="energy-window\.js"><\/script>\s*)?(?:<script src="months-cost\.js"><\/script>\s*)?(?:<script src="midnights\.js"><\/script>\s*)?<script src="main\.js">/.test(html), "offline.js loaded before main.js");
assert(!html.includes("data-offline-alert"), "v0.88: card-level silent opt-out removed");
assert(html.includes("<title>Magneto — v0.24.0</title>") && read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v0.24.0"'), "titles v1.52");
assert(/async fn fetch_offline_status\(\)/.test(lib) && /fetch_mystique_ingest,\s*(?:fetch_mystique_power_peak,\s*)?fetch_offline_status,/.test(lib), "Tauri command fetch_offline_status registered");
const rs = lib.slice(lib.indexOf("pub fn parse_offline_status"), lib.indexOf("async fn fetch_offline_status"));
assert(rs.includes(".as_f64()") && rs.includes("is_finite()"), "Rust ages via as_f64 + finite check");
const rcmd = lib.slice(lib.indexOf("async fn fetch_offline_status"), lib.indexOf("async fn fetch_mystique_bill_check"));
assert(rcmd.includes("/telemetry/mystique/ingest") && rcmd.includes("/telemetry/sabretooth/status") && (rcmd.match(/\/telemetry\//g) || []).length === 2, "existing routes only");
assert((rcmd.match(/== 401/g) || []).length === 2, "401 on either route → Err");
assert(lib.includes("mod offline_status_parse_tests"), "cargo offline tests module");
const ci = read(".github/workflows/ci.yml");
assert(ci.includes("node scripts/check-offline.mjs") && ci.includes("offline_status_parse"), "CI runs check-offline + cargo offline tests");
const pkg = JSON.parse(read("package.json") || "{}");
assert(pkg.version === "0.24.0" && /^version = "0\.24\.0"$/m.test(read("src-tauri/Cargo.toml")), "versions stay 0.24.0");
assert(JSON.stringify(pkg.devDependencies) === JSON.stringify({ "@tauri-apps/cli": "^2.0.0" }) && !pkg.dependencies, "no new JS deps");

// --- Model (real src/offline.js) ---
const offSrc = read("src/offline.js");
assert(offSrc.length > 0, "src/offline.js present");
assert(!/\.innerHTML\s*=|insertAdjacentHTML\s*\(/.test(offSrc), "offline.js: no innerHTML / insertAdjacentHTML");
assert(!/#f0a8a8|C_RED|["']red["']/i.test(offSrc), "offline.js never red");
let OB = null;
if (offSrc) {
  const htmlWrites = [];
  const ctx = { document: { createElement: (t) => makeEl(t, htmlWrites) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(offSrc, ctx, { filename: "offline.js" });
  OB = ctx.OfflineBanner;
  assert(OB, "OfflineBanner global");
  if (OB) {
    const { mystiqueAge, formatOfflineFor, createOfflineState, stepOffline, buildOfflineLine, renderOfflineLine } = OB;
    assert(OB.OFFLINE_POLL_MS === 30000 && OB.RAISE_S === 120 && OB.CLEAR_S === 60 && OB.RAISE_POLLS === 2, "30 s poll, 120/60 ×2");
    assert(OB.C_AMBER === "#f0d78c" && OB.UNAVAILABLE === "status unavailable", "amber + unavailable copy");
    const ages = (m, dht = 5) => ({ power_w: m, voltage_v: m, current_a: m, frequency_hz: m, energy_wh: m, dht });
    const ok = (live, st = "online") => ({ ok: true, live_age_s: live, sabretooth_status: st });
    const run = (inputs, s = createOfflineState()) => inputs.reduce((acc, i) => stepOffline(acc, i), s);
    const text = (s) => buildOfflineLine(s).text;

    assert(mystiqueAge({ power_w: 900, voltage_v: 3, current_a: 900, frequency_hz: null, energy_wh: 900 }) === 3, "min-age: freshest leaf");
    assert(mystiqueAge({ power_w: null }) === null, "min-age: all null → null");
    assert(!run([ok({ ...ages(5), power_w: 600 }), ok({ ...ages(5), power_w: 630 })]).mystique.offline, "min-age: one stuck leaf can't call it offline");
    assert(!run([ok(ages(119)), ok(ages(119.9))]).mystique.offline, "119 s ×2 → no banner");
    assert(!run([ok(ages(121))]).mystique.offline, "121 s ×1 → no banner");
    const up = run([ok(ages(120)), ok(ages(240))]);
    assert(text(up) === "Mystique offline 4 min", "'Mystique offline 4 min'");
    const held = run([ok(ages(90)), ok(ages(60))], up);
    assert(held.mystique.offline, "hysteresis: 90 / 60 s hold");
    assert(!run([ok(ages(59))], held).mystique.offline, "one poll < 60 s clears");
    assert(!run([ok(ages(null)), ok(ages(null))]).mystique.offline, "null never raises");
    const sOff = run([ok(ages(5, 300), "offline"), ok(ages(5, 330), "offline")]);
    assert(text(sOff) === "Sabretooth offline 5 min", "Sabretooth offline 5 min");
    assert(!run([ok(ages(5, 5), "offline")]).sabretooth.offline, "status offline ×1 → no banner");
    assert(!run([ok(ages(5, 5))], sOff).sabretooth.offline, "online + fresh dht clears");
    // Fix (Benje): raised by stale DHT while status is 503 (null) must clear on a fresh DHT
    {
      const s503 = run([ok(ages(5, 200), null), ok(ages(5, 230), null)]);
      assert(s503.sabretooth.offline, "st null: stale DHT x2 raises");
      assert(!run([ok(ages(5, 10), null)], s503).sabretooth.offline, "st null: fresh DHT (<60) clears");
      assert(run([ok(ages(5, 90), null)], s503).sabretooth.offline, "st null: DHT 90 s holds");
    }
    assert(formatOfflineFor(3600) === "offline 1 h" && formatOfflineFor(3599) === "offline 59 min", "hours from 60 min");
    const both = run([ok(ages(300, 300), "offline"), ok(ages(300, 300), "offline")]);
    assert(text(both) === "Mystique offline 5 min · Sabretooth offline 5 min", "both joined by ' · '");
    assert(!buildOfflineLine(run([ok(ages(5))])).visible, "nothing while both online");
    const err = run([{ ok: false }], up);
    assert(err.mystique.offline && text(err) === "Mystique offline 4 min · status unavailable", "error freezes + 'status unavailable'");
    assert(run([{ ok: false }, { ok: false }], run([ok(ages(200))])).mystique.streak === 1, "errors never advance the streak");

    // DOM renderer: textContent/createElement only; amber only on the offline text
    const host = makeEl("p", htmlWrites);
    renderOfflineLine(host, buildOfflineLine(both));
    assert(host.text === "Mystique offline 5 min · Sabretooth offline 5 min" && !host.hidden, "rendered text");
    assert(host.children.filter((c) => c.style.color === "#f0d78c").map((c) => c.textContent).join("|") === "offline 5 min|offline 5 min", "only offline text amber");
    assert(host.children.every((c) => c.style.color === "#f0d78c" || c.style.color === "#9ca3af"), "never red in DOM");
    renderOfflineLine(host, buildOfflineLine(run([ok(ages(5))])));
    assert(!host.hidden && host.children.length === 0 && host.getAttribute("data-empty") === "1" && host.style.height === "0", "v0.88: empty (not hidden) and zero height while online");
    assert(htmlWrites.length === 0, "no innerHTML writes");
  }
}

// --- Cadence + behaviour on the REAL main.js ---
const live = { a: 5, dht: 5, st: "online", fail: false };
const h = await loadRealMain(root, {
  invoke: async (cmd) => {
    if (cmd === "fetch_offline_status") {
      if (live.fail) throw new Error("unauthorized (check MAGNETO_API_TOKEN)");
      return { live_age_s: { power_w: live.a, voltage_v: live.a, current_a: live.a, frequency_hz: live.a, energy_wh: live.a, dht: live.dht }, sabretooth_status: live.st };
    }
    throw new Error(cmd + " (FastAPI 503)");
  },
});
const C = "fetch_offline_status";
await h.boot();
assert(h.count(C) === 1, `main.js: 1 ${C} at boot (got ${h.count(C)})`);
await h.advance(12_000);
assert(h.count(C) === 1, "main.js: none at 12 s");
assert(h.count("fetch_health") >= 2, "main.js: the 12 s cockpit tick did run (control)");
await h.advance(12_000);
assert(h.count(C) === 1, "main.js: none at 24 s");
await h.advance(6_000);
assert(h.count(C) === 2 && h.callTimes(C)[1] === 30_000, "main.js: call at 30 s");
await h.advance(30_000);
assert(h.count(C) === 3 && h.callTimes(C)[2] === 60_000, "main.js: call at 60 s");
await h.setHidden(true);
await h.advance(120_000);
assert(h.count(C) === 3, "main.js: paused while hidden");
await h.setHidden(false);
assert(h.count(C) === 4, "main.js: one call on visible");
await h.advance(10_000);
await h.clickRefresh();
assert(h.count(C) === 5, "main.js: one call on Refresh");
await h.advance(29_999);
assert(h.count(C) === 5, "main.js: Refresh reset the 30 s chain");
await h.advance(1);
assert(h.count(C) === 6, "main.js: next call 30 s after Refresh");

// Behaviour through main.js → DOM: raise after 2 polls, silent opt-out, error freeze, clear
const banner = h.els["offline-banner"];
h.mystiqueGroup.open = false; // user collapsed it; cockpit collapse is edge-triggered so it stays shut
live.a = 250;
await h.advance(30_000);
assert(!banner.text.includes("offline") && h.mystiqueGroup.open === false, "main.js: 1 bad poll → no banner, group untouched");
await h.advance(30_000);
assert(banner.text === "Mystique offline 4 min", `main.js: banner after 2 bad polls (got '${banner.text}')`);
assert(h.section.getAttribute("data-offline-alert") === null, "v0.88 main.js: no card-level data-offline-alert");
assert(h.mystiqueGroup.open === false, "v0.88 main.js: raise does NOT open the collapsed Mystique group");
live.fail = true;
await h.advance(30_000);
assert(banner.text === "Mystique offline 4 min · status unavailable", "main.js: 401 → frozen + 'status unavailable'");
live.fail = false;
live.a = 30;
await h.advance(30_000);
assert(!banner.hidden && banner.text === "" && banner.getAttribute("data-empty") === "1", "main.js: clears on one fresh poll (empty, still mounted)");
assert(h.htmlWrites.length === 0, "main.js run: no innerHTML writes into banner/strip DOM");

if (fails.length) {
  console.error(`check-offline: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-offline.mjs (${n} asserts)`);
