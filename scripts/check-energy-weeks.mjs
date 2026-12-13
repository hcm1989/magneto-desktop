#!/usr/bin/env node
/**
 * CI (v1.97): desktop energy-weeks card, a port of magneto-web v1.96
 * (lib/energy-weeks.mjs at 234e2eef) with the desktop deltas in the v1.97 paper.
 * Rows EK1-EK20. Plain and TZ=America/Los_Angeles end "19/19 PASS, EK20 SKIP".
 * --post-build ends "20/20 PASS". --only=EKn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs EK14, EK15, EK16 only.
 * Built-ins only. Loopback only. No token is printed.
 */
import { spawnSync } from "node:child_process";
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
const FAIL_ON_MAIN_ROWS = ["EK14", "EK15", "EK16"];
const DUMMY = "dummy-v197-not-a-token";
const RUST_TOKEN = "t-energy-weeks";
const LAN = ["192", "168", "68", "109"].join(".");
const WEB = "234e2eefa9228eb8aee28b757cc79c978ee8f390";
const ROWS = ["EK1", "EK2", "EK3", "EK4", "EK5", "EK6", "EK7", "EK8", "EK9", "EK10", "EK11", "EK12", "EK13", "EK14", "EK15", "EK16", "EK17", "EK18", "EK19", "EK20"];
const TZONES = ["UTC", "Europe/Lisbon", "America/Los_Angeles", "Pacific/Auckland"];
const BODIES = {
  "decreased.json": "399f0cc07dbc8ed8afb4f5e8d9362bdb26564f6cae3d2a039325a98d3b0b1d83",
  "dst-mar.json": "687f4b0a71af7b2320325253e37ed75fc8e44b3574cd658d33a87fab4dd85d78",
  "dst-oct.json": "375e569f8b004b614282f2bce262952115e59e3c68f2d7397daa5314786b5c8f",
  "full-57.json": "e710cc7fe3746bf7ec2bb765ec57bf7770cad0a555938b77fd1da2886dbee725",
  "http-statuses.json": "d1627de7b46a248c69863282692dc6a37f2ed8ac28d70e3e155cf97c5abddc23",
  "ok-13.json": "c93f286f9c217f16f3b169ccfec6e089f016d2dd8ead51bdc6327c76fac528f8",
  "ok-8.json": "b4f03e307c8345f5bad91030af74c5d2a8d1757ee6cb52670f246f00dccaef0c",
  "partial-late-monday.json": "867fb16fafac343aff7a16619c4b49e968e13502968b8d1184057bffa9b8a306",
  "pending-monday.json": "ba82ee320cd4277c4fa10b3e2bd07a76cab72b8ff3e42838bfeee6130d4851f3",
  "stale.json": "e99c1023b12ad12d7ce3ba3ffadd0602135af51e5b4881d30d59a11e41f5afe2",
  "vacuous-all-unknown.json": "469a3f9579d89f6b484717b0d86b2db1b7f5b6a3eed2e058aa0eb8b59407236c",
  "w53-year-edge.json": "d2a6ac3de979d1c038faf7c015372305a54f1271ae79e61aaa6a6ff8f436bda4",
  "weeks-1.json": "9203fe58999cbc4a6c724c0109644e42370f31c1396d271539b77c73481b2bf6",
  "young-26.json": "1b836477c45f301c1562ed4c45095fc37db3fe1146c7d9cf360093ea6e3d7109",
  "young-57-first-1006.json": "eb0b5fced5f01db659d8b869ca3f4d518baead845a5f48ae1e0a81db103ec5b8",
  "young-57-first-1012.json": "0d1148588d809d8316c57cef77871e095ddf1944dd9fc63ee4fef911e4dcd6b6",
  "zero-kwh.json": "102155bf438754a710a355204e107570a27e37a124e80e5cc955a8d0c7ff6992",
};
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
  const fix = (n) => JSON.parse(rd("scripts/fixtures/energy-weeks-bodies/" + n));
  return { root, rd, fix };
}

const models = new Map();
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const c = { console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, TypeError, RangeError, Promise, globalThis: null };
  c.globalThis = c;
  c.window = c;
  c.document = { createElement: (tag) => el(tag) };
  vm.createContext(c);
  vm.runInContext(T.rd("src/energy-window.js"), c, { filename: "energy-window.js" });
  vm.runInContext(T.rd("src/energy-weeks.js"), c, { filename: "energy-weeks.js" });
  if (!c.EnergyWeeks) throw new Error("window.EnergyWeeks absent");
  models.set(T.root, c.EnergyWeeks);
  return c.EnergyWeeks;
}

function viewOf(m, body) {
  return m.normalizeEnergyWeeks(body, body.weeks_requested);
}

