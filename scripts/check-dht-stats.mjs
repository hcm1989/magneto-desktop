/**
 * CI: v1.52 read-only Sabretooth DHT 1 h / 24 h card (paper d90d43ee §7.2). No deps. Failures are collected
 * (FAIL lines), never a crash.
 *  G  shared golden (sha-pinned, generated from the REAL magneto-web lib/dht-stats.mjs @ 9d76ccc6 by
 *     scripts/gen-leaf-dht-golden.mjs, D1 text map applied) replayed on src/dht-stats.js; 11 bodies sha-pinned
 *  P  parity: the MODEL block, de-indented, equals web lib/dht-stats.mjs:11-253 @ 9d76ccc6 except the 4-line
 *     D1 allow-list (web :19, :27, :28, :142): each holds the web line number, the old-line sha and the new text
 *  F  fromInvoke: the Rust {code, body, timeout} → the web /api/dht-stats result; 503 → E_WAIT (C1)
 *  C  fake-clock controller: own 30 s chain, paused while hidden, one fetch on visible, stale reply dropped
 *  H  REAL index.html scripts + main.js in scripts/main-harness.mjs: load order, cadence, no 12 s tick /
 *     Refresh hook, createElement / textContent only, 0 interactive elements, hostile text, texts, D1
 *  S  structure: placement, one GET-only Rust command on a constant path, CSS classes, no topic strings (n1),
 *     titles v1.52, package 0.15.0, CI steps and counts, cargo leaf_dht_tests token rules
 * Usage: node scripts/check-dht-stats.mjs [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, ".."));
const GOLDEN_SHA = "9b6f8e6d82042f636a5df3743331c9e80ae746f1e7ac286b0a4251ab849cf0f0";
const WEB_SHA = "1ad4955f93983cbbf1f32c8c84a29345628d3a0d5d164146813eab647b727393"; // web lib/dht-stats.mjs @ 9d76ccc6
const WEB_LH_SHA = "f8961b4e92539586c5848eb31bf0ead8ff19e5eb6acb02043e7952cd54504e2e"; // web lib/link-health.mjs (its import)
const MODEL_SHA = "afcad8e2b9a57f1dd313c56a2f9fad0a10d6d8226b9ae14ffe390ea2af7ebd27"; // web lib/dht-stats.mjs:11-253 @ 9d76ccc6
const MODEL_FIRST = 11, MODEL_LINES = 243, MODEL_EMPTY = 16;
// D1 allow-list (paper §5.3, n4): web line → sha of the old web line, the old web line, the desktop line (de-indented)
const D1 = {
  19: { oldSha: "2c8132326981d83130f4dca2573862ddc1721cf56761daac86bceffb2f127eb5",
    old: "var RESOLUTION = \"DHT11 \\u00b7 1 \\u00b0C / 1 % steps \\u00b7 panel air at the sensor, not room\";",
    now: "var RESOLUTION = \"DHT11 \\u00b7 panel air at the sensor, not room\";" },
  27: { oldSha: "b030a643c4904cfd8d8eb190aba34713847e3c4bbc42ac3c729b9cf4088fb026",
    old: "  \"everything resets when the API restarts. A mean shown to 1 decimal is an average of whole-number readings, \" +",
    now: "  \"everything resets when the API restarts. \" +" },
  28: { oldSha: "6d205734566d288ca1bdc8bba72535cc4a905d6c4aa37fb2992fec31f4aea923",
    old: "  \"not extra precision. A DHT11 reading is the air at the sensor inside the panel, not room ambient. \" +",
    now: "  \"A DHT11 reading is the air at the sensor inside the panel, not room ambient. \" +" },
  142: { oldSha: "136108fe3eeb4143ce85cfa30f3d65888355838cf3637e722b9122639ec4475f",
    old: "/** DHT11 readings are whole numbers; anything else to 1 decimal. */",
    now: "/** D1: integers print as-is, anything else to 1 decimal. */" },
};
// = web scripts/check-dht-stats.mjs:31-41 @ 9d76ccc6 (LF-normalised sha256)
const FIX = {
  "complete": "4054d82b9f2206deb29268b3f01a133842cfe39cbbd21a669416e15b46893c96",
  "building": "92974bc0fbfa0ae14c787a16673379a59a854a72dbe51f1c9f4ec89857e94cfa",
  "truncated": "cfe73f312ba5d1a5445edcab40c031ed7c83212e86b0256ecdad2ecf83f08cc6",
  "empty-1h": "e8bed1356d8c22ddb7c017335baa287c6f3dba542b0ef45f0f3fac79f84b8986",
  "linkdown": "50a39332f3d836376b1c9eac02a3cf8d51a555349634424ecb2c23810cc77ab7",
  "no-humidity": "4013bff765b54e89796435fd39e6494b75795d3b7279186068d4852206b4e365",
  "age-30": "968e3dc6922242c7685bb71d372aede7490e04750a0d3bafaec7679299bee3a7",
  "age-31": "260db0cf1471cb630ecb5c44969391ebba17ef4ed73709b166d4f71a45ae0d14",
  "old": "93f5fc557a9676053c340b7cd6c5f0d93ed12531f5ad239e4b88a25316988032",
  "hot": "f5af9488cd3f2f164501c30358704879b6d33573651307d8721bd10bba740203",
  "cold": "08e872ce0637ceea2b54b45a211a7086b91c4b713719ee57fba4ab574f0bad21",
};
const INTERACTIVE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "DETAILS", "SUMMARY", "LABEL"]);
const H2_TEXT = "Sabretooth DHT \u00b7 1 h / 24 h", LOADING = "loading\u2026", L_GAP = "Largest gap", L_HEAT = "Heat", L_API = "API \u2194 broker";
const GONE = "1 \u00b0C / 1 % steps";
const CMD = "fetch_sabretooth_dht_stats";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const rd = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return ""; } };
const J = (x) => JSON.stringify(x);
const lf = (s) => s.replace(/\r\n/g, "\n");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const tryRun = (f) => { try { return f(); } catch { return undefined; } };
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- G: golden ----
const gRaw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/leaf-dht-golden.json")); } catch { return Buffer.from("{}"); } })();
ok(sha(gRaw) === GOLDEN_SHA, "G0 golden sha pinned");
const GG = tryRun(() => JSON.parse(gRaw)) || {};
const G = GG.dht || {};
ok(!!GG.web_sha && GG.web_sha["lib/dht-stats.mjs"] === WEB_SHA && GG.web_sha["lib/link-health.mjs"] === WEB_LH_SHA, "G0 golden generated from web lib/dht-stats.mjs + lib/link-health.mjs @ 9d76ccc6");
const B = {};
for (const [k, h] of Object.entries(FIX)) {
  const raw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/dht-stats-bodies", k + ".json"), "utf8"); } catch { return ""; } })();
  ok(raw.length > 0 && sha(lf(raw)) === h, "G0 fixture " + k + ".json sha = web check-dht-stats.mjs:31-41");
  B[k] = tryRun(() => JSON.parse(raw)) || {};
}
ok(J(Object.keys(G.fixtures || {}).sort()) === J(Object.keys(FIX).sort()), "G0 golden covers the 11 fixtures");
ok(J(Object.keys(G.synthetic || {}).sort()) === J(["complete-decimal", "empty-24h-max"]), "G0 golden has the 2 synthetic bodies (D1, n3)");
const lhSrc = rd("src/link-health.js"), dsSrc = rd("src/dht-stats.js");
let L = null;
try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(lhSrc, c); vm.runInContext(dsSrc, c); L = c.window.DhtStats || null; } catch { L = null; }
ok(!!L, "G1 src/dht-stats.js (after src/link-health.js) defines window.DhtStats");
const fns = ["normalizeDhtStats", "pickDhtStats", "stepDhtStats", "buildDhtStatsCard", "createDhtStatsState", "createDhtStatsController",
  "safeError", "toneColor", "fromInvoke", "renderDhtStatsCard"];
