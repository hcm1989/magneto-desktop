/**
 * v1.52: generator for scripts/fixtures/leaf-dht-golden.json — runs the REAL magneto-web lib/leaves-age.mjs and
 * lib/dht-stats.mjs @ 9d76ccc6 (sha-pinned, with their ./link-health.mjs import) over the 16 bodies in
 * scripts/fixtures/leaves-age-bodies (5) and scripts/fixtures/dht-stats-bodies (11), copied byte for byte from
 * web scripts/fixtures/*-bodies @ 9d76ccc6.
 * D1 (paper §5.3): the desktop drops "1 °C / 1 % steps" from RESOLUTION and the whole-number sentence from the
 * DHT TOOLTIP. The same fixed text map is applied to every string of the web output before it is written, so
 * check-dht-stats.mjs G stays an exact replay. Two synthetic DHT bodies are derived from complete.json by a fixed
 * edit here (complete-decimal: D1, empty-24h-max: n3); the fixture files themselves stay byte copies.
 * Usage: node scripts/gen-leaf-dht-golden.mjs <path-to-magneto-web-checkout>
 * Not run in CI (CI replays the committed, sha-pinned golden via scripts/check-leaves-age.mjs / check-dht-stats.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const PIN = {
  "lib/leaves-age.mjs": "bd33d90bbd1de1c55c9b2c84067dd4b3e95e243df84ca0d73bdc713c7b3bcea0",
  "lib/dht-stats.mjs": "1ad4955f93983cbbf1f32c8c84a29345628d3a0d5d164146813eab647b727393",
  "lib/link-health.mjs": "f8961b4e92539586c5848eb31bf0ead8ff19e5eb6acb02043e7952cd54504e2e",
};
const web = process.argv[2];
if (!web) throw new Error("usage: gen-leaf-dht-golden.mjs <magneto-web dir>");
const shaOf = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const web_sha = {};
for (const [f, h] of Object.entries(PIN)) {
  const got = shaOf(path.resolve(web, f));
  if (got !== h) throw new Error("web " + f + " drift: " + got);
  web_sha[f] = got;
}
const LA = await import(pathToFileURL(path.resolve(web, "lib/leaves-age.mjs")).href);
const DS = await import(pathToFileURL(path.resolve(web, "lib/dht-stats.mjs")).href);
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---- D1 text map (paper §5.3; web lib/dht-stats.mjs:19 and :27-28) ----
const D1_MAP = [
  ["DHT11 \u00b7 1 \u00b0C / 1 % steps \u00b7 panel air at the sensor, not room", "DHT11 \u00b7 panel air at the sensor, not room"],
  ["A mean shown to 1 decimal is an average of whole-number readings, not extra precision. ", ""],
];
const d1 = (v) => {
  if (typeof v === "string") { let s = v; for (const [a, b] of D1_MAP) s = s.split(a).join(b); return s; }
  if (Array.isArray(v)) return v.map(d1);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, d1(x)]));
  return v;
};
if (!DS.RESOLUTION.includes(D1_MAP[0][0]) || !DS.TOOLTIP.includes(D1_MAP[1][0])) throw new Error("D1 map no longer matches the web texts");

const bodies = (dir, n) => {
  const D = path.join(HERE, "fixtures", dir);
  const names = fs.readdirSync(D).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  if (names.length !== n) throw new Error("expected " + n + " bodies in " + dir + ", got " + names.length);
  return Object.fromEntries(names.map((k) => [k, JSON.parse(fs.readFileSync(path.join(D, k + ".json"), "utf8"))]));
};
const E = (code, error) => ({ ok: false, code, error });
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- leaves ----
const LB = bodies("leaves-age-bodies", 5);
const lok = (b) => ({ ok: true, body: LA.pickLeavesAge(b) });
const lrun = (seq) => { let s = null; const cards = []; for (const x of seq) { s = LA.stepLeavesAge(s, x); cards.push(LA.buildLeavesAgeCard(s)); } return { cards, state: s }; };
const lgood = LB.normal;
const LU = E(0, LA.E_UNREACH), LT = E(0, LA.E_TIMEOUT), L5 = E(500, "leaf ages unavailable (HTTP 500)"), L503 = E(503, "leaf ages unavailable (HTTP 503)");
const leaves = {
  constants: {
    LEAVES_AGE_POLL_MS: LA.LEAVES_AGE_POLL_MS, KEEP_FAILS: LA.KEEP_FAILS, C_NUM: LA.C_NUM, C_MUTED: LA.C_MUTED, C_GREY: LA.C_GREY,
    OPACITY_STALE: LA.OPACITY_STALE, TITLE: LA.TITLE, UNAUTH: LA.UNAUTH, NO_DATA: LA.NO_DATA, E_OLD_API: LA.E_OLD_API,
    E_BAD: LA.E_BAD, E_SCHEMA: LA.E_SCHEMA, E_TIMEOUT: LA.E_TIMEOUT, E_UNREACH: LA.E_UNREACH, TOOLTIP: LA.TOOLTIP,
  },
  empty: LA.buildLeavesAgeCard(LA.createLeavesAgeState()),
  fixtures: {},
  sequences: {},
  safeError: {},
};
for (const [k, b] of Object.entries(LB)) {
  leaves.fixtures[k] = { normalized: LA.normalizeLeavesAge(b), picked: LA.pickLeavesAge(b), card: LA.buildLeavesAgeCard(LA.stepLeavesAge(null, lok(b))) };
}
const lseqs = {
  okThen503x4: [lok(lgood), L503, L503, L503, L503],
  okThen500x4: [lok(lgood), L5, L5, L5, L5],
  okThenTimeoutx4: [lok(lgood), LT, LT, LT, LT],
  okThen401: [lok(lgood), E(401, LA.UNAUTH)],
  okUnreachThen500x3: [lok(lgood), LU, L5, L5, L5],
  recovery: [lok(lgood), L5, lok(LB.linkdown)],
  errorBeforeData: [L5],
  oldApiCold: [E(404, LA.E_OLD_API)],
  schema2: [lok({ ...clone(lgood), schema_version: 2 })],
  badPayload: [E(200, LA.E_BAD)],
  nullInput: [null],
  hostileError: [E(0, "<img src=x onerror=alert(1)>")],
};
for (const [k, seq] of Object.entries(lseqs)) leaves.sequences[k] = { inputs: seq, ...lrun(seq) };
for (const [k, x] of Object.entries({ e401: E(401, "x"), eBad: E(200, LA.E_BAD), eHttp: E(503, "leaf ages unavailable (HTTP 503)"),
  eHttpOdd: E(503, "leaf ages unavailable (HTTP 999)"), eDetail: E(500, "Invalid token detail"), nul: null })) leaves.safeError[k] = LA.safeError(x);

// ---- DHT ----
const DB = bodies("dht-stats-bodies", 11);
const synth = {};
synth["complete-decimal"] = (() => { const b = clone(DB.complete); b.last.temperature_c = 23.4; b.windows["24h"].temperature_c.max = 25.3; return b; })();
synth["empty-24h-max"] = (() => {
  const b = clone(DB.complete);
  b.windows["24h"].temperature_c = { samples: 0, min: null, min_at: null, max: null, max_at: null, mean: null, last: null };
  return b;
})();
const dok = (b) => ({ ok: true, body: DS.pickDhtStats(b) });
const drun = (seq) => { let s = null; const cards = []; for (const x of seq) { s = DS.stepDhtStats(s, x); cards.push(DS.buildDhtStatsCard(s)); } return { cards, state: s }; };
const dgood = DB.complete;
const DU = E(0, DS.E_UNREACH), DT = E(0, DS.E_TIMEOUT), D5 = E(500, "DHT stats unavailable (HTTP 500)"), W503 = E(503, DS.E_WAIT);
const dht = {
  constants: {
    DHT_STATS_POLL_MS: DS.DHT_STATS_POLL_MS, DHT_OLD_S: DS.DHT_OLD_S, KEEP_FAILS: DS.KEEP_FAILS, C_NUM: DS.C_NUM, C_MUTED: DS.C_MUTED,
    C_GREY: DS.C_GREY, OPACITY_STALE: DS.OPACITY_STALE, TITLE: DS.TITLE, UNAUTH: DS.UNAUTH, WAITING: DS.WAITING,
    NO_SAMPLES: DS.NO_SAMPLES, CAP_NOTE: DS.CAP_NOTE, RESOLUTION: DS.RESOLUTION, E_OLD_API: DS.E_OLD_API, E_BAD: DS.E_BAD,
    E_SCHEMA: DS.E_SCHEMA, E_TIMEOUT: DS.E_TIMEOUT, E_UNREACH: DS.E_UNREACH, E_WAIT: DS.E_WAIT, TOOLTIP: DS.TOOLTIP,
  },
  empty: DS.buildDhtStatsCard(DS.createDhtStatsState()),
  fixtures: {},
  synthetic: {},
  sequences: {},
  safeError: {},
};
for (const [k, b] of Object.entries(DB)) {
  dht.fixtures[k] = { normalized: DS.normalizeDhtStats(b), picked: DS.pickDhtStats(b), card: DS.buildDhtStatsCard(DS.stepDhtStats(null, dok(b))) };
}
for (const [k, b] of Object.entries(synth)) {
  dht.synthetic[k] = { body: b, normalized: DS.normalizeDhtStats(b), picked: DS.pickDhtStats(b), card: DS.buildDhtStatsCard(DS.stepDhtStats(null, dok(b))) };
}
const dseqs = {
  okThen503: [dok(dgood), W503],
  cold503: [W503],
  okThen503ThenOk: [dok(dgood), W503, dok(DB.building)],
  okThen500x4: [dok(dgood), D5, D5, D5, D5],
  okThenTimeoutx4: [dok(dgood), DT, DT, DT, DT],
  okThen401: [dok(dgood), E(401, DS.UNAUTH)],
  okUnreachThen500x3: [dok(dgood), DU, D5, D5, D5],
  okUnreachThen503: [dok(dgood), DU, W503],
  okThen500Then503: [dok(dgood), D5, D5, W503, D5],
  recovery: [dok(dgood), D5, dok(DB.linkdown)],
  errorBeforeData: [D5],
  oldApiCold: [E(404, DS.E_OLD_API)],
  schema2: [dok({ ...clone(dgood), schema_version: 2 })],
  badPayload: [E(200, DS.E_BAD)],
  nullInput: [null],
  hostileError: [E(0, "<img src=x onerror=alert(1)>")],
};
for (const [k, seq] of Object.entries(dseqs)) dht.sequences[k] = { inputs: seq, ...drun(seq) };
for (const [k, x] of Object.entries({ e401: E(401, "x"), eBad: E(200, DS.E_BAD), eHttp: E(500, "DHT stats unavailable (HTTP 500)"),
  eHttpOdd: E(503, "DHT stats unavailable (HTTP 999)"), eWait: W503, eDetail: E(500, "Invalid token detail"), nul: null })) dht.safeError[k] = DS.safeError(x);

const out = { web_commit: "9d76ccc6bc23fd80ed3add15c645e440066cab23", web_sha, d1_map: D1_MAP, leaves, dht: d1(dht) };
const dst = path.join(HERE, "fixtures/leaf-dht-golden.json");
fs.writeFileSync(dst, JSON.stringify(out, null, 1) + "\n");
console.log("wrote", dst, shaOf(dst));
