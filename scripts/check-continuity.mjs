#!/usr/bin/env node
/**
 * CI: v1.60 Mystique power receive continuity. No deps. Optional argv[2] is the repo root
 * (default: this repo) so the same script can be pointed at base 434d03c3.
 * B1–B9. On a tree without src/continuity.js every behaviour check fails.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const ENERGY_COST_SHA = "56b75801f72c960f666efb9a66bd2ad203c6ee7c469b875fc28d04e7f2e3e796";
const ENERGY_BLOCK_SHA = "b7552e777359ed78b9e415829200d088012abd9b31394364b10f221befa30ec6";
const SHAS = {
  "ok.json": "d824d38c4ad6720a9a18502d4f03d6e0f7424e553bab667d1e9cedfdc47a3ca7",
  "truncated.json": "524c5271100d0e90f0f3fafea06ed526974d8986f5a701f1464146e6ce388625",
  "stale_tail.json": "261db1f7bbfa15bc66214fb2c529ae16a9d992d181ed24dc85c8fae1902f09d0",
  "schema2.json": "2aec04960eae256890eab7304ba6c491588faa30962010260368a48190d2c792",
  "sum_drift.json": "e9f09ee0e6bf961c693c7ba508a87a32fef5b7983e73285468a3be08f11e2002",
};
const WEB_PINS_NOTE = "web f2826685 pin; sum_drift derived from ok.json";

const groups = { B1: [], B2: [], B3: [], B4: [], B5: [], B6: [], B7: [], B8: [], B9: [] };
function ok(id, cond, msg) {
  if (!cond) groups[id].push(msg);
}

function rd(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { return null; }
}
function rb(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel)); } catch { return null; }
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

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
        if (depth === 0) return src.slice(i, j + 1);
      } else if (c === '"') mode = "str";
      else if (c === "'") mode = "sq";
      else if (c === "/" && src[j + 1] === "/") mode = "line";
      else if (c === "/" && src[j + 1] === "*") mode = "block";
    } else if (mode === "str") {
      if (c === "\\") j++;
      else if (c === '"') mode = "code";
    } else if (mode === "sq") {
      if (c === "\\") j++;
      else if (c === "'") mode = "code";
    } else if (mode === "line") {
      if (c === "\n") mode = "code";
    } else if (mode === "block" && c === "*" && src[j + 1] === "/") {
      mode = "code";
      j++;
    }
  }
  return null;
}

const bodies = {};
for (const [name, want] of Object.entries(SHAS)) {
  const buf = rb(path.join("scripts/fixtures/continuity-bodies", name));
  ok("B1", buf != null && sha(buf) === want, `fixture ${name} sha256 (${WEB_PINS_NOTE})`);
  if (buf) {
    try { bodies[name] = JSON.parse(buf.toString("utf8")); } catch { bodies[name] = null; }
    ok("B1", bodies[name] != null, `fixture ${name} parses`);
  }
}

const ctSrc = rd("src/continuity.js");
const errSrc = rd("src/errtext.js");
const main = rd("src/main.js") || "";
const html = rd("src/index.html") || "";
const lib = rd("src-tauri/src/lib.rs") || "";
const conf = rd("src-tauri/tauri.conf.json") || "";
const ci = rd(".github/workflows/ci.yml") || "";
const fake = rd("scripts/fake-magneto-api-v160.mjs") || "";
ok("B1", !!ctSrc, "src/continuity.js present");

function makeEl() {
  return {
    className: "",
    textContent: "",
    style: {},
    children: [],
    appendChild(c) { this.children.push(c); return c; },
  };
}

let C = null;
let ErrText = null;
if (ctSrc && errSrc) {
  const ctx = {
    console,
    document: { createElement: () => makeEl() },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  try {
    vm.createContext(ctx);
    vm.runInContext(errSrc, ctx, { filename: "errtext.js" });
    vm.runInContext(ctSrc, ctx, { filename: "continuity.js" });
    C = ctx.Continuity;
    ErrText = ctx.ErrText;
  } catch (e) {
    ok("B1", false, "continuity.js failed to load: " + (e && e.message));
  }
}

if (C) {
  ok("B1", C.CONTINUITY_POLL_MS === 30000, "CONTINUITY_POLL_MS 30000");
  ok("B1", C.CONTINUITY_WINDOW_S === 3600, "CONTINUITY_WINDOW_S 3600");
  ok("B1", C.SUM_TOL === 0.1 + 1e-9, "SUM_TOL is 0.1 + 1e-9");
  ok("B1", C.E_SCHEMA === "continuity: unsupported schema", "E_SCHEMA");
  ok("B1", C.SOURCE === "magneto-api live receive of power_w", "SOURCE constant");
  const okModel = bodies["ok.json"] ? C.normalizeContinuity(bodies["ok.json"]) : null;
  const okView = okModel ? C.continuityDisplay(okModel) : null;
  ok("B1", !!(okModel && okModel.ok && okView), "ok fixture normalizes");
  const s2 = bodies["schema2.json"] ? C.normalizeContinuity(bodies["schema2.json"]) : null;
  ok("B1", !!(s2 && s2.ok === false && s2.error === C.E_SCHEMA), "schema2 normalizer");
  const s2d = s2 ? C.continuityDisplay(s2) : null;
  ok("B1", s2d === null, "schema2 display has no lines");
  const drift = bodies["sum_drift.json"] ? C.normalizeContinuity(bodies["sum_drift.json"]) : null;
  ok("B1", !!(drift && drift.ok && drift.sumNote === C.SUM_NOTE), "sum_drift fixture exceeds");
  const numeric = bodies["ok.json"] ? JSON.parse(JSON.stringify(bodies["ok.json"])) : null;
  if (numeric) {
    numeric.window.coverage_start = 1762443660;
    numeric.window.complete = false;
    const nrmNum = C.normalizeContinuity(numeric);
    const dispNum = C.continuityDisplay(nrmNum);
    ok("B1", nrmNum.ok === true && dispNum && dispNum.coverage.indexOf("coverage_start 1762443660") >= 0, "numeric coverage_start is accepted and shown when incomplete");
  } else ok("B1", false, "ok fixture missing for numeric coverage_start");
  const nullGap = bodies["ok.json"] ? JSON.parse(JSON.stringify(bodies["ok.json"])) : null;
  if (nullGap) {
    nullGap.window.max_gap_s = null;
    ok("B1", C.normalizeContinuity(nullGap).ok === true, "null max_gap_s is valid");
  } else ok("B1", false, "ok fixture missing for null max_gap_s");

  ok("B2", C.CAPTION === "Receive continuity, not Mystique uptime. " + C.N1, "caption");
  ok("B2", C.N1 === "A link blip under the 15 s grace can still count as a disconnect (API N1).", "N1 note");
  ok("B2", C.API_SIDE === "API-side \u2014 not Mystique\u2019s fault", "API-side label");
  ok("B2", C.SUM_NOTE === "sum check: covered_s differs from online_s + gap_s + api_gap_s", "SUM_NOTE");
  ok("B2", !!(okView && okView.n1 === C.N1), "display N1");
  ok("B2", !!(okView && okView.apiSide.indexOf(C.API_SIDE) >= 0), "display API-side label");
  ok("B2", !!(okView && okView.source === "magneto-api live receive of power_w"), "source verbatim");
  ok("B2", !!(okView && okView.disconnects.endsWith("receive holes")), "disconnect line ends with receive holes");
  const paintHost = {
    children: [],
    replaceChildren() { this.children.length = 0; },
    appendChild(c) { this.children.push(c); return c; },
  };
  C.paintContinuity(paintHost, okModel);
  const painted = paintHost.children.map((c) => c.textContent || "").join("\n");
  let n1Count = 0;
  for (let at = 0; C.N1 && (at = painted.indexOf(C.N1, at)) >= 0; at += C.N1.length) n1Count += 1;
  ok("B2", n1Count === 1, "N1 sentence appears exactly once, got " + n1Count);

  const near = bodies["ok.json"] ? JSON.parse(JSON.stringify(bodies["ok.json"])) : null;
  if (near) {
    near.window.covered_s = near.window.online_s + near.window.gap_s + near.window.api_gap_s + 0.1000000002;
    const nrm = C.normalizeContinuity(near);
    const view = C.continuityDisplay(nrm);
    const blob = JSON.stringify(view);
    ok("B7", nrm && nrm.sumNote == null && view && view.sumNote == null && !blob.includes(C.SUM_NOTE), "diff 0.1000000002 has no note");
  } else ok("B7", false, "ok fixture missing");
  const far = bodies["sum_drift.json"] ? C.continuityDisplay(C.normalizeContinuity(bodies["sum_drift.json"])) : null;
  ok("B7", !!(far && far.sumNote === C.SUM_NOTE), "diff 0.2 soft note");
  ok("B7", !!(far && far.coverage && far.coverage.indexOf("3600") >= 0), "diff 0.2 still shows numbers");
  if (C.sumAbsDiff && near) {
    const w = near.window;
    ok("B7", Math.abs(C.sumAbsDiff(w.covered_s, w.online_s, w.gap_s, w.api_gap_s) - 0.1000000002) < 1e-12, "sumAbsDiff near");
  }

  const tr = bodies["truncated.json"] ? C.continuityDisplay(C.normalizeContinuity(bodies["truncated.json"])) : null;
  const trText = tr ? [tr.coverage, tr.disconnects, tr.footer].join("\n") : "";
  ok("B8", trText.includes("truncated") && trText.includes("complete no") && trText.indexOf("incomplete") < 0, "truncated badge and complete no, no redundant incomplete, got " + JSON.stringify(trText));

  const stale = bodies["stale_tail.json"] ? C.continuityDisplay(C.normalizeContinuity(bodies["stale_tail.json"])) : null;
  const staleText = stale ? [stale.disconnects, stale.footer].join("\n") : "";
  ok("B1", !!(okView && okView.coverage.indexOf("coverage_start") < 0), "complete card hides coverage_start");
  const neg = bodies["ok.json"] ? JSON.parse(JSON.stringify(bodies["ok.json"])) : null;
  if (neg) {
    neg.window.covered_s = -1;
    ok("B1", C.normalizeContinuity(neg).ok === false && C.normalizeContinuity(neg).error === C.E_BAD, "negative covered_s is a bad payload");
    const bare = JSON.parse(JSON.stringify(bodies["ok.json"]));
    delete bare.window.coverage_start;
    ok("B1", C.normalizeContinuity(bare).error === C.E_BAD, "missing coverage_start is a bad payload");
  }
  ok("B1", !!(stale && staleText.includes("open 0") && stale.disconnects === "2 · 40 s · receive holes"), "stale_tail shows open 0 and the returned disconnects");
} else {
  ok("B2", false, "continuity module absent");
  ok("B7", false, "continuity module absent");
  ok("B8", false, "continuity module absent");
}

function makeHost() {
  const classes = new Set();
  let className = "";
  const parent = { children: [] };
  const host = {
    id: "mystique-continuity",
    children: [],
    style: {},
    parentNode: parent,
    nextSibling: null,
    classList: {
      contains(c) { return classes.has(c); },
      toggle(c, on) {
        if (arguments.length > 1) {
          if (on) classes.add(c);
          else classes.delete(c);
        } else if (classes.has(c)) classes.delete(c);
        else classes.add(c);
        className = [...classes].join(" ");
      },
    },
    replaceChildren() { this.children.length = 0; },
    appendChild(c) { this.children.push(c); return c; },
  };
  Object.defineProperty(host, "className", {
    get() { return className; },
    set(v) {
      classes.clear();
      String(v == null ? "" : v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      className = [...classes].join(" ");
    },
  });
  function relink() {
    const kids = parent.children;
    for (let i = 0; i < kids.length; i++) {
      kids[i].nextSibling = i + 1 < kids.length ? kids[i + 1] : null;
      kids[i].parentNode = parent;
    }
  }
  parent.insertBefore = (node, ref) => {
    const i = ref ? parent.children.indexOf(ref) : parent.children.length;
    parent.children.splice(i < 0 ? parent.children.length : i, 0, node);
    relink();
    return node;
  };
  parent.removeChild = (node) => {
    const i = parent.children.indexOf(node);
    if (i >= 0) parent.children.splice(i, 1);
    relink();
    return node;
  };
  parent.children.push(host);
  relink();
  return host;
}

function classify(el) {
  if (!el) return "err";
  if (el.classList.contains("stale")) return "stale";
  if (el.classList.contains("waiting")) return "waiting";
  if (el.classList.contains("err")) return "err";
  return "ok";
}

function hostText(host) {
  const parts = [];
  for (const c of host.children || []) if (c && c.textContent) parts.push(c.textContent);
  const line = host.nextSibling && host.nextSibling.className === "err-line" ? host.nextSibling.textContent : "";
  return { body: parts.join("\n"), line: line || "" };
}

let applyCatch = null;
let applyOk = null;
if (ctSrc && errSrc && main.includes("function applyContinuityCatch")) {
  const catchSrc = fnBody(main, "function applyContinuityCatch");
  const okSrc = fnBody(main, "function applyContinuityOk");
  if (catchSrc && okSrc) {
    const ctx = {
      console,
      document: { createElement: () => makeEl() },
      isWaiting(e) { return /^no .+ yet \(FastAPI 503\)$/.test(String(e)); },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    try {
      vm.createContext(ctx);
      vm.runInContext(errSrc, ctx, { filename: "errtext.js" });
      vm.runInContext(ctSrc, ctx, { filename: "continuity.js" });
      vm.runInContext(catchSrc + "\n" + okSrc + "\nthis.applyContinuityCatch = applyContinuityCatch; this.applyContinuityOk = applyContinuityOk;", ctx, { filename: "continuity-catch.js" });
      applyCatch = ctx.applyContinuityCatch;
      applyOk = ctx.applyContinuityOk;
    } catch (e) {
      ok("B3", false, "could not load continuity catch: " + (e && e.message));
    }
  }
}

function paintGood(host) {
  const view = C.normalizeContinuity(bodies["ok.json"]);
  applyOk(host, view);
  return view;
}

if (!applyCatch || !applyOk || !C || !bodies["ok.json"]) {
  for (const id of ["B3", "B4", "B5", "B6"]) ok(id, false, "continuity catch path absent");
} else {
  {
    const host = makeHost();
    paintGood(host);
    const before = hostText(host).body;
    ok("B3", before.includes("3600 / 3600"), "good poll painted covered_s / window_s");
    applyCatch(host, "no power_w history yet (FastAPI 503)");
    const got = hostText(host);
    ok("B3", got.body.includes("no power_w history yet (FastAPI 503)"), "B3 mapped string");
    ok("B3", !got.body.includes("3600 / 3600") && !/last update/.test(got.line), "B3 cleared numbers, not kept");
    ok("B3", host.className === "waiting" && !host.classList.contains("kept"), "B3 class waiting, not kept");
    const errLine = host.children.find((c) => c && c.style && c.style.color);
    ok("B3", !!(errLine && errLine.style.color === "#6b7280"), "B3 grey #6b7280");
    const toneSrc = fnBody(main, "function continuityGroupTone");
    let tone = null;
    if (toneSrc) {
      const tctx = { host: host };
      vm.createContext(tctx);
      vm.runInContext(toneSrc + "\nthis.tone = continuityGroupTone(host, 'plain');", tctx);
      tone = tctx.tone;
    }
    ok("B3", tone === "grey" && tone !== "red", "B3 group summary tone is grey, not red, got " + JSON.stringify(tone));
    ok("B3", /contWaiting/.test(main) && /continuityGroupTone\(contHost, mystGS\.tone\)/.test(main), "B3 waiting is excluded from contFault and the grey tone is applied");
  }
  {
    const host = makeHost();
    paintGood(host);
    applyCatch(host, "continuity unavailable (HTTP 504)");
    const got = hostText(host);
    ok("B4", got.body.includes("continuity unavailable (HTTP 504)"), "B4 504 text");
    ok("B4", host.className === "err" && !host.classList.contains("kept") && !/last update/.test(got.line), "B4 red class, not kept");
    const errLine = host.children.find((c) => c && c.style && c.style.color);
    ok("B4", !!(errLine && errLine.style.color === "#f0a8a8"), "B4 red #f0a8a8");
  }
  {
    const host = makeHost();
    paintGood(host);
    applyCatch(host, C.E_SCHEMA);
    const got = hostText(host);
    ok("B5", got.body.includes("continuity: unsupported schema"), "B5 schema text");
    ok("B5", host.className === "err" && !host.classList.contains("kept"), "B5 class err, not kept");
    ok("B5", !/\d/.test(got.body) && !/last update/.test(got.line + got.body), "B5 no digits and no last update");
    const errLine = host.children.find((c) => c && c.style && c.style.color);
    ok("B5", !!(errLine && errLine.style.color === "#f0a8a8"), "B5 red");
    const c = classify(host);
    const open = c === "err" || c === "waiting" || c === "stale";
    ok("B5", c === "err" && open, "B5 classify err and Mystique group stays open");
    ok("B5", main.includes('keep(host, msg, "err-schema")') && main.includes('host.className = "err"'), "B5 main.js clears via err-schema then sets err");
    ok("B5", /contFault/.test(main) && /mystClear = mystColor === C_GREEN && mystOkN === 5 && !contFault/.test(main), "B5 group clear respects the continuity host");
  }
  {
    const host = makeHost();
    paintGood(host);
    const goodBody = hostText(host).body;
    for (let i = 1; i <= 3; i++) {
      applyCatch(host, "continuity timeout");
      const got = hostText(host);
      ok("B6", host.classList.contains("kept") && host.classList.contains("err"), "B6 poll " + i + " kept");
      ok("B6", /last update/.test(got.line) && got.body === goodBody, "B6 poll " + i + " keeps numbers dimmed");
    }
    applyCatch(host, "continuity timeout");
    const got = hostText(host);
    ok("B6", !host.classList.contains("kept") && host.className === "err", "B6 fourth poll clears");
    ok("B6", !/last update/.test(got.line) && got.body.includes("continuity timeout") && !got.body.includes("3600 / 3600"), "B6 fourth poll is the error only");
  }
}

const ecBuf = rb("src/energy-cost.js");
ok("B9", !!ecBuf && sha(ecBuf) === ENERGY_COST_SHA, "energy-cost.js sha256 unchanged vs base");
const mainLines = main ? main.split("\n") : [];
const block = mainLines.length >= 1777 ? mainLines.slice(1699, 1777).join("\n") + "\n" : "";
ok("B9", !!block && sha(Buffer.from(block)) === ENERGY_BLOCK_SHA, "main.js:1700-1777 unchanged vs base");
ok("B9", (main.match(/continuityTimer = setTimeout/g) || []).length === 1, "one continuity setTimeout chain");
ok("B9", /const CONTINUITY_PATH[^\n]*window_s=3600/.test(lib), "Rust path constant window_s=3600");
ok("B9", !!ctSrc && !/innerHTML|insertAdjacentHTML|outerHTML/.test(ctSrc), "continuity.js has no innerHTML");
ok("B9", html.includes("<title>Magneto — v0.16.0</title>") && html.includes("<h1>Magneto — v0.16.0</h1>") && html.includes("desktop v0.16.0"), "title v1.66");
ok("B9", conf.includes('"title": "Magneto — v0.16.0"'), "tauri title v1.66");
ok("B9", html.includes('id="mystique-continuity"') && html.includes('<script src="continuity.js"></script>'), "card and script");
const refreshFn = fnBody(main, "async function refresh(");
ok("B9", !!refreshFn && !refreshFn.includes("loadContinuity") && !refreshFn.includes("continuity"), "continuity does not ride the 12 s refresh()");
ok("B9", fake.includes('const HOST = "127.0.0.1"') && fake.includes("dummy-v160-not-a-token") && fake.includes("const SLOW_MS = 6000"), "fake is loopback, dummy token, slow >= 6 s");
ok("B9", !ci.includes("fake-magneto-api-v160"), "fake is not in CI");

let failed = 0;
for (const id of Object.keys(groups)) {
  const bad = groups[id];
  if (bad.length) {
    failed++;
    console.log(id + " FAIL");
    for (const m of bad) console.log("  " + m);
  } else console.log(id + " PASS");
}
if (failed) {
  console.log(`check-continuity: ${9 - failed}/9`);
  process.exit(1);
}
console.log("check-continuity: 9/9");
