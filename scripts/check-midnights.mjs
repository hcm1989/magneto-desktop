#!/usr/bin/env node
/**
 * CI (v1.85): desktop midnight-readings card, parity with magneto-web v1.84 (lib/midnights.mjs @ b1a53858). Rows DM1-DM13.
 * No deps, no token, loopback only (the fake binds 127.0.0.1 port 0). Built-ins and ./main-harness.mjs only.
 * Runs in ANY zone, no re-exec: the golden's one local-clock string (HH:MM:SS of a wall ms) is re-derived here with an
 * independent formatter, so CI runs it under UTC, Europe/Lisbon and America/Los_Angeles (LA kills a local-getDay mutant).
 * v1.84.1 lessons, built in from the start:
 *   - every text is split on /\r?\n/ and hashes are taken over LF-normalized text, so a Windows core.autocrlf=true
 *     checkout gives the same rows as Linux CI; DM12 re-runs the line-based rows on a CRLF twin (Linux CI never sees CRLF);
 *   - a plain run NEVER scans build output (its provenance is unknown) and says so: "DM11 build-scan SKIPPED";
 *     only --post-build scans the app binary, and there it MUST run: it FAILS when the binary is absent or older than
 *     any source file it embeds (a stale build), or when a needle is found (ASCII or UTF-16LE).
 * --base: fail-on-main against MIDNIGHTS_BASE (must equal the pinned base); expects DM1-DM13 FAIL, prints BASE-FAIL OK.
 *   A load problem prints BASE-LOAD STOP and exits 1. MIDNIGHTS_BASE and MIDNIGHTS_NO_FETCH are read only in --base.
 * --root=<absolute dir>: the rows against another tree (no git; box evidence that the rows fail on main).
 * --post-build: also scan the built binary (MIDNIGHTS_BIN, read only here; default src-tauri/target/debug/magneto-desktop[.exe]).
 * Git is spawned with an argument array and shell: false.
 * v1.85.1: DM13 no longer depends on file age. Its copies keep their source mtime (utimesSync, so Linux behaves like
 *   Windows CopyFileW) and the planted binary is timed against the newest COPY, not the wall clock; CI adds a cell that
 *   ages a copy of the tree by 2 h. Every DM11-DM13 failure path records a note (printed with MIDNIGHTS_DEBUG=1).
 * v1.85.2: the CI aged step sets MIDNIGHTS_DEBUG: '1' as step env (run lines unchanged); DM10 pins that value under
 *   a step-level env: key on the aged step (N-56, N-79).
 *   DM13 asserts each copy keeps its source mtime (|dst-src| <= 2000 ms) so an M-2 revert fails the aged cell (N-57).
 *   Notes use a single prefix; an inner DM13 source-scan does not re-push the DM11 note; a source-scan cause is named
 *   as such, not "plain run scanned or failed" (N-60). An inner DM12 dm10 does not re-push the DM10 note (N-78).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { makeEl, loadRealMain } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const BASE = ARGV.includes("--base");
const POST_BUILD = ARGV.includes("--post-build");
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const BASE_COMMIT = "18b04bfd81c0b1773d18bedb5177fa4694093899";
const WEB_SHA = "b1a538583986e3361786a8ac65f1747f67c1c6f4";
const WEB_LIB_SHA = "dfc705d9ff3993cc664b0eaee7fa58ff96171dbff757ea72bc6eb016b9216c5e";
const DUMMY = "dummy-v185-not-a-token";
const RUST_TOKEN = "t-midnights";
const PATH_LIT = "/telemetry/mystique/energy/midnights?days=31";
const GIT = ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.fsmonitor=false", "--no-optional-locks"];
const ROWS = ["DM1", "DM2", "DM3", "DM4", "DM5", "DM6", "DM7", "DM8", "DM9", "DM10", "DM11", "DM12", "DM13"];
const SEP = " \u00b7 ";
const J = (x) => JSON.stringify(x);
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const lf = (t) => (t == null ? null : t.replace(/\r\n/g, "\n"));
const lines = (t) => (t == null ? [] : t.split(/\r?\n/));
const debug = (id, e) => { if (process.env.MIDNIGHTS_DEBUG) console.log(id + " " + (e && e.stack || e)); };
const notes = [];

function git(cwd, args) {
  return spawnSync("git", [...GIT, ...args], { cwd, shell: false, encoding: "buffer", maxBuffer: 64 << 20 });
}
function treeReader(root) {
  const rdB = (p) => { try { return fs.readFileSync(path.join(root, p)); } catch { return null; } };
  return { root, rdB, rd: (p) => { const b = rdB(p); return b === null ? null : b.toString("utf8"); } };
}
function loadScript(src, name, globalName) {
  if (!src) return null;
  try {
    const c = { console, Intl, performance: { now: () => 0 } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(src, c, { filename: name });
    return c.window[globalName] || null;
  } catch (e) { debug(name, e); return null; }
}
function deq(a, b) { return J(a) === J(b); }

// The golden was made under TZ=UTC; its only local-clock string is HH:MM:SS of the wall t0. Re-derive it for this zone.
const HMS_LOCAL = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
function localHms(ms) { return HMS_LOCAL.format(new Date(ms)); }
function localize(card, utcHms, hms) { return JSON.parse(J(card).split(utcHms).join(hms)); }

// ---------- DM1: Rust {code, body, reason} -> the web proxy's result, for every reason; junk -> null ----------
function dm1(MD, g) {
  for (const [rust, name] of g.rust) {
    const v = { code: rust.code, body: typeof rust.body === "string" ? g.picks[rust.body] : rust.body, reason: rust.reason };
    if (!deq(MD.fromInvoke(v), g.inputs[name])) { notes.push("DM1 " + J(rust)); return false; }
  }
  const junk = [null, undefined, [], "x", 1, {}, { reason: "nope" }, { code: 200, body: [], reason: null }, { code: 200, body: null, reason: null },
    { code: 201, body: {}, reason: null }, { code: 0, body: null, reason: "http_error" }, { code: "500", body: null, reason: "http_error" },
    { code: 700, body: null, reason: "http_error" }, { code: 500.5, body: null, reason: "http_error" }, { code: 200, body: {}, reason: "ok" }];
  for (const j of junk) if (MD.fromInvoke(j) !== null) { notes.push("DM1 junk " + J(j)); return false; }
  const safe = new Set([MD.UNAUTH, MD.TOKEN_UNSET, MD.E_OLD_API, MD.E_BAD, MD.E_SCHEMA, MD.E_TIMEOUT, MD.E_UNREACH, MD.E_WAIT, MD.E_TZ]);
  for (const reason of ["token_unset", "timeout", "unreachable", "unauthorized", "not_found", "wait", "tz", "http_error", "bad_json", "bad_payload"]) {
    const err = MD.safeError(MD.fromInvoke({ code: 418, body: { detail: "<script>" }, reason }));
    if (!safe.has(err) && !/^midnights unavailable \(HTTP [1-5]\d\d\)$/.test(err)) return false;
  }
  return MD.safeError({ ok: false, code: 500, error: "<img src=x onerror=alert(1)>" }) === MD.E_UNREACH;
}

// ---------- DM2: normalize = web normalize on every golden input; helpers = src/energy-months.js ----------
function dm2(MD, EM, g) {
  for (const k of ["ok", "fresh", "empty", "hostile"]) {
    const n = MD.normalizeMidnights(g.picks[k]);
    if (!n.ok || n.view.rows.length !== 31) return false;
  }
  if (MD.normalizeMidnights(g.picks.ok).view.totals.present !== 29 || MD.normalizeMidnights(g.picks.fresh).view.totals.present !== 1) return false;
  if (MD.normalizeMidnights(g.picks.empty).view.totals.present !== 0) return false;
  for (const k of ["badshape", "schema2", "gap", "totals"]) {
    const raw = JSON.parse(J(g.raw.ok));
    if (k === "badshape") raw.days = raw.days.slice(1);
    if (k === "schema2") raw.schema_version = 2;
    if (k === "gap") raw.days[3].date = "2026-11-03";
    if (k === "totals") raw.totals.late = 0;
    if (!deq(MD.normalizeMidnights(raw), g.inputs[k])) { notes.push("DM2 " + k); return false; }
  }
  if (!EM) return false;
  const days = ["2026-12-01", "2026-01-09", "2026-13-01", "2026-02-31", "x", null, 7, "2026-1-1"];
  for (const d of days) if (MD.formatDayShort(d) !== EM.formatDayShort(d) || MD.formatDayLong(d) !== EM.formatDayLong(d)) return false;
  for (const a of ["2026-12-01T12:00:00+00:00", "2026-12-01T12:00:00Z", "2026-12-01T12:00:00.5+00:00", null])
    if (MD.asOfClock(a) !== EM.asOfClock(a)) return false;
  return MD.fmtKwh1(5354392) === "5354.4" && MD.fmtKwh1(5354350) === "5354.4" && MD.fmtKwh1(5354349) === "5354.3" && MD.fmtKwh3(5169920) === "5169.920" && MD.fmtKwh3(7) === "0.007";
}

// ---------- DM3: every golden card (40 cases) byte-equal, local clock re-derived for this zone ----------
function dm3(MD, g, goldenText) {
  if (!g || g.web_sha !== WEB_SHA || g.web_lib_sha256 !== WEB_LIB_SHA) return false;
  if (sha(lf(goldenText)) !== GOLDEN_LF_SHA) { notes.push("DM3 golden sha " + sha(lf(goldenText))); return false; }
  const hms = localHms(g.t0);
  let n = 0;
  for (const [name, c] of Object.entries(g.cases)) {
    let s = MD.createMidnightsState();
    c.seq.forEach((k, i) => { s = MD.stepMidnights(s, g.inputs[k], { mono: g.mono0 + i * g.step_ms, wall: g.t0 + i * g.step_ms }); });
    const got = MD.buildMidnightsCard(s, g.mono0 + Math.max(0, c.seq.length - 1) * g.step_ms);
    if (!deq(got, localize(c.card, c.clock, hms))) { notes.push("DM3 case " + name); return false; }
    n++;
  }
  return n === 40;
}

// ---------- DM4: the states, asserted directly (what a reviewer reads) ----------
function dm4(MD, g) {
  const run = (seq) => {
    let s = MD.createMidnightsState();
    seq.forEach((k, i) => { s = MD.stepMidnights(s, typeof k === "string" ? g.inputs[k] : k, { mono: 1000 + i * 300000, wall: g.t0 + i * 300000 }); });
    return { s, c: MD.buildMidnightsCard(s, 1000 + Math.max(0, seq.length - 1) * 300000) };
  };
  const st = (seq) => run(seq).c.stateKey;
  if (MD.buildMidnightsCard(MD.createMidnightsState()).stateKey !== "loading") return false;
  const ok = run(["ok"]).c;
  if (ok.stateKey !== "ok" || ok.tone !== "green" || ok.pill !== "29 of 31 days" || ok.recent.length !== 7 || ok.older.length !== 24) return false;
  if (ok.recent[0].label !== "Tue 1 Dec" + SEP + "today" || ok.recent[0].value !== "5354.4 kWh" || ok.recent[0].note !== "read 23:59 on 30 Nov") return false;
  if (ok.footer !== "2 missing" + SEP + "2 late" + SEP + "as of 12:00" || ok.stored !== "29 stored" + SEP + "1 Nov 2026 to 1 Dec 2026") return false;
  const fresh = run(["fresh"]).c;
  if (fresh.stateKey !== "ok" || fresh.pill !== "1 of 31 days" || fresh.recent[1].value !== "\u2014" || fresh.recent[1].note !== "no reading") return false;
  const empty = run(["empty"]).c;
  if (empty.stateKey !== "empty" || empty.tone !== "grey" || empty.recent.length !== 0 || empty.message !== "No midnight reading in the last 31 days. Newest stored: 2 Sep 2026.") return false;
  if (st(["wait"]) !== "waiting" || run(["wait"]).c.message !== MD.E_WAIT) return false;
  if (st(["tz"]) !== "error" || run(["tz"]).c.message !== MD.E_TZ) return false;
  if (st(["unauth"]) !== "unauth" || run(["unauth"]).c.message !== MD.UNAUTH) return false;
  for (const b of ["badjson", "badshape", "gap", "totals"]) if (st([b]) !== "error" || run([b]).c.message !== MD.E_BAD) return false;
  if (run(["schema2"]).c.message !== MD.E_SCHEMA) return false;
  if (!deq(run(["hostile"]).c, ok)) return false;
  if (st(["down"]) !== "error" || run(["down"]).c.message !== MD.E_UNREACH || run(["down"]).c.lastGood !== null) return false;
  // keep last good: 3 polls kept (dimmed), the 4th drops to error with "last good HH:MM:SS"
  for (let n = 1; n <= 3; n++) {
    const k = run(["ok"].concat(Array(n).fill("down"))).c;
    if (k.stateKey !== "kept" || !k.greyed || k.recent.length !== 7 || k.kept !== MD.E_UNREACH + SEP + "last good " + localHms(g.t0) + SEP + (n * 300) + " s ago") return false;
  }
  const dropped = run(["ok", "down", "down", "down", "down"]).c;
  if (dropped.stateKey !== "error" || dropped.lastGood !== "last good " + localHms(g.t0)) return false;
  for (const k of ["timeout", "h502", "h503", "h504", "invokeNull"]) if (st(["ok", k]) !== "kept") return false;
  for (const k of ["wait", "tz", "badshape", "token", "notfound", "h500", "h422"]) if (st(["ok", k]) === "kept") return false;
  if (st(["ok", "unauth"]) !== "unauth" || run(["ok", "unauth", "down"]).c.lastGood !== null) return false;
  if (st(["ok", "down", "fresh"]) !== "ok" || run(["ok", "down", "fresh"]).s.fails !== 0) return false;
  return st(["ok", "down", "wait"]) === "waiting";
}

// ---------- DM5: the real main.js boot: own 300 s chain, never the 12 s tick, paused while hidden ----------
async function dm5(root, g) {
  if (!root) return false;
  const rustOk = { code: 200, body: g.picks.ok, reason: null };
  const h = await loadRealMain(root, { invoke: (cmd) => (cmd === "fetch_midnights" ? Promise.resolve(rustOk) : Promise.reject(new Error("x"))) });
  if (!h.ctx.Midnights) return false;
  await h.boot();
  if (h.count("fetch_midnights") !== 1) return false;
  await h.advance(12000 * 10);
  if (h.count("fetch_midnights") !== 1) return false;
  await h.advance(300000 - 120000 - 1);
  if (h.count("fetch_midnights") !== 1) return false;
  await h.advance(1);
  if (h.count("fetch_midnights") !== 2) return false;
  await h.clickRefresh();
  if (h.count("fetch_midnights") !== 2) return false;
  await h.setHidden(true);
  await h.advance(900000);
  if (h.count("fetch_midnights") !== 2) return false;
  await h.setHidden(false);
  if (h.count("fetch_midnights") !== 3) return false;
  await h.advance(300000);
  if (h.count("fetch_midnights") !== 4) return false;
  // controller alone: out-of-order replies dropped, stop() publishes nothing more
  const MD = h.ctx.Midnights;
  const timers = [];
  const pend = [];
  const seen = [];
  const doc = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const ctl = MD.createMidnightsController({
    doc, setTimeoutFn: (f, ms) => { timers.push(ms); return timers.length; }, clearTimeoutFn() {},
    fetchFn: () => new Promise((r) => pend.push(r)), onCard: (c) => seen.push(c.stateKey), nowFn: () => ({ mono: 1, wall: g.t0 }),
  });
  const p1 = ctl.start();
  const p2 = (async () => { await Promise.resolve(); })();
  await p2;
  if (timers.some((ms) => ms !== 300000)) return false;
  ctl.stop();
  pend.forEach((r) => r({ ok: true, body: g.picks.ok }));
  await p1;
  if (seen.length !== 0) return false;
  // a poll that ends while hidden does not re-arm the chain (web lib/midnights.mjs schedule :330-332)
  const t2 = [];
  const pend2 = [];
  const doc2 = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const ctl2 = MD.createMidnightsController({
    doc: doc2, setTimeoutFn: (f, ms) => { t2.push(ms); return t2.length; }, clearTimeoutFn() {},
    fetchFn: () => new Promise((r) => pend2.push(r)), onCard() {}, nowFn: () => ({ mono: 1, wall: g.t0 }),
  });
  const p3 = ctl2.start();
  doc2.hidden = true;
  pend2.forEach((r) => r({ ok: true, body: g.picks.ok }));
  await p3;
  ctl2.stop();
  return t2.length === 0;
}

// ---------- DM6: the renderer in a fake DOM: text nodes only, 31 rows (7 + 24 in one <details>), hostile never shown ----------
function walk(n, out) {
  out.push(n);
  for (const c of n.children || []) walk(c, out);
  return out;
}
function dm6(MD, g) {
  const log = [];
  const doc = { createElement: (tag) => makeEl(tag, log) };
  const mk = () => {
    const host = makeEl("section", log);
    host.ownerDocument = doc;
    const h2 = makeEl("h2", log); const pill = makeEl("span", log); const cap = makeEl("p", log); const body = makeEl("div", log);
    host.querySelector = (sel) => ({ "#midnights-title": h2, ".md-pill": pill, ".md-caption": cap, ".md-body": body }[sel] || null);
    return { host, h2, pill, cap, body };
  };
  const card = (seq) => {
    let s = MD.createMidnightsState();
    seq.forEach((k, i) => { s = MD.stepMidnights(s, g.inputs[k], { mono: 1000 + i * 300000, wall: g.t0 + i * 300000 }); });
    return MD.buildMidnightsCard(s, 1000 + Math.max(0, seq.length - 1) * 300000);
  };
  const t = mk();
  if (MD.renderMidnightsCard(t.host, card(["hostile"])) !== true) return false;
  if (MD.renderMidnightsCard(t.host, card(["hostile"])) !== false) return false;
  if (t.host.attrs["data-state"] !== "ok" || t.host.attrs["data-greyed"] !== "0" || t.host.attrs["data-tone"] !== "green") return false;
  if (t.pill.textContent !== "29 of 31 days" || t.pill.hidden || t.h2.textContent !== MD.TITLE || t.cap.textContent !== MD.CAPTION) return false;
  const all = walk(t.body, []);
  const lis = all.filter((n) => n.tagName === "LI");
  const dets = all.filter((n) => n.tagName === "DETAILS");
  if (lis.length !== 31 || dets.length !== 1 || walk(dets[0], []).filter((n) => n.tagName === "LI").length !== 24) return false;
  if (dets[0].children[0].tagName !== "SUMMARY" || dets[0].children[0].textContent !== "Earlier 24 days") return false;
  if (lis[0].children.map((c) => c.textContent).join("|") !== "Tue 1 Dec" + SEP + "today|5354.4 kWh|read 23:59 on 30 Nov") return false;
  const blob = J(all.map((n) => [n.textContent, n.attrs])) + J(t.host.attrs);
  for (const p of ["<img", "<script", "/var/lib", "midnights.db", "onerror", "drop-me", "Europe/Lisbon"]) if (blob.includes(p)) return false;
  const e = mk();
  MD.renderMidnightsCard(e.host, card(["empty"]));
  if (e.host.attrs["data-state"] !== "empty" || walk(e.body, []).some((n) => n.tagName === "LI")) return false;
  const k = mk();
  MD.renderMidnightsCard(k.host, card(["ok", "down"]));
  if (k.host.attrs["data-state"] !== "kept" || k.host.attrs["data-greyed"] !== "1" || !walk(k.body, []).some((n) => n.className === "md-data md-dim")) return false;
  const u = mk();
  MD.renderMidnightsCard(u.host, card(["unauth"]));
  if (u.host.attrs["data-state"] !== "unauth" || !walk(u.body, []).some((n) => n.className === "md-msg md-err" && n.textContent === MD.UNAUTH)) return false;
  const w = mk();
  MD.renderMidnightsCard(w.host, card(["wait"]));
  if (w.host.attrs["data-state"] !== "waiting" || !walk(w.body, []).some((n) => n.className === "md-msg" && n.textContent === MD.E_WAIT)) return false;
  return log.length === 0;
}

// ---------- DM7: index.html + main.js wiring (line-based: split /\r?\n/) ----------
function dm7(html, main, MD) {
  if (!html || !main || !MD) return false;
  const L = lines(html);
  const at = (re) => L.findIndex((l) => re.test(l));
  const iMyst = at(/^\s*<details class="mg-group" aria-label="Mystique" open>$/);
  const iMonths = at(/^\s*<section id="mystique-energy-months" aria-label="Mystique energy by month">$/);
  const iCard = at(/^\s*<section id="midnights" data-midnights="1" aria-labelledby="midnights-title" title="[^"]*">$/);
  const iEnd = L.findIndex((l, i) => i > iMyst && /^\s*<\/details>$/.test(l));
  if (iMyst < 0 || iMonths < 0 || iCard < 0 || !(iMyst < iMonths && iMonths < iCard && iCard < iEnd)) return false;
  if (L.filter((l) => l.includes('id="midnights"')).length !== 1) return false;
  const block = L.slice(iCard, L.findIndex((l, i) => i > iCard && /^\s*<\/section>$/.test(l)) + 1);
  const want = ['title="' + MD.TOOLTIP + '"', '<h2 id="midnights-title">' + MD.TITLE + "</h2>", '<p class="md-caption">' + MD.CAPTION + "</p>",
    'aria-label="' + MD.TITLE + ': loading"', '<span class="md-pill" hidden></span>'];
  if (!want.every((w) => block.some((l) => l.includes(w)))) return false;
  if (block.some((l) => /<(button|input|select|textarea|form|a)\b/.test(l))) return false;
  const sc = L.map((l) => (l.match(/^\s*<script src="([^"]+)"><\/script>$/) || [])[1]).filter(Boolean);
  const iM = sc.indexOf("midnights.js");
  if (iM < 0 || sc.lastIndexOf("midnights.js") !== iM || iM !== sc.indexOf("main.js") - 1 || iM < sc.indexOf("energy-months.js")) return false;
  const M = lines(main);
  const iBoot = M.findIndex((l) => /^\s+startStatePersist\(\);$/.test(l));
  if (iBoot < 0 || !/^\s+startMidnights\(\);$/.test(M[iBoot + 1] || "")) return false;
  if (M.filter((l) => l.includes('invoke("fetch_midnights")')).length !== 1) return false;
  const f0 = M.findIndex((l) => l === "function startMidnights() {");
  const f1 = M.findIndex((l, i) => i > f0 && l === "}");
  if (f0 < 0 || f1 < 0) return false;
  const fn = M.slice(f0, f1 + 1).join("\n");
  return !/setInterval|12000|innerHTML|refresh/i.test(fn) && fn.includes("MD.fromInvoke(null)");
}

// ---------- DM8: lib.rs: one fixed path literal, closed reason set, no API text, registered, 12 tests ----------
function dm8(lib) {
  if (!lib) return false;
  const L = lines(lib);
  const code = (l) => !/^\s*\/\//.test(l);
  if (L.filter((l) => code(l) && l.includes("/telemetry/mystique/energy/midnights")).length !== 2) return false; // the const + the e2e path assert
  if (!L.includes('const MIDNIGHTS_PATH: &str = "' + PATH_LIT + '";')) return false;
  const h0 = L.findIndex((l) => l.includes("tauri::generate_handler!["));
  const h1 = L.findIndex((l, i) => i > h0 && /^\s*\]\)$/.test(l));
  if (h0 < 0 || L.slice(h0, h1).filter((l) => /^\s*fetch_midnights,?$/.test(l)).length !== 1) return false;
  const f0 = L.findIndex((l) => l === "async fn fetch_midnights() -> Result<serde_json::Value, String> {");
  const f1 = L.findIndex((l, i) => i > f0 && l === "}");
  if (f0 < 0 || f1 < 0) return false;
  const fn = L.slice(f0, f1 + 1).filter(code).join("\n");
  if (/format!\("\{[a-z_]*e[:}]|e\.to_string\(\)|\{e\}|\{e:|detail/.test(fn) || !fn.includes("format!(\"{}{MIDNIGHTS_PATH}\", base_url())")) return false;
  const r0 = L.findIndex((l) => l === "fn midnights_result(outcome: MidnightsOutcome) -> serde_json::Value {");
  const r1 = L.findIndex((l, i) => i > r0 && l === "}");
  const reasons = new Set();
  for (const l of L.slice(r0, r1)) for (const m of l.matchAll(/Some\("([a-z_]+)"\)/g)) reasons.add(m[1]);
  const want = ["token_unset", "unreachable", "timeout", "unauthorized", "not_found", "http_error", "bad_json", "bad_payload"];
  if (r0 < 0 || reasons.size !== want.length || !want.every((w) => reasons.has(w))) return false;
  if (!L.some((l) => l === '        Some("no energy snapshots yet") => "wait",') || !L.some((l) => l === '        Some("timezone unavailable") => "tz",')) return false;
  const t0 = L.findIndex((l) => l === "mod midnights_tests {");
  if (t0 < 0) return false;
  let t1 = L.findIndex((l, i) => i > t0 && l === "}");
  if (t1 < 0) t1 = L.length;
  const tests = L.slice(t0, t1).filter((l) => /^\s*#\[test\]$/.test(l)).length;
  const tok = L.map((l, i) => [l, i]).filter(([l]) => l.includes(RUST_TOKEN));
  return tests === 12 && tok.length >= 1 && tok.every(([, i]) => i > t0 && i < t1);
}

// ---------- DM9: the fake: loopback only, dummy token only, exact path and query, every mode, slow / stall ----------
function req(url, timeoutMs, token) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    let headerMs = -1;
    const r = http.request(url, { method: "GET", headers: { Authorization: "Bearer " + token, Connection: "close" }, agent: new http.Agent({ keepAlive: false }) }, (res) => {
      headerMs = Date.now() - t0;
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headerMs, totalMs: Date.now() - t0, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    const killer = setTimeout(() => r.destroy(Object.assign(new Error("timeout"), { headerMs })), timeoutMs);
    r.on("error", (e) => { clearTimeout(killer); reject(e); });
    r.on("close", () => clearTimeout(killer));
    r.end();
  });
}
async function dm9(fake) {
  if (!fake || typeof fake.listenFake !== "function" || fake.DUMMY !== DUMMY) return false;
  const want = ["ok", "fresh", "empty", "wait", "tz", "401", "404", "422", "500", "502", "503", "504", "badjson", "badshape", "schema2", "hostile", "slow", "stall"];
  if (!deq(fake.MODES, want)) return false;
  for (const m of want) {
    const has = !!fake.bodyFor(m);
    if (has === fake.NO_BODY_MODES.includes(m)) { notes.push("DM9 body " + m); return false; }
  }
  let threw = false;
  try { await fake.listenFake("ok", 0, "10.0.0.1"); } catch (e) { threw = e && e.code === "BAD_HOST"; }
  if (!threw) return false;
  const orig = console.log;
  const logged = [];
  console.log = (...a) => logged.push(a.join(" "));
  const servers = [];
  try {
    const s = await fake.listenFake("ok", 0); servers.push(s);
    const base = "http://127.0.0.1:" + s.address().port;
    const u = base + PATH_LIT;
    if ((await req(u, 3000, "not-the-dummy")).status !== 401) return false;
    if ((await req(base + "/telemetry/mystique/energy/midnights?days=30", 3000, DUMMY)).status !== 422) return false;
    if ((await req(base + "/telemetry/mystique/energy/months?days=31", 3000, DUMMY)).status !== 404) return false;
    const ok = await req(u, 3000, DUMMY);
    if (ok.status !== 200 || JSON.parse(ok.body).days.length !== 31) return false;
    s.setMode("wait"); const w = await req(u, 3000, DUMMY);
    s.setMode("tz"); const z = await req(u, 3000, DUMMY);
    if (w.status !== 503 || JSON.parse(w.body).detail !== "no energy snapshots yet" || z.status !== 503 || JSON.parse(z.body).detail !== "timezone unavailable") return false;
    s.setMode("hostile"); const ho = await req(u, 3000, DUMMY);
    if (!ho.body.includes("<img src=x onerror=alert(1)>")) return false;
    const slow = await fake.listenFake("slow", 0); const stall = await fake.listenFake("stall", 0); servers.push(slow, stall);
    const pu = (x) => "http://127.0.0.1:" + x.address().port + PATH_LIT;
    const [a, b] = await Promise.all([req(pu(slow), 10000, DUMMY), req(pu(stall), 10000, DUMMY)]);
    if (a.status !== 200 || a.totalMs < 5500 || JSON.parse(a.body).days.length !== 31) return false;
    if (b.status !== 200 || b.headerMs >= 1000 || b.totalMs < 5500 || JSON.parse(b.body).days.length !== 31) return false;
    return logged.every((l) => !l.includes(DUMMY) && !/authorization/i.test(l));
  } finally {
    console.log = orig;
    for (const x of servers) { try { x.close(); } catch { /* closed */ } }
  }
}