const hasL = !!L && fns.every((f) => typeof L[f] === "function");
ok(hasL, "G1 DhtStats exports " + fns.join(", "));
const run = (seq) => { let s = null; const cards = []; for (const x of seq) { s = L.stepDhtStats(s, x); cards.push(L.buildDhtStatsCard(s)); } return { cards, s }; };
if (hasL) {
  for (const k of Object.keys(G.constants || {})) ok(J(L[k]) === J(G.constants[k]), "G2 constant " + k);
  ok(L.DHT_STATS_POLL_MS === 30000 && L.KEEP_FAILS === 3, "G2 30 000 ms chain, KEEP_FAILS 3 (Q2)");
  ok(L.RESOLUTION === "DHT11 \u00b7 panel air at the sensor, not room" && !L.TOOLTIP.includes("whole-number") && !L.TOOLTIP.includes("extra precision"), "G2 D1 texts: RESOLUTION and TOOLTIP");
  ok(J(L.buildDhtStatsCard(L.createDhtStatsState())) === J(G.empty), "G3 empty (loading) card");
  for (const [k, g] of Object.entries(G.fixtures || {})) {
    const b = B[k];
    ok(J(tryRun(() => L.normalizeDhtStats(b))) === J(g.normalized), "G3 normalizeDhtStats " + k);
    ok(J(tryRun(() => L.pickDhtStats(b))) === J(g.picked), "G3 pickDhtStats " + k);
    ok(J(tryRun(() => L.buildDhtStatsCard(L.stepDhtStats(null, { ok: true, body: L.pickDhtStats(b) })))) === J(g.card), "G3 card " + k);
  }
  for (const [k, g] of Object.entries(G.synthetic || {})) {
    ok(J(tryRun(() => L.buildDhtStatsCard(L.stepDhtStats(null, { ok: true, body: L.pickDhtStats(g.body) })))) === J(g.card) && J(L.normalizeDhtStats(g.body)) === J(g.normalized), "G3 synthetic " + k);
  }
  const sd = (G.synthetic || {})["complete-decimal"], se = (G.synthetic || {})["empty-24h-max"];
  ok(!!sd && sd.card.word.startsWith("23.4 \u00b0C") && sd.card.heat === "24 h max 25.3 \u00b0C \u00b7 display only", "G3 D1: a decimal reading prints to 1 decimal (23.4 °C, max 25.3 °C)");
  ok(!!se && se.card.heat === "24 h max \u2014 \u00b0C \u00b7 display only", "G3 n3: empty 24 h → Heat 24 h max — °C");
  for (const [k, q] of Object.entries(G.sequences || {})) {
    const r = run(q.inputs);
    ok(J(r.cards) === J(q.cards) && J(r.s) === J(q.state), "G4 sequence " + k);
  }
  const Q = G.sequences || {};
  ok(!!Q.okThen503 && Q.okThen503.cards[1].waiting && Q.okThen503.cards[1].empty && !Q.okThen503.cards[1].greyed && Q.okThen503.state.fails === 0 && Q.okThen503.state.data === null &&
    /^waiting for the first live DHT sample \u00b7 last update \d\d:\d\d$/.test(Q.okThen503.cards[1].message), "G4 C1: ok → 503 is waiting, no values, fails 0, last update kept");
  ok(!!Q.cold503 && Q.cold503.cards[0].waiting && Q.cold503.cards[0].message === L.WAITING, "G4 C1: a cold 503 is the plain waiting text");
  ok(!!Q.okThen500x4 && [1, 2, 3].every((i) => Q.okThen500x4.cards[i].greyed) && Q.okThen500x4.cards[4].empty && Q.okThen500x4.cards[4].error === "DHT stats unavailable (HTTP 500)", "G4 KEEP_FAILS: 3 dimmed W6 failures, the 4th is error only");
  ok(!!Q.okThen503ThenOk && Q.okThen503ThenOk.cards[2].stateKey === "ok", "G4 ok → 503 → ok recovers");
  const E = (code, error) => ({ ok: false, code, error });
  const sx = { e401: E(401, "x"), eBad: E(200, L.E_BAD), eHttp: E(500, "DHT stats unavailable (HTTP 500)"),
    eHttpOdd: E(503, "DHT stats unavailable (HTTP 999)"), eWait: E(503, L.E_WAIT), eDetail: E(500, "Invalid token detail"), nul: null };
  for (const [k, v] of Object.entries(G.safeError || {})) ok(J(L.safeError(sx[k])) === J(v), "G5 safeError " + k);
} else ok(false, "G2-G5 skipped: window.DhtStats missing");

