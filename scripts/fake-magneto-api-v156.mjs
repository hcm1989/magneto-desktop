#!/usr/bin/env node
/**
 * v1.56 box / Windows-proof stub (NOT shipped, NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/energy/cost only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v156-not-a-token`
 * (anything else, and FAKE_MODE=401, → 401). Never logs headers: one line per request
 * with the mode and the path. Bodies are the sha-pinned fixtures in
 * scripts/fixtures/energy-cost-bodies (API build_cost @ 40be7be2). Every other path → 404.
 * Mode from env FAKE_MODE:
 *   ok | partial | missing | mixed | schema2 | 401 | 404 | 500 | 503 | 504 | badjson | slow
 * ok + ?days=31 serves happy-31.json; ok otherwise serves happy-7.json.
 * slow waits 8 s (longer than the desktop 5 s total timeout).
 * Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v156.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v156-not-a-token";
const PATHNAME = "/telemetry/mystique/energy/cost";
const MODES = ["ok", "partial", "missing", "mixed", "schema2", "401", "404", "500", "503", "504", "badjson", "slow"];
const mode = process.env.FAKE_MODE || "ok";
if (!MODES.includes(mode)) {
  console.log(`fake-magneto-api-v156: unknown FAKE_MODE (use one of: ${MODES.join(", ")})`);
  process.exit(2);
}
const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "energy-cost-bodies");
const bodyFile = (name) => fs.readFileSync(path.join(fx, name + ".json"));

function send(res, status, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": buf.length,
  });
  res.end(buf);
}

function okBody(days) {
  return bodyFile(days === "31" ? "happy-31" : "happy-7");
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const days = u.searchParams.get("days");
  console.log(`mode=${mode} ${req.method} ${u.pathname}${days ? `?days=${days}` : ""}`);
  if (req.method !== "GET" || u.pathname !== PATHNAME) return send(res, 404, '{"detail":"Not Found"}');
  if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") return send(res, 401, '{"detail":"unauthorized"}');
  if (mode === "404") return send(res, 404, '{"detail":"Not Found"}');
  if (mode === "500") return send(res, 500, '{"detail":"internal error"}');
  if (mode === "503") return send(res, 503, '{"detail":"no energy_wh yet"}');
  if (mode === "504") return send(res, 504, '{"detail":"energy_wh stale: held"}');
  if (mode === "badjson") return send(res, 200, "{not json");
  if (mode === "partial") return send(res, 200, bodyFile("partial"));
  if (mode === "missing") return send(res, 200, bodyFile("missing"));
  if (mode === "mixed") return send(res, 200, bodyFile("mixed"));
  let payload = okBody(days);
  if (mode === "schema2") {
    const o = JSON.parse(payload.toString("utf8"));
    o.schema_version = 2;
    payload = Buffer.from(JSON.stringify(o), "utf8");
  }
  if (mode === "slow") {
    setTimeout(() => send(res, 200, payload), 8000);
    return;
  }
  return send(res, 200, payload);
});

server.listen(PORT, HOST, () => {
  console.log(`fake-magneto-api-v156: mode=${mode} on http://${HOST}:${PORT} (dummy token only)`);
});
