/**
 * v1.48 CI: friendly error text on the desktop cards. No deps, no network: the REAL src/*.js run in main-harness
 * with a stub invoke; the Rust side is read as text (the behaviour is `cargo test --locked friendly_err_tests`).
 * A1 window.ErrText exists, loaded before main.js, wording = link-health.js (label swapped)
 * A2 legacy raw texts (reqwest "error sending request for url (http://…)", serde "expected value") never reach
 *    a card text, a tooltip or a child line, in Ok-with-err snapshots AND in rejected invokes
 * A3 safe(): Rust-shaped texts pass unchanged; legacy shapes map to "<label> unreachable|timeout|unavailable (bad payload)"
 * A4 keep-last-good: 3 failed polls keep the value (kept + err class, "<err> · last update HH:MM" line), the 4th
 *    shows the error; a link-down "HTTP 504" and a stale value show at once; recovery drops the line
 * A5 Bus: one regex, /unauthorized|HTTP \d+|invalid ingest|bad payload/
 * A6 Rust: no "{label} {stage}: {e}" / "init failed: {e}" texts; friendly_net + http_text present
 * A7 (Teca B2) friendly_err_tests: 5 #[test]; each takes env_lock(), then set_var("MAGNETO_API_TOKEN", dummy or "")
 *    and set_var("MAGNETO_API_BASE_URL", 127.0.0.1 listener) before its first fetch_, so dotenvy never loads the
 *    real ../.env; 0 remove_var in the module; the module sits BEFORE link_health_tests (S9 keeps 6)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRealMain, makeEl } from "./main-harness.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => (fs.existsSync(path.join(root, p)) ? fs.readFileSync(path.join(root, p), "utf8") : "");
let n = 0;
const fails = [];
const ok = (c, msg) => { n++; if (!c) fails.push(msg); };
const eq = (a, b, msg) => ok(a === b, `${msg}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

function richEl(tag) {
  const el = makeEl(tag, []);
  el.className = "";
  el.classList = {
    contains: (c) => el.className.split(/\s+/).includes(c),
    toggle: (c, on) => { const s = new Set(el.className.split(/\s+/).filter(Boolean)); (on ?? !s.has(c)) ? s.add(c) : s.delete(c); el.className = [...s].join(" "); },
    add: (c) => el.classList.toggle(c, true), remove: (c) => el.classList.toggle(c, false),
  };
  el.contains = () => true;
  el.querySelector = () => null;
  return el;
}
/** el with a real parent, so ErrText can hang the "· last update" line after it */
function hosted(tag) {
  const p = richEl("div");
  const el = richEl(tag);
  p.appendChild(el);
  el.parentNode = p;
  p.insertBefore = (c, ref) => { const i = ref ? p.children.indexOf(ref) : -1; c.parent = p; c.parentNode = p; i < 0 ? p.children.push(c) : p.children.splice(i, 0, c); return c; };
  Object.defineProperty(el, "nextSibling", { get: () => p.children[p.children.indexOf(el) + 1] || null });
  el._host = p;
  return el;
}
function light(label) {
  const el = richEl("div"); const dot = richEl("span"); const mval = richEl("p"); const mlbl = richEl("div");
  mlbl.textContent = label; mval.textContent = "…";
  el.querySelector = (s) => (s === ".dot" ? dot : s === ".mval" ? mval : s === ".mlbl" ? mlbl : null);
  el._v = mval;
  return el;
}

