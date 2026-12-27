#!/usr/bin/env node
/**
 * v1.133 desktop fake magneto-api for GET /loadshed/dryrun/table.
 * Binds 127.0.0.1:0 by default. Accepts ONLY the dummy token `dummy-token-not-a-secret`.
 * Not run in CI. Never logs headers.
 * Bodies are the verbatim magneto-api 98c395fd fixtures plus failure modes.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 0;
export const DUMMY = "dummy-token-not-a-secret";
export const PATHNAME = "/loadshed/dryrun/table";
export const MODES = [
  "bad_mode_off_empty_200",
  "dryrun_bad_table_200",
  "dryrun_default_table_200",
  "dryrun_missing_table_held_no_table_200",
  "dryrun_unsorted_never_shed_dropped_200",
  "held_mode_manual_200",
  "labels_unicode_defaults_200",
  "mode_off_empty_200",
  "401", "invalid_token", "403", "404", "500", "503", "badjson", "dryrun_false", "hostile", "timeout",
];
const FIXTURE_MODES = {
  bad_mode_off_empty_200: "bad_mode_off_empty_200",
  dryrun_bad_table_200: "dryrun_bad_table_200",
  dryrun_default_table_200: "dryrun_default_table_200",
  dryrun_missing_table_held_no_table_200: "dryrun_missing_table_held_no_table_200",
  dryrun_unsorted_never_shed_dropped_200: "dryrun_unsorted_never_shed_dropped_200",
  held_mode_manual_200: "held_mode_manual_200",
  labels_unicode_defaults_200: "labels_unicode_defaults_200",
  mode_off_empty_200: "mode_off_empty_200",
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/loadshed-dryrun-table-bodies");
const BODIES = {
  401: fs.readFileSync(path.join(FIX, "unauthenticated_401.json")),
  invalid_token: fs.readFileSync(path.join(FIX, "invalid_token_401.json")),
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
  let current = mode || "dryrun_default_table_200";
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
      setTimeout(() => send(res, 200, readFix("dryrun_default_table_200")), 6000);
      return;
    }
    if (requestMode === "dryrun_false") {
      const body = JSON.parse(readFix("dryrun_default_table_200").toString("utf8"));
      body.dryrun = false;
      return send(res, 200, JSON.stringify(body));
    }
    if (requestMode === "hostile") {
      const body = JSON.parse(readFix("dryrun_default_table_200").toString("utf8"));
      body.entries[0].label = "<img src=x onerror=alert(9)>";
      return send(res, 200, JSON.stringify(body));
    }
    const file = FIXTURE_MODES[requestMode] || "dryrun_default_table_200";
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
  const mode = process.env.FAKE_MODE || "dryrun_default_table_200";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1133: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then((server) => {
    const addr = server.address();
    console.log("fake-magneto-api-v1133: mode=" + mode + " on http://" + HOST + ":" + addr.port + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1133: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
