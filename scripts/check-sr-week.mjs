/**
 * CI: v1.05 screen-reader labels on the week energy strip (desktop). Visible weekday row aria-hidden;
 * group aria-describedby → one aria-hidden sr-only week sentence; today / DST bar labels; Top days
 * read "Mon 12 Oct" to screen readers while the ISO text node stays byte-identical (Benje); the error
 * path removes the describedby link on the reused host. Golden: scripts/fixtures/sr-week-golden.json
 * (recorded at 9b14f2f, GEN=1). REAL src/days.js + REAL renderStrip on the fake DOM.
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
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
const log = [];
const ctx = { console, Intl, Date, Math, Number, String, Array, Object, JSON, isFinite, parseInt, document: { createElement: (t) => makeEl(t, log) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/days.js"), ctx, { filename: "days.js" });
const B = ctx.DaysBars;
const DST = { "2026-10-25": 25, "2027-03-28": 23, "2026-03-29": 23 };
const iso = (t, k) => new Date(Date.parse(t + "T12:00:00Z") - k * 86400000).toISOString().slice(0, 10);
const WH = [8400, null, 12400, 9100, 10350, 7600, 3200];
const week = (end, todayFlag = true) => ({ tz: "Europe/Lisbon", days: [6, 5, 4, 3, 2, 1, 0].map((k, i) => { const d = iso(end, k); const wh = WH[i]; return { day: d, wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null || i === 3, dst_hours: DST[d] || 24, today: todayFlag && k === 0, in_progress: todayFlag && k === 0 }; }) });
const SC = { W1: week("2026-10-16"), W2: week("2026-10-27"), W3: week("2027-03-30"), W5: week("2026-10-16", false), W6: week("2026-10-25") };
const KEYS = ["W1", "W2", "W3", "W4", "W5", "W6"];
const M = Object.fromEntries(Object.entries(SC).map(([k, b]) => [k, B.buildDayBarModel(b)]));
M.W4 = B.buildDayBarModel(null, { message: "days unavailable" });
const render = (m) => { const h = makeEl("div", log); B.renderStrip(h, m); return h; };
const H = Object.fromEntries(KEYS.map((k) => [k, render(M[k])]));
const kids = (h) => h.children;
const list = (h) => kids(h).find((c) => c.attrs.role === "list");
const items = (h) => (list(h) ? list(h).children.map((b) => [b.title, ("aria-label" in b.attrs ? "ARIA-LABEL-PRESENT" : b.title), b.attrs["data-state"], b.attrs["data-day"], b.attrs["data-partial"], b.attrs["data-today"]]) : []);
const core = (h) => ({ group: [h.attrs.role || null, h.attrs["aria-label"] || null], lists: kids(h).filter((c) => c.attrs.role === "list").length, items: items(h).filter((it) => !/so far| h day/.test(it[0])), all: items(h).map((it) => it.slice(2)) });
const axisEl = (h) => kids(h).find((c) => c.className === "days-axis");
const visible = (h) => ({
  caption: (kids(h).find((c) => c.className === "days-caption" || c.attrs["data-caption"] === "1") || {}).text || null, // v1.40: .text = own text or the children's (the caption is now a button)
  max: (kids(h).find((c) => /^max /.test(c.textContent || "")) || {}).textContent || null,
  axis: axisEl(h) ? axisEl(h).children.map((s) => `${s.attrs["data-axis-label"]}=${s.textContent}`) : [],
  isoTop: kids(h).filter((c) => c.tagName === "P").map((c) => c.textContent),
});
if (process.env.GEN === "1") { console.log(JSON.stringify({ _source: "magneto-desktop 9b14f2f GEN=1", core: Object.fromEntries(KEYS.map((k) => [k, core(H[k])])), visible: Object.fromEntries(KEYS.map((k) => [k, visible(H[k])])) }, null, 1)); process.exit(0); }
const G = JSON.parse(read("scripts/fixtures/sr-week-golden.json") || "{}");
const descOf = (h) => kids(h).find((c) => c.attrs["data-week-desc"] === "1");

// T1 per-day wording
const tip = (k, i) => M[k].bars[i].tooltip;
eq(tip("W1", 6), "Fri 16 Oct · today · 3.2 kWh so far", "T1 W1 today label");
eq(tip("W2", 4), "Sun 25 Oct · 10.4 kWh · 25 h day (clocks back)", "T1 W2 25 h label");
eq(tip("W3", 4), "Sun 28 Mar · 10.4 kWh · 23 h day (clocks forward)", "T1 W3 23 h label");
eq(tip("W6", 6), "Sun 25 Oct · today · 3.2 kWh so far · 25 h day (clocks back)", "T1 W6 today + 25 h");
eq(B.tooltipFor({ day: "2026-10-25", kwh: null, empty: true, dst_hours: 25 }), "Sun 25 Oct · no data · 25 h day (clocks back)", "T1 missing + DST");
eq(tip("W1", 1), "Sun 11 Oct · no data", "T1 missing unchanged");
eq(tip("W1", 3), "Tue 13 Oct · 9.1 kWh · partial", "T1 partial unchanged");
eq(tip("W5", 6), "Fri 16 Oct · 3.2 kWh", "T1 no today flag → plain");
assert(!KEYS.some((k) => M[k].bars.some((b) => /future|later/.test(b.tooltip))), "T1 no future/later wording");
// T2 week sentence
const WD = {
  W1: "7 days, Sat 10 Oct to Fri 16 Oct; Fri 16 Oct is today, in progress.",
  W2: "7 days, Wed 21 Oct to Tue 27 Oct; Tue 27 Oct is today, in progress; Sun 25 Oct had 25 hours (clocks back).",
  W3: "7 days, Wed 24 Mar to Tue 30 Mar; Tue 30 Mar is today, in progress; Sun 28 Mar had 23 hours (clocks forward).",
  W5: "7 days, Sat 10 Oct to Fri 16 Oct.",
  W6: "7 days, Mon 19 Oct to Sun 25 Oct; Sun 25 Oct is today, in progress; Sun 25 Oct has 25 hours (clocks back).",
};
for (const k of Object.keys(WD)) eq(M[k].weekDesc, WD[k], `T2 ${k} weekDesc`);
eq(typeof B.weekDescFor === "function" && B.weekDescFor([{ day: "x", label: "—" }, { day: "2026-10-16", label: "Fri", today: true }]), "2 days; Fri 16 Oct is today, in progress.", "T2 — endpoint → no range");
eq(B.buildDayBarModel(null).weekDesc, "", "T2 error model weekDesc empty");
// T3 rendered DOM
for (const k of Object.keys(WD)) {
  const h = H[k]; const d = descOf(h);
  eq(h.attrs["aria-describedby"], "energy-days-desc", `T3 ${k} group aria-describedby`);
  eq(kids(h).filter((c) => c.attrs.id === "energy-days-desc").length, 1, `T3 ${k} one desc id`);
  eq(d && d.attrs["aria-hidden"], "true", `T3 ${k} desc aria-hidden`);
  eq(d && d.style.clip, "rect(0,0,0,0)", `T3 ${k} desc visually hidden`);
  eq(d && d.textContent, WD[k], `T3 ${k} desc text`);
  eq(axisEl(h) && axisEl(h).attrs["aria-hidden"], "true", `T3 ${k} weekday row aria-hidden`);
  const order = kids(h).map((c) => c.attrs.role === "list" ? "list" : c.className === "days-axis" ? "axis" : c.attrs["data-text-alt"] ? "alt" : c.attrs["data-text-alt-sr"] ? "sr" : c.attrs["data-week-desc"] ? "desc" : "-").filter((x) => x !== "-").join(",");
  eq(order, "list,axis,alt,sr,desc", `T3 ${k} order`);
}
// T4 core vs golden; name (v1.09: title only, aria-label gone → second field must equal title)
for (const k of KEYS) {
  eq(JSON.stringify(core(H[k])), JSON.stringify(G.core && G.core[k]), `T4 ${k} a11y core === 9b14f2f`);
  assert(items(H[k]).every((it) => it[0] === it[1]), `T4 ${k} name === title (no aria-label)`);
}
assert(descOf(H.W1), "T4 W1 description present");
// T5 what a screen reader reads; error path drops describedby on the REUSED host
const spoken = (e, out = []) => { if (e.attrs["aria-hidden"] === "true") return out; if (e.attrs["aria-label"]) out.push(e.attrs["aria-label"]); else if (e.title && !e.textContent) out.push(e.title); /* v1.09: bars named by title */ else if (!e.children.length && e.textContent) out.push(e.textContent); e.children.forEach((c) => spoken(c, out)); return out; };
for (const k of ["W1", "W2", "W3"]) {
  const sp = spoken(H[k]);
  assert(!sp.some((s) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(s)), `T5 ${k} no bare weekday read`);
  assert(!sp.slice(1).some((s) => /\d{4}-\d{2}-\d{2}/.test(s)), `T5 ${k} no ISO date read`);
}
eq(M.W1.textAltSr, "Top days: Mon 12 Oct 12.4 kWh; Wed 14 Oct 10.4 kWh; Tue 13 Oct 9.1 kWh.", "T5 W1 sr Top days");
const reused = render(M.W1); B.renderStrip(reused, M.W4);
assert(!("aria-describedby" in reused.attrs) && !("role" in reused.attrs), "T5 error after ok: describedby + role removed");
assert(!("aria-describedby" in H.W4.attrs), "T5 W4 error: no describedby");
eq(log.length, 0, "T5 no innerHTML writes");
// T6 pins
const html = read("src/index.html");
assert(html.includes("<title>Magneto — v1.46</title>") && html.includes("<h1>Magneto — v1.46</h1>") && html.includes("web v1.45 · desktop v1.46"), "T6 html titles v1.46");
assert(read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v1.46"'), "T6 tauri title v1.46");
eq(JSON.parse(read("package.json")).version, "0.15.0", "T6 package 0.15.0");
eq(B.DAYS_POLL_MS, 300000, "T6 days poll 300 s");
assert(!/setInterval|setTimeout|magneto-refresh|innerHTML|insertAdjacentHTML/.test(strip(read("src/days.js"))), "T6 days.js: no timers/refresh/innerHTML");
// T7 Benje: visible text byte-identical (incl. the ISO Top-days node)
for (const k of KEYS) eq(JSON.stringify(visible(H[k])), JSON.stringify(G.visible && G.visible[k]), `T7 ${k} visible text === 9b14f2f`);
assert(G.visible && G.visible.W1 && G.visible.W1.isoTop[0] === "Top days: 2026-10-12 12.4 kWh; 2026-10-14 10.4 kWh; 2026-10-13 9.1 kWh.", "T7 golden keeps ISO Top days");
assert(kids(H.W1).some((c) => c.attrs["data-text-alt-sr"] === "1"), "T7 sr copy present alongside ISO");
if (fails.length) { for (const f of fails) console.error("FAIL", f); console.error(`check-sr-week: ${fails.length}/${n} failed`); process.exit(1); }
console.log(`check-sr-week: ${n} asserts OK`);
