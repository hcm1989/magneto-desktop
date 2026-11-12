#!/usr/bin/env node
/**
 * v1.66 box / Windows-proof stub (NOT shipped, NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/energy/months only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v166-not-a-token`
 * (anything else, and mode 401, -> 401 {"detail":"Invalid token"}). Never logs
 * headers or the query: one line per request, `mode=<m> GET <path>`.
 * Recorded bodies are served as verbatim bytes. One listener; the operator
 * switches mode by typing a name and Enter on stdin. No HTTP control route.
 * slow waits 6000 ms, longer than the 5 s client timeout.
 * Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v166.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v166-not-a-token";
const PATHNAME = "/telemetry/mystique/energy/months";
const SLOW_MS = 6000;
const BODY_422 = '{"detail":[{"type":"less_than_equal","loc":["query","months"]}]}';
const MODES = [
  "ok", "partial", "missing", "decreased", "pending", "cur-missing", "young",
  "first-after-snap", "whole-kwh", "today-missing", "503", "503tz", "500",
  "401", "422", "404", "schema2", "bad", "slow",
];
const FILE_MODES = [
  "ok", "partial", "missing", "decreased", "pending", "cur-missing", "young",
  "first-after-snap", "whole-kwh", "today-missing", "slow",
];

if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v166: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}
let current = process.env.FAKE_MODE || "ok";
if (!MODES.includes(current)) {
  console.log("fake-magneto-api-v166: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
  process.exit(2);
}

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "energy-months-bodies");
const names = fs.readdirSync(fx);
const jsons = names.filter((n) => n.endsWith(".json")).sort();
const others = names.filter((n) => !n.endsWith(".json")).sort();
if (jsons.length !== 12 || others.join(",") !== "PROVENANCE.tsv,SHA256SUMS") {
  console.log("fake-magneto-api-v166: bodies dir must hold exactly 12 json files plus SHA256SUMS and PROVENANCE.tsv");
  process.exit(2);
}
const sums = fs.readFileSync(path.join(fx, "SHA256SUMS"), "utf8");
for (const name of jsons) {
  const buf = fs.readFileSync(path.join(fx, name));
  if (buf.includes(13)) {
    console.log("fake-magneto-api-v166: CR in " + name);
    process.exit(2);
  }
  const line = sums.split("\n").find((l) => l.endsWith("  " + name) || l.endsWith(" " + name));
  const want = line ? line.split(/\s+/)[0] : "";
  const got = crypto.createHash("sha256").update(buf).digest("hex");
  if (!want || got !== want) {
    console.log("fake-magneto-api-v166: sha256 mismatch " + name);
    process.exit(2);
  }
}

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

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
  console.log("mode=" + current + " GET " + u.pathname);
  if (req.method !== "GET" || u.pathname !== PATHNAME) return send(res, 404, '{"detail":"Not Found"}');
  const authed = req.headers.authorization === "Bearer " + DUMMY;
  if (!authed || current === "401") return send(res, 401, '{"detail":"Invalid token"}');
  const months = u.searchParams.getAll("months");
  const monthsOk = months.length === 0 || (months.length === 1 && months[0] === "12");
  if (!monthsOk || current === "422") return send(res, 422, BODY_422);
  if (current === "404") return send(res, 404, '{"detail":"Not Found"}');
  if (current === "500") return send(res, 500, '{"detail":"MAGNETO_API_TOKEN is not configured"}');
  if (current === "503") return send(res, 503, '{"detail":"no energy snapshots yet"}');
  if (current === "503tz") return send(res, 503, '{"detail":"timezone unavailable"}');
  if (current === "bad") return send(res, 200, "{not json");
  if (current === "schema2") return send(res, 200, '{"schema_version":2}');
  const fileMode = current === "slow" ? "ok" : current;
  if (!FILE_MODES.includes(current)) return send(res, 500, '{"detail":"unknown mode"}');
  const payload = readFx(fileMode + ".json");
  if (current === "slow") {
    setTimeout(() => send(res, 200, payload), SLOW_MS);
    return;
  }
  return send(res, 200, payload);
});

server.listen(PORT, HOST, () => {
  console.log("fake-magneto-api-v166: mode=" + current + " on http://" + HOST + ":" + PORT + " (dummy token only)");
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
