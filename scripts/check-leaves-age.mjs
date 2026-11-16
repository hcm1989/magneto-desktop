/**
 * CI: v1.52 read-only leaf-age card (paper d90d43ee §7.2). No deps. Failures are collected (FAIL lines),
 * never a crash.
 *  G  shared golden (sha-pinned, generated from the REAL magneto-web lib/leaves-age.mjs @ 9d76ccc6 by
 *     scripts/gen-leaf-dht-golden.mjs) replayed on src/leaves-age.js; 5 fixture bodies sha-pinned
 *  P  parity: the MODEL block, de-indented, is byte-identical with web lib/leaves-age.mjs:11-208 @ 9d76ccc6
 *     (no allow-list)
 *  F  fromInvoke: the Rust {code, body, timeout} → the web /api/leaves-age result (503 → HTTP 503)
 *  C  fake-clock controller: own 30 s chain, paused while hidden, one fetch on visible, stale reply dropped
 *  H  REAL index.html scripts + main.js in scripts/main-harness.mjs: load order, cadence, no 12 s tick /
 *     Refresh hook, createElement / textContent only, 0 interactive elements, hostile text, renderer texts
 *  S  structure: placement, one GET-only Rust command on a constant path, CSS classes, no topic strings (n1),
 *     titles v1.52, package 0.15.0, CI steps and counts, cargo leaf_dht_tests token rules
 * Usage: node scripts/check-leaves-age.mjs [repo-root]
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
const WEB_SHA = "bd33d90bbd1de1c55c9b2c84067dd4b3e95e243df84ca0d73bdc713c7b3bcea0"; // web lib/leaves-age.mjs @ 9d76ccc6
const WEB_LH_SHA = "f8961b4e92539586c5848eb31bf0ead8ff19e5eb6acb02043e7952cd54504e2e"; // web lib/link-health.mjs (its import)
const MODEL_SHA = "599c865c24c6f4daf4104d51cbd102a1e657e2c26fff4de168998b7ce3f5600e"; // web lib/leaves-age.mjs:11-208 @ 9d76ccc6
const MODEL_LINES = 198, MODEL_EMPTY = 12;
// = web scripts/check-leaves-age.mjs:31-35 @ 9d76ccc6 (LF-normalised sha256)
const FIX = {
  "normal": "dc0d41a62027d0c7d29071c4a423d9dfa853b7e524136f8c1e48ce60ad53bb95",
  "restart": "186e7b9d748fac057ab5745faf85218653719c3b876ad6a8a83efc6808114d88",
  "linkdown": "1e5987b05f01ff1e6a95d09fc14e83f81d9b79708b2457a581d60db122aba5a1",
  "quiet-day": "b9a91524e4af4544f60e14a5e83b2b56226295430491004d162afb282cce1a00",
  "apocalypse-heard": "d45451b0506da1ac86d81061f9bd812b28da6d22fe8cf960b564da9db186505a",
};
const INTERACTIVE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "DETAILS", "SUMMARY", "LABEL"]);
const H2_TEXT = "Leaf ages \u00b7 live only", LOADING = "loading\u2026", L_API = "API \u2194 broker", SUB_INDENT = "\u00a0\u00a0";
const CMD = "fetch_leaves_age";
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
const G = GG.leaves || {};
ok(!!GG.web_sha && GG.web_sha["lib/leaves-age.mjs"] === WEB_SHA && GG.web_sha["lib/link-health.mjs"] === WEB_LH_SHA, "G0 golden generated from web lib/leaves-age.mjs + lib/link-health.mjs @ 9d76ccc6");
const B = {};
for (const [k, h] of Object.entries(FIX)) {
  const raw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/leaves-age-bodies", k + ".json"), "utf8"); } catch { return ""; } })();
  ok(raw.length > 0 && sha(lf(raw)) === h, "G0 fixture " + k + ".json sha = web check-leaves-age.mjs:31-35");
  B[k] = tryRun(() => JSON.parse(raw)) || {};
}
ok(J(Object.keys(G.fixtures || {}).sort()) === J(Object.keys(FIX).sort()), "G0 golden covers the 5 fixtures");
const lhSrc = rd("src/link-health.js"), laSrc = rd("src/leaves-age.js");
let L = null;
try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(lhSrc, c); vm.runInContext(laSrc, c); L = c.window.LeavesAge || null; } catch { L = null; }
ok(!!L, "G1 src/leaves-age.js (after src/link-health.js) defines window.LeavesAge");
const fns = ["normalizeLeavesAge", "pickLeavesAge", "stepLeavesAge", "buildLeavesAgeCard", "createLeavesAgeState", "createLeavesAgeController",
  "safeError", "toneColor", "fromInvoke", "renderLeavesAgeCard"];
const hasL = !!L && fns.every((f) => typeof L[f] === "function");
ok(hasL, "G1 LeavesAge exports " + fns.join(", "));
const run = (seq) => { let s = null; const cards = []; for (const x of seq) { s = L.stepLeavesAge(s, x); cards.push(L.buildLeavesAgeCard(s)); } return { cards, s }; };
if (hasL) {
  for (const k of Object.keys(G.constants || {})) ok(J(L[k]) === J(G.constants[k]), "G2 constant " + k);
  ok(L.LEAVES_AGE_POLL_MS === 30000 && L.KEEP_FAILS === 3, "G2 30 000 ms chain, KEEP_FAILS 3 (Q2)");
  ok(J(L.buildLeavesAgeCard(L.createLeavesAgeState())) === J(G.empty), "G3 empty (loading) card");
  for (const [k, g] of Object.entries(G.fixtures || {})) {
    const b = B[k];
    ok(J(tryRun(() => L.normalizeLeavesAge(b))) === J(g.normalized), "G3 normalizeLeavesAge " + k);
    ok(J(tryRun(() => L.pickLeavesAge(b))) === J(g.picked), "G3 pickLeavesAge " + k);
    ok(J(tryRun(() => L.buildLeavesAgeCard(L.stepLeavesAge(null, { ok: true, body: L.pickLeavesAge(b) })))) === J(g.card), "G3 card " + k);
  }
  for (const [k, q] of Object.entries(G.sequences || {})) {
    const r = run(q.inputs);
    ok(J(r.cards) === J(q.cards) && J(r.s) === J(q.state), "G4 sequence " + k);
  }
  const Q = G.sequences || {};
  ok(!!Q.okThen503x4 && [1, 2, 3].every((i) => Q.okThen503x4.cards[i].greyed && /^leaf ages unavailable \(HTTP 503\) \u00b7 last update \d\d:\d\d$/.test(Q.okThen503x4.cards[i].error)) &&
    Q.okThen503x4.cards[4].empty && Q.okThen503x4.cards[4].error === "leaf ages unavailable (HTTP 503)", "G4 leaves 503 is a plain HTTP 503 failure: 3 dimmed with last update, the 4th error only");
  ok(!!Q.okThen500x4 && Q.okThen500x4.cards[4].empty && !!Q.okThenTimeoutx4 && Q.okThenTimeoutx4.cards[4].error === L.E_TIMEOUT, "G4 KEEP_FAILS: 500 ×4, timeout ×4");
  const E = (code, error) => ({ ok: false, code, error });
  const sx = { e401: E(401, "x"), eBad: E(200, L.E_BAD), eHttp: E(503, "leaf ages unavailable (HTTP 503)"),
    eHttpOdd: E(503, "leaf ages unavailable (HTTP 999)"), eDetail: E(500, "Invalid token detail"), nul: null };
  for (const [k, v] of Object.entries(G.safeError || {})) ok(J(L.safeError(sx[k])) === J(v), "G5 safeError " + k);
} else ok(false, "G2-G5 skipped: window.LeavesAge missing");

// ---- P: parity (de-indent rule, paper §3.1; no allow-list) ----
(() => {
  const s = lf(laSrc).split("\n");
  const a = s.indexOf("  // ---- MODEL (verbatim web lib/leaves-age.mjs) ----"), b = s.indexOf("  // ---- /MODEL ----");
  ok(a >= 0 && b > a && s.filter((l) => l.includes("---- MODEL (verbatim")).length === 1 && s.filter((l) => l.includes("---- /MODEL ----")).length === 1, "P0 exactly one MODEL marker pair");
  if (!(a >= 0 && b > a)) { ok(false, "P1-P5 skipped: no MODEL block"); return; }
  const blk = s.slice(a + 1, b);
  const badLines = blk.filter((l) => l !== "" && !l.startsWith("  "));
  ok(badLines.length === 0, "P1 every non-empty MODEL line starts with two spaces, got " + badLines.length + " bad");
  ok(blk.filter((l) => l === "").length === MODEL_EMPTY && blk.every((l) => l === "" || /\S/.test(l)), "P2 " + MODEL_EMPTY + " truly empty lines, no whitespace-only line");
  ok(blk.length === MODEL_LINES, "P3 MODEL block " + MODEL_LINES + " lines, got " + blk.length);
  const out = blk.map((l) => (l === "" ? "" : l.slice(2))).join("\n") + "\n";
  ok(sha(out) === MODEL_SHA, "P4 de-indented MODEL sha256 = web lib/leaves-age.mjs:11-208 @ 9d76ccc6, got " + sha(out));
  const imp = s.slice(0, a).filter((l) => /^\s*var .*global\.LinkHealth/.test(l));
  ok(imp.length === 1 && /^  var \{ [^}]+ \} = global\.LinkHealth;/.test(imp[0]), "P6 the web :9 import is one var {…} = global.LinkHealth line");
})();

// ---- F: fromInvoke (paper §3.2; web lib/magneto.ts:1007-1024) ----
if (hasL) {
  const good = B["normal"];
  const F = (r) => tryRun(() => L.fromInvoke(r));
  const E = (code, error) => ({ ok: false, code, error });
  ok(J(F(null)) === J(E(0, L.E_UNREACH)) && J(F(undefined)) === J(E(0, L.E_UNREACH)) && J(F("x")) === J(E(0, L.E_UNREACH)) && J(F([])) === J(E(0, L.E_UNREACH)), "F1 not an object → unreachable");
  ok(J(F({ code: null, body: null, timeout: true })) === J(E(0, L.E_TIMEOUT)), "F2 code null + timeout → leaf ages timeout");
  ok(J(F({ code: null, body: null, timeout: false })) === J(E(0, L.E_UNREACH)), "F3 code null, no timeout → unreachable");
  ok(J(F({ code: 401, body: null, timeout: false })) === J(E(401, L.UNAUTH)), "F4 401 → unauthorized");
  ok(J(F({ code: 404, body: null, timeout: false })) === J(E(404, L.E_OLD_API)), "F5 404 → needs magneto-api 0.112.0");
  ok(J(F({ code: 503, body: { detail: "boom" }, timeout: false })) === J(E(503, "leaf ages unavailable (HTTP 503)")), "F6 503 → HTTP 503 (no waiting state on leaves)");
  ok(J(F({ code: 500, body: { detail: "boom" }, timeout: true })) === J(E(500, "leaf ages unavailable (HTTP 500)")), "F7 other non-200 → HTTP n (detail never shown)");
  ok(J(F({ code: 200, body: null, timeout: false })) === J(E(200, L.E_BAD)), "F8 200 + body null → bad payload");
  ok(J(F({ code: 200, body: { ...clone(good), schema_version: 2 }, timeout: false })) === J(E(200, L.E_SCHEMA)), "F9 200 + schema 2 → unsupported schema");
  ok(J(F({ code: 200, body: good, timeout: false })) === J({ ok: true, body: L.pickLeavesAge(good) }), "F10 200 + good body → {ok:true, body: pickLeavesAge(body)}");
  ok(J(F({ code: "200", body: good, timeout: false })) === J(E(0, L.E_UNREACH)), "F11 code \"200\" as a string → unreachable");
  const fx = F({ code: 200, body: { ...clone(good), detail: "SECRET-DETAIL-v152" }, timeout: false });
  const cx = tryRun(() => L.buildLeavesAgeCard(L.stepLeavesAge(null, fx)));
  ok(!!fx && fx.ok === true && !("detail" in fx.body) && !!cx && !J(cx).includes("SECRET-DETAIL"), "F12 an extra detail in the body is never shown");
} else ok(false, "F skipped: window.LeavesAge missing");

// ---- C: controller (fake clock) ----
if (hasL) {
  let now = 0, tid = 0; const timers = new Map(); const calls = []; const pend = [];
  const listeners = {};
  const doc = { hidden: false, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); } };
  const cards = [];
  let manual = false;
  const fetchFn = () => { calls.push(now); if (manual) return new Promise((r) => pend.push(r)); return Promise.resolve({ ok: true, body: L.pickLeavesAge(B["normal"]) }); };
  const ctl = L.createLeavesAgeController({ fetchFn, onCard: (c) => cards.push(c), doc,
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
  pend[1]({ ok: false, code: 500, error: "leaf ages unavailable (HTTP 500)" }); await flush();
  pend[0]({ ok: true, body: L.pickLeavesAge(B["linkdown"]) }); await flush();
  ok(cards.length === nc + 1 && cards[cards.length - 1].greyed === true && cards[cards.length - 1].error.startsWith("leaf ages unavailable (HTTP 500)"), "C5 the stale (older) reply is dropped (seq gate)");
  ctl.stop();
  ok((listeners.visibilitychange || []).length === 0 && timers.size === 0, "C6 stop() removes the listener and the timer");
} else ok(false, "C skipped: window.LeavesAge missing");

// ---- H: REAL main.js ----
const mkHost = (log) => {
  const host = makeEl("section", log);
  host.attrs.id = "leaves-age";
  const mk = (par, tag, cls) => { const e = makeEl(tag, log); if (cls) e.className = cls; par.appendChild(e); return e; };
  const head = mk(host, "div", "la-head");
  const h2 = mk(head, "h2", ""); h2.attrs.id = "leaves-age-title";
  const foot = mk(head, "span", "la-foot"); foot.hidden = true;
  const body = mk(host, "div", "la-body");
  host.querySelector = (sel) => ({ "#leaves-age-title": h2, ".la-foot": foot, ".la-body": body })[sel] || null;
  return { host, h2, foot, body };
};
const walk = (e, all = []) => { all.push(e); for (const c of e.children || []) walk(c, all); return all; };
const hasCls = (e, c) => (" " + (e.className || "") + " ").includes(" " + c + " ");
const allText = (host) => walk(host).map((e) => (e.textContent || "") + " " + Object.values(e.attrs || {}).join(" ")).join(" ");
const boot = async (invoke) => {
  let h = null;
  try { h = await loadRealMain(ROOT, { invoke }); } catch { return null; }
  const parts = mkHost(h.htmlWrites);
  const orig = h.ctx.document.getElementById;
  h.ctx.document.getElementById = (id) => (id === "leaves-age" ? parts.host : orig(id));
  return { h, ...parts };
};
const GOOD = { code: 200, body: B["normal"], timeout: false };
let replies = [];
const route = (cmd) => (cmd === CMD ? (replies.length ? replies.shift() : Promise.resolve(GOOD)) : Promise.reject(new Error("offline")));
let first = null;
replies = [new Promise((r) => { first = r; })];
const t = await boot(route);
ok(!!t, "H0 harness loads index.html scripts");
if (t && hasL) {
  const { h, host, h2, body } = t;
  const sc = h.scripts;
  ok(sc.includes("leaves-age.js") && sc.indexOf("link-health.js") < sc.indexOf("leaves-age.js") && sc.indexOf("leaves-age.js") < sc.indexOf("main.js"), "H0 link-health.js < leaves-age.js < main.js");
  await h.boot();
  ok(h.count(CMD) === 1, "H1 exactly one invoke at boot");
  ok(h2.textContent === H2_TEXT && body.children.length === 1 && body.children[0].textContent === LOADING && hasCls(body.children[0], "la-loading") && host.attrs.title === L.TOOLTIP, "H7 before the first reply: h2 " + J(H2_TEXT) + ", body loading…, title = TOOLTIP");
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
  ok(all.filter((e) => INTERACTIVE.has(e.tagName) || "tabindex" in (e.attrs || {}) || "onclick" in (e.attrs || {}) || "href" in (e.attrs || {})).length === 0, "H4 0 interactive elements inside #leaves-age");
  const keys = all.filter((e) => hasCls(e, "la-key")).map((e) => e.textContent);
  ok(J(keys) === J(["Mystique", "Sabretooth", SUB_INDENT + "periodic", "Apocalypse", L_API]), "H7 row keys Mystique, Sabretooth, periodic subrow, Apocalypse, API ↔ broker, got " + J(keys));
  ok(all.filter((e) => hasCls(e, "la-subrow")).length === 1, "H7 one periodic subrow (class la-subrow)");
  ok(all.some((e) => hasCls(e, "la-word") && e.textContent === "21/49" && hasCls(e, "la-num")), "H3 word 21/49 in class la-num (createElement / textContent)");
  ok(all.some((e) => hasCls(e, "la-note") && e.textContent === " \u00b7 27 quiet"), "H7 the Sabretooth note · 27 quiet is its own span");
  const w = body.writes;
  await h.advance(30000);
  ok(body.writes === w, "H6 an identical card makes no DOM write");
  replies = [Promise.resolve({ code: 503, body: null, timeout: false })];
  await h.advance(30000);
  const all2 = walk(host);
  const dim = all2.filter((e) => hasCls(e, "la-dim"));
  const err = all2.filter((e) => hasCls(e, "la-err"));
  ok(dim.length === 1 && err.length === 1 && err[0].textContent.startsWith("leaf ages unavailable (HTTP 503) \u00b7 last update ") && !walk(dim[0]).includes(err[0]),
    "H7 good + one 503: dimmed values, error line outside .la-dim");
  ok(host.attrs.title !== L.TOOLTIP && host.attrs.title.startsWith(L.TOOLTIP.slice(0, 40)), "H7 with data the title is the card tooltip");
  replies = [1, 2, 3].map(() => Promise.resolve({ code: null, body: null, timeout: true }));
  await h.advance(90000);
  const all3 = walk(host);
  ok(body.children.length === 1 && body.children[0].textContent === L.E_TIMEOUT && host.attrs.title === L.TOOLTIP && !all3.some((e) => hasCls(e, "la-dim")),
    "H7 error only (4th failure): body is the error, title = TOOLTIP");
  await h.setHidden(true); const hb = h.count(CMD); await h.advance(120000);
  ok(h.count(CMD) === hb, "H8 no fetch while hidden");
  await h.setHidden(false);
  ok(h.count(CMD) === hb + 1, "H8 one fetch on visible");
} else ok(false, "H skipped: harness or window.LeavesAge missing");
// H5: hostile strings in the body
if (hasL) {
  const bad = "<img src=x onerror=alert(1)>";
  const hb = clone(B["normal"]); hb.since = bad; hb.detail = bad; hb.topic = bad;
  replies = [Promise.resolve({ code: 200, body: hb, timeout: false })];
  const x = await boot(route);
  if (!x) ok(false, "H5 harness failed to load");
  else {
    await x.h.boot(); await x.h.flush();
    const all = walk(x.host);
    const text = allText(x.host);
    ok(!all.some((e) => e.tagName === "IMG") && !text.includes("<img") && !text.includes("onerror") && x.h.htmlWrites.length === 0, "H5 hostile since / extra fields → no element, no markup text");
  }
} else ok(false, "H5 skipped: window.LeavesAge missing");

// ---- S: structure ----
const html = rd("src/index.html"), main = rd("src/main.js"), lib = rd("src-tauri/src/lib.rs"), conf = rd("src-tauri/tauri.conf.json"), ci = rd(".github/workflows/ci.yml");
const grpA = html.indexOf('<details class="mg-group" aria-label="Health"'), grpB = grpA >= 0 ? html.indexOf("</details>", grpA) : -1;
const iG = grpA >= 0 ? html.indexOf('<div class="mg-grid">', grpA) : -1, iH = html.indexOf('<p id="health"'), iA = html.indexOf('<section id="leaves-age"');
const iGEnd = iA >= 0 ? html.indexOf("\n      </div>\n      </details>", iA) : -1;
ok(grpA >= 0 && grpA < iG && iG < iH && iH < iA && iA < iGEnd && iGEnd < grpB, "S1 #leaves-age in the Health .mg-grid, after #health");
const sec = (html.match(/<section id="leaves-age"[\s\S]*?<\/section>/) || [""])[0];
ok(/data-leaves-age="1"/.test(sec) && /aria-labelledby="leaves-age-title"/.test(sec) && (sec.match(/role="group"/g) || []).length === 1, "S1 section data-leaves-age, aria-labelledby, one role=group");
ok(!!sec && !/<(button|a|input|select|textarea|details|summary|label)\b|tabindex|href=/i.test(sec), "S1 card markup has 0 interactive elements");
ok(/<h2 id="leaves-age-title">Leaf ages · live only<\/h2>/.test(sec), "S1 index.html h2 text in #leaves-age-title");
ok((lib.match(/async fn fetch_leaves_age\(\)/g) || []).length === 1 && /generate_handler!\[[\s\S]*?fetch_leaves_age[\s\S]*?\]/.test(lib), "S2 one registered command, no args");
ok(lib.includes('const LEAVES_AGE_PATH: &str = "/telemetry/leaves/age";'), "S2 constant LEAVES_AGE_PATH");
const fn = (lib.match(/async fn fetch_leaves_age\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!fn && /\.get\(format!\("\{\}\{LEAVES_AGE_PATH\}"/.test(fn) && !/\.(post|put|patch|delete|request)\(/.test(fn), "S3 GET only on LEAVES_AGE_PATH");
ok(!!fn && !/net_err|to_string\(\)|\{e\}|\{e:|\/control\//.test(fn) && /relays_result\(/.test(fn), "S3 relays_result, no net_err, to_string(), {e} or /control/ in the fn");
ok(!!fn && !/println!|eprintln!|log::|dbg!/.test(fn), "S6 no println! / eprintln! / log:: in the fn");
ok(!/\sstyle="|\son[a-z]+=/i.test(sec), "S4 #leaves-age has no style= or on*= attributes");
const style = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const outside = (() => { const a = laSrc.indexOf("// ---- /MODEL ----"); return a >= 0 ? laSrc.slice(a) : ""; })();
const classes = [...new Set([...stripComments(outside).matchAll(/"(la-[a-z]+(?: la-[a-z]+)*)"/g)].flatMap((m) => m[1].split(" ")))];
const laRules = style.split("\n").filter((l) => l.trim().startsWith("#leaves-age")).join("\n");
const inCss = (c) => new RegExp("\\." + c + "(?![\\w-])").test(laRules);
ok(classes.length >= 14 && classes.every(inCss), "S4 every renderer class exists in a #leaves-age rule of the one <style>: " + classes.filter((c) => !inCss(c)));
const css = (c) => (style.match(new RegExp("#leaves-age \\." + c + " \\{ color: (#[0-9a-f]{6}); \\}")) || [])[1];
ok(hasL && css("la-num") === L.C_NUM && css("la-grey") === L.C_GREY && /#leaves-age \.la-dim \{ opacity: 0\.6; \}/.test(style) && L.OPACITY_STALE === 0.6, "S4 word colours and dim opacity = model C_NUM / C_GREY / OPACITY_STALE");
ok(!!laSrc && !/innerHTML|insertAdjacentHTML|outerHTML|addEventListener|tabIndex|tabindex|\.style\b/.test(stripComments(outside)), "S4 renderer: no raw-HTML sink, listener, tabindex or style");
ok(!!laSrc && !/qe\/|home\/muscle|magneto\/|\/set|\/control\//.test(laSrc), "S5 no qe/, home/muscle, magneto/, /set or /control/ in src/leaves-age.js (n1)");
const st = (main.match(/function startLeavesAge\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!st && /invoke\("fetch_leaves_age"\)/.test(st) && !/setInterval|AUTO_REFRESH_MS|refresh/i.test(st) && (main.match(/startLeavesAge\(\)/g) || []).length === 2 && (main.match(/fetch_leaves_age/g) || []).length === 1, "S5b startLeavesAge: own controller, started once, one invoke site");
ok(!/LeavesAge|leaves-age|leavesAge/.test(main.replace(st, "").replace(/startLeavesAge\(\);/, "").replace(/let leavesAgeCtrl = null;/, "").replace(/\/\/[^\n]*/g, "")), "S5c main.js: the leaf-age card does not feed groupSum / the Health summary / refresh (Q10)");
ok(html.includes("<title>Magneto — v1.73</title>") && html.includes("<h1>Magneto — v1.73</h1>") && html.includes("web v1.51 · desktop v1.73)") && conf.includes('"title": "Magneto — v1.73"'), "S7 titles v1.52, sub line web v1.51 · desktop v1.73 (Q3)");
ok(tryRun(() => JSON.parse(rd("package.json")).version) === "0.16.0" && tryRun(() => JSON.parse(conf).version) === "0.16.0" && /(^|\n)\[package\][\s\S]*?\nversion = "0\.16\.0"/.test(rd("src-tauri/Cargo.toml")), "S7 version 0.16.0 in package.json, tauri.conf.json, Cargo.toml (Q4)");
ok(ci.includes("node scripts/check-leaves-age.mjs") && /cargo test --locked leaf_dht_tests 2>&1\)[\s\S]{0,120}grep -q '8 passed'/.test(ci) && ci.includes("test result: ok. 111 passed; 0 failed"), "S7 ci.yml runs the check, leaf_dht_tests 8 passed, unfiltered 70");
const cnt = (s, x) => s.split(x).length - 1;
ok(!!outside && [LOADING, L_API].every((x) => cnt(outside, x) === 1), "S8 renderer literals exactly once outside the MODEL");
const mod = (lib.match(/mod leaf_dht_tests \{[\s\S]*?(?=\n#\[cfg\(test\)\]\nmod |$(?![\s\S]))/) || [""])[0];
ok(!!mod && cnt(mod, "remove_var(") === 0, "S9 leaf_dht_tests: 0 remove_var");
const iEmpty = mod.indexOf('set_var("MAGNETO_API_TOKEN", "")'), iRestore = mod.lastIndexOf('set_var("MAGNETO_API_TOKEN", "t-leafdht")');
ok(iEmpty >= 0 && iRestore > iEmpty, "S9 set_var(TOKEN, \"\") and a later set_var(TOKEN, \"t-leafdht\")");
ok((mod.match(/#\[test\]/g) || []).length === 8, "S9 8 cargo tests in leaf_dht_tests");
ok(/LEAVES_AGE_PATH, "\/telemetry\/leaves\/age"/.test(mod), "S9 paths_are_constants pins LEAVES_AGE_PATH");

console.log(`check-leaves-age: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