// ---------- DM10: ci.yml (line-based): plain + LA + Lisbon + --base + post-build after a build; cargo pins ----------
function dm10(ci) {
  if (!ci) return false;
  const L = lines(ci).map((l) => l.trimEnd());
  const idx = (s) => L.findIndex((l) => l.trim() === s);
  const plain = idx("- run: node scripts/check-midnights.mjs");
  const la = idx("- run: TZ=America/Los_Angeles node scripts/check-midnights.mjs");
  const lis = idx("- run: TZ=Europe/Lisbon node scripts/check-midnights.mjs");
  const base = idx("run: node scripts/check-midnights.mjs --base");
  const baseEnv = idx("MIDNIGHTS_BASE: " + BASE_COMMIT);
  const build = idx("run: cargo build --locked");
  const post = idx("run: node scripts/check-midnights.mjs --post-build");
  const tests = L.findIndex((l) => l.includes("cargo test --locked midnights_tests -- --test-threads=1"));
  const tpin = L.findIndex((l) => l.includes("test result: ok. 12 passed; 0 failed") && l.includes("midnights_tests"));
  const agedPlain = idx('node "$aged/scripts/check-midnights.mjs"');
  const agedPost = idx('MIDNIGHTS_BIN="$GITHUB_WORKSPACE/src-tauri/target/debug/magneto-desktop" node "$aged/scripts/check-midnights.mjs" --post-build');
  const agedTouch = L.findIndex((l) => l.includes("touch -d '2 hours ago'"));
  const unf = L.findIndex((l) => l.includes("grep -q 'test result: ok. 143 passed; 0 failed'"));
  const at = [plain, la, lis, base, baseEnv, build, post, tests, tpin, unf, agedTouch, agedPlain, agedPost];
  if (at.some((i) => i < 0)) { notes.push("DM10 " + J(at)); return false; }
  if (!(baseEnv < base && build < post && build < agedTouch && agedTouch < agedPlain && agedPlain < agedPost)) { notes.push("DM10 order " + J(at)); return false; }
  const n = L.filter((l) => l.includes("check-midnights.mjs")).length;
  if (n !== 7) { notes.push("DM10 check-midnights lines " + n); return false; }
  const agedName = L.findIndex((l) => l.includes("check-midnights and check-months-cost on a copy aged 2 h"));
  const agedEnv = L.findIndex((l, i) => i > agedName && i < agedTouch && l.trim() === "env:");
  let agedDbg = -1;
  if (agedEnv >= 0) {
    const envIndent = L[agedEnv].length - L[agedEnv].trimStart().length;
    for (let i = agedEnv + 1; i < agedTouch; i++) {
      if (L[i].trim() === "") continue;
      const ind = L[i].length - L[i].trimStart().length;
      if (ind <= envIndent) break;
      if (L[i].trim() === "MIDNIGHTS_DEBUG: '1'") { agedDbg = i; break; }
    }
  }
  if (agedName < 0 || agedEnv < 0 || agedDbg < 0 || !(agedName < agedEnv && agedEnv < agedDbg && agedDbg < agedTouch)) {
    notes.push("DM10 aged MIDNIGHTS_DEBUG " + J([agedName, agedEnv, agedDbg, agedTouch]));
    return false;
  }
  return true;
}

