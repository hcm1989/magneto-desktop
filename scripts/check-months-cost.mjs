#!/usr/bin/env node
/**
 * CI (v1.88): desktop energy-cost-by-month card, a port of magneto-web v1.87 (lib/months-cost.mjs @ 77100494).
 * Rows MC1-MC15 mirror the web check (scripts/check-months-cost.mjs @ 77100494); MC16-MC18 are desktop rows.
 * r2: MC18 pins the fold (<details class="mc-older"> stays open across re-renders, M-1); MC16 pins all 11 texts and 33 web-made
 * scenarios (M-2). --only=MC18[,MC16...] runs just those rows (also with --root=<tree>).
 * No deps, no token, loopback only (the fake binds 127.0.0.1 port 0). Built-ins and ./main-harness.mjs only.
 * Runs in ANY zone: the golden's one local-clock string is re-derived here (CI runs UTC and America/Los_Angeles).
 * v1.84.1 / v1.85.1 lessons, built in from the start:
 *   - every text is split on /\r?\n/ and hashes are taken over LF-normalized text; MC17 re-runs the line-based rows on
 *     a CRLF twin (a Windows core.autocrlf=true checkout), since Linux CI never sees CRLF;
 *   - a plain run NEVER scans build output and says so ("MC15 build-scan SKIPPED"); --post-build MUST scan the app
 *     binary and FAILS when it is absent or older than the sources it embeds, or when a needle is found;
 *   - nothing here depends on file age except that --post-build freshness compare;
 *   - every failing row prints one reason line, prefixed once with its row id (N-60 lesson: no double prefix).
 * --root=<absolute dir>: every row against another tree (no git, no build scan): on the pre-slice main every row
 *   must FAIL (fail-on-main box evidence). Exit 0 only when all FAIL.
 * --post-build: also scan the built binary (MONTHS_COST_BIN, read only here; default src-tauri/target/debug/magneto-desktop[.exe]).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeEl } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST_BUILD = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const WEB_SHA = "77100494ddbe0b3641000a3a1d695cdfa49f9c59";
const WEB_LIB_SHA = "057a5bb8fd31c7cdd74b639d4644d1d2e94bba7d44f5354684b021bc2e5b994b";
const GOLDEN_LF_SHA = "715afa8a82b5cd1a93165fdcd816ee60f23a1a6959e63d873be3511c4cd778f4";
const DUMMY = "dummy-v188-not-a-token";
const RUST_TOKEN = "t-months-cost";
const UPSTREAM = "/telemetry/mystique/energy/months/cost";
const PATH_Q = UPSTREAM + "?months=12";
const LAN_NEEDLE = ["192", "168", ""].join(".");
const TEXT_NAMES = ["UNAUTH", "TOKEN_UNSET", "E_OLD_API", "E_BAD", "E_SCHEMA", "E_TIMEOUT", "E_UNREACH", "E_WAIT", "E_TZ", "LOADING", "STALE_PILL"];
const FIXTURES = ["ok", "mixed", "pending", "young", "priced-2", "mid-month"];
const ALL_ROWS = ["MC1", "MC2", "MC3", "MC4", "MC5", "MC6", "MC7", "MC8", "MC9", "MC10", "MC11", "MC12", "MC13", "MC14", "MC15", "MC16", "MC17", "MC18"];
const CARGO_TESTS = 10;
const UNFILTERED = 195;
const EM = "\u2014";
const NB = "\u00a0";
const SEP = " \u00b7 ";
const LOCAL = " (this computer)";
const CLOCK = { mono: 1000, wall: Date.UTC(2026, 11, 1, 12, 0, 0) };
const J = (x) => JSON.stringify(x);
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const lf = (t) => t.replace(/\r\n/g, "\n");
const lines = (t) => t.split(/\r?\n/);
const crlf = (t) => lf(t).split("\n").join("\r\n");
const clone = (v) => JSON.parse(J(v));

const want = (got, exp, what) => { if (J(got) !== J(exp)) throw new Error(what + ": got " + J(got) + " want " + J(exp)); };
const ok = (c, what) => { if (!c) throw new Error(what); };

function tree(root) {
  const rd = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " missing");
    return fs.readFileSync(p, "utf8");
  };
  return { root, rd, fix: (n) => JSON.parse(rd("scripts/fixtures/months-cost-bodies/" + n + ".json")) };
}
const models = new Map();
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const src = T.rd("src/months-cost.js");
  const c = { console, Intl, performance: { now: () => 0 } };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(src, c, { filename: "months-cost.js" });
  const m = c.window.MonthsCost;
  if (!m) throw new Error("window.MonthsCost missing");
  models.set(T.root, m);
  return m;
}
function golden(T) { return JSON.parse(T.rd("scripts/fixtures/months-cost-golden.json")); }

/** A copy of web pickMonthsCost (77100494 :203-220). On the desktop this job is Rust's months_cost_pick; MC16 pins
 * this copy to the web golden picks and cargo pick_equals_the_web_pick pins Rust to the same golden. */
const ROW_KEYS = ["month", "start_day", "end_day", "days_in_month", "days_covered", "status", "reason", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
const TOTAL_KEYS = ["months_ok", "months_partial", "months_in_progress", "months_pending", "months_unknown", "months_priced", "months_unpriced", "kwh", "energy_eur", "power_eur", "total_eur"];
function pick(body) {
  const pr = body.prices, sn = body.snapshots, t = body.totals;
  const canon = (s, r) => (s !== "unknown" ? null : r === "missing snapshot" ? r : r === "counter decreased" ? r : null);
  return JSON.parse(J({
    schema_version: body.schema_version, as_of: body.as_of, today: body.today, months_requested: body.months_requested,
    prices: { energy_eur_per_kwh: pr.energy_eur_per_kwh, power_eur_per_day: pr.power_eur_per_day, vat_included: pr.vat_included },
    snapshots: { count: sn.count, first_day: sn.first_day, last_day: sn.last_day },
    months: body.months.map((r) => { const o = {}; for (const k of ROW_KEYS) o[k] = r[k]; o.reason = canon(r.status, r.reason); return o; }),
    totals: Object.fromEntries(TOTAL_KEYS.map((k) => [k, t[k]])),
  }));
}
/** Rust's success value -> the card, as main.js does it (fromInvoke, then the step). */
function show(m, body, clock = CLOCK) {
  const state = m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: pick(body), reason: null }), clock);
  return { state, card: m.buildMonthsCostCard(state, clock.mono) };
}
const R = (reason, code = null) => ({ code, body: null, reason });
function visible(card) {
  const bits = [card.title, card.pill, card.message, card.total, card.footer, card.prices, card.kept, card.lastGood, card.aria, card.tooltip, card.caption, card.olderLabel];
  for (const r of (card.recent || []).concat(card.older || [])) bits.push(r.label, r.value, r.note, r.title, r.aria);
  return bits.filter((x) => typeof x === "string").join("\n");
}
const eur = (v) => {
  const c = Math.round(v * 100);
  let ip = String(Math.floor(c / 100));
  if (ip.length >= 5) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, NB);
  return ip + "," + String(c % 100).padStart(2, "0") + NB + "\u20ac";
};
function host() {
  const log = [];
  const doc = { createElement: (tag) => makeEl(tag, log) };
  const h = makeEl("section", log);
  h.ownerDocument = doc;
  const h2 = makeEl("h2", log), pill = makeEl("span", log), cap = makeEl("p", log), body = makeEl("div", log);
  h.querySelector = (sel) => ({ "#months-cost-title": h2, ".mc-pill": pill, ".mc-caption": cap, ".mc-body": body }[sel] || null);
  return { host: h, h2, pill, body, log };
}
/** host() whose document has a focus model: element.focus() makes it doc.activeElement (N-73). */
function focusHost() {
  const t = host();
  const doc = t.host.ownerDocument;
  const mk = doc.createElement;
  doc.activeElement = null;
  doc.focusCalls = [];
  doc.createElement = (tag) => {
    const e = mk(tag);
    e.focus = function (o) { doc.activeElement = this; doc.focusCalls.push(!!(o && o.preventScroll === true)); };
    return e;
  };
  return { ...t, doc };
}
function walk(n, out) { out.push(n); for (const c of n.children || []) walk(c, out); return out; }

