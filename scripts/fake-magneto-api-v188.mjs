#!/usr/bin/env node
/**
 * v1.88 desktop fake magneto-api for GET /telemetry/mystique/energy/months/cost?months=12.
 * Same shape as scripts/fake-magneto-api-v185.mjs. Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token
 * `dummy-v188-not-a-token` (anything else, or mode 401, is a 401). Never logs headers: one line per request with the
 * mode, the path and the query. Any path other than the months/cost path is 404; any query other than exactly
 * months=12 is a 422 (so a wrong upstream path fails loudly). Mode from env FAKE_MODE (default ok). An unknown mode
 * exits 2. Bodies are the verbatim answers of the real builders at magneto-api eda9646e (scripts/fixtures/months-cost-bodies,
 * the same bytes as magneto-web 77100494).
 * v1.87 N-42: `reads` counts ONLY GET months/cost requests (the desktop polls ~30 other routes against the same base; those
 * are 404 here and land in `others`, never in `reads`). Each months/cost log line carries "status=<code> months-cost-read
 * n=<reads> by-status=<code:count,...>" (N-70): `reads` also counts reads answered 401 / 404 / 422, so a v1.87 N-42 probe counts
 * the status=200 reads (by-status) or expects the exact `reads` including the rejected ones.
 * Imported by scripts/check-months-cost.mjs (row MC10, loopback port 0 only); run by Helder only after review.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v188-not-a-token";
export const MODES = [
  "ok", "mixed", "pending", "young", "priced-2", "mid-month", "wait", "tz", "401", "404", "422", "500", "502", "503", "504",
  "badjson", "badsum", "schema2", "hostile", "slow",
];
export const NO_BODY_MODES = ["wait", "tz", "401", "404", "422", "500", "502", "503", "504", "badjson"];
export const PATHNAME = "/telemetry/mystique/energy/months/cost";
export const QUERY = "months=12";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIX = path.join(root, "scripts/fixtures/months-cost-bodies");
const BODIES = {
  401: '{"detail":"Invalid token"}',
  404: '{"detail":"Not Found"}',
  422: '{"detail":[{"type":"less_than_equal","loc":["query","months"],"msg":"Input should be less than or equal to 13"}]}',
  500: '{"detail":"MAGNETO_API_TOKEN is not configured"}',
  502: "Bad Gateway",
  503: '{"detail":"unavailable"}',
  504: "Gateway Timeout",
  wait: '{"detail":"no energy snapshots yet"}',
  tz: '{"detail":"timezone unavailable"}',
};

function readFix(name) {
  return JSON.parse(fs.readFileSync(path.join(FIX, name + ".json"), "utf8"));
}

export function bodyFor(mode) {
  if (mode === "ok" || mode === "slow") return readFix("ok");
  if (["mixed", "pending", "young", "priced-2", "mid-month"].includes(mode)) return readFix(mode);
  if (mode === "badsum") {
    const b = readFix("ok");
    b.totals.total_eur = 1;
    return b;
  }
  if (mode === "schema2") {
    const b = readFix("ok");
    b.schema_version = 2;
    return b;
  }
  if (mode === "hostile") {
    const b = readFix("mixed");
    b.source = "<img src=x onerror=alert(1)>";
    b.tz = "/var/lib/magneto-api/energy.db";
    b.prices.rounding = "<script>alert(1)</script>";
    const i = b.months.findIndex((r) => r.status === "unknown");
    b.months[i].reason = "<img src=x onerror=alert(9)> /var/lib/magneto-api/energy.db";
    return b;
  }
  return null;
}

function send(res, status, body, extra) {
  if (typeof res.onAnswer === "function") res.onAnswer(status);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...(extra || {}) });
  res.end(body);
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
  if (!MODES.includes(mode)) {
    const err = new Error("unknown FAKE_MODE");
    err.code = "BAD_MODE";
    throw err;
  }
  let current = mode;
  let reads = 0;
  let others = 0;
  const byStatus = {};
  const tally = () => Object.keys(byStatus).sort().map((k) => k + ":" + byStatus[k]).join(",");
  const server = http.createServer((req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    const requestMode = current;
    const raw = req.url || "/";
    const at = raw.indexOf("?");
    const p = at < 0 ? raw : raw.slice(0, at);
    const q = at < 0 ? "" : raw.slice(at + 1);
    if (req.method !== "GET" || p !== PATHNAME) {
      others += 1;
      console.log(`mode=${requestMode} ${req.method} ${p} other`);
      return send(res, 404, BODIES[404]);
    }
    reads += 1;
    const n = reads;
    // N-70: the line is printed when the answer is sent, so it carries the status. `n` counts every months/cost GET, also the
    // ones answered 401 / 404 / 422; `by-status` splits them, so a probe can count exactly the reads answered 200.
    res.onAnswer = (status) => {
      byStatus[status] = (byStatus[status] || 0) + 1;
      console.log(`mode=${requestMode} GET ${p}${q ? "?" + q : ""} status=${status} months-cost-read n=${n} by-status=${tally()}`);
    };
    if (requestMode === "404") return send(res, 404, BODIES[404]);
    if (req.headers.authorization !== "Bearer " + DUMMY || requestMode === "401") {
      return send(res, 401, BODIES[401], { "WWW-Authenticate": "Bearer" });
    }
    if (q !== QUERY || requestMode === "422") return send(res, 422, BODIES[422]);
    if (requestMode === "500") return send(res, 500, BODIES[500]);
    if (requestMode === "502") return send(res, 502, BODIES[502]);
    if (requestMode === "503") return send(res, 503, BODIES[503]);
    if (requestMode === "504") return send(res, 504, BODIES[504]);
    if (requestMode === "wait") return send(res, 503, BODIES.wait);
    if (requestMode === "tz") return send(res, 503, BODIES.tz);
    if (requestMode === "badjson") return send(res, 200, "{");
    const json = bodyFor(requestMode);
    if (!json) return send(res, 404, BODIES[404]);
    if (requestMode === "slow") {
      setTimeout(() => send(res, 200, JSON.stringify(json)), 6000);
      return;
    }
    return send(res, 200, JSON.stringify(json));
  });
  server.setMode = (next) => {
    if (!MODES.includes(next)) {
      const err = new Error("unknown FAKE_MODE");
      err.code = "BAD_MODE";
      throw err;
    }
    current = next;
  };
  Object.defineProperty(server, "reads", { get() { return reads; } });
  Object.defineProperty(server, "others", { get() { return others; } });
  Object.defineProperty(server, "readsByStatus", { get() { return { ...byStatus }; } });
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

function real(p) { try { return fs.realpathSync(p); } catch { return path.resolve(p); } }
const invoked = !!process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url));
if (invoked) {
  const mode = process.env.FAKE_MODE || "ok";
  if (!MODES.includes(mode)) {
    console.log(`fake-magneto-api-v188: unknown FAKE_MODE (use one of: ${MODES.join(", ")})`);
    process.exit(2);
  }
  listenFake(mode).then(() => {
    console.log(`fake-magneto-api-v188: mode=${mode} on http://${HOST}:${PORT} (dummy token only; reads counts months/cost GETs only)`);
  }).catch((e) => {
    console.log(`fake-magneto-api-v188: ${e && e.message ? e.message : "listen failed"}`);
    process.exit(1);
  });
}
