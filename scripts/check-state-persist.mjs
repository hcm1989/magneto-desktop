#!/usr/bin/env node
/**
 * CI: v1.82 desktop state-saving card (mirror of web v1.81, magneto-web d7161d93).
 * No deps, no token, loopback only. Rows DSP1-DSP14. --base is fail-on-main: it loads
 * e7d1fc8f and expects every DSP row to FAIL, then prints BASE-FAIL OK.
 * STATE_PERSIST_BASE and STATE_PERSIST_NO_FETCH are read only inside --base.
 * The golden's clock strings are UTC. If this process is not on UTC it re-execs with TZ=UTC.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeEl } from "./main-harness.mjs";

if (new Date().getTimezoneOffset() !== 0 && process.env.STATE_PERSIST_TZ_RESPAWN !== "1") {
  const again = spawnSync(process.execPath, process.argv.slice(1), {
    cwd: process.cwd(),
    stdio: "inherit",
    env: { ...process.env, TZ: "UTC", STATE_PERSIST_TZ_RESPAWN: "1" },
  });
  process.exit(again.status === null ? 1 : again.status);
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(path.join(HERE, ".."));
const BASE = process.argv.includes("--base");
const BASE_COMMIT = "e7d1fc8ff50b5778155449a75eba39a8a64bb8ed";
const WEB_SHA = "d0a138e38a5c95edc3224348364bb08ba9cc61e86e768492bd46a158a6bbf3bc";
const GOLDEN_SHA = "2188c3adc4be50fdf01443a2ed363d6bc6934d739a8e8bae546dd539ab7cbcbf";
const GIT = ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.fsmonitor=false", "--no-optional-locks"];
const KEYS = ["enabled", "interval_s", "writes_ok", "writes_failed", "skipped_unchanged", "bytes_last", "bytes_total", "last_write_t", "last_write_age_s", "last_error", "last_error_t"];
const SEP = " \u00b7 ";
const ROWS = ["DSP1", "DSP2", "DSP3", "DSP4", "DSP5", "DSP6", "DSP7", "DSP8", "DSP9", "DSP10", "DSP11", "DSP12", "DSP13", "DSP14"];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const J = (x) => JSON.stringify(x);
const rdB = (p) => { try { return fs.readFileSync(path.join(ROOT, p)); } catch { return null; } };
const rd = (p) => { const b = rdB(p); return b === null ? null : b.toString("utf8"); };

function git(args) {
  return spawnSync("git", [...GIT, ...args], { cwd: ROOT, shell: false, encoding: "buffer", maxBuffer: 32 << 20 });
}
function baseStop(why) { console.log("BASE-LOAD STOP " + why); process.exit(1); }
function loadModel(src) {
  if (!src) return null;
  try {
    const c = { console };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(src, c, { filename: "state-persist.js" });
    return c.window.StatePersist || null;
  } catch (e) {
    if (process.env.STATE_PERSIST_DEBUG) console.log(String(e && e.stack || e));
    return null;
  }
}
function cardOf(state, mono, SP) {
  return SP.buildStatePersistCard(state, mono);
}
function sameCard(got, want) {
  if (!got || !want) return false;
  if (got.stateKey !== want.stateKey || got.pill !== want.pill || got.message !== want.message) return false;
  if (got.footer !== want.footer || got.aria !== want.aria) return false;
  const texts = (got.lines || []).map((l) => l.text);
  return J(texts) === J(want.lines);
}

function dsp1(SP) {
  const body = { enabled: true };
  const cases = [
    [{ code: null, body: null, reason: "token_unset" }, { ok: false, code: 0, kind: "token_unset" }],
    [{ code: null, body: null, reason: "timeout" }, { ok: false, code: 0, error: SP.E_TIMEOUT }],
    [{ code: null, body: null, reason: "unreachable" }, { ok: false, code: 0, error: SP.E_UNREACH }],
    [{ code: 401, body: null, reason: "unauthorized" }, { ok: false, code: 401 }],
    [{ code: 500, body: null, reason: "unauthorized" }, { ok: false, code: 401 }],
    [{ code: 404, body: null, reason: "not_found" }, { ok: false, code: 404, error: SP.E_OLD_API }],
    [{ code: 503, body: null, reason: "http_error" }, { ok: false, code: 503, error: "state saving unavailable (HTTP 503)" }],
    [{ code: 500, body: null, reason: "http_error" }, { ok: false, code: 500, error: "state saving unavailable (HTTP 500)" }],
    [{ code: 200, body: null, reason: "bad_json" }, { ok: false, code: 200, error: SP.E_BAD }],
    [{ code: 200, body: null, reason: "bad_payload" }, { ok: false, code: 200, error: SP.E_BAD }],
    [{ code: 200, body, reason: null }, { ok: true, body }],
    [{ code: 200, body }, null],
    [{ code: 200, body, reason: undefined }, null],
    [{ code: 200, body, reason: false }, null],
    [{ code: 200, body, reason: "" }, null],
    [null, null],
    [[], null],
    ["x", null],
    [{ code: 200, body: null, reason: null }, null],
    [{ code: 200, body: [], reason: null }, null],
    [{ code: 200, reason: null }, null],
    [{ code: 500, body: null, reason: null }, null],
    [{ code: 200, body, reason: "nope" }, null],
  ];
  return cases.every(([input, want]) => J(SP.fromInvoke(input)) === J(want));
}

function dsp2(SP, fx) {
  const base = fx && fx.ok;
  if (!base || !SP.normalizeStatePersist(base).ok) return false;
  const bad = (body) => {
    const n = SP.normalizeStatePersist(body);
    return n.ok === false && n.code === 200 && n.error === SP.E_BAD;
  };
  for (const key of KEYS) {
    const copy = JSON.parse(JSON.stringify(base));
    delete copy[key];
    if (!bad(copy)) return false;
  }
  const wrong = {
    enabled: [1, "true", null],
    interval_s: [0, -1, "60", Number.NaN, Infinity],
    writes_ok: [-1, 1.5, "1", null],
    writes_failed: [-1, 1.5, "1", null],
    skipped_unchanged: [-1, 1.5, "1", null],
    bytes_total: [-1, 1.5, "1", null],
    bytes_last: [-1, 1.5, "1", true],
    last_write_t: [0, -1, "1", true],
    last_write_age_s: [-1, "1", true],
    last_error: [false, 1, []],
    last_error_t: [0, -1, "1", true],
  };
  for (const key of Object.keys(wrong)) {
    for (const value of wrong[key]) {
      const copy = JSON.parse(JSON.stringify(base));
      copy[key] = value;
      if (!bad(copy)) return false;
    }
  }
  const i1a = JSON.parse(JSON.stringify(base));
  i1a.last_error = null;
  i1a.last_error_t = 10;
  const i1b = JSON.parse(JSON.stringify(base));
  i1b.last_error = "os";
  i1b.last_error_t = null;
  return bad(i1a) && bad(i1b) && SP.normalizeStatePersist(base).ok === true;
}

/** Rust-shaped bodies (class name already mapped) through fromInvoke, step, and the card. */
function rustShaped(SP, fx) {
  const perm = JSON.parse(JSON.stringify(fx.failed));
  perm.last_error = "permission";
  const other = JSON.parse(JSON.stringify(fx.hostile));
  other.last_error = "other";
  delete other.path;
  const card = (body) => {
    const state = SP.stepStatePersist(null, SP.fromInvoke({ code: 200, body, reason: null }));
    return SP.buildStatePersistCard(state, 0);
  };
  const permLines = card(perm).lines.map((l) => l.text);
  const otherLines = card(other).lines.map((l) => l.text);
  const permText = permLines.join("\n");
  const otherText = otherLines.join("\n");
  return permLines.includes("Last error: permission denied") &&
    !permText.includes("other error") && !permText.includes("PermissionError") &&
    otherLines.includes("Last error: other error") &&
    !otherText.includes("permission denied") && !otherText.includes("/") &&
    !otherText.includes("Errno") && !otherText.includes("state.json") && !otherText.includes("path");
}

