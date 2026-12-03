#!/usr/bin/env node
/**
 * CI: v1.73 Mystique energy integrity card. No deps.
 * Model on the five fixtures, every D.1/D.2 row, the 8-reason set, the unknown-reason
 * guard, the N-5 fine_seen row, the two N-2 rows, no raw-HTML sinks, the lib.rs span
 * anchors (each exactly once, same offsets and hashes as P5chk), and the README web-merge line.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB_MERGE = "2ee61c140701e5ec561b71028bd6e14e3d25563d";
let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) pass++;
  else {
    fail++;
    console.error("FAIL:", msg);
  }
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel));
}
function text(rel) {
  return read(rel).toString("utf8");
}

const src = text("src/integrity-card.js");
ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment/.test(src), "card source has no raw-HTML sink");
ok(!src.includes("192.168.68.109"), "card source has no Pi address");
ok(!/\bfetch\s*\(/.test(src), "card does not call fetch");
ok(src.includes("INTEGRITY_POLL_MS = 30000") && src.includes("KEEP_FAILS = 3"), "30 s chain and KEEP_FAILS 3");

const sandbox = {};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: "integrity-card.js" });
const IC = sandbox.IntegrityCard;
ok(!!IC && typeof IC.buildIntegrityCard === "function" && typeof IC.fromInvoke === "function", "window.IntegrityCard exports the model");
ok(typeof IC.createIntegrityController === "function" && typeof IC.renderIntegrityCard === "function", "controller and renderer exported");

ok(
  JSON.stringify(IC.INTEGRITY_REASONS) === JSON.stringify([
    "token_unset", "timeout", "unreachable", "unauthorized", "not_found", "http_error", "bad_json", "bad_payload",
  ]),
  "closed set of 8 reasons",
);

function cardOf(body) {
  const input = IC.fromInvoke({ code: 200, body: body, reason: null });
  const state = IC.stepIntegrity(IC.createIntegrityState(), input);
  return IC.buildIntegrityCard(state);
}
function lineText(card) {
  return card.lines.map((ln) => ln.text);
}
function cell(card, label) {
  return card.cells.find((c) => c.label === label);
}
function loadFix(name) {
  return JSON.parse(text("scripts/fixtures/integrity-card-bodies/" + name + ".json"));
}

const okBody = loadFix("ok");
const okCard = cardOf(okBody);
ok(okCard.tick === "CLEAN" && okCard.stateKey === "clean" && !okCard.greyed && !okCard.loading, "ok fixture is CLEAN");
ok(okCard.cells.every((c) => c.text === "0" && c.amber === false), "ok cells are green 0");
ok(lineText(okCard).includes("REBASELINE 0"), "ok REBASELINE 0");
ok(lineText(okCard).includes("COARSE HOLD 0 msg / 0 ep"), "ok COARSE HOLD 0");
ok(lineText(okCard).includes("rEa+ FINE seen"), "ok fine seen");
ok(lineText(okCard).some((t) => t === "absorb 3 Wh gap 4 s absorbed 1 m ago"), "ok absorb 1 m ago");
ok(okCard.footer === "since API start . up 1 h . counters reset when the API restarts", "ok footer");
ok(!JSON.stringify(okCard).includes("RAW_SHOULD_NOT_SHOW"), "ok card hides the raw note");
ok(!JSON.stringify(okCard).includes("relay_state_rejects"), "ok card hides relay rejects");

const fresh = cardOf(loadFix("fresh"));
ok(fresh.tick === "CLEAN" && fresh.stateKey === "empty", "fresh is empty CLEAN");
ok(lineText(fresh).includes("rEa+ FINE not seen yet"), "fresh fine not seen");
ok(lineText(fresh).includes("no events since API start (up 42 s)"), "fresh no-events line");
ok(fresh.footer.includes("up 0 m"), "fresh footer minutes");
ok(!lineText(fresh).some((t) => t.startsWith("absorb ")), "fresh has no absorb line");

const ev = cardOf(loadFix("events"));
ok(ev.tick === "EVENTS" && ev.stateKey === "events", "events tick");
ok(cell(ev, "P").text === "2" && cell(ev, "P").amber === true, "events P 2 amber");
ok(cell(ev, "Wh").text === "1" && cell(ev, "Wh").amber === true, "events Wh 1 amber");
ok(cell(ev, "V").text === "0" && cell(ev, "V").amber === false, "events V 0");
ok(lineText(ev).includes("REBASELINE 1 . last decrease -40 Wh (5000 -> 4960 Wh) 2 m ago"), "events rebaseline");
ok(ev.lines.find((ln) => ln.text.startsWith("REBASELINE")).amber === true, "events rebaseline amber");
ok(lineText(ev).includes("COARSE HOLD 3 msg / 1 ep . last 1 m ago"), "events coarse hold");
ok(ev.lines.find((ln) => ln.text.startsWith("COARSE HOLD")).amber === true, "events coarse amber");
ok(lineText(ev).includes("absorb 8 Wh gap 15 s absorbed 30 s ago"), "events absorb");
ok(ev.footer.includes("up 2 h"), "events footer");

const part = cardOf(loadFix("partial"));
ok(part.tick === "PARTIAL" && part.stateKey === "partial" && part.tickColor === IC.C_MUTED, "partial header");
ok(cell(part, "P").text === "0" && cell(part, "A").text === "--" && cell(part, "Hz").text === "--", "partial known and missing cells");
ok(lineText(part).includes("REBASELINE --"), "partial rebaseline missing");
ok(lineText(part).includes("COARSE HOLD -- msg / -- ep"), "partial coarse null");
ok(lineText(part).includes("rEa+ FINE not seen yet"), "partial fine false");
ok(!JSON.stringify(part).includes("alert") && !JSON.stringify(part).includes("<script>"), "partial planted markup is not a row");

const bd = cardOf(loadFix("boundary"));
ok(bd.tick === "EVENTS", "boundary EVENTS");
ok(cell(bd, "P").text === "999999+" && cell(bd, "P").amber === true, "boundary P capped amber");
ok(cell(bd, "V").text === "--" && cell(bd, "A").text === "--", "boundary V and A dashes");
ok(cell(bd, "Hz").text === "0" && cell(bd, "Wh").text === "0", "boundary rest 0");
ok(lineText(bd).includes("REBASELINE 3 . last other +0 Wh (12345 -> 12345 Wh) 1 h ago"), "boundary rebaseline other +0");
ok(lineText(bd).includes("COARSE HOLD 0 msg / 0 ep"), "boundary coarse zeros");
ok(lineText(bd).includes("absorb 12 Wh gap -- s not absorbed --"), "boundary absorb future and null gap");
ok(bd.footer.includes("up 9 d 3 h"), "boundary footer 9 d 3 h");
ok(!JSON.stringify(bd).includes("DOCTYPE") && !JSON.stringify(bd).includes("<html>"), "boundary hides the planted HTML");

function failCard(v) {
  const state = IC.stepIntegrity(IC.createIntegrityState(), IC.fromInvoke(v));
  return IC.buildIntegrityCard(state);
}
function errOf(v) {
  return failCard(v).error;
}

ok(errOf({ code: null, body: null, reason: "token_unset" }) === IC.TOKEN_UNSET, "token_unset text");
ok(errOf({ code: null, body: null, reason: "timeout" }) === IC.E_TIMEOUT, "timeout text");
ok(errOf({ code: null, body: null, reason: "unreachable" }) === IC.E_UNREACH, "unreachable text");
ok(errOf({ code: 401, body: null, reason: "unauthorized" }) === IC.UNAUTH, "401 text");
ok(errOf({ code: 404, body: null, reason: "not_found" }) === IC.E_OLD, "404 text");
ok(errOf({ code: 503, body: null, reason: "http_error" }) === "ingest integrity unavailable (HTTP 503)", "503 text");
ok(errOf({ code: 500, body: null, reason: "http_error" }) === "ingest integrity unavailable (HTTP 500)", "500 text");
ok(errOf({ code: 204, body: null, reason: "http_error" }) === "ingest integrity unavailable (HTTP 204)", "other 2xx is http_error");
ok(errOf({ code: 200, body: null, reason: "bad_json" }) === IC.E_BAD, "bad_json text");
ok(!String(errOf({ code: 200, body: null, reason: "bad_json" })).includes("HTTP"), "bad_json is not HTTP 200");
ok(errOf({ code: 200, body: null, reason: "bad_payload" }) === IC.E_BAD, "bad_payload text");
ok(errOf({ code: 200, body: null, reason: null }) === IC.E_BAD, "N-2 null body at 200 is bad payload");
ok(errOf({ code: 200, body: [], reason: null }) === IC.E_BAD, "JSON array is bad payload");
ok(errOf({ code: 200, body: { uptime_s: "12" }, reason: null }) === IC.E_BAD, "string uptime_s is bad payload");
ok(errOf({ code: 200, body: { boot_t: 1 }, reason: null }) === IC.E_BAD, "missing uptime_s is bad payload");
ok(errOf({ code: 401, body: { detail: "nope" } }) === IC.E_UNKNOWN, "missing reason is the unknown-reason text");
ok(!String(errOf({ code: 401, body: { detail: "nope" } })).includes("nope"), "missing reason hides the body");
ok(IC.buildIntegrityCard(null).error === IC.E_UNREACH, "invoke null is unreachable");
ok(errOf({ code: 500, body: { detail: "secret" }, reason: "nope" }) === IC.E_UNKNOWN, "unknown reason guard");
ok(!String(errOf({ code: 500, body: { detail: "secret" }, reason: "nope" })).includes("secret"), "unknown reason hides the body");
ok(failCard({ code: 503, body: "<html>", reason: "http_error" }).error === "ingest integrity unavailable (HTTP 503)", "http_error ignores the body");

const loading = IC.buildIntegrityCard(IC.createIntegrityState());
ok(loading.loading === true && loading.loadingText === "loading..." && loading.cells.length === 0, "loading has no numbers");

const good = IC.stepIntegrity(IC.createIntegrityState(), IC.fromInvoke({ code: 200, body: okBody, reason: null }));
let kept = good;
for (let i = 1; i <= 3; i++) {
  kept = IC.stepIntegrity(kept, IC.fromInvoke({ code: null, body: null, reason: "timeout" }));
  const view = IC.buildIntegrityCard(kept);
  ok(view.greyed === true && view.tick === "CLEAN" && view.error === IC.E_TIMEOUT, "keep-last-good poll " + i);
}
const dropped = IC.stepIntegrity(kept, IC.fromInvoke({ code: null, body: null, reason: "timeout" }));
const droppedView = IC.buildIntegrityCard(dropped);
ok(droppedView.empty === true && droppedView.tick === "" && droppedView.error === IC.E_TIMEOUT, "fourth failure drops the card");

const fineOdd = cardOf(Object.assign({}, okBody, { fine_seen: "yes", last_absorb: null }));
ok(lineText(fineOdd).includes("rEa+ FINE --"), "N-5 non-boolean fine_seen is a dash");
ok(fineOdd.tick === "CLEAN", "N-5 does not invent EVENTS");

const msgHot = cardOf({
  boot_t: 10, uptime_s: 10,
  nonfinite_rejects: { power_w: 0, voltage_v: 0, current_a: 0, frequency_hz: 0, energy_wh: 0, dht_temperature_c: 0, dht_humidity_pct: 0 },
  rebaseline: { count: 0, last: null },
  coarse_hold: { messages: 2, episodes: 0, last_t: null },
  fine_seen: true,
  last_absorb: null,
});
ok(msgHot.tick === "EVENTS", "messages > 0 is EVENTS");
ok(msgHot.lines.find((ln) => ln.text.startsWith("COARSE HOLD")).amber === false, "coarse row amber follows episodes");

const edgeBoot = 1_000_000;
function agoBody(t) {
  return cardOf({
    boot_t: edgeBoot, uptime_s: 0,
    nonfinite_rejects: { power_w: 0, voltage_v: 0, current_a: 0, frequency_hz: 0, energy_wh: 0, dht_temperature_c: 0, dht_humidity_pct: 0 },
    rebaseline: { count: 0, last: { reason: "jump", delta_wh: 1, from_wh: 1, to_wh: 2, t: t } },
    coarse_hold: { messages: 0, episodes: 0, last_t: null },
    fine_seen: true,
  });
}
ok(lineText(agoBody(edgeBoot + 5)).some((t) => t.endsWith("0 s ago")), "future 5 s is 0 s ago");
ok(lineText(agoBody(edgeBoot)).some((t) => t.endsWith("0 s ago")), "future 0 s is 0 s ago");
ok(lineText(agoBody(edgeBoot + 6)).some((t) => t.endsWith(" --")), "future 6 s is --");
ok(lineText(agoBody(edgeBoot - 1)).some((t) => t.endsWith("1 s ago")), "1 s ago");

ok(IC.fromInvoke({ code: 200, body: okBody, reason: null }).ok === true, "fromInvoke ok");
ok(IC.fromInvoke({ code: 200, reason: "bad_json" }).reason === "bad_json", "fromInvoke keeps bad_json");

// ---- renderer: planted markup stays text; data-greyed is set ----
function fakeEl(tag) {
  return {
    tag: tag, id: "", className: "", text: "", hidden: false, attrs: {}, children: [],
    set textContent(v) { this.text = String(v); this.children = []; },
    get textContent() { return this.text; },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); },
    appendChild(n) { this.children.push(n); n.parent = this; return n; },
    replaceChildren(...nodes) { this.children = nodes; for (const n of nodes) n.parent = this; },
  };
}
function query(node, sel) {
  const all = [];
  (function walk(n) {
    all.push(n);
    for (const c of n.children) walk(c);
  })(node);
  if (sel.startsWith("#")) return all.find((n) => n.id === sel.slice(1)) || null;
  if (sel.startsWith(".")) {
    const cls = sel.slice(1);
    return all.find((n) => (" " + n.className + " ").includes(" " + cls + " ")) || null;
  }
  return null;
}
const doc = { createElement: fakeEl };
const host = fakeEl("section");
host.ownerDocument = doc;
host.querySelector = (sel) => query(host, sel);
const h2 = fakeEl("h2");
h2.id = "mystique-integrity-title";
const tick = fakeEl("span");
tick.className = "ig-tick";
const body = fakeEl("div");
body.className = "ig-body";
host.children = [h2, tick, body];
const planted = "<script>alert(1)</script>";
const drawn = IC.buildIntegrityCard(IC.stepIntegrity(IC.createIntegrityState(), IC.fromInvoke({
  code: 200,
  body: Object.assign({}, loadFix("partial"), { planted: planted }),
  reason: null,
})));
ok(IC.renderIntegrityCard(host, drawn) === true, "renderer draws");
ok(host.attrs["data-greyed"] === "0" && host.attrs["data-state"] === "partial", "data-state and data-greyed");
function texts(node, out) {
  out.push(node.text || "");
  for (const c of node.children) texts(c, out);
  return out;
}
const flat = texts(host, []).join("\n");
ok(flat.includes("PARTIAL") && !flat.includes(planted) && !flat.includes("alert(1)"), "planted markup is not drawn");
ok(IC.renderIntegrityCard(host, drawn) === false, "identical card does not redraw");

// ---- controller: immediate fetch, 30 s, pause while hidden ----
const seen = [];
const docVis = {
  hidden: false,
  addEventListener(ev, fn) { this.fn = fn; this.ev = ev; },
  removeEventListener() { this.fn = null; },
};
let timer = null;
let cleared = 0;
const ctrl = IC.createIntegrityController({
  fetchFn: async () => ({ code: 200, body: okBody, reason: null }),
  onCard: (card) => seen.push(card.tick),
  doc: docVis,
  setTimeoutFn(fn, ms) { timer = { fn, ms }; return 1; },
  clearTimeoutFn() { cleared++; timer = null; },
});
await ctrl.start();
ok(seen.length === 1 && seen[0] === "CLEAN" && timer && timer.ms === 30000, "controller fetches once and schedules 30 s");
ok(docVis.ev === "visibilitychange", "visibility listener");
docVis.hidden = true;
docVis.fn();
ok(timer === null, "hidden clears the timer");
const before = seen.length;
docVis.hidden = false;
docVis.fn();
await new Promise((r) => setTimeout(r, 0));
ok(seen.length === before + 1 && timer && timer.ms === 30000, "visible fetches once");
let calls = 0;
const ctrl2 = IC.createIntegrityController({
  fetchFn: async () => { calls++; if (calls === 1) throw new Error("invoke rejected"); return { code: 200, body: okBody, reason: null }; },
  onCard: (card) => seen.push(card.error),
  doc: null,
  setTimeoutFn(fn, ms) { timer = { fn, ms }; return 7; },
  clearTimeoutFn() { timer = null; },
});
await ctrl2.start();
ok(seen[seen.length - 1] === IC.E_UNREACH, "thrown fetch is unreachable");

// ---- wiring ----
const html = text("src/index.html");
const main = text("src/main.js");
const lib = text("src-tauri/src/lib.rs");
const ci = text(".github/workflows/ci.yml");
ok(/aria-label="Mystique energy integrity"/.test(html), "section aria-label");
ok(html.indexOf("Mystique energy Today") < html.indexOf('aria-label="Mystique energy integrity"'), "section after energy Today");
ok(html.indexOf('src="integrity-card.js"') < html.indexOf('src="main.js"'), "script before main.js");
ok((html.match(/\sstyle="/g) || []).length === 19, "no new style attribute");
ok((main.match(/startIntegrityCard\(\)/g) || []).length === 2, "startIntegrityCard defined and called");
ok(/startLinkHealth\(\);\s*startIntegrityCard\(\);/.test(main), "started after link health");
ok((main.match(/invoke\("fetch_mystique_integrity"\)/g) || []).length === 1, "one invoke site");
const refreshAt = main.indexOf('getElementById("refresh")');
const refreshBody = main.slice(refreshAt, main.indexOf("DOMContentLoaded", refreshAt));
ok(!refreshBody.includes("fetch_mystique_integrity") && !refreshBody.includes("startIntegrityCard"), "not on the Refresh button");
ok((lib.match(/async fn fetch_mystique_integrity\(\)/g) || []).length === 1, "one rust command");
ok(/generate_handler!\[[\s\S]*?fetch_mystique_integrity[\s\S]*?\]/.test(lib), "command registered");
ok(ci.includes("node scripts/check-integrity-card.mjs"), "CI runs this check");
ok(ci.includes("cargo test --locked integrity_tests"), "CI runs integrity_tests");
ok(ci.includes("test result: ok. 133 passed; 0 failed"), "CI expects 133 passed");

const anchors = [
  ["pub struct IngestHealthOk {", -1, 96, "0bfa280c06ef595ba231101c93bd52f3ddaf47704130fc661d3023f2c6698e4b"],
  ["async fn fetch_mystique_ingest() -> Result<serde_json::Value, String> {", -1, 25, "5f5f32e3184d96022b03def98d642c69b65e89e92490920fcb9f773c739ad578"],
  ["/// v0.87: GET /telemetry/mystique/ingest + GET /telemetry/sabretooth/status (existing routes,", 0, 47, "9a5f2f1c50b0b7e2d2c9a3bdea081ff775fa5ec8233ffb05ed0251906968923e"],
];
const libLines = lib.split("\n");
for (const [anchor, offset, count, want] of anchors) {
  const ix = [];
  for (let i = 0; i < libLines.length; i++) if (libLines[i] === anchor) ix.push(i);
  ok(ix.length === 1, "anchor once: " + anchor + " found " + ix.length);
  if (ix.length === 1) {
    const start = ix[0] + offset;
    const chunk = libLines.slice(start, start + count).join("\n") + "\n";
    const hex = crypto.createHash("sha256").update(Buffer.from(chunk, "utf8")).digest("hex");
    ok(hex === want, "span hash " + anchor.slice(0, 24) + " " + hex);
  }
}

const readme = text("README.md");
const prove = text("docs/v173-prove-steps.md");
ok(!readme.includes("V172_WEB_MERGE_HEAD"), "README has no placeholder");
ok(!prove.includes("V172_WEB_MERGE_HEAD"), "prove doc has no placeholder");
const mergeLines = readme.split("\n").filter((ln) => ln.trimEnd() === "- v1.72 web merge: " + WEB_MERGE);
ok(mergeLines.length === 1, "README has exactly one v1.72 web merge line");
ok((readme.match(/- v1\.72 web merge: [0-9a-f]{40}/g) || []).length === 1, "README web merge line is one 40-hex sha");
ok(prove.includes(WEB_MERGE), "prove doc cites the web merge sha");
ok(readme.includes("Version 0.16.0 unchanged (Q-4); the title identifies the build."), "README version line");

const pkg = JSON.parse(text("package.json"));
const conf = JSON.parse(text("src-tauri/tauri.conf.json"));
const cargo = text("src-tauri/Cargo.toml");
ok(pkg.version === "0.16.0" && conf.version === "0.16.0" && /^version = "0.16.0"$/m.test(cargo), "version stays 0.16.0");

console.log("check-integrity-card: " + pass + "/" + (pass + fail));
process.exit(fail ? 1 : 0);
