#!/usr/bin/env node
/**
 * v1.60 box / Windows-proof stub (NOT shipped, NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/power/continuity only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v160-not-a-token`
 * (anything else, and FAKE_MODE=401, → 401). Never logs headers: one line per request
 * with the mode and the path. Bodies are the sha-pinned fixtures in
 * scripts/fixtures/continuity-bodies. Every other path → 404.
 * slow waits 6000 ms (at least 6 s), longer than the desktop reqwest total timeout
 * of 5 s (TOTAL_TIMEOUT at src-tauri/src/lib.rs).
 * Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v160.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v160-not-a-token";
const PATHNAME = "/telemetry/mystique/power/continuity";
const SLOW_MS = 6000;
const MODES = [
  "ok", "truncated", "stale_tail", "sum_drift", "schema2", "ok_then_schema2",
  "401", "404", "500", "503", "503_other", "504", "badjson", "slow",
];
const mode = process.env.FAKE_MODE || "ok";
if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v160: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}
if (!MODES.includes(mode)) {
  console.log(`fake-magneto-api-v160: unknown FAKE_MODE (use one of: ${MODES.join(", ")})`);
  process.exit(2);
}
const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "continuity-bodies");
const bodyFile = (name) => fs.readFileSync(path.join(fx, name + ".json"));

let hits = 0;

function send(res, status, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": buf.length,
  });
  res.end(buf);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  console.log(`mode=${mode} ${req.method} ${u.pathname}`);
  if (req.method !== "GET" || u.pathname !== PATHNAME) return send(res, 404, '{"detail":"Not Found"}');
  if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") return send(res, 401, '{"detail":"unauthorized"}');
  hits += 1;
  if (mode === "404") return send(res, 404, '{"detail":"Not Found"}');
  if (mode === "500") return send(res, 500, '{"detail":"internal error"}');
  if (mode === "503") return send(res, 503, '{"detail":"no power_w history yet"}');
  if (mode === "503_other") return send(res, 503, '{"detail":"other"}');
  if (mode === "504") return send(res, 504, '{"detail":"held"}');
  if (mode === "badjson") return send(res, 200, "{not json");
  if (mode === "truncated") return send(res, 200, bodyFile("truncated"));
  if (mode === "stale_tail") return send(res, 200, bodyFile("stale_tail"));
  if (mode === "sum_drift") return send(res, 200, bodyFile("sum_drift"));
  if (mode === "schema2") return send(res, 200, bodyFile("schema2"));
  if (mode === "ok_then_schema2") return send(res, 200, bodyFile(hits === 1 ? "ok" : "schema2"));
  const payload = bodyFile("ok");
  if (mode === "slow") {
    setTimeout(() => send(res, 200, payload), SLOW_MS);
    return;
  }
  return send(res, 200, payload);
});

server.listen(PORT, HOST, () => {
  console.log(`fake-magneto-api-v160: mode=${mode} on http://${HOST}:${PORT} (dummy token only)`);
});
