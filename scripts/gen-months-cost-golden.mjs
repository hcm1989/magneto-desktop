#!/usr/bin/env node
/**
 * v1.88: writes scripts/fixtures/months-cost-golden.json from the REAL web model (magneto-web lib/months-cost.mjs at the
 * pinned web sha) so the desktop card can be checked against it (check-months-cost.mjs MC16) and the Rust pick against
 * the web pick (cargo months_cost_tests::pick_equals_the_web_pick). r2 adds `texts` (the 11 user-visible texts) and
 * `scenarios` (web cards for loading, every error, kept, dropped and stale states, built by the real web model).
 * Usage (box or Helder, never CI): TZ=UTC node scripts/gen-months-cost-golden.mjs --web=<absolute magneto-web tree>
 * It imports only lib/months-cost.mjs (and what that file imports) from the web tree. No network, no token.
 * The golden is made under TZ=UTC; its one local-clock string (HH:MM:SS of the wall ms) is listed so the check can
 * re-derive it in any zone.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL, fileURLToPath } from "node:url";

if (new Date().getTimezoneOffset() !== 0 || process.env.TZ !== "UTC") {
  console.log("gen-months-cost-golden: run with TZ=UTC");
  process.exit(2);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv.find((a) => a.startsWith("--web="));
if (!arg) { console.log("gen-months-cost-golden: --web=<dir> is required"); process.exit(2); }
const WEB = path.resolve(arg.slice(6));
const WEB_SHA = "77100494ddbe0b3641000a3a1d695cdfa49f9c59";
const libPath = path.join(WEB, "lib/months-cost.mjs");
const W = await import(pathToFileURL(libPath).href);
const fx = (n) => JSON.parse(fs.readFileSync(path.join(HERE, "fixtures/months-cost-bodies", n + ".json"), "utf8"));
const FIX = ["ok", "mixed", "pending", "young", "priced-2", "mid-month"];

const raw = {};
for (const n of FIX) raw[n] = fx(n);
const hostile = fx("mixed");
hostile.source = "<img src=x onerror=alert(1)>";
hostile.tz = "/var/lib/magneto-api/energy.db";
hostile.extra = "drop-me";
hostile.prices.rounding = "<script>alert(1)</script>";
hostile.snapshots.retention_days = "/var/lib/x";
hostile.totals.note = "<script>x</script>";
const unk = hostile.months.map((r, i) => (r.status === "unknown" ? i : -1)).filter((i) => i >= 0);
hostile.months[unk[0]].reason = "<img src=x onerror=alert(9)> /var/lib/magneto-api/energy.db";
hostile.months[unk[1]].reason = "constructor";
hostile.months[0].src = "/var/lib/x";
raw.hostile = hostile;
const pendReason = fx("pending");
pendReason.months[pendReason.months.findIndex((r) => r.status === "pending")].reason = "missing snapshot";
raw["pending-reason"] = pendReason;
const decreased = fx("mixed");
decreased.months[decreased.months.findIndex((r) => r.status === "unknown")].reason = "counter decreased";
raw.decreased = decreased;

const picks = {};
for (const [k, v] of Object.entries(raw)) picks[k] = W.pickMonthsCost(v);

const CLOCK = { mono: 1000, wall: Date.UTC(2026, 11, 1, 12, 0, 0) };
const hms = new Date(CLOCK.wall).toISOString().slice(11, 19);
const cards = {};
for (const k of Object.keys(raw)) {
  const s = W.stepMonthsCost(null, { ok: true, body: picks[k] }, CLOCK);
  cards[k] = W.buildMonthsCostCard(s, CLOCK.mono);
}
const good = W.stepMonthsCost(null, { ok: true, body: picks.ok }, CLOCK);
cards["ok-stale"] = W.buildMonthsCostCard(good, CLOCK.mono + W.STALE_MS + 1000);
const kept = W.stepMonthsCost(good, null, { mono: CLOCK.mono + 300000, wall: CLOCK.wall + 300000 });
cards["ok-kept"] = W.buildMonthsCostCard(kept, CLOCK.mono + 300000);
let drop = W.stepMonthsCost(kept, null, { mono: CLOCK.mono + 600000, wall: CLOCK.wall + 600000 });
drop = W.stepMonthsCost(drop, null, { mono: CLOCK.mono + 900000, wall: CLOCK.wall + 900000 });
cards["ok-dropped"] = W.buildMonthsCostCard(drop, CLOCK.mono + 900000);

// v1.88 r2 (M-2): the web card for every user-visible text. Each scenario is a list of polls; a poll holds the web input
// (what the web card receives, built here by the REAL web mapMonthsCostHttp / catchMonthsCost / normalizeMonthsCost) and the
// desktop invoke value (what Rust returns for the same event). A poll with "pick" is a good body (by name in picks / bad_picks).
const E = await import(pathToFileURL(path.join(WEB, "lib/errtext.mjs")).href);
const badsum = fx("mixed");
const iP = badsum.months.findIndex((r) => r.total_eur !== null);
badsum.months[iP].total_eur = Math.round(badsum.months[iP].total_eur * 100 + 1) / 100;
const schema2 = fx("ok");
schema2.schema_version = 2;
const bad_picks = { badsum: W.pickMonthsCost(badsum), schema2: W.pickMonthsCost(schema2) };
const timeoutErr = Object.assign(new Error("aborted"), { name: "TimeoutError" });
const R = (reason, code = null) => ({ code, body: null, reason });
const ev = {
  good: { web: { ok: true, pick: "ok" }, desk: { code: 200, pick: "ok", reason: null } },
  e401: { web: W.mapMonthsCostHttp(401), desk: R("unauthorized", 401) },
  tokenUnset: { web: { ok: false, code: 0, kind: "token_unset" }, desk: R("token_unset") },
  e404: { web: W.mapMonthsCostHttp(404), desk: R("not_found", 404) },
  e422: { web: W.mapMonthsCostHttp(422), desk: R("http_error", 422) },
  e500: { web: W.mapMonthsCostHttp(500), desk: R("http_error", 500) },
  e502: { web: W.mapMonthsCostHttp(502), desk: R("http_error", 502) },
  e504: { web: W.mapMonthsCostHttp(504), desk: R("http_error", 504) },
  wait: { web: W.mapMonthsCostHttp(503, "no energy snapshots yet"), desk: R("wait", 503) },
  tz: { web: W.mapMonthsCostHttp(503, "timezone unavailable"), desk: R("tz", 503) },
  e503: { web: W.mapMonthsCostHttp(503, "something else"), desk: R("http_error", 503) },
  timeout: { web: { ok: false, code: 0, error: W.catchMonthsCost(timeoutErr, false) }, desk: R("timeout") },
  unreachable: { web: { ok: false, code: 0, error: W.catchMonthsCost(new Error("fetch failed"), false) }, desk: R("unreachable") },
  badJson: { web: { ok: false, code: 200, error: W.E_BAD }, desk: R("bad_json", 200) },
  badSum: { web: W.normalizeMonthsCost(badsum), desk: { code: 200, pick: "badsum", reason: null } },
  schema2: { web: W.normalizeMonthsCost(schema2), desk: { code: 200, pick: "schema2", reason: null } },
};
const at = (dt) => ({ mono: CLOCK.mono + dt, wall: CLOCK.wall + dt });
const plan = [
  ["loading", []],
  ["e401", [["e401", 0]]], ["token-unset", [["tokenUnset", 0]]], ["e404", [["e404", 0]]], ["e422", [["e422", 0]]],
  ["e500", [["e500", 0]]], ["e502-no-data", [["e502", 0]]], ["wait", [["wait", 0]]], ["tz", [["tz", 0]]], ["e503-other", [["e503", 0]]],
  ["timeout-no-data", [["timeout", 0]]], ["unreachable-no-data", [["unreachable", 0]]], ["bad-json", [["badJson", 0]]],
  ["bad-payload-badsum", [["badSum", 0]]], ["schema-2", [["schema2", 0]]],
  ["good-then-401", [["good", 0], ["e401", 300000]]], ["good-then-token-unset", [["good", 0], ["tokenUnset", 300000]]],
  ["good-then-404", [["good", 0], ["e404", 300000]]], ["good-then-500", [["good", 0], ["e500", 300000]]],
  ["good-then-wait", [["good", 0], ["wait", 300000]]], ["good-then-tz", [["good", 0], ["tz", 300000]]],
  ["good-then-bad-json", [["good", 0], ["badJson", 300000]]], ["good-then-badsum", [["good", 0], ["badSum", 300000]]],
  ["good-then-schema-2", [["good", 0], ["schema2", 300000]]],
  ["kept-502", [["good", 0], ["e502", 300000]]], ["kept-503-other", [["good", 0], ["e503", 300000]]], ["kept-504", [["good", 0], ["e504", 300000]]],
  ["kept-timeout", [["good", 0], ["timeout", 300000]]], ["kept-unreachable", [["good", 0], ["unreachable", 300000]]],
  ["kept2-timeout", [["good", 0], ["timeout", 300000], ["timeout", 600000]]],
  ["dropped-timeout", [["good", 0], ["timeout", 300000], ["timeout", 600000], ["timeout", 900000]]],
  ["dropped-502", [["good", 0], ["e502", 300000], ["e502", 600000], ["e502", 900000]]],
  ["good-again-after-kept", [["good", 0], ["timeout", 300000], ["good", 600000]]],
];
const scenarios = plan.map(([name, polls]) => {
  let st = null;
  let last = 0;
  const steps = polls.map(([e, dt]) => {
    const w = ev[e].web.ok === true ? { ok: true, body: picks[ev[e].web.pick] } : ev[e].web;
    st = W.stepMonthsCost(st, w, at(dt));
    last = dt;
    return { dt, event: e, web: ev[e].web, desk: ev[e].desk };
  });
  const cardDt = last + (name === "good-again-after-kept" ? 0 : 1000);
  const card = W.buildMonthsCostCard(st || W.createMonthsCostState(), CLOCK.mono + cardDt);
  return { name, steps, card_dt: cardDt, card };
});
const texts = { UNAUTH: W.UNAUTH, TOKEN_UNSET: E.TOKEN_UNSET, E_OLD_API: W.E_OLD_API, E_BAD: W.E_BAD, E_SCHEMA: W.E_SCHEMA, E_TIMEOUT: W.E_TIMEOUT,
  E_UNREACH: W.E_UNREACH, E_WAIT: W.E_WAIT, E_TZ: W.E_TZ, LOADING: W.LOADING, STALE_PILL: W.STALE_PILL };

const libSha = crypto.createHash("sha256").update(fs.readFileSync(libPath, "utf8").replace(/\r\n/g, "\n")).digest("hex");
const out = { web_sha: WEB_SHA, web_lib_sha256_lf: libSha, clock: CLOCK, utc_hms: hms, web_local_label: " (this browser)", raw, picks, cards, texts, bad_picks, scenarios };
const file = path.join(HERE, "fixtures/months-cost-golden.json");
fs.writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log("gen-months-cost-golden: web " + WEB_SHA + " lib sha256(lf) " + libSha + " raw " + Object.keys(raw).length + " cards " + Object.keys(cards).length + " scenarios " + scenarios.length + " texts " + Object.keys(texts).length);
console.log("gen-months-cost-golden: wrote " + path.relative(path.join(HERE, ".."), file) + " sha256 " + crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"));
