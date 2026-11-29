#!/usr/bin/env node
/**
 * v1.78 Windows-prove stub (NOT in CI): fake magneto-api for GET /telemetry/sabretooth/link-health only
 * (port of magneto-web scripts/fake-magneto-api-v177.mjs @ 8230a63b to the desktop fixture dir).
 * Binds 127.0.0.1:8765 ONLY. Accepts ONLY the dummy token `dummy-v178-not-a-token` (anything else, or mode
 * 401, is 401). Never logs headers: one line per request, `mode=<mode> <METHOD> <path>`. Every other path is
 * 404 (the other desktop cards show their own fixed 404 texts; expected). Mode ok is online-complete.json byte
 * for byte; rejected, absent and bad are one synthetic edit each. An unknown FAKE_MODE exits 2.
 * Box prototype for paper r1 (not repo code).
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = 8765;
export const DUMMY = "dummy-v178-not-a-token";
export const MODES = ["ok", "rejected", "absent", "bad", "401", "404"];
const PATHNAME = "/telemetry/sabretooth/link-health";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BODY_FILE = path.join(root, "scripts/fixtures/link-health-bodies/online-complete.json");
const BODY_401 = '{"detail":"Invalid token"}';
const BODY_404 = '{"detail":"Not Found"}';

function jsonEdit(buf, fn) { const d = JSON.parse(buf.toString("utf8")); fn(d); return Buffer.from(JSON.stringify(d)); }
export function syntheticBytes(mode, base) {
  if (mode === "rejected") return jsonEdit(base, (b) => { b.totals.rejected_payloads = 2; });
  if (mode === "absent") return jsonEdit(base, (b) => { delete b.totals.rejected_payloads; });
  if (mode === "bad") return jsonEdit(base, (b) => { b.totals.rejected_payloads = -1; });
  return null;
}
function send(res, status, body, extra) { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...(extra || {}) }); res.end(body); }

export function createFake(mode) {
  if (HOST !== "127.0.0.1") throw new Error("fake host must be loopback");
  if (!MODES.includes(mode)) throw new Error("unknown FAKE_MODE");
  const recorded = fs.readFileSync(BODY_FILE);
  if (recorded.includes(13) || recorded.includes(Buffer.from(DUMMY))) throw new Error("fixture carries a CR or the dummy token");
  const synthetic = { rejected: syntheticBytes("rejected", recorded), absent: syntheticBytes("absent", recorded), bad: syntheticBytes("bad", recorded) };
  return http.createServer((req, res) => {
    req.on("error", () => {}); res.on("error", () => {});
    const p = (req.url || "/").split("?")[0];
    console.log(`mode=${mode} ${req.method} ${p}`);
    if (req.method !== "GET" || p !== PATHNAME || mode === "404") return send(res, 404, BODY_404);
    if (req.headers.authorization !== "Bearer " + DUMMY || mode === "401") return send(res, 401, BODY_401, { "WWW-Authenticate": "Bearer" });
    if (mode === "ok") return send(res, 200, recorded);
    return send(res, 200, synthetic[mode]);
  });
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invoked) {
  const mode = process.env.FAKE_MODE || "";
  if (!MODES.includes(mode)) { console.log(`fake-magneto-api-v178: unknown FAKE_MODE (use one of: ${MODES.join(", ")})`); process.exit(2); }
  let server;
  try { server = createFake(mode); } catch (e) { console.log("fake-magneto-api-v178: " + e.message); process.exit(2); }
  server.once("error", () => { console.log("fake-magneto-api-v178: listen failed on 127.0.0.1:8765"); process.exit(1); });
  server.listen(PORT, HOST, () => {
    const a = server.address();
    if (!a || typeof a === "string" || a.address !== HOST || a.port !== PORT) { console.log("fake-magneto-api-v178: did not bind 127.0.0.1:8765"); process.exit(1); }
    console.log(`fake-magneto-api-v178: pid=${process.pid} mode=${mode} on http://${HOST}:${PORT} (dummy token only)`);
  });
}