function dsp3(SP, golden, goldenBytes) {
  if (!SP || !golden || sha(goldenBytes) !== GOLDEN_SHA) return false;
  if (golden.web_sha256 !== WEB_SHA || golden.web_commit !== "d7161d9320f8cd946e011d21e35061a39a542e44") return false;
  if (!Array.isArray(golden.cases) || golden.cases.length < 11) return false;
  for (const c of golden.cases) {
    let state = null;
    for (const step of c.steps) {
      state = SP.stepStatePersist(state, step.input, step.now);
      const card = cardOf(state, step.nowMono, SP);
      if (!sameCard(card, step.card)) return false;
    }
  }
  return true;
}

function dsp4(SP, fx) {
  let s = SP.stepStatePersist(null, SP.fromInvoke({ code: 200, body: fx.ok, reason: null }));
  s = SP.stepStatePersist(s, SP.fromInvoke({ code: 401, body: { detail: "Invalid token" }, reason: "unauthorized" }));
  const card = cardOf(s, 0, SP);
  return s.data === null && s.code === 401 && card.stateKey === "unauth" && card.greyed === false &&
    card.message === SP.UNAUTH && card.lines.length === 0 && card.footer === null && card.pill === null &&
    !card.aria.includes("last good");
}

function dsp5(SP, fx) {
  let s = SP.stepStatePersist(null, SP.fromInvoke({ code: 200, body: fx.ok, reason: null }));
  s = SP.stepStatePersist(s, SP.fromInvoke({ code: null, body: null, reason: "token_unset" }));
  const card = cardOf(s, 0, SP);
  const fresh = SP.stepStatePersist(null, SP.fromInvoke({ code: null, body: null, reason: "token_unset" }));
  return s.data === null && s.fails === SP.KEEP_FAILS + 1 && s.error === SP.TOKEN_UNSET &&
    card.stateKey === "error" && card.greyed === false && card.message === SP.TOKEN_UNSET && card.lines.length === 0 &&
    fresh.data === null && fresh.fails === SP.KEEP_FAILS + 1 && cardOf(fresh, 0, SP).aria === SP.TITLE + ": " + SP.TOKEN_UNSET;
}

