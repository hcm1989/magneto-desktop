#!/usr/bin/env node
/**
 * CI: v1.66 Mystique energy months. No deps. Optional argv[2] is the repo root
 * (default: this repo) so the same script can be pointed at base 074a58d2.
 * N0 reads fixtures beside this script. Behaviour rows fail when
 * src/energy-months.js is absent.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRealMain } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, ".."));
const FX = path.join(HERE, "fixtures", "energy-months-bodies");
const CONTINUITY_SHA = "5a057be5a72bae1be95a7b72f92f55d740f01a0ee93eeb5156ba7d51217a7e5f";
const ENERGY_COST_SHA = "56b75801f72c960f666efb9a66bd2ad203c6ee7c469b875fc28d04e7f2e3e796";
const ENERGY_BLOCK_SHA = "b7552e777359ed78b9e415829200d088012abd9b31394364b10f221befa30ec6";
const CONTINUITY_BLOCK_SHA = "4348db667d30493cd60bbd77c9bf2380ba81808a54cb5c8ab397364a4269ca97";
const LOCK_SHA = "7bc73f2954bcc6e3beed40c63b252cdf70db052e5fd00b0086e25c02e6de1a80";
const BODIES = [
  "ok.json", "partial.json", "missing.json", "decreased.json", "pending.json",
  "cur-missing.json", "first-after-snap.json", "whole-kwh.json", "today-missing.json",
  "dst.json", "young.json", "len13.json",
];
const GOLDEN = {"cur-missing.json":{"ok":true,"footer":"10 ok · 2 unknown · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"unknown · missing snapshot","aria":"Oct 2026, unknown · missing snapshot","mark":"—","tick":"Oct","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-10","heading":"Oct 2026"},{"title":"unknown · missing snapshot","aria":"Nov 2026, unknown · missing snapshot","mark":"—","tick":"Nov","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-11","heading":"Nov 2026"}]},"decreased.json":{"ok":true,"footer":"10 ok · 1 unknown · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":51.3249947000212,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":52.936188255246975,"month":"2026-01","heading":"Jan 2026"},{"title":"unknown · counter decreased","aria":"Feb 2026, unknown · counter decreased","mark":"—","tick":"Feb","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 471.7 kWh · 31 days","aria":"Mar 2026, 471.7 kWh, ok","mark":"471.7","tick":"Mar","slot":"solid","status":"ok","heightPct":100,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":52.57578969684121,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":50.73139707441171,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":53.36018655925376,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":50.286198855204574,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":53.572185711257156,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":50.41339834640661,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":52.3001907992368,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":13.186347254610983,"month":"2026-11","heading":"Nov 2026"}]},"dst.json":{"ok":true,"footer":"11 ok · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":24.614166996438467,"month":"2026-11","heading":"Nov 2026"}]},"first-after-snap.json":{"ok":true,"footer":"11 ok · 1 in progress · as of 00:30","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 0.0 kWh so far · 0 of 30 days","aria":"Nov 2026, 0.0 kWh, in progress","mark":"0.0","tick":"Nov","slot":"progress","status":"in_progress","heightPct":0,"month":"2026-11","heading":"Nov 2026"}]},"len13.json":{"ok":false,"error":"energy months unavailable (bad payload)"},"missing.json":{"ok":true,"footer":"9 ok · 2 unknown · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"unknown · missing snapshot","aria":"May 2026, unknown · missing snapshot","mark":"—","tick":"May","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-05","heading":"May 2026"},{"title":"unknown · missing snapshot","aria":"Jun 2026, unknown · missing snapshot","mark":"—","tick":"Jun","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":24.614166996438467,"month":"2026-11","heading":"Nov 2026"}]},"ok.json":{"ok":true,"footer":"11 ok · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":24.614166996438467,"month":"2026-11","heading":"Nov 2026"}]},"partial.json":{"ok":true,"footer":"9 ok · 2 partial · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · partial (late snapshot)","aria":"Sep 2026, 237.8 kWh, partial","mark":"237.8","tick":"Sep","slot":"partial","status":"partial","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · partial (late snapshot)","aria":"Oct 2026, 246.7 kWh, partial","mark":"246.7","tick":"Oct","slot":"partial","status":"partial","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":24.614166996438467,"month":"2026-11","heading":"Nov 2026"}]},"pending.json":{"ok":true,"footer":"10 ok · 2 pending · as of 00:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"pending · waiting for the 1 Nov reading","aria":"Oct 2026, pending · waiting for the 1 Nov reading","mark":"—","tick":"Oct","slot":"pending","status":"pending","heightPct":null,"month":"2026-10","heading":"Oct 2026"},{"title":"pending · waiting for the 1 Nov reading","aria":"Nov 2026, pending · waiting for the 1 Nov reading","mark":"—","tick":"Nov","slot":"pending","status":"pending","heightPct":null,"month":"2026-11","heading":"Nov 2026"}]},"today-missing.json":{"ok":true,"footer":"11 ok · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.80530273051049,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.81282152750298,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.19667590027701,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":97.07162643450732,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.14008705975465,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.69726948951327,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.60427384250099,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.86624455876533,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":100,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":94.10368025326476,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 246.7 kWh · 31 days","aria":"Oct 2026, 246.7 kWh, ok","mark":"246.7","tick":"Oct","slot":"solid","status":"ok","heightPct":97.62564305500594,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 46.4 kWh so far · 6 of 30 days","aria":"Nov 2026, 46.4 kWh, in progress","mark":"46.4","tick":"Nov","slot":"progress","status":"in_progress","heightPct":18.361693707954096,"month":"2026-11","heading":"Nov 2026"}]},"whole-kwh.json":{"ok":true,"footer":"11 ok · 1 in progress · as of 12:00","historyNote":null,"flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"Dec 2025 · 242.1 kWh · 31 days","aria":"Dec 2025, 242.1 kWh, ok","mark":"242.1","tick":"Dec","slot":"solid","status":"ok","heightPct":95.69169960474309,"month":"2025-12","heading":"Dec 2025"},{"title":"Jan 2026 · 249.7 kWh · 31 days","aria":"Jan 2026, 249.7 kWh, ok","mark":"249.7","tick":"Jan 26","slot":"solid","status":"ok","heightPct":98.69565217391305,"month":"2026-01","heading":"Jan 2026"},{"title":"Feb 2026 · 225.4 kWh · 28 days","aria":"Feb 2026, 225.4 kWh, ok","mark":"225.4","tick":"Feb","slot":"solid","status":"ok","heightPct":89.0909090909091,"month":"2026-02","heading":"Feb 2026"},{"title":"Mar 2026 · 245.3 kWh · 31 days","aria":"Mar 2026, 245.3 kWh, ok","mark":"245.3","tick":"Mar","slot":"solid","status":"ok","heightPct":96.95652173913044,"month":"2026-03","heading":"Mar 2026"},{"title":"Apr 2026 · 248.0 kWh · 30 days","aria":"Apr 2026, 248.0 kWh, ok","mark":"248.0","tick":"Apr","slot":"solid","status":"ok","heightPct":98.02371541501977,"month":"2026-04","heading":"Apr 2026"},{"title":"May 2026 · 239.3 kWh · 31 days","aria":"May 2026, 239.3 kWh, ok","mark":"239.3","tick":"May","slot":"solid","status":"ok","heightPct":94.58498023715416,"month":"2026-05","heading":"May 2026"},{"title":"Jun 2026 · 251.7 kWh · 30 days","aria":"Jun 2026, 251.7 kWh, ok","mark":"251.7","tick":"Jun","slot":"solid","status":"ok","heightPct":99.48616600790513,"month":"2026-06","heading":"Jun 2026"},{"title":"Jul 2026 · 237.2 kWh · 31 days","aria":"Jul 2026, 237.2 kWh, ok","mark":"237.2","tick":"Jul","slot":"solid","status":"ok","heightPct":93.75494071146244,"month":"2026-07","heading":"Jul 2026"},{"title":"Aug 2026 · 252.7 kWh · 31 days","aria":"Aug 2026, 252.7 kWh, ok","mark":"252.7","tick":"Aug","slot":"solid","status":"ok","heightPct":99.88142292490119,"month":"2026-08","heading":"Aug 2026"},{"title":"Sep 2026 · 237.8 kWh · 30 days","aria":"Sep 2026, 237.8 kWh, ok","mark":"237.8","tick":"Sep","slot":"solid","status":"ok","heightPct":93.99209486166008,"month":"2026-09","heading":"Sep 2026"},{"title":"Oct 2026 · 253.0 kWh · 31 days","aria":"Oct 2026, 253.0 kWh, ok","mark":"253.0","tick":"Oct","slot":"solid","status":"ok","heightPct":100,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":24.584980237154152,"month":"2026-11","heading":"Nov 2026"}]},"young.json":{"ok":true,"footer":"11 unknown · 1 in progress · as of 12:00","historyNote":"history starts 15 Oct 2026","flat":false,"caption":"Calendar-month kWh from the API's Lisbon-midnight energy_wh snapshots. The current month runs to the last midnight, not live. No totals, no euros.","bars":[{"title":"unknown · missing snapshot","aria":"Dec 2025, unknown · missing snapshot","mark":"—","tick":"Dec","slot":"unknown","status":"unknown","heightPct":null,"month":"2025-12","heading":"Dec 2025"},{"title":"unknown · missing snapshot","aria":"Jan 2026, unknown · missing snapshot","mark":"—","tick":"Jan 26","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-01","heading":"Jan 2026"},{"title":"unknown · missing snapshot","aria":"Feb 2026, unknown · missing snapshot","mark":"—","tick":"Feb","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-02","heading":"Feb 2026"},{"title":"unknown · missing snapshot","aria":"Mar 2026, unknown · missing snapshot","mark":"—","tick":"Mar","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-03","heading":"Mar 2026"},{"title":"unknown · missing snapshot","aria":"Apr 2026, unknown · missing snapshot","mark":"—","tick":"Apr","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-04","heading":"Apr 2026"},{"title":"unknown · missing snapshot","aria":"May 2026, unknown · missing snapshot","mark":"—","tick":"May","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-05","heading":"May 2026"},{"title":"unknown · missing snapshot","aria":"Jun 2026, unknown · missing snapshot","mark":"—","tick":"Jun","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-06","heading":"Jun 2026"},{"title":"unknown · missing snapshot","aria":"Jul 2026, unknown · missing snapshot","mark":"—","tick":"Jul","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-07","heading":"Jul 2026"},{"title":"unknown · missing snapshot","aria":"Aug 2026, unknown · missing snapshot","mark":"—","tick":"Aug","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-08","heading":"Aug 2026"},{"title":"unknown · missing snapshot","aria":"Sep 2026, unknown · missing snapshot","mark":"—","tick":"Sep","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-09","heading":"Sep 2026"},{"title":"unknown · missing snapshot","aria":"Oct 2026, unknown · missing snapshot","mark":"—","tick":"Oct","slot":"unknown","status":"unknown","heightPct":null,"month":"2026-10","heading":"Oct 2026"},{"title":"Nov 2026 · 62.2 kWh so far · 8 of 30 days","aria":"Nov 2026, 62.2 kWh, in progress","mark":"62.2","tick":"Nov","slot":"progress","status":"in_progress","heightPct":100,"month":"2026-11","heading":"Nov 2026"}]}};

let failed = 0;
function ok(id, cond, msg) {
  const line = id + (cond ? " PASS " : " FAIL ") + msg;
  console.log(line);
  if (!cond) failed++;
}
function rd(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return null; }
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

const names = fs.existsSync(FX) ? fs.readdirSync(FX).sort() : [];
const jsons = names.filter((n) => n.endsWith(".json"));
const others = names.filter((n) => !n.endsWith(".json"));
ok("N0", jsons.length === 12 && jsons.join("\n") === BODIES.slice().sort().join("\n"), "bodies dir has exactly the 12 json files");
ok("N0", others.length === 2 && others.join(",") === "PROVENANCE.tsv,SHA256SUMS", "exactly SHA256SUMS and PROVENANCE.tsv beside the bodies, got " + others.join(","));
const sumsText = fs.existsSync(path.join(FX, "SHA256SUMS")) ? fs.readFileSync(path.join(FX, "SHA256SUMS"), "utf8") : "";
const provText = fs.existsSync(path.join(FX, "PROVENANCE.tsv")) ? fs.readFileSync(path.join(FX, "PROVENANCE.tsv"), "utf8") : "";
const sumNames = sumsText.split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/).pop());
ok("N0", sumNames.slice().sort().join("\n") === BODIES.slice().sort().join("\n") && sumNames.length === 12, "SHA256SUMS lists exactly the 12 bodies");
const provNames = provText.split("\n").filter((l) => l && !l.startsWith("name\t")).map((l) => l.split("\t")[0]);
const stems = BODIES.map((n) => n.replace(/\.json$/, ""));
ok("N0", provNames.slice().sort().join("\n") === stems.slice().sort().join("\n"), "PROVENANCE.tsv lists exactly the 12 bodies");
const bodies = {};
for (const name of BODIES) {
  const p = path.join(FX, name);
  if (!fs.existsSync(p)) { ok("N0", false, name + " missing"); continue; }
  const buf = fs.readFileSync(p);
  ok("N0", !buf.includes(13), name + " has 0 CR");
  const listed = sumsText.split("\n").find((l) => l.endsWith("  " + name) || l.endsWith(" " + name));
  const want = listed ? listed.split(/\s+/)[0] : "";
  ok("N0", want && sha(buf) === want, name + " sha256 matches SHA256SUMS");
  try { bodies[name] = JSON.parse(buf.toString("utf8")); } catch { bodies[name] = null; }
  ok("N0", bodies[name] != null, name + " parses");
}
ok("N0", bodies["dst.json"] && bodies["ok.json"] && sha(fs.readFileSync(path.join(FX, "dst.json"))) === sha(fs.readFileSync(path.join(FX, "ok.json"))), "dst.json equals ok.json on purpose");

const emSrc = rd("src/energy-months.js");
let EM = null;
if (emSrc) {
  const ctx = { console, performance: { now: () => 0 } };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.document = { createElement: () => ({}) };
  try {
    vm.createContext(ctx);
    vm.runInContext(emSrc, ctx, { filename: "energy-months.js" });
    EM = ctx.EnergyMonths;
  } catch (e) {
    ok("N1", false, "energy-months.js failed to load: " + (e && e.message));
  }
}
if (!EM) {
  for (const id of ["N1", "N2", "N3", "N4", "N5", "N6", "N7", "S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "D1"]) {
    ok(id, false, "energy-months.js absent");
  }
} else {
  function viewOf(name) { return EM.normalizeEnergyMonths(bodies[name], 12); }
  function linesOf(name) { return EM.energyMonthsLines(viewOf(name)); }
  const okView = viewOf("ok.json");
  const okLines = EM.energyMonthsLines(okView);
  ok("N1", okView.ok === true && okView.months.length === 12, "ok has 12 rows");
  ok("N1", okView.months.every((row, i) => i === 0 || row.month > okView.months[i - 1].month), "ok rows are oldest-first");
  ok("N1", okLines && okLines.bars[11].title === "Nov 2026 \u00b7 62.2 kWh so far \u00b7 8 of 30 days", "Nov 62.2 kWh so far, 8 of 30 days");
  ok("N1", okLines && okLines.bars[10].mark === "246.7", "Oct label 246.7");
  const expectOne = {
    "partial.json": "partial (late snapshot)",
    "missing.json": "unknown \u00b7 missing snapshot",
    "decreased.json": "unknown \u00b7 counter decreased",
    "pending.json": "pending \u00b7 waiting for the 1 Nov reading",
    "cur-missing.json": "unknown \u00b7 missing snapshot",
  };
  for (const [name, needle] of Object.entries(expectOne)) {
    const lines = linesOf(name);
    const hit = lines && lines.bars.some((b) => b.title.indexOf(needle) >= 0);
    ok("N2", !!hit, name + " shows " + needle);
  }
  const first = linesOf("first-after-snap.json");
  ok("N2", first && first.bars[11].title.indexOf("0.0 kWh so far") >= 0 && first.bars[11].title.indexOf("0 of 30 days") >= 0, "first-after-snap 0.0 and 0 of 30 days");
  const whole = linesOf("whole-kwh.json");
  ok("N2", whole && whole.bars[10].mark === "253.0" && whole.bars[10].title.indexOf("253.0") >= 0, "whole-kwh Oct label exactly 253.0");
  const today = linesOf("today-missing.json");
  ok("N2", today && today.bars[11].title === "Nov 2026 \u00b7 46.4 kWh so far \u00b7 6 of 30 days", "today-missing 46.4 and 6 of 30 days");
  const dst = viewOf("dst.json");
  const mar = dst.ok && dst.months.find((r) => r.month === "2026-03");
  const oct = dst.ok && dst.months.find((r) => r.month === "2026-10");
  ok("N2", mar && mar.days_in_month === 31 && oct && oct.days_in_month === 31, "dst Mar and Oct have 31 days");
  const young = linesOf("young.json");
  const youngUnknown = young && young.bars.filter((b) => b.status === "unknown").length;
  ok("N2", youngUnknown === 11 && young.historyNote === "history starts 15 Oct 2026", "young is 11 unknown plus history starts 15 Oct 2026");
  for (const name of BODIES) {
    if (name === "len13.json") continue;
    const v = viewOf(name);
    if (!v.ok) { ok("N2", false, name + " did not normalise"); continue; }
    for (const row of v.months) {
      const numeric = row.status === "ok" || row.status === "partial" || row.status === "in_progress";
      if (row.status === "unknown" || row.status === "pending") {
        ok("N2", row.kwh === null, name + " " + row.month + " " + row.status + " kwh is null");
      } else if (numeric) {
        ok("N2", typeof row.kwh === "number" && Number.isFinite(row.kwh) && row.kwh >= 0, name + " " + row.month + " kwh finite >= 0");
      } else ok("N2", false, name + " " + row.month + " unexpected status");
    }
  }
  const schema2 = JSON.parse(JSON.stringify(bodies["ok.json"]));
  schema2.schema_version = 2;
  const s2 = EM.normalizeEnergyMonths(schema2, 12);
  ok("N3", s2.ok === false && s2.error === EM.E_SCHEMA && EM.energyMonthsLines(s2) === null, "schema 2 is E_SCHEMA and has no numbers");
  const s0 = EM.normalizeEnergyMonths(Object.assign({}, bodies["ok.json"], { schema_version: 0 }), 12);
  ok("N3", s0.error === EM.E_SCHEMA, "schema 0 is E_SCHEMA");
  ok("N4", okView.months.length === 12 && okView.months_requested === 12, "length 12 equals requested");
  ok("N4", okView.months[11].month === okView.today.slice(0, 7), "last row is the current month");
  const allowed = { ok: 1, partial: 1, unknown: 1, pending: 1, in_progress: 1 };
  ok("N4", okView.months.every((r) => allowed[r.status]), "status is in the 5-set");
  const counted = okView.totals.months_ok + okView.totals.months_partial + okView.totals.months_unknown + okView.totals.months_pending + okView.totals.months_in_progress;
  ok("N4", counted === okView.months.length, "totals count the rows");
  const extra = JSON.parse(JSON.stringify(bodies["ok.json"]));
  extra.extra_field = "ignored";
  ok("N4", EM.normalizeEnergyMonths(extra, 12).ok === true, "extra fields are ignored");
  ok("N4", EM.normalizeEnergyMonths(bodies["len13.json"], 12).error === EM.E_BAD, "len13 asked as 12 is a bad payload");
  const PASS = [
    EM.E_TIMEOUT, EM.E_UNREACH, EM.E_BAD, EM.E_SCHEMA, EM.E_UNAUTH, EM.E_TOKEN, EM.E_CLIENT, EM.E_WAITING,
    "energy months unavailable (HTTP 404)", "energy months unavailable (HTTP 422)",
    "energy months unavailable (HTTP 500)", "energy months unavailable (HTTP 503)",
    "energy months unavailable (HTTP 100)", "energy months unavailable (HTTP 599)",
  ];
  for (const s of PASS) ok("N5", EM.catchEnergyMonths(s) === s && EM.catchEnergyMonths(new Error(s)) === s, "keeps " + s);
  const FOREIGN = [
    "invalid x", "foo (FastAPI 503)", "timezone unavailable (FastAPI 503)",
    "error sending request for url (http://127.0.0.1:9/)",
    "http://192.168.68.109:8000/telemetry/mystique/energy/months",
    "missing required key key",
    "energy months unavailable (HTTP 099)",
    "energy months unavailable (HTTP 503) extra",
  ];
  for (const s of FOREIGN) ok("N5", EM.catchEnergyMonths(s) === EM.E_UNREACH, "hides " + s);
  ok("N6", EM.MONTHS_RE.source === "^(?:[1-9]|1[0-3])$" && EM.MONTHS_RE.flags === "", "MONTHS_RE is the frozen literal");
  for (let n = 1; n <= 13; n++) ok("N6", EM.MONTHS_RE.test(String(n)), "MONTHS_RE matches " + n);
  for (const bad of ["0", "14", "012", "01", "+12", "1.0", " 12", "12 ", "", "1e1", "\u0663"]) {
    ok("N6", !EM.MONTHS_RE.test(bad), "MONTHS_RE rejects " + JSON.stringify(bad));
  }
  ok("N7", EM.monthTick("2026-10") === "Oct" && EM.monthTick("2026-01") === "Jan 26", "ticks from the YYYY-MM text");
  ok("N7", EM.monthHeading("2026-10") === "Oct 2026", "heading Oct 2026");
  ok("N7", EM.formatDayShort("2026-11-01") === "1 Nov" && EM.formatDayLong("2026-10-15") === "15 Oct 2026", "day formats from the string");
  ok("N7", EM.asOfClock("2026-11-09T12:00:00+00:00") === "12:00" && EM.asOfClock("nope") === null, "as of clock or null");
  ok("N7", EM.formatKwh1(253) === "253.0" && EM.formatKwh1(0) === "0.0", "1 decimal always");
  ok("N7", !/new Date|Date\.now/.test(stripComments(emSrc)), "formatting does not use Date");
  const flat = EM.scaleHeights([null, null]);
  ok("N7", flat.flat === true && flat.heights.every((h) => h === null), "all-null scale is flat");
  const flat0 = EM.scaleHeights([0, 0]);
  ok("N7", flat0.flat === true, "all-zero scale is flat");
  for (const name of Object.keys(GOLDEN)) {
    const want = GOLDEN[name];
    const view = EM.normalizeEnergyMonths(bodies[name], 12);
    if (!want.ok) {
      ok("N7", view.ok === false && view.error === want.error, name + " web error " + want.error);
      continue;
    }
    const lines = EM.energyMonthsLines(view);
    const got = {
      ok: true,
      footer: lines && lines.footer,
      historyNote: lines && lines.historyNote,
      flat: lines && lines.flat,
      caption: lines && lines.caption,
      bars: lines && lines.bars.map((b) => ({
        title: b.title, aria: b.aria, mark: b.mark, tick: b.tick, slot: b.slot,
        status: b.status, heightPct: b.heightPct, month: b.month, heading: b.heading,
      })),
    };
    ok("N7", JSON.stringify(got) === JSON.stringify(want), name + " lines byte-equal to web lib/energy-months.mjs");
  }
  ok("N7", EM.STALE_NOTE === "snapshot older than 600 s (monotonic, this app)", "stale note says this app");

  function makeEl() {
    return {
      className: "", textContent: "", title: "", style: {}, attrs: {}, children: [],
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren() { this.children = []; },
      addEventListener() {},
    };
  }
  function allText(el) {
    const parts = [];
    (function walk(n) {
      if (!n) return;
      if (n.textContent) parts.push(String(n.textContent));
      for (const c of n.children || []) walk(c);
    })(el);
    return parts.join("\n");
  }
  function paint(model) {
    const host = makeEl();
    const ctx = { console, document: { createElement: () => makeEl() } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(emSrc, ctx, { filename: "energy-months.js" });
    ctx.document.createElement = () => makeEl();
    ctx.EnergyMonths.paintEnergyMonths(host, model);
    return { host, text: allText(host) };
  }
  const painted = paint({ kind: "ok", view: okView });
  ok("D1", painted.host.className === "watts", "ok host class watts");
  ok("D1", painted.text.includes("62.2") && painted.text.includes(EM.CAPTION), "ok paint has the caption and a number");
  ok("D1", painted.host.children.some((c) => c.attrs && c.attrs.role === "list"), "ok paint has role=list");
  const items = [];
  (function walk(n) {
    if (n && n.attrs && n.attrs.role === "listitem") items.push(n);
    for (const c of (n && n.children) || []) walk(c);
  })(painted.host);
  ok("D1", items.length === 12 && items[10].attrs["aria-label"] === "Oct 2026, 246.7 kWh, ok", "12 listitems and the Oct aria label");
  ok("D1", items[10].attrs.title === "Oct 2026 \u00b7 246.7 kWh \u00b7 31 days", "title is setAttribute text");
  const hostile = JSON.parse(JSON.stringify(bodies["ok.json"]));
  hostile.source = '"><img src=x onerror=alert(1)>';
  const hv = EM.normalizeEnergyMonths(hostile, 12);
  const hp = paint({ kind: "ok", view: hv });
  ok("D1", hp.text.includes(hostile.source), "hostile source stays literal text");
  function noDigits(text) {
    return !text.includes("62.2") && !text.includes("246.7") && !text.includes("253.0") && !text.includes("242.1");
  }
  const errP = paint({ kind: "error", error: EM.E_BAD });
  ok("D1", errP.host.className === "err" && noDigits(errP.text) && errP.text.includes(EM.E_BAD), "error has no fixture digits");
  const waitP = paint({ kind: "waiting", error: EM.E_WAITING });
  ok("D1", waitP.host.className === "waiting" && noDigits(waitP.text) && waitP.text.includes(EM.E_WAITING), "503 waiting is grey text with no digits");
  const refP = paint({ kind: "refreshing" });
  ok("D1", refP.host.className === "waiting" && refP.text.includes("refreshing\u2026") && noDigits(refP.text), "refreshing has no digits");
  const staleP = paint({ kind: "stale", view: okView });
  ok("D1", staleP.host.className === "energy-months stale-snap" && staleP.text.includes(EM.STALE_NOTE) && staleP.text.includes("62.2"), "stale keeps numbers and the note");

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
      getElementById: (id) => (id === "mystique-energy-months" ? host : null),
      createElement: () => makeEl(),
      addEventListener(t, f) { (bag.document[t] ||= []).push(f); },
      removeEventListener(t, f) { bag.document[t] = (bag.document[t] || []).filter((x) => x !== f); },
    };
    const nav = { onLine: init.onLine !== false };
    function setTimer(fn, ms) {
      const id = tid++;
      timers.set(id, { fn, at: now + ms, ms });
      return id;
    }
    function clearTimer(id) { timers.delete(id); }
    const ctx = { console, document: doc, navigator: nav, performance: { now: () => now }, setTimeout: setTimer, clearTimeout: clearTimer };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.addEventListener = (t, f) => { (bag.window[t] ||= []).push(f); };
    ctx.removeEventListener = (t, f) => { bag.window[t] = (bag.window[t] || []).filter((x) => x !== f); };
    vm.createContext(ctx);
    vm.runInContext(emSrc, ctx, { filename: "energy-months.js" });
    const sched = ctx.EnergyMonths.createEnergyMonthsScheduler({
      document: doc,
      window: ctx,
      navigator: nav,
      performance: { now: () => now },
      setTimeout: setTimer,
      clearTimeout: clearTimer,
      host: () => host,
      invoke() {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        invokes.push({ resolve, reject, via: sched ? sched.inTryStart() : false, pending: sched ? sched.getPending() : null });
        ok("S1", invokes.filter((x) => !x.done).length <= 1, "never more than 1 pending");
        return promise;
      },
    });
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
    ok("S1", s.invokes.length === 1 && s.invokes[0].via === true && s.host.className === "waiting", "boot paints refreshing and invokes once via tryStart");
    s.doc.hidden = true;
    await s.fire("document", "visibilitychange");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok.json"]);
    await s.flush();
    ok("S2", !s.allText().includes("62.2"), "obsolete generation is discarded");
    s.doc.hidden = false;
    await s.fire("document", "visibilitychange");
    ok("S3", s.invokes.length === 2, "visible again starts the current generation");
    s.invokes[1].done = true;
    s.invokes[1].resolve(bodies["ok.json"]);
    await s.flush();
    ok("S3", s.host.className === "watts" && s.allText().includes("62.2"), "current generation is applied");
    const n = s.invokes.length;
    await s.advance(300000);
    ok("S1", s.invokes.length === n + 1, "300 s chain fires one invoke");
  }
  {
    const s = scheduler({ hidden: true });
    await s.fire("window", "DOMContentLoaded");
    ok("S4", s.invokes.length === 0, "hidden boot sends nothing");
    s.nav.onLine = false;
    s.doc.hidden = false;
    await s.fire("document", "visibilitychange");
    ok("S4", s.invokes.length === 0, "visible while offline sends nothing");
    s.nav.onLine = true;
    await s.fire("window", "online");
    ok("S4", s.invokes.length === 1, "online then exactly one invoke");
  }
  {
    const s = scheduler({ hidden: true });
    await s.fire("window", "DOMContentLoaded");
    s.sched.refresh();
    s.sched.refresh();
    ok("S5", s.invokes.length === 0, "refresh while hidden sends nothing");
    s.doc.hidden = false;
    await s.fire("document", "visibilitychange");
    ok("S5", s.invokes.length === 1, "refresh demand coalesces to one invoke");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.sched.refresh();
    ok("S5", s.invokes.length === 1, "refresh while pending does not start a second invoke");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok.json"]);
    await s.flush();
    ok("S5", s.invokes.length === 2, "the coalesced refresh runs after settle");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok.json"]);
    await s.flush();
    ok("S6", s.host.className === "watts", "accepted");
    await s.advance(300000);
    ok("S6", s.invokes.length === 2 && s.host.className === "watts", "poll held and numbers stay");
    await s.advance(300000);
    ok("S6", s.host.className === "energy-months stale-snap" && s.allText().includes(EM.STALE_NOTE), "dim at 600 s with no error");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok.json"]);
    await s.flush();
    await s.advance(300000);
    s.invokes[1].done = true;
    s.invokes[1].reject(new Error("energy months timeout"));
    await s.flush();
    ok("S7", s.host.className === "err" && !s.allText().includes(EM.STALE_NOTE), "an error is not dimmed");
    await s.advance(299000);
    ok("S7", s.host.className === "err" && !s.allText().includes(EM.STALE_NOTE), "no stale note after the error, before the next poll");
  }
  {
    const s = scheduler();
    await s.fire("window", "DOMContentLoaded");
    s.invokes[0].done = true;
    s.invokes[0].resolve(bodies["ok.json"]);
    await s.flush();
    const tick = { id: 4242, ms: 12000 };
    ok("S9", s.timers.size >= 1, "a card timer is armed");
    const before = [...s.timers.keys()];
    ok("S9", !before.includes(tick.id), "the card did not adopt the 12 s handle");
    s.sched.refresh();
    s.sched.unmount();
    ok("S9", ![...s.sched.clearedIds()].includes(tick.id), "refresh and unmount do not clear the 12 s handle");
  }
}

const main = rd("src/main.js") || "";
const html = rd("src/index.html") || "";
const lib = rd("src-tauri/src/lib.rs") || "";
const conf = rd("src-tauri/tauri.conf.json") || "";
const pkg = rd("package.json") || "";
const cargo = rd("src-tauri/Cargo.toml") || "";
const lock = rd("src-tauri/Cargo.lock");
const ci = rd(".github/workflows/ci.yml") || "";
const mainLines = main ? main.split("\n") : [];
const energyBlock = mainLines.length >= 1777 ? mainLines.slice(1699, 1777).join("\n") + "\n" : "";
const contBlock = mainLines.length >= 1866 ? mainLines.slice(1780, 1866).join("\n") + "\n" : "";
ok("W1", sha(Buffer.from(energyBlock)) === ENERGY_BLOCK_SHA, "main.js 1700-1777 sha " + sha(Buffer.from(energyBlock)));
ok("W1", sha(Buffer.from(contBlock)) === CONTINUITY_BLOCK_SHA, "main.js 1781-1866 sha " + sha(Buffer.from(contBlock)));
const ctBuf = fs.existsSync(path.join(ROOT, "src/continuity.js")) ? fs.readFileSync(path.join(ROOT, "src/continuity.js")) : null;
const ecBuf = fs.existsSync(path.join(ROOT, "src/energy-cost.js")) ? fs.readFileSync(path.join(ROOT, "src/energy-cost.js")) : null;
ok("W1", !!ctBuf && sha(ctBuf) === CONTINUITY_SHA, "continuity.js sha unchanged");
ok("W1", !!ecBuf && sha(ecBuf) === ENERGY_COST_SHA, "energy-cost.js sha unchanged");
ok("W1", lib.includes('const ENERGY_MONTHS_PATH: &str = "/telemetry/mystique/energy/months?months=12";'), "ENERGY_MONTHS_PATH literal months=12");
ok("W1", (lib.match(/async fn fetch_mystique_energy_months\(\)/g) || []).length === 1, "one no-arg command");
ok("W1", (lib.match(/fetch_mystique_energy_months,/g) || []).length === 1, "one handler entry");
const w0 = main.indexOf("// v1.66 energy-months wiring begin");
const w1 = main.indexOf("// v1.66 energy-months wiring end");
const wiring = w0 >= 0 && w1 > w0 ? main.slice(w0, w1) : "";
ok("W1", !!wiring && wiring.includes('invoke("fetch_mystique_energy_months")') && (wiring.match(/invoke\(/g) || []).length === 1 && !/\btimer\b/.test(wiring) && !wiring.includes("clearTimeout") && !wiring.includes("setTimeout"), "wiring has exactly one invoke( and no timer");
ok("W1", (main.match(/setTimeout\(/g) || []).length === 8, "main.js setTimeout( count is still 8");
const refreshAt = main.indexOf('getElementById("refresh")');
const refreshEnd = main.indexOf("});", refreshAt);
const refreshSlice = refreshAt >= 0 ? main.slice(refreshAt, refreshEnd) : "";
ok("W1", refreshSlice.includes("if (window.energyMonths) window.energyMonths.refresh();") && !refreshSlice.includes("fetch_mystique_energy_months"), "Refresh gains only the one refresh() line");
const bill = html.indexOf('id="bill-check"');
const sec = html.indexOf('id="mystique-energy-months"');
const close = html.indexOf('aria-label="Sabretooth"');
ok("W1", bill >= 0 && sec > bill && close > sec, "section after #bill-check and before Sabretooth");
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
ok("W1", scripts.indexOf("energy-months.js") === scripts.indexOf("dht-stats.js") + 1 && (scripts[scripts.indexOf("energy-months.js") + 1] === "integrity-card.js" && scripts[scripts.indexOf("integrity-card.js") + 1] === "energy-window.js" && scripts[scripts.indexOf("energy-window.js") + 1] === "months-cost.js" && scripts[scripts.indexOf("months-cost.js") + 1] === "midnights.js" && scripts[scripts.indexOf("midnights.js") + 1] === "main.js"), "script tag after dht-stats.js and before main.js");
ok("W1", html.includes("<title>Magneto \u2014 v0.16.0</title>") && html.includes("<h1>Magneto \u2014 v0.16.0</h1>") && html.includes("desktop v0.16.0)") && conf.includes('"title": "Magneto \u2014 v0.16.0"'), "titles v1.66");
ok("W1", !/updateGroupCollapse[\s\S]{0,800}mystique-energy-months/.test(main), "not wired into the group summary");

// W4 value-label style. A painted kWh mark is one decimal place, five characters at most ("242.7", "471.7").
// Fail when any style rule that selects .em-mark:
//   - sets overflow to hidden or clip,
//   - sets text-overflow to ellipsis, or
//   - sets width or max-width to a fixed length narrower than 5ch.
// ch lengths are compared as numbers. px, rem, and em convert at a 16px root, with 1ch = 0.5em of that
// rule's font-size (the narrow end of a tabular digit; em is resolved against 16px when the parent size is not in the rule).
// auto, none, max-content, min-content, and fit-content are not fixed widths. Any other width (%, vw, …) fails closed.
(function () {
  const style = (html.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || "";
  const css = style.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const re = /([^{}@]*\.em-mark[^{]*)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const parts = m[1].split(",").map((s) => s.trim()).filter((s) => /(^|[^\w-])\.em-mark(?![-\w])/.test(s));
    if (parts.length) rules.push({ sel: parts.join(", "), body: m[2] });
  }
  ok("W4", rules.length >= 1, "a style rule selects .em-mark");
  const openWidth = new Set(["auto", "none", "max-content", "min-content", "fit-content", "unset", "initial", "inherit", "revert"]);
  function fontPx(list) {
    const fs = list.find((d) => d[0] === "font-size");
    if (!fs) return 16;
    const fm = fs[1].match(/^([0-9]*\.?[0-9]+)(px|rem|em)$/);
    if (!fm) return 16;
    const n = parseFloat(fm[1]);
    return fm[2] === "px" ? n : n * 16;
  }
  function narrowerThan5ch(value, fontPx) {
    const v = value.replace(/!important/g, "").trim();
    if (openWidth.has(v)) return false;
    const lm = v.match(/^([0-9]*\.?[0-9]+)(px|rem|em|ch)$/);
    if (!lm) return true;
    const n = parseFloat(lm[1]);
    if (lm[2] === "ch") return n < 5;
    const px = lm[2] === "px" ? n : lm[2] === "rem" ? n * 16 : n * fontPx;
    return px < 5 * (0.5 * fontPx);
  }
  for (const rule of rules) {
    const list = rule.body.split(";").map((part) => {
      const i = part.indexOf(":");
      if (i < 0) return null;
      return [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim().toLowerCase()];
    }).filter(Boolean);
    const px = fontPx(list);
    for (const [prop, value] of list) {
      if (prop === "overflow") {
        ok("W4", !/\b(hidden|clip)\b/.test(value), rule.sel + " overflow is not hidden or clip (" + value + ")");
      } else if (prop === "text-overflow") {
        ok("W4", !/\bellipsis\b/.test(value), rule.sel + " text-overflow is not ellipsis (" + value + ")");
      } else if (prop === "width" || prop === "max-width") {
        ok("W4", !narrowerThan5ch(value, px), rule.sel + " " + prop + " is not a fixed length under 5ch (" + value + ")");
      }
    }
  }
})();

const stripped = stripComments(emSrc || "");
ok("W2", !/€|\bEUR\b|eurh|eur_per|price/.test(stripped), "no euro wording");
ok("W2", !stripped.includes(".reduce("), "no reduce");
ok("W2", !/\+=/.test(stripped), "no +=");
ok("W2", !/\bsum\b|\btotal(?!s)\b/.test(stripped), "no sum or total identifier; totals is allowed");
if (EM) {
  for (const name of BODIES) {
    if (name === "len13.json") continue;
    const view = EM.normalizeEnergyMonths(bodies[name], 12);
    if (!view.ok) continue;
    const painted = (function () {
      function makeEl() {
        return {
          className: "", textContent: "", style: {}, attrs: {}, children: [],
          setAttribute(k, v) { this.attrs[k] = String(v); },
          appendChild(c) { this.children.push(c); return c; },
          replaceChildren() { this.children = []; },
        };
      }
      function allText(el) {
        const parts = [];
        (function walk(n) {
          if (!n) return;
          if (n.textContent) parts.push(String(n.textContent));
          for (const c of n.children || []) walk(c);
        })(el);
        return parts.join("\n");
      }
      const host = makeEl();
      const ctx = { console, document: { createElement: () => makeEl() } };
      ctx.window = ctx;
      ctx.globalThis = ctx;
      vm.createContext(ctx);
      vm.runInContext(emSrc, ctx, { filename: "energy-months.js" });
      ctx.document.createElement = () => makeEl();
      ctx.EnergyMonths.paintEnergyMonths(host, { kind: "ok", view: view });
      return allText(host);
    })();
    const shown = view.months.map((r) => r.kwh).filter((n) => typeof n === "number");
    let acc = 0;
    for (const n of shown) acc = acc + n;
    const sumText = acc.toFixed(1);
    const labels = view.months.map((r) => (typeof r.kwh === "number" ? r.kwh.toFixed(1) : null));
    const sumAllowed = labels.indexOf(sumText) >= 0;
    const withoutCaption = painted.replace(EM.CAPTION, "");
    ok("W2", !/€|EUR/.test(painted) && !/\btotal\b/i.test(withoutCaption), name + " paint has no euro and no total word");
    ok("W2", sumAllowed || !painted.includes(sumText), name + " paint is not the 1-dp kWh addition");
  }
} else {
  ok("W2", false, "energy-months.js absent");
}

ok("W3", /"version": "0.16.0"/.test(pkg), "package.json 0.16.0");
ok("W3", /^version = "0.16.0"$/m.test(cargo), "Cargo.toml 0.16.0");
ok("W3", /"version": "0.16.0"/.test(conf), "tauri.conf.json 0.16.0");
const lockLines = lock ? lock.split("\n") : [];
ok("W3", lockLines[1799] === 'version = "0.16.0"', "Cargo.lock:1800 is 0.16.0");
ok("W3", !!lock && sha(Buffer.from(lock)) === LOCK_SHA, "Cargo.lock sha256 " + (lock ? sha(Buffer.from(lock)) : "missing"));

const scopeFiles = [];
const srcDir = path.join(ROOT, "src");
if (fs.existsSync(srcDir)) {
  for (const name of fs.readdirSync(srcDir)) {
    if (name.endsWith(".js") || name === "index.html") scopeFiles.push(path.join("src", name));
  }
}
const bans = [
  ["MAGNETO_API_TOKEN=", /MAGNETO_API_TOKEN=/],
  ["process.env", /process\.env/],
  ["import.meta.env", /import\.meta\.env/],
  ["Bearer ", /Bearer /],
  ["dummy-token", /dummy-v1[0-9]+-not-a-token/],
];
for (const rel of scopeFiles) {
  const text = rd(rel) || "";
  for (const [label, re] of bans) {
    ok("L1", !re.test(text), rel + " ban " + label);
  }
}
const card = emSrc || "";
const tokenHits = card.match(/MAGNETO_API_TOKEN/g) || [];
ok("L1", tokenHits.length === 2, "energy-months.js MAGNETO_API_TOKEN count " + tokenHits.length);
const lit1 = "unauthorized (check MAGNETO_API_TOKEN)";
const lit2 = "MAGNETO_API_TOKEN is not set";
ok("L1", card.split(lit1).length === 2 && card.split(lit2).length === 2, "each allowed literal occurs once");
const strippedTok = card.split(lit1).join("").split(lit2).join("");
ok("L1", !strippedTok.includes("MAGNETO_API_TOKEN"), "0 MAGNETO_API_TOKEN after removing the two literals");
ok("L1", !ci.includes("fake-magneto-api-v166"), "fake is not a CI server step");

if (failed) process.exit(1);
