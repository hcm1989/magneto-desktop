#!/usr/bin/env node
/**
 * v1.91 desktop fake magneto-api for GET /telemetry/mystique/energy/window.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v191-not-a-token`.
 * Not run in CI. Helder runs one FAKE_MODE at a time. Never logs headers.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v191-not-a-token";
export const PATHNAME = "/telemetry/mystique/energy/window";
export const MODES = [
  "ok", "partial", "pending", "unknown", "decreased", "wait", "tz", "401", "404", "422", "500",
  "badjson", "badshape", "echo", "hostile", "slow", "slowbody", "stall",
];
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/energy-window-bodies");
const readFix = (n) => JSON.parse(fs.readFileSync(path.join(FIX, n + ".json"), "utf8"));

function bodyFor(mode) {
  if (mode === "ok" || mode === "slow" || mode === "slowbody" || mode === "stall") return readFix("ok-last-month");
  if (mode === "partial") return readFix("partial-late-end");
  if (mode === "pending") return readFix("pending-this-month-open");
  if (mode === "unknown") return readFix("unknown-missing-start");
  if (mode === "decreased") return readFix("unknown-decreased");
  if (mode === "echo") {
    const b = readFix("ok-last-month");
    b.end = "2026-11-29";
    b.days = 29;
    return b;
  }
  if (mode === "badshape") return { schema_version: 1, extra: "no" };
  if (mode === "hostile") {
    const b = readFix("unknown-decreased");
    b.reason = "<img src=x onerror=alert(9)>";
    b.tz = "Pacific/NotLisbon";
    b.source = b.reason;
    return b;
  }
  return null;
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
  let current = mode || "ok";
  let reads = 0;
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    const q = at < 0 ? "" : raw.slice(at + 1);
    if (req.method !== "GET" || p !== PATHNAME) {
      console.log(`mode=${current} ${req.method} ${p} other`);
      return send(res, 404, { detail: "Not Found" });
    }
    reads += 1;
    console.log(`mode=${current} GET ${p}?${q} energy-window-read n=${reads}`);
    if (current === "stall") return;
    if (current === "401" || req.headers.authorization !== "Bearer " + DUMMY) return send(res, 401, { detail: "Invalid token" });
    if (current === "404") return send(res, 404, { detail: "Not Found" });
    if (current === "422") return send(res, 422, { detail: "<img src=x onerror=alert(9)>" });
    if (current === "500") return send(res, 500, { detail: "MAGNETO_API_TOKEN is not configured" });
    if (current === "wait") return send(res, 503, { detail: "no energy snapshots yet" });
    if (current === "tz") return send(res, 503, { detail: "timezone unavailable" });
    if (current === "badjson") return send(res, 200, "{");
    const json = bodyFor(current);
    if (current === "slow") { setTimeout(() => send(res, 200, json), 3500); return; }
    if (current === "slowbody") return send(res, 200, json, 3500);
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
  const mode = process.env.FAKE_MODE || "ok";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v191: unknown FAKE_MODE (" + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then(() => {
    console.log("fake-magneto-api-v191: mode=" + mode + " on http://" + HOST + ":" + PORT);
  }).catch((e) => {
    console.log("fake-magneto-api-v191: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
