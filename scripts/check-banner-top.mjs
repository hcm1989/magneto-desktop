#!/usr/bin/env node
/**
 * CI: v0.88 offline banner on top — host between the Refresh toolbar and #cockpit-cards (outside
 * every device group), no auto-open, no data-offline-alert, always-mounted polite live region that
 * takes ZERO space when empty (Benje), identical text → no DOM write. Runs the REAL index.html
 * scripts incl. main.js (scripts/main-harness.mjs, fake timers). v0.87 logic unchanged.
 * Failures are collected (named FAIL lines) so a run on main reports behaviour, not a crash.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRealMain } from "./main-harness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
let n = 0;
const fails = [];
function assert(cond, msg) {
  n++;
  if (!cond) {
    fails.push(msg);
    console.error("FAIL:", msg);
  }
}
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const html = read("src/index.html");

// --- Placement in the real index.html ---
const iBanner = html.indexOf('id="offline-banner"');
const iRefresh = html.indexOf('id="refresh"');
const iCards = html.indexOf('<div id="cockpit-cards">');
const iGroup = html.indexOf('<details class="mg-group"');
assert((html.match(/id="offline-banner"/g) || []).length === 1, "exactly one banner host");
assert(iBanner > iRefresh && iRefresh > 0, "banner below the Refresh toolbar");
assert(iBanner > 0 && iBanner < iCards, "banner before #cockpit-cards (outside dim + silent filters)");
assert(iBanner < iGroup, "banner outside every device group");
assert(/id="energy-days"><\/div>\s*<p id="ingest-health">/.test(html), "old in-card spot removed: ingest line alone");
assert(html.includes("<title>Magneto — v0.16.0</title>") && read("src-tauri/tauri.conf.json").includes('"title": "Magneto — v0.16.0"'), "titles v1.52");

// --- Silent / dim CSS: nothing targets the banner; filters scoped to .mission / #cockpit-cards ---
const style = (html.match(/<style>[\s\S]*?<\/style>/) || [""])[0];
assert(!html.includes("data-offline-alert") && !fs.readFileSync(path.join(root, "src/main.js"), "utf8").includes("data-offline-alert"), "no card-level data-offline-alert opt-out (CSS or main.js)");
const filterRules = style.split("\n").filter((l) => /silent-cockpit|\.dim\b/.test(l) && /filter:\s*saturate|opacity:\s*0\.45/.test(l));
assert(filterRules.length >= 3 && filterRules.every((l) => /\.mission|#cockpit-cards/.test(l)), "silent/dim rules only hit .mission / #cockpit-cards");

// --- Real main.js run ---
const live = { a: 5, dht: 5, st: "online", fail: false };
const h = await loadRealMain(root, {
  invoke: async (cmd) => {
    if (cmd === "fetch_offline_status") {
      if (live.fail) throw new Error("unauthorized (check MAGNETO_API_TOKEN)");
      return { live_age_s: { power_w: live.a, voltage_v: live.a, current_a: live.a, frequency_hz: live.a, energy_wh: live.a, dht: live.dht }, sabretooth_status: live.st };
    }
    throw new Error(cmd + " (FastAPI 503)");
  },
});
const host = h.els["offline-banner"];
const C = "fetch_offline_status";
assert(host.parent === h.mainEl, "harness: host hangs off <main>, not the Mystique section");
// a11y + zero space as mounted (before any poll)
assert(host.attrs.role === "status" && host.attrs["aria-live"] === "polite" && host.attrs["aria-atomic"] === "true", "mounted: role=status aria-live=polite aria-atomic");
assert(!host.hidden && !("hidden" in host.attrs), "mounted: not hidden (live region stays in the a11y tree)");
const zero = (el) => el.style.height === "0" && el.style.margin === "0" && el.style.padding === "0";
assert(zero(host), "mounted empty: ZERO space (height/margin/padding 0)");

await h.boot();
assert(h.count(C) === 1, "boot: 1 offline poll");
assert(host.text === "" && zero(host) && host.getAttribute("data-empty") === "1" && !host.hidden, "online: empty, zero space, still mounted");
const w0 = host.writes || 0;
await h.advance(90_000);
assert(h.count(C) === 4, "30 s chain unchanged (boot + 3)");
assert((host.writes || 0) === w0, "identical text → no DOM write (no re-announce)");

// raise with the Mystique group collapsed by the user
h.mystiqueGroup.open = false;
live.a = 250;
await h.advance(60_000);
assert(host.text === "Mystique offline 4 min", `raise after 2 bad polls (got '${host.text}')`);
assert(h.mystiqueGroup.open === false, "no auto-open of the collapsed Mystique group");
assert(h.section.getAttribute("data-offline-alert") === null, "no data-offline-alert on the card");
assert(!zero(host) && host.getAttribute("data-empty") === null && host.style.margin === "-0.25rem 0 0.75rem", "visible: takes its one line");
assert(host.children.filter((c) => c.style.color === "#f0d78c").map((c) => c.textContent).join("|") === "offline 4 min", "only 'offline 4 min' is amber");
const w1 = host.writes;
live.a = 270;
await h.advance(30_000);
assert(host.writes === w1, "same text on the next poll → no DOM write");
live.fail = true;
await h.advance(30_000);
assert(host.text === "Mystique offline 4 min · status unavailable", "401: frozen + 'status unavailable'");
live.fail = false;
live.a = 30;
await h.advance(30_000);
assert(host.text === "" && zero(host) && !host.hidden, "clear: back to zero space, still mounted");
await h.clickRefresh();
assert(h.count(C) === 10, "Refresh still fetches the banner");
assert(h.htmlWrites.length === 0, "no innerHTML writes");

// v0.87 logic unchanged (regression guard on the real offline.js)
const OB = h.ctx.OfflineBanner;
const ages = (m, dht = 5) => ({ power_w: m, voltage_v: m, current_a: m, frequency_hz: m, energy_wh: m, dht });
const ok = (lv, st = "online") => ({ ok: true, live_age_s: lv, sabretooth_status: st });
const run = (inputs, s = OB.createOfflineState()) => inputs.reduce((a, i) => OB.stepOffline(a, i), s);
const up = run([ok(ages(120)), ok(ages(240))]);
assert(run([ok(ages(90))], up).mystique.offline && !run([ok(ages(59))], up).mystique.offline, "v0.87: 60/120 hysteresis");
assert(OB.mystiqueAge({ power_w: 900, voltage_v: 3 }) === 3, "v0.87: freshest Mystique leaf");
const s503 = run([ok(ages(5, 200), null), ok(ages(5, 230), null)]);
assert(s503.sabretooth.offline && !run([ok(ages(5, 10), null)], s503).sabretooth.offline, "v0.87.1: st-null clear fix");

const pkg = JSON.parse(read("package.json") || "{}");
assert(pkg.version === "0.16.0" && /^version = "0\.16\.0"$/m.test(read("src-tauri/Cargo.toml")), "versions stay 0.16.0");
assert(read(".github/workflows/ci.yml").includes("node scripts/check-banner-top.mjs"), "CI runs check-banner-top");

if (fails.length) {
  console.error(`check-banner-top: ${fails.length} of ${n} asserts FAILED`);
  process.exit(1);
}
console.log(`OK check-banner-top.mjs (${n} asserts)`);
