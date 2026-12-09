#!/usr/bin/env node
/**
 * CI (v1.91): desktop energy-window card, a port of magneto-web v1.90 (lib/energy-window.mjs @ 70fe70b3)
 * with N-133 (safe seq), N-134 (total clock), N-135 (slot drop guard, cargo), N-136 (T4/T6), N-137 (EW20 constructor, EW21 format).
 * Rows EW1-EW26. Plain and TZ=America/Los_Angeles end "25/25 PASS, EW16 SKIP". --post-build ends "26/26 PASS".
 * --only=EWn runs one row. --root=<dir> runs against another tree. --fail-on-main (needs --root) runs EW25,EW26 only. Built-ins only. Loopback only. No token is printed.
 * Case letters (N-137): EW20 is the constructor RangeError (paper case b). EW21 is the format RangeError (paper case c),
 * plus N-134 rows e1 (parts null / undefined / fake array) and f2 (Date.now throws).
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { makeEl } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const FAIL_ON_MAIN = ARGV.includes("--fail-on-main");
const FAIL_ON_MAIN_ROWS = ["EW25", "EW26"];
const DUMMY = "dummy-v191-not-a-token";
const RUST_TOKEN = "t-energy-window";
const LAN = ["192", "168", "68", "109"].join(".");
const MATRIX_SHA = "70521d76486472bd89d854294401c6f81349edf8ee35b552e760d1dd9f9ee9e7";
const MAIN_PREFIX_SHA = "1131296c578ff7ff2a4ff75377eff135ffbc92de31b0944e1e00b941b299af01";
const FIXTURES = ["ok-last-month", "ok-zero", "ok-tenths", "partial-late-end", "partial-late-start", "partial-late-both", "pending-this-month-open", "pending-end-yesterday-no-today", "pending-future", "unknown-missing-start", "unknown-decreased"];
const PROBE_ISO = ["2026-03-29T00:59:59Z", "2026-03-29T22:59:59Z", "2026-03-29T23:00:00Z", "2026-10-24T23:00:00Z", "2026-10-25T23:59:59Z", "2026-07-01T22:59:59Z", "2026-07-01T23:00:00Z"];
const PROBE_EXPECT = ["2026-03-29", "2026-03-29", "2026-03-30", "2026-10-25", "2026-10-25", "2026-07-01", "2026-07-02"];
const ROWS = ["EW1", "EW2", "EW3", "EW4", "EW5", "EW6", "EW7", "EW8", "EW9", "EW10", "EW11", "EW12", "EW13", "EW14", "EW15", "EW16", "EW17", "EW18", "EW19", "EW20", "EW21", "EW22", "EW23", "EW24", "EW25", "EW26"];
const EM = "\u2014";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const lf = (t) => String(t).replace(/\r\n/g, "\n");
const J = (v) => JSON.stringify(v);
const clone = (v) => JSON.parse(J(v));
const want = (got, exp, what) => { if (J(got) !== J(exp)) throw new Error(what + ": got " + J(got) + " want " + J(exp)); };
const ok = (c, what) => { if (!c) throw new Error(what || "assertion"); };
const codeOf = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "");

function tree(root) {
  const rd = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " missing");
    return fs.readFileSync(p, "utf8");
  };
  return { root, rd, fix: (n) => JSON.parse(rd("scripts/fixtures/energy-window-bodies/" + n + ".json")) };
}
const models = new Map();
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const c = { console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, TypeError, RangeError, globalThis: null };
  c.globalThis = c;
  c.window = c;
  vm.createContext(c);
  vm.runInContext(T.rd("src/energy-window.js"), c, { filename: "energy-window.js" });
  if (!c.EnergyWindow) throw new Error("window.EnergyWindow missing");
  models.set(T.root, c.EnergyWindow);
  return c.EnergyWindow;
}
function visible(card) {
  const bits = [card.title, card.pill, card.message, card.heading, card.value, card.note, card.tzNote, card.skewNote, card.hint, card.footer, card.caption, card.retention, card.customMessage, card.clockNote, card.aria];
  for (const p of card.presets || []) bits.push(p.text);
  for (const line of card.audit || []) bits.push(line);
  return bits.filter((x) => typeof x === "string").join("\n");
}
function cardOf(m, body, today) {
  const day = today || body.today;
  let s = m.stepEnergyWindow(m.createEnergyWindowState(), { type: "loading", presets: m.presets(day), today: day, selected: "lastMonth", start: body.start, end: body.end });
  s = m.stepEnergyWindow(s, { type: "result", input: { ok: true, body: m.pickEnergyWindow(body) }, start: body.start, end: body.end });
  return { state: s, card: m.buildEnergyWindowCard(s) };
}
function isU64(n) { return typeof n === "number" && Number.isSafeInteger(n) && n >= 0; }
function labelsOnly(card, m) {
  ok(card.presets.length === 4, "four presets");
  for (const p of card.presets) {
    want(p.text, m.PRESET_LABEL[p.id], "label only " + p.id);
    ok(p.disabled === true && p.pressed === false, "disabled " + p.id);
  }
}

if (ARGV.includes("--tz-probe")) {
  const dir = process.env.EW_ROOT || REPO;
  const m = model(tree(dir));
  const out = PROBE_ISO.map((iso) => {
    const today = m.lisbonToday(Date.parse(iso));
    const p = m.presets(today);
    return { today, y: p.yesterday, l7: p.last7, mo: p.monthSoFar, lm: p.lastMonth };
  });
  process.stdout.write(J(out));
  process.exit(0);
}

function rowEW1(T) {
  const m = model(T);
  const src = T.rd("src/energy-window.js");
  const html = T.rd("src/index.html");
  want(m.TITLE, "Energy in a date range \u00b7 read-only", "title");
  want(m.DATE_MIN, "2020-01-01", "min");
  want(m.DATE_MAX, "2100-12-31", "max");
  want(m.MAX_DAYS, 400, "max days");
  ok(m.CAPTION.includes("(on the 1st) Last month"), "caption cites the 1st");
  ok(html.includes(m.CAPTION), "html caption");
  ok(m.LOADING === "loading\u2026" && m.E_422.includes("HTTP 422") && m.E_OLD_API.includes("0.122.0") && m.E_CLOCK.includes("Lisbon calendar unavailable"), "fixed texts");
  ok(m.SKEW_PREFIX.includes("this app") && !m.SKEW_PREFIX.includes("browser"), "skew says this app");
  const code = codeOf(src);
  ok(!code.includes("__TAURI__") && !/\bfetch\s*\(/.test(code) && !/\bsetTimeout\b|\bsetInterval\b|visibilitychange|innerHTML|AbortController|AbortSignal/.test(code), "no tauri, fetch, timers, raw html, abort");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    ok(m.normalizeEnergyWindow(b, { start: b.start, end: b.end }).ok === true, n);
    ok(m.normalizeEnergyWindow(m.pickEnergyWindow(b), { start: b.start, end: b.end }).ok === true, n + " picked");
  }
}

function rowEW2(T) {
  const m = model(T);
  const raw = T.rd("scripts/fixtures/energy-window-bodies/parse-window-matrix.json");
  want(sha(lf(raw)), MATRIX_SHA, "matrix sha");
  want(m.DATE_RE.source, "^[0-9]{4}-[0-9]{2}-[0-9]{2}$", "ascii class");
  ok(m.DATE_RE.flags === "", "no unicode flag");
  const matrix = JSON.parse(raw);
  ok(matrix.rows.length === 448, "448 rows");
  for (const row of matrix.rows) {
    const g = m.validateRange(row.start, row.end);
    if (row.ok) { if (!g.ok || g.start !== row.norm_start || g.end !== row.norm_end) throw new Error("matrix ok " + row.start); }
    else if (g.ok || g.reason !== row.reason) throw new Error("matrix " + row.start + ".." + row.end + " py " + row.reason + " js " + (g.ok ? "ok" : g.reason));
  }
  const junk = ["", " ", "2026-11-01\n", "\u0662\u0660\u0662\u0666-\u0661\u0661-\u0660\u0661", "\uff12\uff10\uff12\uff16-11-01", "2026-1-01", "2026-02-30"];
  for (const s of junk) want(m.validateRange(s, "2026-11-30").reason, "bad date", "non-route " + J(s));
  want(m.customForm("", "").message, "enter both dates", "empty form");
  want(m.validateRange("0001-01-01", "0001-01-02").reason, "date out of bounds", "year 0001");
  want(m.validateRange("0099-12-31", "0099-12-31").reason, "date out of bounds", "year 0099");
  ok(m.validateRange("2020-01-01", m.addDays("2020-01-01", 399)).ok === true, "400 days");
  want(m.validateRange("2020-01-01", m.addDays("2020-01-01", 400)).reason, "period too long", "401 days");
  want(m.validateRange("2026-02-02", "2026-02-01").reason, "end before start", "order");
}

function probe(root, tz) {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--tz-probe"], {
    env: { ...process.env, TZ: tz, EW_ROOT: root },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error("tz probe " + tz + " " + (r.stderr || r.stdout));
  return r.stdout;
}
function rowEW3(T) {
  const m = model(T);
  for (let i = 0; i < PROBE_ISO.length; i++) want(m.lisbonToday(Date.parse(PROBE_ISO[i])), PROBE_EXPECT[i], PROBE_ISO[i]);
  const zones = ["UTC", "America/Los_Angeles", "Asia/Tokyo", "Pacific/Kiritimati"];
  const dumps = zones.map((tz) => probe(T.root, tz));
  ok(dumps.every((d) => d === dumps[0] && d.length > 50), "presets identical across four zones");
  const dec6 = m.presets("2026-12-06");
  want(dec6.yesterday.end, "2026-12-05", "yesterday");
  want(m.inclusiveDays(dec6.last7.start, dec6.last7.end), 7, "last 7");
  ok(dec6.last7.end < "2026-12-06" && dec6.monthSoFar.end < "2026-12-06" && dec6.lastMonth.end < "2026-12-06", "end before today");
  const first = m.presets("2026-12-01");
  ok(first.monthSoFar.disabled === true && first.monthSoFar.start === null, "disabled on the 1st");
  want(first.lastMonth.start, "2026-11-01", "last month on the 1st");
  want(first.lastMonth.end, "2026-11-30", "last month end on the 1st");
  const dec2 = m.presets("2026-12-02");
  want(dec2.yesterday.start, dec2.monthSoFar.start, "2 Dec shared start");
  want(dec2.yesterday.end, dec2.monthSoFar.end, "2 Dec shared end");
  const dec8 = m.presets("2026-12-08");
  want(dec8.last7.start, dec8.monthSoFar.start, "8 Dec shared start");
  want(m.presets("2026-01-01").last7.start, "2025-12-25", "year cross");
  want(m.presets("2028-03-01").yesterday.start, "2028-02-29", "leap");
}

function rowEW4(T) {
  const m = model(T);
  const a = cardOf(m, T.fix("ok-last-month"));
  const z = cardOf(m, T.fix("ok-zero"));
  const t = cardOf(m, T.fix("ok-tenths"));
  want(a.card.value, "175.0 kWh", "175");
  want(z.card.value, "0.0 kWh", "zero");
  want(t.card.value, "175.1 kWh", "tenths");
  want(a.state.data.kwh, T.fix("ok-last-month").kwh, "keeps api kwh");
  want(a.card.note, m.OK_NOTE, "ok note");
  ok(a.card.heading.includes("30 calendar days") && a.card.heading.includes("1 Nov 2026"), "heading");
  const src = codeOf(T.rd("src/energy-window.js"));
  const fn = src.slice(src.indexOf("function valueOf"), src.indexOf("function lateSide"));
  ok(fn.includes("kwh.toFixed(1)") && !/wh\s*\/\s*1000/.test(fn), "does not recompute from wh");
}
function rowEW5(T) {
  const m = model(T);
  const end = cardOf(m, T.fix("partial-late-end")).card;
  const start = cardOf(m, T.fix("partial-late-start")).card;
  const both = cardOf(m, T.fix("partial-late-both")).card;
  const pending = cardOf(m, T.fix("pending-this-month-open")).card;
  const unknown = cardOf(m, T.fix("unknown-missing-start")).card;
  ok(end.value.includes("175.0 kWh (partial)"), "partial marker");
  ok(end.note.includes("late (end)") && end.tone === "amber", "end side");
  ok(start.note.includes("late (start)") && both.note.includes("late (both)"), "sides");
  want(pending.value, EM, "pending dash");
  want(unknown.value, EM, "unknown dash");
  ok(!pending.value.includes("0") && !unknown.value.includes("0") && !visible(pending).includes("0.0") && !visible(unknown).includes("0.0"), "no zero");
}
function rowEW6(T) {
  const m = model(T);
  const open = cardOf(m, T.fix("pending-this-month-open")).card;
  const yest = cardOf(m, T.fix("pending-end-yesterday-no-today")).card;
  const future = cardOf(m, T.fix("pending-future")).card;
  const missing = cardOf(m, T.fix("unknown-missing-start"));
  ok(open.note.includes("Not closed yet") && open.note.includes("7 Dec 2026"), "open sentence");
  ok(yest.note.includes("Waiting for today's midnight reading"), "yesterday sentence");
  ok(future.note.includes("Starts in the future"), "future");
  ok(!open.note.toLowerCase().includes("late"), "pending does not say late");
  const line = missing.card.audit.find((l) => l.startsWith("start reading"));
  want(line, "start reading: not stored", "null snap");
  ok(visible(missing.card).includes("oldest stored reading:") && !visible(missing.card).includes("on time"), "oldest stored");
  const dec = cardOf(m, T.fix("unknown-decreased")).card;
  ok(dec.note.includes("counter went down") && dec.value === EM, "decreased");
  const skewBody = clone(T.fix("ok-last-month"));
  const card = m.buildEnergyWindowCard(m.stepEnergyWindow(m.stepEnergyWindow(m.createEnergyWindowState(), {
    type: "loading", presets: m.presets("2026-12-07"), today: "2026-12-07", selected: "lastMonth", start: skewBody.start, end: skewBody.end,
  }), { type: "result", input: { ok: true, body: m.pickEnergyWindow(skewBody) }, start: skewBody.start, end: skewBody.end }));
  ok(card.skewNote && card.skewNote.startsWith("dates were computed by this app"), "skew this app");
}
function rowEW7(T) {
  const m = model(T);
  const base = clone(T.fix("unknown-decreased"));
  for (const reason of ["<img src=x onerror=alert(9)>", "constructor", "__proto__"]) {
    const b = clone(base);
    b.reason = reason;
    b.tz = "Pacific/NotLisbon" + reason;
    b.source = reason;
    b.extra = reason;
    const n = m.normalizeEnergyWindow(b, { start: b.start, end: b.end });
    ok(n.ok === true && n.view.reason === null, "dropped " + reason);
    const card = m.buildEnergyWindowCard(m.stepEnergyWindow(m.stepEnergyWindow(m.createEnergyWindowState(), {
      type: "loading", presets: m.presets(b.today), today: b.today, selected: "lastMonth", start: b.start, end: b.end,
    }), { type: "result", input: { ok: true, body: b }, start: b.start, end: b.end }));
    const text = visible(card);
    ok(!text.includes(reason) && !text.includes("<img") && !text.includes("constructor") && !text.includes("__proto__") && !text.includes("NotLisbon"), "hostile absent");
    ok(text.includes(m.TZ_NOTE), "fixed tz note");
  }
}
function rowEW8(T) {
  const m = model(T);
  const req = { start: "2026-11-01", end: "2026-11-30" };
  const edit = (name, fn) => { const b = clone(T.fix(name)); fn(b); return b; };
  const tenths = edit("ok-last-month", (b) => { b.wh = 175040; b.kwh = 175.04; b.snap_end.wh = b.snap_start.wh + 175040; });
  const tie = edit("ok-last-month", (b) => { b.kwh = 175.1; });
  const cases = [
    ["I1-null", null, req],
    ["I1-key", edit("ok-last-month", (b) => { delete b.kwh; }), req],
    ["I2-echo", T.fix("ok-last-month"), { start: "2026-11-01", end: "2026-11-29" }],
    ["I2-days", edit("ok-last-month", (b) => { b.days = 31; }), req],
    ["I3-pending", edit("pending-this-month-open", (b) => { b.status = "in_progress"; }), { start: "2026-12-01", end: "2026-12-06" }],
    ["I3-unknown", edit("unknown-missing-start", (b) => { b.status = "in_progress"; b.reason = null; }), req],
    ["I4-today", edit("ok-last-month", (b) => { b.today = "2026-13-01"; }), req],
    ["I4-asof", edit("ok-last-month", (b) => { b.as_of = "yesterday"; }), req],
    ["I4-late", edit("pending-this-month-open", (b) => { b.late = "no"; }), { start: "2026-12-01", end: "2026-12-06" }],
    ["I5", tenths, req],
    ["I6", tie, req],
    ["I7-pending", edit("pending-this-month-open", (b) => { b.reason = "x"; }), { start: "2026-12-01", end: "2026-12-06" }],
    ["I7-ok", edit("ok-last-month", (b) => { b.reason = "x"; }), req],
    ["I8-ok", edit("ok-last-month", (b) => { b.late = true; }), req],
    ["I8-partial", edit("partial-late-end", (b) => { b.late = false; }), req],
    ["I8-none", edit("partial-late-end", (b) => { b.snap_start.late = false; b.snap_end.late = false; }), req],
    ["I9-wh", edit("ok-last-month", (b) => { b.wh = 175100; b.kwh = 175.1; }), req],
    ["I9-date", edit("ok-last-month", (b) => { b.snap_end.date = "2026-12-02"; }), req],
    ["I10-t", edit("pending-this-month-open", (b) => { b.snap_start.t = "noon"; }), { start: "2026-12-01", end: "2026-12-06" }],
    ["I10-neg", edit("pending-this-month-open", (b) => { b.snap_start.wh = -1; }), { start: "2026-12-01", end: "2026-12-06" }],
    ["I11-count", edit("ok-last-month", (b) => { b.snapshots.count = 0; }), req],
    ["I11-span", edit("ok-last-month", (b) => { b.snapshots.last_day = "2026-12-07"; }), req],
    ["schema", edit("ok-last-month", (b) => { b.schema_version = 2; }), req],
    ["null-kwh", edit("ok-last-month", (b) => { b.kwh = null; }), req],
    ["kwh-string", edit("ok-last-month", (b) => { b.kwh = "175.0"; }), req],
  ];
  for (const [name, body, r] of cases) {
    const got = m.normalizeEnergyWindow(body, r);
    ok(got.ok === false, name + " rejected");
    if (name === "schema") want(got.error, m.E_SCHEMA, "schema");
    else want(got.error, m.E_BAD, name);
    ok(!J(got).includes("175.0"), name + " has no number");
  }
}
function rowEW9(T) {
  const m = model(T);
  const map = (reason, code, body) => m.fromInvoke({ code, body: body === undefined ? null : body, reason });
  want(map("unauthorized", 401).code, 401, "401 code");
  ok(!map("unauthorized", 401).error, "401 carries code only");
  want(m.safeError(map("unauthorized", 401)), m.UNAUTH, "401 text");
  want(map("not_found", 404).error, m.E_OLD_API, "404");
  want(map("http_error", 422).error, m.E_422, "422");
  ok(!J(map("http_error", 422)).includes("bad date") && !J(map("http_error", 422)).includes("<img"), "422 detail absent");
  want(map("http_error", 400).error, m.E_400, "400");
  want(map("wait", 503).error, m.E_WAIT, "wait");
  want(map("tz", 503).error, m.E_TZ, "tz");
  want(map("http_error", 503).error, "energy window unavailable (HTTP 503)", "other 503");
  want(map("http_error", 500).error, "energy window unavailable (HTTP 500)", "500");
  want(map("timeout", null).error, m.E_TIMEOUT, "timeout");
  want(map("unreachable", null).error, m.E_UNREACH, "unreachable");
  want(map("token_unset", null).kind, "token_unset", "token");
  want(m.safeError(map("token_unset", null)), m.TOKEN_UNSET, "token text");
  want(map("bad_json", 200).error, m.E_BAD, "bad json");
  want(map("bad_payload", 200).error, m.E_BAD, "bad payload");
  want(map("invalid_range", null).error, m.E_BAD, "invalid range");
  ok(map("superseded", null).superseded === true && !map("superseded", null).error, "superseded is not an error");
  want(map("nope", 200).error, m.E_UNREACH, "unknown reason");
  const st = m.stepEnergyWindow(m.createEnergyWindowState(), { type: "loading", presets: m.presets("2026-12-06"), today: "2026-12-06", selected: "lastMonth", start: "2026-11-01", end: "2026-11-30" });
  const kept = m.stepEnergyWindow(st, { type: "result", input: map("superseded", null), start: "2026-11-01", end: "2026-11-30" });
  ok(kept.phase === "loading", "superseded does not change the card");
}
function rowEW10(T) {
  const m = model(T);
  const main = T.rd("src/main.js");
  const lib = T.rd("src-tauri/src/lib.rs");
  const src = T.rd("src/energy-window.js");
  const invoke = main.match(/invoke\("fetch_energy_window", \{([^}]*)\}\)/);
  ok(!!invoke, "invoke present");
  want([...invoke[1].matchAll(/(\w+)\s*:/g)].map((x) => x[1]), ["start", "end", "seq"], "exactly three keys");
  want((main.match(/invoke\("fetch_energy_window"/g) || []).length, 1, "one invoke");
  ok(lib.includes("fetch_energy_window,") || lib.includes("fetch_energy_window\n"), "registered");
  ok(/fetch_energy_window,?/.test(lib.slice(lib.indexOf("generate_handler!"), lib.indexOf(".run("))), "in the handler list");
  const lines = main.split(/\r?\n/);
  const boot = lines.findIndex((l) => l.trim() === "startMonthsCost();");
  ok(boot > 0 && lines[boot + 1].trim() === "startEnergyWindow();", "boot directly after startMonthsCost");
  const fn = lines.findIndex((l) => l === "function startMonthsCost() {");
  const close = lines.findIndex((l, i) => i > fn && l === "}");
  ok(close > fn && lines[close + 1] === "" && lines[close + 2].startsWith("// v1.91") && lines.slice(close, close + 8).some((l) => l === "function startEnergyWindow() {"), "function after startMonthsCost");
  const cite = Number((src.match(/seq guard line (\d+)/) || [])[1]);
  const at = src.split("\n").findIndex((l) => l.includes("function seqBase"));
  want(cite, at + 1, "seq guard cite");
  ok(src.split("\n")[at].includes("function seqBase") && src.split("\n")[at + 2].includes("Number.isSafeInteger"), "guard after the multiply");
  for (const clock of [NaN, 9e15, -1]) {
    const base = m.seqBase(clock);
    const seqs = [1, 2, 3].map((id) => base + id);
    ok(seqs.every(isU64) && seqs[0] < seqs[1] && seqs[1] < seqs[2] && seqs[2] < 2 ** 53, "safe seq " + clock);
  }
  const sane = m.seqBase(Date.UTC(2026, 11, 6, 12, 0, 0));
  ok(isU64(sane) && sane > 0 && isU64(sane + 3) && sane + 1 < sane + 2, "sane base increases");
}
function rowEW11(T) {
  const m = model(T);
  const src = codeOf(T.rd("src/energy-window.js"));
  const issue = src.slice(src.indexOf("async function issue"));
  const guardAt = issue.indexOf("if (id !== seq || stopped) return;");
  const mapAt = issue.indexOf("if (threw)");
  ok(guardAt > 0 && mapAt > guardAt, "seq check before error mapping");
  ok(!/\bsetTimeout\b|\bsetInterval\b|visibilitychange/.test(src), "no timers in the file");
  const origT = globalThis.setTimeout, origI = globalThis.setInterval;
  let timers = 0;
  globalThis.setTimeout = (...a) => { timers += 1; return origT(...a); };
  globalThis.setInterval = (...a) => { timers += 1; return origI(...a); };
  const body = m.pickEnergyWindow(T.fix("ok-last-month"));
  const zero = m.pickEnergyWindow(T.fix("ok-zero"));
  try {
    const calls = [];
    const held = [];
    const cards = [];
    const ctrl = m.createEnergyWindowController({
      nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
      fetchFn: (s, e) => new Promise((resolve) => { calls.push([s, e]); held.push(resolve); }),
      onCard: (c) => cards.push(c),
    });
    const p = ctrl.start();
    return Promise.resolve().then(async () => {
      want(calls.length, 1, "mount once");
      want(calls[0][0] + ".." + calls[0][1], "2026-11-01..2026-11-30", "last month");
      const again = ctrl.select("lastMonth");
      want(calls.length, 1, "same preset+range is a no-op");
      const moved = ctrl.select("yesterday");
      want(calls.length, 2, "other preset requests");
      held[0]({ ok: true, body: body });
      await p;
      held[1]({ ok: true, body: zero });
      await moved;
      await again;
      ok(cards[cards.length - 1].value === "0.0 kWh", "older result dropped");
      ok(!cards.some((c) => visible(c).includes("energy window timeout")), "older timeout is not shown");
      const dec2Calls = [];
      const dec2 = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-02T12:00:00Z"),
        fetchFn: async (s, e) => { dec2Calls.push(s + ".." + e); return { ok: true, body: m.pickEnergyWindow(T.fix("ok-zero")) }; },
        onCard: () => {},
      });
      await dec2.start();
      await dec2.select("yesterday");
      await dec2.select("monthSoFar");
      ok(dec2Calls.length === 3, "2 Dec same dates, other preset, is a new request " + J(dec2Calls));
      const dec8Calls = [];
      const dec8 = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-08T12:00:00Z"),
        fetchFn: async () => { dec8Calls.push(1); return { ok: true, body }; },
        onCard: () => {},
      });
      await dec8.start();
      await dec8.select("last7");
      await dec8.select("monthSoFar");
      ok(dec8Calls.length === 3, "8 Dec same dates still request");
      const rejects = [];
      const timeoutCards = [];
      const tCtrl = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
        fetchFn: () => new Promise((resolve, reject) => { rejects.push(reject); }),
        onCard: (c) => timeoutCards.push(c),
      });
      const tStart = tCtrl.start();
      await Promise.resolve();
      const tNext = tCtrl.select("yesterday");
      await Promise.resolve();
      const err = new Error("t"); err.name = "TimeoutError";
      rejects[0](err);
      rejects[1]({ ok: true, body: zero });
      await tStart;
      await tNext;
      ok(!timeoutCards.some((c) => visible(c).includes("energy window timeout")), "supersede before the timeout mapping");
      const dayBody = clone(T.fix("ok-zero"));
      dayBody.today = "2026-12-02";
      dayBody.start = "2026-12-01";
      dayBody.end = "2026-12-01";
      dayBody.snap_start.date = "2026-12-01";
      dayBody.snap_start.t = "2026-12-01T00:00:00+00:00";
      dayBody.snap_end.date = "2026-12-02";
      dayBody.snap_end.t = "2026-12-02T00:00:00+00:00";
      dayBody.snapshots.first_day = "2026-12-01";
      dayBody.snapshots.last_day = "2026-12-02";
      const sameCards = [];
      const sameHeld = [];
      const sameCtrl = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-02T12:00:00Z"),
        fetchFn: () => new Promise((resolve, reject) => { sameHeld.push({ resolve, reject }); }),
        onCard: (c) => sameCards.push(c),
      });
      const sameStart = sameCtrl.start();
      await Promise.resolve();
      const sameYest = sameCtrl.select("yesterday");
      await Promise.resolve();
      const sameNext = sameCtrl.select("monthSoFar");
      await Promise.resolve();
      const terr = new Error("t"); terr.name = "TimeoutError";
      sameHeld[1].reject(terr);
      sameHeld[2].resolve({ ok: true, body: m.pickEnergyWindow(dayBody) });
      sameHeld[0].resolve({ ok: true, body });
      await sameStart;
      await sameYest;
      await sameNext;
      ok(!sameCards.some((c) => visible(c).includes("energy window timeout")), "same-range older timeout is dropped");
      ok(sameCards[sameCards.length - 1].value === "0.0 kWh", "same-range newer result wins");
      const dropCards = [];
      const drop = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
        fetchFn: async () => ({ ok: false, code: 0, error: m.E_UNREACH }),
        onCard: (c) => dropCards.push(c),
      });
      await drop.start();
      ok(dropCards[dropCards.length - 1].stateKey === "error" && !visible(dropCards[dropCards.length - 1]).includes("175.0"), "error drops the number");
      const stopped = [];
      let rel;
      const stopC = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
        fetchFn: () => new Promise((resolve) => { rel = resolve; }),
        onCard: (c) => stopped.push(c),
      });
      const sp = stopC.start();
      stopC.stop();
      rel({ ok: true, body });
      await sp;
      ok(!stopped.some((c) => c.value === "175.0 kWh"), "stop drops the result");
      want(timers, 0, "zero timers");
    });
  } finally {
    globalThis.setTimeout = origT;
    globalThis.setInterval = origI;
  }
}

function queryAll(root, sel) {
  const all = [];
  const walk = (n) => { all.push(n); for (const c of n.children || []) walk(c); };
  walk(root);
  return all.filter((n) => {
    if (sel.startsWith(".")) return String(n.className || "").split(/\s+/).includes(sel.slice(1));
    if (sel.startsWith("#")) return (n.attrs && n.attrs.id) === sel.slice(1);
    const attr = sel.match(/^\[([^\]=]+)(?:="([^"]*)")?\]$/);
    if (!attr) return false;
    const v = n.getAttribute ? n.getAttribute(attr[1]) : null;
    return attr[2] === undefined ? v != null : v === attr[2];
  });
}
function hostOf() {
  const log = [];
  const doc = { activeElement: null, createElement: (tag) => makeEl(tag, log) };
  const host = makeEl("section", log);
  host.ownerDocument = doc;
  host.querySelector = (sel) => queryAll(host, sel)[0] || null;
  host.querySelectorAll = (sel) => queryAll(host, sel);
  const add = (node) => { node.ownerDocument = doc; if (!node.focus) node.focus = (opts) => { doc.focusOpts = opts; doc.focused = node; doc.focusN = (doc.focusN || 0) + 1; }; host.appendChild(node); return node; };
  add(makeEl("p", log)).className = "ew-caption";
  const presets = add(makeEl("div", log));
  presets.className = "ew-presets";
  for (const id of ["yesterday", "last7", "monthSoFar", "lastMonth"]) {
    const b = makeEl("button", log);
    b.setAttribute("data-preset", id);
    b.focus = (opts) => { doc.focusOpts = opts; doc.focused = b; doc.focusN = (doc.focusN || 0) + 1; };
    presets.appendChild(b);
  }
  const custom = add(makeEl("details", log));
  custom.setAttribute("data-custom", "");
  custom.open = true;
  const from = makeEl("input", log); from.setAttribute("id", "ew-from"); from.value = ""; custom.appendChild(from);
  const to = makeEl("input", log); to.setAttribute("id", "ew-to"); to.value = ""; custom.appendChild(to);
  const apply = makeEl("button", log); apply.setAttribute("data-apply", ""); custom.appendChild(apply);
  const msg = makeEl("p", log); msg.className = "ew-custom-msg"; custom.appendChild(msg);
  const ret = makeEl("p", log); ret.className = "ew-retention"; custom.appendChild(ret);
  const result = add(makeEl("div", log));
  result.className = "ew-result";
  result.focus = (opts) => { doc.focusOpts = opts; doc.focused = result; doc.focusN = (doc.focusN || 0) + 1; };
  const again = add(makeEl("button", log));
  again.setAttribute("data-again", "");
  again.focus = (opts) => { doc.focusOpts = opts; doc.focused = again; doc.focusN = (doc.focusN || 0) + 1; };
  const auditD = add(makeEl("details", log));
  auditD.setAttribute("data-audit", "");
  auditD.open = true;
  const audit = makeEl("div", log); audit.className = "ew-audit"; auditD.appendChild(audit);
  return { host, doc, log, buttons: presets.children, from, to, apply, result, again, custom, auditD };
}
function rowEW12(T) {
  const m = model(T);
  const src = codeOf(T.rd("src/energy-window.js"));
  const renderSrc = src.slice(src.indexOf("function renderEnergyWindowCard"));
  const day = "2026-12-06";
  const states = {
    ok: cardOf(m, T.fix("ok-last-month"), day).card,
    partial: cardOf(m, T.fix("partial-late-end"), day).card,
    pending: cardOf(m, T.fix("pending-this-month-open"), day).card,
    unknown: cardOf(m, T.fix("unknown-missing-start"), day).card,
    waiting: m.buildEnergyWindowCard(m.stepEnergyWindow(m.createEnergyWindowState(), { type: "result", input: m.mapEnergyWindowHttp(503, "no energy snapshots yet"), start: "2026-11-01", end: "2026-11-30" })),
    error: m.buildEnergyWindowCard(m.stepEnergyWindow(m.createEnergyWindowState(), { type: "result", input: m.mapEnergyWindowHttp(500), start: "2026-11-01", end: "2026-11-30" })),
    unauth: m.buildEnergyWindowCard(m.stepEnergyWindow(m.createEnergyWindowState(), { type: "result", input: m.mapEnergyWindowHttp(401), start: "2026-11-01", end: "2026-11-30" })),
    loading: m.buildEnergyWindowCard(m.stepEnergyWindow(m.createEnergyWindowState(), { type: "loading", presets: m.presets(day), today: day, selected: "lastMonth", start: "2026-11-01", end: "2026-11-30" })),
    idle: m.buildEnergyWindowCard(m.createEnergyWindowState()),
    invalid: m.buildEnergyWindowCard({ ...m.createEnergyWindowState(), phase: "invalid", presets: m.presets("2026-12-01"), today: "2026-12-01" }),
  };
  const h = hostOf();
  const ids = { buttons: h.buttons.slice(), from: h.from, to: h.to, apply: h.apply, custom: h.custom, audit: h.auditD, result: h.result };
  let focusBefore = 0;
  for (const [key, card] of Object.entries(states)) {
    for (const k of Object.keys(card)) if (/aria/i.test(k)) ok(renderSrc.includes("card." + k), "renderer reads " + k);
    h.doc.activeElement = key === "loading" ? h.again : null;
    focusBefore = h.doc.focusN || 0;
    m.renderEnergyWindowCard(h.host, card);
    ok(h.buttons.every((b, i) => b === ids.buttons[i]), key + " same buttons");
    ok(h.from === ids.from && h.to === ids.to && h.apply === ids.apply && h.custom === ids.custom && h.auditD === ids.audit && h.result === ids.result, key + " same controls");
    ok(h.custom.open === true && h.auditD.open === true, key + " details untouched");
    ok((h.result.writes || 0) >= 1, key + " result replaced");
    ok(h.result.getAttribute("aria-label") === card.aria, key + " aria consumed");
    ok(h.result.getAttribute("aria-live") === "polite" && h.result.getAttribute("aria-busy") === (card.busy ? "true" : "false"), key + " live");
    ok(h.log.length === 0, key + " no raw html");
    if (key === "loading") ok((h.doc.focusN || 0) > focusBefore && h.doc.focused === h.result && h.doc.focusOpts && h.doc.focusOpts.preventScroll === true, "F1 focus handoff");
    if (key === "ok") ok((h.doc.focusN || 0) === focusBefore, "F2 no focus change");
  }
  ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(renderSrc), "renderer source");
}
function rowEW13(T) {
  const html = T.rd("src/index.html");
  const L = html.split(/\r?\n/);
  const at = (re) => L.findIndex((l) => re.test(l));
  const iMyst = at(/aria-label="Mystique"/);
  const iMid = at(/id="midnights"/);
  const iCard = at(/id="energy-window"/);
  const iEnd = L.findIndex((l, i) => i > iMyst && /^\s*<\/details>$/.test(l));
  ok(iMyst >= 0 && iMid > iMyst && iCard > iMid && iEnd > iCard, "after midnights inside Mystique");
  ok(html.includes('id="ew-from"') && html.includes('id="ew-to"') && html.includes('for="ew-from"') && html.includes('for="ew-to"'), "labels");
  ok(html.includes('min="2020-01-01"') && html.includes('max="2100-12-31"'), "min max");
  const block = L.slice(iCard, L.findIndex((l, i) => i > iCard && /^\s*<\/section>$/.test(l)) + 1).join("\n");
  ok(/<details data-custom>/.test(block) && !/<details[^>]*\sopen/.test(block), "details closed");
  ok(!/\sstyle=/.test(block) && !/<form\b|<img\b/.test(block), "no style form img");
  const sc = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const iE = sc.indexOf("energy-window.js");
  ok(iE > 0 && sc[iE - 1] === "integrity-card.js" && sc[iE + 1] === "months-cost.js" && sc[iE + 2] === "midnights.js" && sc[iE + 3] === "main.js", "script order");
}
function rowEW14(T) {
  const main = lf(T.rd("src/main.js"));
  const lines = main.split("\n");
  const head = lines.slice(0, 1866).join("\n");
  want(sha(head), MAIN_PREFIX_SHA, "main.js 1-1866");
  ok(!/startEnergyWindow\(\)/.test(lines.slice(0, 1866).join("\n")), "boot is after the frozen prefix");
  const tick = main.slice(0, main.indexOf("window.addEventListener(\"DOMContentLoaded\""));
  ok(!tick.includes("startEnergyWindow") && !tick.includes("fetch_energy_window"), "not in the tick or Refresh");
  const summary = T.rd("src/index.html").slice(0, T.rd("src/index.html").indexOf('id="energy-window"'));
  ok(!summary.slice(summary.lastIndexOf("<summary>")).includes("energy window"), "not in the group summary");
  const fnAt = lines.findIndex((l) => l === "function startEnergyWindow() {");
  const loadshed = lines.findIndex((l) => l === "function startSentinelLoadshedSummary() {");
  const endMark = lines.findIndex((l) => l.includes("v1.66 energy-months wiring begin"));
  ok(fnAt > 0 && fnAt < loadshed && loadshed < endMark, "function before the v1.66 block");
}
function rowEW15(T) {
  const ci = T.rd(".github/workflows/ci.yml").split(/\r?\n/).map((l) => l.trim());
  const idx = (s) => ci.indexOf(s);
  const iPlain = idx("- run: node scripts/check-energy-window.mjs");
  const iTz = idx("- run: TZ=America/Los_Angeles node scripts/check-energy-window.mjs");
  const iCargo = idx("- name: cargo test --locked (energy window, v1.91)");
  const iBuild = idx("- name: cargo build --locked (app binary for the v1.85 leak scan)");
  const iPost = idx("- run: node scripts/check-energy-window.mjs --post-build");
  const iAged = idx('node "$aged/scripts/check-energy-window.mjs"');
  const iAgedPost = idx('ENERGY_WINDOW_BIN="$GITHUB_WORKSPACE/src-tauri/target/debug/magneto-desktop" node "$aged/scripts/check-energy-window.mjs" --post-build');
  ok(iPlain > 0 && iTz > iPlain && iCargo > iTz && iBuild > iCargo && iPost > iBuild && iAged > iPost && iAgedPost > iAged, "ci order");
  ok(ci.some((l) => l.includes("test result: ok. 16 passed; 0 failed")), "filtered 16");
  const pins = [
    ".github/workflows/ci.yml",
    "scripts/check-days-catchup.mjs",
    "scripts/check-days-range.mjs",
    "scripts/check-dht-stats.mjs",
    "scripts/check-integrity-card.mjs",
    "scripts/check-leaves-age.mjs",
    "scripts/check-link-health.mjs",
    "scripts/check-midnights.mjs",
    "scripts/check-months-cost.mjs",
  ];
  for (const rel of pins) ok(T.rd(rel).includes("159 passed") || T.rd(rel).includes("UNFILTERED = 159"), "159 in " + rel);
  ok(!T.rd(".github/workflows/ci.yml").includes("143 passed"), "old pin gone");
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
function rowEW16(T) {
  if (!POST) return "skip";
  const bin = process.env.ENERGY_WINDOW_BIN
    ? path.resolve(process.env.ENERGY_WINDOW_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary missing");
  const srcDir = path.join(T.root, "src");
  const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
  let lan = 0;
  for (const f of walk(srcDir)) if (fs.readFileSync(f).includes(LAN)) lan += 1;
  ok(lan === 0, "LAN default in src/");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy in the binary");
  return "pass";
}
function rowEW17(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const cap = JSON.parse(T.rd("src-tauri/capabilities/default.json"));
  want(pkg.version, "0.16.0", "package");
  want(conf.version, "0.16.0", "tauri");
  ok(/version = "0\.16\.0"/.test(cargo), "cargo");
  want(conf.app.security.csp["connect-src"], "ipc: http://ipc.localhost", "csp");
  ok(J(cap.permissions) === J(["core:default"]) && !cap.remote, "capabilities");
  ok(T.rd("src/index.html").includes("Magneto — v0.16.0"), "title");
  const deps = cargo.slice(cargo.indexOf("[dependencies]"), cargo.indexOf("[profile"));
  for (const name of deps.match(/^([a-z0-9_-]+) =/gm).map((s) => s.split(" ")[0])) {
    ok(["tauri", "serde", "serde_json", "reqwest", "dotenvy", "tokio"].includes(name), "dep " + name);
  }
}
function rowEW18(T) {
  const m = model(T);
  const g = JSON.parse(T.rd("scripts/fixtures/energy-window-golden.json"));
  want(g.web_sha, "70fe70b33f768ca21f771293bef1182ec3ce761f", "web sha");
  ok(g.web_caption !== m.CAPTION && m.CAPTION.includes("(on the 1st)"), "caption divergence");
  ok(g.web_skew.includes("this browser") && m.SKEW_PREFIX.includes("this app"), "skew divergence");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(m.normalizeEnergyWindow(b, { start: b.start, end: b.end }), g.inputs[n], "norm " + n);
    want(m.pickEnergyWindow(b), g.picks[n], "pick " + n);
    const card = cardOf(m, b).card;
    const exp = clone(g.cards[n]);
    exp.caption = m.CAPTION;
    const got = clone(card);
    delete got.clockNote;
    want(got, exp, "card " + n);
  }
  for (const [day, exp] of Object.entries(g.presets)) want(m.presets(day), exp, "preset " + day);
}
async function clockCase(T, arm, restore) {
  const m = model(T);
  const body = m.pickEnergyWindow(T.fix("ok-last-month"));
  const sane = () => Date.parse("2026-12-06T12:00:00Z");
  let clock = sane;
  const setClock = (fn) => { clock = fn; };
  const seqs = [];
  const calls = [];
  const cards = [];
  const states = [];
  let ctrl;
  try {
    arm(setClock);
    ctrl = m.createEnergyWindowController({
      nowFn: () => clock(),
      fetchFn: (s, e, seq) => {
        if (!isU64(seq)) return Promise.reject(new Error("bad seq"));
        seqs.push(seq);
        calls.push([s, e, seq]);
        return Promise.resolve({ ok: true, body });
      },
      onCard: (c, st) => { cards.push(c); states.push(st); },
    });
    await Promise.resolve(ctrl.start());
    ok(cards.length >= 1 && cards[cards.length - 1].stateKey === "error" && cards[cards.length - 1].message === m.E_CLOCK, "start resolves to the clock text");
    labelsOnly(cards[cards.length - 1], m);
    want(calls.length, 0, "no request at start");
    await Promise.resolve(ctrl.select("yesterday"));
    await Promise.resolve(ctrl.again());
    want(calls.length, 0, "select and again send nothing");
    ok(states[states.length - 1].inflight === null, "inflight cleared");
    ctrl.setCustom("2026-11-01", "2026-11-30");
    await Promise.resolve(ctrl.apply());
    want(calls.length, 1, "custom Apply is enabled and sends a request");
    ok(isU64(calls[0][2]), "custom seq is a u64");
    ok(cards[cards.length - 1].value === "175.0 kWh" && cards[cards.length - 1].clockNote === m.E_CLOCK, "number plus the clock note");
    clock = sane;
    if (restore) restore();
    const good = [];
    const goodCalls = [];
    const g = m.createEnergyWindowController({
      nowFn: () => clock(),
      fetchFn: (s, e, seq) => {
        if (!isU64(seq)) return Promise.reject(new Error("bad seq"));
        goodCalls.push(seq);
        return Promise.resolve({ ok: true, body });
      },
      onCard: (c) => good.push(c),
    });
    await g.start();
    ok(goodCalls.length === 1 && good[good.length - 1].presets.some((p) => p.disabled === false), "good load enables presets");
    arm(setClock);
    const nAfter = goodCalls.length;
    await Promise.resolve(g.again());
    ok(goodCalls.length === nAfter, "again after a good load sends no request");
    ok(good[good.length - 1].message === m.E_CLOCK, "again after a good load shows the fixed text");
    labelsOnly(good[good.length - 1], m);
    clock = sane;
    if (restore) restore();
    const held = [];
    const heldStates = [];
    const heldCalls = [];
    let release;
    const h = m.createEnergyWindowController({
      nowFn: () => clock(),
      fetchFn: (s, e, seq) => {
        if (!isU64(seq)) return Promise.reject(new Error("bad seq"));
        heldCalls.push([s, e, seq]);
        if (heldCalls.length === 2) return new Promise((res) => { release = res; });
        return Promise.resolve({ ok: true, body });
      },
      onCard: (c, st) => { held.push(c); heldStates.push(st); },
    });
    await h.start();
    h.setCustom("2026-11-01", "2026-11-30");
    const pending = h.apply();
    await Promise.resolve();
    ok(heldStates[heldStates.length - 1].inflight && heldStates[heldStates.length - 1].inflight.selected === "custom", "custom in flight");
    arm(setClock);
    await Promise.resolve(h.select("yesterday"));
    ok(heldStates[heldStates.length - 1].inflight === null, "T6 inflight cleared");
    labelsOnly(held[held.length - 1], m);
    const n = heldCalls.length;
    await Promise.resolve(h.apply());
    ok(heldCalls.length === n + 1, "T6 same-range custom Apply sends");
    if (release) release({ ok: true, body });
    await pending;
    ok(seqs.every((a, i) => i === 0 || seqs[i] > seqs[i - 1]), "seqs increase");
  } finally {
    clock = sane;
    if (restore) restore();
  }
}
async function rowEW19(T) {
  await clockCase(T, (set) => set(() => NaN), null);
  const m = model(T);
  ok(m.seqBase(NaN) === 0 && m.seqBase(-1) === 0, "NaN and negative clocks fall back to 0");
}
async function rowEW20(T) {
  const Real = Intl.DateTimeFormat;
  const install = () => {
    function Wrapped(locales, opts) {
      if (opts && opts.timeZone === "Europe/Lisbon") throw new RangeError("Invalid time zone specified: Europe/Lisbon");
      return new Real(locales, opts);
    }
    Wrapped.prototype = Real.prototype;
    Intl.DateTimeFormat = Wrapped;
  };
  await clockCase(T, () => install(), () => { Intl.DateTimeFormat = Real; });
  Intl.DateTimeFormat = Real;
}
async function rowEW21(T) {
  await clockCase(T, (set) => set(() => 9e15), null);
  const m = model(T);
  ok(m.seqBase(9e15) === 0, "9e15 base falls back to 0");
  const sane = [];
  const saneCalls = [];
  const good = m.createEnergyWindowController({
    nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
    fetchFn: (_s, _e, seq) => { if (!isU64(seq)) return Promise.reject(new Error("bad seq")); saneCalls.push(seq); return Promise.resolve({ ok: true, body: m.pickEnergyWindow(T.fix("ok-last-month")) }); },
    onCard: (c) => sane.push(c),
  });
  await good.start();
  ok(saneCalls.length === 1 && sane[sane.length - 1].presets.some((p) => !p.disabled), "control: presets enabled, one request");
  const RealParts = Intl.DateTimeFormat.prototype.formatToParts;
  try {
    for (const parts of [null, undefined, { length: 3 }]) {
      Intl.DateTimeFormat.prototype.formatToParts = function () { return parts; };
      const cards = [];
      let rejected = false;
      const c = m.createEnergyWindowController({
        nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
        fetchFn: () => Promise.resolve({ ok: false, code: 0, error: m.E_UNREACH }),
        onCard: (card) => cards.push(card),
      });
      try { await Promise.resolve(c.start()); } catch (e) { rejected = true; }
      ok(!rejected && cards.length >= 1 && cards[cards.length - 1].message === m.E_CLOCK, "e1 parts " + J(parts));
    }
  } finally {
    Intl.DateTimeFormat.prototype.formatToParts = RealParts;
  }
  const cards = [];
  let rejected = false;
  const c = m.createEnergyWindowController({
    nowFn: () => { throw new Error("clock gone"); },
    fetchFn: () => Promise.resolve({ ok: false, code: 0, error: m.E_UNREACH }),
    onCard: (card) => cards.push(card),
  });
  try { await Promise.resolve(c.start()); } catch (e) { rejected = true; }
  ok(!rejected && cards[cards.length - 1].message === m.E_CLOCK, "f2 Date.now throws");
}
async function rowEW22(T) {
  const m = model(T);
  const body = m.pickEnergyWindow(T.fix("ok-last-month"));
  const r1 = [];
  const r1Cards = [];
  let n1 = 0;
  const c1 = m.createEnergyWindowController({
    nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
    fetchFn: (s, e, seq) => { n1 += 1; r1.push(seq); if (n1 === 1) return Promise.resolve({ superseded: true }); return Promise.resolve({ ok: true, body }); },
    onCard: (c) => r1Cards.push(c),
  });
  await c1.start();
  want(n1, 2, "R1 two calls");
  ok(isU64(r1[0]) && isU64(r1[1]) && r1[1] > r1[0], "R1 fresh seq");
  ok(r1Cards[r1Cards.length - 1].value === "175.0 kWh", "R1 ok");
  let n2 = 0;
  const r2Cards = [];
  const c2 = m.createEnergyWindowController({
    nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
    fetchFn: () => { n2 += 1; if (n2 > 4) return Promise.resolve({ ok: false, code: 0, error: m.E_UNREACH }); return Promise.resolve({ superseded: true }); },
    onCard: (c) => r2Cards.push(c),
  });
  await c2.start();
  want(n2, 2, "R2 one retry");
  ok(r2Cards[r2Cards.length - 1].message === m.E_UNREACH && r2Cards[r2Cards.length - 1].message !== m.LOADING, "R2 unreachable, not loading");
  const seen = [];
  let releaseOlder;
  const c3 = m.createEnergyWindowController({
    nowFn: () => Date.parse("2026-12-06T12:00:00Z"),
    fetchFn: (s, e, seq) => new Promise((resolve) => {
      seen.push(seq);
      if (seen.length === 1) releaseOlder = () => resolve({ superseded: true });
      else resolve({ ok: true, body: m.pickEnergyWindow(T.fix("ok-zero")) });
    }),
    onCard: () => {},
  });
  const first = c3.start();
  await Promise.resolve();
  const second = c3.select("yesterday");
  await Promise.resolve();
  const before = seen.length;
  releaseOlder();
  await first;
  await second;
  want(seen.length, before, "R3 older superseded does not retry");
}

// ---- v1.94 rows (N-140, N-141, N-142) ----
// EW23 (N-142a, oracle hole N134d): a non-number clock is null at lisbonToday itself. The unit half is the kill:
// once EW25 exists, the controller half is masked by the sane-clock window ("1796" would be a 1796 date, also clock-down).
async function rowEW23(T) {
  const m = model(T);
  const bad = ["1796", "1e12", "2026-12-06", "", "0", true, null, undefined, {}, [], [1e12], { valueOf: () => 1e12 }];
  for (const v of bad) {
    want(m.lisbonToday(v), null, "EW23 lisbonToday(" + (typeof v === "string" ? J(v) : String(v)) + ")");
    want(m.lisbonToday(() => v), null, "EW23 lisbonToday(() => " + (typeof v === "string" ? J(v) : String(v)) + ")");
  }
  ok(m.lisbonToday(Date.parse("2026-12-06T12:00:00Z")) === "2026-12-06", "EW23 control: a real number still gives a day");
  await clockCase(T, (set) => set(() => "1796"), null);
}
// EW24 (N-142b, oracle hole T8): the clock dies with a request in flight and nothing else is called.
// The held reply must be dropped, so clockDown must bump seq itself. (EW19 T6 never sees this: its next Apply bumps seq anyway.)
async function rowEW24(T) {
  const m = model(T);
  const body = m.pickEnergyWindow(T.fix("ok-last-month"));
  const sane = () => Date.parse("2026-12-06T12:00:00Z");
  const arms = [["NaN", () => NaN], ["throws", () => { throw new Error("clock gone"); }]];
  for (const how of ["again", "select"]) {
    for (const [name, dead] of arms) {
      const tag = "EW24 " + how + "/" + name;
      let clock = sane;
      let release = null;
      const cards = [];
      const calls = [];
      const c = m.createEnergyWindowController({
        nowFn: () => clock(),
        fetchFn: (s, e, seq) => { calls.push([s, e, seq]); return new Promise((res) => { release = res; }); },
        onCard: (x) => cards.push(x),
      });
      const pending = c.start();
      ok(release !== null && cards[cards.length - 1].stateKey === "loading", tag + ": request in flight");
      clock = dead;
      await Promise.resolve(how === "again" ? c.again() : c.select("yesterday"));
      let last = cards[cards.length - 1];
      want([last.stateKey, last.message], ["error", m.E_CLOCK], tag + ": clock text after the clock died");
      const n = cards.length;
      release({ ok: true, body });
      await pending;
      want(calls.length, 1, tag + ": no second request");
      want(cards.length, n, tag + ": the stale reply emits no card");
      last = cards[cards.length - 1];
      ok(last.stateKey === "error" && last.message === m.E_CLOCK && last.value === null && last.heading === null, tag + ": stale reply did not overwrite the clock text");
    }
  }
}

// EW25 (N-141): a wrong-but-finite clock is clock-down. The window is derived from validateRange, not typed twice:
// the smallest Lisbon day whose four presets pass is 2020-02-01 (Last month = all of January), the largest is 2101-01-01.
async function rowEW25(T) {
  const m = model(T);
  const rs = T.rd("src-tauri/src/lib.rs");
  ok(rs.includes('start < "' + m.DATE_MIN + '" || end > "' + m.DATE_MAX + '" || start > "' + m.DATE_MAX + '" || end < "' + m.DATE_MIN + '"'), "EW25 JS and Rust bounds are the same literals");
  const BAD = [["epoch 0", 0], ["minus 1", -1], ["2000-06-01", Date.parse("2000-06-01T12:00:00Z")], ["2020-01-01", Date.parse("2020-01-01T12:00:00Z")],
    ["2020-01-31 23:59:59Z (last bad)", Date.parse("2020-01-31T23:59:59Z")], ["2101-01-02 00:00Z (first bad)", Date.parse("2101-01-02T00:00:00Z")],
    ["2200-06-01", Date.parse("2200-06-01T12:00:00Z")], ["2500-01-01", Date.parse("2500-01-01T00:00:00Z")]];
  for (const [name, ms] of BAD) {
    try { await clockCase(T, (set) => set(() => ms), null); } catch (e) { throw new Error("EW25 bad clock " + name + ": " + e.message); }
  }
  const body = m.pickEnergyWindow(T.fix("ok-last-month"));
  const GOOD = [["2020-02-01 00:00Z (first good)", Date.parse("2020-02-01T00:00:00Z"), "2020-01-01", "2020-01-31"],
    ["2026-12-06", Date.parse("2026-12-06T12:00:00Z"), "2026-11-01", "2026-11-30"],
    ["2101-01-01 23:59:59Z (last good)", Date.parse("2101-01-01T23:59:59Z"), "2100-12-01", "2100-12-31"]];
  for (const [name, ms, s0, e0] of GOOD) {
    const calls = [];
    const cards = [];
    const c = m.createEnergyWindowController({ nowFn: () => ms, fetchFn: (s, e, seq) => { calls.push([s, e, seq]); return Promise.resolve({ ok: false, code: 0, error: m.E_UNREACH }); }, onCard: (x) => cards.push(x) });
    await c.start();
    want(calls.map((x) => [x[0], x[1]]), [[s0, e0]], "EW25 good clock " + name + " sends Last month");
    ok(cards[cards.length - 1].message !== m.E_CLOCK && cards[cards.length - 1].presets.every((p) => !p.disabled || p.id === "monthSoFar"), "EW25 good clock " + name + " presets enabled");
  }
  // information scent: with a dead RTC the custom range gets no "starts in the future" hint and no skew note.
  const cards = [];
  const c = m.createEnergyWindowController({ nowFn: () => 0, fetchFn: () => Promise.resolve({ ok: true, body }), onCard: (x) => cards.push(x) });
  c.setCustom("2026-11-01", "2026-11-30");
  await c.apply();
  const last = cards[cards.length - 1];
  ok(last.hint === null && last.skewNote === null && last.clockNote === m.E_CLOCK && last.value === "175.0 kWh", "EW25 epoch-0 clock: no hint, no skew note, clock note, number shown");
}

// EW26 (N-140): wire seq = base + id keeps headroom 2^32 below 2^53. Vacuously true for any real clock (the edge is year 2248): a regression lock.
async function rowEW26(T) {
  const m = model(T);
  const CAP = 2 ** 53 - 2 ** 32;
  const atCap = CAP / 1024;
  want(m.seqBase(atCap), CAP, "EW26 the cap itself is kept");
  want(m.seqBase(atCap + 1), 0, "EW26 one ms over the cap falls back to 0");
  want(m.seqBase(8796093022207), 0, "EW26 2248-09-26 edge falls back to 0");
  ok(m.seqBase(Date.UTC(2026, 11, 6, 12)) > 0, "EW26 a sane clock keeps its base");
  const seqs = [];
  const c = m.createEnergyWindowController({ nowFn: () => 8796093022207, fetchFn: (s, e, seq) => { seqs.push(seq); return Promise.resolve({ ok: false, code: 0, error: m.E_UNREACH }); }, onCard: () => {} });
  c.setCustom("2026-11-01", "2026-11-30");
  for (let i = 0; i < 1030; i++) await c.apply();
  want(seqs.length, 1030, "EW26 1030 requests");
  ok(seqs.every((s, i) => isU64(s) && s <= 2 ** 53 - 1 && (i === 0 || s > seqs[i - 1])), "EW26 wire seqs are safe integers and strictly increase across 2^53 - 1024");
}

function tally(items) {
  let pass = 0, fail = 0, skip = 0;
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
const demo = tally([{ id: "EW1", status: "pass" }, { id: "EW16", status: "skip" }]);
if (demo.pass !== 1 || demo.skip !== 1 || demo.line !== "1/1 PASS, EW16 SKIP") {
  console.log("RUNNER FAIL skip counted as pass");
  process.exit(1);
}

const FNS = { EW1: rowEW1, EW2: rowEW2, EW3: rowEW3, EW4: rowEW4, EW5: rowEW5, EW6: rowEW6, EW7: rowEW7, EW8: rowEW8, EW9: rowEW9, EW10: rowEW10, EW11: rowEW11, EW12: rowEW12, EW13: rowEW13, EW14: rowEW14, EW15: rowEW15, EW16: rowEW16, EW17: rowEW17, EW18: rowEW18, EW19: rowEW19, EW20: rowEW20, EW21: rowEW21, EW22: rowEW22, EW23: rowEW23, EW24: rowEW24, EW25: rowEW25, EW26: rowEW26 };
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
console.log(FAIL_ON_MAIN ? "check-energy-window --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
