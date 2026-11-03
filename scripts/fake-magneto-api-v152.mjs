#!/usr/bin/env node
/**
 * v1.52 box / Windows-proof stub (NOT shipped, NOT in CI): a fake magneto-api for the two v1.52 routes only.
 * = magneto-web scripts/fake-magneto-api-v151.mjs @ 9d76ccc6 with port 18152 and token dummy-v152-not-a-token.
 * Binds 127.0.0.1:18152 ONLY. Accepts ONLY the dummy token `dummy-v152-not-a-token` (anything else → 401).
 * Never logs headers: one line per request with the mode and the path. Bodies are the sha-pinned fixtures
 * recorded from the real magneto-api 0.112.0 (scripts/fixtures/*-bodies). Every other path → 404.
 * Mode from env FAKE_MODE: ok | building | restart | linkdown | old | 503 | 401 | 500 | 404 | badjson | schema2 | slow
 * (slow waits 8 s, longer than the desktop's 5 s total timeout, src-tauri/src/lib.rs TOTAL_TIMEOUT).
 * "unreachable" = this stub not running. Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v152.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 18152;
const DUMMY = "dummy-v152-not-a-token";
const MODES = ["ok", "building", "restart", "linkdown", "old", "503", "401", "500", "404", "badjson", "schema2", "slow"];
const mode = process.env.FAKE_MODE || "ok";
if (!MODES.includes(mode)) {
  console.log(`fake-magneto-api-v152: unknown FAKE_MODE (use one of: ${MODES.join(", ")})`);
  process.exit(2);
}
const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const body = (dir, name) => fs.readFileSync(path.join(fx, dir, name + ".json"), "utf8");
const LEAVES = "/telemetry/leaves/age";
const DHT = "/telemetry/sabretooth/dht/stats";
// [leaves fixture, dht fixture or 503] per data mode
const DATA = {
  ok: ["normal", "complete"],
  building: ["normal", "building"],
  restart: ["restart", 503],
  linkdown: ["linkdown", "linkdown"],
  old: ["normal", "old"],
  slow: ["normal", "complete"],
  schema2: ["normal", "complete"],
};

function send(res, status, text) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(text);
}

const server = http.createServer((req, res) => {
  const p = (req.url || "/").split("?")[0];
  console.log(`mode=${mode} ${req.method} ${p}`);
  if (req.method !== "GET" || (p !== LEAVES && p !== DHT)) return send(res, 404, '{"detail":"Not Found"}');
  if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") return send(res, 401, '{"detail":"unauthorized"}');
  if (mode === "404") return send(res, 404, '{"detail":"Not Found"}');
  if (mode === "500") return send(res, 500, '{"detail":"internal error"}');
  if (mode === "503") return send(res, 503, '{"detail":"no live dht samples yet"}');
  if (mode === "badjson") return send(res, 200, "{not json");
  const pick = DATA[mode];
  const which = p === LEAVES ? pick[0] : pick[1];
  if (which === 503) return send(res, 503, '{"detail":"no live dht samples yet"}');
  let text = body(p === LEAVES ? "leaves-age-bodies" : "dht-stats-bodies", which);
  if (mode === "schema2") { const o = JSON.parse(text); o.schema_version = 2; text = JSON.stringify(o); }
  if (mode === "slow") { setTimeout(() => send(res, 200, text), 8000); return; }
  return send(res, 200, text);
});
server.listen(PORT, HOST, () => console.log(`fake-magneto-api-v152: mode=${mode} on http://${HOST}:${PORT} (dummy token only)`));