function oracleIso(ymd) {
  const y = Number(ymd.slice(0, 4));
  const mo = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  const thursday = new Date(dt.getTime());
  thursday.setUTCDate(dt.getUTCDate() - dow + 3);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4dow = (jan4.getUTCDay() + 6) % 7;
  const week1 = new Date(jan4.getTime());
  week1.setUTCDate(jan4.getUTCDate() - jan4dow);
  const monday = new Date(dt.getTime());
  monday.setUTCDate(dt.getUTCDate() - dow);
  const week = 1 + Math.round((monday.getTime() - week1.getTime()) / 86400000 / 7);
  return String(isoYear).padStart(4, "0") + "-W" + String(week).padStart(2, "0");
}

function eachDay(fn) {
  for (let y = 2020; y <= 2030; y++) {
    for (let m = 1; m <= 12; m++) {
      const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let d = 1; d <= dim; d++) {
        const ymd = String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
        fn(ymd);
      }
    }
  }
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

function el(tag) {
  const node = {
    tag, children: [], attrs: {}, style: {}, className: "", textContent: "", parent: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    replaceChildren(...nodes) {
      this.writes = (this.writes || 0) + 1;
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
  };
  Object.defineProperty(node, "innerHTML", { set(v) { node.htmlLog.push(String(v)); }, get() { return ""; } });
  node.htmlLog = [];
  return node;
}
function match(n, sel) {
  if (sel.startsWith(".")) return (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ");
  if (sel.startsWith("[")) {
    const key = sel.slice(1, -1);
    return n.getAttribute(key) != null || n.attrs[key] != null;
  }
  return n.tag === sel;
}
function allText(node) {
  const bits = [];
  const walk = (n) => {
    if (n.textContent) bits.push(n.textContent);
    for (const c of n.children || []) walk(c);
  };
  walk(node);
  return bits.join("\n");
}
function hostOf() {
  const host = el("section");
  host.id = "energy-weeks";
  for (const [n, label, pressed] of [[8, "8", "true"], [13, "13", "false"], [26, "26", "false"], [57, "57 (max)", "false"]]) {
    const b = el("button");
    b.setAttribute("data-weeks", String(n));
    b.setAttribute("aria-pressed", pressed);
    b.textContent = label;
    host.appendChild(b);
  }
  const body = el("div");
  body.className = "ekw-body";
  host.appendChild(body);
  return host;
}

function rowEK1(T) {
  const m = model(T);
  const src = T.rd("src/energy-weeks.js");
  ok(m.POLL_MS === 300000 && m.FRESH_MS === 600000, "poll and fresh");
  ok(m.WEEKS_DEFAULT === 8 && m.WEEKS_MAX === 57 && m.VALUES_MAX_BARS === 13, "constants");
  ok(J(m.WEEK_CHOICES) === J([8, 13, 26, 57]), "choices");
  ok(m.TITLE === "Mystique energy by ISO week \u00b7 read-only", "title");
  ok(m.E_BAD === "energy weeks unavailable (bad payload)", "bad text");
  ok(m.httpLine(500) === "energy weeks unavailable (HTTP 500)", "http grammar");
  ok(m.loadingText(13) === "loading 13 weeks...", "loading text");
  ok(typeof m.normalizeEnergyWeeks === "function" && typeof m.paintEnergyWeeks === "function", "exports");
  ok(typeof m.createEnergyWeeksScheduler === "function" && typeof m.fromInvoke === "function", "scheduler export");
  ok(!/\bfetch\s*\(/.test(src) && !/\.innerHTML\b/.test(src), "no fetch and no innerHTML");
  ok(src.includes("EnergyWindow.seqBase") && !src.includes("Math.pow(2, 53)") && !src.includes("* 1024"), "seq helper is not copied");
}

function rowEK2(T) {
  const m = model(T);
  for (const n of [8, 13, 26, 57]) ok(m.choiceOk(n) === true, "chip " + n);
  for (const n of [0, 1, 7, 12, 14, 25, 27, 56, 58, 80]) ok(m.choiceOk(n) === false, "not a chip " + n);
  const html = T.rd("src/index.html");
  ok(html.includes('data-weeks="8"') && html.includes('data-weeks="13"') && html.includes('data-weeks="26"') && html.includes('data-weeks="57"'), "chip buttons");
  ok(html.includes("57 (max)"), "max label");
  ok(html.includes('aria-pressed="true"'), "pressed chip");
}

function rowEK3(T) {
  const m = model(T);
  const known = {
    "2020-01-01": "2020-W01",
    "2021-01-01": "2020-W53",
    "2026-10-19": "2026-W43",
    "2026-12-28": "2026-W53",
    "2027-01-03": "2026-W53",
    "2027-01-04": "2027-W01",
  };
  for (const [ymd, label] of Object.entries(known)) want(m.isoWeekLabel(ymd), label, ymd);
  let n = 0;
  eachDay((ymd) => {
    want(m.isoWeekLabel(ymd), oracleIso(ymd), ymd);
    n += 1;
  });
  ok(n === 4018, "day count " + n);
  if (!process.env.ENERGY_WEEKS_TZ_CHILD) {
    for (const tz of TZONES) {
      const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--only=EK3", "--root=" + T.root], {
        env: { ...process.env, TZ: tz, ENERGY_WEEKS_TZ_CHILD: "1" },
        encoding: "utf8",
      });
      ok(child.status === 0, "TZ " + tz + " " + (child.stdout || child.stderr || "").split("\n").slice(-3).join(" | "));
    }
  }
}

function rowEK4(T) {
  const m = model(T);
  const eight = m.energyWeeksLines(viewOf(m, T.fix("ok-8.json")));
  ok(eight.bars.length === 8 && eight.bars.every((b) => b.valueShown && b.tickShown), "8 bars show values and ticks");
  want(eight.bars[0].tick, "W43", "first tick");
  const thirteen = m.energyWeeksLines(viewOf(m, T.fix("ok-13.json")));
  ok(thirteen.bars.length === 13 && thirteen.bars.every((b) => b.valueShown), "13 still shows values");
  const full = m.energyWeeksLines(viewOf(m, T.fix("full-57.json")));
  ok(full.bars.length === 57 && full.bars.every((b) => b.valueShown === false), "values hidden above 13");
  const step = Math.ceil(57 / 13);
  ok(step === 5, "tick step");
  ok(full.bars.filter((b) => b.tickShown).length === Math.ceil(57 / step), "thinned ticks");
  ok(full.bars[full.bars.length - 1].tickShown === true, "last tick stays");
  const w53 = m.energyWeeksLines(viewOf(m, T.fix("w53-year-edge.json")));
  const yearTick = w53.bars.find((b) => b.week === "2027-W01");
  want(yearTick.tick, "W01 27", "ISO year change tick");
  const span = m.weekSpan("2026-12-28", "2027-01-03");
  want(span, "28 Dec 2026 \u2013 3 Jan 2027", "W53 span");
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  ok(conf.app.windows[0].minWidth === 480, "narrow golden is the 480 window minimum");
  const css = T.rd("src/index.html");
  ok(css.includes("#energy-weeks .ekw-item") && css.includes("min-width: 0"), "bars can shrink to the 480 window");
}

function rowEK5(T) {
  const m = model(T);
  const lines = m.energyWeeksLines(viewOf(m, T.fix("ok-8.json")));
  want(lines.bars[0].slot, "solid", "ok slot");
  ok(lines.bars[0].detail === undefined, "detail lives on the table");
  want(lines.table[0].detail, "12.5 kWh \u00b7 7 days \u00b7 clock change (169 h)", "ok line");
  const last = lines.table[lines.table.length - 1];
  want(last.detail, "3.8 kWh so far \u00b7 2 of 7 days (to 9 Dec 00:00)", "in progress");
  want(lines.bars[lines.bars.length - 1].slot, "progress", "hatched slot");
  const partial = m.energyWeeksLines(viewOf(m, T.fix("partial-late-monday.json")));
  const p = partial.table.filter((r) => r.status === "partial");
  ok(p.length === 2 && p.every((r) => r.detail.includes("partial (late Monday reading)")), "partial text");
  ok(partial.bars.filter((b) => b.status === "partial").every((b) => b.slot === "partial"), "partial slot");
  const pending = m.energyWeeksLines(viewOf(m, T.fix("pending-monday.json")));
  const pend = pending.table.filter((r) => r.status === "pending");
  ok(pend.every((r) => r.detail === "pending \u00b7 waiting for the 7 Dec reading"), "pending text");
  const dec = m.energyWeeksLines(viewOf(m, T.fix("decreased.json")));
  const unk = dec.table.find((r) => r.status === "unknown");
  want(unk.detail, "unknown \u00b7 counter decreased", "decreased");
  const one = m.energyWeeksLines(viewOf(m, T.fix("weeks-1.json")));
  want(one.heading, "1 week \u00b7 2026-W50", "single week heading");
}

function rowEK6(T) {
  const m = model(T);
  for (const name of ["young-57-first-1006.json", "young-57-first-1012.json"]) {
    const view = viewOf(m, T.fix(name));
    ok(view.ok === true, name + " normalises");
    want(m.leadingGap(view), 48, name + " gap");
    const lines = m.energyWeeksLines(view);
    want(lines.collapsed.count, 48, name + " fold count");
    want(lines.collapsed.text, "48 earlier weeks before history (2025-W46 \u2013 2026-W41) \u00b7 no Monday reading", name + " fold text");
    ok(lines.bars.length === 9 && lines.bars[lines.bars.length - 1].week === "2026-W50", "current week stays a bar");
    ok(lines.table.filter((r) => r.collapsed).length === 48, "table marks the folded rows");
    ok(lines.historyNote && lines.historyNote.startsWith("history starts "), "history note");
  }
  const body = clone(T.fix("ok-8.json"));
  body.weeks[0].status = "unknown";
  body.weeks[0].reason = "missing snapshot";
  body.weeks[0].kwh = null;
  body.weeks[0].wh = null;
  body.weeks[0].days_covered = null;
  body.snapshots.first_day = "2026-10-26";
  body.totals.weeks_ok = 6;
  body.totals.weeks_unknown = 1;
  const lone = viewOf(m, body);
  ok(lone.ok === true && m.leadingGap(lone) === 1, "a lone before-history week");
  const loneLines = m.energyWeeksLines(lone);
  ok(loneLines.collapsed == null && loneLines.bars[0].slot === "unknown", "lone week stays a dashed bar");
}

function rowEK7(T) {
  const m = model(T);
  const oct = m.energyWeeksLines(viewOf(m, T.fix("dst-oct.json")));
  const w43 = oct.table.find((r) => r.week === "2026-W43");
  ok(w43.detail.includes("clock change (169 h)"), "W43 169 h");
  const mar = m.energyWeeksLines(viewOf(m, T.fix("dst-mar.json")));
  const w13 = mar.table.find((r) => r.week === "2026-W13");
  ok(w13.detail.includes("clock change (167 h)"), "March 167 h");
  const open = {
    status: "in_progress",
    snap_start: { t: "2026-10-19T00:00:00+01:00" },
    snap_end: { t: "2026-10-25T00:00:00+00:00" },
  };
  const cc = m.clockChange(open);
  ok(cc && cc.hours == null, "open week has no hour count");
  const same = m.clockChange({ status: "ok", snap_start: { t: "2026-12-07T00:00:00+00:00" }, snap_end: { t: "2026-12-14T00:00:00+00:00" } });
  ok(same == null, "equal offsets are not a clock change");
}

function rowEK8(T) {
  const m = model(T);
  const base = T.fix("ok-8.json");
  const cases = [];
  const add = (name, edit, err) => cases.push({ name, edit, err });
  add("schema 2", (b) => { b.schema_version = 2; }, m.E_SCHEMA);
  add("schema 0", (b) => { b.schema_version = 0; }, m.E_SCHEMA);
  add("schema absent", (b) => { delete b.schema_version; }, m.E_SCHEMA);
  add("schema string", (b) => { b.schema_version = "1"; }, m.E_SCHEMA);
  add("echo weeks", (b) => { b.weeks_requested = 7; }, m.E_BAD);
  add("short array", (b) => { b.weeks.pop(); }, m.E_BAD);
  add("bad label", (b) => { b.weeks[0].week = "2026-W99"; }, m.E_BAD);
  add("not monday", (b) => { b.weeks[0].start_day = "2026-10-20"; b.weeks[0].end_day = "2026-10-26"; b.weeks[0].week = "2026-W43"; }, m.E_BAD);
  add("end span", (b) => { b.weeks[0].end_day = "2026-10-26"; }, m.E_BAD);
  add("gap", (b) => { b.weeks[1].start_day = "2026-11-02"; b.weeks[1].end_day = "2026-11-08"; }, m.E_BAD);
  add("today outside", (b) => { b.today = "2026-12-14"; }, m.E_BAD);
  add("kwh drift", (b) => { b.weeks[0].kwh = b.weeks[0].wh / 1000 + 0.2; }, m.E_BAD);
  add("partial without late", (b) => { b.weeks[0].status = "partial"; b.totals.weeks_ok -= 1; b.totals.weeks_partial += 1; }, m.E_BAD);
  add("late but ok", (b) => { b.weeks[0].snap_start.late = true; }, m.E_BAD);
  add("bad reason", (b) => {
    b.weeks[0].status = "unknown"; b.weeks[0].reason = "nope"; b.weeks[0].kwh = null; b.weeks[0].wh = null; b.weeks[0].days_covered = null;
    b.totals.weeks_ok -= 1; b.totals.weeks_unknown += 1;
  }, m.E_BAD);
  add("pending reason", (b) => {
    const last = b.weeks[b.weeks.length - 1];
    last.status = "pending"; last.reason = "missing snapshot"; last.kwh = null; last.wh = null; last.days_covered = null;
    b.totals.weeks_in_progress = 0; b.totals.weeks_pending = 1;
  }, m.E_BAD);
  add("past in progress", (b) => { b.weeks[0].status = "in_progress"; b.weeks[0].days_covered = 3; }, m.E_BAD);
  add("current closed", (b) => {
    const last = b.weeks[b.weeks.length - 1];
    last.status = "ok"; last.days_covered = 7;
    b.totals.weeks_ok += 1; b.totals.weeks_in_progress = 0;
  }, m.E_BAD);
  add("totals", (b) => { b.totals.weeks_ok = 6; }, m.E_BAD);
  add("last day after today", (b) => { b.snapshots.last_day = "2026-12-10"; }, m.E_BAD);
  add("first after last", (b) => { b.snapshots.first_day = "2026-12-10"; }, m.E_BAD);
  add("snapshots absent", (b) => { b.snapshots = null; }, m.E_BAD);
  add("not an object", () => null, m.E_BAD);
  add("weeks string", (b) => { b.weeks = "nope"; }, m.E_BAD);
  add("negative wh", (b) => { b.weeks[0].wh = -1; }, m.E_BAD);
  add("days covered 8", (b) => { b.weeks[b.weeks.length - 1].days_covered = 8; }, m.E_BAD);
  add("days in week", (b) => { b.weeks[0].days_in_week = 6; }, m.E_BAD);
  ok(cases.length === 27, "27 forgeries");
  for (const c of cases) {
    let body = clone(base);
    if (c.name === "not an object") body = null;
    else c.edit(body);
    const requested = body && body.weeks_requested ? body.weeks_requested : 8;
    const got = m.normalizeEnergyWeeks(body, requested);
    ok(got.ok === false && got.error === c.err, c.name + " -> " + J(got));
  }
  const extra = clone(base);
  extra.note = "<img src=x>";
  extra.weeks[0].drop_me = "<script>";
  const kept = m.normalizeEnergyWeeks(extra, 8);
  ok(kept.ok === true && kept.note == null && kept.weeks[0].drop_me == null, "extra keys are ignored");
}

function rowEK9(T) {
  const m = model(T);
  const rows = [
    [{ code: null, body: null, reason: "token_unset" }, m.E_TOKEN, "red"],
    [{ code: null, body: null, reason: "timeout" }, m.E_TIMEOUT, "red"],
    [{ code: null, body: null, reason: "unreachable" }, m.E_UNREACH, "red"],
    [{ code: 401, body: null, reason: "unauthorized" }, m.E_UNAUTH, "red"],
    [{ code: 404, body: null, reason: "not_found" }, m.E_OLD_API, "grey"],
    [{ code: 503, body: null, reason: "wait" }, m.E_WAITING, "grey"],
    [{ code: 503, body: null, reason: "tz" }, m.E_TZ, "red"],
    [{ code: 500, body: null, reason: "http_error" }, m.httpLine(500), "red"],
    [{ code: 200, body: null, reason: "bad_json" }, m.E_BAD, "red"],
    [{ code: 200, body: null, reason: "bad_payload" }, m.E_BAD, "red"],
    [{ code: null, body: null, reason: "invalid_weeks" }, m.E_BAD, "red"],
  ];
  for (const [raw, error, tone] of rows) {
    const got = m.fromInvoke(raw);
    want(got.error, error, raw.reason);
    want(got.tone, tone, raw.reason + " tone");
    ok(!/12\.5|3\.8|13\.0/.test(String(got.error)), "error has no kWh");
  }
  ok(m.fromInvoke({ code: null, body: null, reason: "superseded" }).superseded === true, "superseded");
  const body = T.fix("ok-8.json");
  ok(m.fromInvoke({ code: 200, body, reason: null }).ok === true, "200 body");
  ok(m.normalizeEnergyWeeks(body, 13).error === m.E_BAD, "empty-or-wrong echo is a bad payload");
}

function scheduler(T, init) {
  const mSrc = T.rd("src/energy-weeks.js");
  const wSrc = T.rd("src/energy-window.js");
  const bag = { document: {}, window: {} };
  const host = hostOf();
  let now = init && init.now != null ? init.now : 1700000000000;
  let tid = 1;
  const timers = new Map();
  const invokes = [];
  const doc = {
    hidden: !!(init && init.hidden),
    readyState: "loading",
    getElementById: (id) => (id === "energy-weeks" ? host : null),
    createElement: (tag) => el(tag),
    addEventListener(t, f) { (bag.document[t] ||= []).push(f); },
    removeEventListener(t, f) { bag.document[t] = (bag.document[t] || []).filter((x) => x !== f); },
  };
  const nav = { onLine: !(init && init.onLine === false) };
  function setTimer(fn, ms) {
    const id = tid++;
    timers.set(id, { fn, at: now + ms, ms });
    return id;
  }
  const ctx = {
    console, Date, Number, Math, JSON, Object, Array, String, Error, Promise,
    document: doc, navigator: nav, performance: { now: () => now },
    setTimeout: setTimer, clearTimeout: (id) => { timers.delete(id); },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.addEventListener = (t, f) => { (bag.window[t] ||= []).push(f); };
  ctx.removeEventListener = (t, f) => { bag.window[t] = (bag.window[t] || []).filter((x) => x !== f); };
  vm.createContext(ctx);
  vm.runInContext(wSrc, ctx, { filename: "energy-window.js" });
  vm.runInContext(mSrc, ctx, { filename: "energy-weeks.js" });
  const sched = ctx.EnergyWeeks.createEnergyWeeksScheduler({
    document: doc, window: ctx, navigator: nav,
    performance: { now: () => now },
    setTimeout: setTimer, clearTimeout: (id) => { timers.delete(id); },
    now: () => now, host: () => host,
    invoke(weeks, seq) {
      let resolve; let reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      invokes.push({ weeks, seq, resolve, reject, via: sched ? sched.inTryStart() : false });
      return promise;
    },
  });
  async function flush() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
  async function fire(which, type) { for (const f of bag[which][type] || []) await f({ type }); await flush(); }
  async function advance(ms) {
    const target = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= target && (!next || t.at < next.at)) next = [id, t];
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].at;
      await next[1].fn();
      await flush();
    }
    now = target;
  }
  return { sched, host, invokes, doc, bag, fire, advance, flush, timers, EW: ctx.EnergyWeeks, seqBase: ctx.EnergyWindow.seqBase, now: () => now };
}

