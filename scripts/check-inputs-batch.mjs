#!/usr/bin/env node
/**
 * CI: v1.08 Sentinel inputs line (desktop) — batch route only (no 12-call fallback, no 404 memo) + line goldens.
 * The Rust side (exactly 1 request per tick even on a 404, results === main, 404 → main's 401 result) is checked
 * by `cargo test --locked inputs_batch` (expects 5 passed). Here: every I01–I12 + P504 result recorded on main
 * b14d9b0 (scripts/fixtures/inputs-batch-golden.json) goes through main.js's invoke mapping and the REAL
 * src/inputs.js renderer into a fake DOM; text / opacity / colours must equal the lines recorded on main
 * (scripts/fixtures/inputs-batch-lines.json, GEN=1). I07 / P504 are fake-only states. Plus pins. Named FAILs.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { makeEl } from "./main-harness.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const assert = (c, msg) => { n++; if (!c) fails.push(msg); };
const read = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
const KEYS = ["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "manual", "auto"];

const sandbox = { document: { createElement: (t) => makeEl(t, []) } };
sandbox.window = sandbox;
let SI = null;
try { vm.createContext(sandbox); vm.runInContext(read("src/inputs.js"), sandbox, { filename: "inputs.js" }); SI = sandbox.SentinelInputs; } catch {}
assert(!!SI, "inputs.js loads");
const cases = JSON.parse(read("scripts/fixtures/inputs-batch-golden.json") || "{}").cases || {};
// main.js:1520-1526 mapping: Ok → Object.assign({ok:true}, r); Err → {ok:false}
const asInvoke = (s) => (s.startsWith("ERR:") ? { ok: false } : Object.assign({ ok: true }, JSON.parse(s)));
const lines = {};
if (SI) {
  const prev = SI.stepInputs(null, { ok: true, status: "online", status_link_down: false, link_down: [], leaves: Object.fromEntries(KEYS.map((k) => [k, "ON"])) });
  for (const [id, s] of Object.entries(cases)) {
    const host = makeEl("p", []);
    // v1.08: the I10 (404) command result is main's I08 (401) result — asserted by the cargo e2e test
    const r = !process.env.GEN && id === "I10" ? cases.I08 : s;
    SI.renderInputsLine(host, SI.buildInputsLine(SI.stepInputs(prev, asInvoke(r))));
    lines[id] = { text: host.text, opacity: host.style.opacity, greyed: host.getAttribute("data-greyed"), colors: host.children.map((c) => c.style.color).join(",") };
  }
}
if (process.env.GEN === "1") { console.log(JSON.stringify({ _source: "magneto-desktop bd6bc88 GEN=1", lines }, null, 1)); process.exit(0); }
const G = JSON.parse(read("scripts/fixtures/inputs-batch-lines.json") || "{}").lines || {};
const ids = ["I01", "I02", "I03", "I04", "I05", "I06", "I07", "I08", "I09", "I10", "I11", "I12", "P504"];
for (const id of ids) {
  assert(id in cases, `golden result ${id} present`);
  const want = id === "I10" ? "I08" : id; // v1.08: 404 → main's 401 line
  assert(JSON.stringify(lines[id]) === JSON.stringify(G[want]), `${id} rendered line === main ${want}${["I07", "P504"].includes(id) ? " [fake-only]" : ""}: got ${JSON.stringify(lines[id])} want ${JSON.stringify(G[want])}`);
}
assert(G.I08 && G.I08.text === "inputs unavailable" && G.I04 && G.I04.greyed === "1", "golden sanity: 401 unavailable, 504 greyed");

// --- wiring pins ---
const rs = read("src-tauri/src/lib.rs");
const html = read("src/index.html");
const conf = read("src-tauri/tauri.conf.json");
const pkg = JSON.parse(read("package.json") || "{}");
const ci = read(".github/workflows/ci.yml");
assert(html.includes("<title>Magneto — v0.16.0</title>") && conf.includes('"title": "Magneto — v0.16.0"'), "titles v1.52");
assert(pkg.version === "0.16.0", "package 0.16.0");
assert(rs.includes('const INPUTS_BATCH_PATH: &str = "/telemetry/sabretooth/sentinel/inputs";'), "batch route constant");
assert(!/fetch_sentinel_inputs_fanout|INPUTS_BATCH_404_MEMO|INPUTS_BATCH_MISSING_UNTIL|inputs_batch_missing|inputs_batch_memo_expire_for_test|InputsBatch/.test(rs), "v1.08: no fan-out, no 404 memo, no Fallback");
const fb = rs.slice(rs.indexOf("pub fn inputs_from_batch"), rs.indexOf("#[tauri::command]\nasync fn fetch_sentinel_inputs()"));
assert(/if code == 401 \|\| code == 404 \{\s*return Err\("inputs unavailable"\.to_string\(\)\);/.test(fb), "404 → inputs unavailable (same as 401)");
const cmd = rs.slice(rs.indexOf("async fn fetch_sentinel_inputs()"), rs.indexOf("// v1.01: read-only load-shed dry-run SUMMARY"));
assert(/inputs_from_batch\(code, body\.as_ref\(\)\)\s*\}/.test(cmd) && (cmd.match(/get_input\(/g) || []).length === 1, "command: exactly one get_input (the batch)");
assert(/get_input\(INPUTS_BATCH_PATH\.to_string\(\)\)\.await\.map_err\(\|_\| "inputs unavailable"\.to_string\(\)\)\?/.test(cmd), "network / bad JSON → unavailable, no fallback");
assert(!/relay\/|\/set|\.post\(|\.put\(|\.patch\(|\.delete\(/.test((fb + cmd).replace(/^\s*\/\/.*$/gm, "")), "GET only");
const main = read("src/main.js");
assert(/invoke\("fetch_sentinel_inputs"\)/.test(main) && !/fetch_sentinel_inputs_fanout|INPUTS_BATCH/.test(main), "main.js unchanged invoke");
assert(/cargo test --locked inputs_batch 2>&1[\s\S]{0,200}'5 passed'/.test(ci), "CI runs cargo test inputs_batch (5 passed)");
if (fails.length) { for (const f of fails) console.error("FAIL", f); console.error(`check-inputs-batch: ${fails.length}/${n} failed`); process.exit(1); }
console.log(`check-inputs-batch: ${n} asserts OK`);
