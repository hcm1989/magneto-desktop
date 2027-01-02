#!/usr/bin/env node
/**
 * CI: v1.01 read-only load-shed dry-run SUMMARY line (desktop). Wiring + REAL src/loadshed.js model
 * (state-to-text, held formatting, yesterday, partial, DST offset, stale / offline / 401 / 503 / 404),
 * cadence on the REAL controller with a fake clock (own 60 s chain), textContent renderer + innerHTML ban, no-command-path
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
const lib = read("src/loadshed-summary.js");
const libCode = strip(lib);
const rs = read("src-tauri/src/lib.rs");
const pkg = JSON.parse(read("package.json") || "{}");
assert(html.includes("<title>Magneto — v0.32.0</title>") && html.includes("<h1>Magneto — v0.32.0</h1>") && conf.includes('"title": "Magneto — v0.32.0"'), "titles v1.52");
assert(pkg.version === "0.32.0" && !pkg.dependencies && Object.keys(pkg.devDependencies || {}).join() === "@tauri-apps/cli", "package 0.32.0, no new deps");
assert(lib.length > 0, "src/loadshed-summary.js exists");
assert(/<p id="sentinel-loadshed" data-sentinel-loadshed="1"[^>]*>Load-shed \(dry run\) …<\/p>\s*<p id="sentinel-loadshed-summary" data-sentinel-loadshed-summary="1"[^>]*>Load-shed summary \(dry run\) …<\/p>/.test(html), "placement: directly under the v0.99 dry-run line");
assert(/<script src="loadshed\.js"><\/script>\s*<script src="loadshed-summary\.js"><\/script>/.test(html), "loadshed-summary.js loaded after loadshed.js");
const fn = main.includes("function startSentinelLoadshedSummary") ? main.slice(main.indexOf("function startSentinelLoadshedSummary")).replace(/\n\/\/ v1\.66 energy-months wiring begin[\s\S]*?\/\/ v1\.66 energy-months wiring end\r?\n?/, "").replace(/\n\/\/ v1\.97 energy-weeks wiring begin[\s\S]*?\/\/ v1\.97 energy-weeks wiring end\r?\n?/, "").replace(/\n\/\/ v1\.100 weeks-cost wiring begin[\s\S]*?\/\/ v1\.100 weeks-cost wiring end\r?\n?/, "").replace(/\n\/\/ v1\.103 window-cost wiring begin[\s\S]*?\/\/ v1\.103 window-cost wiring end\r?\n?/, "").replace(/\n\/\/ v1\.106 energy-daily wiring begin[\s\S]*?\/\/ v1\.106 energy-daily wiring end\r?\n?/, "").replace(/\n\/\/ v1\.109 daily-cost wiring begin[\s\S]*?\/\/ v1\.109 daily-cost wiring end\r?\n?/, "").replace(/\n\/\/ v1\.112 dht-history wiring begin[\s\S]*?\/\/ v1\.112 dht-history wiring end\r?\n?/, "").replace(/\n\/\/ v1\.118 led-mode wiring begin[\s\S]*?\/\/ v1\.118 led-mode wiring end\r?\n?/, "").replace(/\n\/\/ v1\.121 link-health-transitions wiring begin[\s\S]*?\/\/ v1\.121 link-health-transitions wiring end\r?\n?/, "").replace(/\n\/\/ v1\.124 power-continuity-gaps wiring begin[\s\S]*?\/\/ v1\.124 power-continuity-gaps wiring end\r?\n?/, "").replace(/\n\/\/ v1\.127 dht-continuity wiring begin[\s\S]*?\/\/ v1\.127 dht-continuity wiring end\r?\n?/, "").replace(/\n\/\/ v1\.130 hours-cost wiring begin[\s\S]*?\/\/ v1\.130 hours-cost wiring end\r?\n?/, "").replace(/\n\/\/ v1\.133 loadshed-dryrun-table wiring begin[\s\S]*?\/\/ v1\.133 loadshed-dryrun-table wiring end\r?\n?/, "").replace(/\n\/\/ v1\.136 mystique-energy-pending wiring begin[\s\S]*?\/\/ v1\.136 mystique-energy-pending wiring end\r?\n?/, "").replace(/\n\/\/ v1\.139 loadshed-dryrun-active wiring begin[\s\S]*?\/\/ v1\.139 loadshed-dryrun-active wiring end\r?\n?/, "").replace(/\n\/\/ v1\.142 link-health-sessions wiring begin[\s\S]*?\/\/ v1\.142 link-health-sessions wiring end\r?\n?/, "").replace(/\n\/\/ v1\.146 loadshed-dryrun-trigger wiring begin[\s\S]*?\/\/ v1\.146 loadshed-dryrun-trigger wiring end\r?\n?/, "") : "";
assert(/invoke\("fetch_loadshed_summary"\)/.test(fn), "main.js runs the controller on fetch_loadshed_summary");
assert(/startSentinelLoadshed\(\);\s*startSentinelLoadshedSummary\(\);/.test(main), "started on DOMContentLoaded");
assert(fn.length > 0 && (main.replace(fn, "").match(/summaryCtrl/g) || []).length === 1, "never hooked into the Refresh / 12 s tick (magneto-refresh)");
assert(!/AUTO_REFRESH|12_?000|magneto-refresh|setInterval|LOADSHED_POLL_MS|5000\b/.test(libCode + strip(fn)), "own 60 s chain only (no 12 s / 5 s / magneto-refresh / setInterval)");
assert(/SUMMARY_POLL_MS = 60000/.test(lib), "cadence constant 60 s");
const rsFn = rs.includes("pub fn summary_result") ? rs.slice(rs.indexOf("pub fn summary_result"), rs.indexOf("\n}\n", rs.indexOf("async fn fetch_loadshed_summary")) + 3) : "";
assert(/\.get\(format!\("\{\}\/loadshed\/dryrun\/summary", base_url\(\)\)\)/.test(rsFn) && /fetch_loadshed_summary,/.test(rs) && /Some\(404\)[\s\S]{0,80}"notfound"/.test(rsFn), "Rust command: GET /loadshed/dryrun/summary, 404 → notfound, registered");
assert(rsFn.length > 0 && !/\.post\(|\.put\(|\.patch\(|\.delete\(|relay|\/set\b|publish/i.test(rsFn), "no-command-path (Rust): GET only, no relay/+/set");
assert(lib.length > 0 && !/method:\s*["'](POST|PUT|PATCH|DELETE)["']|\.post\(|\.put\(|relay\/|\/set\b|publish\(|ENABLE_RELAYS|invoke\(/i.test(libCode + strip(fn).replace('invoke("fetch_loadshed_summary")', "")), "no-command-path (JS): no POST/PUT, no relay/+/set, no other invoke");
assert(!/<button|onclick|addEventListener\("click"|role=|type="checkbox"|<input|<a\s|href=|cursor:\s*pointer|tabindex/i.test(libCode + strip(fn) + (html.match(/<p id="sentinel-loadshed-summary"[^>]*>/) || [""])[0]), "nothing actionable-looking");
// innerHTML ban
assert(lib.length > 0 && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(libCode + strip(fn)), "innerHTML ban (no innerHTML / outerHTML / insertAdjacentHTML)");
assert(/span\.textContent = t\.text;/.test(lib), "renderer uses textContent");
assert(!/innerHTML|outerHTML|insertAdjacentHTML/.test(strip(fn)), "main.js summary block: no innerHTML");

// --- Model (real code) ---
const sandbox = {};
sandbox.window = sandbox;
let M = null;
try {
  vm.createContext(sandbox);
  vm.runInContext(lib, sandbox, { filename: "loadshed-summary.js" });
  M = sandbox.SentinelLoadshedSummary || null;
} catch {}
// --- Model: state -> text (REAL code) ---
const has = !!(M && M.stepSummary && M.buildSummaryLine && M.describe && M.fmtHeld);
assert(has, "model loads (stepSummary / buildSummaryLine / describe / fmtHeld)");
const P = "Load-shed summary (dry run) · ";
const H0 = { no_table: 0, link_down: 0, sabretooth_offline: 0, mode_manual: 0, mode_unknown: 0, power_stale: 0, flap_cap: 0 };
const D = (x = {}) => ({ day: "2026-10-16", today: true, day_s: 86400, covered_s: 3600, would_shed: { total: 0, by_k: {} }, would_restore: { total: 0, by_k: {} }, held_s: { ...H0 }, last_would_shed: null, ...x });
const Y = (x = {}) => D({ day: "2026-10-15", today: false, covered_s: 86400, ...x });
const B = (t = {}, y = {}, x = {}) => ({ tz: "Europe/Lisbon", mode: "dryrun", dryrun: true, days: [D(t), Y(y)], last_would_shed: null, since_boot_partial: false, ...x });
const ok = (b) => ({ ok: true, body: b });
const T = (inp, prev = null, now = 0) => (has ? M.buildSummaryLine(M.stepSummary(prev, inp, now), now) : { text: "", tokens: [], greyed: false, title: "" });
const S = (inp, prev = null, now = 0) => (has ? M.stepSummary(prev, inp, now) : null);
const LW = (k, at) => ({ k, t: 1, at, w: 3300.0 });
const busy = { would_shed: { total: 2, by_k: { k3: 1, k5: 1 } }, would_restore: { total: 2, by_k: { k3: 1, k5: 1 } }, held_s: { ...H0, mode_manual: 180, power_stale: 60 }, last_would_shed: LW("k3", "2026-10-16T21:14:05+01:00") };
const cases = [
  ["main", B(busy), "Today: would shed 2× (last K3 21:14) · would restore 2× · held 4 min"],
  ["zero", B(), "Today: nothing would shed · never held"],
  ["empty", B({ covered_s: 0 }, { covered_s: 0 }), "no dry-run data yet"],
  ["off empty", B({ covered_s: 0 }, { covered_s: 0 }, { mode: "off" }), "off (MAGNETO_LOADSHED off)"],
  ["off with history", B({ covered_s: 0, would_shed: { total: 1, by_k: { k3: 1 } }, last_would_shed: LW("k3", "2026-10-16T08:05:00+01:00") }, {}, { mode: "off" }), "Today: would shed 1× (last K3 08:05) · never held · off now"],
  ["held <1 min", B({ held_s: { ...H0, link_down: 59 } }), "Today: nothing would shed · held <1 min"],
  ["held 1 min", B({ held_s: { ...H0, link_down: 60 } }), "Today: nothing would shed · held 1 min"],
  ["held 59 min", B({ held_s: { ...H0, link_down: 3599 } }), "Today: nothing would shed · held 59 min"],
  ["held 1 h 00", B({ held_s: { ...H0, link_down: 3600 } }), "Today: nothing would shed · held 1 h 00 min"],
  ["held 1 h 05", B({ held_s: { ...H0, link_down: 1900, flap_cap: 2000 } }), "Today: nothing would shed · held 1 h 05 min"],
  ["yesterday shown", B({}, { would_shed: { total: 1, by_k: { k3: 1 } }, held_s: { ...H0, power_stale: 720 }, last_would_shed: LW("k3", "2026-10-15T20:00:00+01:00") }), "Today: nothing would shed · never held · Yesterday: would shed 1× · held 12 min"],
  ["yesterday held only", B({}, { held_s: { ...H0, mode_manual: 300 } }), "Today: nothing would shed · never held · Yesterday: nothing would shed · held 5 min"],
  ["yesterday partial", B({}, { covered_s: 40000, held_s: { ...H0, mode_manual: 300 } }), "Today: nothing would shed · never held · Yesterday: nothing would shed · held 5 min (partial)"],
  ["since_boot_partial", B({}, {}, { since_boot_partial: true }), "Today: nothing would shed · never held · partial (clock reset)"],
  ["25 h day offset", B({ ...busy, day: "2026-10-25", day_s: 90000, last_would_shed: LW("k5", "2026-10-25T01:30:00+01:00") }), "Today: would shed 2× (last K5 01:30 +01:00) · would restore 2× · held 4 min"],
  ["23 h day offset", B({ ...busy, day: "2027-03-28", day_s: 82800, last_would_shed: LW("k7", "2027-03-28T03:10:00+01:00") }), "Today: would shed 2× (last K7 03:10 +01:00) · would restore 2× · held 4 min"],
  ["day after 25 h day: no offset", B({ ...busy, day: "2026-10-26", last_would_shed: LW("k3", "2026-10-26T19:00:00+00:00") }, { day: "2026-10-25", day_s: 90000 }), "Today: would shed 2× (last K3 19:00) · would restore 2× · held 4 min"],
  ["bad at -> no time", B({ ...busy, last_would_shed: LW("k3", "nope") }), "Today: would shed 2× (last K3) · would restore 2× · held 4 min"],
  ["unknown K", B({ ...busy, last_would_shed: LW("zz", "2026-10-16T21:14:05+01:00") }), "Today: would shed 2× (last K? 21:14) · would restore 2× · held 4 min"],
  ["bad body", { days: "x" }, "unavailable (bad reply)"],
  ["bad day", { mode: "dryrun", days: [{ today: true }] }, "unavailable (bad reply)"],
];
for (const [name, b, want] of cases) {
  const got = T(ok(b)).text;
  assert(got === P + want, `state-to-text ${name}: ${JSON.stringify(got)}`);
}
const tip = T(ok(B(busy))).title;
assert(/mode manual 3 min/.test(tip) && /power stale 1 min/.test(tip) && /K3 1× · K5 1×/.test(tip) && /covered 1 h 00 min/.test(tip), "tooltip: reasons, per-K, coverage: " + JSON.stringify(tip));
// transport states (60 s poll; keep <= 180 s, stale to 12 min, then offline)
assert(T({ ok: false, kind: "offline" }).text === P + "unavailable (Magneto API offline)", "offline (never good)");
assert(T({ ok: false, kind: "unauthorized" }).text === P + "unavailable (unauthorized — check MAGNETO_API_TOKEN)", "401 text");
assert(T({ ok: false, kind: "waiting" }).text === P + "waiting (API 503)", "503 text");
assert(T({ ok: false, kind: "token" }).text === P + "unavailable (API token not configured)", "500 / no token text");
assert(T({ ok: false, kind: "notfound" }).text === P + "unavailable (summary needs magneto-api v0.100)", "404 text");
const g0 = S(ok(B(busy)), null, 0);
const L = (st, now) => (has ? M.buildSummaryLine(st, now) : { text: "", greyed: false });
const mainText = P + "Today: would shed 2× (last K3 21:14) · would restore 2× · held 4 min";
assert(L(S({ ok: false, kind: "offline" }, g0, 180000), 180000).text === mainText && !L(S({ ok: false, kind: "offline" }, g0, 180000), 180000).greyed, "keep last text up to 180 s");
const st = L(S({ ok: false, kind: "offline" }, g0, 240000), 240000);
assert(st.text === mainText + " · last update 4 min ago" && st.greyed, "stale after 180 s: " + JSON.stringify(st.text));
assert(L(S({ ok: false, kind: "offline" }, g0, 720000), 720000).text === mainText + " · last update 12 min ago", "stale up to 12 min");
assert(L(S({ ok: false, kind: "offline" }, g0, 720001), 720001).text === P + "unavailable (Magneto API offline)", "offline after 12 min");
assert(L(S({ ok: false, kind: "unauthorized" }, g0, 60000), 60000).text === P + "unavailable (unauthorized — check MAGNETO_API_TOKEN)", "401 replaces at once");
assert(L(S({ ok: false, kind: "waiting" }, g0, 60000), 60000).text === P + "waiting (API 503)", "503 replaces at once");
assert(L(S(ok(B()), S({ ok: false, kind: "offline" }, g0, 800000), 860000), 860000).text === P + "Today: nothing would shed · never held", "recovers");
assert(has && M.buildSummaryLine(null, 0).text === "Load-shed summary (dry run) …", "initial placeholder labelled dry run");
const all = cases.map(([, b]) => T(ok(b))).concat([T({ ok: false, kind: "offline" }), st]);
assert(all.every((l) => l.text.startsWith("Load-shed summary (dry run)") && l.tokens[0].text.startsWith("Load-shed summary (dry run)")), "always labelled 'dry run'");
const cols = has ? all.flatMap((l) => l.tokens.map((t) => M.tokenColor(t))) : [];
assert(cols.length > 0 && cols.every((c) => c === "#e5e7eb" || c === "#9ca3af"), "no red: greys only " + [...new Set(cols)].join());
assert(!/#ef4444|#f0a8a8|#f0d78c|#dc2626|#f59e0b|C_RED|C_AMBER|"red"|amber/i.test(libCode), "no-red: no red/amber in source");
assert(has && M.SUMMARY_POLL_MS === 60000, "own 60 s chain constant");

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
if (M && M.createSummaryController) {
  const clk = fakeClock();
  const ls = [];
  const doc = { hidden: false, addEventListener(_, f) { ls.push(f); }, removeEventListener(_, f) { const k = ls.indexOf(f); if (k >= 0) ls.splice(k, 1); } };
  const at = [];
  let last = null;
  const c = M.createSummaryController({
    fetchFn: async () => { at.push(clk.now()); return ok(B()); },
    onLine: (l) => { last = l; },
    doc, setTimeoutFn: clk.setTimeoutFn, clearTimeoutFn: clk.clearTimeoutFn, nowFn: clk.now,
  });
  await c.start();
  assert(at.join() === "0" && !!last && last.text === P + "Today: nothing would shed · never held", "cadence: fetch + render at start");
  await clk.advance(5000);
  assert(at.length === 1, "cadence: nothing at 5 s (not the v0.99 chain)");
  await clk.advance(7000);
  assert(at.length === 1, "cadence: nothing at the 12 s tick");
  await clk.advance(48000);
  assert(at.join() === "0,60000", "cadence: 60 s: " + at.join());
  await clk.advance(60000);
  assert(at.join() === "0,60000,120000", "cadence: 120 s: " + at.join());
  doc.hidden = true;
  await clk.advance(300000);
  assert(at.length === 3, "cadence: paused while hidden");
  doc.hidden = false;
  for (const f of ls.slice()) f();
  await flushQ();
  assert(at.length === 4, "cadence: one fetch on visible");
  c.stop();
  await clk.advance(300000);
  assert(at.length === 4, "cadence: stop clears the chain");
} else {
  assert(false, "cadence: controller exists");
}

// --- v1.03: today partly covered (covered_s vs today_elapsed_s, gap > 300 s) — tests a–l ---
const E = (t, e, x = {}) => B(t, {}, { today_elapsed_s: e, ...x });
const TT = (b) => T(ok(b)).text;
const Z = P + "Today: nothing would shed · never held";
const TI = (b) => T(ok(b)).title;
assert(TT(E({}, 3600)) === Z && TI(E({}, 3600)).includes("Today: covered 1 h 00 min of 1 h 00 min"), "a: covered = elapsed → no flag " + JSON.stringify(TT(E({}, 3600))));
assert(TT(E({}, 3900)) === Z && TI(E({}, 3900)).includes("covered 1 h 00 min of 1 h 05 min"), "b: gap exactly 300 s → no flag");
assert(TT(E({}, 3901)) === Z + " (partial)", "c: gap 301 s → (partial) " + JSON.stringify(TT(E({}, 3901))));
assert(TT(E({ covered_s: 0 }, 240)) === Z && TI(E({ covered_s: 0 }, 240)).includes("Today: covered 0 min of 4 min"), "d: early morning (elapsed 240, covered 0) → no flag");
assert(TT(E({ covered_s: 5000 }, 3600)) === Z && TI(E({ covered_s: 5000 }, 3600)).includes("Today: covered 1 h 00 min of 1 h 00 min"), "e: covered > elapsed (clock jump) clamps → no flag");
assert(has && M.todayGap && M.todayGap(D({ covered_s: 5000 }), 3600) === 0 && M.todayGap(D({ covered_s: 3000 }), 3600) === 600 && M.todayGap(D(), undefined) === null, "e: gap = elapsed − clamp(covered, 0, elapsed)");
assert(TT(E({}, 9000, { since_boot_partial: true })) === Z + " · partial (clock reset)" && TI(E({}, 9000, { since_boot_partial: true })).includes("covered 1 h 00 min of 2 h 30 min"), "f: clock reset shown, Today flag left out " + JSON.stringify(TT(E({}, 9000, { since_boot_partial: true }))));
assert(TT(E({ would_shed: { total: 1, by_k: { k3: 1 } }, last_would_shed: LW("k3", "2026-10-16T08:05:00+01:00") }, 9000, { mode: "off" })) === P + "Today: would shed 1× (last K3 08:05) · never held (partial) · off now", "g: off with history + gap → (partial) · off now");
const d25 = { ...busy, day: "2026-10-25", day_s: 90000, covered_s: 9000, last_would_shed: LW("k5", "2026-10-25T01:30:00+00:00") };
assert(TT(B(d25, { day: "2026-10-24" }, { today_elapsed_s: 9000 })) === P + "Today: would shed 2× (last K5 01:30 +00:00) · would restore 2× · held 4 min", "h: 25 h day, repeated hour covered → no flag (elapsed, not day_s)");
assert(TT(B({ ...d25, covered_s: 7200 }, { day: "2026-10-24" }, { today_elapsed_s: 9000 })).endsWith("held 4 min (partial)"), "h: 25 h day, 30 min down in the repeated hour → (partial)");
const d23 = { day: "2027-03-28", day_s: 82800, covered_s: 5400 };
assert(TT(B(d23, { day: "2027-03-27" }, { today_elapsed_s: 5400 })) === Z, "h: 23 h day, skipped hour makes no gap → no flag");
assert(TT(B(d23, { day: "2027-03-27" }, { today_elapsed_s: 5701 })) === Z + " (partial)", "h: 23 h day, gap 301 → (partial)");
const v101 = T(ok(B(busy)));
for (const [nm, v] of [["missing", undefined], ["NaN", NaN], ["negative", -5], ["string", "9000"], ["null", null]]) {
  const x = T(ok(B(busy, {}, v === undefined ? {} : { today_elapsed_s: v })));
  assert(x.text === v101.text && x.title === v101.title && T(ok(B(busy, {}, { today_elapsed_s: 3600 }))).title.includes(" of 1 h 00 min") && x.text === P + "Today: would shed 2× (last K3 21:14) · would restore 2× · held 4 min", "i: older API / " + nm + " today_elapsed_s → v1.01 text + title byte-equal");
}
const gp = S(ok(E({}, 9000)), null, 0);
assert(L(S({ ok: false, kind: "offline" }, gp, 240000), 240000).text === Z + " (partial) · last update 4 min ago", "j: stale after (partial) keeps it");
const gn = S(ok(E({}, 3700)), null, 0);
assert(L(S({ ok: false, kind: "offline" }, gn, 240000), 240000).text === Z + " · last update 4 min ago", "j: gap never grows while stale (no extrapolation)");
assert(T(ok(E({}, 9000))).title.includes("\nToday: covered 1 h 00 min of 2 h 30 min"), "k: hover 'covered X of Y' " + JSON.stringify(T(ok(E({}, 9000))).title));
assert(!/ of /.test(T(ok(B())).title) && T(ok(B())).title.includes("Today: covered 1 h 00 min"), "k: hover without elapsed stays 'covered X'");
assert(!/gap/i.test(T(ok(E({}, 9000))).title), "k: hover shows no explicit gap");
assert(TT(E({}, 9000, {}), {}) && TT(B({}, { covered_s: 40000, held_s: { ...H0, mode_manual: 300 } }, { today_elapsed_s: 9000 })) === Z + " (partial) · Yesterday: nothing would shed · held 5 min (partial)", "l: today and yesterday both (partial)");
assert(has && M.PARTIAL_GAP_S === 300, "PARTIAL_GAP_S = 300 (same as yesterday)");

// --- Renderer (REAL, inspectable fake DOM): textContent only, no innerHTML writes ---
if (M && M.renderSummaryLine) {
  const log = [];
  const host = makeEl("p", log);
  sandbox.document = { createElement: (t) => makeEl(t, log) };
  try {
    const l = T(ok(B(busy)));
    assert(M.renderSummaryLine(host, l) === true, "render: first write");
    assert(host.text === P + "Today: would shed 2× (last K3 21:14) · would restore 2× · held 4 min", "render: text via spans " + JSON.stringify(host.text));
    assert(host.children.every((c) => c.tagName === "SPAN" && (c.style.color === "#e5e7eb" || c.style.color === "#9ca3af")), "render: grey spans only");
    assert(M.renderSummaryLine(host, l) === false, "render: identical text → no DOM write");
    M.renderSummaryLine(host, T({ ok: false, kind: "unauthorized" }));
    assert(host.style.opacity === String(M.OPACITY_GREY) && host.getAttribute("data-greyed") === "1", "render: greyed state");
    assert(log.length === 0, "render: zero innerHTML / insertAdjacentHTML writes");
  } catch (e) {
    assert(false, "render threw: " + e.message);
  }
} else {
  assert(false, "render: renderSummaryLine exists");
}

console.log(`check-loadshed-summary: ${n - fails.length}/${n} passed`);
if (fails.length) process.exit(1);