// MC1: constants, and every real-builder fixture is accepted with 12 rows, raw and as Rust passes it on.
async function rowMC1(T) {
  const m = model(T);
  ok(m.MONTHS_COST_POLL_MS === 300000 && m.KEEP_FAILS === 2 && m.MONTHS === 12 && m.RECENT_N === 3 && m.STALE_MS === 900000, "constants");
  want(m.TITLE, "Energy cost by month \u00b7 read-only", "title");
  const g = golden(T);
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(b.months.length, 12, n + " 12 months");
    const r = m.normalizeMonthsCost(b);
    ok(r.ok === true && r.view.rows.length === 12, n + " accepted");
    ok(m.normalizeMonthsCost(g.picks[n]).ok === true, n + " picked body accepted");
    const pk = g.picks[n];
    ok(!("source" in pk) && !("tz" in pk) && !("as_of_t" in pk) && !("rounding" in pk.prices) && !("source" in pk.prices) && !("retention_days" in pk.snapshots), n + " pick drops unconsumed keys");
  }
}

// MC2: ok rows. Newest first, each priced value is the API's own total_eur in pt-PT, the total line is the API's total.
async function rowMC2(T) {
  const m = model(T);
  for (const n of ["ok", "mid-month", "priced-2"]) {
    const b = T.fix(n);
    const { card } = show(m, b);
    want(card.stateKey, "ok", n + " state");
    want(card.tone, "green", n + " tone");
    want(card.pill, b.totals.months_priced + " of 12 priced", n + " pill");
    const rows = card.recent.concat(card.older);
    want(rows.length, 12, n + " rows");
    const api = b.months.slice().reverse();
    for (let i = 0; i < 12; i++) {
      want(rows[i].key, api[i].month, n + " order " + i);
      if (api[i].total_eur === null) want(rows[i].value, EM, n + " unpriced " + api[i].month);
      else {
        want(rows[i].value, eur(api[i].total_eur), n + " value " + api[i].month);
        ok(rows[i].title.includes("energy " + eur(api[i].energy_eur) + " + power " + eur(api[i].power_eur)), n + " split " + api[i].month);
        ok(rows[i].note.startsWith(api[i].kwh.toFixed(1) + " kWh \u00b7 " + api[i].days_covered + " d"), n + " note " + api[i].month);
      }
    }
    ok(card.total.startsWith("Total " + eur(b.totals.total_eur) + " \u00b7 " + b.totals.months_priced + " priced month"), n + " total line: " + card.total);
    ok(rows[0].label.endsWith(" \u00b7 this month"), n + " this month marked");
    ok(card.prices === "0,1638" + NB + "\u20ac/kWh + 0,2833" + NB + "\u20ac/day \u00b7 no VAT", n + " prices line");
  }
  ok(show(m, T.fix("mid-month")).card.recent[0].note.endsWith("so far"), "in-progress priced month says so far");
  const okc = show(m, T.fix("ok")).card;
  ok(okc.recent.concat(okc.older).some((r) => r.status === "partial" && r.note.includes("late snapshot")), "partial month says late snapshot");
}

// MC3: graceful degradation. pending / unknown / in-progress-with-0-days show an em dash and a fixed note, never 0.
async function rowMC3(T) {
  const m = model(T);
  const seen = new Set();
  for (const n of ["mixed", "pending", "ok", "priced-2"]) {
    const { card } = show(m, T.fix(n));
    for (const r of card.recent.concat(card.older)) {
      if (r.status === "ok" || r.status === "partial" || r.value !== EM) continue;
      seen.add(r.status);
      ok(r.muted === true, n + " " + r.key + " muted");
      ok(!/\b0[,.]00\b/.test(r.value + r.note + r.title + r.aria), n + " " + r.key + " shows no 0,00");
      ok(r.aria.includes("not priced"), n + " " + r.key + " aria says not priced");
    }
  }
  ok(seen.has("pending") && seen.has("unknown") && seen.has("in_progress"), "all three unpriced kinds seen: " + [...seen].join(","));
  const p = show(m, T.fix("pending")).card;
  want(p.recent[1].note, "pending \u00b7 waiting for a midnight snapshot", "pending note");
  ok(p.footer.startsWith("2 pending (not in the total)"), "footer names the unpriced months");
  const mx = show(m, T.fix("mixed")).card;
  ok(mx.recent.concat(mx.older).some((r) => r.note === "unknown \u00b7 missing snapshot"), "unknown reason missing snapshot");
  const b = T.fix("mixed");
  const iu = b.months.findIndex((r) => r.status === "unknown");
  b.months[iu].reason = "counter decreased";
  const dc = show(m, b).card;
  ok(dc.recent.concat(dc.older).some((r) => r.note === "unknown \u00b7 counter decreased"), "unknown reason counter decreased");
  // M-1 on the desktop side: whatever reason reaches the webview (even unpicked), names on every object never become text.
  for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "<img src=x onerror=alert(1)> /var/lib/x"]) {
    const raw = clone(T.fix("mixed"));
    const ix = raw.months.findIndex((r) => r.status === "unknown");
    raw.months[ix].reason = name;
    const nr = m.normalizeMonthsCost(raw);
    ok(nr.ok === true, "raw body with reason " + J(name) + " is accepted: " + (nr.error || "ok"));
    const nrow = nr.view.rows.find((r) => r.month === raw.months[ix].month);
    ok(nrow && nrow.reason === null, "N-9 canonReason in normRow: " + J(name) + " is null");
    const st = m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: raw, reason: null }), CLOCK);
    const c = m.buildMonthsCostCard(st, CLOCK.mono);
    const row = c.recent.concat(c.older).find((r) => r.key === raw.months[ix].month);
    want(row && row.note, "unknown \u00b7 not priced", "reason " + J(name) + " is not text");
    const vis = visible(c);
    ok(!/function|\[object|native code|<img|\/var\/lib/.test(vis), "reason " + J(name) + " leaks nothing");
  }
}

// MC4: empty. Zero priced months: totals are null in the API (a sum over no months), the card says so and shows no 0.
async function rowMC4(T) {
  const m = model(T);
  const b = T.fix("young");
  want(b.totals.months_priced, 0, "fixture has no priced month");
  want(b.totals.total_eur, null, "API total is null, not 0");
  const { card } = show(m, b);
  want(card.stateKey, "empty", "state");
  want(card.total, null, "no total line");
  want(card.recent.length + card.older.length, 0, "no rows");
  want(card.message, "No month can be priced yet (11 unknown, 1 in progress). The total stays blank, not 0.", "message");
  ok(!/\b0[,.]00\b/.test(visible(card)), "no 0,00 anywhere");
  const bad = clone(b); bad.totals.total_eur = 0; bad.totals.energy_eur = 0; bad.totals.power_eur = 0; bad.totals.kwh = 0;
  want(m.normalizeMonthsCost(bad).error, m.E_BAD, "zero priced months with a 0 total is a bad payload (vacuous total must be null)");
}

// MC5: progressive disclosure: 3 rows show, 9 fold into one native <details> (closed), the total under it (real DOM render).
async function rowMC5(T) {
  const m = model(T);
  const { card } = show(m, T.fix("ok"));
  want(card.recent.length, 3, "3 recent");
  want(card.older.length, 9, "9 older");
  want(card.olderLabel, "Earlier 9 months", "older label");
  const t = host();
  ok(m.renderMonthsCostCard(t.host, card) === true, "render wrote");
  const data = t.body.children[0];
  want(data.className, "mc-data", "data block first");
  const list = data.children[0];
  want(list.tagName + "|" + list.children.length, "UL|3", "3 li before details");
  const det = data.children[1];
  want(det.tagName, "DETAILS", "one details");
  ok(!("open" in det.attrs) && det.open !== true, "details closed");
  want(walk(t.body, []).filter((n) => n.tagName === "DETAILS").length, 1, "exactly one details");
  want(det.children[0].tagName + "|" + det.children[0].textContent, "SUMMARY|Earlier 9 months", "summary label");
  want(det.children[1].children.length, 9, "9 li inside details");
  const iTotal = t.body.children.findIndex((n) => n.className === "mc-total");
  ok(iTotal > 0 && t.body.children[iTotal].textContent.startsWith("Total "), "total after the fold");
  want(t.log.length, 0, "no HTML string written");
}