// ---------- DM11: leaks. Source: the dummy token only in scripts/ and docs/; the Rust test token only in its module.
// Build output: a plain run never scans it (SKIPPED, printed); --post-build must scan and fails on stale or absent ----------
// The app binary legitimately holds the pre-existing default base URL (lib.rs base_url), so the LAN address is not a
// build needle; DM11 checks it is absent from src/midnights.js instead.
const NEEDLES = [DUMMY, RUST_TOKEN];
function countIn(buf, needle) {
  let n = 0;
  for (const enc of ["latin1", "utf16le"]) {
    const nb = Buffer.from(needle, enc);
    let i = 0;
    while ((i = buf.indexOf(nb, i)) >= 0) { n++; i += nb.length; }
  }
  return n;
}
function scanSelfTest() {
  const b = Buffer.concat([Buffer.from("xx" + DUMMY + "yy", "latin1"), Buffer.from(RUST_TOKEN, "utf16le")]);
  return countIn(b, DUMMY) === 1 && countIn(b, RUST_TOKEN) === 1 && countIn(Buffer.from("clean"), DUMMY) === 0;
}
function newestSourceMs(root) {
  let m = 0;
  const visit = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) visit(p); else m = Math.max(m, fs.statSync(p).mtimeMs);
    }
  };
  for (const d of ["src", "src-tauri/src"]) visit(path.join(root, d));
  for (const f of ["src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json"]) m = Math.max(m, fs.statSync(path.join(root, f)).mtimeMs);
  return m;
}
function binPath(root) {
  if (process.env.MIDNIGHTS_BIN) return path.resolve(process.env.MIDNIGHTS_BIN);
  const exe = path.join(root, "src-tauri/target/debug/magneto-desktop.exe");
  return fs.existsSync(exe) ? exe : path.join(root, "src-tauri/target/debug/magneto-desktop");
}
/** -> {ok, line}. Never called by a plain run. */
function postBuildScan(root, bin) {
  if (!fs.existsSync(bin) || !fs.statSync(bin).isFile()) return { ok: false, line: "DM11 build-scan FAIL: no app binary at " + path.basename(bin) + " (--post-build must scan; build first)" };
  const age = fs.statSync(bin).mtimeMs - newestSourceMs(root);
  if (age < 0) return { ok: false, line: "DM11 build-scan FAIL: app binary is older than the sources it embeds (stale build, " + Math.round(-age / 1000) + " s)" };
  const buf = fs.readFileSync(bin);
  const counts = NEEDLES.map((n) => countIn(buf, n));
  let gen = 0;
  const genDir = path.join(root, "src-tauri/gen");
  if (fs.existsSync(genDir)) {
    const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else gen += NEEDLES.reduce((a, n) => a + countIn(fs.readFileSync(p), n), 0); } };
    visit(genDir);
  }
  const ok = counts.every((c) => c === 0) && gen === 0 && buf.length > 1 << 20;
  return { ok, line: "DM11 build-scan " + (ok ? "OK" : "FAIL") + ": binary " + buf.length + " bytes, hits dummy=" + counts[0] + " rust-test-token=" + counts[1] + " gen=" + gen };
}
function sourceScan(ctx) {
  if (!ctx.entries || !ctx.mdText || !scanSelfTest()) { notes.push("DM11 source-scan inputs " + J([!!ctx.entries, !!ctx.mdText, scanSelfTest()])); return false; }
  if (ctx.mdText.includes("192.168.") || ctx.mdText.includes(DUMMY) || ctx.mdText.includes(RUST_TOKEN)) { notes.push("DM11 LAN address or token in src/midnights.js"); return false; }
  for (const [name, text] of ctx.entries) {
    if (text.includes(DUMMY) && !name.startsWith("scripts/") && !name.startsWith("docs/")) { notes.push("DM11 dummy in " + name); return false; }
    if (text.includes(RUST_TOKEN) && name !== "src-tauri/src/lib.rs" && !name.startsWith("scripts/") && !name.startsWith("docs/")) { notes.push("DM11 rust token in " + name); return false; }
  }
  return true;
}
function dm11(ctx) {
  const src = sourceScan(ctx);
  ctx.sourceLine = "DM11 source-scan " + (src ? "OK" : "FAIL") + ": dummy only in scripts/ and docs/, the Rust test token only in lib.rs midnights_tests, no LAN address in src/midnights.js";
  if (!ctx.postBuild) { ctx.buildLine = "DM11 build-scan SKIPPED: a plain run never scans build output (unknown provenance); CI runs --post-build after cargo build"; return src; }
  const r = postBuildScan(ctx.root, binPath(ctx.root));
  ctx.buildLine = r.line;
  if (!r.ok) notes.push(r.line);
  return src && r.ok;
}