function keepFooter(SP, fx, rust, err) {
  const wall0 = Date.UTC(2026, 10, 30, 12, 0, 0);
  let s = SP.stepStatePersist(null, SP.fromInvoke({ code: 200, body: fx.ok, reason: null }), { mono: 0, wall: wall0 });
  const cards = [];
  for (let i = 1; i <= 4; i++) {
    s = SP.stepStatePersist(s, SP.fromInvoke(rust), { mono: i * 30000, wall: wall0 + i * 30000 });
    cards.push(cardOf(s, i * 30000, SP));
  }
  const kept = cards.slice(0, 3).every((c, i) => c.stateKey === "kept" && c.greyed === true && c.lines.length === 8 &&
    c.footer === err + SEP + "last good 12:00:00" + SEP + ((i + 1) * 30) + " s ago");
  const dropped = cards[3].stateKey === "error" && cards[3].greyed === false && cards[3].lines.length === 0 &&
    cards[3].message === err && cards[3].footer === null && cards[3].aria.includes("last good 12:00:00");
  return kept && dropped;
}

function clock() {
  let now = 0;
  const timers = [];
  let n = 1;
  return {
    now() { return now; },
    setTimeoutFn(fn, ms) { const id = n++; timers.push({ id, fn, at: now + ms, on: true }); return id; },
    clearTimeoutFn(id) { const t = timers.find((x) => x.id === id); if (t) t.on = false; },
    nowFn() { return { mono: now, wall: Date.UTC(2026, 10, 30, 12, 0, 0) + now }; },
    pending() { return timers.filter((t) => t.on).length; },
    elapse(ms) { now += ms; },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        const due = timers.filter((t) => t.on && t.at <= target).sort((a, b) => a.at - b.at);
        if (!due.length) break;
        due[0].on = false;
        now = due[0].at;
        await due[0].fn();
      }
      if (now < target) now = target;
    },
  };
}