function rowEK10(T) {
  return (async () => {
    const s = scheduler(T, { now: 1700000000000 });
    await s.fire("window", "DOMContentLoaded");
    ok(s.invokes.length === 1 && s.invokes[0].weeks === 8, "boot asks for 8");
    const expect = s.seqBase(1700000000000) + 1;
    want(s.invokes[0].seq, expect, "wire seq uses seqBase");
    ok(s.invokes[0].seq > 1000, "seq is capped, not a small copy");
    const body = T.fix("ok-8.json");
    s.invokes[0].resolve({ code: 200, body, reason: null });
    await s.flush();
    ok(allText(s.host).includes("12.5"), "first answer paints");
    ok(s.sched.setWeeks(13) === true, "chip 13");
    ok(s.invokes.length === 2 && s.invokes[1].weeks === 13 && s.invokes[1].seq === s.seqBase(1700000000000) + 2, "seq plus one");
    ok(allText(s.host).includes("loading 13 weeks...") && allText(s.host).includes("12.5"), "old chart stays with the loading line");
    ok(s.host.querySelector(".ekw-dim"), "old chart is dimmed");
    s.invokes[0].resolve({ code: 200, body, reason: null });
    await s.flush();
    ok(allText(s.host).includes("loading 13 weeks..."), "late answer is dropped");
    s.invokes[1].resolve({ code: 200, body, reason: null });
    await s.flush();
    ok(allText(s.host).includes(s.EW.E_BAD) && !allText(s.host).includes("12.5"), "echo mismatch shows no numbers");
    ok(s.sched.setWeeks(1) === false && s.sched.setWeeks(13) === false, "non-chip and same chip do not send");
  })();
}