// MC6: error states from every Rust reason. 503 waiting / timezone drop, other 503 and network errors keep the last good
// table for KEEP_FAILS (2) polls and drop it at the 3rd; 401, 404 and 500 drop at once.
async function rowMC6(T) {
  const m = model(T);
  const F = m.fromInvoke;
  want(F(R("wait", 503)).error, m.E_WAIT, "503 waiting");
  want(F(R("tz", 503)).error, m.E_TZ, "503 tz");
  want(F(R("http_error", 503)).error, "months cost unavailable (HTTP 503)", "503 other");
  want(F(R("not_found", 404)).error, m.E_OLD_API, "404 old API");
  want(F(R("unauthorized", 401)), { ok: false, code: 401 }, "401 code only");
  const good = F({ code: 200, body: golden(T).picks.ok, reason: null });
  const at = (mono) => ({ mono, wall: CLOCK.wall + mono });
  const s = m.stepMonthsCost(null, good, at(1000));
  want(m.buildMonthsCostCard(s, 1000).stateKey, "ok", "good");
  want(m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("wait", 503)), at(2000)), 2000).stateKey, "waiting", "503 waiting drops data");
  const tz = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("tz", 503)), at(2000)), 2000);
  want(tz.stateKey + "|" + tz.message, "error|" + m.E_TZ, "503 timezone is an error");
  let k = s;
  for (let i = 1; i <= 2; i++) {
    k = m.stepMonthsCost(k, i === 2 ? F(null) : F(R("http_error", 503)), at(1000 + i * 300000));
    const c = m.buildMonthsCostCard(k, 1000 + i * 300000);
    want(c.stateKey, "kept", "poll " + i + " keeps");
    ok(c.greyed && c.pill === "stale" && c.tone === "amber", "kept is greyed with a stale pill");
    ok(c.kept.includes("last good ") && c.kept.includes(LOCAL) && c.kept.endsWith(i * 300 + " s ago"), "kept footer age: " + c.kept);
    want(c.recent.length, 3, "kept rows still shown");
  }
  k = m.stepMonthsCost(k, F(R("unreachable")), at(1000 + 900000));
  const dropped = m.buildMonthsCostCard(k, 1000 + 900000);
  ok(dropped.stateKey === "error" && dropped.message === m.E_UNREACH && dropped.lastGood && dropped.lastGood.startsWith("last good ") && dropped.lastGood.endsWith(LOCAL), "3rd failure drops (900 s after the last good): " + dropped.stateKey);
  want(m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("timeout")), at(2000)), 2000).stateKey, "kept", "timeout keeps");
  for (const code of [502, 504]) want(m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("http_error", code)), at(2000)), 2000).stateKey, "kept", code + " keeps");
  const f500 = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("http_error", 500)), at(2000)), 2000);
  want(f500.stateKey + "|" + f500.message + "|" + f500.recent.length, "error|months cost unavailable (HTTP 500)|0", "N-4: a 500 drops at once");
  const f404 = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("not_found", 404)), at(2000)), 2000);
  want(f404.stateKey + "|" + f404.recent.length, "error|0", "a 404 drops at once");
  for (const r of ["bad_json", "bad_payload"]) {
    const c = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R(r, 200)), at(2000)), 2000);
    want(c.stateKey + "|" + c.message + "|" + c.recent.length, "error|" + m.E_BAD + "|0", r + " drops at once");
  }
  const net0 = m.buildMonthsCostCard(m.stepMonthsCost(null, F(null), at(1)), 1);
  want(net0.stateKey + "|" + net0.message, "error|" + m.E_UNREACH, "invoke rejected with no data");
  const u = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("unauthorized", 401)), at(5000)), 5000);
  want(u.stateKey + "|" + u.recent.length, "unauth|0", "401 drops at once");
  const tk = m.buildMonthsCostCard(m.stepMonthsCost(s, F(R("token_unset")), at(5000)), 5000);
  want(tk.stateKey + "|" + tk.message, "error|MAGNETO_API_TOKEN is not set", "token unset");
  const inj = m.buildMonthsCostCard(m.stepMonthsCost(null, { ok: false, code: 500, error: "<b>pwn</b> /etc/x" }, at(1)), 1);
  want(inj.message, m.E_UNREACH, "an error text outside the fixed set is never shown");
  for (const junk of [undefined, 7, "ok", [], { reason: "nope" }, { reason: "http_error", code: 99 }, { reason: "http_error", code: "503" }, { code: 200, body: [], reason: null }, { code: 200, body: {}, reason: undefined }, { code: 201, body: {}, reason: null }]) {
    want(F(junk), null, "junk " + J(junk) + " is null (unreachable, keepable)");
  }
  want(m.buildMonthsCostCard(m.createMonthsCostState(), 0).stateKey, "loading", "loading");
}

// MC7: stale by age (monotonic). Past STALE_MS without a fresh answer the table greys and the pill says stale.
async function rowMC7(T) {
  const m = model(T);
  const s = show(m, T.fix("ok")).state;
  want(m.buildMonthsCostCard(s, CLOCK.mono + m.STALE_MS).stateKey, "ok", "at the threshold: fresh");
  const c = m.buildMonthsCostCard(s, CLOCK.mono + m.STALE_MS + 1000);
  want(c.stateKey, "stale", "past the threshold: stale");
  ok(c.greyed && c.pill === "stale" && /^not refreshed for 901 s \u00b7 last good \d\d:\d\d:\d\d \(this computer\)$/.test(c.kept), "stale footer: " + c.kept);
  ok(c.footer.endsWith("as of 12:00 (API time)"), "N-5 footer labels the API clock: " + c.footer);
  want(c.recent.length, 3, "stale rows still shown");
}