async function scenario(SP, fx, kind) {
  const ck = clock();
  let phase = "good";
  const seen = [];
  const ctrl = SP.createStatePersistController({
    doc: { hidden: false, addEventListener() {}, removeEventListener() {} },
    setTimeoutFn: ck.setTimeoutFn,
    clearTimeoutFn: ck.clearTimeoutFn,
    nowFn: () => ck.nowFn(),
    fetchFn: async () => {
      if (phase === "good") return { ok: true, body: fx.ok };
      if (kind === "timeout") ck.elapse(5000);
      const reason = kind === "timeout" ? "timeout" : "unreachable";
      return SP.fromInvoke({ code: null, body: null, reason });
    },
    onCard: (card) => seen.push({ t: ck.now(), card }),
  });
  await ctrl.start();
  phase = "fail";
  for (let i = 0; i < 4; i++) await ck.advance(30000);
  return seen;
}

async function dsp6(SP, fx) {
  const rusts = [
    [{ code: null, body: null, reason: "timeout" }, SP.E_TIMEOUT],
    [{ code: null, body: null, reason: "unreachable" }, SP.E_UNREACH],
    [{ code: 502, body: null, reason: "http_error" }, "state saving unavailable (HTTP 502)"],
    [{ code: 503, body: null, reason: "http_error" }, "state saving unavailable (HTTP 503)"],
    [{ code: 504, body: null, reason: "http_error" }, "state saving unavailable (HTTP 504)"],
  ];
  if (!rusts.every(([rust, err]) => keepFooter(SP, fx, rust, err))) return false;
  const refused = await scenario(SP, fx, "refused");
  const slow = await scenario(SP, fx, "timeout");
  const refusedOk = refused.length === 5 &&
    [30000, 60000, 90000].every((t, i) => refused[i + 1].t === t && refused[i + 1].card.stateKey === "kept" && refused[i + 1].card.greyed === true && refused[i + 1].card.lines.length === 8 &&
      refused[i + 1].card.footer.startsWith(SP.E_UNREACH + SEP + "last good 12:00:00" + SEP + (t / 1000) + " s ago")) &&
    refused[4].t === 120000 && refused[4].card.stateKey === "error" && refused[4].card.greyed === false && refused[4].card.lines.length === 0 &&
    refused[4].card.message === SP.E_UNREACH;
  const slowOk = slow.length === 5 &&
    [35000, 70000, 105000].every((t, i) => slow[i + 1].t === t && slow[i + 1].card.stateKey === "kept" &&
      slow[i + 1].card.footer.startsWith(SP.E_TIMEOUT + SEP + "last good 12:00:00" + SEP + (t / 1000) + " s ago")) &&
    slow[4].t === 140000 && slow[4].card.stateKey === "error" && slow[4].card.greyed === false && slow[4].card.message === SP.E_TIMEOUT;
  return refusedOk && slowOk;
}

function dsp7(SP, fx) {
  const bad = [
    { code: 200, body: null, reason: "bad_payload" },
    { code: 200, body: "{", reason: "bad_json" },
    { code: 404, body: null, reason: "not_found" },
    { code: 500, body: null, reason: "http_error" },
  ];
  return bad.every((rust) => {
    let s = SP.stepStatePersist(null, SP.fromInvoke({ code: 200, body: fx.ok, reason: null }));
    s = SP.stepStatePersist(s, SP.fromInvoke(rust));
    const card = cardOf(s, 0, SP);
    return s.data === null && s.fails === SP.KEEP_FAILS + 1 && card.stateKey === "error" && card.greyed === false && card.lines.length === 0;
  });
}

