#!/usr/bin/env node
/**
 * v1.121 desktop fake magneto-api for GET /telemetry/sabretooth/link-health/transitions.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v1121-not-a-token`.
 * Not run in CI. Helder runs one FAKE_MODE at a time. Never logs headers.
 * Bodies are the verbatim magneto-api 4c5d9934 fixtures.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v1121-not-a-token";
export const PATHNAME = "/telemetry/sabretooth/link-health/transitions";
export const MODES = [
  "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8",
  "401", "403", "404", "422", "500", "badjson", "slow",
];
const MODE_FILE = {
  f1: "api_gap_and_reconnect",
  f2: "baseline_online_only",
  f3: "cold_start",
  f4: "limit_truncated",
  f5: "link_down_past_grace",
  f6: "live_flips_online_offline",
  f7: "narrow_window_empty",
  f8: "ring_cap_truncated",
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/link-health-transitions-bodies");
const BODIES = {
  401: fs.readFileSync(path.join(FIX, "unauthenticated_401.json"), "utf8"),
  403: '{"detail":"Forbidden"}',
  404: '{"detail":"Not Found"}',
  422: '{"detail":"query rejected"}',
  500: '{"detail":"MAGNETO_API_TOKEN is not configured"}',
};

function readFix(name) {
  return fs.readFileSync(path.join(FIX, name + ".json"), "utf8");
}

function send(res, status, body) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

function refuse(host) {
  if (host !== "127.0.0.1") {
    const err = new Error("fake host must be loopback");
    err.code = "BAD_HOST";
    throw err;
  }
}

export function createFake(mode) {
  refuse(HOST);
  if (mode !== undefined && !MODES.includes(mode)) {
    const err = new Error("unknown FAKE_MODE");
    err.code = "BAD_MODE";
    throw err;
  }
  let current = mode || "f6";
  let hits = 0;
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    hits += 1;
    const requestMode = current;
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    console.log("mode=" + requestMode + " " + req.method + " " + p);
    if (req.method !== "GET" || p !== PATHNAME || requestMode === "404") return send(res, 404, BODIES[404]);
    if (req.headers.authorization !== "Bearer " + DUMMY || requestMode === "401") {
      return send(res, 401, BODIES[401]);
    }
    if (requestMode === "403") return send(res, 403, BODIES[403]);
    if (requestMode === "422") return send(res, 422, BODIES[422]);
    if (requestMode === "500") return send(res, 500, BODIES[500]);
    if (requestMode === "badjson") return send(res, 200, "{");
    const file = MODE_FILE[requestMode] || MODE_FILE.f6;
    const json = readFix(file);
    if (requestMode === "slow") {
      setTimeout(() => send(res, 200, json), 6000);
      return;
    }
    return send(res, 200, json);
  });
  server.setMode = (next) => {
    if (!MODES.includes(next)) {
      const err = new Error("unknown FAKE_MODE");
      err.code = "BAD_MODE";
      throw err;
    }
    current = next;
  };
  Object.defineProperty(server, "hits", { get() { return hits; } });
  return server;
}

export function listenFake(mode, port = PORT, host = HOST) {
  refuse(host);
  const server = createFake(mode);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      if (!addr || typeof addr === "string" || addr.address !== HOST) {
        server.close();
        reject(new Error("fake did not bind 127.0.0.1"));
        return;
      }
      resolve(server);
    });
  });
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  const mode = process.env.FAKE_MODE || "f6";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1121: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then(() => {
    console.log("fake-magneto-api-v1121: mode=" + mode + " on http://" + HOST + ":" + PORT + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1121: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
