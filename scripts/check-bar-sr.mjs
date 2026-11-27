/**
 * CI: v1.09 bar tooltips read once (desktop). Every energy-strip bar (hours + week) keeps its hover
 * tooltip (bar.title === model tooltip) and has NO aria-label, so the accessible name comes from title
 * alone (main 0e73c02 set aria-label AND title to the same words → name + duplicate description).
 * No bar gains tabindex; strips still write textContent only (no innerHTML). Golden:
 * scripts/fixtures/bar-sr-golden.json (visible text, tooltips, group label, describedby text, sr-only
 * text) recorded at main 0e73c02 with GEN=1 — must not move. REAL src/hours.js + src/days.js +
 * REAL renderStrip on the fake DOM. Named FAILs, never a crash.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { makeEl } from "./main-harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const log = [];
const ctx = { console, Intl, Date, Math, Number, String, Array, Object, JSON, isFinite, parseInt, document: { createElement: (t) => makeEl(t, log) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/hours.js"), ctx, { filename: "hours.js" });
vm.runInContext(read("src/days.js"), ctx, { filename: "days.js" });
const HB = ctx.HoursBars, DB = ctx.DaysBars;

// hours: normal, partial (wh>0), gap, in-progress, future; DST fall-back + spring-forward days
const HDAYS = ["2026-10-15", "2026-10-25", "2027-03-28"];
const hbody = (day) => ({ tz: "Europe/Lisbon", today: { day, buckets: HB.listHourStarts(day, "Europe/Lisbon").slice(0, 13).map((start, i) => { const wh = [90, 900, 800, 40, 300, 200, 80, 150, 0, 700, 1240, 420, 260][i]; return { start, kwh: Math.round(wh / 100) / 10, wh, partial: i === 8 || i === 5, in_progress: i === 12 }; }) } });
const DST = { "2026-10-25": 25, "2027-03-28": 23 };
const iso = (t, k) => new Date(Date.parse(t + "T12:00:00Z") - k * 86400000).toISOString().slice(0, 10);
const WH = [8400, null, 12400, 9100, 10350, 7600, 3200];
const week = (end, todayFlag = true) => ({ tz: "Europe/Lisbon", days: [6, 5, 4, 3, 2, 1, 0].map((k, i) => { const d = iso(end, k); const wh = WH[i]; return { day: d, wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null || i === 3, dst_hours: DST[d] || 24, today: todayFlag && k === 0, in_progress: todayFlag && k === 0 }; }) });
const WSC = { W1: week("2026-10-16"), W2: week("2026-10-27"), W3: week("2027-03-30"), W5: week("2026-10-16", false) };

const host = {}, models = {};
try {
  for (const d of HDAYS) { const m = HB.buildBarModel(hbody(d)); models["H " + d] = m; const h = makeEl("div", log); HB.renderStrip(h, m); host["H " + d] = h; }
  for (const [k, b] of Object.entries(WSC)) { const m = DB.buildDayBarModel(b); models[k] = m; const h = makeEl("div", log); DB.renderStrip(h, m); host[k] = h; }
} catch (e) { assert(false, `render failed: ${e && e.message}`); }

const walk = (e, f, out = []) => { f(e, out); (e.children || []).forEach((c) => walk(c, f, out)); return out; };
const listOf = (h) => (h.children || []).find((c) => c.attrs && c.attrs.role === "list");
const barsOf = (h) => (listOf(h) ? listOf(h).children : []);
const isSr = (e) => /(^|\s)sr-only(\s|$)/.test(e.className || "") || (e.attrs && e.attrs.id && /desc/.test(e.attrs.id));
function core(h) {
  const id = h.attrs["aria-describedby"] || "";
  const descEl = walk(h, (e, o) => { if (e.attrs && e.attrs.id === id) o.push(e); })[0];
  const sr = walk(h, (e, o) => { if (e.tagName === "P" && /sr-only/.test(e.className || "")) o.push(e.text); });
  const vis = []; const v = (e) => { if (isSr(e)) return; if (!(e.children || []).length) { if (e.textContent) vis.push(e.textContent); return; } e.children.forEach(v); }; v(h);
  return { group: h.attrs["aria-label"] || null, describedby: id, desc: descEl ? descEl.text : null, tooltips: barsOf(h).map((b) => b.title ?? null), srText: sr, visible: vis };
}

// T1 — every bar: title === model tooltip, no aria-label, no tabindex; group kept
for (const [k, h] of Object.entries(host)) {
  const bars = barsOf(h);
  eq(bars.length, models[k].bars.length, `T1 ${k}: one bar per model bar`);
  bars.forEach((b, i) => {
    eq(b.title, models[k].bars[i].tooltip, `T1 ${k} bar ${i}: keeps title tooltip === model`);
    assert(!("aria-label" in b.attrs), `T1 ${k} bar ${i}: no aria-label (would double-read with title)`);
    assert(!("aria-labelledby" in b.attrs) && !("aria-describedby" in b.attrs), `T1 ${k} bar ${i}: no other name/description source`);
    assert(!("tabindex" in b.attrs) && b.tabIndex === undefined, `T1 ${k} bar ${i}: no new Tab stop`);
    eq(b.attrs.role, "listitem", `T1 ${k} bar ${i}: role listitem`);
  });
  eq(h.attrs.role, "group", `T1 ${k}: group role kept`);
  assert(!!h.attrs["aria-label"] && !!h.attrs["aria-describedby"], `T1 ${k}: group label + describedby kept`);
}
assert(!log.some((l) => /innerHTML/.test(String(l))), "T1 no innerHTML writes (textContent only)");

// T2 — bar-state coverage (the listening script's bar types)
const tips = Object.values(host).flatMap((h) => core(h).tooltips).join("\n");
for (const [label, re] of [["normal hour", /^\d\d:00–\d\d:00 · [\d.]+ (Wh|kWh)$/m], ["partial hour", / · partial$/m], ["gap hour", /no data/], ["in-progress hour", /so far/], ["future hour", / · later today$/m], ["DST hour", /\(\+0[01]:00\)/], ["today day", / · today · /], ["DST day", /25 h|23 h|clock/i]])
  assert(re.test(tips), `T2 tooltip coverage: ${label}`);

// T3 — golden against main 0e73c02: visible text, tooltips, group text unchanged
const GF = path.join(root, "scripts/fixtures/bar-sr-golden.json");
const got = Object.fromEntries(Object.entries(host).map(([k, h]) => [k, core(h)]));
if (process.env.GEN === "1") { fs.writeFileSync(GF, JSON.stringify({ recordedAt: "0e73c02", scenarios: got }, null, 1) + "\n"); console.log("GEN: wrote", GF); }
const G = JSON.parse(read("scripts/fixtures/bar-sr-golden.json") || "{}");
eq(G.recordedAt, "0e73c02", "T3 golden recorded at main 0e73c02");
for (const [k, c] of Object.entries(got)) {
  const w = (G.scenarios || {})[k];
  assert(!!w, `T3 ${k}: golden present`);
  if (!w) continue;
  for (const f of ["group", "describedby", "desc", "tooltips", "srText", "visible"]) eq(JSON.stringify(c[f]), JSON.stringify(w[f]), `T3 ${k} ${f} === main`);
}

// T4 — source pins
for (const f of ["src/hours.js", "src/days.js"]) {
  const s = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  assert(/bar\.title = b\.tooltip/.test(s), `T4 ${f}: bar.title = b.tooltip`);
  assert(!/bar\.setAttribute\("aria-label"/.test(s), `T4 ${f}: no bar aria-label`);
  assert(!/tabIndex|"tabindex"/.test(s), `T4 ${f}: no tabindex`);
  assert(!/innerHTML/.test(s), `T4 ${f}: no innerHTML`);
}
const html = read("src/index.html"), conf = read("src-tauri/tauri.conf.json");
assert(html.includes("<title>Magneto — v0.16.0</title>") && html.includes("<h1>Magneto — v0.16.0</h1>") && conf.includes('"title": "Magneto — v0.16.0"'), "T4 titles v1.52");
assert(/^version = "0\.16\.0"$/m.test(read("src-tauri/Cargo.toml")) && JSON.parse(conf).version === "0.16.0", "T4 versions stay 0.16.0");

if (fails.length) { for (const f of fails) console.log("FAIL", f); console.log(`check-bar-sr: ${fails.length} of ${n} asserts FAILED`); process.exit(1); }
console.log(`check-bar-sr: ${n} asserts OK`);