function rowEK11(T) {
  return (async () => {
    const s = scheduler(T, { now: 1000 });
    await s.fire("window", "DOMContentLoaded");
    const body = T.fix("ok-8.json");
    s.invokes[0].resolve({ code: 200, body, reason: null });
    await s.flush();
    const n = s.invokes.length;
    await s.advance(299000);
    ok(s.invokes.length === n, "poll waits 300 s");
    await s.advance(1000);
    ok(s.invokes.length === n + 1 && s.invokes[n].weeks === 8, "300 s scheduler fires");
    s.doc.hidden = true;
    await s.fire("document", "visibilitychange");
    s.invokes[n].resolve({ code: 200, body, reason: null });
    await s.flush();
    ok(!allText(s.host).includes("12.5") || allText(s.host).includes("loading"), "hidden generation is dropped");
  })();
}

function rowEK12(T) {
  const m = model(T);
  const host = hostOf();
  const view = viewOf(m, T.fix("ok-8.json"));
  const log = [];
  const orig = host.querySelector(".ekw-body");
  m.paintEnergyWeeks(host, { kind: "data", view, weeks: 8 });
  const text = allText(host);
  ok(text.includes("12.5 kWh") && text.includes("Week by week") && text.includes(m.CAPTION), "renders the week");
  ok(host.querySelector("details") && host.querySelector("details").attrs.open == null, "details closed");
  const pressed = host.querySelectorAll("[data-weeks]").map((b) => b.getAttribute("aria-pressed"));
  want(pressed, ["true", "false", "false", "false"], "8 pressed");
  ok(!text.includes("<img") && orig.htmlLog.length === 0, "textContent only");
  const hostile = clone(view);
  hostile.tz = "<img src=x onerror=alert(1)>";
  m.paintEnergyWeeks(host, { kind: "data", view: hostile, weeks: 8 });
  const again = allText(host);
  ok(again.includes("<img src=x onerror=alert(1)>"), "hostile tz stays literal text");
  ok(again.includes("weeks in <img"), "tz note is text");
  m.paintEnergyWeeks(host, { kind: "error", error: m.E_BAD, tone: "red", weeks: 8 });
  ok(allText(host).includes(m.E_BAD) && !allText(host).includes("12.5"), "error drops numbers");
}