// ---- P: parity (de-indent rule, paper §3.1; D1 allow-list) ----
(() => {
  const s = lf(dsSrc).split("\n");
  const a = s.indexOf("  // ---- MODEL (verbatim web lib/dht-stats.mjs) ----"), b = s.indexOf("  // ---- /MODEL ----");
  ok(a >= 0 && b > a && s.filter((l) => l.includes("---- MODEL (verbatim")).length === 1 && s.filter((l) => l.includes("---- /MODEL ----")).length === 1, "P0 exactly one MODEL marker pair");
  if (!(a >= 0 && b > a)) { ok(false, "P1-P5 skipped: no MODEL block"); return; }
  const blk = s.slice(a + 1, b);
  const badLines = blk.filter((l) => l !== "" && !l.startsWith("  "));
  ok(badLines.length === 0, "P1 every non-empty MODEL line starts with two spaces, got " + badLines.length + " bad");
  ok(blk.filter((l) => l === "").length === MODEL_EMPTY && blk.every((l) => l === "" || /\S/.test(l)), "P2 " + MODEL_EMPTY + " truly empty lines, no whitespace-only line");
  ok(blk.length === MODEL_LINES, "P3 MODEL block " + MODEL_LINES + " lines, got " + blk.length);
  const out = blk.map((l) => (l === "" ? "" : l.slice(2)));
  const nums = Object.keys(D1).map(Number);
  ok(J(nums) === J([19, 27, 28, 142]) && nums.every((n) => n >= MODEL_FIRST && n < MODEL_FIRST + MODEL_LINES), "P4 the D1 allow-list is web :19, :27, :28, :142 (inside :11-253)");
  for (const n of nums) {
    const i = n - MODEL_FIRST;
    ok(sha(D1[n].old) === D1[n].oldSha, "P4 D1 web :" + n + " old-line sha");
    ok(out[i] === D1[n].now, "P4 D1 web :" + n + " is the new text, got " + J(out[i]));
  }
  const back = out.map((l, i) => (D1[i + MODEL_FIRST] && l === D1[i + MODEL_FIRST].now ? D1[i + MODEL_FIRST].old : l));
  ok(sha(back.join("\n") + "\n") === MODEL_SHA, "P5 with the 4 D1 lines put back, the de-indented MODEL sha256 = web lib/dht-stats.mjs:11-253 @ 9d76ccc6");
  const imp = s.slice(0, a).filter((l) => /^\s*var .*global\.LinkHealth/.test(l));
  ok(imp.length === 1 && /^  var \{ [^}]+ \} = global\.LinkHealth;/.test(imp[0]), "P6 the web :9 import is one var {…} = global.LinkHealth line");
})();

