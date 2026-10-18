/**
 * v1.29: generator for scripts/fixtures/relays-golden.json — runs the REAL magneto-web lib/relays.mjs
 * @ d564dc4 (sha-pinned) over the payloads in scripts/fixtures/relays-bodies at a fixed now.
 * Usage: node scripts/gen-relays-golden.mjs <path-to-magneto-web-checkout>
 * Not run in CI (CI replays the committed, sha-pinned golden via scripts/check-relays.mjs).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const WEB_SHA = "5e79786521c403ee730ef2238781ff48d12409bdf77c9d437c9063f75c1c594d";
const web = process.argv[2];
if (!web) throw new Error("usage: gen-relays-golden.mjs <magneto-web dir>");
const LIB = path.resolve(web, "lib/relays.mjs");
const sha = crypto.createHash("sha256").update(fs.readFileSync(LIB)).digest("hex");
if (sha !== WEB_SHA) throw new Error("web lib/relays.mjs drift: " + sha);
const L = await import(pathToFileURL(LIB).href);
const FIX = new URL("fixtures/", import.meta.url);
const B = (n) => JSON.parse(fs.readFileSync(new URL(`relays-bodies/body-${n}.json`, FIX)));
const NOW = 1800000000;
const E = (code, error) => ({ ok: false, code, error });
// Fetcher results = web lib/magneto.ts fetchSabretoothRelays (d564dc4:954-962).
const UNR = E(0, "relay state unreachable"), TMO = E(0, "relay state timeout");
const H500 = E(500, "relay state unavailable (HTTP 500)"), U401 = E(401, L.UNAUTH);
const seqs = {
  normal: [B("R1")], unknown: [B("R2")], offline: [B("R3")], linkdown: [B("R4")], retained: [B("R5")],
  partial: [B("R1"), UNR, B("R8")], errCold: [H500], timeoutCold: [TMO],
  errLast: [B("R1"), H500], unauth: [U401], unauthAfterLive: [B("R1"), U401],
  edges: [B("EDGE")], cold: [], garbage: [{ relays: "x" }], nul: [null],
};
const norm = (x) => (x && x.ok === false ? x : L.normalizeRelays(x));
const out = {
  web_sha: sha, now: NOW,
  constants: { RELAYS_POLL_MS: L.RELAYS_POLL_MS, RELAY_IDS: L.RELAY_IDS, HONEST: L.HONEST, UNAUTH: L.UNAUTH, TOOLTIP: L.TOOLTIP },
  cases: {},
};
for (const [k, seq] of Object.entries(seqs)) {
  let s = L.createRelaysState();
  for (const x of seq) s = L.stepRelays(s, norm(x));
  out.cases[k] = { inputs: seq, norm: seq.map(norm), card: L.buildRelayCard(s, NOW) };
}
out.invoke = [
  [{ code: null, timeout: true }, TMO], [{ code: null, timeout: false }, UNR], [null, UNR], [{ code: 401 }, U401],
  [{ code: 500 }, H500], [{ code: 503 }, E(503, "relay state unavailable (HTTP 503)")],
  [{ code: 200, body: B("R1") }, L.normalizeRelays(B("R1"))], [{ code: 200, body: null }, L.normalizeRelays(null)],
];
out.ages = [0, 3, 59, 60, 3599, 3600, 86399, 86400, null].map((a) => [a, L.fmtAge(a)]);
fs.writeFileSync(new URL("relays-golden.json", FIX), JSON.stringify(out, null, 1) + "\n");
console.log("wrote relays-golden.json");
