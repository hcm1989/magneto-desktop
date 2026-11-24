#!/usr/bin/env node
/**
 * v1.75 Windows-prove stub (NOT in CI): fake magneto-api for
 * GET /telemetry/mystique/power/continuity only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token
 * `dummy-v175-not-a-token` (anything else, and mode 401, is 401).
 * Never logs headers: one line per request, `mode=<mode> <METHOD> <path>`.
 * An unknown FAKE_MODE exits 2. A fixture with a CR or the dummy token exits 2.
 * slow answers after 8 s. 200 bodies are the fixture files.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v175-not-a-token";
const SLOW_MS = 8000;
const PATHNAME = "/telemetry/mystique/power/continuity";
const MODES = [
  "ok",
  "zero",
  "one",
  "stale",
  "nullmix",
  "missing",
  "order",
  "legacy",
  "401",
  "404",
  "500",
  "503",
  "503other",
  "badjson",
  "slow",
];

if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v175: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}

const mode = process.env.FAKE_MODE || "";
if (!MODES.includes(mode)) {
  console.log("fake-magneto-api-v175: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const sessionDir = path.join(here, "fixtures", "continuity-sessions-bodies");
const legacyPath = path.join(here, "fixtures", "continuity-bodies", "ok.json");

function loadRaw(file, label) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (e) {
    console.log("fake-magneto-api-v175: missing fixture " + label);
    process.exit(2);
  }
  if (buf.includes(13)) {
    console.log("fake-magneto-api-v175: CR in " + label);
    process.exit(2);
  }
  if (buf.toString("utf8").includes(DUMMY)) {
    console.log("fake-magneto-api-v175: fixture carries the dummy token");
    process.exit(2);
  }
  return buf;
}

const sessionNames = ["ok", "zero", "one", "stale", "nullmix", "missing", "order"];
const recorded = {};
for (const name of sessionNames) {
  recorded[name] = loadRaw(path.join(sessionDir, name + ".json"), name + ".json");
}
recorded.legacy = loadRaw(legacyPath, "continuity-bodies/ok.json");

const BODY_401 = Buffer.from('{"detail":"unauthorized"}');
const BODY_404 = Buffer.from('{"detail":"Not Found"}');
const BODY_500 = Buffer.from('{"detail":"internal error"}');
const BODY_503 = Buffer.from('{"detail":"no power_w history yet"}');
const BODY_503_OTHER = Buffer.from('{"detail":"something else"}');
const BODY_422 = Buffer.from('{"detail":"window_s out of range"}');
const BODY_BADJSON = Buffer.from("{not json");

function send(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function windowS(url) {
  const q = String(url || "").split("?")[1] || "";
  const params = new URLSearchParams(q);
  if (!params.has("window_s")) return 3600;
  const raw = params.get("window_s");
  if (!/^[0-9]+$/.test(raw || "")) return null;
  const n = Number(raw);
  if (n < 60 || n > 3600) return null;
  return n;
}

const server = http.createServer((req, res) => {
  req.on("error", () => {});
  res.on("error", () => {});
  const raw = req.url || "/";
  const p = raw.split("?")[0];
  console.log("mode=" + mode + " " + req.method + " " + p);
  const finish = () => {
    if (req.method !== "GET" || p !== PATHNAME) return send(res, 404, BODY_404);
    if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") return send(res, 401, BODY_401);
    if (windowS(raw) == null) return send(res, 422, BODY_422);
    if (mode === "404") return send(res, 404, BODY_404);
    if (mode === "500") return send(res, 500, BODY_500);
    if (mode === "503") return send(res, 503, BODY_503);
    if (mode === "503other") return send(res, 503, BODY_503_OTHER);
    if (mode === "badjson") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(BODY_BADJSON);
      return;
    }
    const key = mode === "slow" ? "ok" : mode === "legacy" ? "legacy" : mode;
    const body = recorded[key];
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
    console.log("fake-magneto-api-v175: did not bind 127.0.0.1:8765");
    process.exit(1);
  }
  console.log("fake-magneto-api-v175: pid=" + process.pid + " mode=" + mode + " on http://127.0.0.1:8765 (dummy token only)");
});

server.on("error", (e) => {
  console.log("fake-magneto-api-v175: " + (e && e.message ? e.message : "listen failed"));
  process.exit(1);
});
