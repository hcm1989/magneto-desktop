#!/usr/bin/env node
/**
 * v1.139 desktop fake magneto-api for GET /loadshed/dryrun/active.
 * Binds 127.0.0.1:0 by default. Accepts ONLY the dummy token `dummy-v1139-not-a-token`.
 * Not run in CI. Never logs headers.
 * Bodies are the verbatim magneto-api c1515b57 fixtures plus failure modes.
 * LOADSHED_ACTIVE_NO_TABLE_REFERENCE is the single-source no_table body.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 0;
export const DUMMY = "dummy-v1139-not-a-token";
export const PATHNAME = "/loadshed/dryrun/active";
export const LOADSHED_ACTIVE_NO_TABLE_REFERENCE = Buffer.from(
  '{"schema_version":1,"mode":"dryrun","config_error":null,"table_n":0,"gate":"no_table","held_reason":"no_table","dryrun":true,"as_of":1792000000.0,"active_n":0,"settle_s":15.0,"restore_cooldown_s":120.0,"clear_hold_s":60.0,"max_gap_s":6.0,"last_shed_age_s":null,"last_restore_age_s":null,"next_restore_k":null,"restore_blockers":[],"restore_ready":false,"min_on_blocked":[],"active":[]}',
);
export const MODES = [
  "01_idle_dryrun_boot",
  "02_mode_off_empty",
  "03_single_active_raised",
  "04_multiple_active_raised",
  "05_priority_min_on_skip",
  "06_restore_cooldown_blocked",
  "07_min_off_blocked",
  "08_gate_held_frozen_non_mutating",
  "no_table",
  "401", "invalid_token", "403", "404", "500", "503", "badjson", "schema2", "timeout",
];
const FIXTURE_MODES = {
  "01_idle_dryrun_boot": "01_idle_dryrun_boot",
  "02_mode_off_empty": "02_mode_off_empty",
  "03_single_active_raised": "03_single_active_raised",
  "04_multiple_active_raised": "04_multiple_active_raised",
  "05_priority_min_on_skip": "05_priority_min_on_skip",
  "06_restore_cooldown_blocked": "06_restore_cooldown_blocked",
  "07_min_off_blocked": "07_min_off_blocked",
  "08_gate_held_frozen_non_mutating": "08_gate_held_frozen_non_mutating",
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/loadshed-dryrun-active-bodies");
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
  let current = mode || "04_multiple_active_raised";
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
      setTimeout(() => send(res, 200, readFix("04_multiple_active_raised")), 6000);
      return;
    }
    if (requestMode === "schema2") {
      const body = JSON.parse(readFix("04_multiple_active_raised").toString("utf8"));
      body.schema_version = 2;
      return send(res, 200, JSON.stringify(body));
    }
    if (requestMode === "no_table") return send(res, 200, LOADSHED_ACTIVE_NO_TABLE_REFERENCE);
    const file = FIXTURE_MODES[requestMode] || "04_multiple_active_raised";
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
  const mode = process.env.FAKE_MODE || "04_multiple_active_raised";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1139: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then((server) => {
    const addr = server.address();
    console.log("fake-magneto-api-v1139: mode=" + mode + " on http://" + HOST + ":" + addr.port + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1139: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
