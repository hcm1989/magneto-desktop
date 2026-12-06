#!/usr/bin/env node
/**
 * CI: v1.78 desktop link-health card, "bad status payloads ignored: N since API start" (mirror of web v1.77,
 * magneto-web 8230a63b). No deps, no network, no token. Rows LR1-LR9; failures are collected, never a crash.
 * --base is fail-on-main: it loads src/link-health.js from LINK_REJ_BASE with `git show` (sha256-pinned), runs
 * LR1-LR8 on it and expects exactly {LR1..LR7} FAIL and {LR8} PASS; then prints BASE-FAIL OK.
 * LINK_REJ_BASE and LINK_REJ_NO_FETCH are read only inside --base. Box prototype for paper r1 (not repo code).
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeEl } from "./main-harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(path.join(HERE, ".."));
const BASE = process.argv.includes("--base");
const LINE2 = "bad status payloads ignored: 2 since API start";
const LINE1 = "bad status payloads ignored: 1 since API start";
const E_BAD = "link health unavailable (bad payload)";
const UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
const BASE_COMMIT = "53692e1ed8682717995a0fac10ba912678cfd0b5";
const BASE_PINS = { "src/link-health.js": "a2bb6acea54ead8cc9ea086ecb0e23e2a1b583f9be1a6ddaf38fb08b7d6edf3a" };
const GUARD_PINS = {
  "src-tauri/src/lib.rs": "67509e69a3991d1618aea13263c709947693504e0397ee5feb81f7974b0333d7",
  "src/main.js": "20d3e05651719799e3b13ba518988d50c18e3db133d3a5416c031171a32d5f3a",
  "src/index.html": "98a02ac7b1abd144246456e948990074064412eb622dc04f67a0a1b1ac44a1d5",
  "src/errtext.js": "6118f15b93f767c36bab89a6928eb3aa06d2aebbcadb6e957d05df02a32c7d62",
};
const GIT = ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.fsmonitor=false", "--no-optional-locks"];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const J = (x) => JSON.stringify(x);
const rdB = (p) => { try { return fs.readFileSync(path.join(ROOT, p)); } catch { return null; } };
const rd = (p) => { const b = rdB(p); return b === null ? "" : b.toString("utf8"); };
const clone = (o) => JSON.parse(JSON.stringify(o));
const tryRun = (f) => { try { return f(); } catch { return undefined; } };

function loadModel(src) {
  try { const c = { console }; c.window = c; vm.createContext(c); vm.runInContext(src, c); return c.window.LinkHealth || null; } catch { return null; }
}
function git(args) {
  return spawnSync("git", [...GIT, ...args], { cwd: ROOT, shell: false, encoding: "buffer", maxBuffer: 1 << 24 });
}
function baseStop(why) { console.log("BASE-LOAD STOP " + why); process.exit(1); }

const FIXDIR = "scripts/fixtures/link-health-bodies";
const NAMES = (() => { try { return fs.readdirSync(path.join(ROOT, FIXDIR)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort(); } catch { return []; } })();
const B = Object.fromEntries(NAMES.map((n) => [n, tryRun(() => JSON.parse(rd(FIXDIR + "/" + n + ".json")))]));
const GOOD = B["online-complete"];
const withR = (v) => { const b = clone(GOOD); b.totals.rejected_payloads = v; return b; }; // synthetic, one edit
const absent = () => { const b = clone(GOOD); delete b.totals.rejected_payloads; return b; }; // synthetic, one edit
const inv = (body) => ({ code: 200, body, timeout: false });

function rows(L) {
  const R = new Map();
  const t = (id, f) => { let v = false; try { v = f() === true; } catch { v = false; } R.set(id, v); };
  t("LR1", () => NAMES.length === 12 && NAMES.every((n) => { const r = L.fromInvoke(inv(B[n])); return r.ok === true && r.body.totals.rejected_payloads === 0; }) &&
    L.fromInvoke(inv(withR(2))).body.totals.rejected_payloads === 2 && !("rejected_payloads" in L.fromInvoke(inv(absent())).body.totals));
  t("LR2", () => { const n2 = L.normalizeLinkHealth(withR(2)), n0 = L.normalizeLinkHealth(withR(0)), na = L.normalizeLinkHealth(absent());
    return n2.ok === true && n2.rejected === 2 && n0.ok === true && n0.rejected === 0 && na.ok === true && na.rejected === null; });
  t("LR3", () => [-1, 1.5, "2", null, true, false, Number.NaN, Infinity, -Infinity, [], {}].every((v) => {
    const n = L.normalizeLinkHealth(withR(v)); return n.ok === false && n.code === 200 && n.error === E_BAD; }) &&
    J(L.fromInvoke(inv(withR(-1)))) === J({ ok: false, code: 200, error: E_BAD }));
  const card = (b) => L.buildLinkHealthCard(L.stepLinkHealth(null, L.fromInvoke(inv(b))));
  t("LR4", () => card(withR(2)).rejected === LINE2 && card(withR(1)).rejected === LINE1 && card(withR(0)).rejected === null &&
    card(absent()).rejected === null && L.buildLinkHealthCard(L.createLinkHealthState()).rejected === null);
  t("LR5", () => { const b = withR(2); b.totals.changed_across_api_gap = 3; let s = L.stepLinkHealth(null, L.fromInvoke(inv(b)));
    s = L.stepLinkHealth(s, { ok: false, code: 401, error: UNAUTH }); const a = L.buildLinkHealthCard(s).aria;
    const ig = a.indexOf("; changed across an API gap: at least 3"), ir = a.indexOf("; " + LINE2), ie = a.indexOf("; " + UNAUTH);
    return ig > 0 && ir > ig && ie > ir && card(withR(0)).aria.indexOf("bad status payloads") < 0; });
  t("LR6", () => { let s = L.stepLinkHealth(null, L.fromInvoke(inv(withR(2)))); const out = [];
    for (let i = 0; i < 4; i++) { s = L.stepLinkHealth(s, L.fromInvoke({ code: 401, body: null, timeout: false })); out.push(L.buildLinkHealthCard(s)); }
    return [0, 1, 2].every((i) => out[i].greyed === true && out[i].rejected === LINE2 && out[i].error === UNAUTH + " \u00b7 last update 23:41") &&
      out[3].empty === true && out[3].rejected === null && out[3].error === UNAUTH; });
  t("LR7", () => {
    const log = [];
    const doc = { createElement: (tag) => makeEl(tag, log), createTextNode: (s) => ({ textContent: String(s), children: [] }) };
    const mk = () => { const host = makeEl("section", log); host.ownerDocument = doc; const h2 = makeEl("h2", log), foot = makeEl("span", log), body = makeEl("div", log);
      host.querySelector = (sel) => ({ "#sabretooth-link-title": h2, ".lh-foot": foot, ".lh-body": body })[sel] || null; return { host, body }; };
    const walk = (e, all = []) => { all.push(e); for (const c of e.children || []) walk(c, all); return all; };
    const draw = (st) => { const { host, body } = mk(); L.renderLinkHealthCard(host, L.buildLinkHealthCard(st)); return walk(body); };
    let s = L.stepLinkHealth(null, L.fromInvoke(inv(withR(2))));
    const ok = draw(s).filter((e) => e.attrs && e.attrs["data-link-rejected"] === "1");
    s = L.stepLinkHealth(s, { ok: false, code: 401, error: UNAUTH });
    const all = draw(s); const dim = all.filter((e) => (" " + (e.className || "") + " ").includes(" lh-dim "));
    const kept = dim.length === 1 ? walk(dim[0]).filter((e) => e.attrs && e.attrs["data-link-rejected"] === "1") : [];
    const none = draw(L.stepLinkHealth(null, L.fromInvoke(inv(withR(0))))).filter((e) => e.attrs && "data-link-rejected" in e.attrs);
    const src = rd("src/link-health.js"); const outside = src.slice(Math.max(0, src.indexOf("// ---- /MODEL ----")));
    return ok.length === 1 && ok[0].tagName === "P" && ok[0].className === "lh-gap" && ok[0].textContent === LINE2 && ok[0].children.length === 0 &&
      kept.length === 1 && kept[0].textContent === LINE2 && none.length === 0 && log.length === 0 &&
      (outside.match(/data-link-rejected/g) || []).length === 1 && !/innerHTML|insertAdjacentHTML|outerHTML/.test(outside); });
  t("LR8", () => Object.entries(GUARD_PINS).every(([p, h]) => { const b = rdB(p); return b !== null && sha(b) === h; }) &&
    L.LINK_HEALTH_POLL_MS === 30000 && L.KEEP_FAILS === 3 && tryRun(() => JSON.parse(rd("package.json")).version) === "0.16.0");
  return R;
}

function lr9() {
  const ci = rd(".github/workflows/ci.yml");
  const want = "        run: node scripts/check-title-version.mjs --base\n" +
    "      - run: node scripts/check-link-rejected.mjs\n" +
    "      - name: check-link-rejected --base (fail-on-main, v1.78)\n" +
    "        env:\n" +
    "          LINK_REJ_BASE: " + BASE_COMMIT + "\n" +
    "        run: node scripts/check-link-rejected.mjs --base\n" +
    "      - name: cargo check --locked\n";
  return !ci.includes("\r") && ci.split(want).length === 2 && ci.split("node scripts/check-link-rejected.mjs").length === 3 && !ci.includes("fake-magneto-api-v178");
}

if (!BASE) {
  const L = loadModel(rd("src/link-health.js"));
  const R = L ? rows(L) : new Map(["LR1", "LR2", "LR3", "LR4", "LR5", "LR6", "LR7", "LR8"].map((k) => [k, false]));
  R.set("LR9", lr9());
  for (const [k, v] of R) console.log(k + " " + (v ? "PASS" : "FAIL"));
  const n = [...R.values()].filter(Boolean).length;
  console.log("check-link-rejected: " + n + "/" + R.size + " PASS");
  process.exit(n === R.size ? 0 : 1);
} else {
  const base = process.env.LINK_REJ_BASE || "";
  if (!/^[0-9a-f]{40}$/.test(base)) baseStop("LINK_REJ_BASE is not 40 lowercase hex");
  if (base !== BASE_COMMIT) baseStop("LINK_REJ_BASE is not the pinned base");
  if (git(["cat-file", "-e", base + "^{commit}"]).status !== 0) {
    if (process.env.LINK_REJ_NO_FETCH === "1") baseStop("base commit absent and LINK_REJ_NO_FETCH=1");
    if (git(["fetch", "--depth=1", "--no-tags", "origin", base]).status !== 0) baseStop("fetch --no-tags failed");
  }
  const files = {};
  for (const [p, want] of Object.entries(BASE_PINS)) {
    const r = git(["show", base + ":" + p]);
    if (r.status !== 0) baseStop("git show " + p);
    if (sha(r.stdout) !== want) baseStop("pin " + p + " " + sha(r.stdout));
    files[p] = r.stdout.toString("utf8");
  }
  const L = loadModel(files["src/link-health.js"]);
  if (!L) baseStop("base model did not load");
  const R = rows(L);
  for (const [k, v] of R) console.log("base " + k + " " + (v ? "PASS" : "FAIL"));
  const fails = [...R].filter(([, v]) => !v).map(([k]) => k).join(" "), passes = [...R].filter(([, v]) => v).map(([k]) => k).join(" ");
  const okSets = fails === "LR1 LR2 LR3 LR4 LR5 LR6 LR7" && passes === "LR8";
  console.log("base FAIL=[" + fails + "] PASS=[" + passes + "]");
  console.log(okSets ? "BASE-FAIL OK" : "BASE-FAIL STOP");
  process.exit(okSets ? 0 : 1);
}
