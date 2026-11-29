/**
 * v1.69: generator for scripts/fixtures/link-health-golden.json — runs the REAL magneto-web lib/link-health.mjs
 * @ 8230a63b (sha-pinned) over the 12 bodies in scripts/fixtures/link-health-bodies (copied byte for byte from
 * web scripts/fixtures/link-health-bodies @ 80244f7f).
 * Usage: node scripts/gen-link-health-golden.mjs <path-to-magneto-web-checkout>
 * Not run in CI (CI replays the committed, sha-pinned golden via scripts/check-link-health.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const WEB_SHA = "a6ec72fa4ccc39b300bfdceea7ec8d2ba356962f4265ae4b633051237bb25f98"; // web lib/link-health.mjs @ 8230a63b (v1.78)
const web = process.argv[2];
if (!web) throw new Error("usage: gen-link-health-golden.mjs <magneto-web dir>");
const LIB = path.resolve(web, "lib/link-health.mjs");
const sha = crypto.createHash("sha256").update(fs.readFileSync(LIB)).digest("hex");
if (sha !== WEB_SHA) throw new Error("web lib/link-health.mjs drift: " + sha);
const L = await import(pathToFileURL(LIB).href);
const DIR = new URL("fixtures/link-health-bodies/", import.meta.url);
const names = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
if (names.length !== 12) throw new Error("expected 12 fixture bodies, got " + names.length);
const B = (n) => JSON.parse(fs.readFileSync(new URL(n + ".json", DIR), "utf8"));
const E = (code, error) => ({ ok: false, code, error });
const ok = (b) => ({ ok: true, body: L.pickLinkHealth(b) }); // the web /api/link-health ok shape
const run = (seq) => {
  let s = null;
  const cards = [];
  for (const x of seq) { s = L.stepLinkHealth(s, x); cards.push(L.buildLinkHealthCard(s)); }
  return { cards, state: s };
};
const out = {
  web_sha: sha,
  constants: {
    LINK_HEALTH_POLL_MS: L.LINK_HEALTH_POLL_MS, KEEP_FAILS: L.KEEP_FAILS, C_ONLINE: L.C_ONLINE, C_OFFLINE: L.C_OFFLINE,
    C_NUM: L.C_NUM, C_MUTED: L.C_MUTED, C_GREY: L.C_GREY, C_ACCENT: L.C_ACCENT, OPACITY_STALE: L.OPACITY_STALE,
    TITLE: L.TITLE, UNAUTH: L.UNAUTH, E_OLD_API: L.E_OLD_API, E_BAD: L.E_BAD, E_SCHEMA: L.E_SCHEMA,
    E_TIMEOUT: L.E_TIMEOUT, E_UNREACH: L.E_UNREACH, TOOLTIP: L.TOOLTIP,
  },
  empty: L.buildLinkHealthCard(L.createLinkHealthState()),
  fixtures: {},
  sequences: {},
  parseIso: {},
  fmtDur: {},
  safeError: {},
};
for (const n of names) {
  const b = B(n);
  out.fixtures[n] = { normalized: L.normalizeLinkHealth(b), picked: L.pickLinkHealth(b), card: L.buildLinkHealthCard(L.stepLinkHealth(null, ok(b))) };
}
const good = B("online-complete"), U = E(0, L.E_UNREACH), T = E(0, L.E_TIMEOUT), H5 = E(500, "link health unavailable (HTTP 500)");
const seqs = {
  goodThenFail4: [ok(good), U, T, H5, U],
  errorBeforeData: [H5],
  unauthCold: [E(401, L.UNAUTH)],
  oldApiCold: [E(404, L.E_OLD_API)],
  recovery: [ok(good), U, ok(B("offline"))],
  recoveryAfterDrop: [ok(good), U, U, U, U, ok(B("online-building"))],
  nullInput: [null],
  hostileError: [E(0, "<img src=x onerror=alert(1)>")],
  schema2: [ok({ ...good, schema_version: 2 })],
};
for (const [k, seq] of Object.entries(seqs)) out.sequences[k] = { inputs: seq, ...run(seq) };
for (const s of ["2026-10-26T24:00:00+00:00", "2026-10-26T23:60:00+00:00", "2026-13-26T23:00:00+00:00", "2026-10-26T23:41:00Z",
  "2026-10-26T23:41:00", "2026-10-26T23:41:07.123+01:00", "2026-10-26T99:99Z", "x", ""]) out.parseIso[s] = L.parseIso(s);
for (const s of [0, 8, 59, 60, 61, 3599, 3600, 86399, 86400, 90061, null, -1]) out.fmtDur[String(s)] = L.fmtDur(s);
for (const [k, x] of Object.entries({ e401: E(401, "x"), eBad: E(200, L.E_BAD), eHttp: E(503, "link health unavailable (HTTP 503)"),
  eHttpOdd: E(503, "link health unavailable (HTTP 999)"), eDetail: E(500, "Invalid token detail"), nul: null })) out.safeError[k] = L.safeError(x);
const dst = new URL("fixtures/link-health-golden.json", import.meta.url);
fs.writeFileSync(dst, JSON.stringify(out, null, 1) + "\n");
console.log("wrote", fileURLToPathSafe(dst), crypto.createHash("sha256").update(fs.readFileSync(dst)).digest("hex"));
function fileURLToPathSafe(u) { return decodeURIComponent(u.pathname); }
