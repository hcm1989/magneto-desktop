#!/usr/bin/env node
/**
 * v1.142 desktop fake magneto-api for GET /telemetry/sabretooth/link-health/sessions.
 * Binds 127.0.0.1:0 by default. Accepts ONLY the dummy token `dummy-v1142-not-a-token`.
 * Not run in CI. Never logs headers.
 * Bodies are the verbatim magneto-api 242b1cea fixtures plus failure modes.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 0;
export const DUMMY = "dummy-v1142-not-a-token";
export const PATHNAME = "/telemetry/sabretooth/link-health/sessions";
export const MODES = [
  "01_cold_start_empty",
  "02_baseline_online_only",
  "03_three_sessions_newest_first",
  "04_limit_truncated",
  "05_narrow_window",
  "06_open_session_in_progress",
  "07_baseline_started_not_complete",
  "08_api_gap_not_complete",
  "401", "invalid_token", "403", "404", "422", "500", "503", "badjson", "schema2", "timeout",
];
const FIXTURE_MODES = {
  "01_cold_start_empty": "01_cold_start_empty",
  "02_baseline_online_only": "02_baseline_online_only",
  "03_three_sessions_newest_first": "03_three_sessions_newest_first",
  "04_limit_truncated": "04_limit_truncated",
  "05_narrow_window": "05_narrow_window",
  "06_open_session_in_progress": "06_open_session_in_progress",
  "07_baseline_started_not_complete": "07_baseline_started_not_complete",
  "08_api_gap_not_complete": "08_api_gap_not_complete",
};
const QUERY_FOR = {
  "04_limit_truncated": { window_s: "86400", limit: "2" },
  "05_narrow_window": { window_s: "100", limit: "200" },
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/link-health-sessions-bodies");
const BODIES = {
  401: fs.readFileSync(path.join(FIX, "09_unauthorized_missing_header.json")),
  invalid_token: fs.readFileSync(path.join(FIX, "10_unauthorized_invalid_token.json")),
  403: Buffer.from('{"detail":"Forbidden"}'),
  404: Buffer.from('{"detail":"Not Found"}'),
  422: Buffer.from('{"detail":"query rejected"}'),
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

function parseQuery(raw) {
  const at = raw.indexOf("?");
  const q = at < 0 ? "" : raw.slice(at + 1);
  const out = {};
  if (!q) return out;
  for (const part of q.split("&")) {
    const eq = part.indexOf("=");
    const k = eq < 0 ? part : part.slice(0, eq);
    const v = eq < 0 ? "" : part.slice(eq + 1);
    if (k) out[k] = v;
  }
  return out;
}

function queryOk(mode, query) {
  const want = QUERY_FOR[mode] || { window_s: "86400", limit: "200" };
  if (query.window_s !== want.window_s || query.limit !== want.limit) return false;
  const keys = Object.keys(query);
  if (keys.length !== 2) return false;
  const w = Number(query.window_s);
  const l = Number(query.limit);
  if (!Number.isInteger(w) || w < 60 || w > 86400) return false;
  if (!Number.isInteger(l) || l < 1 || l > 500) return false;
  return true;
}

export function createFake(mode) {
  refuse(HOST);
  if (mode !== undefined && !MODES.includes(mode)) {
    const err = new Error("unknown FAKE_MODE");
    err.code = "BAD_MODE";
    throw err;
  }
  let current = mode || "03_three_sessions_newest_first";
  let hits = 0;
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    hits += 1;
    const requestMode = current;
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    const query = parseQuery(raw);
    if (req.method !== "GET" || p !== PATHNAME || requestMode === "404") return send(res, 404, BODIES[404]);
    if (requestMode === "invalid_token") return send(res, 401, BODIES.invalid_token);
    if (req.headers.authorization !== "Bearer " + DUMMY || requestMode === "401") {
      return send(res, 401, BODIES[401]);
    }
    if (requestMode === "403") return send(res, 403, BODIES[403]);
    if (requestMode === "422" || !queryOk(requestMode, query)) return send(res, 422, BODIES[422]);
    if (requestMode === "500") return send(res, 500, BODIES[500]);
    if (requestMode === "503") return send(res, 503, BODIES[503]);
    if (requestMode === "badjson") return send(res, 200, "{");
    if (requestMode === "timeout") {
      setTimeout(() => send(res, 200, readFix("03_three_sessions_newest_first")), 6000);
      return;
    }
    if (requestMode === "schema2") {
      const body = JSON.parse(readFix("03_three_sessions_newest_first").toString("utf8"));
      body.schema_version = 2;
      return send(res, 200, JSON.stringify(body));
    }
    const file = FIXTURE_MODES[requestMode] || "03_three_sessions_newest_first";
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
  const mode = process.env.FAKE_MODE || "03_three_sessions_newest_first";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1142: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then((server) => {
    const addr = server.address();
    console.log("fake-magneto-api-v1142: mode=" + mode + " on http://" + HOST + ":" + addr.port + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1142: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