// MC8: bad payloads are rejected (E_BAD / E_SCHEMA), so a wrong euro never renders. N-12, N-13, N-15, N-16 rows as on
// the web, plus the desktop row for a negative row kWh (web N-18, held there).
async function rowMC8(T) {
  const m = model(T);
  const base = T.fix("mixed");
  const iP = base.months.findIndex((r) => r.total_eur !== null);
  const iU = base.months.findIndex((r) => r.status === "unknown");
  const cases = {
    "total != energy + power": (b) => { b.months[iP].total_eur = Math.round(b.months[iP].total_eur * 100 + 1) / 100; },
    "total != energy + power (totals kept consistent)": (b) => {
      b.months[iP].total_eur = Math.round(b.months[iP].total_eur * 100 + 1) / 100;
      b.totals.total_eur = Math.round(b.totals.total_eur * 100 + 1) / 100;
    },
    "EUR on an unknown month": (b) => { b.months[iU].total_eur = 0; },
    "null EUR on a priced month": (b) => { b.months[iP].energy_eur = null; },
    "3-decimal EUR": (b) => { b.months[iP].power_eur = b.months[iP].power_eur + 0.001; },
    "totals do not add up": (b) => { b.totals.total_eur = Math.round(b.totals.total_eur * 100 + 1) / 100; },
    "priced count": (b) => { b.totals.months_priced += 1; },
    "totals.energy_eur wrong (total_eur and power_eur right)": (b) => { b.totals.energy_eur = Math.round(b.totals.energy_eur * 100 + 1) / 100; },
    "totals.power_eur wrong (total_eur and energy_eur right)": (b) => { b.totals.power_eur = Math.round(b.totals.power_eur * 100 + 1) / 100; },
    "totals.kwh wrong (N-1)": (b) => { b.totals.kwh = 999999.9; },
    "totals.kwh off by one tenth (N-1)": (b) => { b.totals.kwh = Math.round(b.totals.kwh * 10 + 1) / 10; },
    "row kwh not a tenth (N-12)": (b) => { b.months[iP].kwh = b.months[iP].kwh + 0.1; b.totals.kwh = b.totals.kwh + 0.1; },
    "11 months": (b) => { b.months.pop(); },
    "month gap": (b) => { b.months[3].month = "2026-02"; },
    "vat included": (b) => { b.prices.vat_included = true; },
    "months_requested 13": (b) => { b.months_requested = 13; },
    "status text": (b) => { b.months[iP].status = "estimated"; },
    "negative EUR": (b) => { b.months[iP].energy_eur = -1; },
    "missing totals key": (b) => { delete b.totals.months_unpriced; },
    "in_progress in a past month": (b) => { b.months[iP].status = "in_progress"; },
  };
  for (const [what, f] of Object.entries(cases)) {
    const b = clone(base); f(b);
    want(m.normalizeMonthsCost(b).error, m.E_BAD, what);
  }
  const s2 = clone(base); s2.schema_version = 2;
  want(m.normalizeMonthsCost(s2).error, m.E_SCHEMA, "schema 2");
  want(m.normalizeMonthsCost(null).error, m.E_BAD, "null body");
  // N-13: a kWh that is not a whole tenth is rejected (ok.json row 291.1, wh 291052, totals.kwh 3137.2).
  const okb = T.fix("ok");
  const iOk = okb.months.findIndex((r) => r.status === "ok" && r.kwh === 291.1);
  ok(iOk >= 0 && okb.totals.kwh === 3137.2 && okb.months[iOk].wh === 291052, "N-13 uses the ok.json 291.1 / 3137.2 row");
  const b14 = clone(okb); b14.months[iOk].kwh = 291.14;
  want(m.normalizeMonthsCost(b14).error, m.E_BAD, "row kwh 291.14 is not a whole tenth (N-13)");
  const t24 = clone(okb); t24.totals.kwh = 3137.24;
  want(m.normalizeMonthsCost(t24).error, m.E_BAD, "totals.kwh 3137.24 is not a whole tenth (N-13)");
  // N-15: a near-tenth inside the 1e-6 window is accepted and shown as 291.1 kWh.
  const near = clone(okb); near.months[iOk].kwh = 291.09999992;
  const nn = m.normalizeMonthsCost(near);
  ok(nn.ok === true, "N-15 row kwh 291.09999992 (whole tenth within 1e-6) is accepted: " + (nn.error || "ok"));
  ok(m.normalizeMonthsCost(pick(near)).ok === true, "N-15 the picked near-tenth body is accepted too");
  ok(nn.view.rows.find((r) => r.month === near.months[iOk].month).kwh === 291.09999992, "N-15 the accepted row keeps the API value");
  const ncard = show(m, near).card;
  ok(ncard.recent.concat(ncard.older).find((r) => r.key === near.months[iOk].month).note.startsWith("291.1 kWh"), "N-15 the near-tenth row is shown as 291.1 kWh");
  const tnear = clone(okb); tnear.totals.kwh = 3137.20000008;
  ok(m.normalizeMonthsCost(tnear).ok === true, "N-15 totals.kwh 3137.20000008 (whole tenth within 1e-6) is accepted");
  // Desktop rows: just outside the 1e-6 window (2e-6 in tenths) is rejected, so the window cannot widen unseen.
  const far = clone(okb); far.months[iOk].kwh = 291.0999998;
  want(m.normalizeMonthsCost(far).error, m.E_BAD, "row kwh 291.0999998 (2e-6 tenths off) is rejected");
  const tfar = clone(okb); tfar.totals.kwh = 3137.2000002;
  want(m.normalizeMonthsCost(tfar).error, m.E_BAD, "totals.kwh 3137.2000002 (2e-6 tenths off) is rejected");
  // N-16: one priced row with 0 kWh, so only the kWh sign differs.
  const zero = (totK, rowK) => {
    const b = clone(okb);
    b.months.forEach((r, k) => { if (r.total_eur !== null && k !== iOk) { r.status = "unknown"; r.reason = "missing snapshot"; r.wh = null; r.kwh = null; r.days_covered = null; r.energy_eur = null; r.power_eur = null; r.total_eur = null; } });
    const z = b.months[iOk]; z.wh = 0; z.kwh = rowK; z.energy_eur = 0; z.total_eur = z.power_eur;
    const cnt = (s) => b.months.filter((x) => x.status === s).length;
    Object.assign(b.totals, { months_ok: cnt("ok"), months_partial: cnt("partial"), months_in_progress: cnt("in_progress"), months_pending: cnt("pending"), months_unknown: cnt("unknown"),
      months_priced: 1, months_unpriced: 11, kwh: totK, energy_eur: 0, power_eur: z.power_eur, total_eur: z.power_eur });
    return b;
  };
  ok(m.normalizeMonthsCost(zero(0, 0)).ok === true, "N-16 control: one priced row of 0 kWh with totals.kwh 0 is accepted");
  ok(m.normalizeMonthsCost(zero(-0, 0)).ok === true, "N-16 control: totals.kwh -0 is accepted");
  want(m.normalizeMonthsCost(zero(-1e-7, 0)).error, m.E_BAD, "N-16 totals.kwh -1e-7 is rejected (it showed -0.0 kWh)");
  want(m.normalizeMonthsCost(zero(0, -1e-7)).error, m.E_BAD, "negative row kwh -1e-7 with wh 0 is rejected (web N-18 row)");
  want(m.normalizeMonthsCost(zero(0, -0.1)).error, m.E_BAD, "negative row kwh -0.1 is rejected");
  const c = m.buildMonthsCostCard(m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: (() => { const b = pick(base); b.months[iP].total_eur = 999; return b; })(), reason: null }), CLOCK), 1000);
  want(c.stateKey + "|" + c.message, "error|" + m.E_BAD, "a bad body reaching the webview still renders no euro");
}

// MC9: pt-PT money text equals Intl.NumberFormat("pt-PT", EUR) (when the runtime has pt-PT data), tariff text.
async function rowMC9(T) {
  const m = model(T);
  let fmt = null;
  try { fmt = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }); } catch { fmt = null; }
  const intlOk = fmt && fmt.resolvedOptions().locale.startsWith("pt");
  for (const c of [0, 1, 5, 99, 100, 5646, 99999, 123450, 999999, 1000000, 1234567, 99999999, 123456789]) {
    const got = m.fmtEurCents(c);
    if (intlOk) want(got, fmt.format(c / 100), "Intl parity " + c);
    want(got, eur(c / 100), "reference " + c);
  }
  want(m.fmtEurCents(5646), "56,46" + NB + "\u20ac", "56,46 €");
  want(m.fmtEurCents(1234567), "12" + NB + "345,67" + NB + "\u20ac", "grouping from 5 digits");
  want(m.fmtEur(null), EM, "null -> em dash, not 0");
  want(m.fmtEur(0.001), EM, "3 decimals -> em dash");
  want(m.fmtRate(0.1638), "0,1638", "rate");
  want(m.fmtRate(0.2833), "0,2833", "rate day");
  console.log("  MC9 Intl pt-PT parity " + (intlOk ? "checked" : "SKIPPED (no pt-PT data in this runtime)"));
}