function rowEK13(T) {
  const m = model(T);
  const vac = m.energyWeeksLines(viewOf(m, T.fix("vacuous-all-unknown.json")));
  ok(vac.vacuous === true && vac.vacuousNote === m.VACUOUS_NOTE, "vacuous note");
  ok(vac.bars.length === 1, "current unknown week is the only bar");
  const host = hostOf();
  m.paintEnergyWeeks(host, { kind: "data", view: viewOf(m, T.fix("vacuous-all-unknown.json")), weeks: 8 });
  const text = allText(host);
  ok(text.includes(m.VACUOUS_NOTE) && !text.includes("kWh"), "no axis numbers");
  const stale = m.energyWeeksLines(viewOf(m, T.fix("stale.json")));
  ok(stale.staleNote === "newest reading 20 Nov (today 9 Dec) \u00b7 no reading since", "stale feed");
  const zero = m.energyWeeksLines(viewOf(m, T.fix("zero-kwh.json")));
  ok(zero.vacuous === false && zero.bars[0].mark === "0.0", "a real 0.0 is drawn");
}

function rowEK14(T) {
  const html = T.rd("src/index.html");
  const months = html.indexOf('id="mystique-energy-months"');
  const sectionAt = html.indexOf("data-energy-weeks");
  if (months < 0 || sectionAt < 0 || sectionAt < months) {
    throw new Error("EK14 no data-energy-weeks section after the months card");
  }
  const windowAt = html.indexOf('id="energy-window"');
  ok(windowAt > sectionAt, "before the energy window card");
  const costAt = html.indexOf('id="months-cost"');
  ok(costAt > sectionAt, "directly after the months card");
  ok(html.includes('src="energy-weeks.js"'), "script tag");
  const block = html.slice(sectionAt, html.indexOf("</section>", sectionAt));
  ok(!/\sstyle=/.test(block), "no inline style on the card");
  ok(html.includes("ekw-progress") && html.includes("repeating-linear-gradient") && html.includes("ekw-unknown"), "patterns are CSS classes");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const iW = scripts.indexOf("energy-weeks.js");
  ok(iW > 0 && iW < scripts.indexOf("main.js") && scripts[iW + 1] === "dht-stats.js", "script sits before the pinned chain");
}