async function dsp8(SP, fx) {
  const ck = clock();
  const doc = {
    hidden: false,
    ls: {},
    addEventListener(t, f) { (this.ls[t] ||= []).push(f); },
    removeEventListener(t, f) { this.ls[t] = (this.ls[t] || []).filter((x) => x !== f); },
    async fire(t) { for (const f of this.ls[t] || []) await f(); },
  };
  let fetches = 0;
  const ctrl = SP.createStatePersistController({
    doc,
    setTimeoutFn: ck.setTimeoutFn,
    clearTimeoutFn: ck.clearTimeoutFn,
    nowFn: () => ck.nowFn(),
    fetchFn: async () => { fetches += 1; return { ok: true, body: fx.ok }; },
    onCard() {},
  });
  await ctrl.start();
  if (fetches !== 1 || ck.pending() !== 1) return false;
  await ck.advance(29999);
  if (fetches !== 1) return false;
  await ck.advance(1);
  if (fetches !== 2) return false;
  doc.hidden = true;
  await doc.fire("visibilitychange");
  if (ck.pending() !== 0) return false;
  const held = fetches;
  await ck.advance(60000);
  if (fetches !== held) return false;
  doc.hidden = false;
  await doc.fire("visibilitychange");
  if (fetches !== held + 1) return false;
  ctrl.stop();

  let n = 0;
  const releases = [];
  const seen = [];
  const doc2 = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const ctrl2 = SP.createStatePersistController({
    doc: doc2,
    setTimeoutFn(fn, ms) { return setTimeout(fn, ms); },
    clearTimeoutFn(id) { clearTimeout(id); },
    nowFn: () => ({ mono: 0, wall: 0 }),
    fetchFn() {
      n += 1;
      return new Promise((resolve) => { releases.push(resolve); });
    },
    onCard(card) { seen.push(card.stateKey); },
  });
  const started = ctrl2.start();
  await new Promise((r) => setImmediate(r));
  if (n !== 1) return false;
  releases.push = releases.push.bind(releases);
  const second = ctrl2.start();
  await new Promise((r) => setImmediate(r));
  if (n !== 2 || releases.length < 2) return false;
  releases[0]({ ok: true, body: fx.disabled });
  await new Promise((r) => setImmediate(r));
  releases[1]({ ok: true, body: fx.ok });
  await started;
  await second;
  ctrl2.stop();
  return seen.length === 1 && seen[0] === "ok";
}

function walk(el, all = []) {
  all.push(el);
  for (const c of el.children || []) walk(c, all);
  return all;
}
function dsp9(SP, fx) {
  const log = [];
  const doc = { createElement: (tag) => makeEl(tag, log) };
  const host = makeEl("section", log);
  host.ownerDocument = doc;
  const h2 = makeEl("h2", log);
  const pill = makeEl("span", log);
  const body = makeEl("div", log);
  host.querySelector = (sel) => ({ "#state-persist-title": h2, ".sp-pill": pill, ".sp-body": body })[sel] || null;
  const draw = (input) => {
    log.length = 0;
    const state = SP.stepStatePersist(null, input);
    const card = cardOf(state, 0, SP);
    SP.renderStatePersistCard(host, card);
    return card;
  };
  const okCard = draw(SP.fromInvoke({ code: 200, body: fx.ok, reason: null }));
  const okTone = host.attrs["data-tone"];
  const okState = host.attrs["data-state"];
  const okGrey = host.attrs["data-greyed"];
  const hostile = draw({ ok: true, body: fx.hostile });
  const text = walk(body).map((e) => String(e.textContent || "")).join("\n");
  const attrs = walk(host).flatMap((e) => Object.values(e.attrs || {}));
  const blob = text + "\n" + attrs.join("\n");
  const needles = ["/", "Errno", "state.json", "path"];
  return okState === "ok" && okGrey === "0" && okTone === okCard.tone && okCard.tone === "green" &&
    hostile.stateKey === "ok" && host.attrs["data-state"] === "ok" && host.attrs["data-greyed"] === "0" && host.attrs["data-tone"] === "amber" &&
    needles.every((n) => !blob.includes(n)) && log.length === 0 &&
    !/innerHTML|insertAdjacentHTML|outerHTML/.test(rd("src/state-persist.js") || "");
}

