#!/usr/bin/env node
/**
 * v1.69 Windows-prove stub (NOT in CI): fake magneto-api for
 * GET /telemetry/sabretooth/link-health only.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v169-not-a-token`
 * (anything else, and mode 401, -> 401 {"detail":"Invalid token"}). Never logs
 * headers: one line per request, `mode=<m> GET <path> -> <status>`.
 * Recorded modes serve the fixture bytes with the topic line removed and no time
 * field rewritten (V5C-2 stops if the body carries qe/asteroid-m). Synthetic modes
 * are online-complete with one edit. stdin switches mode. No HTTP control route.
 * slow waits 6000 ms, longer than the 5 s client timeout.
 * Usage: FAKE_MODE=ok node scripts/fake-magneto-api-v169.mjs
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
const DUMMY = "dummy-v169-not-a-token";
const PATHNAME = "/telemetry/sabretooth/link-health";
const SLOW_MS = 6000;
const MODES = [
  "ok", "building", "boot", "truncated", "absent", "sum", "negative", "pin",
  "401", "404", "500", "slow",
];
const FILES = {
  ok: "online-complete.json",
  building: "online-building.json",
  boot: "boot-never-seen-down.json",
  truncated: "truncated.json",
  slow: "online-complete.json",
};

if (HOST !== "127.0.0.1") {
  console.log("fake-magneto-api-v169: refuses to bind anything but 127.0.0.1");
  process.exit(2);
}
let current = process.env.FAKE_MODE || "ok";
if (!MODES.includes(current)) {
  console.log("fake-magneto-api-v169: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
  process.exit(2);
}

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "link-health-bodies");

function loadRaw(name) {
  const buf = fs.readFileSync(path.join(fx, name));
  if (buf.includes(13)) {
    console.log("fake-magneto-api-v169: CR in " + name);
    process.exit(2);
  }
  const text = buf.toString("utf8").replace(/\n  "topic": "[^"]*",/, "");
  if (text.includes("qe/asteroid-m") || text.includes(DUMMY)) {
    console.log("fake-magneto-api-v169: body still carries a topic or the token");
    process.exit(2);
  }
  return text;
}

const recorded = {};
for (const name of Object.values(FILES)) recorded[name] = loadRaw(name);

function synthetic(edit) {
  const body = JSON.parse(recorded["online-complete.json"]);
  edit(body);
  const text = JSON.stringify(body);
  if (text.includes("qe/asteroid-m") || text.includes(DUMMY)) {
    console.log("fake-magneto-api-v169: synthetic body carries a topic or the token");
    process.exit(2);
  }
  return text;
}

const SIX = ["online_s", "offline_s", "unknown_s", "api_link_down_s"];
const bodies = {
  ok: recorded["online-complete.json"],
  building: recorded["online-building.json"],
  boot: recorded["boot-never-seen-down.json"],
  truncated: recorded["truncated.json"],
  slow: recorded["online-complete.json"],
  absent: synthetic((b) => {
    for (const w of ["1h", "24h"]) for (const k of SIX) delete b.windows[w][k];
    delete b.windows["24h"].sessions.last_s;
    delete b.windows["24h"].sessions.min_s;
  }),
  sum: synthetic((b) => { b.windows["1h"].online_s = 3481; }),
  negative: synthetic((b) => { b.windows["1h"].offline_s = -1; }),
  pin: synthetic((b) => { b.windows["1h"].window_s = 7200; }),
};

function send(res, status, payload) {
  const buf = Buffer.from(String(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": buf.length,
  });
  res.end(buf);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
  const authed = req.headers.authorization === "Bearer " + DUMMY;
  let status = 200;
  let payload = bodies.ok;
  if (req.method !== "GET" || u.pathname !== PATHNAME) {
    status = 404;
    payload = '{"detail":"Not Found"}';
  } else if (!authed || current === "401") {
    status = 401;
    payload = '{"detail":"Invalid token"}';
  } else if (current === "404") {
    status = 404;
    payload = '{"detail":"Not Found"}';
  } else if (current === "500") {
    status = 500;
    payload = '{"detail":"error"}';
  } else if (bodies[current] != null) {
    status = 200;
    payload = bodies[current];
  } else {
    status = 500;
    payload = '{"detail":"unknown mode"}';
  }
  console.log("mode=" + current + " GET " + u.pathname + " -> " + status);
  if (current === "slow" && status === 200) {
    setTimeout(() => send(res, status, payload), SLOW_MS);
    return;
  }
  return send(res, status, payload);
});

server.listen(PORT, HOST, () => {
  console.log("fake-magneto-api-v169 pid=" + process.pid + " listening " + HOST + ":" + PORT + " mode=" + current);
});

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
rl.on("line", (line) => {
  const m = String(line || "").trim();
  if (!m) return;
  if (MODES.includes(m)) {
    current = m;
    console.log("mode=" + current);
  } else {
    console.log("unknown mode (use one of: " + MODES.join(", ") + ")");
  }
});
