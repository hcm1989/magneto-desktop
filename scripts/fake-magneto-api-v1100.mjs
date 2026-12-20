#!/usr/bin/env node
/**
 * v1.100 desktop fake magneto-api for GET /telemetry/mystique/energy/weeks/cost.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v1100-not-a-token`.
 * Not run in CI. Helder runs one FAKE_MODE at a time. Never logs headers.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v1100-not-a-token";
export const PATHNAME = "/telemetry/mystique/energy/weeks/cost";
export const MODES = [
  "ok-8", "choice-13", "young-26", "young-57", "full-57", "partial", "pending", "unknown-decreased",
  "stale", "vacuous", "w53", "dst-oct-169h", "dst-mar-167h", "zero",
  "401", "404", "503-wait", "503-tz", "500", "422", "badjson", "badshape", "echo", "slow", "stall",
];
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/weeks-cost-bodies");
const readFix = (n) => JSON.parse(fs.readFileSync(path.join(FIX, n + ".json"), "utf8"));

const FILES = {
  "ok-8": "ok-8",
  "choice-13": "ok-13",
  "young-26": "young-26",
  "young-57": "young-57",
  "full-57": "full-57",
  partial: "partial-late-monday",
  pending: "pending-monday",
  "unknown-decreased": "decreased",
  stale: "stale",
  vacuous: "vacuous-all-unknown",
  w53: "w53-year-edge",
  "dst-oct-169h": "dst-oct-169h",
  "dst-mar-167h": "dst-mar-167h",
  zero: "zero-kwh",
  slow: "ok-8",
  stall: "ok-8",
};

function bodyFor(mode) {
  if (mode === "echo") {
    const b = readFix("ok-8");
    b.weeks_requested = 7;
    return b;
  }
  if (mode === "badshape") return { schema_version: 1 };
  const name = FILES[mode];
  return name ? readFix(name) : null;
}

function send(res, status, body, delayBody) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(text) });
  if (!delayBody) { res.end(text); return; }
  setTimeout(() => { try { res.end(text); } catch { /* client aborted */ } }, delayBody);
}

export function createFake(mode) {
  if (mode !== undefined && !MODES.includes(mode)) {
    const err = new Error("unknown FAKE_MODE");
    err.code = "BAD_MODE";
    throw err;
  }
  let current = mode || "ok-8";
  let reads = 0;
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    const q = at < 0 ? "" : raw.slice(at + 1);
    if (req.method !== "GET" || p !== PATHNAME) {
      console.log("mode=" + current + " " + req.method + " " + p + " other");
      return send(res, 404, { detail: "Not Found" });
    }
    reads += 1;
    console.log("mode=" + current + " GET " + p + "?" + q + " weeks-cost-read n=" + reads);
    if (current === "stall") return;
    if (current === "401" || req.headers.authorization !== "Bearer " + DUMMY) return send(res, 401, { detail: "Invalid token" });
    if (current === "404") return send(res, 404, { detail: "Not Found" });
    if (current === "500") return send(res, 500, { detail: "unavailable" });
    if (current === "422") return send(res, 422, { detail: "bad weeks" });
    if (current === "503-wait") return send(res, 503, { detail: "no energy snapshots yet" });
    if (current === "503-tz") return send(res, 503, { detail: "timezone unavailable" });
    if (current === "badjson") return send(res, 200, "{");
    const json = bodyFor(current);
    if (current === "slow") { setTimeout(() => send(res, 200, json), 3500); return; }
    return send(res, 200, json);
  });
  server.setMode = (next) => { if (!MODES.includes(next)) throw new Error("unknown FAKE_MODE"); current = next; };
  Object.defineProperty(server, "reads", { get() { return reads; } });
  return server;
}

export function listenFake(mode, port = PORT, host = HOST) {
  if (host !== HOST) throw new Error("fake host must be loopback");
  const server = createFake(mode);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

const invoked = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invoked) {
  const mode = process.env.FAKE_MODE || "ok-8";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1100: unknown FAKE_MODE (" + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then(() => {
    console.log("fake-magneto-api-v1100: mode=" + mode + " on http://" + HOST + ":" + PORT);
  }).catch((e) => {
    console.log("fake-magneto-api-v1100: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