function dsp10(html, main) {
  if (!html || !main) return false;
  const a = html.indexOf('aria-label="Health"');
  const b = html.indexOf('aria-label="Mystique"');
  if (a < 0 || b < a) return false;
  const health = html.slice(a, b);
  const grid = health.indexOf('class="mg-grid"');
  const leaves = health.indexOf('id="leaves-age"');
  const sp = health.indexOf('id="state-persist"');
  const placed = grid >= 0 && leaves > grid && sp > leaves && health.includes('data-state-persist="1"') && health.includes('aria-labelledby="state-persist-title"');
  const script = /<script src="days\.js"><\/script>\s*<script src="state-persist\.js"><\/script>/.test(html);
  const call = /startDhtStats\(\);\s*startStatePersist\(\);/.test(main);
  const refreshAt = main.indexOf('getElementById("refresh")');
  const refreshBody = refreshAt >= 0 ? main.slice(refreshAt, main.indexOf("DOMContentLoaded", refreshAt)) : main;
  const offTick = !refreshBody.includes("startStatePersist") && !refreshBody.includes("fetch_state_persist") && !refreshBody.includes("StatePersist");
  return placed && script && call && offTick;
}

function dsp11(lib) {
  if (!lib) return false;
  if ((lib.match(/const STATE_PERSIST_PATH: &str = "\/state\/persist";/g) || []).length !== 1) return false;
  if ((lib.match(/async fn fetch_state_persist\(\)/g) || []).length !== 1) return false;
  const handlerStart = lib.indexOf("generate_handler!");
  const handlerEnd = lib.indexOf(".run(tauri::generate_context!", handlerStart);
  const handler = handlerStart >= 0 && handlerEnd > handlerStart ? lib.slice(handlerStart, handlerEnd) : "";
  if ((handler.match(/fetch_state_persist/g) || []).length !== 1) return false;
  const fnStart = lib.indexOf("async fn fetch_state_persist()");
  const fnEnd = lib.indexOf("#[cfg_attr(mobile", fnStart);
  const fn = fnStart >= 0 && fnEnd > fnStart ? lib.slice(fnStart, fnEnd) : "";
  const send = fn.indexOf("StatePersistOutcome::Send { timeout: e.is_timeout() }");
  const body = fn.indexOf("StatePersistOutcome::BodyRead { timeout: e.is_timeout() }");
  return send >= 0 && body > send && !fn.includes("is_decode");
}

function req(url, timeoutMs, token) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    let headerMs = null;
    const reqst = http.request(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + token, Connection: "close" },
      agent: new http.Agent({ keepAlive: false }),
    }, (res) => {
      headerMs = Date.now() - t0;
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headerMs, totalMs: Date.now() - t0, body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    const killer = setTimeout(() => {
      const err = new Error("timeout");
      err.elapsed = Date.now() - t0;
      err.headerMs = headerMs;
      reqst.destroy(err);
    }, timeoutMs);
    reqst.on("error", (e) => { clearTimeout(killer); e.headerMs = headerMs; e.elapsed = Date.now() - t0; reject(e); });
    reqst.on("close", () => clearTimeout(killer));
    reqst.end();
  });
}

