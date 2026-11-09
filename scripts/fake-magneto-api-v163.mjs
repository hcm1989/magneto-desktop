#!/usr/bin/env node
/**
 * v1.63 box / Windows-proof stub (NOT shipped, NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/power/stats only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v163-not-a-token`
 * (anything else, and mode 401, -> 401). Never logs headers: one line per request,
 * `mode=<m> GET <path>`. Bodies are the sha-pinned fixtures. One listener; the
 * operator switches mode by typing a name and Enter on stdin. No HTTP control route.
 * slow waits 6000 ms, longer than the 5 s client timeout.
 * Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v163.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v163-not-a-token";
const PATHNAME = "/telemetry/mystique/power/stats";
const SLOW_MS = 6000;
const MODES = [
  "ok", "restored-live", "restored-notlive", "single", "down", "503", "503_other",
  "401", "422", "500", "504", "schema2", "bad", "extreme", "slow",
];
const FILE = {
  "ok": "ok-3600.json",
  "restored-live": "ok-3600.json",
  "restored-notlive": "restored-notlive-3600.json",
  "single": "single-3600.json",
  "down": "down-3600.json",
  "schema2": "schema2-3600.json",
  "extreme": "extreme-3600.json",
  "slow": "ok-3600.json",
};

if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v163: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}
let current = process.env.FAKE_MODE || "ok";
if (!MODES.includes(current)) {
  console.log("fake-magneto-api-v163: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
  process.exit(2);
}

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "power-stats-bodies");
function readFx(name) {
  return fs.readFileSync(path.join(fx, name));
}

function send(res, status, payload) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": buf.length,
  });
  res.end(buf);
}

function fileFor(mode, windowS) {
  if (windowS === "900") {
    if (mode === "ok") return "ok-900.json";
    return null;
  }
  return FILE[mode] || null;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
  console.log("mode=" + current + " GET " + u.pathname);
  if (req.method !== "GET" || u.pathname !== PATHNAME) return send(res, 404, '{"detail":"Not Found"}');
  const authed = req.headers.authorization === "Bearer " + DUMMY;
  if (!authed || current === "401") return send(res, 401, '{"detail":"unauthorized"}');
  const windowS = u.searchParams.get("window_s");
  if (windowS !== "900" && windowS !== "3600") {
    return send(res, 422, '{"detail":"window_s must be 900 or 3600"}');
  }
  if (current === "422") return send(res, 422, '{"detail":"unprocessable"}');
  if (current === "500") return send(res, 500, '{"detail":"internal error"}');
  if (current === "503") return send(res, 503, '{"detail":"no power_w history yet"}');
  if (current === "503_other") return send(res, 503, '{"detail":"other"}');
  if (current === "504") return send(res, 504, '{"detail":"held"}');
  if (current === "bad") return send(res, 200, "{not json");
  const name = fileFor(current, windowS);
  if (!name) return send(res, 422, '{"detail":"fixture only for window_s=3600"}');
  const payload = readFx(name);
  if (current === "slow") {
    setTimeout(() => send(res, 200, payload), SLOW_MS);
    return;
  }
  return send(res, 200, payload);
});

server.listen(PORT, HOST, () => {
  console.log("fake-magneto-api-v163: mode=" + current + " on http://" + HOST + ":" + PORT + " (dummy token only)");
  console.log("stdin: type a mode and press Enter (" + MODES.join(", ") + ")");
});

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
rl.on("line", (line) => {
  const m = String(line || "").trim();
  if (!m) return;
  if (MODES.includes(m)) {
    current = m;
    console.log("mode=" + current);
  } else {
    console.log("unknown mode (use one of: " + MODES.join(", ") + ")");
  }
});
