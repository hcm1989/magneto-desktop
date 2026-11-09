#!/usr/bin/env node
/**
 * CI: v1.63 Mystique power stats. No deps. Optional argv[2] is the repo root
 * (default: this repo) so the same script can be pointed at base 0d5fde75.
 * Behaviour groups N S C D W fail when src/power-stats.js is absent. G passes
 * on that base: it pins continuity, energy-cost and the fixture bytes beside
 * this script.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, ".."));
const FX = path.join(HERE, "fixtures", "power-stats-bodies");
const CONTINUITY_SHA = "4a537b60b80fce0f8ebeaa83d55798874425a861dea2d01f1b4ba5d2689d3c86";
const ENERGY_COST_SHA = "56b75801f72c960f666efb9a66bd2ad203c6ee7c469b875fc28d04e7f2e3e796";
const ENERGY_BLOCK_SHA = "b7552e777359ed78b9e415829200d088012abd9b31394364b10f221befa30ec6";
const CONTINUITY_BLOCK_SHA = "4348db667d30493cd60bbd77c9bf2380ba81808a54cb5c8ab397364a4269ca97";
const SHAS = {
  "ok-3600.json": "8e267ac25bc94026c898ea206a3c6e3f5f27aa1c0ad3ea6d39d92af845ccebca",
  "ok-900.json": "1683891d48cc45494a730bab1c2c73a6f5c0a83db05bf04da3101bdb0fd42233",
  "restored-notlive-3600.json": "e75d284cfce4efd6d6a3dfae03cb87ff7268fcb838d6b6b8ccbf59f4c293481f",
  "single-3600.json": "974b354d5d313af1563938ebca78ef588e3eac9f390d98746865b589dae2b0a0",
  "down-3600.json": "fc7a4d121bfa27cbe76fcec66dbaa2961b1060503150318e30bc183c9df2452e",
  "extreme-3600.json": "ff084fac99581abee80dad2cb93fe7c89526c9349d8c9d4c691b394c542a7072",
  "schema2-3600.json": "890ab7f7493c22653de70c7329745e1b2841d1d351648388f7bd16bdda42cc1b",
};
const S3600 = [["1762600000", "100.1"], ["1762601200", "2400.4"], ["1762602000", "300.0"], ["1762603100", "500.5"]];
const S900 = [["1762602400", "100.1"], ["1762602650", "2400.4"], ["1762602850", "300.0"], ["1762603100", "500.5"]];
const SINGLE = [["1762603100", "500.5"]];
const EXTREME = [["1762603098", "-1e308"], ["1762603099", "1e308"], ["1762603100", "0"]];
const AS_OF = 1762603200;
const GROUPS = ["N", "S", "C", "D", "W", "G"];
const groups = Object.fromEntries(GROUPS.map((id) => [id, []]));

function ok(id, cond, msg) {
  if (!cond) groups[id].push(msg);
}
function rd(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return null; }
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}
function parseDec(s) {
  let t = String(s).trim();
  let sign = 1n;
  if (t.startsWith("-")) { sign = -1n; t = t.slice(1); }
  else if (t.startsWith("+")) t = t.slice(1);
  const e = t.toLowerCase().indexOf("e");
  let exp = 0n;
  if (e >= 0) {
    exp = BigInt(t.slice(e + 1));
    t = t.slice(0, e);
  }
  if (t.startsWith(".")) t = "0" + t;
  const dot = t.indexOf(".");
  let digits;
  let scale = 0n;
  if (dot < 0) digits = t;
  else {
    digits = t.slice(0, dot) + t.slice(dot + 1);
    scale = BigInt(t.length - dot - 1);
  }
  if (!/^[0-9]+$/.test(digits)) throw new Error("bad decimal " + s);
  const n = sign * BigInt(digits);
  if (exp >= 0n) return { n: n * (10n ** exp), d: 10n ** scale };
  return { n, d: (10n ** scale) * (10n ** (-exp)) };
}
function addRat(a, b) {
  return { n: a.n * b.d + b.n * a.d, d: a.d * b.d };
}
function roundHalfEvenDiv(numer, denom) {
  let sign = 1n;
  let n = numer;
  if (n < 0n) { sign = -1n; n = -n; }
  const quot = n / denom;
  const rem = n % denom;
  const twice = rem * 2n;
  let q = quot;
  if (twice > denom || (twice === denom && (quot % 2n) === 1n)) q += 1n;
  return { q: sign * q, tie: twice === denom, rem, denom, quot };
}
function meanOf(samples) {
  let acc = { n: 0n, d: 1n };
  for (const row of samples) acc = addRat(acc, parseDec(row[1]));
  const count = BigInt(samples.length);
  const rat = { n: acc.n, d: acc.d * count };
  const g = gcd(rat.n, rat.d);
  const reduced = { n: rat.n / g, d: rat.d / g };
  const rounded = roundHalfEvenDiv(reduced.n * 10n, reduced.d);
  return { reduced, rounded };
}
function tenthsText(q) {
  const neg = q < 0n;
  const a = neg ? -q : q;
  return (neg ? "-" : "") + (a / 10n).toString() + "." + (a % 10n).toString();
}
function p95Index(n) {
  return Number((19n * BigInt(n) + 19n) / 20n - 1n);
}

const bodies = {};
for (const [name, want] of Object.entries(SHAS)) {
  const buf = fs.existsSync(path.join(FX, name)) ? fs.readFileSync(path.join(FX, name)) : null;
  ok("G", buf != null && sha(buf) === want, "fixture " + name + " sha256");
  if (buf) {
    try { bodies[name] = JSON.parse(buf.toString("utf8")); } catch { bodies[name] = null; }
    ok("G", bodies[name] != null, "fixture " + name + " parses");
  }
}

const mean3600 = meanOf(S3600);
ok("G", mean3600.reduced.n === 3301n && mean3600.reduced.d === 4n, "S3600 mean rational is 3301/4 (825.25)");
ok("G", mean3600.rounded.tie === true, "S3600 mean is an exact tie (remainder exactly half)");
ok("G", mean3600.rounded.rem * 2n === mean3600.rounded.denom, "S3600 remainder*2 === divisor");
ok("G", mean3600.rounded.q === 8252n && tenthsText(mean3600.rounded.q) === "825.2", "S3600 round-half-even to 0.1 is 825.2");
ok("G", bodies["ok-3600.json"] && bodies["ok-3600.json"].w.mean === 825.3, "fixture ok-3600 mean is the API published 825.3");
ok("G", bodies["ok-900.json"] && bodies["ok-900.json"].w.mean === 825.3, "fixture ok-900 mean is the API published 825.3");
const mean900 = meanOf(S900);
ok("G", mean900.rounded.tie === true && mean900.rounded.q === 8252n, "S900 watts are the same exact tie, half-even 825.2");
// API builder sums Fraction(float), which is a hair above 825.25, so half-even publishes 825.3.
const bin = [
  [3521955646092083n, 35184372088832n],
  [5278535422627021n, 2199023255552n],
  [300n, 1n],
  [1001n, 2n],
];
let binAcc = { n: 0n, d: 1n };
for (const [n, d] of bin) binAcc = addRat(binAcc, { n, d });
const binMean = { n: binAcc.n, d: binAcc.d * 4n };
const binG = gcd(binMean.n, binMean.d);
const binRounded = roundHalfEvenDiv((binMean.n / binG) * 10n, binMean.d / binG);
ok("G", binRounded.tie === false, "API Fraction(float) mean is not an exact tie");
ok("G", binRounded.q === 8253n && tenthsText(binRounded.q) === "825.3", "API binary rational half-even equals fixture 825.3");
console.log("S3600 mean tie 825.25 (3301/4); remainder exactly half; round-half-even 825.2; fixture mean 825.3");

function gapsOf(samples) {
  const ts = samples.map((r) => BigInt(r[0]));
  const out = [];
  for (let i = 1; i < ts.length; i++) out.push(ts[i] - ts[i - 1]);
  return out;
}
function checkSamples(name, samples, windowS, asOf) {
  const body = bodies[name];
  if (!body) return;
  const ws = samples.map((r) => r[1]);
  const sortedW = ws.slice().sort((a, b) => (parseDec(a).n * parseDec(b).d < parseDec(b).n * parseDec(a).d ? -1 : 1));
  const nums = samples.map((r) => [Number(r[0]), body.w && null]);
  ok("G", body.samples === samples.length, name + " samples");
  ok("G", body.window_s === windowS, name + " window");
  const first = Number(samples[0][0]);
  const last = Number(samples[samples.length - 1][0]);
  ok("G", body.coverage.first_t === first && body.coverage.last_t === last, name + " first/last t");
  ok("G", body.coverage.span_s === last - first, name + " span");
  const gaps = gapsOf(samples);
  if (samples.length === 1) ok("G", body.coverage.largest_gap_s === null, name + " gap null");
  else {
    const largest = gaps.reduce((m, g) => (g > m ? g : m), 0n);
    ok("G", body.coverage.largest_gap_s === Number(largest), name + " largest gap " + largest);
  }
  ok("G", body.last.age_s === asOf - last, name + " age");
  let minS = samples[0];
  let maxS = samples[0];
  for (const row of samples) {
    const w = parseDec(row[1]);
    if (w.n * parseDec(minS[1]).d < parseDec(minS[1]).n * w.d) minS = row;
    if (w.n * parseDec(maxS[1]).d > parseDec(maxS[1]).n * w.d) maxS = row;
  }
  ok("G", body.w.min_t === Number(minS[0]) && body.w.max_t === Number(maxS[0]), name + " min/max t");
  ok("G", p95Index(samples.length) === samples.length - 1 || samples.length === 1, name + " p95 index is the max for these n");
  ok("G", body.w.p95 === body.w.max, name + " p95 is max");
  if (samples.length === 4) {
    ok("G", body.w.median === 400.2, name + " median half-even 400.2");
  }
  void nums;
  void sortedW;
}
checkSamples("ok-3600.json", S3600, 3600, AS_OF);
checkSamples("ok-900.json", S900, 900, AS_OF);
checkSamples("single-3600.json", SINGLE, 3600, AS_OF);
checkSamples("extreme-3600.json", EXTREME, 3600, AS_OF);
if (bodies["ok-900.json"]) {
  const lo = AS_OF - 900;
  ok("G", S900.every((r) => Number(r[0]) >= lo && Number(r[0]) <= AS_OF), "S900 timestamps lie inside the closed 900 s window");
  const g = gapsOf(S900);
  ok("G", g[0] === 250n && g[1] === 200n && g[2] === 250n, "S900 gaps 250, 200, 250");
}
if (bodies["schema2-3600.json"] && bodies["ok-3600.json"]) {
  const back = JSON.parse(JSON.stringify(bodies["schema2-3600.json"]));
  back.schema_version = 1;
  ok("G", JSON.stringify(back) === JSON.stringify(bodies["ok-3600.json"]), "schema2 is ok-3600 with schema_version 2");
}
if (bodies["restored-notlive-3600.json"] && bodies["ok-3600.json"]) {
  ok("G", bodies["restored-notlive-3600.json"].last.live === false && bodies["ok-3600.json"].last.live === true, "live flag differs");
  ok("G", bodies["down-3600.json"] && bodies["down-3600.json"].api_mqtt.link === "down" && bodies["down-3600.json"].api_mqtt.down_for_s === 12.5, "down_for_s 12.5");
}

const ecBuf = fs.existsSync(path.join(ROOT, "src/energy-cost.js")) ? fs.readFileSync(path.join(ROOT, "src/energy-cost.js")) : null;
const ctBuf = fs.existsSync(path.join(ROOT, "src/continuity.js")) ? fs.readFileSync(path.join(ROOT, "src/continuity.js")) : null;
ok("G", !!ecBuf && sha(ecBuf) === ENERGY_COST_SHA, "energy-cost.js sha unchanged");
ok("G", !!ctBuf && sha(ctBuf) === CONTINUITY_SHA, "continuity.js sha unchanged");
const main = rd("src/main.js") || "";
const mainLines = main ? main.split("\n") : [];
const energyBlock = mainLines.length >= 1777 ? mainLines.slice(1699, 1777).join("\n") + "\n" : "";
const contBlock = mainLines.length >= 1866 ? mainLines.slice(1780, 1866).join("\n") + "\n" : "";
ok("G", !!energyBlock && sha(Buffer.from(energyBlock)) === ENERGY_BLOCK_SHA, "main.js energy-cost block unchanged");
ok("G", !!contBlock && sha(Buffer.from(contBlock)) === CONTINUITY_BLOCK_SHA, "main.js continuity block unchanged");

const psSrc = rd("src/power-stats.js");
const html = rd("src/index.html") || "";
const conf = rd("src-tauri/tauri.conf.json") || "";
const ci = rd(".github/workflows/ci.yml") || "";
const fakeSrc = fs.existsSync(path.join(HERE, "fake-magneto-api-v163.mjs"))
  ? fs.readFileSync(path.join(HERE, "fake-magneto-api-v163.mjs"), "utf8") : "";
ok("G", fakeSrc.includes('"restored-live": "ok-3600.json"') && !ci.includes("fake-magneto-api-v163"), "restored-live reuses ok-3600; fake is not in CI");

function fnBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return null;
  const open = src.indexOf("{", i);
  if (open < 0) return null;
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  return null;
}

let PS = null;
if (psSrc) {
  const ctx = { console, performance: { now: () => 0 } };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.document = { createElement: () => ({}) };
  try {
    vm.createContext(ctx);
    vm.runInContext(psSrc, ctx, { filename: "power-stats.js" });
    PS = ctx.PowerStats;
  } catch (e) {
    ok("N", false, "power-stats.js failed to load: " + (e && e.message));
  }
}

function clone(v) { return JSON.parse(JSON.stringify(v)); }

if (!PS) {
  for (const id of ["N", "S", "C", "D", "W"]) ok(id, false, "module absent");
} else {
  const okBody = bodies["ok-3600.json"];
  const view3600 = PS.normalizePowerStats(okBody, 3600);
  ok("N", view3600.ok === true, "N1 ok-3600 normalises");
  const lines = PS.powerStatsLines(view3600);
  const cov3600 = "4 samples \u00b7 span 51m 40s of 60m 0s \u00b7 largest gap 20m 0s";
  ok("N", !!lines && lines.coverage === cov3600, "N1 coverage byte-equal: " + (lines && lines.coverage));
  ok("N", lines && lines.typical.startsWith("825.3") && lines.typical.includes("400.2") && lines.typical.includes("2400.4"), "N1 typical uses the API mean 825.3");
  ok("N", lines && lines.range.includes("100.1") && lines.range.includes("2400.4"), "N1 range");
  ok("N", lines && lines.latest.includes("500.5 W") && lines.latest.includes("1m 40s before API snapshot"), "N1 latest");
  ok("N", lines && lines.topic === PS.TOPIC_FRESH && lines.link == null, "N1 topic fresh, no link");
  ok("N", lines && lines.footer.startsWith("API snapshot ") && lines.footer.endsWith(okBody.source), "N1 footer");
  ok("N", PS.CAPTION === "Sample stats of received power_w readings in watts, not energy (kWh) and not time-weighted. May include readings restored after an API restart; the origin of the latest reading is not known.", "caption");
  ok("N", PS.STALE_NOTE === "snapshot older than 60 s (monotonic, this app)", "stale note says this app");
  const v900 = PS.normalizePowerStats(bodies["ok-900.json"], 900);
  const cov900 = "4 samples \u00b7 span 11m 40s of 15m 0s \u00b7 largest gap 4m 10s";
  ok("N", v900.ok === true && PS.powerStatsLines(v900).coverage === cov900, "N1 ok-900 coverage byte-equal");
  ok("N", PS.normalizePowerStats(bodies["ok-900.json"], 3600).ok === false && PS.normalizePowerStats(bodies["ok-900.json"], 3600).error === PS.E_BAD, "N6 window mismatch is bad payload");
  ok("N", PS.normalizePowerStats(null, 3600).error === PS.E_BAD, "N2 null body");
  const miss = clone(okBody); delete miss.samples;
  ok("N", PS.normalizePowerStats(miss, 3600).error === PS.E_BAD, "N2 missing samples");
  const wrong = clone(okBody); wrong.samples = "4";
  ok("N", PS.normalizePowerStats(wrong, 3600).error === PS.E_BAD, "N2 wrong type");
  const nul = clone(okBody); nul.coverage.largest_gap_s = null;
  ok("N", PS.normalizePowerStats(nul, 3600).error === PS.E_BAD, "N2 null gap when samples > 1");
  for (const schema of [0, 2, "1"]) {
    const b = clone(okBody); b.schema_version = schema;
    ok("N", PS.normalizePowerStats(b, 3600).error === PS.E_SCHEMA, "N3 schema " + JSON.stringify(schema));
  }
  const nos = clone(okBody); delete nos.schema_version;
  ok("N", PS.normalizePowerStats(nos, 3600).error === PS.E_SCHEMA, "N3 missing schema");
  const inv = clone(okBody); inv.w.min = 99999;
  ok("N", PS.normalizePowerStats(inv, 3600).error === PS.E_BAD, "N4 min above the other stats");
  const order = clone(okBody); order.coverage.first_t = order.coverage.last_t + 1;
  ok("N", PS.normalizePowerStats(order, 3600).error === PS.E_BAD, "N4 first_t > last_t");
  const live = PS.normalizePowerStats(okBody, 3600);
  const notLive = PS.normalizePowerStats(bodies["restored-notlive-3600.json"], 3600);
  ok("N", live.ok && live.live === true && live.restored === true, "N5 restored-live (same bytes as ok)");
  ok("N", notLive.ok && notLive.live === false && notLive.restored === true, "N5 restored-notlive");
  ok("N", PS.powerStatsLines(notLive).topic === PS.TOPIC_STALE, "N5 topic not fresh");
  const single = PS.normalizePowerStats(bodies["single-3600.json"], 3600);
  ok("N", single.ok && single.largestGapS === null && PS.powerStatsLines(single).coverage.includes("largest gap \u2014 s"), "N5 single gap em dash");
  const down = PS.normalizePowerStats(bodies["down-3600.json"], 3600);
  ok("N", down.ok && PS.powerStatsLines(down).link === "API\u21c4MQTT down 12.5 s at snapshot \u2014 API-side", "N5 link down");
  const extra = clone(okBody); extra.extra_field = "ignored";
  ok("N", PS.normalizePowerStats(extra, 3600).ok === true, "extra field ignored");
  ok("N", PS.formatWatts(100.1) === "100.1" && PS.formatWatts(-1.2) === "\u22121.2", "formatWatts unicode minus");
  ok("N", PS.formatSeconds(12.5) === "12.5 s" && PS.formatSeconds(0) === "0.0 s", "formatSeconds under 60 has a space before s");
  ok("N", PS.formatSeconds(900) === "15m 0s" && PS.formatSeconds(3600) === "60m 0s" && PS.formatSeconds(100) === "1m 40s", "formatSeconds Xm Ys");
  ok("N", PS.powerStatsLines(null) === null && PS.powerStatsLines({ ok: false, error: PS.E_BAD }) === null, "N5 null or not-ok view");
  ok("N", PS.powerStatsLines({ ok: true }) === null, "N5 partial view returns null");
  const broken = Object.assign({}, view3600, { mean: NaN });
  ok("N", PS.powerStatsLines(broken) === null, "N5 a null formatted field returns null");
  ok("N", /^\d{2}:\d{2}:\d{2}$/.test(PS.formatLocalTime(AS_OF)), "formatLocalTime shape");
  const d = new Date(AS_OF * 1000);
  const pad = (n) => (n < 10 ? "0" : "") + n;
  const local = pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  ok("N", PS.formatLocalTime(AS_OF) === local, "formatLocalTime matches the local clock");
  function webRail(min, max, xs) {
    const s = Math.max(Math.abs(min), Math.abs(max));
    if (s === 0 || !Number.isFinite(s)) return { kind: "center", positions: [50] };
    const a = min / s;
    const b = max / s;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { kind: "omit", positions: [] };
    if (b === a) return { kind: "center", positions: [50] };
    const values = Array.isArray(xs) && xs.length ? xs : [min, max];
    const positions = [];
    for (const x of values) {
      if (!Number.isFinite(x)) return { kind: "omit", positions: [] };
      const pos = ((x / s - a) / (b - a)) * 100;
      if (!Number.isFinite(pos)) return { kind: "omit", positions: [] };
      positions.push(Math.min(100, Math.max(0, pos)));
    }
    return { kind: "ticks", positions };
  }
  function cardMarks(view) {
    const xs = [view.min, view.max, view.lastW, view.mean, view.median, view.p95];
    if (view.min <= 0 && view.max >= 0) xs.push(0);
    return xs;
  }
  function sameRail(view, label) {
    const marks = cardMarks(view);
    const got = PS.railPositions(view.min, view.max, marks);
    const want = webRail(view.min, view.max, marks);
    ok("N", JSON.stringify(got) === JSON.stringify(want), label + " " + JSON.stringify(got));
    return got;
  }
  const extreme = PS.normalizePowerStats(bodies["extreme-3600.json"], 3600);
  ok("N", extreme.ok === true && extreme.mean === 0 && extreme.p95 === extreme.max, "extreme normalises");
  const railOk = sameRail(view3600, "rail ok-3600");
  ok("N", railOk && railOk.kind === "ticks" && railOk.positions.length === 6 && railOk.positions[0] === 0 && railOk.positions[1] === 100, "rail ok-3600 is min..max ticks, no zero");
  const rail900 = sameRail(v900, "rail ok-900");
  ok("N", rail900 && rail900.kind === "ticks" && rail900.positions.length === 6, "rail ok-900 ticks");
  const railSingle = sameRail(single, "rail single");
  ok("N", railSingle && railSingle.kind === "center" && railSingle.positions.length === 1 && railSingle.positions[0] === 50, "rail single is centred");
  const railExtreme = sameRail(extreme, "rail extreme");
  ok("N", railExtreme && railExtreme.kind === "ticks" && railExtreme.positions[0] === 0 && railExtreme.positions[1] === 100 && railExtreme.positions.includes(50), "rail extreme stays finite and includes 0");
  ok("N", JSON.stringify(PS.railPositions(0, 0, [0])) === JSON.stringify({ kind: "center", positions: [50] }), "rail zero centred");
  ok("N", JSON.stringify(PS.railPositions(Number.MIN_VALUE, Number.MIN_VALUE, [Number.MIN_VALUE])) === JSON.stringify({ kind: "center", positions: [50] }), "rail equal subnormals centred");
  ok("N", JSON.stringify(PS.railPositions(Infinity, 1)) === JSON.stringify({ kind: "center", positions: [50] }), "rail non-finite scale is centred");
  ok("N", JSON.stringify(PS.railPositions(0, 10, [0, 10, NaN])) === JSON.stringify({ kind: "omit", positions: [] }), "rail non-finite tick is omitted");

  const PASS = [
    PS.E_TIMEOUT, PS.E_UNREACH, PS.E_BAD, PS.E_SCHEMA, PS.E_UNAUTH, PS.E_TOKEN, PS.E_CLIENT,
    PS.E_UNAVAILABLE, PS.E_WAITING, "power stats unavailable (HTTP 404)", "power stats unavailable (HTTP 503)",
    "power stats unavailable (HTTP 100)", "power stats unavailable (HTTP 599)",
  ];
  for (const s of PASS) ok("C", PS.catchPowerStats(s) === s, "C1 keeps " + s);
  const FOREIGN = [
    "invalid x", "foo (FastAPI 503)", "no foo yet",
    "error sending request for url (http://127.0.0.1:9/)",
    "http://192.168.68.109:8000/telemetry",
    "missing required key windowS",
    "power stats unavailable (HTTP 99)",
    "power stats unavailable (HTTP 503) extra",
  ];
  for (const s of FOREIGN) ok("C", PS.catchPowerStats(s) === PS.E_UNREACH, "C1 hides " + s);

  function makeEl() {
    const el = {
      className: "", textContent: "", title: "", style: {}, attrs: {}, children: [], _on: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren() { this.children = []; },
      addEventListener(t, f) { (this._on[t] ||= []).push(f); },
    };
    return el;
  }
  function allText(el) {
    const parts = [];
    (function walk(n) {
      if (!n) return;
      if (!n.children || n.children.length === 0) { if (n.textContent) parts.push(n.textContent); return; }
      for (const c of n.children) walk(c);
    })(el);
    return parts.join("\n");
  }
  function paint(model) {
    const host = makeEl();
    const ctx = {
      console,
      document: { createElement: () => makeEl() },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(psSrc, ctx, { filename: "power-stats.js" });
    ctx.document.createElement = () => makeEl();
    ctx.PowerStats.paintPowerStats(host, model);
    return { host, text: allText(host), PS: ctx.PowerStats };
  }
  const painted = paint({ kind: "ok", view: view3600, windowS: 3600 });
  ok("D", painted.host.className === "watts", "D1 ok class watts");
  ok("D", painted.text.includes("LATEST IN WINDOW") && painted.text.includes("TOPIC") && painted.text.includes("RANGE") && painted.text.includes("TYPICAL") && painted.text.includes("COVERAGE"), "D1 rows");
  ok("D", painted.text.includes(PS.CAPTION) && painted.text.includes("100.1"), "D1 caption and a number");
  const hostile = clone(okBody);
  hostile.source = '"><img src=x onerror=alert(1)>';
  const hv = PS.normalizePowerStats(hostile, 3600);
  const hp = paint({ kind: "ok", view: hv, windowS: 3600 });
  ok("D", hp.text.includes(hostile.source), "D1 hostile source stays literal text");
  let threw = false;
  let partialPaint = null;
  try { partialPaint = paint({ kind: "ok", view: { ok: true }, windowS: 3600 }); } catch (e) { threw = true; }
  ok("D", !threw && partialPaint && partialPaint.host.className === "err" && partialPaint.text.includes(PS.E_BAD), "D1 a partial view paints the bad-payload error and does not throw");
  function noFixtureDigits(text) {
    return !text.includes("100.1") && !text.includes("2400.4") && !text.includes("825.3") && !text.includes("500.5") && !text.includes("400.2");
  }
  const errP = paint({ kind: "error", error: PS.E_BAD, windowS: 3600 });
  ok("D", errP.host.className === "err" && noFixtureDigits(errP.text) && errP.text.includes(PS.E_BAD), "D1 error has no fixture digits");
  const waitP = paint({ kind: "waiting", error: PS.E_WAITING, windowS: 3600 });
  ok("D", waitP.host.className === "waiting" && noFixtureDigits(waitP.text) && waitP.text.includes(PS.E_WAITING), "D1 503 waiting");
  const refP = paint({ kind: "refreshing", windowS: 3600 });
  ok("D", refP.host.className === "waiting" && refP.text.includes("refreshing\u2026") && noFixtureDigits(refP.text), "D1 refreshing");
  const staleP = paint({ kind: "stale", view: view3600, windowS: 3600 });
  ok("D", staleP.host.className === "watts stale-snap" && staleP.text.includes(PS.STALE_NOTE) && staleP.text.includes("500.5"), "D1 stale keeps numbers");
  const buttons = painted.host.children.filter((c) => c.className === "ps-toggles")[0];
  const toggles = buttons ? buttons.children : [];
  ok("D", toggles.length === 2 && toggles[0].attrs["data-power-stats-window"] === "900" && toggles[1].attrs["data-power-stats-window"] === "3600", "D1 window buttons");
  ok("D", toggles[0].attrs["aria-pressed"] === "false" && toggles[1].attrs["aria-pressed"] === "true", "D1 1 h pressed by default");
  ok("D", toggles[0].textContent === "15 min" && toggles[1].textContent === "1 h", "D1 toggle labels");

  function scheduler(init) {
    init = init || {};
    const bag = { document: {}, window: {} };
    const host = makeEl();
    let now = 0;
    let tid = 1;
    const timers = new Map();
    const invokes = [];
    const doc = {
      hidden: !!init.hidden,
      readyState: "loading",
      getElementById: (id) => (id === "mystique-power-stats" ? host : null),
      createElement: () => makeEl(),
      addEventListener(t, f) { (bag.document[t] ||= []).push(f); },
      removeEventListener(t, f) { bag.document[t] = (bag.document[t] || []).filter((x) => x !== f); },
    };
    const nav = { onLine: init.onLine !== false };
    function setTimer(fn, ms) {
      const id = tid++;
      timers.set(id, { fn, at: now + ms });
      return id;
    }
    function clearTimer(id) { timers.delete(id); }
    const ctx = { console, document: doc, navigator: nav, performance: { now: () => now }, setTimeout: setTimer, clearTimeout: clearTimer };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.addEventListener = (t, f) => { (bag.window[t] ||= []).push(f); };
    ctx.removeEventListener = (t, f) => { bag.window[t] = (bag.window[t] || []).filter((x) => x !== f); };
    vm.createContext(ctx);
    vm.runInContext(psSrc, ctx, { filename: "power-stats.js" });
    const sched = ctx.PowerStats.createPowerStatsScheduler({
      document: doc,
      window: ctx,
      navigator: nav,
      performance: { now: () => now },
      setTimeout: setTimer,
      clearTimeout: clearTimer,
      host: () => host,
      invoke(windowS) {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        invokes.push({ windowS, resolve, reject, promise, via: sched ? sched.inTryStart() : false, pending: sched ? sched.getPending() : null });
        ok("S", windowS === 900 || windowS === 3600, "invoke window is 900 or 3600");
        ok("S", invokes.filter((x) => !x.done).length <= 1, "pending never > 1");
        return promise;
      },
    });
    for (const row of invokes) row.via = true;
    async function flush() { for (let i = 0; i < 30; i++) await Promise.resolve(); }
    async function fire(which, type) { for (const f of bag[which][type] || []) await f({ type }); await flush(); }
    async function advance(ms) {
      const target = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= target && (!next || t.at < next.at)) next = [id, t];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        await next[1].fn();
        await flush();
      }
      now = target;
    }
    return { sched, host, invokes, nav, doc, bag, fire, advance, flush, timers, allText: () => allText(host) };
  }

  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    ok("S", s.invokes.length === 1 && s.invokes[0].windowS === 3600 && s.invokes[0].via === true && s.host.className === "waiting" && s.allText().includes("refreshing\u2026") && !s.allText().includes("500.5"), "S1 boot paints refreshing and the only invoke is 3600 via tryStart");
    s.sched.setWindow(900);
    s.sched.setWindow(3600);
    s.sched.setWindow(900);
    ok("S", s.invokes.length === 1, "S1 successor waits; no second invoke yet");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    ok("S", !s.allText().includes("60m 0s"), "S1 obsolete success is not applied");
    ok("S", s.invokes.length === 2 && s.invokes[1].windowS === 900, "S1 successor is the current 900 window");
    const n = s.invokes.length;
    await s.advance(60000);
    ok("S", s.invokes.length === n, "S1 obsolete settle armed no poll while the successor is in flight");
    s.sched.setWindow(3600);
    s.invokes[1].done = true;
    s.invokes[1].reject(new Error("power stats timeout"));
    await s.flush();
    ok("S", s.host.className === "waiting" && s.allText().includes("refreshing\u2026") && !s.allText().includes("power stats timeout"), "S2 obsolete error leaves refreshing and does not paint the error");
    ok("S", s.invokes.length === 3 && s.invokes[2].windowS === 3600, "S2 successor after obsolete error");
    s.invokes[2].done = true;
    s.invokes[2].resolve(bodies["ok-3600.json"]);
    await s.flush();
    ok("S", s.host.className === "watts" && s.allText().includes("of 60m 0s"), "S2 current gen applied");
    const after = s.invokes.length;
    await s.advance(1);
    ok("S", s.invokes.length === after, "S3 no refetch loop");
    await s.advance(30000);
    ok("S", s.invokes.length === after + 1, "S3 first 30 s cycle");
    s.invokes[s.invokes.length - 1].done = true;
    s.invokes[s.invokes.length - 1].resolve(bodies["ok-3600.json"]);
    await s.flush();
    await s.advance(30000);
    ok("S", s.invokes.length === after + 2, "S3 two 30 s cycles, exactly 2 invokes");
  }
  {
    const s = scheduler({ hidden: true, onLine: true });
    await s.fire("window", "DOMContentLoaded");
    ok("S", s.invokes.length === 0, "S4 boot while hidden sends nothing");
    await s.fire("window", "online");
    ok("S", s.invokes.length === 0, "S4 online while hidden sends nothing");
    s.doc.hidden = false;
    s.nav.onLine = false;
    await s.fire("document", "visibilitychange");
    ok("S", s.invokes.length === 0, "S4 visible while offline sends nothing");
    s.nav.onLine = true;
    await s.fire("window", "online");
    ok("S", s.invokes.length === 1, "S4 then exactly 1 invoke");
  }
  {
    const s = scheduler({ hidden: true });
    await s.fire("window", "DOMContentLoaded");
    s.sched.refresh();
    s.sched.refresh();
    s.sched.setWindow(900);
    s.sched.refresh();
    ok("S", s.invokes.length === 0, "S5 repeated demand while ineligible sends nothing");
    s.doc.hidden = false;
    await s.fire("document", "visibilitychange");
    ok("S", s.invokes.length === 1, "S5 coalesces to 1 invoke");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    ok("S", s.host.className === "watts", "S7 accepted");
    await s.advance(30000);
    ok("S", s.invokes.length === 2 && s.host.className === "watts", "S7 poll held, numbers stay");
    await s.advance(30000);
    ok("S", s.host.className === "watts stale-snap" && s.allText().includes(PS.STALE_NOTE), "S7 dim and note past 60 s");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    await s.advance(30000);
    await s.advance(5000);
    s.invokes[1].done = true;
    s.invokes[1].reject(new Error("power stats timeout"));
    await s.flush();
    ok("S", s.host.className === "err", "S7 error at 35 s");
    await s.advance(25000);
    ok("S", s.host.className === "err" && !s.allText().includes(PS.STALE_NOTE), "S7 no dim at 60 s after the error");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.sched.refresh();
    ok("S", s.invokes.length === 1, "S8 refresh while pending does not start a second invoke");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    ok("S", s.invokes.length === 2, "S8 exactly one successor");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    const armedBefore = s.sched.armedIds().slice();
    ok("S", s.timers.size === 2, "S8 poll and fresh timer armed, got " + s.timers.size);
    s.sched.refresh();
    ok("S", s.invokes.length === 2, "S8 refresh cleared the poll and started one invoke");
    const cleared = s.sched.clearedIds();
    ok("S", armedBefore.some((id) => cleared.includes(id)), "S8 the armed poll id was cleared");
    s.invokes[1].done = true;
    s.invokes[1].resolve(bodies["ok-3600.json"]);
    await s.flush();
    const delays = [...s.timers.values()].map((t) => t.at).sort((a, b) => a - b);
    ok("S", s.host.className === "watts" && s.allText().includes(cov3600) && delays.length === 2 && delays[0] === 30000 && delays[1] === 60000, "S8 settle shows the coverage row and arms the 30 s poll plus the 60 s fresh timer");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok-3600.json"]);
    await s.flush();
    ok("S", s.timers.size === 2, "S9b a poll and a fresh timer are armed before unmount");
    const before = s.invokes.length;
    s.sched.unmount();
    await s.flush();
    const toggles = (s.host.children.find((c) => c.className === "ps-toggles") || { children: [] }).children;
    ok("S", s.timers.size === 0, "S9b unmount clears the timers");
    ok("S", (s.bag.document.visibilitychange || []).length === 0, "S9b visibilitychange listener removed");
    ok("S", (s.bag.window.online || []).length === 0 && (s.bag.window.offline || []).length === 0, "S9b online and offline listeners removed");
    ok("S", toggles.length === 2 && toggles.every((b) => !b._on.click || b._on.click.length === 0), "S9b click listeners are not attached after unmount");
    s.doc.hidden = true;
    await s.fire("document", "visibilitychange");
    s.doc.hidden = false;
    await s.fire("document", "visibilitychange");
    await s.fire("window", "online");
    await s.fire("window", "offline");
    for (const b of toggles) for (const fn of (b._on.click || [])) await fn();
    ok("S", s.invokes.length === before, "S9b events after unmount start no invoke");
  }

  const w0 = main.indexOf("// v1.63 power-stats wiring begin");
  const w1 = main.indexOf("// v1.63 power-stats wiring end");
  const wiring = w0 >= 0 && w1 > w0 ? main.slice(w0, w1) : "";
  ok("W", !!wiring && !/\btimer\b/.test(wiring) && !wiring.includes("clearTimeout"), "W1 wiring has no timer and no clearTimeout");
  ok("W", wiring.includes("windowS") && wiring.includes('fetch_mystique_power_stats') && wiring.includes("const powerStats"), "W1 invoke key windowS on const powerStats");
  const refreshAt = main.indexOf('getElementById("refresh")');
  const refreshSlice = refreshAt >= 0 ? main.slice(refreshAt, main.indexOf("DOMContentLoaded", refreshAt)) : "";
  ok("W", refreshSlice.includes("powerStats.refresh()") && !refreshSlice.includes("fetch_mystique_power_stats"), "W1 Refresh adds only powerStats.refresh()");
  const visAt = main.indexOf('addEventListener("visibilitychange"');
  const visSlice = visAt >= 0 ? main.slice(visAt, refreshAt) : "";
  ok("W", visSlice.length > 0 && !visSlice.includes("fetch_mystique_power_stats") && !visSlice.includes("powerStats"), "W1 global visibility handler does not call the command");
  const secA = html.indexOf('id="mystique-continuity"');
  const secB = html.indexOf('id="mystique-power-stats"');
  ok("W", secA >= 0 && secB > secA && html.indexOf('id="mystique-power-stats"', secB + 1) < 0, "W1 one power-stats section after continuity");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  ok("W", scripts.indexOf("continuity.js") >= 0 && scripts.indexOf("power-stats.js") === scripts.indexOf("continuity.js") + 1, "W1 script order");
  ok("W", html.includes("<title>Magneto — v1.63</title>") && html.includes("<h1>Magneto — v1.63</h1>") && html.includes("desktop v1.63)") && conf.includes('"title": "Magneto — v1.63"'), "W1 titles v1.63");
  ok("W", !/updateGroupCollapse[\s\S]{0,400}mystique-power-stats/.test(main) && !main.includes('id="mystique-power-stats"'), "W1 not wired into the group summary");

  try {
    const h = await loadRealMain(ROOT, {
      invoke: async (cmd) => {
        if (cmd === "fetch_mystique_power_stats") return bodies["ok-3600.json"];
        return {};
      },
    });
    const armed = [];
    const cleared = [];
    const origSet = h.ctx.setTimeout;
    const origClear = h.ctx.clearTimeout;
    h.ctx.setTimeout = (fn, ms) => {
      const id = origSet(fn, ms);
      armed.push({ id, ms, stack: new Error().stack || "" });
      return id;
    };
    h.ctx.clearTimeout = (id) => {
      cleared.push({ id, stack: new Error().stack || "" });
      return origClear(id);
    };
    h.ctx.navigator.onLine = true;
    await h.boot();
    await h.flush();
    const tick = armed.find((a) => a.ms === 12000 && a.stack.includes("main.js"));
    ok("S", !!tick, "S9 found the 12 s tick handle");
    if (tick) {
      const touched = () => cleared.some((c) => c.id === tick.id && c.stack.includes("power-stats.js"));
      h.ctx.powerStats.refresh();
      await h.flush();
      h.ctx.powerStats.setWindow(900);
      h.ctx.powerStats.setWindow(3600);
      await h.flush();
      ok("S", !cleared.some((c) => c.id === tick.id), "S9 tick still pending after refresh and window change");
      h.ctx.powerStats.unmount();
      await h.flush();
      ok("S", !cleared.some((c) => c.id === tick.id), "S9 tick still pending after unmount");
      await h.setHidden(true);
      await h.setHidden(false);
      await h.flush();
      ok("S", !touched(), "S9 power-stats never clearTimeouts the 12 s handle, including hidden/visible");
    }
  } catch (e) {
    ok("S", false, "S9 harness: " + (e && e.message));
  }
}

let failed = 0;
for (const id of GROUPS) {
  const bad = groups[id];
  if (bad.length) {
    failed++;
    console.log(id + " FAIL");
    for (const m of bad) console.log("  " + m);
  } else console.log(id + " PASS");
}
const passed = GROUPS.length - failed;
console.log("check-power-stats: " + passed + "/" + GROUPS.length);
if (failed) process.exit(1);