async function dsp12(fake) {
  if (!fake || typeof fake.listen !== "function" || typeof fake.bodyFor !== "function") return false;
  const lines = [];
  const orig = console.log;
  console.log = (...a) => {
    const s = a.join(" ");
    if (s.startsWith("mode=")) lines.push(s);
    else orig(...a);
  };
  const servers = [];
  try {
    let threw = false;
    try { await fake.listen("ok", 0, "10.0.0.1"); } catch (e) { threw = !!(e && (e.code === "BAD_HOST" || /loopback/.test(String(e.message)))); }
    if (!threw) return false;
    const slow = await fake.listen("slow", 0);
    const stall = await fake.listen("stall", 0);
    const auth = await fake.listen("ok", 0);
    servers.push(slow, stall, auth);
    const url = (s) => "http://127.0.0.1:" + s.address().port + "/state/persist";
    const bad = await req(url(auth), 2000, "not-the-dummy");
    if (bad.status !== 401) return false;
    const [slow10, stall10] = await Promise.all([req(url(slow), 10000, fake.DUMMY), req(url(stall), 10000, fake.DUMMY)]);
    await new Promise((r) => setTimeout(r, 200));
    const keysOf = (body) => Object.keys(JSON.parse(body)).sort().join(",");
    const want = KEYS.slice().sort().join(",");
    if (slow10.status !== 200 || slow10.totalMs < 5500 || keysOf(slow10.body) !== want) return false;
    if (stall10.status !== 200 || stall10.headerMs >= 1000 || stall10.totalMs < 5500 || keysOf(stall10.body) !== want) return false;
    if (!lines.some((l) => l.includes("mode=slow") && l.includes("client_closed=no"))) return false;
    if (!lines.some((l) => l.includes("mode=stall") && l.includes("client_closed=no"))) return false;
    lines.length = 0;
    const slow5 = await req(url(slow), 5000, fake.DUMMY).then(() => false, (e) => e && e.message === "timeout");
    const stall5 = await req(url(stall), 5000, fake.DUMMY).then(
      (r) => r.headerMs < 1000 && false,
      (e) => e && e.message === "timeout"
    );
    const stallHeaders = await new Promise((resolve) => {
      const t0 = Date.now();
      const rq = http.request(url(stall), { method: "GET", headers: { Authorization: "Bearer " + fake.DUMMY, Connection: "close" }, agent: new http.Agent({ keepAlive: false }) }, (res) => {
        resolve(Date.now() - t0 < 1000 && res.statusCode === 200);
        res.resume();
        rq.destroy();
      });
      rq.on("error", () => resolve(false));
      rq.end();
    });
    await new Promise((r) => setTimeout(r, 1500));
    const yes = (mode) => lines.some((l) => l.includes("mode=" + mode) && l.includes("client_closed=yes"));
    return slow5 === true && stall5 === true && stallHeaders === true && yes("slow") && yes("stall");
  } finally {
    console.log = orig;
    for (const s of servers) { try { s.close(); } catch { /* already closed */ } }
  }
}

const NO_BODY_MODES = ["401", "404", "500", "503", "badjson"];
function dsp13(fake) {
  if (!fake || !Array.isArray(fake.MODES) || typeof fake.bodyFor !== "function") return false;
  const bodyModes = fake.MODES.filter((m) => !NO_BODY_MODES.includes(m));
  if (!bodyModes.includes("slow") || !bodyModes.includes("stall")) return false;
  if (bodyModes.length !== fake.MODES.length - NO_BODY_MODES.length) return false;
  const hasBody = (m) => {
    const b = fake.bodyFor(m);
    return !!b && typeof b === "object" && !Array.isArray(b);
  };
  return bodyModes.every(hasBody) && NO_BODY_MODES.every((m) => fake.bodyFor(m) == null) && fake.MODES.length === 15;
}

const DUMMY = "dummy-v182-not-a-token";
function dsp14(entries, spText) {
  if (spText == null) return false;
  if (spText.includes("192.168.")) return false;
  if (spText.includes(DUMMY)) return false;
  if (!entries) return false;
  for (const [name, text] of entries) {
    if (!text.includes(DUMMY)) continue;
    if (name.startsWith("scripts/") || name.startsWith("docs/")) continue;
    return false;
  }
  return true;
}

function entriesFromTree(rev) {
  const listed = git(["ls-tree", "-r", "--name-only", "-z", rev]);
  if (listed.status !== 0) return null;
  const names = listed.stdout.toString("utf8").split("\0").filter(Boolean);
  const out = [];
  for (const name of names) {
    const shown = git(["show", rev + ":" + name]);
    if (shown.status !== 0) continue;
    out.push([name, shown.stdout.toString("utf8")]);
  }
  return out;
}
function entriesFromHead() {
  const listed = git(["ls-files", "-z"]);
  if (listed.status !== 0) return null;
  const names = listed.stdout.toString("utf8").split("\0").filter(Boolean);
  const out = [];
  for (const name of names) {
    const buf = rdB(name);
    if (buf) out.push([name, buf.toString("utf8")]);
  }
  return out;
}

