#!/usr/bin/env node
/**
 * CI: v1.56 Mystique energy-cost card. No deps. Optional argv[2] is the repo root
 * (default: this repo) so the same script can be pointed at main 70970c5e.
 * Pins fixture sha256, the happy-7 totals line, per-mode euro totals, titles v1.56,
 * textContent-only render, no eurh / no hardcoded tariff, RAW_RE, and the cargo token rules.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const HAPPY7 = "56.725 kWh · energy €9.28 · power €1.98 · total €11.26";
const PRICE = "0.1638 €/kWh · 0.2833 €/day";
const SHAS = {
  "happy-31.json": "58526cf93f90a0e80e62dd35de0fb41ca2433ce52b2f823b7fc9b12204eadf6e",
  "happy-7.json": "8e7f9310c284a665f571e843e4a2c079f8445f8dd768de3ff3a00da102da0f59",
  "missing.json": "cc4a734d549b65ddf07c20396a627329eb440fe07bb4e69ef61c337dfeead08a",
  "mixed.json": "5addcb9604479f6125781c91aa992a0f11414185fb2d6685c7bdfb533bed844f",
  "partial.json": "4d6cda9bcb12fea4b278230c4e69b194cf5f389991e848faa53a86febac47859",
};

let n = 0;
const fails = [];
function ok(cond, msg) {
  n++;
  if (!cond) fails.push(msg);
}
function rd(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return null; }
}
function rb(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel)); } catch { return null; }
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

const bodies = {};
for (const [name, want] of Object.entries(SHAS)) {
  const buf = rb(path.join("scripts/fixtures/energy-cost-bodies", name));
  ok(buf != null && sha(buf) === want, `fixture ${name} sha256 ${want}`);
  if (buf) {
    try { bodies[name] = JSON.parse(buf.toString("utf8")); } catch { bodies[name] = null; }
    ok(bodies[name] != null, `fixture ${name} parses`);
  }
}

const ecSrc = rd("src/energy-cost.js");
const billSrc = rd("src/billcard.js");
const errSrc = rd("src/errtext.js");
ok(!!ecSrc, "src/energy-cost.js present");
ok(!!ecSrc && !/eurh/.test(ecSrc), "energy-cost.js does not mention eurh");
ok(!!ecSrc && !/0\.1638/.test(ecSrc) && !/0\.2833/.test(ecSrc), "energy-cost.js has no hardcoded tariff");
ok(!!ecSrc && !/innerHTML|insertAdjacentHTML|outerHTML/.test(ecSrc), "energy-cost.js has no raw-HTML sink");
ok(!!ecSrc && /textContent/.test(ecSrc), "energy-cost.js render path uses textContent");

let EC = null;
let ErrText = null;
if (ecSrc && billSrc && errSrc) {
  let innerHits = 0;
  function makeNode() {
    const node = {
      children: [],
      style: {},
      attrs: {},
      className: "",
      textContent: "",
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren() { this.children.length = 0; },
    };
    Object.defineProperty(node, "innerHTML", { set() { innerHits++; }, get() { return ""; } });
    return node;
  }
  const ctx = {
    console,
    document: { createElement: () => makeNode() },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  try {
    vm.createContext(ctx);
    vm.runInContext(billSrc, ctx, { filename: "billcard.js" });
    vm.runInContext(errSrc, ctx, { filename: "errtext.js" });
    vm.runInContext(ecSrc, ctx, { filename: "energy-cost.js" });
    EC = ctx.EnergyCost;
    ErrText = ctx.ErrText;
  } catch (e) {
    ok(false, "energy-cost.js failed to load: " + (e && e.message));
  }
  ok(!!EC, "window.EnergyCost");
  if (EC) {
    ok(EC.ENERGY_COST_POLL_MS === 300000, "ENERGY_COST_POLL_MS 300000");
    ok(EC.ENERGY_COST_DAYS_KEY === "magneto.desktop.energyCostDays", "days key");
    ok(EC.CAPTION_7 === "7 days, incl. today so far", "CAPTION_7");
    ok(EC.CAPTION_31 === "30 days + today, incl. today so far", "CAPTION_31");
    ok(EC.VAT_NOTE === "ex-VAT, before taxes/fees", "VAT_NOTE");
    const store = {
      m: new Map(),
      getItem(k) { return this.m.has(k) ? this.m.get(k) : null; },
      setItem(k, v) { this.m.set(k, String(v)); },
      removeItem(k) { this.m.delete(k); },
    };
    ok(EC.readStoredEnergyCostDays(store) === 7, "stored default 7");
    EC.writeStoredEnergyCostDays(store, 31);
    ok(store.getItem(EC.ENERGY_COST_DAYS_KEY) === "31" && EC.readStoredEnergyCostDays(store) === 31, "31 is stored");
    EC.writeStoredEnergyCostDays(store, 7);
    ok(store.getItem(EC.ENERGY_COST_DAYS_KEY) == null && EC.readStoredEnergyCostDays(store) === 7, "7 removes the key");
    ok(EC.readStoredEnergyCostDays({ getItem() { throw new Error("nope"); } }) === 7, "throwing storage → 7");

    function viewOf(name) {
      return EC.renderEnergyCost(EC.normalizeEnergyCost(bodies[name]));
    }
    if (bodies["happy-7.json"]) {
      const v = viewOf("happy-7.json");
      ok(v && v.totals === HAPPY7, "happy-7 totals line " + JSON.stringify(v && v.totals));
      ok(v && v.prices === PRICE, "happy-7 price line " + JSON.stringify(v && v.prices));
      ok(v && v.lower == null, "happy-7 has no lower-bound note");
      ok(v && v.vat === EC.VAT_NOTE, "happy-7 VAT note");
      ok(v && v.caption === EC.CAPTION_7, "happy-7 caption");
      ok(v && !JSON.stringify(v).includes("bill_check"), "happy-7 hides source");
      const host = makeNode();
      EC.paintEnergyCost(host, v, 7);
      const texts = host.children.map((c) => c.textContent);
      ok(texts.includes(HAPPY7), "paint textContent includes the happy-7 line");
      ok(texts.includes(EC.CAPTION_7), "paint textContent includes the caption");
      ok(innerHits === 0, "paint did not write innerHTML");
    }
    if (bodies["happy-31.json"]) {
      const v = viewOf("happy-31.json");
      ok(v && typeof v.totals === "string" && v.totals.includes("energy €41.10") && v.totals.includes("total €49.88"), "happy-31 energy €41.10 total €49.88, got " + JSON.stringify(v && v.totals));
      ok(v && v.caption === EC.CAPTION_31, "happy-31 caption");
      ok(v && v.prices === PRICE, "happy-31 price line");
    }
    const totalsOf = (name) => {
      const v = viewOf(name);
      return v && v.totals;
    };
    if (bodies["missing.json"]) {
      const v = viewOf("missing.json");
      ok(totalsOf("missing.json") && totalsOf("missing.json").includes("total €10.02"), "missing total €10.02, got " + JSON.stringify(totalsOf("missing.json")));
      ok(v && v.lower === "lower bound · 1 missing", "missing lower bound is M only, got " + JSON.stringify(v && v.lower));
      ok(v && v.vat === EC.VAT_NOTE, "missing VAT note");
    }
    if (bodies["mixed.json"]) {
      const v = viewOf("mixed.json");
      ok(totalsOf("mixed.json") && totalsOf("mixed.json").includes("total €9.77"), "mixed total €9.77, got " + JSON.stringify(totalsOf("mixed.json")));
      ok(v && v.lower === "lower bound · 1 missing · 1 partial", "mixed M/P from days[] not days_partial, got " + JSON.stringify(v && v.lower));
      ok(bodies["mixed.json"].totals.days_partial === 2 && v && v.lower.indexOf("2 partial") < 0, "mixed does not print totals.days_partial");
    }
    if (bodies["partial.json"]) {
      const v = viewOf("partial.json");
      ok(totalsOf("partial.json") && totalsOf("partial.json").includes("total €11.26"), "partial total €11.26, got " + JSON.stringify(totalsOf("partial.json")));
      ok(v && v.lower === "lower bound · 1 partial", "partial lower bound is P only, got " + JSON.stringify(v && v.lower));
    }
    if (bodies["happy-7.json"]) {
      const bad = JSON.parse(JSON.stringify(bodies["happy-7.json"]));
      bad.schema_version = 2;
      const nrm = EC.normalizeEnergyCost(bad);
      const rv = EC.renderEnergyCost(nrm);
      const blob = JSON.stringify(rv);
      ok(nrm && nrm.ok === false && nrm.error === "energy cost: unsupported schema", "schema 2 text");
      ok(rv && rv.totals == null && rv.prices == null && !/56\.725|€/.test(blob), "schema 2 renders no numbers");
      const bare = JSON.parse(JSON.stringify(bodies["happy-7.json"]));
      delete bare.prices;
      const pv = EC.renderEnergyCost(EC.normalizeEnergyCost(bare));
      ok(pv && pv.ok === true && pv.prices == null && pv.totals === HAPPY7, "missing prices omit the price line");
    }
    ok(EC.errorColor("no energy_wh yet (FastAPI 503)") === "#6b7280", "503 energy_wh waiting grey");
    ok(EC.errorColor("no energy days yet (FastAPI 503)") === "#6b7280", "503 energy days waiting grey");
    ok(EC.errorColor("energy cost unavailable (HTTP 504)") === "#f0a8a8", "504 red");
    ok(EC.catchEnergyCost("energy cost: unsupported schema") === "energy cost: unsupported schema", "catch keeps the schema string");
    ok(EC.catchEnergyCost("days unavailable") === "days unavailable", "catch keeps days unavailable");
    const rawSend = EC.catchEnergyCost("error sending request: connection refused");
    const rawDec = EC.catchEnergyCost("error decoding response body");
    const rawBoom = EC.catchEnergyCost(new Error("boom secret"));
    ok(ErrText && ErrText.RAW_RE && !ErrText.RAW_RE.test(rawSend) && rawSend === "energy cost unreachable", "RAW_RE send → unreachable, got " + JSON.stringify(rawSend));
    ok(rawDec === "energy cost unavailable (bad payload)", "decode → bad payload, got " + JSON.stringify(rawDec));
    ok(rawBoom === "energy cost unreachable" && !/boom secret/.test(rawBoom), "e.message is not shown");
    ok(!/textContent\s*=\s*[a-zA-Z.]*\.message/.test(ecSrc), "textContent is never assigned from .message");
  }
}

const html = rd("src/index.html") || "";
const conf = rd("src-tauri/tauri.conf.json") || "";
const main = rd("src/main.js") || "";
const lib = rd("src-tauri/src/lib.rs") || "";
const ci = rd(".github/workflows/ci.yml") || "";
const pkg = rd("package.json");
const cargo = rd("src-tauri/Cargo.toml") || "";
ok(html.includes("<title>Magneto — v1.60</title>") && html.includes("<h1>Magneto — v1.60</h1>"), "html title and h1 v1.56");
ok(html.includes("web v1.51 · desktop v1.60"), "subtitle web v1.51 · desktop v1.60");
ok(conf.includes('"title": "Magneto — v1.60"'), "tauri window title v1.56");
ok(pkg && JSON.parse(pkg).version === "0.15.0" && /"version": "0.15.0"/.test(conf) && /(^|\n)\[package\][\s\S]*?\nversion = "0\.15\.0"/.test(cargo), "package / tauri / Cargo stay 0.15.0");
const iDays = html.indexOf('id="energy-days"');
const iCost = html.indexOf('id="energy-cost"');
const iBill = html.indexOf('id="bill-check"');
ok(iDays >= 0 && iCost > iDays && iBill > iCost, "energy-cost host is after #energy-days and before #bill-check");
ok(html.includes('<script src="energy-cost.js"></script>') && html.indexOf('energy-cost.js') > html.indexOf('billcard.js') && html.indexOf('energy-cost.js') < html.indexOf('main.js'), "energy-cost.js script after billcard.js and before main.js");

const blockStart = main.indexOf("// v1.56: Mystique energy-cost card");
const blockEnd = main.indexOf("document.addEventListener(\"visibilitychange\"");
ok(blockStart >= 0 && blockEnd > blockStart, "main.js energy-cost block");
const block = blockStart >= 0 && blockEnd > blockStart ? main.slice(blockStart, blockEnd) : "";
ok(!!block && block.includes("paintEnergyCost") && !!ecSrc && /textContent/.test(ecSrc), "main.js paints through paintEnergyCost (textContent)");
ok(!!block && !/innerHTML|insertAdjacentHTML|outerHTML/.test(block), "main.js energy-cost block has no raw-HTML sink");
ok(!!block && block.includes('invoke("fetch_mystique_energy_cost"') && block.includes("ENERGY_COST_POLL_MS") && block.includes("document.hidden"), "main.js invoke, poll constant, hidden pause");
ok(!!block && block.includes("energyCostDays") && !/daysRange|DAYS_RANGE_KEY|writeStoredRange/.test(block), "energy-cost days are not the days strip");
ok(main.includes("clearTimeout(energyCostTimer)") && main.includes("loadEnergyCost()"), "visibility and refresh hook the chain");

function fnBody(src, sig) {
  const i = src.indexOf(sig);
  if (i < 0) return null;
  const open = src.indexOf("{", i);
  if (open < 0) return null;
  let depth = 0;
  let mode = "code";
  for (let j = open; j < src.length; j++) {
    const c = src[j];
    if (mode === "code") {
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) return { sig: src.slice(i, open), body: src.slice(open + 1, j) };
      } else if (c === '"') mode = "str";
      else if (c === "/" && src[j + 1] === "/") mode = "line";
      else if (c === "/" && src[j + 1] === "*") mode = "block";
    } else if (mode === "str") {
      if (c === "\\") j++;
      else if (c === '"') mode = "code";
    } else if (mode === "line") {
      if (c === "\n") mode = "code";
    } else if (mode === "block" && c === "*" && src[j + 1] === "/") {
      mode = "code";
      j++;
    }
  }
  return null;
}
const cmd = fnBody(lib, "async fn fetch_mystique_energy_cost(");
const sigInside = cmd ? (/\(([^)]*)\)/.exec(cmd.sig) || [])[1] : null;
ok(sigInside === "days: Option<i64>", "command takes days: Option<i64>, got " + JSON.stringify(sigInside));
const cb = cmd ? cmd.body : "";
ok(cb.indexOf("energy_cost_path(days)?") >= 0 && cb.indexOf("energy_cost_path(days)?") < cb.indexOf("token()"), "allowlist before token()");
ok(cb.includes("net_err(\"energy cost\"") && cb.includes("http_text(\"energy cost\""), "transport via net_err, HTTP via http_text");
ok(/status\.as_u16\(\) == 503/.test(cb) && cb.includes("energy_cost_503"), "503 goes through the two-string allowlist");
const s503 = fnBody(lib, "fn energy_cost_503(");
ok(!!s503 && s503.body.includes("no energy_wh yet") && s503.body.includes("no energy days yet"), "503 keeps the two FastAPI strings");
ok(!cb.includes("stale_text") && !cb.includes("stale:"), "504 is not a stale flag");
ok(!/0\.1638|0\.2833|eurh/.test(cb), "command has no tariff and no eurh");
ok(lib.includes("fetch_mystique_energy_cost,"), "invoke_handler registers the command");
const pathFn = (lib.match(/fn energy_cost_path\(days: Option<i64>\) -> Result<&'static str, String> \{([\s\S]*?)\n\}/) || [])[1] || "";
ok(/None \| Some\(7\) =>/.test(pathFn) && /Some\(31\) =>/.test(pathFn) && pathFn.includes("/telemetry/mystique/energy/cost?days=7") && pathFn.includes("/telemetry/mystique/energy/cost?days=31") && pathFn.includes("days unavailable"), "path allowlist 7 and 31");

const ecAt = lib.indexOf("mod energy_cost_tests {");
const ecNext = ecAt < 0 ? -1 : lib.indexOf("\n#[cfg(test)]\nmod ", ecAt + 1);
const mod = ecAt < 0 ? "" : lib.slice(ecAt, ecNext < 0 ? undefined : ecNext);
ok(!!mod && (mod.match(/remove_var/g) || []).length === 0, "energy_cost_tests: 0 remove_var");
ok(!!mod && mod.includes("dummy-v156-not-a-token") && mod.includes("127.0.0.1") && !/192\.168\./.test(mod), "energy_cost_tests: dummy token and 127.0.0.1 only");
const tests = mod ? mod.split("#[test]").slice(1) : [];
ok(tests.length === 8, "energy_cost_tests has 8 #[test], got " + tests.length);
tests.forEach((t, i) => {
  const name = (/fn (\w+)/.exec(t) || [])[1] || "#" + (i + 1);
  const iLock = t.indexOf("env_lock()");
  const iSet = t.search(/set_var\("MAGNETO_API_TOKEN",/);
  const iBase = t.search(/set_var\("MAGNETO_API_BASE_URL",/);
  const iFetch = t.search(/\bfetch_mystique_energy_cost\(/);
  ok(iLock >= 0 && iSet > iLock && iBase > iSet && iFetch > iBase, `${name}: env_lock, dummy token, 127.0.0.1 base, then fetch`);
});

ok(ci.includes("node scripts/check-energy-cost.mjs"), "ci.yml runs check-energy-cost.mjs");
ok(/cargo test --locked energy_cost_tests[\s\S]{0,200}grep -q '8 passed'/.test(ci), "ci.yml greps 8 passed in energy_cost_tests");
ok(!ci.includes("fake-magneto-api-v156"), "fake is not in CI");

if (fails.length) {
  for (const f of fails) console.log("FAIL " + f);
  console.log(`check-energy-cost: ${n - fails.length}/${n}`);
  process.exit(1);
}
console.log(`check-energy-cost: ${n}/${n}`);