// ---- F: fromInvoke (paper §3.2; web lib/magneto.ts:1033-1050) ----
if (hasL) {
  const good = B["complete"];
  const F = (r) => tryRun(() => L.fromInvoke(r));
  const E = (code, error) => ({ ok: false, code, error });
  ok(J(F(null)) === J(E(0, L.E_UNREACH)) && J(F(undefined)) === J(E(0, L.E_UNREACH)) && J(F("x")) === J(E(0, L.E_UNREACH)) && J(F([])) === J(E(0, L.E_UNREACH)), "F1 not an object → unreachable");
  ok(J(F({ code: null, body: null, timeout: true })) === J(E(0, L.E_TIMEOUT)), "F2 code null + timeout → DHT stats timeout");
  ok(J(F({ code: null, body: null, timeout: false })) === J(E(0, L.E_UNREACH)), "F3 code null, no timeout → unreachable");
  ok(J(F({ code: 401, body: null, timeout: false })) === J(E(401, L.UNAUTH)), "F4 401 → unauthorized");
  ok(J(F({ code: 404, body: null, timeout: false })) === J(E(404, L.E_OLD_API)), "F5 404 → needs a newer magneto-api");
  ok(J(F({ code: 503, body: { detail: "boom" }, timeout: false })) === J(E(503, L.E_WAIT)), "F6 503 → E_WAIT (C1), before the generic branch");
  ok(J(F({ code: 500, body: { detail: "boom" }, timeout: true })) === J(E(500, "DHT stats unavailable (HTTP 500)")), "F7 other non-200 → HTTP n (detail never shown)");
  ok(J(F({ code: 200, body: null, timeout: false })) === J(E(200, L.E_BAD)), "F8 200 + body null → bad payload");
  ok(J(F({ code: 200, body: { ...clone(good), schema_version: 2 }, timeout: false })) === J(E(200, L.E_SCHEMA)), "F9 200 + schema 2 → unsupported schema");
  ok(J(F({ code: 200, body: good, timeout: false })) === J({ ok: true, body: L.pickDhtStats(good) }), "F10 200 + good body → {ok:true, body: pickDhtStats(body)}");
  ok(J(F({ code: "200", body: good, timeout: false })) === J(E(0, L.E_UNREACH)), "F11 code \"200\" as a string → unreachable");
  const fx = F({ code: 200, body: { ...clone(good), detail: "SECRET-DETAIL-v152" }, timeout: false });
  const cx = tryRun(() => L.buildDhtStatsCard(L.stepDhtStats(null, fx)));
  ok(!!fx && fx.ok === true && !("detail" in fx.body) && !!cx && !J(cx).includes("SECRET-DETAIL"), "F12 an extra detail in the body is never shown");
} else ok(false, "F skipped: window.DhtStats missing");