// MC10: the Rust side. lib.rs holds one fixed path literal, one registered command, a closed reason set and no API text;
// the 10 cargo months_cost_tests run the REAL command against loopback listeners (CI step pinned in MC14). Here: the
// fake (127.0.0.1 port 0, dummy token) answers every mode and counts ONLY months/cost reads (v1.87 N-42).
function rustContract(lib) {
  const L = lines(lib);
  const code = (l) => !/^\s*\/\//.test(l);
  want(L.filter((l) => code(l) && l.includes(UPSTREAM)).length, 2, "lib.rs: the path const + the e2e path assert only");
  ok(L.includes('const MONTHS_COST_PATH: &str = "' + PATH_Q + '";'), "lib.rs fixed path literal");
  const h0 = L.findIndex((l) => l.includes("tauri::generate_handler!["));
  const h1 = L.findIndex((l, i) => i > h0 && /^\s*\]\)$/.test(l));
  want(L.slice(h0, h1).filter((l) => /^\s*fetch_months_cost,?$/.test(l)).length, 1, "fetch_months_cost registered once");
  const f0 = L.findIndex((l) => l === "async fn fetch_months_cost() -> Result<serde_json::Value, String> {");
  const f1 = L.findIndex((l, i) => i > f0 && l === "}");
  ok(f0 > 0 && f1 > f0, "fetch_months_cost body");
  const fn = L.slice(f0, f1 + 1).filter(code).join("\n");
  ok(!/format!\("\{[a-z_]*e[:}]|e\.to_string\(\)|\{e\}|\{e:|detail/.test(fn) && fn.includes('format!("{}{MONTHS_COST_PATH}", base_url())'), "no error text, the fixed path on base_url()");
  const r0 = L.findIndex((l) => l === "fn months_cost_result(outcome: MonthsCostOutcome) -> serde_json::Value {");
  const r1 = L.findIndex((l, i) => i > r0 && l === "}");
  const reasons = new Set();
  for (const l of L.slice(r0, r1)) for (const mm of l.matchAll(/Some\("([a-z_]+)"\)/g)) reasons.add(mm[1]);
  const wantR = ["token_unset", "unreachable", "timeout", "unauthorized", "not_found", "http_error", "bad_json", "bad_payload"];
  ok(r0 > 0 && reasons.size === wantR.length && wantR.every((w) => reasons.has(w)), "closed reason set: " + J([...reasons]));
  ok(L.slice(r0, r1).some((l) => l.includes("midnights_503(body.as_ref())")), "503 detail by equality (wait / tz) via midnights_503");
  const c0 = L.findIndex((l) => l === "fn months_cost_reason(row: &serde_json::Map<String, serde_json::Value>) -> serde_json::Value {");
  const c1 = L.findIndex((l, i) => i > c0 && l === "}");
  const cr = L.slice(c0, c1 + 1).join("\n");
  ok(c0 > 0 && cr.includes('Some("unknown")') && cr.includes('Some("missing snapshot") => serde_json::Value::from("missing snapshot")') && cr.includes('Some("counter decreased") => serde_json::Value::from("counter decreased")') && cr.includes("_ => serde_json::Value::Null"), "canonical reason by equality (M-2)");
  const t0 = L.findIndex((l) => l === "mod months_cost_tests {");
  const t1 = L.findIndex((l, i) => i > t0 && /^mod \w+_tests \{$/.test(l));
  const slice = L.slice(t0, t1 > t0 ? t1 : undefined);
  want(slice.filter((l) => l.trim() === "#[test]").length, CARGO_TESTS, "cargo months_cost_tests count");
  ok(L.slice(t0).some((l) => l.includes('const TOKEN: &str = "' + RUST_TOKEN + '";')), "Rust test token is the dummy");
}
async function rowMC10(T) {
  const m = model(T);
  rustContract(T.rd("src-tauri/src/lib.rs"));
  const fakeUrl = pathToFileURL(path.join(T.root, "scripts/fake-magneto-api-v188.mjs")).href;
  const fake = await import(fakeUrl);
  want(fake.DUMMY, DUMMY, "fake dummy");
  const srv = await fake.listenFake("ok", 0, "127.0.0.1");
  const port = srv.address().port;
  const get = (p, auth = true) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "GET", headers: auth ? { Authorization: "Bearer " + DUMMY } : {} }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c)); res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject); req.setTimeout(3000, () => req.destroy(new Error("timeout"))); req.end();
  });
  const savedLog = console.log;
  try {
    console.log = () => {};
    const r = await get(PATH_Q);
    want(r.status, 200, "ok mode 200");
    const b = JSON.parse(r.text);
    ok(m.normalizeMonthsCost(b).ok === true, "fake ok body is a valid raw body");
    for (const other of ["/health", "/telemetry/mystique/energy/months?months=12", "/telemetry/mystique/energy/midnights?days=31", "/state/persist"]) want((await get(other)).status, 404, "other route " + other);
    want(srv.reads + "|" + srv.others, "1|4", "v1.87 N-42: reads counts only months/cost GETs");
    want(J(srv.readsByStatus), '{"200":1}', "N-70: one read answered 200");
    want((await get(PATH_Q, false)).status, 401, "no token 401");
    want((await get(UPSTREAM + "?months=1")).status, 422, "query other than months=12 is 422");
    want(srv.reads + "|" + J(srv.readsByStatus), '3|{"200":1,"401":1,"422":1}', "N-70: the 401 and 422 reads are counted and split by status");
    const expect = { wait: 503, tz: 503, "401": 401, "404": 404, "422": 422, "500": 500, "502": 502, "503": 503, "504": 504, badjson: 200, badsum: 200, schema2: 200, hostile: 200, mixed: 200, young: 200 };
    for (const [mode, st] of Object.entries(expect)) {
      srv.setMode(mode);
      const x = await get(PATH_Q);
      want(x.status, st, "mode " + mode);
      if (mode === "badsum") want(m.normalizeMonthsCost(JSON.parse(x.text)).error, m.E_BAD, "badsum is rejected by the card");
      if (mode === "schema2") want(m.normalizeMonthsCost(JSON.parse(x.text)).error, m.E_SCHEMA, "schema2");
      if (mode === "hostile") {
        const hb = JSON.parse(x.text);
        const vis = visible(m.buildMonthsCostCard(m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: pick(hb), reason: null }), CLOCK), CLOCK.mono));
        ok(!/<img|<script|\/var\/lib|onerror/.test(vis), "hostile fake body: nothing planted reaches the card");
      }
    }
    want(srv.reads + "|" + srv.others, (3 + Object.keys(expect).length) + "|4", "v1.87 N-42: every months/cost read counted once, others never");
    const bs = srv.readsByStatus;
    want(Object.values(bs).reduce((x, y) => x + y, 0), srv.reads, "N-70: by-status adds up to reads");
    want(bs["200"], 4 + 3, "N-70: reads answered 200 (ok + badjson + badsum + schema2 + hostile + mixed + young)");
    let threw = false; try { srv.setMode("nope"); } catch { threw = true; }
    ok(threw, "unknown mode refused");
    let hostThrew = false; try { await fake.listenFake("ok", 0, "0.0.0.0"); } catch { hostThrew = true; }
    ok(hostThrew, "a non-loopback host is refused");
  } finally {
    console.log = savedLog;
    await new Promise((res) => srv.close(res));
  }
}

// MC11: the REAL renderer in every state: data-state, data-greyed, dashes, text nodes only.
async function rowMC11(T) {
  const m = model(T);
  const F = m.fromInvoke;
  const at = (mono) => ({ mono, wall: CLOCK.wall + mono });
  const good = m.stepMonthsCost(null, F({ code: 200, body: golden(T).picks.pending, reason: null }), at(1000));
  const states = {
    loading: m.buildMonthsCostCard(m.createMonthsCostState(), 0),
    ok: m.buildMonthsCostCard(good, 1000),
    empty: show(m, T.fix("young")).card,
    kept: m.buildMonthsCostCard(m.stepMonthsCost(good, F(null), at(2000)), 2000),
    stale: m.buildMonthsCostCard(good, 1000 + m.STALE_MS + 1),
    waiting: m.buildMonthsCostCard(m.stepMonthsCost(null, F(R("wait", 503)), at(1)), 1),
    error: m.buildMonthsCostCard(m.stepMonthsCost(null, F(R("tz", 503)), at(1)), 1),
    unauth: m.buildMonthsCostCard(m.stepMonthsCost(null, F(R("unauthorized", 401)), at(1)), 1),
  };
  for (const [key, card] of Object.entries(states)) {
    const t = host();
    ok(m.renderMonthsCostCard(t.host, card) === true, key + " wrote");
    ok(m.renderMonthsCostCard(t.host, card) === false, key + " identical card writes nothing");
    want(t.host.attrs["data-state"], key, key + " data-state");
    want(t.h2.textContent, m.TITLE, key + " title");
    want(t.log.length, 0, key + " no HTML string written");
    const nodes = walk(t.body, []);
    ok(nodes.every((n) => !/^(SCRIPT|IFRAME|IMG|A|BUTTON|INPUT|FORM)$/.test(n.tagName)), key + " text-only nodes");
    if (key === "ok") {
      ok(nodes.some((n) => n.tagName === "LI" && n.attrs["data-status"] === "pending" && n.children[1].textContent === EM), "pending rows render a dash");
      ok(!nodes.some((n) => /^0,00/.test(n.textContent || "")), "no 0,00 cell");
      want(t.pill.textContent + "|" + t.pill.className + "|" + t.pill.hidden, "10 of 12 priced|mc-pill mc-green|false", "ok pill");
    }
    if (key === "kept" || key === "stale") {
      ok(t.host.attrs["data-greyed"] === "1" && t.pill.textContent === "stale" && t.pill.className === "mc-pill mc-amber", key + " greyed + stale pill");
      ok(nodes.some((n) => n.className === "mc-data mc-dim"), key + " dimmed table");
    }
    if (key === "unauth" || key === "error") ok(nodes.some((n) => n.className === "mc-msg mc-err"), key + " error text");
    if (key === "loading") ok(nodes.some((n) => n.className === "mc-msg mc-loading") && t.pill.hidden === true, "loading text, no pill");
  }
}

// MC12: the controller: own 300 s chain, paused while hidden, card rebuilt on visible before the refetch lands, late replies dropped.
async function rowMC12(T) {
  const m = model(T);
  const body = m.fromInvoke({ code: 200, body: golden(T).picks.ok, reason: null });
  const timers = []; const cards = []; let mono = 1000; let hidden = false; const listeners = {};
  const doc = { get hidden() { return hidden; }, addEventListener: (e, f) => { listeners[e] = f; }, removeEventListener: (e) => { delete listeners[e]; } };
  let resolveSlow = null; let calls = 0;
  const ctrl = m.createMonthsCostController({
    fetchFn: async () => { calls++; if (calls === 3) return new Promise((r) => { resolveSlow = r; }); return body; },
    onCard: (c) => cards.push(c), doc,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeoutFn: () => {},
    nowFn: () => ({ mono, wall: CLOCK.wall + mono }),
  });
  await ctrl.start();
  want(cards.length, 1, "first card on start");
  want(timers[timers.length - 1].ms, 300000, "own 300 s chain");
  mono += 300000; await timers[timers.length - 1].fn();
  want(calls, 2, "second poll after 300 s");
  hidden = true; listeners.visibilitychange();
  const nTimers = timers.length; mono += 2000000;
  hidden = false; listeners.visibilitychange();
  want(cards[cards.length - 1].stateKey, "stale", "visible: stale badge shown while the refetch is in flight (perceived latency)");
  want(calls, 3, "one refetch on visible");
  resolveSlow(body); await new Promise((r) => setTimeout(r, 0));
  want(cards[cards.length - 1].stateKey, "ok", "fresh after the refetch lands");
  ok(timers.length > nTimers, "chain rescheduled");
  ctrl.stop();
  ok(!listeners.visibilitychange, "stop removes the listener");
}