function rowEK15(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.97 energy-weeks wiring begin") || !main.includes("v1.97 energy-weeks wiring end")) {
    throw new Error("EK15 no v1.97 energy-weeks wiring in src/main.js");
  }
  const begin = main.indexOf("v1.97 energy-weeks wiring begin");
  const end = main.indexOf("v1.97 energy-weeks wiring end");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_energy_weeks"') && block.includes("weeks:") && block.includes("seq:"), "invoke carries weeks and seq");
  ok((block.match(/invoke\(/g) || []).length === 1, "one invoke");
  ok(!/\bfetch\s*\(/.test(block), "wiring has no fetch");
}

function rowEK16(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  const at = lib.indexOf("generate_handler!");
  const gh = at < 0 ? "" : lib.slice(at, lib.indexOf("]", at));
  if (!gh.includes("fetch_energy_weeks")) throw new Error("EK16 fetch_energy_weeks not in generate_handler!");
  for (const n of [8, 13, 26, 57]) {
    ok(lib.includes("/telemetry/mystique/energy/weeks?weeks=" + n), "allowlisted path " + n);
  }
  ok(lib.includes("invalid_weeks"), "invalid_weeks reason");
  ok(lib.includes("fn energy_weeks_path"), "path helper");
  const fn = lib.slice(lib.indexOf("fn energy_weeks_path"), lib.indexOf("fn weeks_bearer"));
  ok(!fn.includes("format!"), "the URL is not built by formatting the integer");
  ok(lib.includes("value.set_sensitive(true)") && lib.includes("fn weeks_bearer"), "bearer is sensitive");
}

function rowEK17(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const lock = T.rd("src-tauri/Cargo.lock");
  const html = T.rd("src/index.html");
  want(pkg.version, "0.17.0", "package");
  want(conf.version, "0.17.0", "tauri");
  ok(/\[package\]\nname = "magneto-desktop"\nversion = "0\.17\.0"\n/.test(cargo), "cargo");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.17.0", "lock package");
  ok(lock.split('version = "0.17.0"').length - 1 === 1, "exactly one 0.17.0 lock line");
  ok(html.includes("<title>Magneto \u2014 v0.17.0</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.17.0</h1>"), "h1");
  ok(html.includes("desktop v0.17.0)"), "subtitle");
  ok(conf.app.windows.length === 1 && conf.app.windows[0].title === "Magneto \u2014 v0.17.0", "window title");
}

function rowEK18(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-energy-weeks.mjs\n"), "plain step");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-energy-weeks.mjs"), "LA step");
  ok(ci.includes("node scripts/check-energy-weeks.mjs --post-build"), "post-build step");
  ok(ci.includes("cargo test --locked energy_weeks_tests -- --test-threads=1"), "cargo filter");
  ok(ci.includes("test result: ok. 8 passed; 0 failed"), "pinned weeks count");
  ok(ci.includes("test result: ok. 167 passed; 0 failed"), "unfiltered total");
  ok(ci.includes("WEEKS_BASE: 6732ca1c310a2a3f8b68d3c96e7a497c8a626178"), "fail-on-main pin");
  ok(ci.includes("check-energy-weeks.mjs --fail-on-main --root="), "fail-on-main command");
  ok(ci.includes("EK14 FAIL EK14 no data-energy-weeks section after the months card"), "EK14 row");
  ok(ci.includes("EK15 FAIL EK15 no v1.97 energy-weeks wiring in src/main.js"), "EK15 row");
  ok(ci.includes("EK16 FAIL EK16 fetch_energy_weeks not in generate_handler!"), "EK16 row");
  ok(ci.includes("check-energy-weeks --fail-on-main: 0/3 PASS"), "0/3 line");
  const plain = ci.indexOf("- run: node scripts/check-energy-weeks.mjs\n");
  const la = ci.indexOf("- run: TZ=America/Los_Angeles node scripts/check-energy-weeks.mjs");
  const cargo = ci.indexOf("energy_weeks_tests");
  const build = ci.indexOf("cargo build --locked (app binary for the v1.85 leak scan)");
  const post = ci.indexOf("node scripts/check-energy-weeks.mjs --post-build");
  ok(plain > 0 && la > plain && cargo > la && build > cargo && post > build, "ci order");
}