// ---- C: controller (fake clock) ----
if (hasL) {
  let now = 0, tid = 0; const timers = new Map(); const calls = []; const pend = [];
  const listeners = {};
  const doc = { hidden: false, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); } };
  const cards = [];
  let manual = false;
  const fetchFn = () => { calls.push(now); if (manual) return new Promise((r) => pend.push(r)); return Promise.resolve({ ok: true, body: L.pickDhtStats(B["complete"]) }); };
  const ctl = L.createDhtStatsController({ fetchFn, onCard: (c) => cards.push(c), doc,
    setTimeoutFn: (fn, ms) => { tid++; timers.set(tid, { fn, at: now + ms }); return tid; }, clearTimeoutFn: (id) => timers.delete(id) });
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const advance = async (ms) => { const end = now + ms; for (;;) { let nx = null; for (const [id, t] of timers) if (t.at <= end && (!nx || t.at < nx[1].at)) nx = [id, t]; if (!nx) break; timers.delete(nx[0]); now = nx[1].at; void nx[1].fn(); await flush(); } now = end; };
  await ctl.start(); await flush();
  ok(J(calls) === J([0]) && cards.length === 1 && cards[0].stateKey === "ok", "C1 fetch at start");
  await advance(90000);
  ok(J(calls) === J([0, 30000, 60000, 90000]), "C2 then every 30 000 ms, got " + J(calls));
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); await flush();
  const nh = calls.length; await advance(120000);
  ok(calls.length === nh, "C3 no fetch while doc.hidden");
  doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush();
  ok(calls.length === nh + 1 && calls[calls.length - 1] === now, "C4 one immediate fetch on visible");
  manual = true; const nc = cards.length;
  await advance(30000);
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush();
  ok(pend.length === 2, "C5 two polls in flight");
  pend[1]({ ok: false, code: 500, error: "DHT stats unavailable (HTTP 500)" }); await flush();
  pend[0]({ ok: true, body: L.pickDhtStats(B["linkdown"]) }); await flush();
  ok(cards.length === nc + 1 && cards[cards.length - 1].greyed === true && cards[cards.length - 1].error.startsWith("DHT stats unavailable (HTTP 500)"), "C5 the stale (older) reply is dropped (seq gate)");
  ctl.stop();
  ok((listeners.visibilitychange || []).length === 0 && timers.size === 0, "C6 stop() removes the listener and the timer");
} else ok(false, "C skipped: window.DhtStats missing");

