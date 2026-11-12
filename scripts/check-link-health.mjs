/**
 * CI: v1.46 read-only Sabretooth link-health card (paper 67a9ac3b §7.1). No deps. Failures are collected
 * (FAIL lines), never a crash.
 *  G  shared golden (sha-pinned, generated from the REAL magneto-web lib/link-health.mjs @ 0910773 by
 *     scripts/gen-link-health-golden.mjs) replayed on src/link-health.js; 12 fixture bodies sha-pinned
 *  P  parity: the MODEL block, de-indented, is byte-identical with web lib/link-health.mjs:8-285 @ 0910773
 *  F  fromInvoke: the Rust {code, body, timeout} → the web /api/link-health result (fixed texts only)
 *  C  fake-clock controller: own 30 s chain, paused while hidden, one fetch on visible, stale reply dropped
 *  H  REAL index.html scripts + main.js in scripts/main-harness.mjs: cadence, no 12 s tick / Refresh hook,
 *     createElement / textContent only, 0 interactive elements, hostile text, renderer texts (n1)
 *  S  structure: placement, one GET-only Rust command on a constant path, CSS classes, no topics, titles
 *     v1.46, package 0.15.0, CI step, cargo link_health_tests token rules (B1)
 * Usage: node scripts/check-link-health.mjs [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, ".."));
const GOLDEN_SHA = "8cfdfadf584e4cd3465efd9c2bcd12dd75bafdea31fb98e941a200943482f1ca";
const WEB_SHA = "f8961b4e92539586c5848eb31bf0ead8ff19e5eb6acb02043e7952cd54504e2e"; // web lib/link-health.mjs @ 0910773
const MODEL_SHA = "d1c88d50f44ec7b293cdcd8a547af1a544b59b0f501d3731936f8af879322d62"; // web lib/link-health.mjs:8-285 @ 0910773
const MODEL_LINES = 278;
// = web scripts/check-link-health.mjs:29-40 @ 0910773 (LF-normalised sha256)
const FIX = {
  "online-complete": "c355c1241b17f5a1e22af00c55d0eb30000f44a7015ada0f0c79dafadd105451",
  "online-building": "0b2dd27c21035e3a38366b46fd51e2b018d25c5084db590743addea4285d335f",
  "online-baseline": "9d21d360577cfe5af1cdcc4747832ea514001407631d7cd8b5125d2c21c2b79d",
  "offline": "7d86ba2cf75ad3bd808caeaf9411ca534319ee7cbc816843a36f106d61e7da0c",
  "stale-link-down": "1cb95fcb5dd083e3c7d8119e61fb8aee32a4bcbb60e39f7140f8fb783238fcd5",
  "online-grace-down": "7e37584ce9fbdccfbccdc726625ad16a7bf6063140253a71077fe757cfb3db62",
  "stale-not-seen": "7b15c11b5e235a8e88ede8f92d0f94d978779668fec8edb4214c488ff07dac30",
  "unknown-never-seen": "b7e9865e2df556f13f9217548ed0bbf56c8f0cb174a4fb0972856db5af28f29f",
  "boot-never-seen-down": "d287412a7e3ee536868c7854a0d6a4d8b9c442f2aa8ac4ba61f82600d975cb53",
  "truncated": "bacc555098c847369f05fa96093e6905cbbd899b965378b019c1c182c2d92a7b",
  "truncated-building": "bdf4f0cddfdb452f9b5702b4907d7f28c173fc2fa0af5dbae43b42c915ce06d8",
  "gap-lower-bound": "f5692c21debf260936dbd2eae7c5695da44d459c622445985b379f5948fda54c",
};
const INTERACTIVE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "DETAILS", "SUMMARY", "LABEL"]);
const H2_TEXT = "Sabretooth link \u00b7 read-only", LOADING = "loading\u2026", L_SESSIONS = "Sessions (24 h)", L_API = "API broker link";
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
const gRaw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/link-health-golden.json")); } catch { return Buffer.from("{}"); } })();
ok(sha(gRaw) === GOLDEN_SHA, "G0 golden sha pinned");
const G = tryRun(() => JSON.parse(gRaw)) || {};
ok(G.web_sha === WEB_SHA, "G0 golden generated from web lib/link-health.mjs @ 0910773");
const B = {};
for (const [k, h] of Object.entries(FIX)) {
  const raw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/link-health-bodies", k + ".json"), "utf8"); } catch { return ""; } })();
  ok(raw.length > 0 && sha(lf(raw)) === h, "G0 fixture " + k + ".json sha = web check-link-health.mjs:29-40");
  B[k] = tryRun(() => JSON.parse(raw)) || {};
}
ok(J(Object.keys(G.fixtures || {}).sort()) === J(Object.keys(FIX).sort()), "G0 golden covers the 12 fixtures");
const lhSrc = rd("src/link-health.js");
let L = null;
try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(lhSrc, c); L = c.window.LinkHealth || null; } catch { L = null; }
ok(!!L, "G1 src/link-health.js defines window.LinkHealth");
const fns = ["normalizeLinkHealth", "pickLinkHealth", "stepLinkHealth", "buildLinkHealthCard", "createLinkHealthState", "createLinkHealthController",
  "parseIso", "fmtDur", "safeError", "fromInvoke", "renderLinkHealthCard"];
const hasL = !!L && fns.every((f) => typeof L[f] === "function");
ok(hasL, "G1 LinkHealth exports " + fns.join(", "));
if (hasL) {
  for (const k of Object.keys(G.constants || {})) ok(J(L[k]) === J(G.constants[k]), "G2 constant " + k);
  ok(L.LINK_HEALTH_POLL_MS === 30000 && L.KEEP_FAILS === 3, "G2 30 000 ms chain, KEEP_FAILS 3");
  ok(J(L.buildLinkHealthCard(L.createLinkHealthState())) === J(G.empty), "G3 empty (loading) card");
  for (const [k, g] of Object.entries(G.fixtures || {})) {
    const b = B[k];
    ok(J(tryRun(() => L.normalizeLinkHealth(b))) === J(g.normalized), "G3 normalizeLinkHealth " + k);
    ok(J(tryRun(() => L.pickLinkHealth(b))) === J(g.picked), "G3 pickLinkHealth " + k);
    ok(J(tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, { ok: true, body: L.pickLinkHealth(b) })))) === J(g.card), "G3 card " + k);
  }
  for (const [k, q] of Object.entries(G.sequences || {})) {
    let s = null; const cards = [];
    for (const x of q.inputs) { s = L.stepLinkHealth(s, x); cards.push(L.buildLinkHealthCard(s)); }
    ok(J(cards) === J(q.cards) && J(s) === J(q.state), "G4 sequence " + k);
  }
  const g4 = (G.sequences || {}).goodThenFail4;
  ok(!!g4 && g4.cards[3].greyed && /· last update \d\d:\d\d$/.test(g4.cards[3].error) && g4.cards[4].empty && g4.cards[4].error === L.E_UNREACH,
    "G4 good → fail ×3 dimmed with last update → fail #4 error only");
  for (const [k, v] of Object.entries(G.parseIso || {})) ok(J(L.parseIso(k)) === J(v), "G5 parseIso " + J(k));
  for (const [k, v] of Object.entries(G.fmtDur || {})) ok(J(L.fmtDur(k === "null" ? null : Number(k))) === J(v), "G5 fmtDur " + k);
  const E = (code, error) => ({ ok: false, code, error });
  const se = { e401: E(401, "x"), eBad: E(200, L.E_BAD), eHttp: E(503, "link health unavailable (HTTP 503)"),
    eHttpOdd: E(503, "link health unavailable (HTTP 999)"), eDetail: E(500, "Invalid token detail"), nul: null };
  for (const [k, v] of Object.entries(G.safeError || {})) ok(J(L.safeError(se[k])) === J(v), "G5 safeError " + k);
} else ok(false, "G2-G5 skipped: window.LinkHealth missing");

// ---- P: parity (de-indent rule, paper §3.1) ----
(() => {
  const s = lf(lhSrc).split("\n");
  const a = s.indexOf("  // ---- MODEL (verbatim web lib/link-health.mjs) ----"), b = s.indexOf("  // ---- /MODEL ----");
  ok(a >= 0 && b > a && s.filter((l) => l.includes("---- MODEL (verbatim")).length === 1 && s.filter((l) => l.includes("---- /MODEL ----")).length === 1, "P0 exactly one MODEL marker pair");
  if (!(a >= 0 && b > a)) { ok(false, "P1-P4 skipped: no MODEL block"); return; }
  const blk = s.slice(a + 1, b);
  const badLines = blk.filter((l) => l !== "" && !l.startsWith("  "));
  ok(badLines.length === 0, "P1 every non-empty MODEL line starts with two spaces, got " + badLines.length + " bad");
  ok(blk.filter((l) => l === "").length === 15 && blk.every((l) => l === "" || /\S/.test(l)), "P2 15 truly empty lines, no whitespace-only line");
  const out = blk.map((l) => (l === "" ? "" : l.slice(2))).join("\n") + "\n";
  ok(blk.length === MODEL_LINES, "P3 MODEL block " + MODEL_LINES + " lines, got " + blk.length);
  ok(sha(out) === MODEL_SHA, "P4 de-indented MODEL sha256 = web lib/link-health.mjs:8-285 @ 0910773, got " + sha(out));
})();

// ---- F: fromInvoke (paper §3.2 table) ----
if (hasL) {
  const good = B["online-complete"];
  const F = (r) => tryRun(() => L.fromInvoke(r));
  const E = (code, error) => ({ ok: false, code, error });
  ok(J(F(null)) === J(E(0, L.E_UNREACH)) && J(F(undefined)) === J(E(0, L.E_UNREACH)) && J(F("x")) === J(E(0, L.E_UNREACH)) && J(F([])) === J(E(0, L.E_UNREACH)), "F1 not an object → unreachable");
  ok(J(F({ code: null, body: null, timeout: true })) === J(E(0, L.E_TIMEOUT)), "F2 code null + timeout → link health timeout");
  ok(J(F({ code: null, body: null, timeout: false })) === J(E(0, L.E_UNREACH)), "F3 code null, no timeout → unreachable");
  ok(J(F({ code: 401, body: null, timeout: false })) === J(E(401, L.UNAUTH)), "F4 401 → unauthorized");
  ok(J(F({ code: 404, body: null, timeout: false })) === J(E(404, L.E_OLD_API)), "F5 404 → needs magneto-api 0.111.0");
  ok(J(F({ code: 500, body: null, timeout: false })) === J(E(500, "link health unavailable (HTTP 500)")) && J(F({ code: 503, body: { detail: "boom" }, timeout: true })) === J(E(503, "link health unavailable (HTTP 503)")), "F6 other non-200 → HTTP n (detail never shown)");
  ok(J(F({ code: 200, body: null, timeout: false })) === J(E(200, L.E_BAD)), "F7 200 + body null → bad payload");
  ok(J(F({ code: 200, body: { ...clone(good), schema_version: 2 }, timeout: false })) === J(E(200, L.E_SCHEMA)) && J(F({ code: 200, body: { schema_version: 1 }, timeout: false })) === J(E(200, L.E_BAD)), "F8 200 + failing body → its own result");
  ok(J(F({ code: 200, body: good, timeout: false })) === J({ ok: true, body: L.pickLinkHealth(good) }), "F9 200 + good body → {ok:true, body: pickLinkHealth(body)}");
  ok(J(F({ code: "200", body: good, timeout: false })) === J(E(0, L.E_UNREACH)), "F10 code \"200\" as a string → unreachable");
  const extra = { ...clone(good), detail: "SECRET-DETAIL-v146" };
  const fx = F({ code: 200, body: extra, timeout: false });
  const cx = tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, fx)));
  ok(!!fx && fx.ok === true && !("detail" in fx.body) && !!cx && !J(cx).includes("SECRET-DETAIL"), "F11 an extra detail in the body is never shown");
  const txt = (r) => tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, L.fromInvoke(r))).error);
  ok(txt(null) === "link health unreachable" && txt({ code: null, timeout: true }) === "link health timeout" && txt({ code: 401 }) === "unauthorized (check MAGNETO_API_TOKEN)" &&
    txt({ code: 404 }) === "link health needs magneto-api 0.111.0" && txt({ code: 500 }) === "link health unavailable (HTTP 500)" &&
    txt({ code: 200, body: null }) === "link health unavailable (bad payload)" && txt({ code: 200, body: { ...clone(good), schema_version: 2 } }) === "link health: unsupported schema",
    "F12 the seven card error texts = web");
} else ok(false, "F skipped: window.LinkHealth missing");

// ---- C: controller (fake clock) ----
if (hasL) {
  let now = 0, tid = 0; const timers = new Map(); const calls = []; const pend = [];
  const listeners = {};
  const doc = { hidden: false, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener: (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); } };
  const cards = [];
  let manual = false;
  const fetchFn = () => { calls.push(now); if (manual) return new Promise((r) => pend.push(r)); return Promise.resolve({ ok: true, body: L.pickLinkHealth(B["online-complete"]) }); };
  const ctl = L.createLinkHealthController({ fetchFn, onCard: (c) => cards.push(c), doc,
    setTimeoutFn: (fn, ms) => { tid++; timers.set(tid, { fn, at: now + ms }); return tid; }, clearTimeoutFn: (id) => timers.delete(id) });
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const advance = async (ms) => { const end = now + ms; for (;;) { let nx = null; for (const [id, t] of timers) if (t.at <= end && (!nx || t.at < nx[1].at)) nx = [id, t]; if (!nx) break; timers.delete(nx[0]); now = nx[1].at; void nx[1].fn(); await flush(); } now = end; };
  await ctl.start(); await flush();
  ok(J(calls) === J([0]) && cards.length === 1 && cards[0].word === "ONLINE", "C1 fetch at start");
  await advance(90000);
  ok(J(calls) === J([0, 30000, 60000, 90000]), "C2 then every 30 000 ms, got " + J(calls));
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); await flush();
  const nh = calls.length; await advance(120000);
  ok(calls.length === nh, "C3 no fetch while doc.hidden");
  doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush();
  ok(calls.length === nh + 1 && calls[calls.length - 1] === now, "C4 one immediate fetch on visible");
  manual = true; const nc = cards.length;
  await advance(30000); // poll A pending
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush(); // poll B pending
  ok(pend.length === 2, "C5 two polls in flight");
  pend[1]({ ok: false, code: 500, error: "link health unavailable (HTTP 500)" }); await flush();
  pend[0]({ ok: true, body: L.pickLinkHealth(B["offline"]) }); await flush();
  ok(cards.length === nc + 1 && cards[cards.length - 1].greyed === true && cards[cards.length - 1].word === "ONLINE", "C5 the stale (older) reply is dropped");
  ctl.stop();
  ok((listeners.visibilitychange || []).length === 0 && timers.size === 0, "C6 stop() removes the listener and the timer");
} else ok(false, "C skipped: window.LinkHealth missing");

// ---- H: REAL main.js ----
const mkHost = (log) => {
  const host = makeEl("section", log);
  host.attrs.id = "sabretooth-link";
  const mk = (par, tag, cls) => { const e = makeEl(tag, log); if (cls) e.className = cls; par.appendChild(e); return e; };
  const head = mk(host, "div", "lh-head");
  const h2 = mk(head, "h2", ""); h2.attrs.id = "sabretooth-link-title";
  const foot = mk(head, "span", "lh-foot"); foot.hidden = true;
  const body = mk(host, "div", "lh-body");
  host.querySelector = (sel) => ({ "#sabretooth-link-title": h2, ".lh-foot": foot, ".lh-body": body })[sel] || null;
  return { host, h2, foot, body };
};
const walk = (e, all = []) => { all.push(e); for (const c of e.children || []) walk(c, all); return all; };
const hasCls = (e, c) => (" " + (e.className || "") + " ").includes(" " + c + " ");
const boot = async (invoke) => {
  let h = null;
  try { h = await loadRealMain(ROOT, { invoke }); } catch { return null; }
  const parts = mkHost(h.htmlWrites);
  const orig = h.ctx.document.getElementById;
  h.ctx.document.getElementById = (id) => (id === "sabretooth-link" ? parts.host : orig(id));
  return { h, ...parts };
};
const GOOD = { code: 200, body: B["online-complete"], timeout: false };
let replies = [];
const route = (cmd) => (cmd === "fetch_sabretooth_link_health" ? (replies.length ? replies.shift() : Promise.resolve(GOOD)) : Promise.reject(new Error("offline")));
let first = null;
replies = [new Promise((r) => { first = r; })];
const t = await boot(route);
ok(!!t, "H0 harness loads index.html scripts");
if (t && hasL) {
  const { h, host, h2, body } = t;
  ok(h.scripts.includes("link-health.js") && h.scripts.indexOf("link-health.js") < h.scripts.indexOf("main.js"), "H0 link-health.js loads before main.js");
  await h.boot();
  ok(h.count("fetch_sabretooth_link_health") === 1, "H1 exactly one invoke at boot");
  ok(h2.textContent === H2_TEXT && body.children.length === 1 && body.children[0].textContent === LOADING && host.attrs.title === L.TOOLTIP, "H7 before the first reply: h2 " + J(H2_TEXT) + ", body loading…, title = TOOLTIP");
  first(GOOD); await h.flush();
  await h.advance(29999);
  ok(h.count("fetch_sabretooth_link_health") === 1, "H2 none at +12 s / +24 s (never the 12 s tick)");
  await h.advance(1);
  ok(J(h.callTimes("fetch_sabretooth_link_health")) === J([0, 30000]), "H1 the next at +30 s, got " + J(h.callTimes("fetch_sabretooth_link_health")));
  const before = h.count("fetch_sabretooth_link_health");
  await h.clickRefresh(); await h.flush();
  ok(h.count("fetch_sabretooth_link_health") === before, "H2 no fetch on a Refresh click");
  ok(h.htmlWrites.length === 0, "H3 0 innerHTML / insertAdjacentHTML writes");
  const all = walk(host);
  ok(all.filter((e) => INTERACTIVE.has(e.tagName) || "tabindex" in (e.attrs || {}) || "onclick" in (e.attrs || {}) || "href" in (e.attrs || {})).length === 0, "H4 0 interactive elements inside #sabretooth-link");
  const keys = all.filter((e) => hasCls(e, "lh-key")).map((e) => e.textContent);
  ok(J(keys) === J(["1 h", "24 h", L_SESSIONS, L_API]), "H7 row labels 1 h, 24 h, Sessions (24 h), API broker link, got " + J(keys));
  ok(all.some((e) => hasCls(e, "lh-word") && e.textContent === "ONLINE" && hasCls(e, "lh-online")), "H3 word ONLINE in class lh-online (createElement / textContent)");
  const w = body.writes;
  await h.advance(30000);
  ok(body.writes === w, "H6 an identical card makes no DOM write");
  replies = [Promise.resolve({ code: 500, body: null, timeout: false })];
  await h.advance(30000);
  const all2 = walk(host);
  const dim = all2.filter((e) => hasCls(e, "lh-dim"));
  const err = all2.filter((e) => hasCls(e, "lh-err"));
  ok(dim.length === 1 && err.length === 1 && err[0].textContent.startsWith("link health unavailable (HTTP 500) \u00b7 last update ") && !walk(dim[0]).includes(err[0]) && !hasCls(err[0], "lh-dim"),
    "H7 good + one failure: error line outside .lh-dim and not dimmed itself");
  ok(host.attrs.title !== L.TOOLTIP && host.attrs.title.startsWith(L.TOOLTIP.slice(0, 40)), "H7 with data the title is the card tooltip");
  replies = [1, 2, 3].map(() => Promise.resolve({ code: null, body: null, timeout: true }));
  await h.advance(90000);
  const all3 = walk(host);
  ok(body.children.length === 1 && body.children[0].textContent === "link health timeout" && host.attrs.title === L.TOOLTIP && !all3.some((e) => hasCls(e, "lh-dim")),
    "H7 error only (4th failure): body is the error, title = TOOLTIP");
  await h.setHidden(true); const hb = h.count("fetch_sabretooth_link_health"); await h.advance(120000);
  ok(h.count("fetch_sabretooth_link_health") === hb, "H8 no fetch while hidden");
  await h.setHidden(false);
  ok(h.count("fetch_sabretooth_link_health") === hb + 1, "H8 one fetch on visible");
} else ok(false, "H skipped: harness or window.LinkHealth missing");
// H5: hostile strings in the body
if (hasL) {
  const bad = "<img src=x onerror=alert(1)>";
  const hb = { ...clone(B["stale-link-down"]), stale_reason: bad };
  const hs = { ...clone(B["online-building"]), since: bad, topic: bad };
  for (const [k, b, want] of [["stale_reason", hb, "stale \u00b7 last known online"], ["since", hs, "since \u2014"]]) {
    replies = [Promise.resolve({ code: 200, body: b, timeout: false })];
    const x = await boot(route);
    if (!x) { ok(false, "H5 harness failed to load"); continue; }
    await x.h.boot(); await x.h.flush();
    const all = walk(x.host);
    const text = all.map((e) => e.textContent + " " + Object.values(e.attrs || {}).join(" ")).join(" ");
    ok(!all.some((e) => e.tagName === "IMG") && !text.includes("<img") && !text.includes("onerror") && all.some((e) => hasCls(e, "lh-sub") && e.textContent === want) && x.h.htmlWrites.length === 0,
      "H5 hostile " + k + " → no element, fixed text " + J(want));
  }
} else ok(false, "H5 skipped: window.LinkHealth missing");

// ---- S: structure ----
const html = rd("src/index.html"), main = rd("src/main.js"), lib = rd("src-tauri/src/lib.rs"), conf = rd("src-tauri/tauri.conf.json"), ci = rd(".github/workflows/ci.yml");
const grpA = html.indexOf('<details class="mg-group" aria-label="Sabretooth"'), grpB = grpA >= 0 ? html.indexOf("</details>", grpA) : -1;
const iS = html.indexOf('<p id="status"'), iL = html.indexOf('<section id="sabretooth-link"'), iD = html.indexOf('<p id="dht"');
ok(grpA >= 0 && grpA < iS && iS < iL && iL < iD && iD < grpB, "S1 order #status → #sabretooth-link → #dht inside the Sabretooth group");
const sec = (html.match(/<section id="sabretooth-link"[\s\S]*?<\/section>/) || [""])[0];
ok(/data-link-health="1"/.test(sec) && /aria-labelledby="sabretooth-link-title"/.test(sec) && /role="group"/.test(sec), "S1 section data-link-health, aria-labelledby, one role=group");
ok(!!sec && !/<(button|a|input|select|textarea|details|summary|label)\b|tabindex|href=/i.test(sec), "S1 card markup has 0 interactive elements");
ok((lib.match(/async fn fetch_sabretooth_link_health\(\)/g) || []).length === 1 && /generate_handler!\[[\s\S]*?fetch_sabretooth_link_health[\s\S]*?\]/.test(lib), "S2 one registered command, no args");
ok(lib.includes('const LINK_HEALTH_PATH: &str = "/telemetry/sabretooth/link-health";'), "S2 constant LINK_HEALTH_PATH");
const fn = (lib.match(/async fn fetch_sabretooth_link_health\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!fn && /\.get\(format!\("\{\}\{LINK_HEALTH_PATH\}"/.test(fn) && !/\.(post|put|patch|delete|request)\(/.test(fn), "S3 GET only on LINK_HEALTH_PATH");
ok(!!fn && !/net_err|to_string\(\)|\{e\}|\{e:|\/control\//.test(fn), "S3 no net_err, to_string(), {e} or /control/ in the fn");
ok(!!fn && !/println!|eprintln!|log::|dbg!/.test(fn), "S6 no println! / eprintln! / log:: in the fn");
ok(!/\sstyle="|\son[a-z]+=/i.test(sec), "S4 #sabretooth-link has no style= or on*= attributes");
const style = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const outside = (() => { const a = lhSrc.indexOf("// ---- /MODEL ----"); return a >= 0 ? lhSrc.slice(a) : ""; })();
const classes = [...new Set([...stripComments(outside).matchAll(/"(lh-[a-z]+(?: lh-[a-z]+)*)"/g)].flatMap((m) => m[1].split(" ")))];
const lhRules = style.split("\n").filter((l) => l.trim().startsWith("#sabretooth-link")).join("\n");
const inCss = (c) => new RegExp("\\." + c + "(?![\\w-])").test(lhRules);
ok(classes.length >= 12 && classes.every(inCss), "S4 every renderer class exists in a #sabretooth-link rule of the one <style>: " + classes.filter((c) => !inCss(c)));
const css = (c) => (style.match(new RegExp("#sabretooth-link \\." + c + " \\{ color: (#[0-9a-f]{6}); \\}")) || [])[1];
ok(hasL && css("lh-online") === L.C_ONLINE && css("lh-offline") === L.C_OFFLINE && css("lh-grey") === L.C_GREY && /\.lh-dim \{ opacity: 0\.6; \}/.test(style) && L.OPACITY_STALE === 0.6, "S4 word colours and dim opacity = model C_ONLINE / C_OFFLINE / C_GREY / OPACITY_STALE");
ok(!!lhSrc && !/innerHTML|insertAdjacentHTML|outerHTML|addEventListener|tabIndex|tabindex|\.style\b/.test(stripComments(outside)), "S4 renderer: no raw-HTML sink, listener, tabindex or style");
ok(!!outside && !/qe\/|topic|last_live_message_at|repeat_|\/control\//.test(outside) && !/\/control\/|qe\//.test(lhSrc), "S5 no qe/, topic, last_live_message_at, repeat_ or /control/ in link-health.js outside the MODEL");
ok(!/last_live_message_at"|\.last_live_message_at|\brepeat_online\b(?!\s*\/)/.test(stripComments(lhSrc)), "S5 MODEL code never reads last_live_message_at / repeat_*");
const st = (main.match(/function startLinkHealth\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!st && /invoke\("fetch_sabretooth_link_health"\)/.test(st) && !/setInterval|AUTO_REFRESH_MS|refresh/i.test(st) && (main.match(/startLinkHealth\(\)/g) || []).length === 2 && (main.match(/fetch_sabretooth_link_health/g) || []).length === 1, "S5b startLinkHealth: own controller, started once, one invoke site");
ok(html.includes("<title>Magneto — v1.66</title>") && html.includes("<h1>Magneto — v1.66</h1>") && html.includes("web v1.51 · desktop v1.66)") && conf.includes('"title": "Magneto — v1.66"'), "S7 titles v1.52");
ok(tryRun(() => JSON.parse(rd("package.json")).version) === "0.16.0" && tryRun(() => JSON.parse(conf).version) === "0.16.0" && /(^|\n)\[package\][\s\S]*?\nversion = "0\.16\.0"/.test(rd("src-tauri/Cargo.toml")), "S7 version 0.16.0 in package.json, tauri.conf.json, Cargo.toml");
ok(ci.includes("node scripts/check-link-health.mjs") && /cargo test --locked link_health_tests 2>&1\)[\s\S]{0,120}grep -q '6 passed'/.test(ci) && ci.includes("test result: ok. 100 passed; 0 failed"), "S7 ci.yml runs the check, link_health_tests 6 passed, unfiltered 70 (v1.52)");
const cnt = (s, x) => s.split(x).length - 1;
ok(!!outside && [H2_TEXT, L_SESSIONS, L_API, LOADING].every((x) => cnt(outside, x) === 1), "S8 renderer literals exactly once outside the MODEL");
ok(/<h2 id="sabretooth-link-title">Sabretooth link · read-only<\/h2>/.test(sec), "S8 index.html h2 text in #sabretooth-link-title");
const mod = (lib.match(/mod link_health_tests \{[\s\S]*?(?=\n#\[cfg\(test\)\]\nmod |$(?![\s\S]))/) || [""])[0]; // v1.52: bounded at the next test module (leaf_dht_tests follows)
const iEmpty = mod.indexOf('set_var("MAGNETO_API_TOKEN", "")'), iRestore = mod.lastIndexOf('set_var("MAGNETO_API_TOKEN", "t-link")');
ok(!!mod && cnt(mod, 'remove_var("MAGNETO_API_TOKEN")') === 0 && cnt(mod, 'remove_var("MAGNETO_API_BASE_URL")') === 0 && cnt(mod, "remove_var(") === 0, "S9 link_health_tests: 0 remove_var");
ok(iEmpty >= 0 && iRestore > iEmpty, "S9 set_var(TOKEN, \"\") and a later set_var(TOKEN, \"t-link\")");
const t6 = (mod.match(/fn token_empty_sends_nothing\(\)[\s\S]*?\n    }\n/) || [""])[0];
ok(cnt(t6, 'std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok("")') === 2 && /serve\(/.test(t6) && /env_lock\(\)/.test(t6), "S9 test 6: env_lock, live serve() base, Ok(\"\") asserted before and after the command");
ok((mod.match(/#\[test\]/g) || []).length === 6, "S9 6 cargo tests in link_health_tests");

console.log(`check-link-health: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