// MC13: wiring. index.html section between the monthly kWh card and midnights in the Mystique group, script before
// midnights.js, main.js boots it after startMidnights with one invoke; the card file has no invoke, network, env or path.
function wiring(html, main, conf, M) {
  const L = lines(html);
  const at = (re) => L.findIndex((l) => re.test(l));
  const iMyst = at(/^\s*<details class="mg-group" aria-label="Mystique" open>$/);
  const iMonths = at(/^\s*<section id="mystique-energy-months" aria-label="Mystique energy by month">$/);
  const iCard = at(/^\s*<section id="months-cost" data-months-cost="1" aria-labelledby="months-cost-title" title="[^"]*">$/);
  const iMid = at(/^\s*<section id="midnights" data-midnights="1"/);
  const iEnd = L.findIndex((l, i) => i > iMyst && /^\s*<\/details>$/.test(l));
  ok(iMyst >= 0 && iMonths > iMyst && iCard > iMonths && iMid > iCard && iEnd > iMid, "placement: Mystique group, after the monthly kWh card, before midnights " + J([iMyst, iMonths, iCard, iMid, iEnd]));
  want(L.filter((l) => l.includes('id="months-cost"')).length, 1, "one host");
  const block = L.slice(iCard, L.findIndex((l, i) => i > iCard && /^\s*<\/section>$/.test(l)) + 1);
  const wantBits = ['title="' + M.TOOLTIP + '"', '<h2 id="months-cost-title">' + M.TITLE + "</h2>", '<p class="mc-caption">' + M.CAPTION + "</p>",
    'aria-label="' + M.TITLE + ': loading"', '<span class="mc-pill" hidden></span>'];
  ok(wantBits.every((w) => block.some((l) => l.includes(w))), "static markup equals the model text");
  ok(!block.some((l) => /<(button|input|select|textarea|form|a|img|script)\b|\sstyle=|\son[a-z]+=/.test(l)), "no controls, style attributes or handlers in the card markup");
  const sc = L.map((l) => (l.match(/^\s*<script src="([^"]+)"><\/script>$/) || [])[1]).filter(Boolean);
  const iS = sc.indexOf("months-cost.js");
  ok(iS >= 0 && sc.lastIndexOf("months-cost.js") === iS && iS === sc.indexOf("midnights.js") - 1 && sc.indexOf("midnights.js") === sc.indexOf("main.js") - 1, "months-cost.js loaded right before midnights.js (midnights stays right before main.js)");
  const ML = lines(main);
  const iBoot = ML.findIndex((l) => /^\s+startMidnights\(\);$/.test(l));
  ok(iBoot > 0 && /^\s+startMonthsCost\(\);$/.test(ML[iBoot + 1] || "") && /^\s+startStatePersist\(\);$/.test(ML[iBoot - 1] || ""), "boot: startMonthsCost right after startMidnights");
  want(ML.filter((l) => l.includes('invoke("fetch_months_cost")')).length, 1, "one invoke");
  const f0 = ML.findIndex((l) => l === "function startMonthsCost() {");
  const f1 = ML.findIndex((l, i) => i > f0 && l === "}");
  ok(f0 > 0 && f1 > f0, "startMonthsCost");
  const fn = ML.slice(f0, f1 + 1).join("\n");
  ok(!/setInterval|12000|innerHTML|refresh/i.test(fn) && fn.includes("MC.fromInvoke(null)") && fn.includes("doc: document"), "own chain, no tick, no HTML, rejected invoke is unreachable");
  const c = JSON.parse(conf);
  want(c.app.security.csp["connect-src"], "ipc: http://ipc.localhost", "CSP connect-src unchanged (the read runs in Rust)");
}
async function rowMC13(T) {
  const M = model(T);
  wiring(T.rd("src/index.html"), T.rd("src/main.js"), T.rd("src-tauri/tauri.conf.json"), M);
  const card = T.rd("src/months-cost.js");
  ok(!/\binvoke\b|__TAURI__|\bfetch\s*\(|XMLHttpRequest|process\.env|innerHTML|outerHTML|insertAdjacentHTML|document\.write|setInterval/.test(card.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")), "card file: no invoke, network, env, raw HTML or interval");
  ok(!card.includes(LAN_NEEDLE) && !card.includes(UPSTREAM) && !card.includes(DUMMY), "card file: no LAN address, no upstream path, no token");
}

// MC14: CI steps and version.
function ciSteps(ciText) {
  const ci = lines(ciText).map((l) => l.trim());
  const idx = (s) => ci.indexOf(s);
  const iPlain = idx("- run: node scripts/check-months-cost.mjs");
  const iLa = idx("- run: TZ=America/Los_Angeles node scripts/check-months-cost.mjs");
  const iBuild = idx("- name: cargo build --locked (app binary for the v1.85 leak scan)");
  const iPost = idx("- run: node scripts/check-months-cost.mjs --post-build");
  ok(iPlain > 0 && iLa > iPlain && iBuild > iLa && iPost > iBuild, "plain + LA runs before cargo build, --post-build after " + J([iPlain, iLa, iBuild, iPost]));
  const iTouch = ci.findIndex((l) => l.includes("touch -d '2 hours ago'"));
  const iAgedPlain = idx('node "$aged/scripts/check-months-cost.mjs"');
  const iAgedPost = idx('MONTHS_COST_BIN="$GITHUB_WORKSPACE/src-tauri/target/debug/magneto-desktop" node "$aged/scripts/check-months-cost.mjs" --post-build');
  ok(iBuild < iTouch && iTouch < iAgedPlain && iAgedPlain < iAgedPost, "N-69 aged copy runs check-months-cost plain, then --post-build, after the build " + J([iBuild, iTouch, iAgedPlain, iAgedPost]));
  want(ci.filter((l) => l.includes("check-months-cost.mjs")).length, 5, "five check-months-cost lines (plain, LA, --post-build, aged plain, aged --post-build)");
  const iCargo = idx("- name: cargo test --locked (energy cost by month, v1.88)");
  ok(iCargo > 0 && ci.slice(iCargo, iCargo + 6).some((l) => l === "out=$(cargo test --locked months_cost_tests -- --test-threads=1 2>&1)")
    && ci.slice(iCargo, iCargo + 8).some((l) => l.includes("grep -q 'test result: ok. " + CARGO_TESTS + " passed; 0 failed'")), "cargo months_cost_tests step pinned at " + CARGO_TESTS);
  ok(ci.some((l) => l.includes("grep -q 'test result: ok. " + UNFILTERED + " passed; 0 failed'")), "unfiltered cargo pin " + UNFILTERED);
}
async function rowMC14(T) {
  ciSteps(T.rd(".github/workflows/ci.yml"));
  const pkg = JSON.parse(T.rd("package.json"));
  want(pkg.version, "0.20.0", "package version unchanged");
  want(J(pkg.devDependencies) + "|" + J(pkg.dependencies), '{"@tauri-apps/cli":"^2.0.0"}|undefined', "no new dependency");
  want(JSON.parse(T.rd("src-tauri/tauri.conf.json")).version, "0.20.0", "tauri version unchanged");
  ok(fs.existsSync(path.join(T.root, "scripts/fake-magneto-api-v188.mjs")) && fs.existsSync(path.join(T.root, "scripts/gen-months-cost-golden.mjs")), "fake and golden generator present");
}

// MC15: leaks. Source: the dummy token only in scripts/ and docs/; the Rust test token only in lib.rs; no LAN address in
// the card. Build output: a plain run never scans it (SKIPPED); --post-build must scan and fails on stale or absent.
// The app binary legitimately holds the pre-existing default base URL (lib.rs base_url), so the LAN address is not a
// build needle.
function countIn(buf, needle) {
  let n = 0;
  for (const enc of ["latin1", "utf16le"]) {
    const nb = Buffer.from(needle, enc);
    let i = 0;
    while ((i = buf.indexOf(nb, i)) >= 0) { n++; i += nb.length; }
  }
  return n;
}
function newestSourceMs(root) {
  let mx = 0;
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else mx = Math.max(mx, fs.statSync(p).mtimeMs); } };
  for (const d of ["src", "src-tauri/src"]) visit(path.join(root, d));
  for (const f of ["src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json"]) mx = Math.max(mx, fs.statSync(path.join(root, f)).mtimeMs);
  return mx;
}
function binPath(root) {
  if (process.env.MONTHS_COST_BIN) return path.resolve(process.env.MONTHS_COST_BIN);
  const exe = path.join(root, "src-tauri/target/debug/magneto-desktop.exe");
  return fs.existsSync(exe) ? exe : path.join(root, "src-tauri/target/debug/magneto-desktop");
}
function listFiles(root) {
  const out = [];
  const skip = new Set([".git", "node_modules", "target", "gen"]);
  const visit = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (skip.has(e.name)) continue; const p = path.join(d, e.name), r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) visit(p, r); else if (e.isFile()) out.push(r); } };
  visit(root, "");
  return out;
}
async function rowMC15(T, ctx) {
  const card = T.rd("src/months-cost.js");
  ok(!card.includes(LAN_NEEDLE) && !card.includes(DUMMY) && !card.includes(RUST_TOKEN), "card file holds no LAN address or token");
  const selfTest = Buffer.concat([Buffer.from("xx" + DUMMY + "yy", "latin1"), Buffer.from(RUST_TOKEN, "utf16le")]);
  ok(countIn(selfTest, DUMMY) === 1 && countIn(selfTest, RUST_TOKEN) === 1 && countIn(Buffer.from("clean"), DUMMY) === 0, "scan self-test");
  let files = 0;
  for (const rel of listFiles(T.root)) {
    const text = fs.readFileSync(path.join(T.root, rel)).toString("latin1");
    files++;
    ok(!text.includes(DUMMY) || rel.startsWith("scripts/") || rel.startsWith("docs/"), "dummy token outside scripts/ and docs/: " + rel);
    ok(!text.includes(RUST_TOKEN) || rel === "src-tauri/src/lib.rs" || rel.startsWith("scripts/") || rel.startsWith("docs/"), "Rust test token outside lib.rs: " + rel);
  }
  console.log("  MC15 source-scan OK: " + files + " files; dummy only in scripts/ and docs/, the Rust test token only in lib.rs months_cost_tests, no LAN address in src/months-cost.js");
  if (!ctx.postBuild) { console.log("  MC15 build-scan SKIPPED: a plain run never scans build output (unknown provenance); CI runs --post-build after cargo build"); return; }
  const bin = binPath(T.root);
  ok(fs.existsSync(bin) && fs.statSync(bin).isFile(), "build-scan: no app binary at " + path.basename(bin) + " (--post-build must scan; build first)");
  const age = fs.statSync(bin).mtimeMs - newestSourceMs(T.root);
  ok(age >= 0, "build-scan: app binary is older than the sources it embeds (stale build, " + Math.round(-age / 1000) + " s)");
  const buf = fs.readFileSync(bin);
  const hits = [countIn(buf, DUMMY), countIn(buf, RUST_TOKEN)];
  console.log("  MC15 build-scan RAN: binary " + buf.length + " bytes, hits dummy=" + hits[0] + " rust-test-token=" + hits[1]);
  ok(buf.length > 1 << 20 && hits[0] === 0 && hits[1] === 0, "build-scan found a needle");
}