// ---- H: REAL main.js ----
const mkHost = (log) => {
  const host = makeEl("section", log);
  host.attrs.id = "dht-stats";
  const mk = (par, tag, cls) => { const e = makeEl(tag, log); if (cls) e.className = cls; par.appendChild(e); return e; };
  const head = mk(host, "div", "ds-head");
  const h2 = mk(head, "h2", ""); h2.attrs.id = "dht-stats-title";
  const foot = mk(head, "span", "ds-foot"); foot.hidden = true;
  const body = mk(host, "div", "ds-body");
  host.querySelector = (sel) => ({ "#dht-stats-title": h2, ".ds-foot": foot, ".ds-body": body })[sel] || null;
  return { host, h2, foot, body };
};
const walk = (e, all = []) => { all.push(e); for (const c of e.children || []) walk(c, all); return all; };
const txt = (e) => (e.children && e.children.length ? e.children.map(txt).join("") : e.textContent || "");
const hasCls = (e, c) => (" " + (e.className || "") + " ").includes(" " + c + " ");
const allText = (host) => walk(host).map((e) => (e.textContent || "") + " " + Object.values(e.attrs || {}).join(" ")).join(" ");
const boot = async (invoke) => {
  let h = null;
  try { h = await loadRealMain(ROOT, { invoke }); } catch { return null; }
  const parts = mkHost(h.htmlWrites);
  const orig = h.ctx.document.getElementById;
  h.ctx.document.getElementById = (id) => (id === "dht-stats" ? parts.host : orig(id));
  return { h, ...parts };
};
const GOOD = { code: 200, body: B["complete"], timeout: false };
let replies = [];
const route = (cmd) => (cmd === CMD ? (replies.length ? replies.shift() : Promise.resolve(GOOD)) : Promise.reject(new Error("offline")));
let first = null;
replies = [new Promise((r) => { first = r; })];
const t = await boot(route);
ok(!!t, "H0 harness loads index.html scripts");
if (t && hasL) {
  const { h, host, h2, body } = t;
  const sc = h.scripts;
  ok(sc.includes("dht-stats.js") && sc.indexOf("link-health.js") < sc.indexOf("dht-stats.js") && sc.indexOf("dht-stats.js") < sc.indexOf("main.js"), "H0 link-health.js < dht-stats.js < main.js");
  await h.boot();
  ok(h.count(CMD) === 1, "H1 exactly one invoke at boot");
  ok(h2.textContent === H2_TEXT && body.children.length === 1 && body.children[0].textContent === LOADING && hasCls(body.children[0], "ds-quiet") && host.attrs.title === L.TOOLTIP, "H7 before the first reply: h2 " + J(H2_TEXT) + ", body loading…, title = TOOLTIP");
  first(GOOD); await h.flush();
  await h.advance(29999);
  ok(h.count(CMD) === 1, "H2 none at +12 s / +24 s (never the 12 s tick)");
  await h.advance(1);
  ok(J(h.callTimes(CMD)) === J([0, 30000]), "H1 the next at +30 s, got " + J(h.callTimes(CMD)));
  const before = h.count(CMD);
  await h.clickRefresh(); await h.flush();
  ok(h.count(CMD) === before, "H2 no fetch on a Refresh click");
  ok(h.htmlWrites.length === 0, "H3 0 innerHTML / insertAdjacentHTML writes");
  const all = walk(host);
  ok(all.filter((e) => INTERACTIVE.has(e.tagName) || "tabindex" in (e.attrs || {}) || "onclick" in (e.attrs || {}) || "href" in (e.attrs || {})).length === 0, "H4 0 interactive elements inside #dht-stats");
  const keys = all.filter((e) => hasCls(e, "ds-key")).map((e) => e.textContent);
  ok(J(keys) === J(["1 h \u00b0C", "1 h %RH", "24 h \u00b0C", "24 h %RH", L_GAP, L_HEAT, L_API]), "H7 row keys …, Largest gap, Heat, API ↔ broker, got " + J(keys));
  ok(all.some((e) => hasCls(e, "ds-word") && e.textContent === "22 \u00b0C \u00b7 55 %RH" && hasCls(e, "ds-num")), "H3 word 22 °C · 55 %RH in class ds-num (createElement / textContent)");
  ok(all.some((e) => hasCls(e, "ds-res") && e.textContent === L.RESOLUTION), "H7 resolution line = D1 RESOLUTION");
  ok(!allText(host).includes(GONE) && !allText(host).includes("whole-number"), "H9 D1: " + J(GONE) + " absent from the DOM text, aria and title");
  const w = body.writes;
  await h.advance(30000);
  ok(body.writes === w, "H6 an identical card makes no DOM write");
  replies = [Promise.resolve({ code: 500, body: null, timeout: false })];
  await h.advance(30000);
  const all2 = walk(host);
  const dim = all2.filter((e) => hasCls(e, "ds-dim"));
  const err = all2.filter((e) => hasCls(e, "ds-err"));
  ok(dim.length === 1 && err.length === 1 && err[0].textContent.startsWith("DHT stats unavailable (HTTP 500) \u00b7 last update ") && !walk(dim[0]).includes(err[0]),
    "H7 good + one failure: error line outside .ds-dim and not dimmed itself");
  replies = [Promise.resolve({ code: 503, body: null, timeout: false })];
  await h.advance(30000);
  const all3 = walk(host);
  ok(body.children.length === 1 && hasCls(body.children[0], "ds-quiet") && /^waiting for the first live DHT sample \u00b7 last update \d\d:\d\d$/.test(body.children[0].textContent) && !all3.some((e) => hasCls(e, "ds-dim")) && host.attrs["data-state"] === "waiting",
    "H7 C1: a 503 is the quiet waiting line, no values, not dimmed");
  replies = [1, 2, 3, 4].map(() => Promise.resolve({ code: null, body: null, timeout: true }));
  await h.advance(30000);
  ok(body.children.length === 1 && body.children[0].textContent === L.E_TIMEOUT && host.attrs.title === L.TOOLTIP, "H7 a failure after waiting (no data) is error only");
  await h.setHidden(true); const hb = h.count(CMD); await h.advance(120000);
  ok(h.count(CMD) === hb, "H8 no fetch while hidden");
  await h.setHidden(false);
  ok(h.count(CMD) === hb + 1, "H8 one fetch on visible");
} else ok(false, "H skipped: harness or window.DhtStats missing");
// H5: hostile strings in the body; H9 on the decimal body
if (hasL) {
  const bad = "<img src=x onerror=alert(1)>";
  const hb = clone(B["complete"]); hb.since = bad; hb.as_of_source = bad; hb.detail = bad;
  const dec = (G.synthetic || {})["complete-decimal"];
  for (const [k, b] of [["hostile", hb], ["decimal", dec ? dec.body : null]]) {
    replies = [Promise.resolve({ code: 200, body: b, timeout: false })];
    const x = await boot(route);
    if (!x) { ok(false, "H5 harness failed to load"); continue; }
    await x.h.boot(); await x.h.flush();
    const all = walk(x.host);
    const text = allText(x.host);
    if (k === "hostile") ok(!all.some((e) => e.tagName === "IMG") && !text.includes("<img") && !text.includes("onerror") && x.h.htmlWrites.length === 0, "H5 hostile since / extra fields → no element, no markup text");
    else ok(all.some((e) => hasCls(e, "ds-word") && e.textContent.startsWith("23.4 \u00b0C")) && all.some((e) => hasCls(e, "ds-heat") && e.textContent === "24 h max 25.3 \u00b0C \u00b7 display only") && !text.includes(GONE), "H9 decimal body: 23.4 °C, Heat 25.3 °C, no " + J(GONE));
  }
} else ok(false, "H5 skipped: window.DhtStats missing");

