#!/usr/bin/env node
/**
 * v1.73 Windows-prove stub (NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/ingest only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v173-not-a-token`
 * (anything else, and mode 401, -> 401). Never logs headers: one line per request,
 * `mode=<m> <METHOD> <path>`. An unknown FAKE_MODE exits 2. Prints pid and listening
 * at start. slow answers after 3000 ms. drop accepts and never replies. reset
 * destroys the socket. 200 bodies are the fixture files.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v173-not-a-token";
const SLOW_MS = 3000;
const PATHNAME = "/telemetry/mystique/ingest";
const MODES = [
  "ok",
  "fresh",
  "events",
  "partial",
  "boundary",
  "401",
  "404",
  "503other",
  "503bare",
  "503html",
  "500",
  "badjson",
  "slow",
  "drop",
  "reset",
];
const FILE_OF = {
  ok: "ok",
  fresh: "fresh",
  events: "events",
  partial: "partial",
  boundary: "boundary",
  slow: "ok",
};

if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v173: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}

const mode = process.env.FAKE_MODE || "";
if (!MODES.includes(mode)) {
  console.log("fake-magneto-api-v173: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
  process.exit(2);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "integrity-card-bodies");

function loadRaw(name) {
  const buf = fs.readFileSync(path.join(dir, name + ".json"));
  if (buf.includes(13)) {
    console.log("fake-magneto-api-v173: CR in " + name + ".json");
    process.exit(2);
  }
  const text = buf.toString("utf8");
  if (text.includes("qe/asteroid-m") || text.includes(DUMMY)) {
    console.log("fake-magneto-api-v173: body carries a topic or the token");
    process.exit(2);
  }
  return buf;
}

const recorded = {};
for (const name of new Set(Object.values(FILE_OF))) recorded[name] = loadRaw(name);

const BODY_401 = Buffer.from('{"detail":"Invalid token"}');
const BODY_404 = Buffer.from('{"detail":"Not Found"}');
const BODY_OTHER = Buffer.from('{"detail":"Service Unavailable"}');
const BODY_HTML = Buffer.from("<!DOCTYPE html><html><body>unavailable</body></html>");
const BODY_BADJSON = Buffer.from('{"boot_t":');

function send(res, status, body, extra) {
  const headers = Object.assign(
    { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    extra || {},
  );
  res.writeHead(status, headers);
  res.end(body);
}

const held = new Set();

const server = http.createServer((req, res) => {
  req.on("error", () => {});
  res.on("error", () => {});
  const raw = req.url || "/";
  const p = raw.split("?")[0];
  console.log("mode=" + mode + " " + req.method + " " + p);
  const finish = () => {
    if (req.method !== "GET" || p !== PATHNAME) return send(res, 404, BODY_404);
    if (mode === "drop") {
      held.add(req.socket);
      return;
    }
    if (mode === "reset") {
      req.socket.destroy();
      return;
    }
    if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") {
      return send(res, 401, BODY_401, { "WWW-Authenticate": "Bearer" });
    }
    if (mode === "404") return send(res, 404, BODY_404);
    if (mode === "503other") return send(res, 503, BODY_OTHER);
    if (mode === "503bare") {
      res.writeHead(503, { "Cache-Control": "no-store", "Content-Length": "0" });
      res.end();
      return;
    }
    if (mode === "503html") {
      res.writeHead(503, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(BODY_HTML);
      return;
    }
    if (mode === "500") {
      res.writeHead(500, { "Cache-Control": "no-store", "Content-Length": "0" });
      res.end();
      return;
    }
    if (mode === "badjson") return send(res, 200, BODY_BADJSON);
    const body = recorded[FILE_OF[mode]];
    if (!body) return send(res, 404, BODY_404);
    return send(res, 200, body);
  };
  if (mode === "slow" && req.method === "GET" && p === PATHNAME) {
    setTimeout(finish, SLOW_MS);
    return;
  }
  finish();
});

server.listen(PORT, HOST, () => {
  const addr = server.address();
  if (!addr || typeof addr === "string" || addr.address !== "127.0.0.1" || addr.port !== PORT) {
    console.log("fake-magneto-api-v173: did not bind 127.0.0.1:8765");
    process.exit(1);
  }
  console.log("pid=" + process.pid + " listening");
});

server.on("error", (e) => {
  console.log("fake-magneto-api-v173: " + (e && e.message ? e.message : "listen failed"));
  process.exit(1);
});
