#!/usr/bin/env node
/**
 * v1.82 Windows-prove stub (NOT in CI, except the in-process listen() used by check-state-persist DSP12).
 * Shape of magneto-web scripts/fake-magneto-api-v181.mjs with the v1.78 desktop banner.
 * Binds 127.0.0.1:8765 ONLY when run as a program. Accepts ONLY the dummy token
 * `dummy-v182-not-a-token` (anything else, or mode 401, is 401). Never logs headers.
 * One line per request: mode=<m> <METHOD> <path> -> <status> after_ms=<n> client_closed=yes|no.
 * slow and stall both have the ok body. slow waits 6 s, then sends the whole reply.
 * stall sends 200 and its headers at once, then the body after 6 s.
 * An unknown FAKE_MODE exits 2. A non-loopback host throws.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v182-not-a-token";
export const SLOW_MS = 6000;
export const MODES = [
  "ok", "fresh", "disabled", "failed", "recovered", "hostile",
  "badkind", "missing", "401", "404", "500", "503", "slow", "stall", "badjson",
];
export const BODY_MODES = [
  "ok", "fresh", "disabled", "failed", "recovered", "hostile",
  "badkind", "missing", "slow", "stall",
];
const PATHNAME = "/state/persist";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/state-persist-bodies");
const BODY_401 = '{"detail":"Invalid token"}';
const BODY_404 = '{"detail":"Not Found"}';
const BODY_500 = '{"detail":"error"}';
const BODY_503 = '{"detail":"unavailable"}';

function readFix(name) {
  return JSON.parse(fs.readFileSync(path.join(FIX, name + ".json"), "utf8"));
}

/** Mode ok is the verbatim fixture with the bigger display counts from the prove table. */
function okBody() {
  const b = readFix("ok");
  b.writes_ok = 1234;
  b.writes_failed = 0;
  b.bytes_last = 12300;
  b.bytes_total = 4100000;
  b.last_write_age_s = 42;
  return b;
}

/** Mode recovered keeps the verbatim body and shows the cumulative count 3. */
function recoveredBody() {
  const b = readFix("recovered");
  b.writes_failed = 3;
  return b;
}

function badKindBody() {
  const b = readFix("ok");
  b.writes_ok = "1";
  return b;
}

function missingBody() {
  const b = readFix("ok");
  delete b.last_error_t;
  return b;
}

export function bodyFor(mode) {
  if (mode === "ok" || mode === "slow" || mode === "stall") return okBody();
  if (mode === "fresh") return readFix("fresh");
  if (mode === "disabled") return readFix("disabled");
  if (mode === "failed") return readFix("failed");
  if (mode === "recovered") return recoveredBody();
  if (mode === "hostile") return readFix("hostile");
  if (mode === "badkind") return badKindBody();
  if (mode === "missing") return missingBody();
  return null;
}

function refuse(host) {
  if (host !== "127.0.0.1") {
    const err = new Error("fake host must be loopback");
    err.code = "BAD_HOST";
    throw err;
  }
}

/** Client hung up before the reply finished: close before writableFinished, or a dead socket. */
function clientClosed(req, res) {
  if (req.destroyed || res.destroyed || res.closed) return !res.writableFinished;
  const sock = req.socket;
  if (sock && sock.destroyed && !res.writableFinished) return true;
  return false;
}

function logLine(mode, method, p, status, t0, closed) {
  console.log(
    "mode=" + mode + " " + method + " " + p + " -> " + status +
    " after_ms=" + (Date.now() - t0) + " client_closed=" + (closed ? "yes" : "no")
  );
}

function finish(req, res, status, body, t0, mode, p, extra) {
  const payload = Buffer.from(String(body), "utf8");
  const closedAlready = clientClosed(req, res);
  if (!closedAlready) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Content-Length": payload.length,
      ...(extra || {}),
    });
    res.end(payload);
  }
  const emit = () => logLine(mode, req.method, p, status, t0, clientClosed(req, res) || closedAlready);
  if (closedAlready || res.writableFinished) emit();
  else res.once("finish", emit);
}

function deliverLate(req, res, body, t0, mode, p, headersFirst) {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": payload.length,
  };
  if (headersFirst) {
    res.writeHead(200, headers);
    res.flushHeaders();
  }
  let logged = false;
  const emit = (closed) => {
    if (logged) return;
    logged = true;
    logLine(mode, req.method, p, 200, t0, closed);
  };
  setTimeout(() => {
    const closed = clientClosed(req, res);
    if (!closed) {
      try {
        if (!headersFirst) res.writeHead(200, headers);
        res.end(payload);
      } catch {
        /* socket already gone */
      }
    }
    if (closed || res.writableFinished) {
      setImmediate(() => emit(closed || !res.writableFinished));
      return;
    }
    res.once("finish", () => emit(false));
    res.once("close", () => { if (!res.writableFinished) emit(true); });
  }, SLOW_MS);
}

export function createFake(mode) {
  refuse(HOST);
  if (!MODES.includes(mode)) {
    const err = new Error("unknown FAKE_MODE");
    err.code = "BAD_MODE";
    throw err;
  }
  let current = mode;
  const server = http.createServer((req, res) => {
    const t0 = Date.now();
    req.on("error", () => {});
    res.on("error", () => {});
    const requestMode = current;
    const p = (req.url || "/").split("?")[0];
    if (req.method !== "GET" || p !== PATHNAME) {
      return finish(req, res, 404, BODY_404, t0, requestMode, p);
    }
    if (req.headers.authorization !== "Bearer " + DUMMY || requestMode === "401") {
      return finish(req, res, 401, BODY_401, t0, requestMode, p, { "WWW-Authenticate": "Bearer" });
    }
    if (requestMode === "404") return finish(req, res, 404, BODY_404, t0, requestMode, p);
    if (requestMode === "500") return finish(req, res, 500, BODY_500, t0, requestMode, p);
    if (requestMode === "503") return finish(req, res, 503, BODY_503, t0, requestMode, p);
    if (requestMode === "badjson") return finish(req, res, 200, "{", t0, requestMode, p);
    const json = bodyFor(requestMode);
    if (!json) return finish(req, res, 404, BODY_404, t0, requestMode, p);
    if (requestMode === "slow") return deliverLate(req, res, json, t0, requestMode, p, false);
    if (requestMode === "stall") return deliverLate(req, res, json, t0, requestMode, p, true);
    return finish(req, res, 200, JSON.stringify(json), t0, requestMode, p);
  });
  server.setMode = (next) => {
    if (!MODES.includes(next)) {
      const err = new Error("unknown FAKE_MODE");
      err.code = "BAD_MODE";
      throw err;
    }
    current = next;
  };
  return server;
}

/** In-process listen. Host must be 127.0.0.1. Port 0 is allowed (DSP12). The CLI uses 8765 only. */
export function listen(mode, port = PORT, host = HOST) {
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
  if (process.argv.length > 2) {
    console.log("fake-magneto-api-v182: host and port are fixed at 127.0.0.1:8765");
    process.exit(2);
  }
  const mode = process.env.FAKE_MODE || "ok";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v182: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listen(mode, PORT, HOST).then((server) => {
    const a = server.address();
    if (!a || typeof a === "string" || a.address !== HOST || a.port !== PORT) {
      console.log("fake-magneto-api-v182: did not bind 127.0.0.1:8765");
      process.exit(1);
    }
    console.log("fake-magneto-api-v182: pid=" + process.pid + " mode=" + mode + " on http://" + HOST + ":" + PORT + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v182: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
