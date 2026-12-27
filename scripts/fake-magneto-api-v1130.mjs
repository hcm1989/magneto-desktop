#!/usr/bin/env node
/**
 * v1.130 desktop fake magneto-api for GET /telemetry/mystique/energy/hours/cost.
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-token-not-a-secret`.
 * Not run in CI. Helder runs one FAKE_MODE at a time. Never logs headers.
 * Bodies are the verbatim magneto-api 233ea6bf fixtures plus a synthetic 23 h body.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-token-not-a-secret";
export const PATHNAME = "/telemetry/mystique/energy/hours/cost";
export const MODES = [
  "yesterday_and_today_priced",
  "measured_zero_hour_priced_zero",
  "past_empty_partial_null_totals",
  "row_sum_differs_from_day_price",
  "dst_fall_back_25h_yesterday",
  "dst_spring_23h",
  "401", "403", "404", "500", "503", "503hours", "504", "badjson", "slow",
];
const MODE_FILE = {
  yesterday_and_today_priced: "yesterday_and_today_priced",
  measured_zero_hour_priced_zero: "measured_zero_hour_priced_zero",
  past_empty_partial_null_totals: "past_empty_partial_null_totals",
  row_sum_differs_from_day_price: "row_sum_differs_from_day_price",
  dst_fall_back_25h_yesterday: "dst_fall_back_25h_yesterday",
};
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/hours-cost-bodies");
const BODIES = {
  401: fs.readFileSync(path.join(FIX, "unauthenticated_401.json"), "utf8"),
  403: '{"detail":"Forbidden"}',
  404: '{"detail":"Not Found"}',
  500: '{"detail":"MAGNETO_API_TOKEN is not configured"}',
  503: fs.readFileSync(path.join(FIX, "cold_start_503.json"), "utf8"),
  "503hours": fs.readFileSync(path.join(FIX, "no_energy_hours_503.json"), "utf8"),
  504: fs.readFileSync(path.join(FIX, "stale_retained_504.json"), "utf8"),
};

function readFix(name) {
  return fs.readFileSync(path.join(FIX, name + ".json"), "utf8");
}

export function spring23Body() {
  const src = JSON.parse(readFix("measured_zero_hour_priced_zero"));
  const buckets = [];
  const hours = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
  for (const h of hours) {
    const hh = String(h).padStart(2, "0");
    const off = h === 0 ? "+00:00" : "+01:00";
    buckets.push({
      start: "2026-03-29T" + hh + ":00:00" + off,
      kwh: 0.0,
      wh: 6,
      partial: false,
      in_progress: h === 23,
      energy_eur: 0.0,
    });
  }
  src.as_of = "2026-03-29T23:10:00+01:00";
  src.today = {
    day: "2026-03-29",
    day_start: "2026-03-29T00:00:00+00:00",
    total: 0.1,
    partial: true,
    since: "00:00",
    hours_priced: 23,
    hours_unpriced: 0,
    hours_partial: 0,
    energy_eur: 0.0,
    lower_bound: false,
    buckets,
  };
  src.yesterday = null;
  return JSON.stringify(src);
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
  let current = mode || "yesterday_and_today_priced";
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
    if (requestMode === "500") return send(res, 500, BODIES[500]);
    if (requestMode === "503") return send(res, 503, BODIES[503]);
    if (requestMode === "503hours") return send(res, 503, BODIES["503hours"]);
    if (requestMode === "504") return send(res, 504, BODIES[504]);
    if (requestMode === "badjson") return send(res, 200, "{");
    const json = requestMode === "dst_spring_23h" ? spring23Body() : readFix(MODE_FILE[requestMode] || MODE_FILE.yesterday_and_today_priced);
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
  const mode = process.env.FAKE_MODE || "yesterday_and_today_priced";
  if (!MODES.includes(mode)) {
    console.log("fake-magneto-api-v1130: unknown FAKE_MODE (use one of: " + MODES.join(", ") + ")");
    process.exit(2);
  }
  listenFake(mode).then(() => {
    console.log("fake-magneto-api-v1130: mode=" + mode + " on http://" + HOST + ":" + PORT + " (dummy token only)");
  }).catch((e) => {
    console.log("fake-magneto-api-v1130: " + (e && e.message ? e.message : "listen failed"));
    process.exit(1);
  });
}