function rowEK19(T) {
  const dir = path.join(T.root, "scripts/fixtures/energy-weeks-bodies");
  const sums = T.rd("scripts/fixtures/energy-weeks-bodies/SHA256SUMS");
  ok(sums.includes(WEB), "sums name the web commit");
  const lines = sums.split(/\n/).filter((l) => /^[0-9a-f]{64}  /.test(l));
  ok(lines.length === 18, "17 bodies plus PROVENANCE, got " + lines.length);
  for (const line of lines) {
    const hash = line.slice(0, 64);
    const name = line.slice(66);
    const bytes = fs.readFileSync(path.join(dir, name));
    want(sha(bytes), hash, name);
    if (BODIES[name]) want(hash, BODIES[name], "web bytes " + name);
  }
  ok(Object.keys(BODIES).length === 17, "web body count");
  const prov = T.rd("scripts/fixtures/energy-weeks-bodies/PROVENANCE.tsv");
  for (const [name, hash] of Object.entries(BODIES)) ok(prov.includes(name + "\t" + hash + "\t"), "provenance " + name);
}

function rowEK20(T) {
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
  const weeks = fs.readFileSync(path.join(srcDir, "energy-weeks.js"), "utf8");
  ok(!weeks.includes(DUMMY) && !weeks.includes(RUST_TOKEN) && !weeks.includes(LAN), "card source is clean");
  if (!POST) return "skip";
  const bin = process.env.ENERGY_WEEKS_BIN
    ? path.resolve(process.env.ENERGY_WEEKS_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

const FNS = {
  EK1: rowEK1, EK2: rowEK2, EK3: rowEK3, EK4: rowEK4, EK5: rowEK5, EK6: rowEK6, EK7: rowEK7, EK8: rowEK8, EK9: rowEK9, EK10: rowEK10,
  EK11: rowEK11, EK12: rowEK12, EK13: rowEK13, EK14: rowEK14, EK15: rowEK15, EK16: rowEK16, EK17: rowEK17, EK18: rowEK18, EK19: rowEK19, EK20: rowEK20,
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
console.log(FAIL_ON_MAIN ? "check-energy-weeks --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