// ---------- DM12: CRLF twin: DM3, DM7, DM8, DM10 on a copy with every line ending CRLF; plus a planted foreign build ----------
async function dm12(ctx) {
  if (!ctx.root || !ctx.model) { notes.push("DM12 no root or model"); return false; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dm12-"));
  try {
    const files = ["src/index.html", "src/main.js", "src-tauri/src/lib.rs", ".github/workflows/ci.yml", "scripts/fixtures/midnights-golden.json"];
    for (const f of files) {
      const t = lf(fs.readFileSync(path.join(ctx.root, f), "utf8"));
      fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
      fs.writeFileSync(path.join(tmp, f), t.replace(/\n/g, "\r\n"));
    }
    const R = treeReader(tmp);
    const crs = files.map((f) => R.rd(f).split("\n").filter((l) => l.endsWith("\r")).length);
    if (crs.some((n) => n < 5)) { notes.push("DM12 CR counts " + J(crs)); return false; } // an LF-only split of the twin keeps a CR on every line (the v1.84 defect would show)
    const naive = lines(R.rd("src/index.html")).some((l) => l.endsWith("\r"));
    if (naive) { notes.push("DM12 lines() kept a CR"); return false; }
    let g; try { g = JSON.parse(R.rd("scripts/fixtures/midnights-golden.json")); } catch { notes.push("DM12 golden twin not JSON"); return false; }
    if (!dm3(ctx.model, g, R.rd("scripts/fixtures/midnights-golden.json"))) { notes.push("DM12 dm3"); return false; }
    if (!dm7(R.rd("src/index.html"), R.rd("src/main.js"), ctx.model)) { notes.push("DM12 dm7"); return false; }
    if (!dm8(R.rd("src-tauri/src/lib.rs"))) { notes.push("DM12 dm8"); return false; }
    const n0 = notes.length;
    const d10 = dm10(R.rd(".github/workflows/ci.yml"));
    notes.splice(n0);
    if (!d10) { notes.push("DM12 dm10"); return false; }
    return true;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- DM13: stale build output (M-3 lesson): a plain run ignores a planted foreign binary; --post-build rejects it ----------
// v1.85.1: independent of file age. The copies keep their source mtime (Windows CopyFileW does; Linux copyFileSync does
// not, so utimesSync makes both alike), and the planted binary is timed against the newest copy: old = newest - 1 h,
// fresh = max(now, newest) + 5 s. Every failure path records a note.
const DM13_FILES = ["src/midnights.js", "src-tauri/src/lib.rs", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "src-tauri/tauri.conf.json"];
function dm13(ctx) {
  const no = (why) => { notes.push("DM13 " + why); return false; };
  if (!ctx.root || !ctx.model) return no("no root or model");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dm13-"));
  try {
    for (const d of ["src", "src-tauri/src"]) fs.mkdirSync(path.join(tmp, d), { recursive: true });
    for (const f of DM13_FILES) {
      const src = path.join(ctx.root, f), dst = path.join(tmp, f);
      fs.copyFileSync(src, dst);
      const st = fs.statSync(src);
      fs.utimesSync(dst, st.atime, st.mtime);
      if (Math.abs(fs.statSync(dst).mtimeMs - st.mtimeMs) > 2000) return no("copy mtime not kept");
    }
    const newest = newestSourceMs(tmp);
    const bin = path.join(tmp, "src-tauri/target/debug/magneto-desktop");
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    const foreign = Buffer.concat([Buffer.alloc(2 << 20, 0x41), Buffer.from("x" + DUMMY + "x", "latin1"), Buffer.from(DUMMY, "utf16le")]);
    fs.writeFileSync(bin, foreign);
    const old = new Date(newest - 3600e3);
    fs.utimesSync(bin, old, old);
    const n0 = notes.length;
    const plainCtx = { ...ctx, root: tmp, postBuild: false };
    const plainOk = dm11(plainCtx);
    notes.splice(n0);
    if (!plainCtx.buildLine.includes("SKIPPED")) return no("plain run scanned: " + plainCtx.buildLine);
    if (!plainOk) {
      if (plainCtx.sourceLine && plainCtx.sourceLine.includes("source-scan FAIL")) return no("source-scan failed: " + plainCtx.sourceLine);
      return no("plain run failed: " + plainCtx.buildLine);
    }
    const stale = postBuildScan(tmp, bin);
    if (stale.ok || !stale.line.includes("stale build")) return no("planted old binary not stale: " + stale.line);
    const now = new Date(Math.max(Date.now(), newest) + 5000);
    fs.utimesSync(bin, now, now);
    const fresh = postBuildScan(tmp, bin);
    if (fresh.ok || !fresh.line.includes("dummy=2")) return no("planted fresh binary not counted: " + fresh.line);  // fresh but planted: the needle is counted
    fs.writeFileSync(bin, Buffer.alloc(2 << 20, 0x41)); fs.utimesSync(bin, now, now);
    const clean = postBuildScan(tmp, bin);
    if (!clean.ok) return no("fresh clean binary not OK: " + clean.line);                                          // fresh and clean: OK
    const absent = postBuildScan(tmp, bin + ".absent");
    if (absent.ok) return no("absent binary not FAIL: " + absent.line);                                            // absent: FAIL, never skipped
    return true;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// golden pin over LF-normalized bytes (a CRLF checkout hashes the same)
const GOLDEN_LF_SHA = "f35d6c1868b1d6170d50e1ad060b70d9418f1c40039f5fca824869cf1405b578";

function entriesFromGit(root, rev) {
  const listed = rev ? git(root, ["ls-tree", "-r", "--name-only", "-z", rev]) : git(root, ["ls-files", "-z"]);
  if (listed.status !== 0) return null;
  const out = [];
  for (const name of listed.stdout.toString("utf8").split("\0").filter(Boolean)) {
    if (rev) { const s = git(root, ["show", rev + ":" + name]); if (s.status === 0) out.push([name, s.stdout.toString("utf8")]); }
    else { try { out.push([name, fs.readFileSync(path.join(root, name)).toString("utf8")]); } catch { /* deleted in worktree */ } }
  }
  return out;
}
function entriesFromWalk(root) {
  const out = [];
  const skip = new Set([".git", "node_modules", "target", "gen"]);
  const visit = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(d, e.name); const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) visit(p, r); else if (!/^\.env/.test(e.name)) out.push([r, fs.readFileSync(p).toString("utf8")]);
    }
  };
  visit(root, "");
  return out;
}

async function rowsOf(ctx) {
  const R = new Map(ROWS.map((id) => [id, false]));
  const MD = ctx.model;
  const g = ctx.golden;
  const set = async (id, fn) => { let v = false; try { v = (await fn()) === true; } catch (e) { debug(id, e); v = false; } R.set(id, v); };
  await set("DM1", async () => !!MD && !!g && dm1(MD, g));
  await set("DM2", async () => !!MD && !!g && dm2(MD, ctx.em, g));
  await set("DM3", async () => !!MD && !!g && dm3(MD, g, ctx.goldenText));
  await set("DM4", async () => !!MD && !!g && dm4(MD, g));
  await set("DM5", async () => !!MD && !!g && ctx.runNet && await dm5(ctx.root, g));
  await set("DM6", async () => !!MD && !!g && dm6(MD, g));
  await set("DM7", async () => dm7(ctx.html, ctx.main, MD));
  await set("DM8", async () => dm8(ctx.lib));
  await set("DM9", async () => ctx.runNet && await dm9(ctx.fake));
  await set("DM10", async () => dm10(ctx.ci));
  await set("DM11", async () => dm11(ctx));
  await set("DM12", async () => ctx.runNet && await dm12(ctx));
  await set("DM13", async () => ctx.runNet && dm13(ctx));
  return R;
}

async function treeCtx(root, isRepo) {
  const T = treeReader(root);
  let golden = null;
  const goldenText = T.rd("scripts/fixtures/midnights-golden.json");
  try { golden = JSON.parse(goldenText); } catch { golden = null; }
  let fake = null;
  const fp = path.join(root, "scripts/fake-magneto-api-v185.mjs");
  if (fs.existsSync(fp)) { try { fake = await import(pathToFileURL(fp).href); } catch (e) { debug("fake", e); } }
  return {
    root, model: loadScript(T.rd("src/midnights.js"), "midnights.js", "Midnights"), em: loadScript(T.rd("src/energy-months.js"), "energy-months.js", "EnergyMonths"),
    golden, goldenText, html: T.rd("src/index.html"), main: T.rd("src/main.js"), lib: T.rd("src-tauri/src/lib.rs"), ci: T.rd(".github/workflows/ci.yml"),
    mdText: T.rd("src/midnights.js"), entries: isRepo ? entriesFromGit(root, null) : entriesFromWalk(root), fake, runNet: true, postBuild: POST_BUILD,
  };
}

console.log("check-midnights: zone=" + Intl.DateTimeFormat().resolvedOptions().timeZone + " offsetMin=" + new Date(Date.UTC(2026, 11, 1, 12)).getTimezoneOffset() + " node=" + process.version + (POST_BUILD ? " --post-build" : "") + (ROOT_ARG ? " --root" : ""));
if (!BASE) {
  const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
  const isRepo = !ROOT_ARG && git(root, ["rev-parse", "--is-inside-work-tree"]).status === 0;
  const ctx = await treeCtx(root, isRepo);
  const R = await rowsOf(ctx);
  for (const [k, v] of R) console.log(k + " " + (v ? "PASS" : "FAIL"));
  if (ctx.sourceLine) console.log(ctx.sourceLine);
  if (ctx.buildLine) console.log(ctx.buildLine);
  if (process.env.MIDNIGHTS_DEBUG) for (const n of notes) console.log("note " + n);
  const n = [...R.values()].filter(Boolean).length;
  console.log("check-midnights: " + n + "/" + R.size + " PASS");
  process.exit(n === R.size ? 0 : 1);
} else {
  const base = process.env.MIDNIGHTS_BASE || "";
  const stop = (why) => { console.log("BASE-LOAD STOP " + why); process.exit(1); };
  if (!/^[0-9a-f]{40}$/.test(base)) stop("MIDNIGHTS_BASE is not 40 lowercase hex");
  if (base !== BASE_COMMIT) stop("MIDNIGHTS_BASE is not the pinned base");
  if (git(REPO, ["cat-file", "-e", base + "^{commit}"]).status !== 0) {
    if (process.env.MIDNIGHTS_NO_FETCH === "1") stop("base commit absent and MIDNIGHTS_NO_FETCH=1");
    if (git(REPO, ["fetch", "--depth=1", "--no-tags", "origin", base]).status !== 0) stop("fetch --no-tags failed");
  }
  const show = (p) => { const r = git(REPO, ["show", base + ":" + p]); return r.status === 0 ? r.stdout.toString("utf8") : null; };
  if (show("src/main.js") === null || show("src-tauri/src/lib.rs") === null) stop("base files unreadable");
  let golden = null; try { golden = JSON.parse(show("scripts/fixtures/midnights-golden.json")); } catch { golden = null; }
  const ctx = {
    root: null, model: loadScript(show("src/midnights.js"), "midnights.js", "Midnights"), em: loadScript(show("src/energy-months.js"), "energy-months.js", "EnergyMonths"),
    golden, goldenText: show("scripts/fixtures/midnights-golden.json"), html: show("src/index.html"), main: show("src/main.js"), lib: show("src-tauri/src/lib.rs"),
    ci: show(".github/workflows/ci.yml"), mdText: show("src/midnights.js"), entries: entriesFromGit(REPO, base), fake: null, runNet: false, postBuild: false,
  };
  const R = await rowsOf(ctx);
  for (const [k, v] of R) console.log("base " + k + " " + (v ? "PASS" : "FAIL"));
  const fails = [...R].filter(([, v]) => !v).map(([k]) => k);
  const passes = [...R].filter(([, v]) => v).map(([k]) => k);
  const ok = fails.join(" ") === ROWS.join(" ") && passes.length === 0;
  console.log("base FAIL=[" + fails.join(" ") + "] PASS=[" + passes.join(" ") + "]");
  console.log(ok ? "BASE-FAIL OK" : "BASE-FAIL STOP");
  process.exit(ok ? 0 : 1);
}
