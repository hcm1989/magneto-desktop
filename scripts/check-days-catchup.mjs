#!/usr/bin/env node
/**
 * CI: v1.42 desktop days strip catch-up with web v1.41 (paper /workspace/desktop-v142-catchup/paper.md, Q1–Q3 defaults).
 * F focus kept (the toggle node is reused, no focus() call) · L first-load toggle + "…" · P pending dim multiplies
 * (max label too) · J one host top margin · A/N/S guards (30 d peaks, 7 d strings, no mutation, no deps) · V titles · C CI.
 * 18 named asserts; REAL src/days.js on a fake DOM and REAL main.js via main-harness.mjs. Never crashes: on main
 * bbd5fc5 it exits 1 and names the missing behaviour. No deps.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeEl, loadRealMain } from "./main-harness.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
const J = (x) => JSON.stringify(x);
const results = [];
/** One named assert: fn returns [] (pass) or a list of reasons; a throw is a FAIL with the message. */
async function check(name, fn) {
  let why;
  try { why = (await fn()) || []; } catch (e) { why = [`crashed: ${e && e.message ? e.message : e}`]; }
  results.push({ name, ok: why.length === 0, why });
}
const want = (why, a, b, msg) => { if (J(a) !== J(b)) why.push(`${msg}: got ${J(a)} want ${J(b)}`); };
const need = (why, c, msg) => { if (!c) why.push(msg); };