const html = rd("src/index.html");
const js = rd("src/main.js");
const IDS = [...new Set([...js.matchAll(/getElementById\("([a-z0-9-]+)"\)/g)].map((m) => m[1]))];
const LIGHTS = ["ms-mqtt", "ms-myst", "ms-sabre", "ms-sent", "ms-apo"];
const SENT = ["status", "door", "manual", "auto", "cmd-230v", "d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "kb",
  "k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "id1"];
const MYST = ["power", "voltage", "current", "frequency", "energy"];
const URL = "http://127.0.0.1:18148/telemetry/x";
const RAW_REFUSED = (l) => `${l} fetch failed: error sending request for url (${URL})`;
const RAW_JSON = (l) => `${l} JSON: expected value at line 1 column 1`;
const RAW = /error sending request|error decoding|expected value|127\.0\.0\.1|https?:\/\/| fetch failed:| JSON:/;

async function boot(invoke) {
  const h = await loadRealMain(root, { invoke });
  for (const id of IDS) if (!(id in h.els) || id === "power-peak") h.els[id] = LIGHTS.includes(id) ? light(id) : hosted("p");
  return h;
}
function strings(el, out = [], seen = new Set()) {
  if (!el || typeof el !== "object" || seen.has(el)) return out;
  seen.add(el);
  for (const v of [el.textContent, el.title, el.attrs && el.attrs.title, el.attrs && el.attrs["aria-label"]]) if (typeof v === "string" && v) out.push(v);
  for (const c of el.children || []) strings(c, out, seen);
  if (el._v) strings(el._v, out, seen);
  if (el._host) strings(el._host, out, seen);
  return out;
}

// ---- A1 ----
const tags = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
ok(tags.includes("errtext.js") && tags.indexOf("errtext.js") < tags.indexOf("main.js"), "A1 errtext.js loaded before main.js");
const lh = rd("src/link-health.js");
const et = rd("src/errtext.js");
const q = (s, name) => { const m = new RegExp(`\\b${name} = "([^"]+)"`).exec(s); return m ? m[1] : null; };
eq(q(et, "UNAUTH"), q(lh, "UNAUTH"), "A1 UNAUTH text = link-health.js");
for (const [name, label] of [["E_TIMEOUT", "timeout"], ["E_UNREACH", "unreachable"], ["E_BAD", "unavailable (bad payload)"]]) {
  eq(q(lh, name), "link health " + label, `A1 link-health.js ${name} shape`);
}

// ---- A2 ----
for (const [round, mk] of [["refused", RAW_REFUSED], ["bad JSON", RAW_JSON]]) {
  for (const mode of ["Ok-with-err", "rejected"]) {
    let h;
    try {
      h = await boot((cmd) => {
        if (mode === "Ok-with-err" && cmd === "fetch_sentinel_snapshot") return Promise.resolve(Object.fromEntries(SENT.map((k) => [k, { err: mk(k) }])));
        if (mode === "Ok-with-err" && cmd === "fetch_mystique_snapshot") return Promise.resolve(Object.fromEntries(MYST.map((k) => [k, { err: mk(k) }])));
        return Promise.reject(mk(cmd.replace(/^fetch_/, "").replace(/_/g, " ")));
      });
      await h.boot();
      await h.advance(1000);
    } catch (e) { ok(false, `A2 ${round}/${mode} render crashed: ${e && e.message}`); continue; }
    const bad = [];
    for (const id of Object.keys(h.els)) for (const s of strings(h.els[id])) if (RAW.test(s)) bad.push(`${id}: ${s.slice(0, 90)}`);
    eq(bad.length, 0, `A2 ${round}/${mode}: no raw reqwest/serde text or URL on any card, tooltip or line (${bad.slice(0, 3).join(" | ")})`);
    const door = h.els.door ? h.els.door.textContent : "";
    if (mode === "Ok-with-err") eq(door, round === "refused" ? "door unreachable" : "door unavailable (bad payload)", `A2 ${round}/${mode}: door card text`);
  }
}

// ---- A3 ----
let E = null;
try { const h = await boot(() => Promise.reject("x")); E = h.ctx.ErrText; } catch { /* A3 fails below */ }
ok(E && typeof E.safe === "function" && typeof E.fail === "function" && typeof E.ok === "function", "A3 window.ErrText.{safe,fail,ok}");
if (E) {
  for (const s of ["door unreachable", "power timeout", "events unavailable (bad payload)", "bill-check unavailable (HTTP 500)",
    "unauthorized (check MAGNETO_API_TOKEN)", "MAGNETO_API_TOKEN is not set", "http client unavailable", "door HTTP 504",
    "power_w stale (HTTP 504)", "no sentinel kb yet (FastAPI 503)", "invalid door payload"]) eq(E.safe(s, "x"), s, `A3 passes "${s}"`);
  eq(E.safe(RAW_REFUSED("door")), "door unreachable", "A3 legacy fetch failed → unreachable");
  eq(E.safe(RAW_JSON("hours")), "hours unavailable (bad payload)", "A3 legacy JSON → bad payload");
  eq(E.safe("dht connect timeout"), "dht timeout", "A3 legacy connect timeout → timeout");
  eq(E.safe("TypeError: x is undefined at main.js:12", "events"), "events unreachable", "A3 unknown shape → <fallback label> unreachable");
  eq(E.E_HTTP("bill-check", 500), "bill-check unavailable (HTTP 500)", "A3 E_HTTP shape");
}

// ---- A4 keep-last-good (door, 12 s ticks) ----
const cases = (JSON.parse(rd("scripts/fixtures/snapshot-results.json") || "{}").cases) || {};
if (cases.S01 && cases.S12 && cases.S04) {
  let snap = cases.S01.snapshot;
  const h = await boot((cmd) => (cmd === "fetch_sentinel_snapshot" ? Promise.resolve(JSON.parse(JSON.stringify(snap))) : Promise.reject(`${cmd} unreachable`)));
  await h.boot(); await h.advance(1000);
  const door = h.els.door;
  const line = () => { const nx = door.nextSibling; return nx && nx.className === "err-line" ? nx.textContent : null; };
  eq(door.textContent, "CLOSED", "A4 good poll shows CLOSED");
  snap = cases.S12.snapshot;
  for (let i = 1; i <= 3; i++) {
    await h.advance(12000);
    eq(door.textContent, "CLOSED", `A4 failed poll ${i}: last good value kept`);
    ok(/\bkept\b/.test(door.className) && /\berr\b/.test(door.className), `A4 failed poll ${i}: class kept + err, got "${door.className}"`);
    ok(/^door unreachable · last update \d\d:\d\d$/.test(line() || ""), `A4 failed poll ${i}: muted line, got ${JSON.stringify(line())}`);
  }
  await h.advance(12000);
  eq(door.textContent, "door unreachable", "A4 failed poll 4: error shown");
  eq(line(), null, "A4 failed poll 4: no muted line");
  snap = cases.S01.snapshot; await h.advance(12000);
  eq(door.textContent, "CLOSED", "A4 recovery: value back");
  ok(!/\bkept\b/.test(door.className) && line() === null, "A4 recovery: no kept class, no line");
  snap = cases.S04.snapshot; await h.advance(12000);
  eq(door.textContent, "door HTTP 504", "A4 link-down HTTP 504 shows at once (not kept)");
  eq(line(), null, "A4 HTTP 504: no muted line");
} else ok(false, "A4 snapshot fixtures S01/S04/S12 present");

// ---- A5 Bus ----
const busRe = [...js.matchAll(/\/unauthorized\|[^/\n]*\//g)].map((m) => m[0]);
eq(JSON.stringify(busRe), JSON.stringify(["/unauthorized|HTTP \\d+|invalid ingest|bad payload/"]), "A5 one Bus regex");

// ---- A6 Rust texts ----
const rs = rd("src-tauri/src/lib.rs");
ok(/fn friendly_net\(/.test(rs) && /fn http_text\(/.test(rs), "A6 lib.rs has friendly_net + http_text");
ok(!/\{label\} \{stage\}: \{e\}/.test(rs) && !/init failed: \{e\}/.test(rs), "A6 lib.rs never formats a reqwest error into a card text");

// ---- A7 (Teca B2) token rule ----
const iF = rs.indexOf("mod friendly_err_tests {");
const iL = rs.indexOf("mod link_health_tests {");
ok(iF > 0 && iL > iF, "A7 friendly_err_tests present and BEFORE link_health_tests (check-link-health S9 keeps 6)");
const mod = iF > 0 && iL > iF ? rs.slice(iF, iL) : "";
eq((mod.match(/remove_var/g) || []).length, 0, "A7 0 remove_var in friendly_err_tests");
const tests = mod.split("#[test]").slice(1);
eq(tests.length, 5, "A7 friendly_err_tests has 5 #[test]");
tests.forEach((t, i) => {
  const name = (/fn (\w+)/.exec(t) || [])[1] || `#${i + 1}`;
  const iLock = t.indexOf("env_lock()");
  const iSet = t.search(/set_var\("MAGNETO_API_TOKEN",/);
  const iFetch = t.search(/\bfetch_\w+\(/);
  ok(iLock >= 0 && iSet > iLock && iFetch > iSet, `A7 ${name}: env_lock() then set_var("MAGNETO_API_TOKEN", …) before the first fetch_`);
  const iBase = t.search(/set_var\("MAGNETO_API_BASE_URL",/);
  ok(iBase > iSet && iFetch > iBase && !/192\.168\./.test(t), `A7 ${name}: MAGNETO_API_BASE_URL set to a local listener before the first fetch_ (no LAN address)`);
});

if (fails.length) {
  for (const f of fails) console.log("FAIL " + f);
  console.log(`check-friendly-errors: ${n - fails.length}/${n}`);
  process.exit(1);
}
console.log(`check-friendly-errors: ${n}/${n}`);
