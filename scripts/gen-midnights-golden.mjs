#!/usr/bin/env node
/**
 * v1.85: writes scripts/fixtures/midnights-golden.json from the REAL web model (magneto-web lib/midnights.mjs at the
 * pinned web sha) so the desktop card can be checked byte-for-byte against it (check-midnights.mjs DM3).
 * Usage (box or Helder, never CI): TZ=UTC node scripts/gen-midnights-golden.mjs --web=<absolute magneto-web tree>
 * It imports only lib/midnights.mjs (and what that file imports) from the web tree. No network, no token.
 * The golden is made under TZ=UTC; its local-clock strings (HH:MM:SS of a wall ms) are listed per case so the
 * check can re-derive them in any zone.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";

if (new Date().getTimezoneOffset() !== 0 || process.env.TZ !== "UTC") {
  console.log("gen-midnights-golden: run with TZ=UTC");
  process.exit(2);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv.find((a) => a.startsWith("--web="));
if (!arg) { console.log("gen-midnights-golden: --web=<dir> is required"); process.exit(2); }
const WEB = path.resolve(arg.slice(6));
const WEB_SHA = "b1a538583986e3361786a8ac65f1747f67c1c6f4";
const libPath = path.join(WEB, "lib/midnights.mjs");
const W = await import(pathToFileURL(libPath).href);
const fx = (n) => JSON.parse(fs.readFileSync(path.join(HERE, "fixtures/midnights-bodies", n + ".json"), "utf8"));

const raw = { ok: fx("ok"), fresh: fx("fresh"), empty: fx("empty-window") };
const hostile = fx("ok");
hostile.source = "<img src=x onerror=alert(1)>";
hostile.tz = "/var/lib/magneto-api/midnights.db";
hostile.path = "/var/lib/magneto-api/midnights.db";
hostile.extra = "drop-me";
hostile.stored.retention_days = "<script>alert(1)</script>";
hostile.totals.note = "<script>x</script>";
hostile.days[30].src = "/var/lib/x";
raw.hostile = hostile;
const badshape = fx("ok"); badshape.days = badshape.days.slice(1);
const schema2 = fx("ok"); schema2.schema_version = 2;
const gap = fx("ok"); gap.days[3].date = "2026-11-03";
const tot = fx("ok"); tot.totals.late = 0;

const picks = {};
for (const k of Object.keys(raw)) picks[k] = W.pickMidnights(raw[k]);
const okIn = (k) => ({ ok: true, body: picks[k] });
const E = (code, error) => ({ ok: false, code, error });
const IN = {
  ok: okIn("ok"), fresh: okIn("fresh"), empty: okIn("empty"), hostile: okIn("hostile"),
  wait: W.mapMidnightsHttp(503, "no energy snapshots yet"),
  tz: W.mapMidnightsHttp(503, "timezone unavailable"),
  unauth: W.mapMidnightsHttp(401),
  notfound: W.mapMidnightsHttp(404),
  h422: W.mapMidnightsHttp(422), h500: W.mapMidnightsHttp(500), h502: W.mapMidnightsHttp(502),
  h503: W.mapMidnightsHttp(503, "unavailable"), h504: W.mapMidnightsHttp(504),
  badjson: E(200, W.E_BAD),
  badshape: W.normalizeMidnights(badshape), schema2: W.normalizeMidnights(schema2),
  gap: W.normalizeMidnights(gap), totals: W.normalizeMidnights(tot),
  timeout: E(0, W.catchMidnights(Object.assign(new Error("t"), { name: "TimeoutError" }), false)),
  down: E(0, W.catchMidnights(new Error("ECONNREFUSED"), false)),
  token: { ok: false, code: 0, kind: "token_unset" },
  invokeNull: null,
};
// Every reachable Rust reason, and what web's proxy returns for the same upstream answer (DM1 maps one to the other).
const RUST = [
  [{ code: 200, body: "ok", reason: null }, "ok"],
  [{ code: 200, body: "fresh", reason: null }, "fresh"],
  [{ code: 200, body: "empty", reason: null }, "empty"],
  [{ code: 200, body: "hostile", reason: null }, "hostile"],
  [{ code: 503, body: null, reason: "wait" }, "wait"],
  [{ code: 503, body: null, reason: "tz" }, "tz"],
  [{ code: 401, body: null, reason: "unauthorized" }, "unauth"],
  [{ code: 404, body: null, reason: "not_found" }, "notfound"],
  [{ code: 422, body: null, reason: "http_error" }, "h422"],
  [{ code: 500, body: null, reason: "http_error" }, "h500"],
  [{ code: 502, body: null, reason: "http_error" }, "h502"],
  [{ code: 503, body: null, reason: "http_error" }, "h503"],
  [{ code: 504, body: null, reason: "http_error" }, "h504"],
  [{ code: 200, body: null, reason: "bad_json" }, "badjson"],
  [{ code: 200, body: null, reason: "bad_payload" }, "badjson"],
  [{ code: null, body: null, reason: "timeout" }, "timeout"],
  [{ code: null, body: null, reason: "unreachable" }, "down"],
  [{ code: null, body: null, reason: "token_unset" }, "token"],
];

const T0 = Date.UTC(2026, 11, 1, 12, 0, 5); // 12:00:05 UTC: the only HH:MM:SS a card here can show
const step = (i) => ({ mono: 1000 + i * 300000, wall: T0 + i * 300000 });
const SEQS = {
  loading: [],
  ok: ["ok"], fresh: ["fresh"], empty: ["empty"], hostile: ["hostile"],
  wait: ["wait"], tz: ["tz"], unauth: ["unauth"], token: ["token"], notfound: ["notfound"],
  h422: ["h422"], h500: ["h500"], badjson: ["badjson"], badshape: ["badshape"], schema2: ["schema2"], gap: ["gap"], totals: ["totals"],
  down: ["down"], timeout: ["timeout"], invokeNull: ["invokeNull"],
  kept1: ["ok", "down"], kept2: ["ok", "down", "down"], kept3: ["ok", "down", "down", "down"], keptDrop: ["ok", "down", "down", "down", "down"],
  keptTimeout: ["ok", "timeout"], kept502: ["ok", "h502"], kept503: ["ok", "h503"], kept504: ["ok", "h504"], keptNull: ["ok", "invokeNull"],
  keptFresh: ["fresh", "down"], emptyKept: ["empty", "down"],
  okThenWait: ["ok", "wait"], okThenTz: ["ok", "tz"], okThenBad: ["ok", "badshape"], okThenToken: ["ok", "token"], okThen404: ["ok", "notfound"],
  okThen401: ["ok", "unauth"], unauthThenDown: ["ok", "unauth", "down"], recover: ["ok", "down", "fresh"], keptThenWait: ["ok", "down", "wait"],
};
const HMS = (ms) => new Date(ms).toISOString().slice(11, 19);
const cases = {};
for (const [name, seq] of Object.entries(SEQS)) {
  let s = W.createMidnightsState();
  const walls = [];
  for (let i = 0; i < seq.length; i++) { const now = step(i); walls.push(now.wall); s = W.stepMidnights(s, IN[seq[i]], now); }
  const nowMono = 1000 + Math.max(0, seq.length - 1) * 300000;
  cases[name] = { seq, card: W.buildMidnightsCard(s, nowMono), clock: HMS(T0) };
}
const libBytes = fs.readFileSync(libPath);
const out = {
  note: "Generated by scripts/gen-midnights-golden.mjs from magneto-web lib/midnights.mjs. Do not hand-edit.",
  web_sha: WEB_SHA,
  web_lib_sha256: crypto.createHash("sha256").update(libBytes).digest("hex"),
  t0: T0, step_ms: 300000, mono0: 1000,
  raw, picks, inputs: IN, rust: RUST, cases,
};
// One line per top-level key and per case (diff-friendly, no indentation noise).
const lines = [];
for (const [k, v] of Object.entries(out)) {
  if (k !== "cases") { lines.push(JSON.stringify(k) + ": " + JSON.stringify(v)); continue; }
  const cl = Object.entries(v).map(([n, c]) => "  " + JSON.stringify(n) + ": " + JSON.stringify(c));
  lines.push('"cases": {\n' + cl.join(",\n") + "\n }");
}
fs.writeFileSync(path.join(HERE, "fixtures/midnights-golden.json"), "{\n " + lines.join(",\n ") + "\n}\n");
console.log("gen-midnights-golden: " + Object.keys(cases).length + " cases, " + RUST.length + " rust reasons, web lib sha256 " + out.web_lib_sha256);
