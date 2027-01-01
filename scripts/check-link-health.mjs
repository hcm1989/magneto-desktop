/**
 * CI: v1.69 read-only Sabretooth link-health card. No deps. Failures are collected
 * (FAIL lines), never a crash. --fail-on-main compares the id sets to the base-978166ad record.
 *  G  shared golden (sha-pinned, generated from the REAL magneto-web lib/link-health.mjs:9-375 @ 8230a63b by
 *     scripts/gen-link-health-golden.mjs) replayed on src/link-health.js; 12 fixture bodies sha-pinned
 *  P  parity: the MODEL block, de-indented, is byte-identical with web lib/link-health.mjs:9-375 @ 8230a63b
 *  F  fromInvoke: the Rust {code, body, timeout} → the web /api/link-health result (fixed texts only)
 *  C  fake-clock controller: own 30 s chain, paused while hidden, one fetch on visible, stale reply dropped
 *  H  REAL index.html scripts + main.js in scripts/main-harness.mjs: cadence, no 12 s tick / Refresh hook,
 *     createElement / textContent only, 0 interactive elements, hostile text, renderer texts (n1)
 *  S  structure: placement, one GET-only Rust command on a constant path, CSS classes, no topics, titles
 *     v1.69, package 0.31.2, CI step, cargo link_health_tests token rules (B1)
 * Usage: node scripts/check-link-health.mjs [--fail-on-main] [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const FAIL_ON_MAIN = process.argv.includes("--fail-on-main");
const ROOT_ARG = process.argv.slice(2).find((a) => a !== "--fail-on-main");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(ROOT_ARG || path.join(HERE, ".."));
const GOLDEN_SHA = "ca0db922a016c4e245e6c1e122ab38c63c16a1fb50094378b0689943c05adb3b";
const WEB_SHA = "a6ec72fa4ccc39b300bfdceea7ec8d2ba356962f4265ae4b633051237bb25f98"; // web lib/link-health.mjs @ 8230a63b (v1.78)
const MODEL_SHA = "248bf3f31f56e91b8fdefadcd6e1c240d2b28e52ee86454c132b1e6ffa6c6030"; // web lib/link-health.mjs:9-375 @ 8230a63b (v1.78)
const MODEL_LINES = 367;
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
const R = new Map();
const ok = (c, m, id) => {
  if (typeof id !== "string" || id === "" || R.has(id)) throw new Error("bad id " + id + " for " + m);
  const good = !!c;
  R.set(id, good);
  if (good) pass++; else { fail++; console.log("FAIL " + m); }
};
const t = (id, f) => {
  let good = false, threw = false;
  try { good = f() === true; } catch { threw = true; }
  if (threw) {
    if (R.has(id)) throw new Error("dup " + id);
    R.set(id, false);
    fail++;
    console.log("FAIL " + id + " threw");
  } else ok(good, id, id);
};
const rd = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return ""; } };
const J = (x) => JSON.stringify(x);
const lf = (s) => s.replace(/\r\n/g, "\n");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const tryRun = (f) => { try { return f(); } catch { return undefined; } };
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- G: golden ----
const gRaw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/link-health-golden.json")); } catch { return Buffer.from("{}"); } })();
ok(sha(gRaw) === GOLDEN_SHA, "G0 golden sha pinned", "G0:sha");
const G = tryRun(() => JSON.parse(gRaw)) || {};
ok(G.web_sha === WEB_SHA, "G0 golden generated from web lib/link-health.mjs:9-375 @ 8230a63b", "G0:web");
const B = {};
for (const [k, h] of Object.entries(FIX)) {
  const raw = (() => { try { return fs.readFileSync(path.join(HERE, "fixtures/link-health-bodies", k + ".json"), "utf8"); } catch { return ""; } })();
  ok(raw.length > 0 && sha(lf(raw)) === h, "G0 fixture " + k + ".json sha = web check-link-health.mjs:29-40", "G0:" + k);
  B[k] = tryRun(() => JSON.parse(raw)) || {};
}
ok(J(Object.keys(G.fixtures || {}).sort()) === J(Object.keys(FIX).sort()), "G0 golden covers the 12 fixtures", "G0:cover");
const lhSrc = rd("src/link-health.js");
let L = null;
try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(lhSrc, c); L = c.window.LinkHealth || null; } catch { L = null; }
ok(!!L, "G1 src/link-health.js defines window.LinkHealth", "G1:defined");
const fns = ["normalizeLinkHealth", "pickLinkHealth", "stepLinkHealth", "buildLinkHealthCard", "createLinkHealthState", "createLinkHealthController",
  "parseIso", "fmtDur", "safeError", "fromInvoke", "renderLinkHealthCard"];
const hasL = !!L && fns.every((f) => typeof L[f] === "function");
ok(hasL, "G1 LinkHealth exports " + fns.join(", "), "G1:exports");
if (hasL) {
  for (const k of Object.keys(G.constants || {})) ok(J(L[k]) === J(G.constants[k]), "G2 constant " + k, "G2:" + k);
  ok(L.LINK_HEALTH_POLL_MS === 30000 && L.KEEP_FAILS === 3, "G2 30 000 ms chain, KEEP_FAILS 3", "G2:poll");
  ok(J(L.buildLinkHealthCard(L.createLinkHealthState())) === J(G.empty), "G3 empty (loading) card", "G3:empty");
  for (const [k, g] of Object.entries(G.fixtures || {})) {
    const b = B[k];
    ok(J(tryRun(() => L.normalizeLinkHealth(b))) === J(g.normalized), "G3 normalizeLinkHealth " + k, "G3n:" + k);
    ok(J(tryRun(() => L.pickLinkHealth(b))) === J(g.picked), "G3 pickLinkHealth " + k, "G3p:" + k);
    ok(J(tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, { ok: true, body: L.pickLinkHealth(b) })))) === J(g.card), "G3 card " + k, "G3c:" + k);
  }
  for (const [k, q] of Object.entries(G.sequences || {})) {
    let s = null; const cards = [];
    for (const x of q.inputs) { s = L.stepLinkHealth(s, x); cards.push(L.buildLinkHealthCard(s)); }
    ok(J(cards) === J(q.cards) && J(s) === J(q.state), "G4 sequence " + k, "G4:" + k);
  }
  const g4 = (G.sequences || {}).goodThenFail4;
  ok(!!g4 && g4.cards[3].greyed && /· last update \d\d:\d\d$/.test(g4.cards[3].error) && g4.cards[4].empty && g4.cards[4].error === L.E_UNREACH,
    "G4 good → fail ×3 dimmed with last update → fail #4 error only", "G4:dim");
  for (const [k, v] of Object.entries(G.parseIso || {})) ok(J(L.parseIso(k)) === J(v), "G5 parseIso " + J(k), "G5:parseIso:" + J(k));
  for (const [k, v] of Object.entries(G.fmtDur || {})) ok(J(L.fmtDur(k === "null" ? null : Number(k))) === J(v), "G5 fmtDur " + k, "G5:fmtDur:" + k);
  const E = (code, error) => ({ ok: false, code, error });
  const se = { e401: E(401, "x"), eBad: E(200, L.E_BAD), eHttp: E(503, "link health unavailable (HTTP 503)"),
    eHttpOdd: E(503, "link health unavailable (HTTP 999)"), eDetail: E(500, "Invalid token detail"), nul: null };
  for (const [k, v] of Object.entries(G.safeError || {})) ok(J(L.safeError(se[k])) === J(v), "G5 safeError " + k, "G5:safeError:" + k);
} else ok(false, "G2-G5 skipped: window.LinkHealth missing", "G:skip");

// ---- P: parity (de-indent rule, paper §3.1) ----
(() => {
  const s = lf(lhSrc).split("\n");
  const a = s.indexOf("  // ---- MODEL (verbatim web lib/link-health.mjs) ----"), b = s.indexOf("  // ---- /MODEL ----");
  ok(a >= 0 && b > a && s.filter((l) => l.includes("---- MODEL (verbatim")).length === 1 && s.filter((l) => l.includes("---- /MODEL ----")).length === 1, "P0 exactly one MODEL marker pair", "P0");
  if (!(a >= 0 && b > a)) { ok(false, "P1-P4 skipped: no MODEL block", "P:skip"); return; }
  const blk = s.slice(a + 1, b);
  const badLines = blk.filter((l) => l !== "" && !l.startsWith("  "));
  ok(badLines.length === 0, "P1 every non-empty MODEL line starts with two spaces, got " + badLines.length + " bad", "P1:indent");
  ok(blk.filter((l) => l === "").length === 19 && blk.every((l) => l === "" || /\S/.test(l)), "P2 19 truly empty lines, no whitespace-only line", "P2");
  const out = blk.map((l) => (l === "" ? "" : l.slice(2))).join("\n") + "\n";
  ok(blk.length === MODEL_LINES, "P3 MODEL block " + MODEL_LINES + " lines, got " + blk.length, "P3");
  ok(sha(out) === MODEL_SHA, "P4 de-indented MODEL sha256 = web lib/link-health.mjs:9-375 @ 8230a63b, got " + sha(out), "P4");
})();

// ---- F: fromInvoke (paper §3.2 table) ----
if (hasL) {
  const good = B["online-complete"];
  const F = (r) => tryRun(() => L.fromInvoke(r));
  const E = (code, error) => ({ ok: false, code, error });
  ok(J(F(null)) === J(E(0, L.E_UNREACH)) && J(F(undefined)) === J(E(0, L.E_UNREACH)) && J(F("x")) === J(E(0, L.E_UNREACH)) && J(F([])) === J(E(0, L.E_UNREACH)), "F1 not an object → unreachable", "F1");
  ok(J(F({ code: null, body: null, timeout: true })) === J(E(0, L.E_TIMEOUT)), "F2 code null + timeout → link health timeout", "F2");
  ok(J(F({ code: null, body: null, timeout: false })) === J(E(0, L.E_UNREACH)), "F3 code null, no timeout → unreachable", "F3");
  ok(J(F({ code: 401, body: null, timeout: false })) === J(E(401, L.UNAUTH)), "F4 401 → unauthorized", "F4");
  ok(J(F({ code: 404, body: null, timeout: false })) === J(E(404, L.E_OLD_API)), "F5 404 → needs magneto-api 0.111.0", "F5");
  ok(J(F({ code: 500, body: null, timeout: false })) === J(E(500, "link health unavailable (HTTP 500)")) && J(F({ code: 503, body: { detail: "boom" }, timeout: true })) === J(E(503, "link health unavailable (HTTP 503)")), "F6 other non-200 → HTTP n (detail never shown)", "F6");
  ok(J(F({ code: 200, body: null, timeout: false })) === J(E(200, L.E_BAD)), "F7 200 + body null → bad payload", "F7");
  ok(J(F({ code: 200, body: { ...clone(good), schema_version: 2 }, timeout: false })) === J(E(200, L.E_SCHEMA)) && J(F({ code: 200, body: { schema_version: 1 }, timeout: false })) === J(E(200, L.E_BAD)), "F8 200 + failing body → its own result", "F8");
  ok(J(F({ code: 200, body: good, timeout: false })) === J({ ok: true, body: L.pickLinkHealth(good) }), "F9 200 + good body → {ok:true, body: pickLinkHealth(body)}", "F9");
  ok(J(F({ code: "200", body: good, timeout: false })) === J(E(0, L.E_UNREACH)), "F10 code \"200\" as a string → unreachable", "F10");
  const extra = { ...clone(good), detail: "SECRET-DETAIL-v146" };
  const fx = F({ code: 200, body: extra, timeout: false });
  const cx = tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, fx)));
  ok(!!fx && fx.ok === true && !("detail" in fx.body) && !!cx && !J(cx).includes("SECRET-DETAIL"), "F11 an extra detail in the body is never shown", "F11");
  const txt = (r) => tryRun(() => L.buildLinkHealthCard(L.stepLinkHealth(null, L.fromInvoke(r))).error);
  ok(txt(null) === "link health unreachable" && txt({ code: null, timeout: true }) === "link health timeout" && txt({ code: 401 }) === "unauthorized (check MAGNETO_API_TOKEN)" &&
    txt({ code: 404 }) === "link health needs magneto-api 0.111.0" && txt({ code: 500 }) === "link health unavailable (HTTP 500)" &&
    txt({ code: 200, body: null }) === "link health unavailable (bad payload)" && txt({ code: 200, body: { ...clone(good), schema_version: 2 } }) === "link health: unsupported schema",
    "F12 the seven card error texts = web", "F12");
} else ok(false, "F skipped: window.LinkHealth missing", "F:skip");

// ---- v1.69 time rows (web scripts/check-link-health.mjs:254-341 @ 80244f7f, plus desktop) ----
if (hasL) {
  const E_BAD = "link health unavailable (bad payload)";
  const mut = (k, f) => { const b = clone(B[k]); f(b); return b; };
  const card = (b) => tryRun(() => { const s = L.stepLinkHealth(null, L.fromInvoke({ code: 200, body: b, timeout: false })); return s.data ? L.buildLinkHealthCard(s) : null; });
  const errOf = (b) => tryRun(() => L.normalizeLinkHealth(b))?.error;
  const okOf = (b) => tryRun(() => L.normalizeLinkHealth(b))?.ok === true;
  const SPAN = [[null, "\u2014"], [undefined, "\u2014"], ["60", "\u2014"], [Infinity, "\u2014"], [NaN, "\u2014"], [-0.1, "\u2014"], [-1, "\u2014"], [0, "0m"], [-0, "0m"],
    [0.1, "under 1m"], [40, "under 1m"], [59.9, "under 1m"], [60, "1m"], [119.9, "1m"], [3599.9, "59m"], [3600, "1h 0m"], [3660, "1h 1m"],
    [45840, "12h 44m"], [86399.9, "23h 59m"], [86400, "24h 0m"], [100000, "27h 46m"]];
  t("D1", () => typeof L.fmtSpan === "function" && SPAN.every(([x, w]) => L.fmtSpan(x) === w));
  const SPOK = [[null, "no data"], [-1, "no data"], [0, "0 minutes"], [40, "less than 1 minute"], [60, "1 minute"], [120, "2 minutes"], [3600, "1 hour 0 minutes"], [3660, "1 hour 1 minute"], [45840, "12 hours 44 minutes"]];
  t("D2", () => typeof L.fmtSpanSpoken === "function" && SPOK.every(([x, w]) => L.fmtSpanSpoken(x) === w));
  t("D3", () => L.fmtDur(40) === "40 s" && L.fmtDur(840) === "14 min" && L.fmtDur(45840) === "12 h 44 min" && L.fmtDur(7530) === "2 h 06 min" && L.fmtDur(-1) === "\u2014" && L.fmtDur(null) === "\u2014");
  const ROWS = {
    "online-complete": ["online 58m \u00b7 offline 2m \u00b7 unknown 0m \u00b7 API link down 0m", "online 23h 55m \u00b7 offline 5m \u00b7 unknown 0m \u00b7 API link down 0m"],
    "online-building": ["online 37m \u00b7 offline 3m \u00b7 unknown 19m \u00b7 API link down under 1m", "online 37m \u00b7 offline 3m \u00b7 unknown 23h 19m \u00b7 API link down under 1m"],
    "truncated": ["online 57m \u00b7 offline 1m \u00b7 unknown 2m \u00b7 API link down 1m", "online 1h 3m \u00b7 offline 22h 55m \u00b7 unknown 2m \u00b7 API link down 1m"],
  };
  t("R1", () => Object.entries(ROWS).every(([k, [a, b]]) => { const x = card(B[k]); return !!x && x.rows.length === 4 && x.rows.map((r) => r.label).join("|") === "Time 1 h|Time 24 h|1 h|24 h" && x.rows[0].text === a && x.rows[0].note === null && x.rows[1].text === b && x.rows[1].note === null; }));
  t("R2", () => card(B["boot-never-seen-down"])?.sessions === "none complete yet" && card(B["truncated"])?.sessions === "11 complete \u00b7 min 3m \u00b7 median 3m \u00b7 max 3m \u00b7 last 3m");
  const ROWRE = /^online (0m|under 1m|\d+m|\d+h \d+m) \u00b7 offline (0m|under 1m|\d+m|\d+h \d+m) \u00b7 unknown (0m|under 1m|\d+m|\d+h \d+m) \u00b7 API link down (0m|under 1m|\d+m|\d+h \d+m)$/;
  t("R3", () => Object.keys(B).every((k) => { const x = card(B[k]); return !!x && x.rows.length === 4 && ROWRE.test(x.rows[0].text) && ROWRE.test(x.rows[1].text); }));
  t("SM1", () => Object.keys(B).every((k) => ["1h", "24h"].every((w) => { const x = B[k].windows[w]; return Math.abs(x.online_s + x.offline_s + x.unknown_s - x.window_s) <= 1e-6; })));
  const contLines = lf(rd("src/continuity.js")).split("\n");
  t("SM2", () => L.LH_SUM_TOL_S === 0.1 && L.LH_SUM_EPS === 1e-9 && contLines[23] === "  var SUM_TOLERANCE_S = 0.1;" && contLines[24] === "  var SUM_EPS = 1e-9;");
  const note1 = (b) => { const x = card(b); return x && x.rows.length === 4 ? x.rows[0].note : "no row"; };
  t("SM3a", () => note1(mut("online-complete", (b) => { b.windows["1h"].online_s = 3481; })) === L.SUM_NOTE_T && L.SUM_NOTE_T === "sum check: online + offline + unknown differs from the window");
  t("SM3b", () => note1(mut("online-complete", (b) => { b.windows["1h"].api_link_down_s = 500; })) === null);
  t("SM4a", () => note1(mut("online-complete", (b) => { b.windows["1h"].online_s = 3480.1; })) === null);
  t("SM4b", () => note1(mut("online-complete", (b) => { b.windows["1h"].online_s = 3480.2; })) === L.SUM_NOTE_T && typeof L.SUM_NOTE_T === "string");
  t("SM4c", () => note1(mut("online-complete", (b) => { b.windows["1h"].online_s = 3480 + 1.46e-11; })) === null);
  const KEYS4 = ["online_s", "offline_s", "unknown_s", "api_link_down_s"];
  t("A1", () => { const x = card(mut("online-complete", (b) => { for (const w of ["1h", "24h"]) for (const k of KEYS4) delete b.windows[w][k]; delete b.windows["24h"].sessions.last_s; delete b.windows["24h"].sessions.min_s; }));
    const d = "online \u2014 \u00b7 offline \u2014 \u00b7 unknown \u2014 \u00b7 API link down \u2014"; return !!x && x.rows.length === 4 && x.rows[0].text === d && x.rows[1].text === d && x.sessions === "3 complete \u00b7 min \u2014 \u00b7 median 14m \u00b7 max 12h 44m \u00b7 last \u2014"; });
  t("A2", () => { const x = card(mut("online-complete", (b) => { delete b.windows["1h"].unknown_s; })); return !!x && x.rows.length === 4 && x.rows[0].text === "online 58m \u00b7 offline 2m \u00b7 unknown \u2014 \u00b7 API link down 0m"; });
  t("B1", () => errOf(mut("online-complete", (b) => { b.windows["1h"].unknown_s = null; })) === E_BAD);
  t("B2a", () => errOf(mut("online-complete", (b) => { b.windows["1h"].online_s = "3480"; })) === E_BAD);
  t("B2b", () => errOf(mut("online-complete", (b) => { b.windows["24h"].offline_s = true; })) === E_BAD);
  t("B3", () => errOf(mut("online-complete", (b) => { b.windows["24h"].unknown_s = "Infinity"; })) === E_BAD);
  t("B4a", () => errOf(mut("online-complete", (b) => { b.windows["1h"].offline_s = -0.1; })) === E_BAD);
  t("B4b", () => { const x = card(mut("online-complete", (b) => { b.windows["1h"].unknown_s = -0; })); return !!x && x.rows.length === 4 && x.rows[0].text.includes("unknown 0m"); });
  t("B5a", () => errOf(mut("online-complete", (b) => { b.windows["24h"].sessions.last_s = -1; })) === E_BAD);
  t("B5b", () => errOf(mut("online-complete", (b) => { b.windows["24h"].sessions.min_s = "540"; })) === E_BAD);
  t("B5c", () => card(mut("online-complete", (b) => { b.windows["24h"].sessions.last_s = null; delete b.windows["24h"].sessions.min_s; }))?.sessions === "3 complete \u00b7 min \u2014 \u00b7 median 14m \u00b7 max 12h 44m \u00b7 last \u2014");
  t("B6a", () => errOf(mut("online-complete", (b) => { b.windows["1h"].online_s = 3600.2; b.windows["1h"].offline_s = 0; })) === E_BAD);
  t("B6b", () => { const x = card(mut("online-complete", (b) => { Object.assign(b.windows["1h"], { online_s: 3600, offline_s: 0, unknown_s: 0 }); })); return !!x && x.rows.length === 4 && x.rows[0].text === "online 1h 0m \u00b7 offline 0m \u00b7 unknown 0m \u00b7 API link down 0m"; });
  t("B6c", () => errOf(mut("online-complete", (b) => { b.windows["24h"].api_link_down_s = 86400.2; })) === E_BAD);
  t("B6d", () => okOf(mut("online-complete", (b) => { Object.assign(b.windows["1h"], { online_s: 3600.1, offline_s: 0, unknown_s: 0 }); })) && L.LH_SUM_TOL_S === 0.1);
  t("B7a", () => errOf(mut("online-complete", (b) => { b.windows["24h"].sessions.median_s = -1; })) === E_BAD);
  t("B7b", () => errOf(mut("online-complete", (b) => { b.windows["24h"].sessions.max_s = -0.5; })) === E_BAD);
  t("B8a", () => errOf(mut("online-complete", (b) => { b.windows["24h"].sessions.last_s = 1e300; })) === E_BAD);
  t("B8b", () => card(mut("online-complete", (b) => { b.windows["24h"].sessions.max_s = 315360000; b.windows["24h"].sessions.last_s = 315360000; }))?.sessions === "3 complete \u00b7 min 9m \u00b7 median 14m \u00b7 max 87600h 0m \u00b7 last 87600h 0m");
  t("B9", () => errOf(mut("online-complete", (b) => { delete b.windows["24h"].sessions.median_s; })) === E_BAD);
  t("B10", () => errOf(mut("online-complete", (b) => { b.windows["1h"].window_s = 7200; })) === E_BAD && errOf(mut("online-complete", (b) => { b.windows["24h"].window_s = 3600; })) === E_BAD && okOf(B["online-complete"]));
  t("P1", () => Object.keys(B).every((k) => { const p = tryRun(() => L.pickLinkHealth(B[k])); if (!p) return false;
    return ["1h", "24h"].every((w) => KEYS4.every((f) => p.windows[w][f] === B[k].windows[w][f])) && ["last_s", "min_s", "median_s", "max_s"].every((f) => p.windows["24h"].sessions[f] === B[k].windows["24h"].sessions[f]); }) &&
    (() => { const b = clone(B["online-complete"]); delete b.windows["1h"].online_s; delete b.windows["24h"].sessions.last_s; const p = tryRun(() => L.pickLinkHealth(b)); return !!p && !("online_s" in p.windows["1h"]) && !("last_s" in p.windows["24h"].sessions); })());
  const oc = card(B["online-complete"]);
  t("Y1", () => !!oc && oc.aria.includes("time last hour online 58 minutes, offline 2 minutes, unknown 0 minutes, API link down 0 minutes") && oc.aria.includes("time last 24 hours online 23 hours 55 minutes, offline 5 minutes, unknown 0 minutes, API link down 0 minutes") && oc.aria.includes("sessions 3 complete, min 9 minutes, median 14 minutes, max 12 hours 44 minutes, last 12 hours 44 minutes"));
  t("Y3", () => !!oc && oc.tooltip.includes("Time rows: online + offline + unknown = the window, each rounded down to the minute") && oc.tooltip.includes("API link down usually overlaps unknown and is not added."));
  t("W5", () => !!oc && oc.sessions === "3 complete \u00b7 min 9m \u00b7 median 14m \u00b7 max 12h 44m \u00b7 last 12h 44m");
  t("F13", () => { const r = tryRun(() => L.fromInvoke({ code: 200, body: B["online-complete"], timeout: false })); return !!r && r.ok === true && KEYS4.every((k) => r.body.windows["1h"][k] === B["online-complete"].windows["1h"][k]) && r.body.windows["24h"].sessions.last_s === B["online-complete"].windows["24h"].sessions.last_s; });
  t("F14", () => { const r = tryRun(() => L.fromInvoke({ code: 200, body: mut("online-complete", (b) => { b.windows["1h"].offline_s = -1; }), timeout: false })); return !!r && r.ok === false && r.error === E_BAD; });
  t("K1", () => { let s = L.stepLinkHealth(null, L.fromInvoke({ code: 200, body: B["online-complete"], timeout: false }));
    s = L.stepLinkHealth(s, L.fromInvoke({ code: 200, body: mut("online-complete", (b) => { b.windows["1h"].offline_s = -1; }), timeout: false })); const c = L.buildLinkHealthCard(s);
    return c.greyed === true && c.rows.length === 4 && c.rows[0].label === "Time 1 h" && /^link health unavailable \(bad payload\) \u00b7 last update \d\d:\d\d$/.test(c.error); });
  t("K2", () => { let s = L.stepLinkHealth(null, L.fromInvoke({ code: 200, body: B["online-complete"], timeout: false })); for (let i = 0; i < 4; i++) s = L.stepLinkHealth(s, L.fromInvoke({ code: 401 })); const c = L.buildLinkHealthCard(s); return c.empty === true && c.error === "unauthorized (check MAGNETO_API_TOKEN)"; });
  t("K3", () => { const s = L.stepLinkHealth(null, L.fromInvoke({ code: 404 })); const c = L.buildLinkHealthCard(s); return c.empty === true && c.error === "link health needs magneto-api 0.111.0"; });
  t("T1", () => L.safeError({ ok: false, code: 500, error: "link health unavailable (HTTP 500)" }) === "link health unavailable (HTTP 500)" && L.safeError({ ok: false, code: 0, error: "MAGNETO_API_TOKEN is not set" }) === "MAGNETO_API_TOKEN is not set");
} else t("v169:skip", () => false);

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
  ok(J(calls) === J([0]) && cards.length === 1 && cards[0].word === "ONLINE", "C1 fetch at start", "C1");
  await advance(90000);
  ok(J(calls) === J([0, 30000, 60000, 90000]), "C2 then every 30 000 ms, got " + J(calls), "C2");
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); await flush();
  const nh = calls.length; await advance(120000);
  ok(calls.length === nh, "C3 no fetch while doc.hidden", "C3");
  doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush();
  ok(calls.length === nh + 1 && calls[calls.length - 1] === now, "C4 one immediate fetch on visible", "C4");
  manual = true; const nc = cards.length;
  await advance(30000); // poll A pending
  doc.hidden = true; for (const f of listeners.visibilitychange || []) f(); doc.hidden = false; for (const f of listeners.visibilitychange || []) f(); await flush(); // poll B pending
  ok(pend.length === 2, "C5 two polls in flight", "C5:inflight");
  pend[1]({ ok: false, code: 500, error: "link health unavailable (HTTP 500)" }); await flush();
  pend[0]({ ok: true, body: L.pickLinkHealth(B["offline"]) }); await flush();
  ok(cards.length === nc + 1 && cards[cards.length - 1].greyed === true && cards[cards.length - 1].word === "ONLINE", "C5 the stale (older) reply is dropped", "C5:stale");
  ctl.stop();
  ok((listeners.visibilitychange || []).length === 0 && timers.size === 0, "C6 stop() removes the listener and the timer", "C6");
} else ok(false, "C skipped: window.LinkHealth missing", "C:skip");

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
const harness = await boot(route);
ok(!!harness, "H0 harness loads index.html scripts", "H0:harness");
if (harness && hasL) {
  const { h, host, h2, body } = harness;
  ok(h.scripts.includes("link-health.js") && h.scripts.indexOf("link-health.js") < h.scripts.indexOf("main.js"), "H0 link-health.js loads before main.js", "H0:order");
  await h.boot();
  ok(h.count("fetch_sabretooth_link_health") === 1, "H1 exactly one invoke at boot", "H1:boot");
  ok(h2.textContent === H2_TEXT && body.children.length === 1 && body.children[0].textContent === LOADING && host.attrs.title === L.TOOLTIP, "H7 before the first reply: h2 " + J(H2_TEXT) + ", body loading…, title = TOOLTIP", "H7:before");
  first(GOOD); await h.flush();
  await h.advance(29999);
  ok(h.count("fetch_sabretooth_link_health") === 1, "H2 none at +12 s / +24 s (never the 12 s tick)", "H2:tick");
  await h.advance(1);
  ok(J(h.callTimes("fetch_sabretooth_link_health")) === J([0, 30000]), "H1 the next at +30 s, got " + J(h.callTimes("fetch_sabretooth_link_health")), "H1:next");
  const before = h.count("fetch_sabretooth_link_health");
  await h.clickRefresh(); await h.flush();
  ok(h.count("fetch_sabretooth_link_health") === before, "H2 no fetch on a Refresh click", "H2:refresh");
  ok(h.htmlWrites.length === 0, "H3 0 innerHTML / insertAdjacentHTML writes", "H3:html");
  const all = walk(host);
  ok(all.filter((e) => INTERACTIVE.has(e.tagName) || "tabindex" in (e.attrs || {}) || "onclick" in (e.attrs || {}) || "href" in (e.attrs || {})).length === 0, "H4 0 interactive elements inside #sabretooth-link", "H4");
  const keys = all.filter((e) => hasCls(e, "lh-key")).map((e) => e.textContent);
  ok(J(keys) === J(["Time 1 h", "Time 24 h", "1 h", "24 h", L_SESSIONS, L_API]), "H7 row labels 1 h, 24 h, Sessions (24 h), API broker link, got " + J(keys), "H7:rows");
  const sumBody = clone(B["online-complete"]);
  sumBody.windows["1h"].online_s = 3481;
  replies = [Promise.resolve({ code: 200, body: sumBody, timeout: false })];
  const xs = await boot(route);
  if (!xs) ok(false, "H7 dom harness failed", "H7:dom");
  else {
    await xs.h.boot(); await xs.h.flush();
    const allS = walk(xs.host);
    const keysS = allS.filter((e) => hasCls(e, "lh-key")).map((e) => e.textContent);
    const rowsS = allS.filter((e) => hasCls(e, "lh-row"));
    const noteS = rowsS.length ? walk(rowsS[0]).filter((e) => hasCls(e, "lh-note")) : [];
    ok(keysS[0] === "Time 1 h" && keysS[1] === "Time 24 h" && noteS.length === 1 &&
      noteS[0].textContent === " \u00b7 sum check: online + offline + unknown differs from the window",
      "H7 first two keys are Time 1 h, Time 24 h, and the sum body note is a .lh-note on the first row", "H7:dom");
  }
  ok(all.some((e) => hasCls(e, "lh-word") && e.textContent === "ONLINE" && hasCls(e, "lh-online")), "H3 word ONLINE in class lh-online (createElement / textContent)", "H3:word");
  const w = body.writes;
  await h.advance(30000);
  ok(body.writes === w, "H6 an identical card makes no DOM write", "H6");
  replies = [Promise.resolve({ code: 500, body: null, timeout: false })];
  await h.advance(30000);
  const all2 = walk(host);
  const dim = all2.filter((e) => hasCls(e, "lh-dim"));
  const err = all2.filter((e) => hasCls(e, "lh-err"));
  ok(dim.length === 1 && err.length === 1 && err[0].textContent.startsWith("link health unavailable (HTTP 500) \u00b7 last update ") && !walk(dim[0]).includes(err[0]) && !hasCls(err[0], "lh-dim"),
    "H7 good + one failure: error line outside .lh-dim and not dimmed itself", "H7:dim");
  ok(host.attrs.title !== L.TOOLTIP && host.attrs.title.startsWith(L.TOOLTIP.slice(0, 40)), "H7 with data the title is the card tooltip", "H7:title");
  replies = [1, 2, 3].map(() => Promise.resolve({ code: null, body: null, timeout: true }));
  await h.advance(90000);
  const all3 = walk(host);
  ok(body.children.length === 1 && body.children[0].textContent === "link health timeout" && host.attrs.title === L.TOOLTIP && !all3.some((e) => hasCls(e, "lh-dim")),
    "H7 error only (4th failure): body is the error, title = TOOLTIP", "H7:only");
  await h.setHidden(true); const hb = h.count("fetch_sabretooth_link_health"); await h.advance(120000);
  ok(h.count("fetch_sabretooth_link_health") === hb, "H8 no fetch while hidden", "H8:hidden");
  await h.setHidden(false);
  ok(h.count("fetch_sabretooth_link_health") === hb + 1, "H8 one fetch on visible", "H8:visible");
} else ok(false, "H skipped: harness or window.LinkHealth missing", "H:skip");
// H5: hostile strings in the body
if (hasL) {
  const bad = "<img src=x onerror=alert(1)>";
  const hb = { ...clone(B["stale-link-down"]), stale_reason: bad };
  const hs = { ...clone(B["online-building"]), since: bad, topic: bad };
  for (const [k, b, want] of [["stale_reason", hb, "stale \u00b7 last known online"], ["since", hs, "since \u2014"]]) {
    replies = [Promise.resolve({ code: 200, body: b, timeout: false })];
    const x = await boot(route);
    if (!x) { ok(false, "H5 harness failed to load", "H5:load"); continue; }
    await x.h.boot(); await x.h.flush();
    const all = walk(x.host);
    const text = all.map((e) => e.textContent + " " + Object.values(e.attrs || {}).join(" ")).join(" ");
    ok(!all.some((e) => e.tagName === "IMG") && !text.includes("<img") && !text.includes("onerror") && all.some((e) => hasCls(e, "lh-sub") && e.textContent === want) && x.h.htmlWrites.length === 0,
      "H5 hostile " + k + " → no element, fixed text " + J(want), "H5:" + k);
  }
} else ok(false, "H5 skipped: window.LinkHealth missing", "H5:skip");

// ---- S: structure ----
const html = rd("src/index.html"), main = rd("src/main.js"), lib = rd("src-tauri/src/lib.rs"), conf = rd("src-tauri/tauri.conf.json"), ci = rd(".github/workflows/ci.yml");
const grpA = html.indexOf('<details class="mg-group" aria-label="Sabretooth"'), grpB = grpA >= 0 ? html.indexOf("      </div>\n      </details>", grpA) : -1;
const iS = html.indexOf('<p id="status"'), iL = html.indexOf('<section id="sabretooth-link"'), iD = html.indexOf('<p id="dht"');
ok(grpA >= 0 && grpA < iS && iS < iL && iL < iD && iD < grpB, "S1 order #status → #sabretooth-link → #dht inside the Sabretooth group", "S1:order");
const sec = (html.match(/<section id="sabretooth-link"[\s\S]*?<\/section>/) || [""])[0];
ok(/data-link-health="1"/.test(sec) && /aria-labelledby="sabretooth-link-title"/.test(sec) && /role="group"/.test(sec), "S1 section data-link-health, aria-labelledby, one role=group", "S1:section");
ok(!!sec && !/<(button|a|input|select|textarea|details|summary|label)\b|tabindex|href=/i.test(sec), "S1 card markup has 0 interactive elements", "S1:markup");
ok((lib.match(/async fn fetch_sabretooth_link_health\(\)/g) || []).length === 1 && /generate_handler!\[[\s\S]*?fetch_sabretooth_link_health[\s\S]*?\]/.test(lib), "S2 one registered command, no args", "S2:command");
ok(lib.includes('const LINK_HEALTH_PATH: &str = "/telemetry/sabretooth/link-health";'), "S2 constant LINK_HEALTH_PATH", "S2:path");
const fn = (lib.match(/async fn fetch_sabretooth_link_health\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!fn && /\.get\(format!\("\{\}\{LINK_HEALTH_PATH\}"/.test(fn) && !/\.(post|put|patch|delete|request)\(/.test(fn), "S3 GET only on LINK_HEALTH_PATH", "S3:get");
ok(!!fn && !/net_err|to_string\(\)|\{e\}|\{e:|\/control\//.test(fn), "S3 no net_err, to_string(), {e} or /control/ in the fn", "S3:quiet");
ok(!!fn && !/println!|eprintln!|log::|dbg!/.test(fn), "S6 no println! / eprintln! / log:: in the fn", "S6");
ok(!/\sstyle="|\son[a-z]+=/i.test(sec), "S4 #sabretooth-link has no style= or on*= attributes", "S4:attrs");
const style = (html.match(/<style>([\s\S]*?)<\/style>/) || ["", ""])[1];
const outside = (() => { const a = lhSrc.indexOf("// ---- /MODEL ----"); return a >= 0 ? lhSrc.slice(a) : ""; })();
const classes = [...new Set([...stripComments(outside).matchAll(/"(lh-[a-z]+(?: lh-[a-z]+)*)"/g)].flatMap((m) => m[1].split(" ")))];
const lhRules = style.split("\n").filter((l) => l.trim().startsWith("#sabretooth-link")).join("\n");
const inCss = (c) => new RegExp("\\." + c + "(?![\\w-])").test(lhRules);
ok(classes.length >= 12 && classes.every(inCss), "S4 every renderer class exists in a #sabretooth-link rule of the one <style>: " + classes.filter((c) => !inCss(c)), "S4:classes");
const css = (c) => (style.match(new RegExp("#sabretooth-link \\." + c + " \\{ color: (#[0-9a-f]{6}); \\}")) || [])[1];
ok(hasL && css("lh-online") === L.C_ONLINE && css("lh-offline") === L.C_OFFLINE && css("lh-grey") === L.C_GREY && /\.lh-dim \{ opacity: 0\.6; \}/.test(style) && L.OPACITY_STALE === 0.6, "S4 word colours and dim opacity = model C_ONLINE / C_OFFLINE / C_GREY / OPACITY_STALE", "S4:colours");
ok(!!lhSrc && !/innerHTML|insertAdjacentHTML|outerHTML|addEventListener|tabIndex|tabindex|\.style\b/.test(stripComments(outside)), "S4 renderer: no raw-HTML sink, listener, tabindex or style", "S4:renderer");
ok(!!outside && !/qe\/|topic|last_live_message_at|repeat_|\/control\//.test(outside) && !/\/control\/|qe\//.test(lhSrc), "S5 no qe/, topic, last_live_message_at, repeat_ or /control/ in link-health.js outside the MODEL", "S5:topics");
ok(!/last_live_message_at"|\.last_live_message_at|\brepeat_online\b(?!\s*\/)/.test(stripComments(lhSrc)), "S5 MODEL code never reads last_live_message_at / repeat_*", "S5:model");
const st = (main.match(/function startLinkHealth\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!st && /invoke\("fetch_sabretooth_link_health"\)/.test(st) && !/setInterval|AUTO_REFRESH_MS|refresh/i.test(st) && (main.match(/startLinkHealth\(\)/g) || []).length === 2 && (main.match(/fetch_sabretooth_link_health(?!_)/g) || []).length === 1, "S5b startLinkHealth: own controller, started once, one invoke site", "S5b");
ok(html.includes("<title>Magneto — v0.31.2</title>") && html.includes("<h1>Magneto — v0.31.2</h1>") && html.includes("desktop v0.31.2)") && conf.includes('"title": "Magneto — v0.31.2"'), "S7 titles v1.52", "S7:titles");
ok(tryRun(() => JSON.parse(rd("package.json")).version) === "0.31.2" && tryRun(() => JSON.parse(conf).version) === "0.31.2" && /(^|\n)\[package\][\s\S]*?\nversion = "0\.31\.2"/.test(rd("src-tauri/Cargo.toml")), "S7 version 0.31.2 in package.json, tauri.conf.json, Cargo.toml", "S7:version");
ok(ci.includes("node scripts/check-link-health.mjs") && /cargo test --locked link_health_tests 2>&1\)[\s\S]{0,120}grep -q '6 passed'/.test(ci) && ci.includes("test result: ok. 301 passed; 0 failed"), "S7 ci.yml runs the check, link_health_tests 6 passed, unfiltered 70 (v1.52)", "S7:ci");
const cnt = (s, x) => s.split(x).length - 1;
ok(!!outside && [H2_TEXT, L_SESSIONS, L_API, LOADING].every((x) => cnt(outside, x) === 1), "S8 renderer literals exactly once outside the MODEL", "S8:literals");
ok(/<h2 id="sabretooth-link-title">Sabretooth link · read-only<\/h2>/.test(sec), "S8 index.html h2 text in #sabretooth-link-title", "S8:h2");
const mod = (lib.match(/mod link_health_tests \{[\s\S]*?(?=\n#\[cfg\(test\)\]\nmod |$(?![\s\S]))/) || [""])[0]; // v1.52: bounded at the next test module (leaf_dht_tests follows)
const iEmpty = mod.indexOf('set_var("MAGNETO_API_TOKEN", "")'), iRestore = mod.lastIndexOf('set_var("MAGNETO_API_TOKEN", "t-link")');
ok(!!mod && cnt(mod, 'remove_var("MAGNETO_API_TOKEN")') === 0 && cnt(mod, 'remove_var("MAGNETO_API_BASE_URL")') === 0 && cnt(mod, "remove_var(") === 0, "S9 link_health_tests: 0 remove_var", "S9:remove");
ok(iEmpty >= 0 && iRestore > iEmpty, "S9 set_var(TOKEN, \"\") and a later set_var(TOKEN, \"t-link\")", "S9:set");
const t6 = (mod.match(/fn token_empty_sends_nothing\(\)[\s\S]*?\n    }\n/) || [""])[0];
ok(cnt(t6, 'std::env::var("MAGNETO_API_TOKEN").as_deref(), Ok("")') === 2 && /serve\(/.test(t6) && /env_lock\(\)/.test(t6), "S9 test 6: env_lock, live serve() base, Ok(\"\") asserted before and after the command", "S9:test6");
ok((mod.match(/#\[test\]/g) || []).length === 6, "S9 6 cargo tests in link_health_tests", "S9:count");
const srcLines = lf(lhSrc).split("\n");
const ia = srcLines.indexOf("  // ---- MODEL (verbatim web lib/link-health.mjs) ----");
const ib = srcLines.indexOf("  // ---- /MODEL ----");
const err12 = (lf(rd("src/errtext.js")).split("\n")[11] || "").match(/"([^"]*)"/);
const shim = 'var TOKEN_UNSET = "' + (err12 ? err12[1] : "") + '";';
const shimHits = srcLines.filter((l) => l.includes(shim));
const shimOut = srcLines.filter((l, i) => (i < ia || i > ib) && l.includes(shim));
ok(err12 && err12[1] === "MAGNETO_API_TOKEN is not set" && shimHits.length === 1 && shimOut.length === 1,
  "S10 shim line once, outside the MODEL, equals src/errtext.js:12", "S10:shim");
const outsideModel = srcLines.filter((_, i) => i < ia || i > ib).join("\n");
ok(ia >= 0 && ib > ia && !/catchLinkHealth/.test(outsideModel),
  "S11 catchLinkHealth has no call site outside the MODEL and is not exported", "S11:catch");

console.log(`check-link-health: ${pass}/${pass + fail} node=${process.version}`);
if (FAIL_ON_MAIN) {
  const gF = [...R].filter(([, v]) => !v).map(([k]) => k);
  const gP = [...R].filter(([, v]) => v).map(([k]) => k);
  console.log(`fail-on-main FAIL (${gF.length}): ${gF.join(" ")}`);
  console.log(`fail-on-main PASS (${gP.length}): ${gP.join(" ")}`);
  const EXPECT_FAIL = [
    "G3n:boot-never-seen-down", "G3p:boot-never-seen-down", "G3c:boot-never-seen-down", "G3n:gap-lower-bound",
    "G3p:gap-lower-bound", "G3c:gap-lower-bound", "G3n:offline", "G3p:offline", "G3c:offline",
    "G3n:online-baseline", "G3p:online-baseline", "G3c:online-baseline", "G3n:online-building",
    "G3p:online-building", "G3c:online-building", "G3n:online-complete", "G3p:online-complete",
    "G3c:online-complete", "G3n:online-grace-down", "G3p:online-grace-down", "G3c:online-grace-down",
    "G3n:stale-link-down", "G3p:stale-link-down", "G3c:stale-link-down", "G3n:stale-not-seen",
    "G3p:stale-not-seen", "G3c:stale-not-seen", "G3n:truncated", "G3p:truncated", "G3c:truncated",
    "G3n:truncated-building", "G3p:truncated-building", "G3c:truncated-building", "G3n:unknown-never-seen",
    "G3p:unknown-never-seen", "G3c:unknown-never-seen", "G4:goodThenFail4", "G4:recovery",
    "G4:recoveryAfterDrop", "P2", "P3", "P4", "D1", "D2", "R1", "R2", "R3", "SM2", "SM3a", "SM3b", "SM4a",
    "SM4b", "SM4c", "A1", "A2", "B1", "B2a", "B2b", "B3", "B4a", "B4b", "B5a", "B5b", "B5c", "B6a", "B6b",
    "B6c", "B6d", "B7a", "B7b", "B8a", "B8b", "B10", "P1", "Y1", "Y3", "W5", "F13", "F14", "K1", "T1",
    "H7:rows", "H7:dom", "S7:titles", "S10:shim",
  ];
  const EXPECT_PASS = [
    "G0:sha", "G0:web", "G0:online-complete", "G0:online-building", "G0:online-baseline", "G0:offline",
    "G0:stale-link-down", "G0:online-grace-down", "G0:stale-not-seen", "G0:unknown-never-seen",
    "G0:boot-never-seen-down", "G0:truncated", "G0:truncated-building", "G0:gap-lower-bound", "G0:cover",
    "G1:defined", "G1:exports", "G2:LINK_HEALTH_POLL_MS", "G2:KEEP_FAILS", "G2:C_ONLINE", "G2:C_OFFLINE",
    "G2:C_NUM", "G2:C_MUTED", "G2:C_GREY", "G2:C_ACCENT", "G2:OPACITY_STALE", "G2:TITLE", "G2:UNAUTH",
    "G2:E_OLD_API", "G2:E_BAD", "G2:E_SCHEMA", "G2:E_TIMEOUT", "G2:E_UNREACH", "G2:TOOLTIP", "G2:poll",
    "G3:empty", "G4:errorBeforeData", "G4:unauthCold", "G4:oldApiCold", "G4:nullInput", "G4:hostileError",
    "G4:schema2", "G4:dim", "G5:parseIso:\"2026-10-26T24:00:00+00:00\"",
    "G5:parseIso:\"2026-10-26T23:60:00+00:00\"", "G5:parseIso:\"2026-13-26T23:00:00+00:00\"",
    "G5:parseIso:\"2026-10-26T23:41:00Z\"", "G5:parseIso:\"2026-10-26T23:41:00\"",
    "G5:parseIso:\"2026-10-26T23:41:07.123+01:00\"", "G5:parseIso:\"2026-10-26T99:99Z\"", "G5:parseIso:\"x\"",
    "G5:parseIso:\"\"", "G5:fmtDur:0", "G5:fmtDur:8", "G5:fmtDur:59", "G5:fmtDur:60", "G5:fmtDur:61",
    "G5:fmtDur:3599", "G5:fmtDur:3600", "G5:fmtDur:86399", "G5:fmtDur:86400", "G5:fmtDur:90061",
    "G5:fmtDur:null", "G5:fmtDur:-1", "G5:safeError:e401", "G5:safeError:eBad", "G5:safeError:eHttp",
    "G5:safeError:eHttpOdd", "G5:safeError:eDetail", "G5:safeError:nul", "P0", "P1:indent", "F1", "F2", "F3",
    "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "D3", "SM1", "B9", "K2", "K3", "C1", "C2", "C3",
    "C4", "C5:inflight", "C5:stale", "C6", "H0:harness", "H0:order", "H1:boot", "H7:before", "H2:tick",
    "H1:next", "H2:refresh", "H3:html", "H4", "H3:word", "H6", "H7:dim", "H7:title", "H7:only", "H8:hidden",
    "H8:visible", "H5:stale_reason", "H5:since", "S1:order", "S1:section", "S1:markup", "S2:command",
    "S2:path", "S3:get", "S3:quiet", "S6", "S4:attrs", "S4:classes", "S4:colours", "S4:renderer", "S5:topics",
    "S5:model", "S5b", "S7:version", "S7:ci", "S8:literals", "S8:h2", "S9:remove", "S9:set", "S9:test6",
    "S9:count", "S11:catch",
  ];
  const xF = gF.filter((k) => !EXPECT_FAIL.includes(k));
  const xP = gP.filter((k) => !EXPECT_PASS.includes(k));
  const miss = [...EXPECT_FAIL, ...EXPECT_PASS].filter((k) => !R.has(k));
  console.log(`fail-on-main extraFail=[${xF.join(" ")}] extraPass=[${xP.join(" ")}] missing=[${miss.join(" ")}] runs=${pass + fail}`);
  const okS = !xF.length && !xP.length && !miss.length && EXPECT_FAIL.length + EXPECT_PASS.length === pass + fail;
  console.log(okS ? "fail-on-main OK: sets equal" : "fail-on-main STOP: sets differ");
  process.exit(okS ? 0 : 1);
}
process.exit(fail ? 1 : 0);