// MC16: web parity. The golden (made by gen-months-cost-golden.mjs from the REAL web lib at 77100494) pins: the test
// pick copy equals the web pick on 9 bodies, the desktop model accepts every raw body like the web, and the desktop card
// equals the web card in 12 states (only the local clock label differs: " (this computer)" for " (this browser)").
async function rowMC16(T) {
  const m = model(T);
  const text = T.rd("scripts/fixtures/months-cost-golden.json");
  want(sha(lf(text)), GOLDEN_LF_SHA, "golden sha (LF)");
  const g = JSON.parse(text);
  want(g.web_sha + "|" + g.web_lib_sha256_lf, WEB_SHA + "|" + WEB_LIB_SHA, "golden web pin");
  want(Object.keys(g.raw).length + "|" + Object.keys(g.cards).length, "9|12", "golden size");
  const hms = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const local = (ms) => hms.format(new Date(ms));
  for (const [k, raw] of Object.entries(g.raw)) {
    want(pick(raw), g.picks[k], k + " test pick equals the web pick");
    ok(m.normalizeMonthsCost(raw).ok === true && m.normalizeMonthsCost(g.picks[k]).ok === true, k + " accepted raw and picked");
  }
  const at = (dm) => ({ mono: g.clock.mono + dm, wall: g.clock.wall + dm });
  const mine = {};
  for (const k of Object.keys(g.raw)) mine[k] = m.buildMonthsCostCard(m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: g.picks[k], reason: null }), at(0)), g.clock.mono);
  const good = m.stepMonthsCost(null, m.fromInvoke({ code: 200, body: g.picks.ok, reason: null }), at(0));
  mine["ok-stale"] = m.buildMonthsCostCard(good, g.clock.mono + m.STALE_MS + 1000);
  const kept = m.stepMonthsCost(good, m.fromInvoke(null), at(300000));
  mine["ok-kept"] = m.buildMonthsCostCard(kept, g.clock.mono + 300000);
  const drop = m.stepMonthsCost(m.stepMonthsCost(kept, m.fromInvoke(null), at(600000)), m.fromInvoke(null), at(900000));
  mine["ok-dropped"] = m.buildMonthsCostCard(drop, g.clock.mono + 900000);
  for (const [k, webCard] of Object.entries(g.cards)) {
    const exp = JSON.parse(J(webCard).split(g.web_local_label).join(LOCAL).split(g.utc_hms).join(local(g.clock.wall)));
    want(mine[k], exp, "card " + k + " equals the web card");
  }
  // r2 (M-2): the 11 user-visible texts and 33 web-made scenarios (loading, every error, kept, dropped). The golden is made by
  // the REAL web mapMonthsCostHttp / catchMonthsCost / normalizeMonthsCost / stepMonthsCost / buildMonthsCostCard, so a text
  // that drifts from the web in this port (even one the model compares only against itself) fails here.
  want(Object.keys(g.texts).join(","), TEXT_NAMES.join(","), "golden text names");
  want(g.scenarios.length, 33, "golden scenarios");
  for (const k of TEXT_NAMES) {
    ok(typeof g.texts[k] === "string" && g.texts[k].length > 0, "golden text " + k);
    want(m[k], g.texts[k], "text " + k + " equals the web text");
  }
  const shown = new Set();
  const body = (name) => g.picks[name] || g.bad_picks[name];
  for (const sc of g.scenarios) {
    let st = null;
    for (const p of sc.steps) {
      const d = p.desk && p.desk.pick ? { code: p.desk.code, body: body(p.desk.pick), reason: p.desk.reason } : p.desk;
      ok(d === null || typeof d === "object", sc.name + " desktop input");
      st = m.stepMonthsCost(st, m.fromInvoke(d), at(p.dt));
    }
    const card = m.buildMonthsCostCard(st || m.createMonthsCostState(), g.clock.mono + sc.card_dt);
    const exp = JSON.parse(J(sc.card).split(g.web_local_label).join(LOCAL).split(g.utc_hms).join(local(g.clock.wall)));
    want(card, exp, "scenario " + sc.name + " equals the web card");
    if (typeof card.message === "string") shown.add(card.message);
    if (typeof card.pill === "string") shown.add(card.pill);
  }
  for (const k of TEXT_NAMES) ok(shown.has(g.texts[k]), "text " + k + " is shown by a golden scenario (" + J(g.texts[k]) + ")");
}

