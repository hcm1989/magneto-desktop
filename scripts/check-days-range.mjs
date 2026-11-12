#!/usr/bin/env node
/**
 * CI: v1.40 30-day toggle on the desktop energy days strip (parity with web v1.39 + nits N1–N4).
 * REAL src/days.js (vm + fake DOM), REAL main.js (main-harness.mjs: fake timers, stub invoke, optional
 * localStorage), source pins on lib.rs / ci.yml / config. Records named FAILs and never crashes, so on
 * main b13518d it exits 1 with the missing behaviour listed by name. No deps.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeEl, loadRealMain } from "./main-harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const J = (x) => JSON.stringify(x);
const jeq = (a, b, msg) => assert(J(a) === J(b), `${msg}: got ${J(a)} want ${J(b)}`);
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
async function group(name, fn) {
  try { await fn(); } catch (e) { assert(false, `${name} crashed: ${e && e.message ? e.message : e}`); }
}

// ---- REAL days.js on a fake DOM ----
const log = [];
const ctx = { console, Intl, Date, Math, Number, String, Array, Object, JSON, isFinite, parseInt, document: { createElement: (t) => makeEl(t, log) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/days.js"), ctx, { filename: "days.js" });
const B = ctx.DaysBars || {};
const missing = new Set();
// A missing export (main b13518d) becomes one named FAIL and a no-op, so the asserts after it still report by name.
const fn = (name) => (typeof B[name] === "function" ? B[name] : (...a) => { if (!missing.has(name)) { missing.add(name); assert(false, `DaysBars.${name} missing`); } return name === "readStoredRange" ? undefined : name === "buildDayBarModel" ? B.buildDayBarModel && B.buildDayBarModel(...a) : undefined; });
const plain = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));

// ---- fixtures ----
const addDays = (d, k) => new Date(Date.parse(d + "T12:00:00Z") + k * 86400000).toISOString().slice(0, 10);
const row = (day, wh, extra = {}) => ({ day, day_start: day + "T00:00:00+01:00", wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null, dst_hours: 24, today: false, in_progress: false, ...extra });
// T4: 31 rows ending Tue 27 Oct 2026 — 25 h Sun 25 Oct, 2 missing, 1 partial (the biggest day), today live.
const FULL_START = "2026-09-27";
const fullBody = () => ({ tz: "Europe/Lisbon", as_of: "2026-10-27T15:00:00+00:00", days_requested: 31, days: Array.from({ length: 31 }, (_, i) => {
  const day = addDays(FULL_START, i);
  if (i === 30) return row(day, 16500, { partial: true, today: true, in_progress: true });
  if (i === 5 || i === 20) return row(day, null);
  if (i === 12) return row(day, 15200, { partial: true });
  return row(day, 6000 + ((i * 733) % 7000), { dst_hours: day === "2026-10-25" ? 25 : 24 });
}) });
// T6: the real Pi shape on 23 Oct 2026 — the first 16 completed days null.
const LEAD_KWH = [10.4, 12.9, 8.7, 9.1, 10.6, 13.4, 14.2, 9.9, 8.8, 10.1, 11.7, 12.3, 9.4, 10.8];
const leadBody = () => ({ tz: "Europe/Lisbon", as_of: "2026-10-23T15:00:00+01:00", days_requested: 31, days: Array.from({ length: 31 }, (_, i) => {
  const day = addDays("2026-09-23", i);
  if (i < 16) return { day, day_start: day + "T00:00:00+01:00", wh: null, kwh: null, partial: true, dst_hours: 24, today: false, in_progress: false };
  if (i === 30) return { day, day_start: day + "T00:00:00+01:00", wh: 3100, kwh: 3.1, partial: true, dst_hours: 24, today: true, in_progress: true };
  const k = LEAD_KWH[i - 16];
  return { day, day_start: day + "T00:00:00+01:00", wh: Math.round(k * 1000), kwh: k, partial: false, dst_hours: 24, today: false, in_progress: false };
}) });
const WH7 = [8400, null, 12400, 9100, 10350, 7600, 3200];
const week = (end) => ({ tz: "Europe/Lisbon", days: [6, 5, 4, 3, 2, 1, 0].map((k, i) => { const d = addDays(end, -k); const wh = WH7[i]; return { day: d, wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null || i === 3, dst_hours: d === "2026-10-25" ? 25 : 24, today: k === 0, in_progress: k === 0 }; }) });

const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
const throwing = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); } };
const kids = (h) => h.children || [];
const listOf = (h) => kids(h).find((c) => c.attrs && c.attrs.role === "list");
const barsOf = (h) => (listOf(h) ? listOf(h).children : []);
const btnOf = (h) => kids(h).find((c) => c.attrs && c.attrs["data-days-toggle"] != null);
const axisOf = (h) => kids(h).find((c) => c.className === "days-axis");
const textOf = (e) => (e ? (e.children && e.children.length ? e.children.map(textOf).join("") : e.textContent || "") : "");
const walk = (e, f) => { f(e); (e.children || []).forEach((c) => walk(c, f)); };
const render = (m, opts) => { const h = makeEl("div", log); fn("renderStrip")(h, m, opts); return h; };

// ================= T1 lib =================
await group("T1", () => {
  for (const k of ["normalizeDaysRange", "readStoredRange", "writeStoredRange", "summarizeWindow", "setPending"]) eq(typeof B[k], "function", `T1 export ${k}`);
  jeq(plain(B.DAYS_RANGES), [7, 31], "T1 DAYS_RANGES");
  eq(B.DAYS_RANGE_KEY, "magneto.desktop.daysRange", "T1 DAYS_RANGE_KEY");
  eq(B.CAPTION_30, "30 days + today", "T1 CAPTION_30");
  eq(B.CAPTION, "Last 7 days", "T1 CAPTION unchanged");
  eq(B.AXIS_EVERY, 7, "T1 AXIS_EVERY");
  const norm = fn("normalizeDaysRange");
  jeq([31, 7, "31", 30, null, undefined, {}].map((x) => norm(x)), [31, 7, 7, 7, 7, 7, 7], "T1 normalizeDaysRange table");
  const rd = fn("readStoredRange");
  eq(rd(memStore({ "magneto.desktop.daysRange": "31" })), 31, "T1 read \"31\" → 31");
  for (const v of ["7", "30", "32", "true", ""]) eq(rd(memStore({ "magneto.desktop.daysRange": v })), 7, `T1 read ${J(v)} → 7`);
  eq(rd(memStore()), 7, "T1 read missing → 7");
  eq(rd(null), 7, "T1 read null storage → 7");
  eq(rd(throwing), 7, "T1 read throwing storage → 7");
  const wr = fn("writeStoredRange");
  const s = memStore();
  wr(s, 31); eq(s.getItem("magneto.desktop.daysRange"), "31", "T1 write 31 stores \"31\"");
  jeq([...s.m.keys()], ["magneto.desktop.daysRange"], "T1 write touches only the key");
  wr(s, 7); eq(s.m.has("magneto.desktop.daysRange"), false, "T1 write 7 removes the key");
  let threw = false; try { wr(throwing, 31); wr(throwing, 7); wr(null, 31); } catch { threw = true; }
  eq(threw, false, "T1 write never throws");
});

// ================= T4 model 30 d =================
const M30 = (() => { try { return fn("buildDayBarModel")(fullBody(), null, { range: 31 }); } catch { return { ok: false, bars: [] }; } })();
await group("T4", () => {
  const body = fullBody();
  eq(M30.ok, true, "T4 model ok");
  eq(M30.range, 31, "T4 model.range 31");
  eq(M30.caption, "30 days + today", "T4 model caption");
  eq((M30.bars || []).length, 31, "T4 31 bars");
  const labels = (M30.axisLabels || []).filter((a) => a.label !== "").map((a) => `${a.idx}=${a.label}`);
  jeq(labels, ["2=29", "9=6", "16=13", "23=20", "30=27"], "T4 thinned axis labels (today + every 7th back)");
  eq((M30.axisLabels || []).length, 31, "T4 one axis slot per bar");
  // independent Σ / avg: completed days with data (partial in Σ, not in avg), integer Wh
  const done = body.days.slice(0, 30);
  const withData = done.filter((r) => r.wh != null);
  const full = withData.filter((r) => !r.partial);
  const sumWh = withData.reduce((s, r) => s + r.wh, 0);
  const avg = full.reduce((s, r) => s + r.wh, 0) / full.length / 1000;
  const w = M30.window || {};
  jeq([w.days, w.withData, w.complete, w.missing, w.partial], [30, 28, 27, 2, 1], "T4 window counts");
  eq(w.totalKwh, sumWh / 1000, "T4 Σ includes the partial day, excludes today");
  eq(w.avgKwh, avg, "T4 avg over full days only");
  eq(M30.windowLine, `Σ ${(sumWh / 1000).toFixed(1)} kWh · avg ${avg.toFixed(1)} kWh/day · 27/30 full days`, "T4 windowLine");
  eq(M30.windowSr, `30 completed days, Sun 27 Sep to Mon 26 Oct: total ${(sumWh / 1000).toFixed(1)} kWh; average ${avg.toFixed(1)} kWh per full day over 27 full days; 2 missing, 1 partial; today not included.`, "T4 windowSr");
  const dst = (M30.bars || []).find((b) => b.day === "2026-10-25") || {};
  assert(/^Sun 25 Oct · [\d.]+ kWh · 25 h day \(clocks back\)$/.test(dst.tooltip || ""), `T4 25 h tooltip: ${dst.tooltip}`);
  assert(/Sun 25 Oct had 25 hours \(clocks back\)/.test(M30.weekDesc || ""), "T4 had 25 hours (clocks back)");
  // N1: peaks from completed, non-partial days only (the partial 15.2 and today 16.5 are bigger)
  const top = full.slice().sort((a, b) => b.kwh - a.kwh).slice(0, 3);
  const lbl = (d) => fn("dayLabel")(d);
  eq(M30.ariaLabel, `Last 30 days and today, max ${M30.maxLabel}, peaks ` + top.map((r) => `${lbl(r.day)} ${r.kwh.toFixed(1)} kWh`).join(", "), "T4 N1 group label peaks skip today + partial");
  eq(M30.maxLabel, "17.5 kWh", "T4 scale still covers today");
  eq(M30.textAltSr, "Top days: " + top.map((r) => `${lbl(r.day)} ${r.kwh.toFixed(1)} kWh`).join("; ") + ".", "T4 N1 sr Top days");
  eq(M30.textAlt, "Top days: " + top.map((r) => `${r.day} ${r.kwh.toFixed(1)} kWh`).join("; ") + ".", "T4 N1 ISO Top days");
  assert(!/15\.2|16\.5/.test(M30.ariaLabel + M30.textAlt + M30.textAltSr), "T4 N1 no partial/today value in peaks");
  // N4: no in-place mutation — 7 d from the same body after a 30 d build is identical to a fresh 7 d build
  const shared = fullBody();
  const fresh7 = plain(fn("buildDayBarModel")(fullBody()));
  const base = fn("buildDayBarModel")(shared);
  const before = J(base);
  if (typeof B.withWindow === "function") B.withWindow(base);
  eq(J(base), before, "T4 N4 withWindow does not write its input model");
  fn("buildDayBarModel")(shared, null, { range: 31 });
  const again7 = plain(fn("buildDayBarModel")(shared));
  eq(J(again7), J(fresh7), "T4 N4 7 d after 30 d === fresh 7 d");
  assert((again7.bars || []).every((b) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/.test(b.label)), "T4 N4 7 d bars keep weekday labels");
  // all null → avg —, no avg line
  const allNull = fullBody(); allNull.days = allNull.days.map((r, i) => (i < 30 ? { ...r, wh: null, kwh: null, partial: true } : r));
  const mn = fn("buildDayBarModel")(allNull, null, { range: 31 });
  eq(mn.windowLine, "Σ 0.0 kWh · avg — kWh/day · 0/30 full days", "T4 all-null readout");
  eq(mn.avgPct, null, "T4 all-null avgPct null");
  eq(fn("buildDayBarModel")(null, { message: "x" }, { range: 31 }).ok, false, "T4 30 d error model stays an error");
});

// ================= T5 render 30 d =================
await group("T5", () => {
  log.length = 0;
  const h = render(M30, { range: 31 });
  const bars = barsOf(h);
  eq(bars.length, 31, "T5 31 listitems");
  assert(bars.every((b) => b.attrs.role === "listitem" && b.title && !("aria-label" in b.attrs) && !("tabindex" in b.attrs)), "T5 bars: title only, no aria-label, no tab stop");
  eq(listOf(h) && listOf(h).style.gap, "2px", "T5 track gap 2px");
  assert(bars.every((b) => b.style.flex === "1" && b.style.minWidth === "0"), "T5 bars flex 1 / minWidth 0");
  const btn = btnOf(h);
  eq(btn && btn.tagName, "BUTTON", "T5 toggle is a button");
  eq(btn && btn.attrs.type, "button", "T5 type=button");
  eq(btn && btn.attrs["data-caption"], "1", "T5 data-caption=1");
  eq(btn && btn.attrs["data-days-toggle"], "31", "T5 data-days-toggle=31");
  eq(btn && btn.attrs["aria-label"], "30 days and today, show last 7 days", "T5 aria-label names both states");
  eq(btn && btn.className, "days-toggle", "T5 class days-toggle");
  eq(textOf(btn), "30 days + today", "T5 caption text");
  const pips = []; if (btn) walk(btn, (e) => { if (e.attrs && e.attrs["data-pip"]) pips.push(`${e.attrs["data-pip"]}:${e.style.width}`); });
  jeq(pips, ["7:4px", "31:10px"], "T5 pips (31 active)");
  const wl = kids(h).find((c) => c.attrs && c.attrs["data-window-line"] === "1");
  eq(wl && textOf(wl), M30.windowLine, "T5 window line text");
  eq(wl && wl.attrs["aria-hidden"], "true", "T5 window line aria-hidden");
  const avgL = kids(h).filter((c) => c.attrs && c.attrs["data-avg-line"] === "1");
  eq(avgL.length, 1, "T5 one avg line");
  eq(avgL[0] && avgL[0].style.borderTop, "1px dashed rgba(125, 211, 252, 0.55)", "T5 avg line dashed");
  eq(avgL[0] && avgL[0].style.top, `${14 + 56 - Math.round((M30.avgPct / 100) * 56)}px`, "T5 avg line position");
  const ticks = []; walk(h, (e) => { if (e.attrs && e.attrs["data-dst-tick"]) ticks.push(e.parent && e.parent.attrs["data-day"]); });
  jeq(ticks, ["2026-10-25"], "T5 DST tick only under Sun 25 Oct");
  const ax = axisOf(h);
  jeq(ax ? ax.children.map((s) => s.textContent).filter(Boolean) : [], ["29", "6", "13", "20", "27"], "T5 visible axis day numbers");
  const wsr = kids(h).find((c) => c.attrs && c.attrs["data-window-sr"] === "1");
  eq(wsr && wsr.textContent, M30.windowSr, "T5 sr-only window sentence");
  eq(wsr && wsr.style.clip, "rect(0,0,0,0)", "T5 window sentence visually hidden");
  eq(h.attrs["aria-label"], M30.ariaLabel, "T5 group aria-label");
  let all = ""; walk(h, (e) => { all += " " + (e.textContent || "") + " " + (e.title || "") + " " + Object.values(e.attrs || {}).join(" "); });
  assert(!/€|EUR|tariff|price|\/h\b/.test(all), "T5 kWh only (no price)");
  eq(log.length, 0, "T5 no innerHTML writes");
  // 7 d render: caption button reads exactly "Last 7 days"
  const h7 = render(fn("buildDayBarModel")(week("2026-10-16")));
  const b7 = btnOf(h7);
  eq(b7 && textOf(b7), "Last 7 days", "T5 7 d caption text");
  eq(b7 && b7.attrs["data-days-toggle"], "7", "T5 7 d data-days-toggle=7");
  eq(b7 && b7.attrs["aria-label"], "Last 7 days, show 30 days and today", "T5 7 d aria-label");
  eq(listOf(h7) && listOf(h7).style.gap, "4px", "T5 7 d gap stays 4px");
  eq(kids(h7).filter((c) => c.attrs && (c.attrs["data-avg-line"] || c.attrs["data-window-line"] || c.attrs["data-window-sr"])).length, 0, "T5 7 d: no avg line / readout / window sr");
});

// ================= T5b error + pending =================
await group("T5b", () => {
  for (const r of [31, 7]) {
    const h = render(fn("buildDayBarModel")(null, { message: "days unavailable" }), { range: r });
    const btn = btnOf(h);
    eq(btn && btn.attrs["data-days-toggle"], String(r), `T5b ${r} d error keeps the toggle`);
    const p = kids(h).find((c) => c.tagName === "P");
    eq(p && p.textContent, "days unavailable", `T5b ${r} d error text`);
    eq(p && p.style.color, "#9ca3af", `T5b ${r} d error grey`);
    assert(!("aria-describedby" in h.attrs) && !("role" in h.attrs), `T5b ${r} d error: no describedby / role`);
  }
  const h = render(fn("buildDayBarModel")(week("2026-10-16")));
  fn("setPending")(h, 31);
  eq(h.attrs["aria-busy"], "true", "T5b pending aria-busy");
  eq(h.attrs["data-pending"], "1", "T5b pending data-pending");
  eq(listOf(h) && listOf(h).style.opacity, "0.5", "T5b pending: old bars opacity 0.5");
  eq(barsOf(h).length, 7, "T5b pending: old bars stay (no layout jump)");
  eq(textOf(btnOf(h)), "30 days + today", "T5b pending: target caption at once");
  eq(btnOf(h) && btnOf(h).attrs["data-days-toggle"], "31", "T5b pending: target pips");
  fn("renderStrip")(h, M30, { range: 31 });
  assert(!("aria-busy" in h.attrs) && !("data-pending" in h.attrs), "T5b render clears pending");
  eq(listOf(h) && listOf(h).style.opacity, undefined, "T5b new bars full opacity");
});

// ================= T6 leading nulls =================
await group("T6", () => {
  const m = fn("buildDayBarModel")(leadBody(), null, { range: 31 });
  const w = m.window || {};
  jeq([w.days, w.complete, w.missing, w.partial], [30, 14, 16, 0], "T6 window counts 30/14/16/0");
  eq(w.totalKwh, 152.3, "T6 Σ 152.3");
  assert(Math.abs((w.avgKwh || 0) - 152.3 / 14) < 1e-9, `T6 avg 10.878…: ${w.avgKwh}`);
  eq(m.windowLine, "Σ 152.3 kWh · avg 10.9 kWh/day · 14/30 full days", "T6 readout");
  assert(typeof m.windowSr === "string" && m.windowSr.endsWith("over 14 full days; 16 missing, 0 partial; today not included."), `T6 SR: ${m.windowSr}`);
  const gaps = (m.bars || []).filter((b) => b.state === "gap");
  eq(gaps.length, 16, "T6 16 gap bars");
  assert(gaps.every((b) => /· no data$/.test(b.tooltip) && !/kWh/.test(b.tooltip)), "T6 gap tooltips: no data, no kWh");
  const labels = (m.axisLabels || []).filter((a) => a.label !== "").map((a) => `${a.idx}=${a.label}`);
  jeq(labels, ["2=25", "9=2", "16=9", "23=16", "30=23"], "T6 labels");
  eq(m.ariaLabel, "Last 30 days and today, max 15.0 kWh, peaks Thu 15 Oct 14.2 kWh, Wed 14 Oct 13.4 kWh, Sat 10 Oct 12.9 kWh", "T6 group label");
  assert(typeof m.avgPct === "number" && Number.isFinite(m.avgPct) && m.avgPct >= 0 && m.avgPct <= 100, `T6 avgPct in 0–100: ${m.avgPct}`);
  log.length = 0;
  const h = render(m, { range: 31 });
  let all = ""; const colours = [];
  walk(h, (e) => { all += " " + (e.textContent || "") + " " + (e.title || "") + " " + Object.values(e.attrs || {}).join(" ") + " " + Object.values(e.style || {}).join(" "); if (e.style && e.style.background) colours.push(e.style.background); });
  assert(!/NaN|undefined|Infinity|\b0\.0 kWh/.test(all), "T6 no NaN / undefined / Infinity / 0.0 kWh");
  assert(!/#f0a8a8|#ef4444|rgb\(2[0-9]{2}, ?[0-9]{1,2}, ?[0-9]{1,2}\)/i.test(colours.join(" ")) && !/class="err"/.test(all), "T6 no error colour");
  eq(barsOf(h).filter((b) => b.attrs["data-state"] === "gap" && b.style.border === "1px dashed rgba(255, 255, 255, 0.18)").length, 16, "T6 16 faint dashed slots");
  eq(textOf(kids(h).find((c) => c.attrs && c.attrs["data-window-line"] === "1")), "Σ 152.3 kWh · avg 10.9 kWh/day · 14/30 full days", "T6 rendered readout");
  eq(log.length, 0, "T6 no innerHTML writes");
  // skeleton equals the full-data 30 d render (partial markers + DST ticks stripped)
  const skel = (e) => (e.children || []).filter((c) => !(c.attrs && (c.attrs["data-partial-marker"] || c.attrs["data-dst-tick"]))).map((c) => [c.tagName, c.attrs.role || "", c.className || "", Object.keys(c.attrs || {}).filter((k) => k.startsWith("data-") && !/^data-(day|state|partial|today|axis-label)$/.test(k)).sort().join(","), skel(c)]);
  eq(J(skel(h)), J(skel(render(M30, { range: 31 }))), "T6 DOM skeleton === full-data 30 d (no layout jump)");
});

// ================= T7 7 d unchanged + pins =================
await group("T7", () => {
  const G = JSON.parse(read("scripts/fixtures/sr-week-golden.json") || "{}");
  const DST = { "2026-10-25": 25, "2027-03-28": 23, "2026-03-29": 23 };
  const iso = (t, k) => new Date(Date.parse(t + "T12:00:00Z") - k * 86400000).toISOString().slice(0, 10);
  const wk = (end, todayFlag = true) => ({ tz: "Europe/Lisbon", days: [6, 5, 4, 3, 2, 1, 0].map((k, i) => { const d = iso(end, k); const wh = WH7[i]; return { day: d, wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null || i === 3, dst_hours: DST[d] || 24, today: todayFlag && k === 0, in_progress: todayFlag && k === 0 }; }) });
  const SC = { W1: wk("2026-10-16"), W2: wk("2026-10-27"), W3: wk("2027-03-30"), W5: wk("2026-10-16", false), W6: wk("2026-10-25") };
  const items = (h) => barsOf(h).map((b) => [b.title, ("aria-label" in b.attrs ? "ARIA-LABEL-PRESENT" : b.title), b.attrs["data-state"], b.attrs["data-day"], b.attrs["data-partial"], b.attrs["data-today"]]);
  const core = (h) => ({ group: [h.attrs.role || null, h.attrs["aria-label"] || null], lists: kids(h).filter((c) => c.attrs.role === "list").length, items: items(h).filter((it) => !/so far| h day/.test(it[0])), all: items(h).map((it) => it.slice(2)) });
  const visible = (h) => ({ caption: textOf(kids(h).find((c) => c.className === "days-caption" || c.attrs["data-caption"] === "1")) || null, max: (kids(h).find((c) => /^max /.test(c.textContent || "")) || {}).textContent || null, axis: axisOf(h) ? axisOf(h).children.map((s) => `${s.attrs["data-axis-label"]}=${s.textContent}`) : [], isoTop: kids(h).filter((c) => c.tagName === "P").map((c) => c.textContent) });
  for (const [k, b] of Object.entries(SC)) {
    const h = render(fn("buildDayBarModel")(b));
    eq(J(core(h)), J(G.core && G.core[k]), `T7 ${k} 7 d a11y core === golden`);
    eq(J(visible(h)), J(G.visible && G.visible[k]), `T7 ${k} 7 d visible === golden`);
  }
  const h4 = render(fn("buildDayBarModel")(null, { message: "days unavailable" }));
  eq(J(visible(h4)), J({ caption: "Last 7 days", max: null, axis: [], isoTop: ["days unavailable"] }), "T7 W4 7 d error shows the toggle (Q2)");
  const html = read("src/index.html");
  assert(html.includes("<title>Magneto — v1.66</title>"), "T7 html <title> v1.52");
  assert(html.includes("<h1>Magneto — v1.66</h1>"), "T7 html <h1> v1.52");
  assert(html.includes("web v1.51 · desktop v1.66)"), "T7 sub line web v1.51 · desktop v1.66");
  const conf = read("src-tauri/tauri.conf.json");
  assert(conf.includes('"title": "Magneto — v1.66"'), "T7 tauri window title v1.52");
  assert(/\.days-toggle:focus-visible/.test(html), "T7 .days-toggle focus ring");
  const pkg = JSON.parse(read("package.json") || "{}");
  const cj = JSON.parse(conf || "{}");
  eq(pkg.version, "0.16.0", "T7 package 0.16.0");
  eq(cj.version, "0.16.0", "T7 tauri.conf 0.16.0");
  assert(/(^|\n)\[package\][\s\S]*?\nversion = "0\.16\.0"/.test(read("src-tauri/Cargo.toml")), "T7 Cargo.toml 0.16.0");
  // pinned against main b13518d (no new deps, CSP + capability unchanged)
  eq(sha(J({ d: pkg.dependencies || null, dd: pkg.devDependencies || null })), "0cad88c74d3e2af0947218dc6c87116bda881e58534e09f7e25afaaecb0baf69", "T7 package.json deps unchanged");
  const cdeps = (read("src-tauri/Cargo.toml").match(/\n\[dependencies\][\s\S]*?(?=\n\[|$)/) || [""])[0];
  eq(sha(cdeps), "ccd456b6808d6a937ccaac3c13f3cf67e93021231f401c86a0c2a7c18912fce1", "T7 Cargo.toml [dependencies] unchanged");
  eq(sha(read("src-tauri/Cargo.lock")), "7bc73f2954bcc6e3beed40c63b252cdf70db052e5fd00b0086e25c02e6de1a80", "T7 Cargo.lock unchanged");
  eq(sha(J((cj.app || {}).security)), "371e6968204be1e0e34a66ab527f1a7f3c4108a69b9e3b7b52122afaf01a61e1", "T7 CSP / security unchanged");
  eq(sha(read("src-tauri/capabilities/default.json")), "c1ba4ac93812a93ff9880baa2eadb805b15d42d284a46b6435b8c62d55028141", "T7 capability unchanged");
  // storage only inside try; no raw-HTML sinks
  const srcs = fs.readdirSync(path.join(root, "src")).filter((f) => f.endsWith(".js")).map((f) => [f, strip(read("src/" + f))]);
  let hits = 0;
  for (const [f, s] of srcs) {
    for (const mm of s.matchAll(/localStorage|\.getItem\(|\.setItem\(|\.removeItem\(/g)) {
      hits++;
      const before = s.slice(Math.max(0, mm.index - 240), mm.index);
      const t = before.lastIndexOf("try {");
      assert(t >= 0 && !/catch|finally/.test(before.slice(t)), `T7 ${f}: storage access outside try at ${mm.index}`);
    }
  }
  assert(hits >= 4, `T7 storage helpers present (${hits} accesses)`);
  assert(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(strip(read("src/days.js"))), "T7 days.js: no raw-HTML sinks");
});

// ================= T3 Rust / CI pins =================
await group("T3", () => {
  const lib = read("src-tauri/src/lib.rs");
  const fnBody = (lib.match(/fn energy_days_path\(days: Option<i64>\) -> Result<&'static str, String> \{([\s\S]*?)\n\}/) || [])[1] || "";
  assert(fnBody.length > 0, "T3 fn energy_days_path(days: Option<i64>) -> Result<&'static str, String>");
  jeq([...fnBody.matchAll(/"([^"]*)"/g)].map((x) => x[1]), ["/telemetry/mystique/energy/days?days=7", "/telemetry/mystique/energy/days?days=31", "days unavailable"], "T3 allowlist literals only");
  assert(/None \| Some\(7\) =>/.test(fnBody) && /Some\(31\) =>/.test(fnBody) && /Some\(_\) => Err/.test(fnBody), "T3 allowlist arms");
  const cmd = (lib.match(/async fn fetch_mystique_energy_days\(([^)]*)\)[^{]*\{([\s\S]*?)\n\}/) || []);
  eq(cmd[1], "days: Option<i64>", "T3 command takes days: Option<i64>");
  const cb = cmd[2] || "";
  assert(cb.indexOf("energy_days_path(days)?") >= 0 && cb.indexOf("energy_days_path(days)?") < cb.indexOf("token()"), "T3 allowlist checked before token()/http()");
  assert(cb.includes('.get(format!("{base}{path}"))'), "T3 URL = base + allowlisted path");
  assert(!/format!\([^)]*days=\{/.test(lib) && !/energy\/days\?days=\{/.test(lib), "T3 days never formatted into a URL");
  const mod = (lib.match(/mod energy_days_range_tests \{([\s\S]*?)\n\}\n/) || [])[1] || "";
  eq((mod.match(/#\[(test|tokio::test[^\]]*)\]/g) || []).length, 3, "T3 mod energy_days_range_tests has 3 tests");
  jeq([...mod.matchAll(/fn (days_range_\w+)\(/g)].map((x) => x[1]), ["days_range_allowlist", "days_range_rejects", "days_range_e2e"], "T3 test names");
  assert(/127\.0\.0\.1:0/.test(mod) && /crate::env_lock\(\)/.test(mod) && /check-dummy-token/.test(mod), "T3 e2e: local fake + env lock + dummy token");
  const ci = read(".github/workflows/ci.yml");
  assert(ci.includes("node scripts/check-days-range.mjs"), "T3 ci runs check-days-range.mjs");
  assert(/cargo test --locked days_range 2>&1\)[\s\S]{0,120}grep -q '3 passed'/.test(ci), "T3 ci days_range step greps 3 passed");
  assert(ci.includes("test result: ok. 100 passed; 0 failed"), "T3 ci unfiltered pin 70 (v1.52)");
});

// ================= T2 wiring (REAL main.js) =================
const deferred = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
async function boot(store, daysImpl) {
  const daysCalls = [];
  const h = await loadRealMain(root, {
    localStorage: store,
    invoke: (cmd, args) => {
      if (cmd !== "fetch_mystique_energy_days") return Promise.reject(new Error("not stubbed"));
      daysCalls.push(args);
      return daysImpl(args, daysCalls.length);
    },
  });
  await h.boot();
  await h.flush();
  return { h, daysCalls, host: h.els["energy-days"] };
}
const ok7 = () => Promise.resolve(week("2026-10-23"));
const okFor = (args) => Promise.resolve(args && args.days === 31 ? leadBody() : week("2026-10-23"));
const click = async (b) => { const btn = btnOf(b.host); if (typeof b.host.dispatch === "function" && btn) await b.host.dispatch("click", { target: btn }); else assert(false, "T2 no toggle / click handler to dispatch"); await b.h.flush(); };
await group("T2", async () => {
  // no key → exactly one no-arg call
  const a = await boot(memStore(), okFor);
  eq(a.daysCalls.length, 1, "T2 boot (no key): one days call");
  eq(a.daysCalls[0], undefined, "T2 boot (no key): invoke has no args");
  eq(barsOf(a.host).length, 7, "T2 boot (no key): 7 bars");
  // "31" stored → {days:31}
  const b = await boot(memStore({ "magneto.desktop.daysRange": "31" }), okFor);
  jeq(b.daysCalls, [{ days: 31 }], "T2 boot (\"31\"): invoke {days:31}");
  eq(barsOf(b.host).length, 31, "T2 boot (\"31\"): 31 bars");
  eq(btnOf(b.host) && btnOf(b.host).attrs["data-days-toggle"], "31", "T2 boot (\"31\"): caption 30 d");
  // junk / throwing storage → 7, no args
  const c = await boot(memStore({ "magneto.desktop.daysRange": "30" }), okFor);
  eq(c.daysCalls[0], undefined, "T2 junk key → 7 d, no args");
  const d0 = await boot(throwing, okFor);
  eq(d0.daysCalls[0], undefined, "T2 throwing storage → 7 d, no args");
  // toggle with pending cue, resolve
  let pend = null;
  let hold = false;
  const st = memStore();
  const t = await boot(st, (args) => (hold ? (pend = deferred()).p : okFor(args)));
  const timers300 = () => (typeof t.h.timers === "function" ? t.h.timers() : []).filter((ms) => ms === 300000).length;
  const n300 = timers300();
  hold = true;
  await click(t);
  eq(st.getItem("magneto.desktop.daysRange"), "31", "T2 toggle stores \"31\"");
  jeq(t.daysCalls[1], { days: 31 }, "T2 toggle invokes {days:31}");
  eq(t.host.attrs["aria-busy"], "true", "T2 in flight: aria-busy");
  eq(t.host.attrs["data-pending"], "1", "T2 in flight: data-pending");
  eq(btnOf(t.host) && textOf(btnOf(t.host)), "30 days + today", "T2 in flight: target caption");
  eq(listOf(t.host) && listOf(t.host).style.opacity, "0.5", "T2 in flight: old bars dimmed");
  hold = false;
  if (pend) pend.res(leadBody());
  await t.h.flush();
  assert(!("aria-busy" in t.host.attrs) && !("data-pending" in t.host.attrs), "T2 resolve clears aria-busy / data-pending");
  eq(barsOf(t.host).length, 31, "T2 resolve: 31 bars");
  eq(timers300(), n300, "T2 toggle keeps one days chain (no second 300 000 ms timer)");
  const before = t.daysCalls.length;
  await t.h.advance(300000);
  eq(t.daysCalls.length - before, 1, "T2 next 300 s tick: exactly one days call");
  jeq(t.daysCalls[t.daysCalls.length - 1], { days: 31 }, "T2 tick keeps 30 d");
  // back to 7 → key removed, no args; reject → cleared, toggle + grey line
  hold = true;
  await click(t);
  eq(st.m.has("magneto.desktop.daysRange"), false, "T2 back to 7 removes the key");
  eq(t.daysCalls[t.daysCalls.length - 1], undefined, "T2 back to 7: no args");
  eq(t.host.attrs["aria-busy"], "true", "T2 back: aria-busy while in flight");
  hold = false;
  if (pend) pend.rej(new Error("down"));
  await t.h.flush();
  assert(!("aria-busy" in t.host.attrs) && !("data-pending" in t.host.attrs), "T2 reject clears aria-busy / data-pending");
  eq(btnOf(t.host) && btnOf(t.host).attrs["data-days-toggle"], "7", "T2 reject: 7 d toggle stays");
  eq((kids(t.host).find((x) => x.tagName === "P") || {}).textContent, "days unavailable", "T2 reject: grey days unavailable");
  // stale: click → 31 (slow), click → 7 (fast); the late 31 response is dropped
  const ds = [];
  const s = await boot(memStore(), (args, i) => (i === 1 ? ok7() : (ds[i] = deferred()).p));
  await click(s); await click(s);
  if (ds[3]) ds[3].res(week("2026-10-23"));
  await s.h.flush();
  if (ds[2]) ds[2].res(leadBody());
  await s.h.flush();
  eq(barsOf(s.host).length, 7, "T2 stale 30 d response dropped");
  eq(btnOf(s.host) && btnOf(s.host).attrs["data-days-toggle"], "7", "T2 stale: caption stays 7 d");
  // source: the only days value is 31
  const main = strip(read("src/main.js"));
  jeq([...main.matchAll(/\bdays:\s*([^\s,})]+)/g)].map((x) => x[1]), ["31", "31"], "T2 main.js: days values are only 31 (days strip and energy cost)");
  eq((main.match(/invoke\("fetch_mystique_energy_days"\)/g) || []).length, 1, "T2 main.js: the 7 d call stays no-arg");
});

if (fails.length) {
  for (const f of fails) console.error("FAIL", f);
  console.error(`check-days-range: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`check-days-range: ${n} asserts OK`);
