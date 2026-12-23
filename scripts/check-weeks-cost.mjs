#!/usr/bin/env node
/**
 * CI (v1.100): desktop weekly EUR cost card, a port of magneto-web v1.99
 * (lib/weeks-cost.mjs at 6d36a3ee) with the desktop deltas in the v1.100 paper.
 * Rows WKC1-WKC16. Plain and TZ=America/Los_Angeles end "15/15 PASS, WKC16 SKIP".
 * --post-build ends "16/16 PASS". --only=WKCn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs WKC10, WKC11, WKC12 only.
 * Built-ins only. Loopback only. No token is printed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const FAIL_ON_MAIN = ARGV.includes("--fail-on-main");
const FAIL_ON_MAIN_ROWS = ["WKC10", "WKC11", "WKC12"];
const DUMMY = "dummy-v1100-not-a-token";
const RUST_TOKEN = "t-weeks-cost";
const LAN = ["192", "168", "68", "109"].join(".");
const WEB = "6d36a3ee";
const API = "36928ed4";
const ROWS = ["WKC1", "WKC2", "WKC3", "WKC4", "WKC5", "WKC6", "WKC7", "WKC8", "WKC9", "WKC10", "WKC11", "WKC12", "WKC13", "WKC14", "WKC15", "WKC16"];
const FIXTURES = ["ok-8", "ok-13", "young-26", "young-57", "full-57", "dst-mar-167h", "dst-oct-169h", "w53-year-edge",
  "partial-late-monday", "pending-monday", "decreased", "stale", "vacuous-all-unknown", "zero-kwh"];
const CLOCK = { mono: 1000, wall: Date.UTC(2026, 11, 9, 12, 0, 0) };
const EM = "\u2014";
const NB = "\u00a0";
const SEP = " \u00b7 ";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const J = (v) => JSON.stringify(v);
const clone = (v) => JSON.parse(J(v));
const want = (got, exp, what) => { if (J(got) !== J(exp)) throw new Error(what + ": got " + J(got) + " want " + J(exp)); };
const ok = (c, what) => { if (!c) throw new Error(what || "assertion"); };

function tree(root) {
  const rd = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " absent");
    return fs.readFileSync(p, "utf8");
  };
  const fix = (n) => JSON.parse(rd("scripts/fixtures/weeks-cost-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
  return { root, rd, fix };
}

function match(n, sel) {
  if (sel.startsWith("#")) return n.attrs && n.attrs.id === sel.slice(1) || n.id === sel.slice(1);
  if (sel.startsWith(".")) return (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ");
  if (sel.startsWith("[")) {
    const key = sel.slice(1, -1);
    return n.getAttribute(key) != null;
  }
  return n.tag === sel;
}
function el(tag) {
  const node = {
    tag, id: "", children: [], attrs: {}, style: {}, className: "", textContent: "", parent: null, hidden: false, open: false,
    ownerDocument: null,
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    replaceChildren(...nodes) {
      this.children = nodes;
      for (const c of nodes) c.parent = this;
    },
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        if (n !== node && match(n, sel)) out.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(node);
      return out;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(node, "innerHTML", { set() { throw new Error("innerHTML"); }, get() { return ""; } });
  return node;
}

const models = new Map();
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const c = {
    console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, TypeError, RangeError, Promise, Map,
    performance: { now: () => 0 }, globalThis: null,
  };
  c.globalThis = c;
  c.window = c;
  c.document = {
    hidden: false, readyState: "complete", activeElement: null,
    createElement: (tag) => { const n = el(tag); n.ownerDocument = c.document; return n; },
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  c.navigator = { onLine: true };
  c.addEventListener = () => {};
  c.removeEventListener = () => {};
  vm.createContext(c);
  vm.runInContext(T.rd("src/weeks-cost.js"), c, { filename: "weeks-cost.js" });
  if (!c.WeeksCost) throw new Error("window.WeeksCost absent");
  models.set(T.root, c.WeeksCost);
  return c.WeeksCost;
}

function viewOf(m, body) {
  const v = m.normalizeWeeksCost(body, body.weeks_requested);
  ok(v.ok === true, "accepted: " + (v.error || ""));
  return v.view;
}
function show(m, body, extra) {
  const state = m.stepWeeksCost(null, { ok: true, body }, CLOCK, body.weeks_requested);
  return { state, card: m.buildWeeksCostCard(state, CLOCK.mono, extra) };
}
function eur(v) {
  const c = Math.round(v * 100);
  let ip = String(Math.floor(c / 100));
  if (ip.length >= 5) {
    let out = "";
    while (ip.length > 3) { out = NB + ip.slice(-3) + out; ip = ip.slice(0, -3); }
    ip = ip + out;
  }
  return ip + "," + String(c % 100).padStart(2, "0") + NB + "\u20ac";
}
function countIn(buf, needle) {
  let n = 0;
  for (const enc of ["latin1", "utf16le"]) {
    const nb = Buffer.from(needle, enc);
    let i = 0;
    while ((i = buf.indexOf(nb, i)) >= 0) { n += 1; i += nb.length; }
  }
  return n;
}

function rowWKC1(T) {
  const m = model(T);
  want(m.TITLE, "Energy cost by week \u00b7 read-only", "title");
  want(J(m.WEEK_CHOICES), "[8,13,26,57]", "choices");
  want(m.WEEKS_DEFAULT, 8, "default");
  want(m.POLL_MS, 300000, "poll");
  want(m.KEEP_FAILS, 2, "keep");
  want(m.STALE_MS, 900000, "stale");
  ok(m.E_OLD_API.includes("0.124.0"), "old-API text names 0.124.0");
  want(m.PENDING_NOTE, "pending \u00b7 waiting for Monday reading", "pending label");
  want(m.VACUOUS_NOTE, "no priced week yet \u00b7 waiting for Monday snapshots", "vacuous");
  want(m.fmtEur(null), EM, "fmtEur(null) is a dash");
  ok(m.fmtEur(null) !== "0,00" + NB + "\u20ac", "fmtEur(null) is never 0,00");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(b.weeks.length, b.weeks_requested, n + " row count");
    const r = m.normalizeWeeksCost(b, b.weeks_requested);
    ok(r.ok === true, n + " accepted: " + (r.error || ""));
    ok(!("snap_start" in b.weeks[0]) && !("snap_end" in b.weeks[0]), n + " no snap keys");
    want(Object.keys(b.totals).sort().join(","), ["energy_eur", "kwh", "power_eur", "total_eur", "weeks_in_progress", "weeks_ok", "weeks_partial", "weeks_pending", "weeks_priced", "weeks_unknown", "weeks_unpriced"].sort().join(","), n + " totals keys");
  }
  const worked = T.fix("ok-8");
  want(worked.totals.kwh, 64.2, "worked kwh");
  want(worked.totals.energy_eur, 10.52, "worked energy");
  want(worked.totals.power_eur, 14.43, "worked power");
  want(worked.totals.total_eur, 24.95, "worked total");
}

function rowWKC2(T) {
  const m = model(T);
  want(m.isoWeekLabel("2026-10-19"), "2026-W43", "W43");
  want(m.isoWeekLabel("2026-12-28"), "2026-W53", "W53");
  const v = viewOf(m, T.fix("ok-8"));
  want(v.rows.map((r) => r.week).join(","), "2026-W43,2026-W44,2026-W45,2026-W46,2026-W47,2026-W48,2026-W49,2026-W50", "contiguous");
  for (const r of v.rows) want(m.isoWeekLabel(r.startDay), r.week, "label vs start " + r.week);
  const w53 = viewOf(m, T.fix("w53-year-edge"));
  ok(w53.rows.some((r) => r.week === "2026-W53"), "W53 present");
}

function rowWKC3(T) {
  const m = model(T);
  const b = T.fix("ok-8");
  const { card } = show(m, b);
  want(card.stateKey, "ok", "ok state");
  want(card.recent.length, 3, "newest 3 visible");
  want(card.recent[0].key, "2026-W50", "newest first");
  ok(card.total === "8 of 8 weeks priced" + SEP + "64.2 kWh" + SEP + eur(24.95) + " (" + eur(10.52) + " energy + " + eur(14.43) + " power)", "totals line: " + card.total);
  want(card.older.find((r) => r.key === "2026-W49").value, "3,47" + NB + "\u20ac", "3,47 €");
  want(card.older.find((r) => r.key === "2026-W50").value, "1,00" + NB + "\u20ac", "1,00 €");
  ok(card.older.find((r) => r.key === "2026-W49").note.startsWith("9.1 kWh"), "kwh dot");
  ok(card.footer === "as of 12:00 (Lisbon)", "as of Lisbon: " + card.footer);
  const p = show(m, T.fix("pending-monday")).card;
  ok(p.older.some((r) => r.status === "pending" && r.value === EM && r.note === m.PENDING_NOTE), "pending dash + Monday label");
  ok(!p.older.some((r) => r.status === "pending" && /0[,.]00/.test(r.value)), "pending never 0,00");
  const vac = show(m, T.fix("vacuous-all-unknown")).card;
  const monday = vac.older.find((r) => r.status === "in_progress");
  ok(monday && monday.value === EM, "Monday dash");
  const keptState = m.stepWeeksCost(m.stepWeeksCost(null, { ok: true, body: b }, CLOCK, 8), null, { mono: 2000, wall: CLOCK.wall + 1000 }, 8);
  const kept = m.buildWeeksCostCard(keptState, 2000);
  ok(kept.kept && /last good \d\d:\d\d:\d\d \(Lisbon\)/.test(kept.kept), "last good Lisbon: " + kept.kept);
}

function rowWKC4(T) {
  const m = model(T);
  const y = show(m, T.fix("young-57")).card;
  want(y.collapsed && y.collapsed.count, 48, "48 before-history weeks fold at 57");
  ok(y.collapsed.text.startsWith("48 earlier weeks before history"), "collapsed text");
  want(m.leadingGap(viewOf(m, T.fix("ok-13"))) >= 2, true, "ok-13 leading run");
  want(m.leadingGap(viewOf(m, T.fix("young-26"))) >= 2, true, "young-26 leading run");
  const vac = show(m, T.fix("vacuous-all-unknown")).card;
  want(vac.stateKey, "empty", "vacuous state");
  want(vac.total, null, "vacuous hides numeric totals");
  want(vac.message, m.VACUOUS_NOTE, "vacuous note");
  const st = show(m, T.fix("stale")).card;
  ok(st.staleNote && st.staleNote.includes("2026-11-20") && st.staleNote.includes("2026-12-09"), "stale note: " + st.staleNote);
}

function rowWKC5(T) {
  const m = model(T);
  const base = () => clone(T.fix("ok-8"));
  const reject = (name, mut, req) => {
    const b = base();
    mut(b);
    const r = m.normalizeWeeksCost(b, req || 8);
    ok(r.ok === false && r.error === m.E_BAD, "forgery accepted: " + name);
  };
  reject("vat included", (b) => { b.prices.vat_included = true; });
  reject("vat not boolean", (b) => { b.prices.vat_included = "false"; });
  reject("energy rate zero", (b) => { b.prices.energy_eur_per_kwh = 0; });
  reject("power rate zero", (b) => { b.prices.power_eur_per_day = 0; });
  reject("power rate negative", (b) => { b.prices.power_eur_per_day = -0.2833; });
  reject("energy rate negative", (b) => { b.prices.energy_eur_per_kwh = -0.1; });
  reject("weeks_requested echo", (b) => { b.weeks_requested = 9; });
  reject("asked 13 got 8", () => {}, 13);
  reject("pending with reason", (b) => {
    const w = b.weeks[7];
    Object.assign(w, { status: "pending", reason: "missing snapshot", days_covered: null, wh: null, kwh: null, energy_eur: null, power_eur: null, total_eur: null });
    b.totals.weeks_in_progress -= 1; b.totals.weeks_pending += 1; b.totals.weeks_priced -= 1; b.totals.weeks_unpriced += 1;
  });
  reject("ok with reason", (b) => { b.weeks[1].reason = "missing snapshot"; });
  // Per-row energy + power !== total, with totals adjusted so a totals-only check would still pass.
  reject("row total mismatch with totals adjusted", (b) => {
    const row = b.weeks[1];
    const old = row.total_eur;
    row.total_eur = Math.round(row.total_eur * 100 + 1) / 100;
    b.totals.total_eur = Math.round((b.totals.total_eur - old + row.total_eur) * 100) / 100;
  });
  reject("totals do not add up", (b) => { b.totals.total_eur = Math.round(b.totals.total_eur * 100 + 1) / 100; });
  reject("3-decimal EUR", (b) => { b.weeks[1].power_eur = b.weeks[1].power_eur + 0.001; });
  const s2 = base(); s2.schema_version = 2;
  want(m.normalizeWeeksCost(s2, 8).error, m.E_SCHEMA, "schema 2");
}

function rowWKC6(T) {
  const m = model(T);
  want(J(m.fromInvoke({ code: 401, body: null, reason: "unauthorized" })), '{"ok":false,"code":401}', "401");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found" }).error, m.E_OLD_API, "404");
  want(m.fromInvoke({ code: 503, body: null, reason: "wait" }).error, m.E_WAIT, "wait");
  want(m.fromInvoke({ code: 503, body: null, reason: "tz" }).error, m.E_TZ, "tz");
  want(m.fromInvoke({ code: 422, body: null, reason: "http_error" }).error, "weeks cost unavailable (HTTP 422)", "422");
  want(m.fromInvoke({ code: 200, body: null, reason: "bad_payload" }).error, m.E_BAD, "bad payload");
  ok(m.fromInvoke({ code: null, body: null, reason: "superseded" }).superseded === true, "superseded");
}

async function rowWKC7(T) {
  const m = model(T);
  const b = T.fix("ok-8");
  let s = m.stepWeeksCost(null, { ok: true, body: b }, CLOCK, 8);
  ok(s.everGood === true && s.data, "good");
  s = m.stepWeeksCost(s, { ok: false, code: 401 }, { mono: 2000, wall: CLOCK.wall + 1 }, 8);
  want(s.data, null, "401 wipes data");
  want(s.everGood, false, "401 clears everGood");
  s = m.stepWeeksCost(s, null, { mono: 3000, wall: CLOCK.wall + 2 }, 8);
  want(s.data, null, "transient after 401 does not keep stale data");
  want(s.everGood, false, "everGood stays cleared");
  let k = m.stepWeeksCost(null, { ok: true, body: b }, CLOCK, 8);
  k = m.stepWeeksCost(k, null, { mono: 2000, wall: CLOCK.wall + 1 }, 8);
  ok(k.data && k.error, "first unreachable keeps");
  k = m.stepWeeksCost(k, null, { mono: 3000, wall: CLOCK.wall + 2 }, 8);
  ok(k.data && k.fails === 2, "second unreachable keeps");
  k = m.stepWeeksCost(k, null, { mono: 4000, wall: CLOCK.wall + 3 }, 8);
  want(k.data, null, "third unreachable drops");
}

async function rowWKC8(T) {
  const m = model(T);
  const views = [];
  const calls = [];
  const timers = new Map();
  let tid = 0;
  const pending = [];
  const fakeDoc = {
    hidden: false, readyState: "complete",
    addEventListener() {}, removeEventListener() {},
    getElementById() { return null; },
  };
  const fakeWin = { addEventListener() {}, removeEventListener() {} };
  const sched = m.createWeeksCostScheduler({
    document: fakeDoc,
    window: fakeWin,
    navigator: { onLine: true },
    nowFn: () => CLOCK,
    now: () => CLOCK.wall,
    setTimeout: (fn, ms) => { tid += 1; timers.set(tid, { fn, ms }); return tid; },
    clearTimeout: (h) => { timers.delete(h); },
    invoke: (weeks, seq) => {
      let resolve;
      const p = new Promise((r) => { resolve = r; });
      calls.push({ weeks, seq, resolve });
      pending.push(p);
      return p;
    },
    onCard: (c) => views.push(c),
  });
  const flush = () => new Promise((r) => setImmediate(r));
  await flush();
  want(calls.length, 1, "boot fetches once");
  want(calls[0].weeks, 8, "default 8");
  calls[0].resolve({ code: 200, body: T.fix("ok-8"), reason: null });
  await flush();
  ok(views[views.length - 1].stateKey === "ok", "8 shown");
  ok(sched.setWeeks(26) === true, "switch to 26");
  const sw = views[views.length - 1];
  ok(sw.stateKey === "switching" && sw.switching === "loading 26 weeks\u2026", "switching label");
  want(calls.length, 2, "26 fetched");
  want(calls[1].weeks, 26, "26 request");
  // Late 8-week response arrives AFTER setWeeks(26) and must be ignored.
  calls[0].resolve({ code: 200, body: T.fix("ok-8"), reason: null });
  await flush();
  ok(sched.getWeeks() === 26, "still on 26");
  ok(views[views.length - 1].stateKey === "switching" || views[views.length - 1].requested === 26, "late 8 did not replace switching");
  calls[1].resolve({ code: 200, body: T.fix("young-26"), reason: null });
  await flush();
  want(views[views.length - 1].requested, 26, "26 shown");
  ok([...timers.values()].some((t) => t.ms === 300000), "300 s poll armed");
  sched.unmount();
}

function rowWKC9(T) {
  const m = model(T);
  for (const [name, week] of [["dst-oct-169h", "2026-W43"], ["dst-mar-167h", "2026-W13"]]) {
    const b = T.fix(name);
    const row = b.weeks.find((w) => w.week === week);
    ok(row && row.days_in_week === 7 && row.days_covered === 7 && row.power_eur === 1.98, name + " 7-day power 1.98");
    ok(!("snap_start" in row) && !("snap_end" in row), name + " no snap keys");
    const v = viewOf(m, b);
    const vr = v.rows.find((r) => r.week === week);
    want(vr.daysCovered, 7, name + " daysCovered");
    want(vr.powerC, 198, name + " power cents");
  }
  const mar = T.fix("dst-mar-167h");
  want(mar.as_of, "2026-04-01T12:00:00+01:00", "dst-mar as_of WEST");
  const card = show(m, mar).card;
  ok(card.footer === "as of 12:00 (Lisbon)", "Lisbon WEST clock, not UTC/local: " + card.footer);
  const utcHm = new Date(Date.parse(mar.as_of)).toISOString().slice(11, 16);
  ok(utcHm === "11:00", "UTC clock of the same instant is 11:00");
  ok(card.footer.indexOf("11:00") < 0, "footer is not the UTC clock");
}

function rowWKC10(T) {
  const html = T.rd("src/index.html");
  const months = html.indexOf('id="months-cost"');
  const sectionAt = html.indexOf('id="weeks-cost"');
  const mid = html.indexOf('id="midnights"');
  if (months < 0 || sectionAt < 0 || !(months < sectionAt && sectionAt < mid)) {
    throw new Error("WKC10 no data-weeks-cost section after months-cost and before midnights");
  }
  ok(html.includes('data-weeks-cost="1"'), "data-weeks-cost");
  ok(html.includes('src="weeks-cost.js"'), "script tag");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const iC = scripts.indexOf("weeks-cost.js");
  ok(iC > 0 && scripts[iC - 1] === "leaves-age.js" && scripts[iC + 1] === "energy-weeks.js", "script immediately before energy-weeks.js");
  ok(scripts[scripts.indexOf("energy-weeks.js") + 1] === "dht-stats.js", "pinned tail starts at energy-weeks");
  const block = html.slice(sectionAt, html.indexOf("</section>", sectionAt));
  ok(!/\sstyle=/.test(block), "no inline style on the card");
  ok(html.includes(".wc-switch") && html.includes("#weeks-cost"), "wc CSS");
}

function rowWKC11(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.100 weeks-cost wiring begin") || !main.includes("v1.100 weeks-cost wiring end")) {
    throw new Error("WKC11 no v1.100 weeks-cost wiring in src/main.js");
  }
  const begin = main.indexOf("v1.100 weeks-cost wiring begin");
  const end = main.indexOf("v1.100 weeks-cost wiring end");
  const prev = main.indexOf("v1.97 energy-weeks wiring end");
  ok(prev > 0 && begin > prev, "wiring sits after the v1.97 block");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_energy_weeks_cost"') && block.includes("weeks:") && block.includes("seq:"), "invoke carries weeks and seq");
  ok((block.match(/invoke\(/g) || []).length === 1, "one invoke");
  ok(!/\bfetch\s*\(/.test(block), "wiring has no fetch");
}

function rowWKC12(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  const at = lib.indexOf("generate_handler!");
  const gh = at < 0 ? "" : lib.slice(at, lib.indexOf("]", at));
  if (!gh.includes("fetch_energy_weeks_cost")) throw new Error("WKC12 fetch_energy_weeks_cost not in generate_handler!");
  for (const n of [8, 13, 26, 57]) {
    ok(lib.includes("/telemetry/mystique/energy/weeks/cost?weeks=" + n), "allowlisted path " + n);
  }
  ok(lib.includes("fn weeks_cost_path"), "path helper");
  const fn = lib.slice(lib.indexOf("fn weeks_cost_path"), lib.indexOf("fn weeks_cost_pack"));
  ok(!fn.includes("format!"), "the URL is not built by formatting the integer");
  ok(lib.includes("struct WeeksCostSlot"), "slot");
  ok(lib.includes("fn weeks_cost_pick"), "pick");
  ok(lib.includes("weeks_unpriced"), "totals key weeks_unpriced");
  ok(lib.includes("value.set_sensitive(true)") && lib.includes("fn weeks_bearer"), "bearer is sensitive");
}

function rowWKC13(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const lock = T.rd("src-tauri/Cargo.lock");
  const html = T.rd("src/index.html");
  want(pkg.version, "0.22.0", "package");
  want(conf.version, "0.22.0", "tauri");
  ok(/\[package\]\nname = "magneto-desktop"\nversion = "0\.22\.0"\n/.test(cargo), "cargo");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.22.0", "lock package");
  ok(html.includes("<title>Magneto \u2014 v0.22.0</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.22.0</h1>"), "h1");
  ok(html.includes("desktop v0.22.0)"), "subtitle");
  ok(conf.app.windows.length === 1 && conf.app.windows[0].title === "Magneto \u2014 v0.22.0", "window title");
  const card = T.rd("src/weeks-cost.js");
  ok(!/eurh|EDP_/.test(card.replace(/\/\*[\s\S]*?\*\//g, "")), "zero tariff math");
  ok(!card.includes("innerHTML") && !card.includes("outerHTML") && !card.includes("insertAdjacentHTML"), "no raw HTML");
}

function rowWKC14(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-weeks-cost.mjs\n"), "plain step");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-weeks-cost.mjs"), "LA step");
  ok(ci.includes("node scripts/check-weeks-cost.mjs --post-build"), "post-build step");
  ok(ci.includes("cargo test --locked weeks_cost_tests"), "cargo filter");
  ok(ci.includes("test result: ok. 8 passed; 0 failed") || ci.includes("8 passed"), "pinned weeks-cost count");
  ok(ci.includes("test result: ok. 209 passed; 0 failed"), "unfiltered total");
  ok(ci.includes("446ec4b904e83b83f898ca22a2a054492d596f67"), "fail-on-main pin");
  ok(ci.includes("check-weeks-cost.mjs --fail-on-main --root="), "fail-on-main command");
}

function rowWKC15(T) {
  const dir = path.join(T.root, "scripts/fixtures/weeks-cost-bodies");
  const sums = T.rd("scripts/fixtures/weeks-cost-bodies/SHA256SUMS");
  ok(sums.includes(API) || sums.includes(WEB), "sums name the source commit");
  const lines = sums.split(/\n/).filter((l) => /^[0-9a-f]{64}  /.test(l));
  ok(lines.length === 16, "15 bodies plus PROVENANCE, got " + lines.length);
  for (const line of lines) {
    const hash = line.slice(0, 64);
    const name = line.slice(66);
    const bytes = fs.readFileSync(path.join(dir, name));
    want(sha(bytes), hash, name);
  }
  const prov = T.rd("scripts/fixtures/weeks-cost-bodies/PROVENANCE.tsv");
  for (const n of FIXTURES) ok(prov.includes(n + ".json\t"), "provenance " + n);
}

function rowWKC16(T) {
  const srcDir = path.join(T.root, "src");
  const walk = (d, out = []) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, out);
      else out.push(p);
    }
    return out;
  };
  let lan = 0;
  for (const f of walk(srcDir)) if (fs.readFileSync(f).includes(LAN)) lan += 1;
  ok(lan === 0, "LAN address in src/");
  const card = fs.readFileSync(path.join(srcDir, "weeks-cost.js"), "utf8");
  ok(!card.includes(DUMMY) && !card.includes(RUST_TOKEN) && !card.includes(LAN), "card source is clean");
  if (!POST) return "skip";
  const bin = process.env.WEEKS_COST_BIN
    ? path.resolve(process.env.WEEKS_COST_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

const FNS = {
  WKC1: rowWKC1, WKC2: rowWKC2, WKC3: rowWKC3, WKC4: rowWKC4, WKC5: rowWKC5, WKC6: rowWKC6, WKC7: rowWKC7, WKC8: rowWKC8,
  WKC9: rowWKC9, WKC10: rowWKC10, WKC11: rowWKC11, WKC12: rowWKC12, WKC13: rowWKC13, WKC14: rowWKC14, WKC15: rowWKC15, WKC16: rowWKC16,
};

function tally(items) {
  let pass = 0; let fail = 0; let skip = 0;
  const skipped = [];
  for (const it of items) {
    if (it.status === "skip") { skip += 1; skipped.push(it.id); }
    else if (it.status === "pass") pass += 1;
    else fail += 1;
  }
  const denom = pass + fail;
  let line = pass + "/" + denom + " PASS";
  if (skip) line += ", " + skipped.join(",") + " SKIP";
  return { pass, fail, skip, line };
}

if (FAIL_ON_MAIN && !ROOT_ARG) { console.log("FAIL-ON-MAIN STOP --fail-on-main requires --root=<absolute pre-slice tree>"); process.exit(1); }
if (ROOT_ARG && (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json")))) { console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json"); process.exit(1); }
const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
const ids = FAIL_ON_MAIN ? FAIL_ON_MAIN_ROWS : ONLY.length ? ONLY : ROWS;
console.log("node=" + process.version);
const items = [];
for (const id of ids) {
  try {
    const status = await FNS[id](tree(root));
    if (status === "skip") { console.log(id + " SKIP"); items.push({ id, status: "skip" }); }
    else { console.log(id + " PASS"); items.push({ id, status: "pass" }); }
  } catch (e) {
    const msg = ((e && e.message) ? e.message.split("\n")[0] : String(e)).split(DUMMY).join("[dummy]");
    console.log(id + " FAIL " + msg);
    items.push({ id, status: "fail" });
  }
}
const sum = tally(items);
console.log(FAIL_ON_MAIN ? "check-weeks-cost --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
