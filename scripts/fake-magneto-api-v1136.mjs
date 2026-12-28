#!/usr/bin/env node
/**
 * v1.136 desktop fake magneto-api for GET /telemetry/mystique/energy/pending.
 * Binds 127.0.0.1:0 by default. Accepts ONLY the dummy token `dummy-v1136-not-a-token`.
 * Not run in CI. Never logs headers.
 * Bodies are the verbatim magneto-api 816cf788 fixtures plus failure modes.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 0;
export const DUMMY = "dummy-v1136-not-a-token";
export const PATHNAME = "/telemetry/mystique/energy/pending";
export const MODES = [
  "01_idle_no_baseline",
  "02_idle_with_baseline",
  "03_pending_up_count1_fresh",
  "04_pending_up_count2_climbed",
  "05_pending_down_reset_count2_span_ready",
  "06_pending_count3_waiting_span",
  "07_pending_expired_non_mutating",
  "08_pending_no_accepted_baseline",
  "401", "invalid_token", "403", "404", "500", "503", "badjson", "schema2", "flat", "timeout",
];
const FIXTURE_MODES = {
  "01_idle_no_baseline": "01_idle_no_baseline",
  "02_idle_with_baseline": "02_idle_with_baseline",
  "03_pending_up_count1_fresh": "03_pending_up_count1_fresh",
  "04_pending_up_count2_climbed": "04_pending_up_count2_climbed",
  "05_pending_down_reset_count2_span_ready": "05_pending_down_reset_count2_span_ready",
  "06_pending_count3_waiting_span": "06_pending_count3_waiting_span",
  "07_pending_expired_non_mutating": "07_pending_expired_non_mutating",
  "08_pending_no_accepted_baseline": "08_pending_no_accepted_baseline",
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/mystique-energy-pending-bodies");
const BODIES = {
  401: fs.readFileSync(path.join(FIX, "09_unauthorized_missing_header.json")),
  invalid_token: fs.readFileSync(path.join(FIX, "10_unauthorized_invalid_token.json")),
  403: Buffer.from('{"detail":"Forbidden"}'),
  404: Buffer.from('{"detail":"Not Found"}'),
  500: Buffer.from('{"detail":"MAGNETO_API_TOKEN is not configured"}'),
  503: Buffer.from('{"detail":"unavailable"}'),
};

function readFix(name) {
  return fs.readFileSync(path.join(FIX, name + ".json"));
}

function send(res, status, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": buf.length });
  res.end(buf);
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
  let current = mode || "03_pending_up_count1_fresh";
  let hits = 0;
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    hits += 1;
    const requestMode = current;
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    if (req.method !== "GET" || p !== PATHNAME || requestMode === "404") return send(res, 404, BODIES[404]);
    if (requestMode === "invalid_token") return send(res, 401, BODIES.invalid_token);
    if (req.headers.authorization !== "Bearer " + DUMMY || requestMode === "401") {
      return send(res, 401, BODIES[401]);
    }
    if (requestMode === "403") return send(res, 403, BODIES[403]);
    if (requestMode === "500") return send(res, 500, BODIES[500]);
    if (requestMode === "503") return send(res, 503, BODIES[503]);
    if (requestMode === "badjson") return send(res, 200, "{");
    if (requestMode === "timeout") {
      setTimeout(() => send(res, 200, readFix("03_pending_up_count1_fresh")), 6000);
      return;
    }
    if (requestMode === "schema2") {
      const body = JSON.parse(readFix("03_pending_up_count1_fresh").toString("utf8"));
      body.schema_version = 2;
      return send(res, 200, JSON.stringify(body));
    }
    if (requestMode === "flat") {
      const body = JSON.parse(readFix("03_pending_up_count1_fresh").toString("utf8"));
      body.base_wh = body.accepted_last_wh;
      body.latest_wh = body.accepted_last_wh;
      body.delta_from_accepted_wh = 0;
      body.direction = "flat";
      return send(res, 200, JSON.stringify(body));
    }
    const file = FIXTURE_MODES[requestMode] || "03_pending_up_count1_fresh";
    return send(res, 200, readFix(file));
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
  const mode = process.env.FAKE_MODE || "03_pending_up_count1_fresh";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1136: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then((server) => {
    const addr = server.address();
    console.log("fake-magneto-api-v1136: mode=" + mode + " on http://" + HOST + ":" + addr.port + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1136: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