// ---- S: structure ----
const html = rd("src/index.html"), main = rd("src/main.js"), lib = rd("src-tauri/src/lib.rs"), conf = rd("src-tauri/tauri.conf.json"), ci = rd(".github/workflows/ci.yml");
const grpA = html.indexOf('<details class="mg-group" aria-label="Sabretooth"'), grpB = grpA >= 0 ? html.indexOf("      </div>\n      </details>", grpA) : -1;
const iD = html.indexOf('<p id="dht"'), iS = html.indexOf('<section id="dht-stats"'), iR = html.indexOf('<section id="relay-state"');
ok(grpA >= 0 && grpA < iD && iD < iS && iS < iR && iS < grpB, "S1 order #dht → #dht-stats → #relay-state inside the Sabretooth group");
const sec = (html.match(/<section id="dht-stats"[\s\S]*?<\/section>/) || [""])[0];
ok(/data-dht-stats="1"/.test(sec) && /aria-labelledby="dht-stats-title"/.test(sec) && (sec.match(/role="group"/g) || []).length === 1, "S1 section data-dht-stats, aria-labelledby, one role=group");
ok(!!sec && !/<(button|a|input|select|textarea|details|summary|label)\b|tabindex|href=/i.test(sec), "S1 card markup has 0 interactive elements");
ok(/<h2 id="dht-stats-title">Sabretooth DHT · 1 h \/ 24 h<\/h2>/.test(sec), "S1 index.html h2 text in #dht-stats-title");
ok((lib.match(/async fn fetch_sabretooth_dht_stats\(\)/g) || []).length === 1 && /generate_handler!\[[\s\S]*?fetch_sabretooth_dht_stats[\s\S]*?\]/.test(lib), "S2 one registered command, no args");
ok(lib.includes('const DHT_STATS_PATH: &str = "/telemetry/sabretooth/dht/stats";'), "S2 constant DHT_STATS_PATH");
const fn = (lib.match(/async fn fetch_sabretooth_dht_stats\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!fn && /\.get\(format!\("\{\}\{DHT_STATS_PATH\}"/.test(fn) && !/\.(post|put|patch|delete|request)\(/.test(fn), "S3 GET only on DHT_STATS_PATH");
ok(!!fn && !/net_err|to_string\(\)|\{e\}|\{e:|\/control\//.test(fn) && /relays_result\(/.test(fn), "S3 relays_result, no net_err, to_string(), {e} or /control/ in the fn");
ok(!!fn && !/println!|eprintln!|log::|dbg!/.test(fn), "S6 no println! / eprintln! / log:: in the fn");
ok(/async fn fetch_sabretooth_dht\(\)/.test(lib), "S3 the existing fetch_sabretooth_dht command stays");
ok(!/\sstyle="|\son[a-z]+=/i.test(sec), "S4 #dht-stats has no style= or on*= attributes");
const style = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const outside = (() => { const a = dsSrc.indexOf("// ---- /MODEL ----"); return a >= 0 ? dsSrc.slice(a) : ""; })();
const classes = [...new Set([...stripComments(outside).matchAll(/"(ds-[a-z]+(?: ds-[a-z]+)*)"/g)].flatMap((m) => m[1].split(" ")))];
const dsRules = style.split("\n").filter((l) => l.trim().startsWith("#dht-stats")).join("\n");
const inCss = (c) => new RegExp("\\." + c + "(?![\\w-])").test(dsRules);
ok(classes.length >= 14 && classes.every(inCss), "S4 every renderer class exists in a #dht-stats rule of the one <style>: " + classes.filter((c) => !inCss(c)));
const css = (c) => (style.match(new RegExp("#dht-stats \\." + c + " \\{ color: (#[0-9a-f]{6}); \\}")) || [])[1];
ok(hasL && css("ds-num") === L.C_NUM && css("ds-grey") === L.C_GREY && /#dht-stats \.ds-dim \{ opacity: 0\.6; \}/.test(style) && L.OPACITY_STALE === 0.6, "S4 word colours and dim opacity = model C_NUM / C_GREY / OPACITY_STALE");
ok(!!dsSrc && !/innerHTML|insertAdjacentHTML|outerHTML|addEventListener|tabIndex|tabindex|\.style\b/.test(stripComments(outside)), "S4 renderer: no raw-HTML sink, listener, tabindex or style");
ok(!!dsSrc && !/qe\/|home\/muscle|magneto\/|\/set|\/control\//.test(dsSrc), "S5 no qe/, home/muscle, magneto/, /set or /control/ in src/dht-stats.js (n1)");
const st = (main.match(/function startDhtStats\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!st && /invoke\("fetch_sabretooth_dht_stats"\)/.test(st) && !/setInterval|AUTO_REFRESH_MS|refresh/i.test(st) && (main.match(/startDhtStats\(\)/g) || []).length === 2 && (main.match(/fetch_sabretooth_dht_stats/g) || []).length === 1, "S5b startDhtStats: own controller, started once, one invoke site");
ok(!/DhtStats|dht-stats|dhtStats/.test(main.replace(st, "").replace(/startDhtStats\(\);/, "").replace(/let dhtStatsCtrl = null;/, "").replace(/\/\/[^\n]*/g, "")), "S5c main.js: the DHT stats card is not wired into groupSum / refresh / the mission strip (Q10)");
ok(html.includes("<title>Magneto — v0.31.1</title>") && html.includes("<h1>Magneto — v0.31.1</h1>") && html.includes("desktop v0.31.1)") && conf.includes('"title": "Magneto — v0.31.1"'), "S7 titles v1.52, sub line desktop v0.31.1 (Q3)");
ok(tryRun(() => JSON.parse(rd("package.json")).version) === "0.31.1" && tryRun(() => JSON.parse(conf).version) === "0.31.1" && /(^|\n)\[package\][\s\S]*?\nversion = "0\.31\.1"/.test(rd("src-tauri/Cargo.toml")), "S7 version 0.31.1 in package.json, tauri.conf.json, Cargo.toml (Q4)");
ok(ci.includes("node scripts/check-dht-stats.mjs") && /cargo test --locked leaf_dht_tests 2>&1\)[\s\S]{0,120}grep -q '8 passed'/.test(ci) && ci.includes("test result: ok. 301 passed; 0 failed"), "S7 ci.yml runs the check, leaf_dht_tests 8 passed, unfiltered 70");
const cnt = (s, x) => s.split(x).length - 1;
ok(!!outside && [LOADING, L_GAP, L_HEAT, L_API].every((x) => cnt(outside, x) === 1), "S8 renderer literals exactly once outside the MODEL");
const mod = (lib.match(/mod leaf_dht_tests \{[\s\S]*?(?=\n#\[cfg\(test\)\]\nmod |$(?![\s\S]))/) || [""])[0];
ok(!!mod && cnt(mod, "remove_var(") === 0, "S9 leaf_dht_tests: 0 remove_var");
const iEmpty = mod.indexOf('set_var("MAGNETO_API_TOKEN", "")'), iRestore = mod.lastIndexOf('set_var("MAGNETO_API_TOKEN", "t-leafdht")');
ok(iEmpty >= 0 && iRestore > iEmpty, "S9 set_var(TOKEN, \"\") and a later set_var(TOKEN, \"t-leafdht\")");
const t7 = (mod.match(/fn token_empty_sends_nothing\(\)[\s\S]*?\n    }\n/) || [""])[0];
ok(/serve\(/.test(t7) && /env_lock\(\)/.test(t7) && /for c in BOTH/.test(t7) && cnt(t7, 'std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok("")') === 2 && /fetch_sabretooth_dht_stats\(\)/.test(mod) && /fetch_leaves_age\(\)/.test(mod), "S9 test 7: env_lock, live serve() base, both commands, Ok(\"\") before and after");
ok((mod.match(/#\[test\]/g) || []).length === 8, "S9 8 cargo tests in leaf_dht_tests");
ok(/DHT_STATS_PATH, "\/telemetry\/sabretooth\/dht\/stats"/.test(mod), "S9 paths_are_constants pins DHT_STATS_PATH");

console.log(`check-dht-stats: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
