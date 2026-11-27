/**
 * CI: v1.29 (R1-desktop) read-only Relays card. No deps.
 *  G  shared golden (sha-pinned, generated from magneto-web lib/relays.mjs @ d564dc4) replayed on src/relays.js
 *  C  fake-timer controller: own 10 s chain, paused while hidden, immediate fetch on visible
 *  H  REAL index.html scripts + main.js in scripts/main-harness.mjs: cadence, no 12 s tick / Refresh hook,
 *     16 tiles via createElement/textContent, 0 interactive elements, no innerHTML
 *  S  structure: one Rust command, constant path, GET only, no args; titles v1.32; package 0.15.0
 *  X/B v1.32 panel selector strip (box_mode): real main.js render, box golden from web 29e4bc6, wording, structure
 * Usage: node scripts/check-relays.mjs [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const GOLDEN_SHA = "6d5d765de2829691c899793a0b5b0f8e065a4bd66eb3b84ec48b9618b04a3e0b"; // v1.54: byte-identical with magneto-web 52828935 scripts/fixtures/relays-golden.json
const WEB_SHA = "aafe95ae9145fcbc678e527f1bef816dae16e798c92c85f58a26d6bb00168479"; // web lib/relays.mjs @ 52828935 (v1.54; model unchanged since 29e4bc6)
const BOX_GOLDEN_SHA = "d6c2533deadfb168ef936ba7b3acd2fce43b7ca0e7759817acf280590e738496";
const POSITIVE = new RegExp("\\b" + "confirm" + "ed\\b", "i"); // the word is never shown on this card
const INTERACTIVE = new Set(["BUTTON", "A", "INPUT", "SELECT", "TEXTAREA", "DETAILS", "SUMMARY", "LABEL"]);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const rd = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return ""; } };
const J = (x) => JSON.stringify(x);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// ---- G: golden ----
const gRaw = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/relays-golden.json"));
ok(crypto.createHash("sha256").update(gRaw).digest("hex") === GOLDEN_SHA, "G0 golden sha pinned");
const G = JSON.parse(gRaw);
ok(G.web_sha === WEB_SHA, "G0 golden generated from web lib/relays.mjs @ 52828935");
const relSrc = rd("src/relays.js");
let R = null;
try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(relSrc, c); R = c.window.RelayState || null; } catch { R = null; }
ok(!!R, "G1 src/relays.js defines window.RelayState");
if (R) {
  for (const k of Object.keys(G.constants)) ok(J(R[k]) === J(G.constants[k]), "G2 constant " + k);
  for (const [k, c] of Object.entries(G.cases)) {
    const n = c.inputs.map((x) => (x && x.ok === false ? x : R.normalizeRelays(x)));
    ok(J(n) === J(c.norm), "G3 normalised " + k);
    let s = R.createRelaysState();
    for (const x of n) s = R.stepRelays(s, x);
    ok(J(R.buildRelayCard(s, G.now)) === J(c.card), "G4 card " + k);
  }
  ok(J(G.ages.map(([a]) => [a, R.fmtAge(a)])) === J(G.ages), "G5 ages");
  for (const [i, e] of G.invoke) ok(J(R.fromInvoke(i)) === J(e), "G6 fromInvoke " + J(i).slice(0, 40));
} else fail += 1;

// ---- C: controller on fake timers ----
if (R) {
  let now = 0, tid = 0; const timers = new Map(); let fetches = 0; const cards = [];
  const doc = { hidden: false, l: [], addEventListener(t, f) { this.l.push(f); }, removeEventListener() {} };
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      let nx = null; for (const [id, t] of timers) if (t.at <= end && (!nx || t.at < nx[1].at)) nx = [id, t];
      if (!nx) break; timers.delete(nx[0]); now = nx[1].at; await nx[1].fn(); await flush();
    }
    now = end;
  };
  const ctl = R.createRelaysController({
    doc, fetchFn: async () => { fetches++; return R.fromInvoke({ code: 200, body: G.cases.normal.inputs[0] }); },
    onCard: (c) => cards.push(c), nowFn: () => G.now,
    setTimeoutFn: (fn, ms) => { timers.set(++tid, { fn, at: now + ms }); return tid; }, clearTimeoutFn: (id) => timers.delete(id),
  });
  await ctl.start(); await flush();
  ok(fetches === 1, "C1 one fetch at start");
  await advance(9999); ok(fetches === 1, "C2 nothing before 10 s");
  await advance(1); ok(fetches === 2, "C3 next fetch at exactly 10 s");
  await advance(40000); ok(fetches === 6, "C4 10 s chain (6 fetches by 50 s)");
  doc.hidden = true; for (const f of doc.l) f(); await advance(60000);
  ok(fetches === 6, "C5 paused while hidden");
  doc.hidden = false; for (const f of doc.l) f(); await flush();
  ok(fetches === 7, "C6 immediate fetch when visible again");
  await advance(10000); ok(fetches === 8, "C7 chain resumes");
  ok(cards.length > 0 && J(cards[cards.length - 1]) === J(G.cases.normal.card), "C8 card = golden normal");
  ctl.stop();
} else fail += 1;

// ---- H: real main.js ----
const R1 = JSON.parse(rd("scripts/fixtures/relays-bodies/body-R1.json") || "null");
let h = null;
try {
  h = await loadRealMain(ROOT, {
    invoke: (cmd) => (cmd === "fetch_sabretooth_relays" ? Promise.resolve({ code: 200, body: R1 && { ...R1, box_mode: { mode: "manual", manual: "ON", auto: "OFF", stale: false } }, timeout: false }) : Promise.reject(new Error("offline"))),
  });
} catch { h = null; }
ok(!!h, "H0 harness loads index.html scripts");
if (h) {
  ok(h.scripts.includes("relays.js") && h.scripts.indexOf("relays.js") < h.scripts.indexOf("main.js"), "H1 relays.js loads before main.js");
  const log = h.htmlWrites;
  const host = makeEl("section", log);
  const mk = (tag, cls) => { const e = makeEl(tag, log); e.className = cls; host.appendChild(e); return e; };
  const sum = mk("span", "relay-sum"), ban = mk("p", "relay-banner"), boxEl = mk("div", "box-line"), list = mk("ul", "relay-grid");
  list.hidden = true; boxEl.hidden = true;
  host.querySelector = (sel) => ({ ".relay-sum": sum, ".relay-banner": ban, ".box-line": boxEl, ".relay-grid": list })[sel] || null;
  const orig = h.ctx.document.getElementById;
  h.ctx.document.getElementById = (id) => (id === "relay-state" ? host : orig(id));
  await h.boot();
  ok(h.count("fetch_sabretooth_relays") === 1, "H2 one relay fetch at boot");
  await h.advance(60000);
  const t = h.callTimes("fetch_sabretooth_relays");
  ok(J(t) === J([0, 10000, 20000, 30000, 40000, 50000, 60000]), "H3 own 10 s chain over 60 s (7 calls), got " + J(t));
  ok(!t.some((x) => x % 12000 === 0 && x % 10000 !== 0), "H4 never on the 12 s tick");
  const before = h.count("fetch_sabretooth_relays");
  await h.clickRefresh(); await h.flush();
  ok(h.count("fetch_sabretooth_relays") === before, "H5 Refresh button does not fetch relays");
  ok(list.children.length === 16 && !list.hidden, "H6 16 tiles rendered");
  const all = []; const walk = (e) => { all.push(e); for (const c of e.children || []) walk(c); }; walk(host);
  ok(all.filter((e) => INTERACTIVE.has(e.tagName) || "tabindex" in (e.attrs || {}) || "onclick" in (e.attrs || {})).length === 0, "H7 0 interactive elements");
  ok(log.length === 0, "H8 no innerHTML / insertAdjacentHTML writes");
  const text = all.map((e) => e.textContent + " " + Object.values(e.attrs || {}).join(" ")).join(" ");
  ok(/coil|reported by board/i.test(text) && !POSITIVE.test(text), "H9 rendered text never says the positive word");
  ok(sum.textContent === G.cases.normal.card.summary, "H10 summary from golden");
  // v1.32 X: panel selector strip from the SAME body (real main.js onCard → renderBoxLine)
  const kids = (e) => (e.children || []).map((c) => c.textContent || (c.children || []).map((x) => x.textContent).join("|"));
  ok(!boxEl.hidden && boxEl.attrs["data-box-mode"] === "manual" && !("data-stale" in boxEl.attrs), "X1 strip rendered: manual, fresh");
  ok(J(kids(boxEl)) === J(["Panel selector", "Manual|Auto", "Manual", "panel hand switch \u00b7 overrides everything"]), "X2 strip text = web v1.31 (Panel selector · Manual|Auto · Manual · panel hand switch · overrides everything), got " + J(kids(boxEl)));
  const seg = (boxEl.children || [])[1];
  ok(!!seg && seg.children[0].className === "lit" && (seg.children[1].className || "") === "", "X3 Manual segment lit, Auto not");
  ok(/overrides everything/.test(boxEl.attrs["aria-label"] || "") && /reported by board/.test(boxEl.attrs["aria-label"] || ""), "X4 strip aria-label");
  ok(list.children.every((li) => !/manual|auto/i.test(li.textContent + JSON.stringify(li.attrs) + kids(li).join(" "))), "X5 nothing per relay: no tile mentions manual / auto");
  await h.setHidden(true); const hb = h.count("fetch_sabretooth_relays"); await h.advance(60000);
  ok(h.count("fetch_sabretooth_relays") === hb, "H11 no relay fetch while hidden");
  await h.setHidden(false); ok(h.count("fetch_sabretooth_relays") === hb + 1, "H12 fetch on visible");
} else fail += 1;

// ---- S: structure ----
const html = rd("src/index.html"), main = rd("src/main.js"), lib = rd("src-tauri/src/lib.rs"), conf = rd("src-tauri/tauri.conf.json");
const sec = (html.match(/<section id="relay-state"[\s\S]*?<\/section>/) || [""])[0];
ok(!!sec && !/<(button|a|input|select|textarea|details|summary|label)\b|onclick|tabindex|href=/i.test(sec), "S1 card markup has 0 interactive elements");
ok(sec.includes("Reported by board · coil not verified") && !POSITIVE.test(sec), "S2 honest line");
for (const [n, s] of [["relays.js", relSrc], ["index.html", html], ["main.js", main], ["lib.rs", lib]]) ok(!POSITIVE.test(s), "S3 the positive word never appears in " + n);
ok(!!relSrc && !/innerHTML|insertAdjacentHTML|outerHTML/.test(stripComments(relSrc)), "S4 relays.js: no innerHTML");
const st = (main.match(/function startRelayState\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!st && /invoke\("fetch_sabretooth_relays"\)/.test(st) && !/setInterval|AUTO_REFRESH_MS|refresh/i.test(st), "S5 startRelayState: own controller, no tick / Refresh");
ok((main.match(/startRelayState\(\)/g) || []).length === 2, "S6 started once (DOMContentLoaded only)");
ok((lib.match(/async fn fetch_sabretooth_relays\(\)/g) || []).length === 1 && /generate_handler!\[[\s\S]*?fetch_sabretooth_relays[\s\S]*?\]/.test(lib), "S7 one registered command, no args");
ok(lib.includes('const RELAYS_PATH: &str = "/telemetry/sabretooth/relays";'), "S8 constant path");
const fn = (lib.match(/async fn fetch_sabretooth_relays\(\)[\s\S]*?\n}/) || [""])[0];
ok(!!fn && /\.get\(format!\("\{\}\{RELAYS_PATH\}"/.test(fn) && !/\.(post|put|delete|patch|request)\(/.test(fn), "S9 GET only on RELAYS_PATH");
ok(html.includes("<title>Magneto — v0.16.0</title>") && html.includes("<h1>Magneto — v0.16.0</h1>") && conf.includes('"title": "Magneto — v0.16.0"'), "S10 titles v1.52");
// ---- v1.32 B: box golden (generated from web lib/relays.mjs @ 29e4bc6) replayed on src/relays.js ----
const bRaw = (() => { try { return fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/relays-box-golden.json")); } catch { return Buffer.from("{}"); } })();
ok(crypto.createHash("sha256").update(bRaw).digest("hex") === BOX_GOLDEN_SHA, "B0 box golden sha pinned");
const BG = JSON.parse(bRaw);
ok(BG.web_sha === WEB_SHA, "B0 box golden from web lib @ 52828935");
const hasBox = !!R && typeof R.normalizeBoxMode === "function" && typeof R.buildBoxLine === "function" && typeof R.renderBoxLine === "function";
ok(hasBox, "B1 RelayState exports normalizeBoxMode / buildBoxLine / renderBoxLine");
for (const [k, c] of Object.entries(BG.cases || {})) {
  let s = hasBox ? R.createRelaysState() : null;
  if (hasBox) for (const x of c.inputs) s = R.stepRelays(s, x && x.ok === false ? x : R.normalizeRelays(x));
  ok(hasBox && J(R.buildBoxLine(s)) === J(c.line) && J(s.data ? (s.data.box ?? "absent") : null) === J(c.box), "B2 box case " + k);
}
ok(hasBox && J({ BOX_TITLE: R.BOX_TITLE, BOX_TOOLTIP: R.BOX_TOOLTIP }) === J(BG.constants), "B3 box constants = web");
const BAD = /\bconfirm|\bgat(e|es|ed|ing)\b|\benabl|\bblock/i;
ok(hasBox && !BAD.test(R.BOX_TOOLTIP + JSON.stringify(BG.cases)) && /no per-relay switches/.test(R.BOX_TOOLTIP), "B4 wording: no confirm / gate / enable / block; no per-relay switches");
const strip = (html.match(/<div class="box-line"[^>]*><\/div>/) || [""])[0];
ok(/data-box-line="1"/.test(strip) && sec.indexOf(strip) > 0 && sec.indexOf(strip) < sec.indexOf('class="relay-grid"'), "B5 strip host inside the card, before the tiles, empty (filled by createElement)");
ok(/RS\.renderBoxLine\(host\.querySelector\("\.box-line"\), RS\.buildBoxLine\(state\)\)/.test(st) && (main.match(/invoke\("fetch_sabretooth_relays"\)/g) || []).length === 1, "B6 strip from the same invoke (0 extra requests)");
const rb = (relSrc.match(/function renderBoxLine[\s\S]*?\n  }\n/) || [""])[0];
ok(rb.length > 0 && /createElement|el\(/.test(rb) && !/innerHTML|insertAdjacentHTML|outerHTML|addEventListener|tabIndex|tabindex/.test(rb), "B7 renderBoxLine: createElement / textContent only, no listeners");
ok(JSON.parse(rd("package.json") || "{}").version === "0.16.0", "S11 package 0.16.0");

console.log(`check-relays: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
