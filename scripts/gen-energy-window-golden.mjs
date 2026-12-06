#!/usr/bin/env node
/**
 * v1.91: writes scripts/fixtures/energy-window-golden.json from the REAL web model
 * (magneto-web lib/energy-window.mjs at 70fe70b33f768ca21f771293bef1182ec3ce761f).
 * Usage (never CI): TZ=UTC node scripts/gen-energy-window-golden.mjs --web=<absolute magneto-web tree>
 * Imports only lib/energy-window.mjs and what it imports. No network, no token.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

if (process.env.TZ !== "UTC") {
  console.log("gen-energy-window-golden: run with TZ=UTC");
  process.exit(2);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv.find((a) => a.startsWith("--web="));
if (!arg) { console.log("gen-energy-window-golden: --web=<dir> is required"); process.exit(2); }
const WEB = path.resolve(arg.slice("--web=".length));
const WEB_SHA = "70fe70b33f768ca21f771293bef1182ec3ce761f";
const libPath = path.join(WEB, "lib/energy-window.mjs");
const libText = fs.readFileSync(libPath, "utf8").replace(/\r\n/g, "\n");
const W = await import(pathToFileURL(libPath).href);
const FIX = ["ok-last-month", "ok-zero", "ok-tenths", "partial-late-end", "partial-late-start", "partial-late-both", "pending-this-month-open", "pending-end-yesterday-no-today", "pending-future", "unknown-missing-start", "unknown-decreased"];
const fx = (n) => JSON.parse(fs.readFileSync(path.join(HERE, "fixtures/energy-window-bodies", n + ".json"), "utf8"));
const DAYS = ["2026-12-01", "2026-12-02", "2026-12-06", "2026-12-08", "2026-01-01", "2028-03-01", "2026-11-15", "2026-02-01", "2026-03-01", "2024-02-29", "2026-07-01", "2026-10-25", "2025-12-31", "2026-06-15"];

function cardOf(body, today) {
  const day = today || body.today;
  let s = W.stepEnergyWindow(W.createEnergyWindowState(), { type: "loading", presets: W.presets(day), today: day, selected: "lastMonth", start: body.start, end: body.end });
  s = W.stepEnergyWindow(s, { type: "result", input: { ok: true, body: W.pickEnergyWindow(body) }, start: body.start, end: body.end });
  return W.buildEnergyWindowCard(s);
}

const inputs = {};
const picks = {};
const cards = {};
for (const n of FIX) {
  const b = fx(n);
  inputs[n] = W.normalizeEnergyWindow(b, { start: b.start, end: b.end });
  picks[n] = W.pickEnergyWindow(b);
  cards[n] = cardOf(b);
}
const presets = {};
for (const d of DAYS) presets[d] = W.presets(d);
const idle = W.buildEnergyWindowCard(W.createEnergyWindowState());
const loadingDay = "2026-12-06";
const set = W.presets(loadingDay);
const loading = W.buildEnergyWindowCard(W.stepEnergyWindow(W.createEnergyWindowState(), {
  type: "loading", presets: set, today: loadingDay, selected: "lastMonth", start: set.lastMonth.start, end: set.lastMonth.end,
}));
const out = {
  web_sha: WEB_SHA,
  web_lib_sha256: crypto.createHash("sha256").update(libText).digest("hex"),
  web_caption: W.CAPTION,
  web_skew: (libText.match(/var SKEW_PREFIX = "((?:\\.|[^"\\])*)"/) || [])[1],
  inputs, picks, cards, presets,
  scenarios: { idle, loading },
};
const dest = path.join(HERE, "fixtures/energy-window-golden.json");
fs.writeFileSync(dest, JSON.stringify(out) + "\n");
console.log("wrote " + dest + " bytes " + fs.statSync(dest).size);