// MC18 (r2, M-1; r3, N-73): the "Earlier N months" fold stays open when the card text changes. The renderer rebuilds the body when the
// card JSON changes (the API as_of moves on every 300 s poll; "N s ago" moves while kept), which made a NEW closed <details>.
// The web keeps one node (React), so the fold stays open there. Stub DOM, the REAL model and renderer; the user "opens" the
// fold (det.open = true) and each re-render must keep it open. It closes only when the rows go away, as on the web.
// N-73: a re-render removes the focused <summary> (focus fell to <body>); the new <summary> must get the focus back (no
// scroll), and a re-render must not take focus from anything else.
async function rowMC18(T) {
  const m = model(T);
  const okB = T.fix("ok");
  const asOf = (b, min) => {
    const c = clone(b);
    c.as_of = c.as_of.replace(/T(\d\d):(\d\d)/, (x, h, mi) => "T" + h + ":" + String(Number(mi) + min).padStart(2, "0"));
    return c;
  };
  ok(asOf(okB, 5).as_of !== okB.as_of && m.normalizeMonthsCost(asOf(okB, 5)).ok === true, "the +5 min body differs and is accepted");
  const t = focusHost();
  const dets = () => walk(t.body, []).filter((n) => n.tagName === "DETAILS");
  const sumOf = () => dets()[0].children[0];
  const held = (what) => {
    ok(sumOf().tagName === "SUMMARY", what + ": the fold has its summary");
    ok(t.doc.activeElement === sumOf(), what + ": keyboard focus is on the NEW summary, not <body> or the removed node");
  };
  const at = (dm) => ({ mono: CLOCK.mono + dm, wall: CLOCK.wall + dm });
  const good = (b) => m.fromInvoke({ code: 200, body: pick(b), reason: null });
  const draw = (s, dm, what) => {
    const wrote = m.renderMonthsCostCard(t.host, m.buildMonthsCostCard(s, CLOCK.mono + dm));
    ok(wrote === true, what + ": the card text changed, so the body was rebuilt (the test must exercise a re-render)");
    return wrote;
  };
  let s = m.stepMonthsCost(null, good(okB), at(0));
  draw(s, 0, "first");
  want(dets().length, 1, "one fold");
  ok(dets()[0].open !== true, "the fold starts closed");
  s = m.stepMonthsCost(s, good(asOf(okB, 5)), at(300000));
  draw(s, 300000, "as_of +5 min while closed");
  want(dets().length + "|" + (dets()[0].open === true), "1|false", "a closed fold stays closed");
  dets()[0].open = true;
  sumOf().focus();
  const firstSum = sumOf();
  s = m.stepMonthsCost(s, good(asOf(okB, 10)), at(600000));
  draw(s, 600000, "as_of +5 min");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold survives as_of +5 min");
  ok(sumOf() !== firstSum, "the summary node was rebuilt (the test exercises a real re-render)");
  held("as_of +5 min");
  s = m.stepMonthsCost(s, m.fromInvoke(null), at(900000));
  want(m.buildMonthsCostCard(s, CLOCK.mono + 900000).stateKey, "kept", "ok -> kept");
  draw(s, 900000, "ok -> kept");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold survives ok -> kept");
  held("ok -> kept");
  s = m.stepMonthsCost(s, m.fromInvoke({ code: null, body: null, reason: "timeout" }), at(1200000));
  want(m.buildMonthsCostCard(s, CLOCK.mono + 1200000).stateKey, "kept", "kept -> kept");
  draw(s, 1200000, "kept -> kept");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold survives kept -> kept");
  held("kept -> kept");
  s = m.stepMonthsCost(s, good(asOf(okB, 20)), at(1500000));
  draw(s, 1500000, "kept -> ok");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold survives kept -> ok");
  held("kept -> ok");
  const late = 1500000 + m.STALE_MS + 1000;
  want(m.buildMonthsCostCard(s, CLOCK.mono + late).stateKey, "stale", "ok -> stale");
  draw(s, late, "ok -> stale");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold survives ok -> stale");
  held("ok -> stale");
  ok(m.renderMonthsCostCard(t.host, m.buildMonthsCostCard(s, CLOCK.mono + late)) === false, "an identical card writes nothing");
  want(dets().length + "|" + (dets()[0].open === true), "1|true", "open fold untouched by an identical card");
  held("identical card");
  ok(t.doc.focusCalls.length > 1 && t.doc.focusCalls.slice(1).every((x) => x === true), "N-73: every focus restore (calls after the test's own first focus) is without scrolling (preventScroll)");
  // the rows go away (401 drops the table): the fold goes with them, and a later table starts closed, as a React remount does
  s = m.stepMonthsCost(s, m.fromInvoke({ code: 401, body: null, reason: "unauthorized" }), at(late + 1000));
  draw(s, late + 1000, "401");
  want(dets().length, 0, "no fold when the rows are gone");
  t.doc.activeElement = null;
  s = m.stepMonthsCost(s, good(okB), at(late + 2000));
  draw(s, late + 2000, "table back");
  want(dets().length + "|" + (dets()[0].open === true), "1|false", "a table that comes back starts closed");
  ok(t.doc.activeElement === null, "N-73: focus that left with the rows is not taken back when the table returns");
  // N-73 negative: focus on something else is left alone by a re-render
  const u = focusHost();
  const udets = () => walk(u.body, []).filter((n) => n.tagName === "DETAILS");
  let s2 = m.stepMonthsCost(null, good(okB), at(0));
  ok(m.renderMonthsCostCard(u.host, m.buildMonthsCostCard(s2, CLOCK.mono)), "second host first render");
  const other = u.doc.createElement("button");
  other.focus();
  udets()[0].open = true;
  s2 = m.stepMonthsCost(s2, good(asOf(okB, 5)), at(300000));
  ok(m.renderMonthsCostCard(u.host, m.buildMonthsCostCard(s2, CLOCK.mono + 300000)) === true, "second host re-rendered");
  ok(u.doc.activeElement === other, "N-73: a re-render does not take the focus from another element");
  want(udets().length + "|" + (udets()[0].open === true), "1|true", "open fold survives with focus elsewhere");
  want(t.log.length, 0, "no HTML string written");
}

// MC17: CRLF twin. The line-based rows (MC10 Rust contract, MC13 wiring, MC14 CI) on CRLF copies of the same text.
async function rowMC17(T) {
  const M = model(T);
  const tw = (rel) => crlf(T.rd(rel));
  const html = tw("src/index.html");
  ok((html.match(/\r\n/g) || []).length > 100, "the twin really is CRLF");
  wiring(html, tw("src/main.js"), tw("src-tauri/tauri.conf.json"), M);
  rustContract(tw("src-tauri/src/lib.rs"));
  ciSteps(tw(".github/workflows/ci.yml"));
  const g = JSON.parse(tw("scripts/fixtures/months-cost-golden.json"));
  want(sha(lf(tw("scripts/fixtures/months-cost-golden.json"))), GOLDEN_LF_SHA, "golden sha is LF-normalized");
  ok(Object.keys(g.raw).length === 9, "CRLF golden parses");
}

const ROWS = { MC1: rowMC1, MC2: rowMC2, MC3: rowMC3, MC4: rowMC4, MC5: rowMC5, MC6: rowMC6, MC7: rowMC7, MC8: rowMC8, MC9: rowMC9, MC10: rowMC10, MC11: rowMC11, MC12: rowMC12, MC13: rowMC13, MC14: rowMC14, MC15: rowMC15, MC16: rowMC16, MC17: rowMC17, MC18: rowMC18 };
async function runRows(root, ids, ctx) {
  const T = tree(root);
  const failed = [], passed = [];
  for (const id of ids) {
    try { await ROWS[id](T, ctx); console.log(id + " PASS"); passed.push(id); }
    catch (e) { console.log(id + " FAIL " + String((e && e.message) || e).split("\n")[0].split(DUMMY).join("[dummy]")); failed.push(id); }
  }
  return { failed, passed };
}
if (ROOT_ARG) {
  if (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json"))) { console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json"); process.exit(1); }
  const ids = ONLY.length ? ONLY : ALL_ROWS;
  if (!ids.every((i) => ALL_ROWS.includes(i))) { console.log("ROOT-LOAD STOP unknown row in --only"); process.exit(1); }
  const { failed, passed } = await runRows(ROOT_ARG, ids, { postBuild: false });
  console.log("check-months-cost --root: " + failed.length + " FAIL, " + passed.length + " PASS of " + ids.length + (passed.length ? " (PASS: " + passed.join(" ") + ")" : "") + (failed.length ? " (FAIL: " + failed.join(" ") + ")" : ""));
  // --root alone is fail-on-main: exit 0 only when every row FAILs. --only is a plain run on that tree: exit 0 only when every chosen row PASSes.
  process.exit(ONLY.length ? (failed.length === 0 ? 0 : 1) : (failed.length === ids.length ? 0 : 1));
}
const RUN_IDS = ONLY.length ? ONLY : ALL_ROWS;
if (!RUN_IDS.every((i) => ALL_ROWS.includes(i))) { console.log("STOP unknown row in --only"); process.exit(1); }
const { failed, passed } = await runRows(REPO, RUN_IDS, { postBuild: POST_BUILD });
console.log("check-months-cost: " + passed.length + "/" + RUN_IDS.length + " PASS" + (POST_BUILD ? " (--post-build)" : "") + (ONLY.length ? " (--only=" + ONLY.join(",") + ")" : ""));
process.exit(failed.length === 0 ? 0 : 1);