async function rowsOf(ctx) {
  const R = new Map(ROWS.map((id) => [id, false]));
  const SP = ctx.model;
  const fx = ctx.fx;
  const set = async (id, fn) => {
    let v = false;
    try { v = (await fn()) === true; } catch (e) {
      if (process.env.STATE_PERSIST_DEBUG) console.log(id + " " + (e && e.stack || e));
      v = false;
    }
    R.set(id, v);
  };
  await set("DSP1", async () => !!SP && dsp1(SP));
  await set("DSP2", async () => !!SP && !!fx && dsp2(SP, fx));
  await set("DSP3", async () => !!SP && !!fx && dsp3(SP, ctx.golden, ctx.goldenBytes) && rustShaped(SP, fx));
  await set("DSP4", async () => !!SP && !!fx && dsp4(SP, fx));
  await set("DSP5", async () => !!SP && !!fx && dsp5(SP, fx));
  await set("DSP6", async () => !!SP && !!fx && await dsp6(SP, fx));
  await set("DSP7", async () => !!SP && !!fx && dsp7(SP, fx));
  await set("DSP8", async () => !!SP && !!fx && await dsp8(SP, fx));
  await set("DSP9", async () => !!SP && !!fx && dsp9(SP, fx));
  await set("DSP10", async () => dsp10(ctx.html, ctx.main));
  await set("DSP11", async () => dsp11(ctx.lib));
  await set("DSP12", async () => ctx.runNet && await dsp12(ctx.fake));
  await set("DSP13", async () => ctx.runNet && dsp13(ctx.fake));
  await set("DSP14", async () => dsp14(ctx.entries, ctx.spText));
  return R;
}

function loadFx(readText) {
  const fx = {};
  for (const name of ["ok", "fresh", "disabled", "failed", "recovered", "hostile"]) {
    const text = readText("scripts/fixtures/state-persist-bodies/" + name + ".json");
    if (!text) return null;
    try { fx[name] = JSON.parse(text); } catch { return null; }
  }
  return fx;
}

if (!BASE) {
  const { listen, bodyFor, BODY_MODES, DUMMY: fakeDummy, MODES } = await import("./fake-magneto-api-v182.mjs");
  const goldenBytes = rdB("scripts/fixtures/state-persist-golden.json");
  let golden = null;
  try { golden = JSON.parse(goldenBytes.toString("utf8")); } catch { golden = null; }
  const ctx = {
    model: loadModel(rd("src/state-persist.js")),
    fx: loadFx(rd),
    golden,
    goldenBytes,
    html: rd("src/index.html"),
    main: rd("src/main.js"),
    lib: rd("src-tauri/src/lib.rs"),
    spText: rd("src/state-persist.js"),
    entries: entriesFromHead(),
    fake: { listen, bodyFor, BODY_MODES, DUMMY: fakeDummy, MODES },
    runNet: true,
  };
  const R = await rowsOf(ctx);
  for (const [k, v] of R) console.log(k + " " + (v ? "PASS" : "FAIL"));
  const n = [...R.values()].filter(Boolean).length;
  console.log("check-state-persist: " + n + "/" + R.size + " PASS");
  process.exit(n === R.size ? 0 : 1);
} else {
  const base = process.env.STATE_PERSIST_BASE || "";
  if (!/^[0-9a-f]{40}$/.test(base)) baseStop("STATE_PERSIST_BASE is not 40 lowercase hex");
  if (base !== BASE_COMMIT) baseStop("STATE_PERSIST_BASE is not the pinned base");
  if (git(["cat-file", "-e", base + "^{commit}"]).status !== 0) {
    if (process.env.STATE_PERSIST_NO_FETCH === "1") baseStop("base commit absent and STATE_PERSIST_NO_FETCH=1");
    if (git(["fetch", "--depth=1", "--no-tags", "origin", base]).status !== 0) baseStop("fetch --no-tags failed");
  }
  const show = (p) => {
    const r = git(["show", base + ":" + p]);
    return r.status === 0 ? r.stdout.toString("utf8") : null;
  };
  const ctx = {
    model: loadModel(show("src/state-persist.js")),
    fx: null,
    golden: null,
    goldenBytes: null,
    html: show("src/index.html"),
    main: show("src/main.js"),
    lib: show("src-tauri/src/lib.rs"),
    spText: show("src/state-persist.js"),
    entries: entriesFromTree(base),
    fake: null,
    runNet: false,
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