// ---- REAL days.js on a fake DOM ----
const log = [];
const ctx = { console, Intl, Date, Math, Number, String, Array, Object, JSON, isFinite, parseInt, parseFloat, document: { createElement: (t) => makeEl(t, log) } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(read("src/days.js"), ctx, { filename: "days.js" });
const B = ctx.DaysBars || {};

// ---- fixtures (same shapes as check-days-range.mjs) ----
const addDays = (d, k) => new Date(Date.parse(d + "T12:00:00Z") + k * 86400000).toISOString().slice(0, 10);
const row = (day, wh, extra = {}) => ({ day, day_start: day + "T00:00:00+01:00", wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null, dst_hours: 24, today: false, in_progress: false, ...extra });
const fullBody = () => ({ tz: "Europe/Lisbon", as_of: "2026-10-27T15:00:00+00:00", days_requested: 31, days: Array.from({ length: 31 }, (_, i) => {
  const day = addDays("2026-09-27", i);
  if (i === 30) return row(day, 16500, { partial: true, today: true, in_progress: true });
  if (i === 5 || i === 20) return row(day, null);
  if (i === 12) return row(day, 15200, { partial: true });
  return row(day, 6000 + ((i * 733) % 7000), { dst_hours: day === "2026-10-25" ? 25 : 24 });
}) });
const LEAD_KWH = [10.4, 12.9, 8.7, 9.1, 10.6, 13.4, 14.2, 9.9, 8.8, 10.1, 11.7, 12.3, 9.4, 10.8];
const leadBody = () => ({ tz: "Europe/Lisbon", as_of: "2026-10-23T15:00:00+01:00", days_requested: 31, days: Array.from({ length: 31 }, (_, i) => {
  const day = addDays("2026-09-23", i);
  if (i < 16) return row(day, null);
  if (i === 30) return row(day, 3100, { partial: true, today: true, in_progress: true });
  return row(day, Math.round(LEAD_KWH[i - 16] * 1000), { partial: false });
}) });
const WH7 = [8400, null, 12400, 9100, 10350, 7600, 3200];
const DST = { "2026-10-25": 25, "2027-03-28": 23, "2026-03-29": 23 };
const week = (end, todayFlag = true) => ({ tz: "Europe/Lisbon", days: [6, 5, 4, 3, 2, 1, 0].map((k, i) => { const d = addDays(end, -k); const wh = WH7[i]; return { day: d, wh, kwh: wh == null ? null : Math.round(wh / 100) / 10, partial: wh == null || i === 3, dst_hours: DST[d] || 24, today: todayFlag && k === 0, in_progress: todayFlag && k === 0 }; }) });
const SC = { W1: week("2026-10-16"), W2: week("2026-10-27"), W3: week("2027-03-30"), W5: week("2026-10-16", false), W6: week("2026-10-25") };

const model = (body, opts) => B.buildDayBarModel(body, null, opts);
const errModel = () => B.buildDayBarModel(null, { message: "days unavailable" });
const kids = (h) => h.children || [];
const listOf = (h) => kids(h).find((c) => c.attrs && c.attrs.role === "list");
const barsOf = (h) => (listOf(h) ? listOf(h).children : []);
const btnOf = (h) => kids(h).find((c) => c.attrs && c.attrs["data-days-toggle"] != null);
const errOf = (h) => kids(h).find((c) => c.className === "days-err");
const maxOf = (h) => kids(h).find((c) => c.className === "days-max");
const avgOf = (h) => kids(h).find((c) => c.attrs && c.attrs["data-avg-line"] === "1");
const textOf = (e) => (e ? (e.children && e.children.length ? e.children.map(textOf).join("") : e.textContent || "") : "");
const sortObj = (o) => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const ser = (e) => [e.tagName, e.className || "", sortObj(e.attrs), sortObj(e.style), e.title || "", e.children && e.children.length ? "" : e.textContent || "", (e.children || []).map(ser)];
/** host attrs + children (host style is J's job) */
const serHost = (h) => J([sortObj(h.attrs), kids(h).map(ser)]);
const host = () => makeEl("div", log);
const render = (h, m, opts) => { B.renderStrip(h, m, opts); return h; };
const fresh = (m, opts) => render(host(), m, opts);
const S = (name, m, opts) => ({ name, m, opts });
const STATES = () => [
  ...Object.entries(SC).map(([k, b]) => S(`7 d ${k}`, model(b))),
  S("30 d T4", model(fullBody(), { range: 31 }), { range: 31 }),
  S("30 d lead-16", model(leadBody(), { range: 31 }), { range: 31 }),
  S("error 7", errModel(), { range: 7 }),
  S("error 31", errModel(), { range: 31 }),
];

// ================= F: focus kept (node reuse) =================
await check("F1 ok 7 d → ok 30 d on the same host keeps the same button node", () => {
  const why = [];
  const h = fresh(model(SC.W1));
  const b0 = btnOf(h);
  render(h, model(fullBody(), { range: 31 }), { range: 31 });
  need(why, b0 && btnOf(h) === b0, "button node replaced (focus would drop to the page)");
  need(why, kids(h)[0] === b0, "kept button is not the first child");
  want(why, b0 && b0.attrs["data-days-toggle"], "31", "kept button refilled");
  return why;
});
await check("F2 node kept through 30 d → error, error → 7 d, pending → data, loading → data", () => {
  const why = [];
  const h = fresh(model(fullBody(), { range: 31 }), { range: 31 });
  const b0 = btnOf(h);
  const steps = [
    ["30 d → error 31", () => render(h, errModel(), { range: 31 })],
    ["error → 7 d", () => render(h, model(SC.W2))],
    ["pending → 30 d", () => { B.setPending(h, 31); render(h, model(leadBody(), { range: 31 }), { range: 31 }); }],
    ["30 d → loading 7", () => render(h, null, { range: 7, loading: true })],
    ["loading → 7 d", () => render(h, model(SC.W1))],
  ];
  for (const [name, f] of steps) { f(); need(why, btnOf(h) === b0 && kids(h)[0] === b0, `${name}: button node replaced`); }
  return why;
});
await check("F3 the kept button equals a fresh render's button (7 / 31)", () => {
  const why = [];
  for (const [m, o] of [[model(SC.W1)], [model(fullBody(), { range: 31 }), { range: 31 }]]) {
    const h = fresh(errModel(), { range: o ? 7 : 31 });
    render(h, m, o);
    want(why, J(ser(btnOf(h) || {})), J(ser(btnOf(fresh(m, o)) || {})), `kept button ${o ? 31 : 7}`);
  }
  return why;
});
await check("F4 reused-host render === fresh-host render (7 d W1–W6, 30 d T4 + lead-16, error 7 / 31)", () => {
  const why = [];
  const prevs = STATES();
  for (const s of STATES()) {
    for (const p of prevs) {
      const h = fresh(p.m, p.opts);
      render(h, s.m, s.opts);
      if (serHost(h) !== serHost(fresh(s.m, s.opts))) why.push(`${p.name} → ${s.name}: DOM differs from a fresh render`);
    }
  }
  return why;
});

// ================= REAL main.js =================
const deferred = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const memStore = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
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
const okFor = (args) => Promise.resolve(args && args.days === 31 ? leadBody() : week("2026-10-23"));
const clickOn = async (b, node) => { if (!node) throw new Error("no toggle to click"); await b.host.dispatch("click", { target: node }); await b.h.flush(); };

await check("K1 real main.js: the clicked toggle is still in the host after 30 d lands; a 2nd click on it → 7 d", async () => {
  const why = [];
  const t = await boot(memStore(), okFor);
  const b0 = btnOf(t.host);
  await clickOn(t, b0);
  want(why, t.daysCalls[1], { days: 31 }, "1st click invokes {days:31}");
  want(why, barsOf(t.host).length, 31, "30 d landed");
  need(why, kids(t.host).includes(b0), "the focused (clicked) node left the host");
  await clickOn(t, b0);
  want(why, t.daysCalls.length, 3, "2nd click on the same node invokes");
  want(why, t.daysCalls[2], undefined, "2nd click is the no-arg 7 d call");
  want(why, barsOf(t.host).length, 7, "back to 7 bars");
  return why;
});
await check("L1 first load (held, no key): toggle 7 + grey \"…\"; no role / aria-label / aria-busy", async () => {
  const why = [];
  const t = await boot(memStore(), () => deferred().p);
  want(why, btnOf(t.host) && btnOf(t.host).attrs["data-days-toggle"], "7", "toggle");
  const p = errOf(t.host);
  want(why, p && p.textContent, "\u2026", "loading text");
  want(why, p && p.attrs["data-loading"], "1", "data-loading");
  want(why, p && p.style.color, "#9ca3af", "grey");
  for (const k of ["role", "aria-label", "aria-busy", "aria-describedby"]) need(why, !(k in t.host.attrs), `host has ${k}`);
  return why;
});
await check("L2 first load with \"31\" stored: toggle 31 + \"…\", exactly one {days:31} call", async () => {
  const why = [];
  const t = await boot(memStore({ "magneto.desktop.daysRange": "31" }), () => deferred().p);
  want(why, btnOf(t.host) && btnOf(t.host).attrs["data-days-toggle"], "31", "toggle");
  want(why, errOf(t.host) && errOf(t.host).textContent, "\u2026", "loading text");
  want(why, t.daysCalls, [{ days: 31 }], "invokes");
  return why;
});
await check("L3 click during first load: busy, toggle 31, \"…\" at 0.275; then 31 bars on the boot's button", async () => {
  const why = [];
  const ds = [];
  const t = await boot(memStore(), (args, i) => (ds[i] = deferred()).p);
  const b0 = btnOf(t.host);
  await clickOn(t, b0);
  want(why, t.host.attrs["aria-busy"], "true", "aria-busy");
  want(why, btnOf(t.host) && btnOf(t.host).attrs["data-days-toggle"], "31", "toggle target");
  want(why, errOf(t.host) && errOf(t.host).style.opacity, "0.275", "\"…\" dimmed");
  if (ds[2]) ds[2].res(leadBody());
  await t.h.flush();
  if (ds[1]) ds[1].res(week("2026-10-23")); // stale boot response: dropped by the apply gate
  await t.h.flush();
  want(why, barsOf(t.host).length, 31, "31 bars");
  need(why, btnOf(t.host) === b0, "button node replaced");
  need(why, !("aria-busy" in t.host.attrs), "aria-busy cleared");
  return why;
});

// ================= P / J =================
await check("P1 pending multiplies: list 0.5, avg 0.5, max 0.25; error line 0.275", () => {
  const why = [];
  const h = fresh(model(fullBody(), { range: 31 }), { range: 31 });
  B.setPending(h, 7);
  B.setPending(h, 31); // a 2nd click while pending must not dim twice
  want(why, h.attrs["aria-busy"], "true", "aria-busy");
  want(why, listOf(h) && listOf(h).style.opacity, "0.5", "list");
  want(why, avgOf(h) && avgOf(h).style.opacity, "0.5", "avg line");
  want(why, maxOf(h) && maxOf(h).style.opacity, "0.25", "max label");
  const e = fresh(errModel(), { range: 7 });
  B.setPending(e, 31);
  want(why, errOf(e) && errOf(e).style.opacity, "0.275", "error line");
  want(why, btnOf(e) && btnOf(e).style.opacity, undefined, "toggle never dimmed");
  return why;
});
await check("P2 after the data lands nothing keeps a pending opacity", () => {
  const why = [];
  const h = fresh(model(fullBody(), { range: 31 }), { range: 31 });
  B.setPending(h, 31);
  render(h, model(fullBody(), { range: 31 }), { range: 31 });
  want(why, maxOf(h) && maxOf(h).style.opacity, "0.5", "max");
  want(why, listOf(h) && listOf(h).style.opacity, undefined, "list");
  want(why, avgOf(h) && avgOf(h).style.opacity, undefined, "avg");
  const e = fresh(errModel(), { range: 7 });
  B.setPending(e, 31);
  render(e, errModel(), { range: 31 });
  want(why, errOf(e) && errOf(e).style.opacity, "0.55", "error line");
  for (const x of [h, e]) for (const k of ["aria-busy", "data-pending"]) need(why, !(k in x.attrs), `${k} left`);
  return why;
});
await check("J1 host margin-top 10px in loading, error 7 / 31 and data 7 / 31 (fresh host)", () => {
  const why = [];
  for (const [name, m, o] of [["loading", null, { range: 7, loading: true }], ["error 7", errModel(), { range: 7 }], ["error 31", errModel(), { range: 31 }], ["data 7", model(SC.W1)], ["data 31", model(fullBody(), { range: 31 }), { range: 31 }]]) {
    const h = fresh(m, o);
    want(why, h.style.marginTop, "10px", name);
    want(why, h.style.position, "relative", `${name} position`);
  }
  return why;
});

// ================= A / N guards =================
await check("A1 30 d peaks: 3 completed full days, never today / partial", () => {
  const why = [];
  const m = model(fullBody(), { range: 31 });
  want(why, m.ariaLabel, "Last 30 days and today, max 17.5 kWh, peaks Fri 16 Oct 12.9 kWh, Tue 6 Oct 12.6 kWh, Sun 25 Oct 12.5 kWh", "aria-label");
  want(why, m.textAltSr, "Top days: Fri 16 Oct 12.9 kWh; Tue 6 Oct 12.6 kWh; Sun 25 Oct 12.5 kWh.", "sr text");
  want(why, m.textAlt, "Top days: 2026-10-16 12.9 kWh; 2026-10-06 12.6 kWh; 2026-10-25 12.5 kWh.", "ISO text");
  const h = fresh(m, { range: 31 });
  want(why, h.attrs["aria-label"], m.ariaLabel, "rendered group label");
  want(why, h.attrs.role, "group", "role");
  return why;
});
await check("A2 30 d with only today + partial days: no peaks, \"No daily energy yet.\"", () => {
  const why = [];
  const body = { tz: "Europe/Lisbon", days: Array.from({ length: 31 }, (_, i) => {
    const day = addDays("2026-09-23", i);
    if (i === 30) return row(day, 5000, { partial: true, today: true, in_progress: true });
    return i % 2 ? row(day, 4000 + i * 100, { partial: true }) : row(day, null);
  }) };
  const m = model(body, { range: 31 });
  need(why, !/peaks/.test(m.ariaLabel || ""), `aria-label has peaks: ${m.ariaLabel}`);
  want(why, m.textAlt, "No daily energy yet.", "ISO text");
  want(why, m.textAltSr, "No daily energy yet.", "sr text");
  return why;
});
await check("A3 7 d strings unchanged (T4 last 7 + sr-week golden W1–W6)", () => {
  const why = [];
  const b = fullBody(); b.days = b.days.slice(-7);
  const m = model(b);
  want(why, m.ariaLabel, "Last 7 days, max 17.5 kWh, peaks Tue 16.5 kWh, Sun 12.5 kWh, Sat 11.8 kWh", "7 d aria-label");
  want(why, m.textAltSr, "Top days: Tue 27 Oct 16.5 kWh; Sun 25 Oct 12.5 kWh; Sat 24 Oct 11.8 kWh.", "7 d sr text");
  const G = JSON.parse(read("scripts/fixtures/sr-week-golden.json") || "{}");
  const items = (h) => barsOf(h).map((x) => [x.title, ("aria-label" in x.attrs ? "ARIA-LABEL-PRESENT" : x.title), x.attrs["data-state"], x.attrs["data-day"], x.attrs["data-partial"], x.attrs["data-today"]]);
  const core = (h) => ({ group: [h.attrs.role || null, h.attrs["aria-label"] || null], lists: kids(h).filter((c) => c.attrs.role === "list").length, items: items(h).filter((it) => !/so far| h day/.test(it[0])), all: items(h).map((it) => it.slice(2)) });
  const visible = (h) => ({ caption: textOf(kids(h).find((c) => c.className === "days-caption" || c.attrs["data-caption"] === "1")) || null, max: (kids(h).find((c) => /^max /.test(c.textContent || "")) || {}).textContent || null, axis: (kids(h).find((c) => c.className === "days-axis") || { children: [] }).children.map((s) => `${s.attrs["data-axis-label"]}=${s.textContent}`), isoTop: kids(h).filter((c) => c.tagName === "P").map((c) => c.textContent) });
  for (const [k, body] of Object.entries(SC)) {
    for (const [how, h] of [["fresh", fresh(model(body))], ["reused", render(fresh(model(fullBody(), { range: 31 }), { range: 31 }), model(body))]]) {
      want(why, J(core(h)), J(G.core && G.core[k]), `${k} ${how} core === golden`);
      want(why, J(visible(h)), J(G.visible && G.visible[k]), `${k} ${how} visible === golden`);
    }
  }
  return why;
});
await check("N4 withWindow never writes its input (new bar objects)", () => {
  const why = [];
  const base = B.buildDayBarModel(fullBody());
  const before = J(base);
  const out = B.withWindow(base);
  want(why, J(base), before, "input model unchanged");
  need(why, out && out.bars && out.bars.length === base.bars.length && out.bars.every((b, i) => b !== base.bars[i]), "bars are new objects");
  return why;
});

// ================= V / C / S pins =================
await check("V1 titles v1.48 (title, h1, sub line, window); versions 0.15.0", () => {
  const why = [];
  const html = read("src/index.html");
  const conf = read("src-tauri/tauri.conf.json");
  need(why, html.includes("<title>Magneto — v1.48</title>"), "<title>");
  need(why, html.includes("<h1>Magneto — v1.48</h1>"), "<h1>");
  need(why, html.includes("web v1.45 · desktop v1.48)"), "sub line web v1.45 · desktop v1.48");
  need(why, conf.includes('"title": "Magneto — v1.48"'), "window title");
  need(why, !/v1\.40/.test(html + conf), "v1.40 left in index.html / tauri.conf.json");
  want(why, JSON.parse(read("package.json") || "{}").version, "0.15.0", "package.json");
  want(why, JSON.parse(conf || "{}").version, "0.15.0", "tauri.conf.json");
  need(why, /(^|\n)\[package\][\s\S]*?\nversion = "0\.15\.0"/.test(read("src-tauri/Cargo.toml")), "Cargo.toml 0.15.0");
  need(why, /<div id="energy-days"><\/div>/.test(html), "html host stays empty (first load is rendered in JS)");
  return why;
});
await check("C1 CI runs check-days-catchup.mjs; cargo days_range 3 passed + unfiltered 62 kept (v1.48: +5 friendly_err_tests)", () => {
  const why = [];
  const ci = read(".github/workflows/ci.yml");
  need(why, ci.includes("node scripts/check-days-catchup.mjs"), "ci.yml does not run check-days-catchup.mjs");
  need(why, ci.includes("node scripts/check-days-range.mjs"), "check-days-range.mjs dropped");
  need(why, /cargo test --locked days_range 2>&1\)[\s\S]{0,120}grep -q '3 passed'/.test(ci), "days_range 3 passed step");
  need(why, ci.includes("test result: ok. 62 passed; 0 failed"), "unfiltered 62 pin (v1.48)");
  return why;
});
await check("S1 no new deps / lockfile / CSP / capability; days.js no raw HTML, listeners or timers", () => {
  const why = [];
  const pkg = JSON.parse(read("package.json") || "{}");
  const cj = JSON.parse(read("src-tauri/tauri.conf.json") || "{}");
  want(why, sha(J({ d: pkg.dependencies || null, dd: pkg.devDependencies || null })), "0cad88c74d3e2af0947218dc6c87116bda881e58534e09f7e25afaaecb0baf69", "package.json deps");
  const cdeps = (read("src-tauri/Cargo.toml").match(/\n\[dependencies\][\s\S]*?(?=\n\[|$)/) || [""])[0];
  want(why, sha(cdeps), "ccd456b6808d6a937ccaac3c13f3cf67e93021231f401c86a0c2a7c18912fce1", "Cargo.toml [dependencies]");
  want(why, sha(read("src-tauri/Cargo.lock")), "5003625f9bc1882a0e597fd91b3ca65b09ca43ce2c21be23d66b12b5c29bd2b4", "Cargo.lock");
  want(why, sha(J((cj.app || {}).security)), "371e6968204be1e0e34a66ab527f1a7f3c4108a69b9e3b7b52122afaf01a61e1", "CSP / security");
  want(why, sha(read("src-tauri/capabilities/default.json")), "c1ba4ac93812a93ff9880baa2eadb805b15d42d284a46b6435b8c62d55028141", "capability");
  const d = strip(read("src/days.js"));
  need(why, !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(d), "days.js raw-HTML sink");
  need(why, !/addEventListener|setTimeout|setInterval|\.focus\(/.test(d), "days.js adds a listener / timer / focus() call");
  want(why, (strip(read("src/main.js")).match(/\.focus\(/g) || []).length, 1, "main.js focus() calls (the one pre-v1.42 call only; Q3 = no focus())");
  return why;
});

const fails = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}`);
  for (const w of r.why.slice(0, 6)) console.log(`       - ${w}`);
  if (r.why.length > 6) console.log(`       - … ${r.why.length - 6} more`);
}
if (fails.length) {
  console.error(`check-days-catchup: ${fails.length} of ${results.length} asserts FAILED`);
  process.exit(1);
}
console.log(`check-days-catchup: ${results.length} asserts OK`);
