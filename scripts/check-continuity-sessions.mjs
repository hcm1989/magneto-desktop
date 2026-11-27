#!/usr/bin/env node
/**
 * CI: v1.75 Mystique continuity session stats (sessions ended, last / min /
 * median / max). No deps. Rows S1-S9. --base is fail-on-main: it loads
 * src/continuity.js and src/errtext.js from the pinned base commit and expects
 * the new exports to be missing. CONT_SES_BASE and CONT_SES_NO_FETCH are read
 * only inside --base. S9 hard-codes the base commit and the base ci.yml sha256.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(path.join(HERE, ".."));

const SES_LABEL = "Sessions";
const SES_NONE = "none ended in this window";
const SES_BAD = "session stats unavailable (bad payload)";
const SES_NOTE = "Ended = closed by a receive disconnect inside this window; the open session (footer) and a run cut by an API-side gap or a stale tail are not counted.";
const OK_VALUE = "3 ended \u00b7 min 41.2 s \u00b7 median 10m 17s \u00b7 max 30m 34s \u00b7 last 10m 17s";
const ONE_VALUE = "1 ended \u00b7 min 59.9 s \u00b7 median 59.9 s \u00b7 max 59.9 s \u00b7 last 59.9 s";
const LEGACY_OK_VALUE = "2 ended \u00b7 min 2m 01s \u00b7 median 6m 59s \u00b7 max 7m 01s \u00b7 last 6m 57s";
const LEGACY_TR_VALUE = "1 ended \u00b7 min 2m 01s \u00b7 median 6m 59s \u00b7 max 7m 01s \u00b7 last 6m 57s";
const OK_SESSIONS_JSON = '{"state":"ok","complete":3,"min_s":41.2,"median_s":617,"max_s":1834.6,"last_s":617}';
const FOOTER_OK = "2026-11-06T15:41:00+00:00 \u00b7 12 \u00b7 open 1";
const DOT = " \u00b7 ";

const BASE_COMMIT = "7e60f08ef1ef8cb029663cfd527f2788781377fc";
const BASE_CI_SHA = "a4ac23dd6c272b246a2b8f4609d659978d084d9dc98c1f974d05f26c08c240dc";
const BASE_BLOBS = {
  "src/continuity.js": "4a537b60b80fce0f8ebeaa83d55798874425a861dea2d01f1b4ba5d2689d3c86",
  "src/errtext.js": "6118f15b93f767c36bab89a6928eb3aa06d2aebbcadb6e957d05df02a32c7d62",
};
const HEAD_BLOBS = {
  "src/main.js": "a4016ca802bd47fddcdcf296ae26f031e60b78a850538a21d0218b3502f2677e",
  "src-tauri/src/lib.rs": "1cb124f3f0fa571f2d4c303aa2ebc9ae45a18d027d9d5db2d1ab2668dc939394",
  "src/index.html": "ad3701dfd9e457ab57cdc7b42a2b5ac1894b89cc09de837467924bace1170ce5",
  "src/errtext.js": "6118f15b93f767c36bab89a6928eb3aa06d2aebbcadb6e957d05df02a32c7d62",
};
const CI_ANCHOR = "      - run: node scripts/check-integrity-card.mjs\n";
const CI_BLOCK = [
  "      - run: node scripts/check-continuity-sessions.mjs",
  "      - name: check-continuity-sessions --base (fail-on-main, v1.75)",
  "        env:",
  "          CONT_SES_BASE: 7e60f08ef1ef8cb029663cfd527f2788781377fc",
  "        run: node scripts/check-continuity-sessions.mjs --base",
].join("\n") + "\n";

const FMT_ROWS = [
  [0, "0 s"],
  [0.5, "0.5 s"],
  [41, "41 s"],
  [41.2, "41.2 s"],
  [59.9, "59.9 s"],
  [60, "1m 00s"],
  [61.3, "1m 01s"],
  [121, "2m 01s"],
  [617, "10m 17s"],
  [1834.6, "30m 34s"],
  [3599.9, "59m 59s"],
  [3600, "60m 00s"],
];

const LEGACY_FIELDS = {
  "ok.json": {
    coverage: "3600 / 3600 s \u00b7 complete yes",
    disconnects: "2 \u00b7 100 s \u00b7 receive holes",
    n1: "A link blip under the 15 s grace can still count as a disconnect (API N1).",
    apiSide: "1 \u00b7 20 s \u00b7 API-side \u2014 not Mystique\u2019s fault",
    source: "magneto-api live receive of power_w",
    footer: "2026-11-06T15:41:00+00:00 \u00b7 12 \u00b7 open 1",
    sumNote: null,
    truncated: false,
    complete: true,
    sessions: LEGACY_OK_VALUE,
  },
  "stale_tail.json": {
    coverage: "3600 / 3600 s \u00b7 complete yes",
    disconnects: "2 \u00b7 40 s \u00b7 receive holes",
    n1: "A link blip under the 15 s grace can still count as a disconnect (API N1).",
    apiSide: "1 \u00b7 20 s \u00b7 API-side \u2014 not Mystique\u2019s fault",
    source: "magneto-api live receive of power_w",
    footer: "2026-11-06T15:41:00+00:00 \u00b7 12 \u00b7 open 0",
    sumNote: null,
    truncated: false,
    complete: true,
    sessions: LEGACY_OK_VALUE,
  },
  "truncated.json": {
    coverage: "1800 / 3600 s \u00b7 complete no \u00b7 truncated \u00b7 coverage_start 2026-11-06T15:11:00+00:00",
    disconnects: "1 \u00b7 80 s \u00b7 receive holes",
    n1: "A link blip under the 15 s grace can still count as a disconnect (API N1).",
    apiSide: "1 \u00b7 20 s \u00b7 API-side \u2014 not Mystique\u2019s fault",
    source: "magneto-api live receive of power_w",
    footer: "2026-11-06T15:41:00+00:00 \u00b7 12 \u00b7 open 1",
    sumNote: null,
    truncated: true,
    complete: false,
    sessions: LEGACY_TR_VALUE,
  },
  "sum_drift.json": {
    coverage: "3600.2 / 3600 s \u00b7 complete yes",
    disconnects: "2 \u00b7 100 s \u00b7 receive holes",
    n1: "A link blip under the 15 s grace can still count as a disconnect (API N1).",
    apiSide: "1 \u00b7 20 s \u00b7 API-side \u2014 not Mystique\u2019s fault",
    source: "magneto-api live receive of power_w",
    footer: "2026-11-06T15:41:00+00:00 \u00b7 12 \u00b7 open 1",
    sumNote: "sum check: covered_s differs from online_s + gap_s + api_gap_s",
    truncated: false,
    complete: true,
    sessions: LEGACY_OK_VALUE,
  },
};

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function rd(rel) {
  try { return fs.readFileSync(path.join(ROOT, rel)); } catch { return null; }
}
function text(rel) {
  const b = rd(rel);
  return b ? b.toString("utf8") : null;
}
function loadJson(rel) {
  const t = text(rel);
  if (t == null) return null;
  try { return JSON.parse(t); } catch { return null; }
}
function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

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

function makeEl() {
  return {
    className: "",
    textContent: "",
    style: {},
    children: [],
    appendChild(c) { this.children.push(c); return c; },
  };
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

function loadModules(errSrc, ctSrc) {
  const ctx = {
    console,
    document: { createElement: () => makeEl() },
    isWaiting(e) { return /^no .+ yet \(FastAPI 503\)$/.test(String(e)); },
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(errSrc, ctx, { filename: "errtext.js" });
  vm.runInContext(ctSrc, ctx, { filename: "continuity.js" });
  return ctx;
}

function sessionLine(host) {
  return (host.children || []).find((c) => {
    const cls = String(c.className || "");
    return cls.includes("ct-line") && cls.includes("ct-sessions");
  }) || null;
}

function carriesRedOrWaiting(host) {
  const badColor = (el) => {
    const color = el && el.style ? el.style.color : "";
    return color === "#f0a8a8" || color === "#6b7280";
  };
  const badClass = (el) => {
    const parts = String(el && el.className || "").split(/\s+/);
    return parts.includes("err") || parts.includes("waiting");
  };
  if (badColor(host) || badClass(host)) return true;
  for (const line of host.children || []) {
    if (badColor(line) || badClass(line)) return true;
  }
  return false;
}

function lineIndex(host, pred) {
  return (host.children || []).findIndex((c) => pred(c));
}

function checkS9(ciBuf) {
  if (ciBuf == null) return "ci.yml missing";
  if (ciBuf.includes(13)) return "CR in ci.yml";
  const ci = ciBuf.toString("utf8");
  const needle = CI_ANCHOR + CI_BLOCK;
  const count = ci.split(needle).length - 1;
  if (count !== 1) return "block not exactly once after anchor";
  const removed = ci.split(needle).join(CI_ANCHOR);
  if (sha(Buffer.from(removed, "utf8")) !== BASE_CI_SHA) return "base hash";
  if (ci.includes("fake-magneto-api-v175")) return "fake-magneto-api-v175 present";
  return "";
}

function runRows(C, paint) {
  const bodies = {};
  for (const name of ["ok", "zero", "one", "stale", "nullmix", "missing", "order"]) {
    bodies[name] = loadJson("scripts/fixtures/continuity-sessions-bodies/" + name + ".json");
  }
  const legacy = {};
  for (const name of Object.keys(LEGACY_FIELDS)) {
    legacy[name] = loadJson("scripts/fixtures/continuity-bodies/" + name);
  }
  const schema2 = loadJson("scripts/fixtures/continuity-bodies/schema2.json");
  const why = ["", "", "", "", "", "", "", "", ""];

  function need(i, cond, msg) {
    if (!cond && !why[i]) why[i] = msg;
  }

  if (!C) {
    why[0] = "window.Continuity missing";
    for (let i = 1; i <= 6; i++) if (!why[i]) why[i] = "window.Continuity missing";
  } else {
    const texts = { SES_LABEL, SES_NONE, SES_BAD, SES_NOTE };
    const missingText = [];
    for (const key of Object.keys(texts)) {
      if (typeof C[key] === "undefined") missingText.push("new export missing: " + key);
      else if (C[key] !== texts[key]) missingText.push(key + " text");
    }
    if (typeof C.fmtSessionS !== "function") missingText.push("new export missing: fmtSessionS");
    if (typeof C.normalizeSessions !== "function") missingText.push("new export missing: normalizeSessions");
    if (missingText.length) why[0] = missingText.join("; ");

    if (typeof C.fmtSessionS !== "function") why[1] = "new export missing: fmtSessionS";
    else {
      const badFmt = [];
      for (const [sec, want] of FMT_ROWS) {
        let got = "";
        try { got = C.fmtSessionS(sec); } catch (e) { got = String(e && e.message); }
        if (got !== want) badFmt.push(sec + " got " + JSON.stringify(got));
        if (/[<>]|e\+|e-|NaN/.test(String(got))) badFmt.push(sec + " bad text " + JSON.stringify(got));
      }
      if (badFmt.length) why[1] = badFmt.join("; ");
    }

    const noNorm = typeof C.normalizeSessions !== "function";
    if (noNorm) {
      why[2] = "new export missing: normalizeSessions";
      why[3] = "new export missing: normalizeSessions";
      why[4] = "new export missing: normalizeSessions";
    } else {
      if (!bodies.ok) need(2, false, "ok fixture missing");
      else {
        const model = C.normalizeContinuity(bodies.ok);
        const disp = model && C.continuityDisplay(model);
        need(2, model && model.ok === true && model.sessions && JSON.stringify(model.sessions) === OK_SESSIONS_JSON, "ok sessions json " + JSON.stringify(model && model.sessions));
        need(2, disp && disp.sessions === OK_VALUE, "ok display " + JSON.stringify(disp && disp.sessions));
        need(2, disp && disp.sessionsState === "ok", "sessionsState " + (disp && disp.sessionsState));
        need(2, disp && typeof disp.footer === "string" && disp.footer.endsWith("open 1"), "footer " + (disp && disp.footer));
      }
      if (!bodies.zero || !bodies.one || !bodies.stale) need(3, false, "zero/one/stale fixture missing");
      else {
        const z = C.continuityDisplay(C.normalizeContinuity(bodies.zero));
        const o = C.continuityDisplay(C.normalizeContinuity(bodies.one));
        const s = C.continuityDisplay(C.normalizeContinuity(bodies.stale));
        const zm = C.normalizeContinuity(bodies.zero);
        need(3, zm && zm.sessions && zm.sessions.state === "none" && z && z.sessions === SES_NONE && z.footer.endsWith("open 1"), "zero");
        need(3, o && o.sessions === ONE_VALUE, "one " + JSON.stringify(o && o.sessions));
        need(3, s && s.sessions === OK_VALUE && s.footer.endsWith("open 0"), "stale");
      }
      const badNames = ["nullmix", "missing", "order"];
      for (const name of badNames) {
        if (!bodies[name]) { need(4, false, name + " fixture missing"); continue; }
        const model = C.normalizeContinuity(bodies[name]);
        const disp = model && C.continuityDisplay(model);
        need(4, model && model.ok === true && model.sessions && model.sessions.state === "bad" && disp && disp.sessions === SES_BAD, name);
      }
      if (bodies.ok) {
        const cases = [
          ["complete 2.5", (b) => { b.window.sessions.complete = 2.5; }],
          ["complete -1", (b) => { b.window.sessions.complete = -1; }],
          ["complete string", (b) => { b.window.sessions.complete = "3"; }],
          ["length -1", (b) => { b.window.sessions.last_s = -1; }],
          ["length string", (b) => { b.window.sessions.last_s = "617"; }],
          ["length 3600.2", (b) => { b.window.sessions.last_s = 3600.2; }],
          ["length 1e-7", (b) => { b.window.sessions.last_s = 1e-7; }],
          ["length 617.05", (b) => { b.window.sessions.last_s = 617.05; }],
          ["complete 0 last 5", (b) => {
            b.window.sessions.complete = 0;
            b.window.sessions.last_s = 5;
            b.window.sessions.min_s = null;
            b.window.sessions.median_s = null;
            b.window.sessions.max_s = null;
          }],
          ["complete deleted", (b) => { delete b.window.sessions.complete; }],
        ];
        for (const [name, mut] of cases) {
          const b = clone(bodies.ok);
          mut(b);
          const model = C.normalizeContinuity(b);
          need(4, model && model.ok === true && model.sessions && model.sessions.state === "bad", name + " state " + (model && model.sessions && model.sessions.state));
        }
      } else need(4, false, "ok fixture missing");
    }

    for (const [name, want] of Object.entries(LEGACY_FIELDS)) {
      if (!legacy[name]) { need(5, false, name + " missing"); continue; }
      const model = C.normalizeContinuity(legacy[name]);
      const disp = model && C.continuityDisplay(model);
      if (!disp) { need(5, false, name + " no display"); continue; }
      for (const key of ["coverage", "disconnects", "n1", "apiSide", "source", "footer", "sumNote", "truncated", "complete"]) {
        need(5, disp[key] === want[key], name + " " + key);
      }
      need(5, disp.sessions === want.sessions, name + " sessions " + JSON.stringify(disp.sessions));
    }
    if (!schema2) need(5, false, "schema2 missing");
    else {
      const model = C.normalizeContinuity(schema2);
      need(5, model && model.ok === false && model.error === "continuity: unsupported schema" && !Object.prototype.hasOwnProperty.call(model, "sessions"), "schema2");
    }
  }

  if (!paint) why[6] = why[6] || "paint path absent";
  else {
    try {
      paintCheck(C, paint, bodies, legacy, why);
    } catch (e) {
      why[6] = why[6] || ("paint threw " + (e && e.name));
    }
  }

  const ct = text("src/continuity.js");
  const ctBuf = rd("src/continuity.js");
  for (const [rel, want] of Object.entries(HEAD_BLOBS)) {
    const buf = rd(rel);
    need(7, buf != null && sha(buf) === want, rel + " sha");
  }
  const ctSha = ctBuf ? sha(ctBuf) : "";
  for (const [rel, n] of [["scripts/check-power-stats.mjs", 19], ["scripts/check-energy-months.mjs", 18]]) {
    const src = text(rel);
    const line = src ? src.split("\n")[n - 1] : "";
    const m = /^const CONTINUITY_SHA = "([0-9a-f]{64})";$/.exec(line || "");
    need(7, m != null && m[1] === ctSha, rel + ":" + n + " CONTINUITY_SHA");
  }
  if (ct) {
    const lines = ct.split("\n");
    need(7, lines[23] === "  var SUM_TOLERANCE_S = 0.1;", "continuity.js:24");
    need(7, lines[24] === "  var SUM_EPS = 1e-9;", "continuity.js:25");
  } else need(7, false, "continuity.js missing");

  why[8] = checkS9(rd(".github/workflows/ci.yml"));
  return why;
}

function paintCheck(C, paint, bodies, legacy, why) {
  const { applyOk, applyCatch } = paint;
  if (!applyOk || !applyCatch || !C) {
    why[6] = "paint path absent";
    return;
  }
  function painted(name) {
    const host = makeHost();
    const model = C.normalizeContinuity(bodies[name]);
    applyOk(host, model);
    return host;
  }
  function orderOk(host) {
    const at = (pred) => lineIndex(host, pred);
    const cov = at((c) => String(c.textContent || "").includes("complete"));
    const disc = at((c) => String(c.textContent || "").endsWith("receive holes"));
    const api = at((c) => String(c.className || "") === "ct-line" && String(c.textContent || "").includes("API-side"));
    const ses = at((c) => c === sessionLine(host));
    const src = at((c) => c.textContent === "magneto-api live receive of power_w");
    const foot = at((c) => /\u00b7 open \d+$/.test(String(c.textContent || "")));
    return cov >= 0 && cov < disc && disc < api && api < ses && ses < src && src < foot;
  }

  if (!bodies.ok) { why[6] = "ok fixture missing"; return; }
  const okHost = painted("ok");
  const okLine = sessionLine(okHost);
  const okAt = okHost.children.indexOf(okLine);
  const okNext = okAt >= 0 ? okHost.children[okAt + 1] : null;
  if (!(okLine && okLine.textContent === SES_LABEL + DOT + OK_VALUE && okLine.className === "ct-line ct-sessions ct-sessions-ok" && !okLine.style.color)) {
    why[6] = "ok sessions line";
  } else if (!(okNext && okNext.textContent === SES_NOTE && okNext.className === "ct-muted ct-sessions-note")) {
    why[6] = "ok note";
  } else if (!orderOk(okHost)) {
    why[6] = "ok line order";
  } else if (carriesRedOrWaiting(okHost)) {
    why[6] = "ok carries red or waiting";
  }

  if (bodies.zero && bodies.nullmix && !why[6]) {
    const zero = painted("zero");
    const zLine = sessionLine(zero);
    const zAt = zero.children.indexOf(zLine);
    const zNext = zAt >= 0 ? zero.children[zAt + 1] : null;
    const mix = painted("nullmix");
    const mLine = sessionLine(mix);
    const note = (mix.children || []).find((c) => String(c.className || "").includes("ct-sessions-note"));
    if (!(zLine && zLine.className === "ct-line ct-sessions ct-sessions-none" && zLine.textContent === SES_LABEL + DOT + SES_NONE && !zLine.style.color)) why[6] = "zero line";
    else if (!(zNext && zNext.textContent === SES_NOTE && zNext.className === "ct-muted ct-sessions-note")) why[6] = "zero note";
    else if (zero.className !== "watts" || carriesRedOrWaiting(zero)) why[6] = "zero card";
    else if (!(mLine && mLine.className === "ct-line ct-sessions ct-sessions-bad" && mLine.textContent === SES_LABEL + DOT + SES_BAD && !mLine.style.color)) why[6] = "nullmix line";
    else if (note) why[6] = "nullmix note";
    else if (mix.className !== "watts" || carriesRedOrWaiting(mix)) why[6] = "nullmix card";
    else if (carriesRedOrWaiting(okHost)) why[6] = "ok card colour";
  } else if (!why[6]) why[6] = "zero or nullmix fixture missing";

  if (!why[6]) {
    const errors = [
      "unauthorized (check MAGNETO_API_TOKEN)",
      "continuity unavailable (bad payload)",
      "continuity timeout",
      "no power_w history yet (FastAPI 503)",
      "MAGNETO_API_TOKEN is not set",
      "continuity unreachable",
    ];
    for (const msg of errors) {
      const host = makeHost();
      applyCatch(host, msg);
      if (sessionLine(host) || (host.children || []).some((c) => String(c.textContent || "").startsWith(SES_LABEL + DOT))) {
        why[6] = "error still has Sessions: " + msg;
        break;
      }
    }
  }

  if (!why[6]) {
    const host = makeHost();
    applyOk(host, C.normalizeContinuity(bodies.ok));
    const before = sessionLine(host) && sessionLine(host).textContent;
    for (let i = 1; i <= 3; i++) {
      applyCatch(host, "continuity unreachable");
      const now = sessionLine(host);
      if (!host.classList.contains("kept") || !now || now.textContent !== before) {
        why[6] = "keep poll " + i;
        break;
      }
    }
    if (!why[6]) {
      applyCatch(host, "continuity unreachable");
      if (host.classList.contains("kept") || sessionLine(host)) why[6] = "fourth poll still kept";
    }
  }

  if (!why[6]) {
    if (!legacy["ok.json"]) why[6] = "legacy ok missing";
    else {
      const host = makeHost();
      applyOk(host, C.normalizeContinuity(legacy["ok.json"]));
      const line = sessionLine(host);
      const all = (host.children || []).map((c) => c.textContent || "").join("\n");
      if (!(line && line.textContent === SES_LABEL + DOT + LEGACY_OK_VALUE)) why[6] = "legacy sessions line";
      else if (all.includes("121") || all.includes("3660")) why[6] = "legacy raw seconds";
    }
  }
}

function loadPaint(errSrc, ctSrc, main) {
  if (!errSrc || !ctSrc || !main) return null;
  const catchSrc = fnBody(main, "function applyContinuityCatch");
  const okSrc = fnBody(main, "function applyContinuityOk");
  if (!catchSrc || !okSrc) return null;
  const ctx = loadModules(errSrc, ctSrc);
  vm.runInContext(
    catchSrc + "\n" + okSrc + "\nthis.applyContinuityCatch = applyContinuityCatch; this.applyContinuityOk = applyContinuityOk;",
    ctx,
    { filename: "continuity-catch.js" },
  );
  return { applyOk: ctx.applyContinuityOk, applyCatch: ctx.applyContinuityCatch, C: ctx.Continuity };
}

function runDefault() {
  const errSrc = text("src/errtext.js");
  const ctSrc = text("src/continuity.js");
  const main = text("src/main.js") || "";
  let C = null;
  let paint = null;
  if (errSrc && ctSrc) {
    try {
      C = loadModules(errSrc, ctSrc).Continuity || null;
      paint = loadPaint(errSrc, ctSrc, main);
    } catch (e) {
      C = null;
      paint = null;
    }
  }
  let why;
  try {
    why = runRows(C, paint);
  } catch (e) {
    why = [];
    for (let i = 0; i < 9; i++) why.push("threw " + (e && e.name));
  }
  let passed = 0;
  for (let i = 0; i < 9; i++) {
    if (why[i]) console.log("S" + (i + 1) + " FAIL " + why[i]);
    else {
      console.log("S" + (i + 1) + " PASS");
      passed++;
    }
  }
  console.log("check-continuity-sessions: " + passed + "/9 PASS");
  if (passed !== 9) process.exit(1);
}

function git(args) {
  return spawnSync(
    "git",
    ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.fsmonitor=false", "--no-optional-locks", "-C", ROOT, ...args],
    { shell: false, encoding: "buffer" },
  );
}

function baseStop(msg) {
  console.log("BASE-LOAD STOP " + msg);
  process.exit(1);
}

function runBase() {
  const base = process.env.CONT_SES_BASE;
  const noFetch = process.env.CONT_SES_NO_FETCH;
  if (!/^[0-9a-f]{40}$/.test(String(base || ""))) baseStop("CONT_SES_BASE is not 40 lowercase hex");
  const base8 = base.slice(0, 8);
  let cat = git(["cat-file", "-e", base + "^{commit}"]);
  if (!cat || cat.status !== 0) {
    if (noFetch === "1") baseStop("base " + base8 + " absent and CONT_SES_NO_FETCH=1 (no fetch)");
    const fetched = git(["fetch", "--depth=1", "--no-tags", "origin", base]);
    const code = fetched && fetched.status != null ? fetched.status : 127;
    if (!fetched || fetched.status !== 0) baseStop("git fetch " + base8 + " exit " + code);
    cat = git(["cat-file", "-e", base + "^{commit}"]);
    if (!cat || cat.status !== 0) baseStop("base " + base8 + " absent after fetch");
  }
  const blobs = {};
  for (const rel of ["src/errtext.js", "src/continuity.js"]) {
    const shown = git(["show", base + ":" + rel]);
    const code = shown && shown.status != null ? shown.status : 127;
    if (!shown || shown.status !== 0) baseStop("git show " + base8 + ":" + rel + " exit " + code);
    const buf = shown.stdout || Buffer.alloc(0);
    if (buf.length === 0) baseStop(rel + " empty at " + base8);
    const got = sha(buf);
    const want = BASE_BLOBS[rel];
    if (got !== want) baseStop(rel + " sha256 " + got.slice(0, 8) + " != pinned " + want.slice(0, 8));
    blobs[rel] = buf.toString("utf8");
  }
  console.log("BASE-PIN OK src/continuity.js " + BASE_BLOBS["src/continuity.js"].slice(0, 8) + " src/errtext.js " + BASE_BLOBS["src/errtext.js"].slice(0, 8));
  let ctx;
  try {
    ctx = loadModules(blobs["src/errtext.js"], blobs["src/continuity.js"]);
  } catch (e) {
    baseStop("vm load src/continuity.js: " + (e && e.name ? e.name : "Error"));
  }
  const C = ctx && ctx.Continuity;
  if (!C) baseStop("window.Continuity missing after vm load");
  const okBody = loadJson("scripts/fixtures/continuity-bodies/ok.json");
  let model = null;
  let disp = null;
  try {
    model = C.normalizeContinuity(okBody);
    disp = model && C.continuityDisplay(model);
  } catch (e) {
    model = null;
  }
  if (!(model && model.ok === true && disp && disp.footer === FOOTER_OK)) {
    baseStop("S0 base sanity failed (ok:" + !!(model && model.ok) + ")");
  }
  console.log("BASE-SANITY PASS S0 normalizeContinuity ok:true and footer open 1 on continuity-bodies/ok.json");

  const rows = [
    ["S1", "SES_LABEL", typeof C.SES_LABEL === "undefined"],
    ["S2", "fmtSessionS", typeof C.fmtSessionS !== "function"],
    ["S3", "normalizeSessions", typeof C.normalizeSessions !== "function"],
    ["S4", "normalizeSessions", typeof C.normalizeSessions !== "function"],
    ["S5", "normalizeSessions", typeof C.normalizeSessions !== "function"],
  ];
  let k = 0;
  for (const [id, name, missing] of rows) {
    if (missing) {
      const reason = "new export missing: " + name;
      console.log(id + " FAIL " + reason);
      k++;
    } else {
      console.log(id + " PASS");
    }
  }
  if (k === 5) {
    console.log("BASE-FAIL OK 5/5 rows fail on " + base8 + " (new exports missing)");
    process.exit(0);
  }
  baseStop("only " + k + "/5 rows fail for a missing export on " + base8 + " (vacuous or wrong base)");
}

if (process.argv.includes("--base")) runBase();
else runDefault();
