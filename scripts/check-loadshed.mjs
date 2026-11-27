#!/usr/bin/env node
/**
 * CI: v0.99 read-only load-shed DRY-RUN line (desktop). Wiring + REAL src/loadshed.js model
 * (state-to-text, all held reasons, would_restore Kn only, stale / offline / 401 / 503), cadence on
 * the REAL controller with a fake clock, textContent renderer + innerHTML ban, no-command-path
 * grep, no-red. Failures are collected (named FAIL lines), never a crash.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { makeEl } from "./main-harness.mjs";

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
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// --- Wiring ---
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
const main = read("src/main.js");
const lib = read("src/loadshed.js");
const libCode = strip(lib);
const rs = read("src-tauri/src/lib.rs");
const pkg = JSON.parse(read("package.json") || "{}");
assert(html.includes("<title>Magneto — v0.16.0</title>") && html.includes("<h1>Magneto — v0.16.0</h1>") && conf.includes('"title": "Magneto — v0.16.0"'), "titles v1.52");
assert(pkg.version === "0.16.0" && !pkg.dependencies && Object.keys(pkg.devDependencies || {}).join() === "@tauri-apps/cli", "package 0.16.0, no new deps");
assert(lib.length > 0, "src/loadshed.js exists");
assert(/<p id="sentinel-inputs"[^>]*>Inputs …<\/p>\s*<p id="sentinel-loadshed" data-sentinel-loadshed="1"[^>]*>Load-shed \(dry run\) …<\/p>/.test(html), "placement: directly under the v0.93 Inputs line");
assert(/<script src="inputs\.js"><\/script>\s*<script src="loadshed\.js"><\/script>/.test(html), "loadshed.js loaded after inputs.js");
const fn = main.slice(main.indexOf("function startSentinelLoadshed"), main.indexOf("// v0.94: Mystique bus health verdict"));
assert(main.includes("function startSentinelLoadshed") && /invoke\("fetch_loadshed_dryrun"\)/.test(fn), "main.js runs the controller on fetch_loadshed_dryrun");
assert(/startSentinelInputs\(\);\s*startSentinelLoadshed\(\);/.test(main), "started on DOMContentLoaded");
assert(fn.length > 0 && (main.replace(fn, "").match(/loadshedCtrl/g) || []).length === 1, "never hooked into the Refresh / 12 s tick (magneto-refresh)");
assert(!/AUTO_REFRESH|12_?000|magneto-refresh|setInterval/.test(libCode + strip(fn)), "own chain only (no 12 s / magneto-refresh / setInterval)");
const rsFn = rs.slice(rs.indexOf("pub fn loadshed_result"), rs.indexOf("async fn fetch_sentinel_inputs"));
assert(rs.includes("async fn fetch_loadshed_dryrun") && /\.get\(format!\("\{\}\/loadshed\/dryrun", base_url\(\)\)\)/.test(rsFn) && /fetch_loadshed_dryrun,/.test(rs), "Rust command: GET /loadshed/dryrun, registered");
// no-command-path grep
assert(rsFn.length > 0 && !/\.post\(|\.put\(|\.patch\(|\.delete\(|relay|\/set\b|publish/i.test(rsFn), "no-command-path (Rust): GET only, no relay/+/set");
assert(lib.length > 0 && !/method:\s*["'](POST|PUT|PATCH|DELETE)["']|\.post\(|\.put\(|relay\/|\/set\b|publish\(|ENABLE_RELAYS|invoke\(/i.test(libCode + strip(fn).replace('invoke("fetch_loadshed_dryrun")', "")), "no-command-path (JS): no POST/PUT, no relay/+/set, no other invoke");
assert(!/<button|onclick|addEventListener\("click"|role=|type="checkbox"|<input|<a\s|href=|cursor:\s*pointer|tabindex/i.test(libCode + strip(fn) + (html.match(/<p id="sentinel-loadshed"[^>]*>/) || [""])[0]), "nothing actionable-looking");
// innerHTML ban
assert(lib.length > 0 && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(libCode + strip(fn)), "innerHTML ban (no innerHTML / outerHTML / insertAdjacentHTML)");
assert(/span\.textContent = t\.text;/.test(lib), "renderer uses textContent");

// --- Model (real code) ---
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try {
  vm.createContext(sandbox);
  vm.runInContext(lib, sandbox, { filename: "loadshed.js" });
  M = sandbox.SentinelLoadshed || null;
} catch {}
// --- Model: state -> text (REAL code) ---
const has = !!(M && M.stepLoadshed && M.buildLoadshedLine && M.describe);
assert(has, "model loads (stepLoadshed / buildLoadshedLine / describe)");
const P = "Load-shed (dry run) · ";
const B = (x = {}) => ({ mode: "dryrun", config_error: null, table_n: 3, gate: "ok", raised: false, by: null, value: null, would_shed: [], sheds_last_hour: 0, dryrun: true, ...x });
const ok = (b) => ({ ok: true, body: b });
const T = (inp, prev = null, now = 0) => (has ? M.buildLoadshedLine(M.stepLoadshed(prev, inp, now), now) : { text: "", tokens: [], greyed: false });
const S = (inp, prev = null, now = 0) => (has ? M.stepLoadshed(prev, inp, now) : null);
const cases = [
  ["off", B({ mode: "off", gate: "off" }), "off (MAGNETO_LOADSHED off)"],
  ["off bad_mode", B({ mode: "off", config_error: "bad_mode", gate: "off" }), "off (MAGNETO_LOADSHED not off/dryrun)"],
  ["boot", B({ gate: "boot" }), "starting …"],
  ["no_table", B({ gate: "no_table", table_n: 0 }), "held: no priority table"],
  ["bad_table", B({ gate: "no_table", table_n: 0, config_error: "bad_table" }), "held: priority table invalid"],
  ["link_down", B({ gate: "link_down" }), "held: MQTT link down"],
  ["sabretooth_offline", B({ gate: "sabretooth_offline" }), "held: Sabretooth offline or inputs missing"],
  ["mode_manual", B({ gate: "mode_manual" }), "held: Sentinel in manual"],
  ["mode_unknown", B({ gate: "mode_unknown" }), "held: Sentinel mode unknown"],
  ["power_stale", B({ gate: "power_stale" }), "held: Mystique power stale"],
  ["flap_cap (inferred raised && sheds_last_hour >= 6)", B({ raised: true, by: "W", value: 3300, would_shed: ["k3"], sheds_last_hour: 6 }), "held: hourly cap (6) reached"],
  ["unknown gate", B({ gate: "zz_new" }), "held: zz_new"],
  ["ready", B(), "ready · nothing would shed"],
  ["would_shed", B({ raised: true, by: "W", value: 3240.4, would_shed: ["k3", "k5"], sheds_last_hour: 2 }), "would shed K3, K5 · by W 3,240 W · 2 this hour"],
  ["would_shed null value", B({ raised: true, by: "W", value: null, would_shed: ["k3"], sheds_last_hour: 1 }), "would shed K3 · by W — · 1 this hour"],
];
for (const [name, b, want] of cases) {
  const got = T(ok(b)).text;
  assert(got === P + want, `state-to-text ${name}: ${JSON.stringify(got)}`);
}
assert(T(ok(B({ raised: false, would_shed: ["k3"], sheds_last_hour: 6 }))).text === P + "would shed K3 · by W — · 6 this hour", "flap_cap only when raised");
// would_restore: Kn only (Benje: no 'by W', no unit, no number)
const s1 = S(ok(B({ raised: true, by: "W", value: 3300, would_shed: ["k3", "k5"], sheds_last_hour: 2 })), null, 0);
const s2 = S(ok(B({ would_shed: ["k3"], sheds_last_hour: 2 })), s1, 5000);
const r = has ? M.buildLoadshedLine(s2, 5000).text : "";
assert(r === P + "would restore K5", "would_restore shows Kn only: " + JSON.stringify(r));
assert(!/by W|\d+\s*W|this hour|\d/.test(r.replace(P, "").replace(/K\d/g, "")), "would_restore: no by W / unit / number");
const s3 = S(ok(B({ would_shed: ["k3"], sheds_last_hour: 2 })), s2, 30000);
assert(has && M.buildLoadshedLine(s3, 30000).text === P + "would restore K5", "would_restore held while same state < 30 s");
const s4 = S(ok(B({ would_shed: ["k3"], sheds_last_hour: 2 })), s3, 35000);
assert(has && M.buildLoadshedLine(s4, 35000).text === P + "would shed K3 · by W — · 2 this hour", "would_restore gone after 30 s");
const s5 = S(ok(B({ gate: "power_stale", would_shed: ["k3"] })), s2, 10000);
assert(has && M.buildLoadshedLine(s5, 10000).text === P + "held: Mystique power stale", "would_restore gone on next state change");
const sb = S(ok(B({ gate: "boot", would_shed: [] })), s1, 5000);
const sb2 = S(ok(B({ would_shed: [] })), sb, 10000);
assert(has && M.buildLoadshedLine(sb2, 10000).text === P + "ready · nothing would shed", "engine rebuild (boot) is never a restore");
const so = S(ok(B({ mode: "off", gate: "off", would_shed: [] })), s1, 5000);
assert(has && M.buildLoadshedLine(so, 5000).text === P + "off (MAGNETO_LOADSHED off)", "dryrun -> off is never a restore");
// transport states
assert(T({ ok: false, kind: "offline" }).text === P + "unavailable (Magneto API offline)", "offline text");
assert(T({ ok: false, kind: "unauthorized" }).text === P + "unavailable (unauthorized — check MAGNETO_API_TOKEN)", "401 text");
assert(T({ ok: false, kind: "waiting" }).text === P + "waiting (API 503)", "503 text");
assert(T({ ok: false, kind: "token" }).text === P + "unavailable (API token not configured)", "500 / no token text");
assert(T({ ok: false, kind: "offline" }).greyed && T({ ok: false, kind: "unauthorized" }).greyed, "transport states greyed");
const g0 = S(ok(B()), null, 0);
const e1 = S({ ok: false, kind: "offline" }, g0, 10000);
assert(has && M.buildLoadshedLine(e1, 10000).text === P + "ready · nothing would shed" && !M.buildLoadshedLine(e1, 10000).greyed, "blip <= 15 s keeps last line");
const e2 = S({ ok: false, kind: "offline" }, e1, 23000);
const st2 = has ? M.buildLoadshedLine(e2, 23000) : { text: "", greyed: false };
assert(st2.text === P + "ready · nothing would shed · last update 23 s ago" && st2.greyed, "stale: last known + age, greyed: " + JSON.stringify(st2.text));
const e3 = S({ ok: false, kind: "offline" }, e2, 61000);
assert(has && M.buildLoadshedLine(e3, 61000).text === P + "unavailable (Magneto API offline)", "offline after 60 s");
assert(has && M.buildLoadshedLine(S({ ok: false, kind: "unauthorized" }, g0, 5000), 5000).text === P + "unavailable (unauthorized — check MAGNETO_API_TOKEN)", "401 replaces at once");
assert(has && M.buildLoadshedLine(S(ok(B()), e3, 66000), 66000).text === P + "ready · nothing would shed", "recovers");
assert(has && M.buildLoadshedLine(null, 0).text === "Load-shed (dry run) …", "initial placeholder labelled dry run");
// every rendered string is labelled dry run
const all = cases.map(([, b]) => T(ok(b))).concat([T({ ok: false, kind: "offline" }), st2]);
assert(all.every((l) => l.text.startsWith("Load-shed (dry run)") && l.tokens.length > 0 && l.tokens[0].text.startsWith("Load-shed (dry run)")), "always labelled 'dry run'");
// no-red: colours are the two greys only
const cols = has ? all.flatMap((l) => l.tokens.map((t) => M.tokenColor(t))) : [];
assert(cols.length > 0 && cols.every((c) => c === "#e5e7eb" || c === "#9ca3af"), "no red: greys only " + [...new Set(cols)].join());
assert(!/#ef4444|#f0a8a8|#f0d78c|#dc2626|#f59e0b|C_RED|C_AMBER|"red"|amber/i.test(libCode), "no-red: no red/amber in source");
assert(has && M.LOADSHED_POLL_MS === 5000, "own 5 s chain constant");

// --- Cadence (REAL controller, fake clock) ---
function fakeClock() {
  let now = 0, seq = 0;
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
        q.delete(next[0]); now = next[1].at;
        await next[1].fn();
        for (let k = 0; k < 10; k++) await Promise.resolve();
      }
      now = end;
    },
  };
}
const flushQ = async () => { for (let k = 0; k < 20; k++) await Promise.resolve(); };
if (M && M.createLoadshedController) {
  const clk = fakeClock();
  const ls = [];
  const doc = { hidden: false, addEventListener(_, f) { ls.push(f); }, removeEventListener(_, f) { const k = ls.indexOf(f); if (k >= 0) ls.splice(k, 1); } };
  const at = [];
  let last = null;
  const c = M.createLoadshedController({
    fetchFn: async () => { at.push(clk.now()); return ok(B()); },
    onLine: (l) => { last = l; },
    doc, setTimeoutFn: clk.setTimeoutFn, clearTimeoutFn: clk.clearTimeoutFn, nowFn: clk.now,
  });
  await c.start();
  assert(at.join() === "0" && !!last && last.text === P + "ready · nothing would shed", "cadence: fetch + render at start");
  await clk.advance(5000);
  assert(at.join() === "0,5000", "cadence: 5 s: " + at.join());
  await clk.advance(5000);
  assert(at.join() === "0,5000,10000", "cadence: 10 s: " + at.join());
  await clk.advance(2000);
  assert(at.length === 3, "cadence: nothing at the 12 s tick");
  await clk.advance(3000);
  assert(at.join() === "0,5000,10000,15000", "cadence: 15 s");
  doc.hidden = true;
  await clk.advance(20000);
  assert(at.length === 4, "cadence: paused while hidden");
  doc.hidden = false;
  for (const f of ls.slice()) f();
  await flushQ();
  assert(at.length === 5, "cadence: one fetch on visible");
  c.stop();
  await clk.advance(20000);
  assert(at.length === 5, "cadence: stop clears the chain");
} else {
  assert(false, "cadence: controller exists");
}

// --- Renderer (REAL, inspectable fake DOM): textContent only, no innerHTML writes ---
if (M && M.renderLoadshedLine) {
  const log = [];
  const host = makeEl("p", log);
  sandbox.document = { createElement: (t) => makeEl(t, log) };
  try {
    const l = M.buildLoadshedLine(M.stepLoadshed(null, ok(B({ raised: true, by: "W", value: 3240.4, would_shed: ["k3", "k5"], sheds_last_hour: 2 })), 0), 0);
    assert(M.renderLoadshedLine(host, l) === true, "render: first write");
    assert(host.text === P + "would shed K3, K5 · by W 3,240 W · 2 this hour", "render: text via spans " + JSON.stringify(host.text));
    assert(host.children.every((c) => c.tagName === "SPAN" && (c.style.color === "#e5e7eb" || c.style.color === "#9ca3af")), "render: grey spans only");
    assert(M.renderLoadshedLine(host, l) === false, "render: identical text → no DOM write");
    const g = M.buildLoadshedLine(M.stepLoadshed(null, { ok: false, kind: "offline" }, 0), 0);
    M.renderLoadshedLine(host, g);
    assert(host.style.opacity === String(M.OPACITY_GREY) && host.getAttribute("data-greyed") === "1", "render: greyed state");
    assert(log.length === 0, "render: zero innerHTML / insertAdjacentHTML writes");
  } catch (e) {
    assert(false, "render threw: " + e.message);
  }
} else {
  assert(false, "render: renderLoadshedLine exists");
}

console.log(`check-loadshed: ${n - fails.length}/${n} passed`);
if (fails.length) process.exit(1);
