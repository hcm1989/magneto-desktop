#!/usr/bin/env node
/**
 * v1.145 - rendered-layout check for the Sabretooth link transitions list and the
 * Link Sessions card. Loads the repository's real src/index.html, CSS and scripts in
 * headless Chrome over the DevTools protocol (no npm dependency), feeds fixture data
 * through a stubbed window.__TAURI__.core.invoke, and measures boxes and text.
 *
 *   node scripts/check-display-layout.mjs [--root=DIR] [--chrome=PATH]
 *   node scripts/check-display-layout.mjs --mutants
 *   node scripts/check-display-layout.mjs --shots=DIR [--label=before|after]
 *
 * Rows DDL1..DDL16. Exit 0 only when every row passes.
 * An explicit --chrome path that does not exist fails; it never falls back.
 * Chrome is launched with --no-sandbox only when CI or GITHUB_ACTIONS is set.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import vm from "node:vm";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function stopIfAncestorEnv(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, ".env"))) {
      console.log("STOP: ancestor .env present");
      process.exit(1);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}
stopIfAncestorEnv(process.cwd());

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const args = process.argv.slice(2);
const opt = (name) => { const a = args.find((x) => x.startsWith("--" + name + "=")); return a ? a.slice(name.length + 3) : null; };
const ROOT = path.resolve(opt("root") || path.join(HERE, ".."));
stopIfAncestorEnv(ROOT);
const WIDTHS = [480, 640, 1024, 1440, 1920, 2560];
const MIN_GAP = 6;          // px between neighbouring field spans on the same line
const MIN_PAD_X = 14;       // px from the card's inner border to body text, left and right
const MIN_PAD_BOTTOM = 12;  // px from body text to the card's inner bottom border
const SEP = " \u00b7 ";

function findChrome() {
  const explicit = opt("chrome");
  if (explicit) {
    if (!fs.existsSync(explicit)) {
      const err = new Error("chrome path does not exist: " + explicit);
      err.code = "CHROME_MISSING";
      throw err;
    }
    return explicit;
  }
  const c = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  if (process.platform === "win32") {
    for (const p of ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"]) if (fs.existsSync(p)) return p;
  }
  return null;
}
function chromeArgs(port, profile) {
  const flags = ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars"];
  // GitHub Actions ubuntu-24.04 can block the Chrome sandbox via AppArmor userns.
  if (process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true") flags.push("--no-sandbox", "--disable-dev-shm-usage");
  flags.push("about:blank");
  return flags;
}
function listProfiles() {
  try { return fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("ddl-chrome-")).map((n) => path.join(os.tmpdir(), n)); }
  catch { return []; }
}
const LIVE_CHROME = [];
function childPids(pid) {
  const out = [];
  let names;
  try { names = fs.readdirSync("/proc"); } catch { return out; }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = fs.readFileSync("/proc/" + name + "/stat", "utf8");
      const rest = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      if (Number(rest[1]) === pid) out.push(Number(name));
    } catch {}
  }
  return out;
}
function killPidTree(pid) {
  if (!pid) return;
  for (const kid of childPids(pid)) killPidTree(kid);
  try { process.kill(pid, "SIGKILL"); } catch {}
}
function killProfileProcesses(profile) {
  if (!profile) return;
  let names;
  try { names = fs.readdirSync("/proc"); } catch { return; }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const cmd = fs.readFileSync("/proc/" + name + "/cmdline", "utf8");
      if (cmd.includes(profile)) {
        try { process.kill(Number(name), "SIGKILL"); } catch {}
      }
    } catch {}
  }
}
function reapLiveChrome() {
  while (LIVE_CHROME.length) {
    const rec = LIVE_CHROME.pop();
    if (process.platform !== "win32" && rec.pid) {
      try { process.kill(-rec.pid, "SIGKILL"); } catch {}
    }
    killPidTree(rec.pid);
    killProfileProcesses(rec.profile);
    try { fs.rmSync(rec.profile, { recursive: true, force: true }); } catch {}
  }
}
function installChromeReaper() {
  if (installChromeReaper.done) return;
  installChromeReaper.done = true;
  process.on("exit", reapLiveChrome);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(sig, () => { reapLiveChrome(); process.exit(sig === "SIGINT" ? 130 : 143); });
  }
  process.on("uncaughtException", (err) => { reapLiveChrome(); console.error(err); process.exit(1); });
  process.on("unhandledRejection", (err) => { reapLiveChrome(); console.error(err); process.exit(1); });
}
installChromeReaper();
function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); s.on("error", rej); });
}
function serve(dir) {
  const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const p = path.join(dir, u === "/" ? "index.html" : u);
    if (!p.startsWith(dir)) { res.writeHead(403); res.end(); return; }
    fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end("nf"); return; } res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); res.end(b); });
  });
  return new Promise((res) => srv.listen(0, "127.0.0.1", () => res(srv)));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launchChrome(chrome) {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ddl-chrome-"));
  let child = null;
  try {
    child = spawn(chrome, chromeArgs(port, profile), { stdio: "ignore", detached: process.platform !== "win32" });
    LIVE_CHROME.push({ pid: child.pid, profile, child });
    const started = Date.now();
    let version = null;
    while (Date.now() - started < 20000) {
      if (child.exitCode !== null) break;
      try { version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json(); break; } catch { await sleep(150); }
    }
    if (!version) {
      try { if (child.exitCode === null) child.kill("SIGKILL"); } catch {}
      throw new Error("chrome did not expose DevTools on port " + port);
    }
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pending = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.j(new Error(JSON.stringify(d.error))) : p.r(d.result); } };
    const send = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; pending.set(i, { r, j }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
    return {
      send, version: version.Browser, pid: child.pid, profile,
      async stop() {
        try { await send("Browser.close"); } catch {}
        try { ws.close(); } catch {}
        const t0 = Date.now();
        while (child.exitCode === null && Date.now() - t0 < 5000) await sleep(100);
        if (child.exitCode === null) child.kill("SIGKILL");
        if (process.platform !== "win32" && child.pid) { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
        killPidTree(child.pid);
        killProfileProcesses(profile);
        fs.rmSync(profile, { recursive: true, force: true });
        const i = LIVE_CHROME.findIndex((r) => r.profile === profile);
        if (i >= 0) LIVE_CHROME.splice(i, 1);
      },
    };
  } catch (e) {
    try { if (child && child.exitCode === null) child.kill("SIGKILL"); } catch {}
    try { if (child && process.platform !== "win32" && child.pid) process.kill(-child.pid, "SIGKILL"); } catch {}
    try { if (child) killPidTree(child.pid); } catch {}
    try { killProfileProcesses(profile); } catch {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    const i = LIVE_CHROME.findIndex((r) => r.profile === profile);
    if (i >= 0) LIVE_CHROME.splice(i, 1);
    throw e;
  }
}

function fixtures(root) {
  const dir = path.join(root, "scripts/fixtures");
  const sess = JSON.parse(fs.readFileSync(path.join(dir, "link-health-sessions-bodies/06_open_session_in_progress.json"), "utf8"));
  // Derived fixture: the Windows screenshot shows "24 h · covered 2 h 30 min · partial".
  sess.covered_s = 9000; sess.complete = false;
  const tr = JSON.parse(fs.readFileSync(path.join(dir, "link-health-transitions-bodies/api_gap_and_reconnect.json"), "utf8"));
  return { sessions: sess, transitions: tr };
}
function stubSource(fx) {
  return `window.__TAURI__ = { core: { invoke: async (cmd) => { const F = window.__FIX || {}; if (cmd === "fetch_sabretooth_link_health_sessions") return { code: 200, reason: null, body: F.sessions }; if (cmd === "fetch_sabretooth_link_health_transitions") return { code: 200, reason: null, body: F.transitions }; return Promise.reject("stub: " + cmd); } } }; window.__FIX = ${JSON.stringify(fx)};`;
}

const MEASURE = `(() => {
  const f = (x) => +x.toFixed(2);
  const t = document.querySelector("#link-health-transitions");
  const s = document.querySelector("#sabretooth-link-sessions");
  if (!t || !s) return { error: "hosts missing" };
  s.open = true;
  const grid = t.parentElement;
  const rows = [...t.querySelectorAll(".lht-row")].map((row) => {
    const spans = [...row.children].filter((c) => !c.classList.contains("lht-sep"));
    const gaps = [];
    for (let i = 1; i < spans.length; i++) {
      const a = spans[i - 1].getClientRects(), c = spans[i].getClientRects();
      if (!a.length || !c.length) continue;
      const al = a[a.length - 1], cf = c[0];
      if (Math.abs(al.top - cf.top) < 2) gaps.push(f(cf.left - al.right));
    }
    const rr = row.getBoundingClientRect();
    const host = t.getBoundingClientRect();
    const cs = getComputedStyle(t);
    const hL = host.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
    const hR = host.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
    let out = false;
    for (const e of spans) for (const q of e.getClientRects()) if (q.right > hR + 0.5 || q.left < hL - 0.5) out = true;
    const fields = spans.map((e) => e.textContent);
    return { fields, textContent: row.textContent, innerText: row.innerText, gaps, overflow: out, aria: row.getAttribute("aria-label"), h: f(rr.height) };
  });
  let cellSpill = 0;
  for (const c of s.querySelectorAll(".ls-table th, .ls-table td")) {
    const cb = c.getBoundingClientRect(); const pad = parseFloat(getComputedStyle(c).paddingRight);
    const rg = document.createRange(); rg.selectNodeContents(c);
    for (const q of rg.getClientRects()) if (q.right - (cb.right - pad) > 0.5) cellSpill++;
  }
  const sr = s.getBoundingClientRect();
  const cs = getComputedStyle(s);
  const innerL = sr.left + parseFloat(cs.borderLeftWidth), innerR = sr.right - parseFloat(cs.borderRightWidth), innerB = sr.bottom - parseFloat(cs.borderBottomWidth);
  const body = s.querySelector(".ls-body");
  const leaves = [...body.querySelectorAll("*")].filter((e) => e.getClientRects().length && (e.children.length === 0 || /^(TD|TH)$/.test(e.tagName)));
  let textLeft = Infinity, textRight = -Infinity, textBottom = -Infinity, boxRight = -Infinity;
  const scrollers = new Set();
  for (const e of leaves) {
    for (const q of e.getClientRects()) boxRight = Math.max(boxRight, q.right);
    const rg = document.createRange(); rg.selectNodeContents(e);
    // text inside a horizontal scroll container (overflow-x auto/scroll/hidden) is clipped there:
    // judge it by the container's visible edge, and require the container itself to respect the padding.
    let clip = null;
    for (let a = e.parentElement; a && a !== s; a = a.parentElement) { if (getComputedStyle(a).overflowX !== "visible") { clip = a; break; } }
    for (const q of rg.getClientRects()) if (q.width > 0) {
      textLeft = Math.min(textLeft, q.left);
      let right = q.right;
      if (clip) { const cr = clip.getBoundingClientRect(); right = Math.min(right, cr.right - parseFloat(getComputedStyle(clip).borderRightWidth)); scrollers.add(clip); }
      textRight = Math.max(textRight, right);
      textBottom = Math.max(textBottom, q.bottom);
    }
  }
  return {
    vw: innerWidth, cols: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
    cardW: f(t.getBoundingClientRect().width), sessionsW: f(sr.width),
    rows,
    cellSpill,
    sessions: {
      leaves: leaves.length,
      textPadLeft: f(textLeft - innerL), textPadRight: f(innerR - textRight), textPadBottom: f(innerB - textBottom),
      boxPadRight: f(innerR - boxRight), scrollerPadRight: scrollers.size ? f(Math.min(...[...scrollers].map((c) => innerR - c.getBoundingClientRect().right))) : null, scrollW: s.scrollWidth, clientW: s.clientWidth,
      bodyText: body.textContent.replace(/\\s+/g, " ").trim(),
    },
    styledHosts: t.querySelectorAll("[style]").length + s.querySelectorAll("[style]").length + (t.hasAttribute("style") ? 1 : 0) + (s.hasAttribute("style") ? 1 : 0),
  };
})()`;


function deriveFixtures(root) {
  const normal = fixtures(root);
  const long = structuredClone(normal);
  const d = long.sessions;
  const vals = [[100, 86340, 86340], [99, 86340, 3600], [98, 7200, 36000], [97, 59, 59]];
  d.sessions = vals.map(([seq, dur, age], i) => {
    const t = { ...normal.sessions.sessions[i % 3], seq };
    const end = normal.sessions.as_of_t - age;
    t.ended_t = end; t.started_t = end - dur;
    t.ended_at = new Date(end * 1000).toISOString();
    t.started_at = new Date((end - dur) * 1000).toISOString();
    t.duration_s = dur; t.ended_age_s = age;
    return t;
  });
  // The page requests the default limit (200); a total of 100 fits within it.
  d.total_sessions = 100; d.returned = d.sessions.length; d.truncated = false;
  d.summary = { complete: 100, last_s: 86340, min_s: 59, median_s: 7200, max_s: 86340 };
  d.open_session.started_t = d.as_of_t - 86340;
  d.open_session.started_at = new Date(d.open_session.started_t * 1000).toISOString();
  d.open_session.elapsed_s = 86340;
  const empty = structuredClone(normal);
  empty.sessions = JSON.parse(fs.readFileSync(path.join(root, "scripts/fixtures/link-health-sessions-bodies/02_baseline_online_only.json"), "utf8"));
  empty.sessions.covered_s = 9000; empty.sessions.complete = false;
  empty.sessions.open_session = structuredClone(normal.sessions.open_session);
  return { normal, long, empty };
}

const INSPECT = (wide) => "(" + function (wide) {
  const stackedTable = (table) => getComputedStyle(table.querySelector("tr")).display === "grid";
  const f = (x) => +x.toFixed(2);
  const s = document.querySelector("#sabretooth-link-sessions");
  s.open = true;
  let style = null;
  if (wide) {
    style = document.createElement("style");
    style.textContent = "#sabretooth-link-sessions, #sabretooth-link-sessions * { font-size: calc(0.85rem * 1.08); }";
    document.head.appendChild(style);
  }
  try {
    const cs = getComputedStyle(s), sr = s.getBoundingClientRect();
    const body = s.querySelector(".ls-body"), bc = getComputedStyle(body), br = body.getBoundingClientRect();
    const L = sr.left + parseFloat(cs.borderLeftWidth), R = sr.right - parseFloat(cs.borderRightWidth);
    const T = sr.top + parseFloat(cs.borderTopWidth), B = sr.bottom - parseFloat(cs.borderBottomWidth);
    // Fixed expected inset, independent of the padding actually applied by a mutant.
    const inset = 0.9 * parseFloat(getComputedStyle(document.documentElement).fontSize);
    const pl = L + inset, pr = R - inset;
    const problems = [], bodyProblems = [];
    const table = s.querySelector(".ls-table");
    const cells = table ? [...table.querySelectorAll("th, td")] : [];
    let margin = null, available = f(br.right - parseFloat(bc.paddingRight) - (br.left + parseFloat(bc.paddingLeft)));
    const outside = (q) => q.left < pl - 0.5 || q.right > pr + 0.5 || q.top < T - 0.5 || q.bottom > B - 0.5;
    if (table) {
      const heads = [...table.querySelectorAll("th")].map((x) => x.textContent);
      if (JSON.stringify(heads) !== JSON.stringify(["#", "Started (Lisbon)", "Ended (Lisbon)", "Duration", "Age"])) problems.push("table headers " + JSON.stringify(heads));
      for (const e of [s, body, ...body.querySelectorAll("*")]) {
        const c = getComputedStyle(e);
        const isTablePart = e === table || table.contains(e) || e.contains(table);
        if (!isTablePart) continue;
        if ((c.overflowX === "auto" || c.overflowX === "scroll" || c.overflowX === "hidden" || c.overflowX === "clip")) {
          if (e === table || table.contains(e)) problems.push("table element " + e.tagName.toLowerCase() + " has overflow-x " + c.overflowX);
        }
        if (e === table || e === s || e === body || table.contains(e)) {
          const block = e.tagName !== "svg";
          if (block && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && e !== s && e !== body) problems.push(e.tagName.toLowerCase() + " scrolls horizontally: scrollWidth " + e.scrollWidth + " > clientWidth " + e.clientWidth);
          if (e.scrollLeft !== 0) problems.push(e.tagName.toLowerCase() + " scrollLeft " + e.scrollLeft);
        }
      }
      if (s.scrollWidth > s.clientWidth) problems.push("card scrollWidth " + s.scrollWidth + " > clientWidth " + s.clientWidth);
      for (const cell of cells) {
        const cb = cell.getBoundingClientRect(), c = getComputedStyle(cell);
        const label = cell.tagName.toLowerCase() + " " + JSON.stringify(cell.textContent);
        if (!cell.getClientRects().length || cb.width <= 0 || cb.height <= 0 || c.visibility !== "visible" || +c.opacity === 0) { problems.push(label + " is not visible"); continue; }
        if (outside(cb)) problems.push(label + " box outside padded area (left " + f(cb.left - L) + ", right inset " + f(R - cb.right) + ", want >= " + f(inset) + ")");
        const rg = document.createRange(); rg.selectNodeContents(cell);
        const rects = [...rg.getClientRects()].filter((q) => q.width > 0);
        if (!rects.length) problems.push(label + " has no visible text");
        for (const q of rects) {
          if (outside(q)) problems.push(label + " text outside padded area (left " + f(q.left - L) + ", right inset " + f(R - q.right) + ")");
          for (let a = cell; a; a = a.parentElement) {
            const ac = getComputedStyle(a), ar = a.getBoundingClientRect();
            if ((a === s) || (table.contains(a) || a === body || a === s)) {
              const clipX = ac.overflowX !== "visible", clipY = ac.overflowY !== "visible";
              if ((clipX && (q.left < ar.left - 0.5 || q.right > ar.right + 0.5)) || (clipY && (q.top < ar.top - 0.5 || q.bottom > ar.bottom + 0.5)) || (ac.clipPath && ac.clipPath !== "none")) {
                problems.push(label + " clipped by " + a.tagName.toLowerCase());
              }
            }
            if (a === s) break;
          }
        }
      }
      // Remaining width: padded area minus the minimum width the table needs.
      // Native table: min-content width of the whole table.
      // Stacked rows: each of the two grid columns needs its widest unbreakable token;
      // the first column also spans both, but its tokens are shorter.
      let min;
      if (!stackedTable(table)) {
        const clone = table.cloneNode(true);
        clone.style.cssText = "position:absolute;visibility:hidden;width:min-content;display:table;overflow:visible;";
        body.appendChild(clone);
        min = clone.getBoundingClientRect().width;
        clone.remove();
      } else {
        const cols = [0, 0];
        for (const cell of cells) {
          const idx = [...cell.parentElement.children].indexOf(cell);
          let widest = 0;
          const node = cell.firstChild;
          if (node && node.nodeType === 3) {
            const re = /\S+/g; let m;
            while ((m = re.exec(node.textContent))) {
              const rg = document.createRange(); rg.setStart(node, m.index); rg.setEnd(node, m.index + m[0].length);
              widest = Math.max(widest, rg.getBoundingClientRect().width);
            }
          }
          if (idx > 0) cols[(idx - 1) % 2] = Math.max(cols[(idx - 1) % 2], widest);
        }
        const gap = parseFloat(getComputedStyle(table.querySelector("tr")).columnGap) || 0;
        min = 2 * Math.max(...cols) + gap;
      }
      margin = f(available - min);
    }
    let left = Infinity, right = -Infinity, bottom = -Infinity;
    for (const e of body.querySelectorAll("*")) {
      if (e.children.length) continue;
      const rg = document.createRange(); rg.selectNodeContents(e);
      for (const q of rg.getClientRects()) if (q.width > 0) {
        left = Math.min(left, q.left); right = Math.max(right, q.right); bottom = Math.max(bottom, q.bottom);
      }
    }
    const sum = s.querySelector("summary"), sg = document.createRange(); sg.selectNodeContents(sum);
    const summaryLeft = sg.getBoundingClientRect().left - L;
    if (!(left - L >= inset - 0.5)) bodyProblems.push("body text left inset " + f(left - L) + " px < " + f(inset - 0.5));
    if (!(R - right >= inset - 0.5)) bodyProblems.push("body text right inset " + f(R - right) + " px < " + f(inset - 0.5));
    if (!(B - bottom >= 12)) bodyProblems.push("body text bottom inset " + f(B - bottom) + " px < 12");
    if (!(Math.abs(left - L - summaryLeft) <= 1)) bodyProblems.push("body left inset " + f(left - L) + " not aligned with summary " + f(summaryLeft));
    if (s.scrollWidth > s.clientWidth) bodyProblems.push("card horizontal overflow");
    return {
      card: f(sr.width), available, margin, stacked: table ? getComputedStyle(table.querySelector("tr")).display === "grid" : false,
      hasTable: !!table, tableRows: table ? [...table.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent)) : [],
      problems: [...new Set(problems)], bodyProblems,
      left: f(left - L), right: f(R - right), bottom: f(B - bottom), summaryLeft: f(summaryLeft),
      bodyText: body.textContent.replace(/\s+/g, " ").trim(),
      styled: s.querySelectorAll("[style]").length + (s.hasAttribute("style") ? 1 : 0)
    };
  } finally { if (style) style.remove(); }
}.toString() + ")(" + (wide ? "true" : "false") + ")";

const COPY = "(() => [...document.querySelectorAll('#link-health-transitions .lht-row')].map((row) => { const sel = getSelection(); sel.removeAllRanges(); const rg = document.createRange(); rg.selectNodeContents(row); sel.addRange(rg); const selected = sel.toString(); sel.removeAllRanges(); return { selected }; }))()";

async function axInfo(page) {
  await page.S("Accessibility.enable");
  const ax = await page.S("Accessibility.getFullAXTree");
  const byId = new Map(ax.nodes.map((n) => [n.nodeId, n]));
  const desc = (n) => {
    const out = [];
    const walk = (x) => { for (const id of x.childIds || []) { const c = byId.get(id); if (c) { out.push(c); walk(c); } } };
    walk(n); return out;
  };
  const transitions = ax.nodes.filter((n) => n.name && /^seq \d/.test(n.name.value || "")).map((n) => ({
    name: n.name.value,
    texts: desc(n).filter((c) => c.role && c.role.value === "StaticText").map((c) => c.name ? c.name.value : "")
  }));
  const tables = ax.nodes.filter((n) => !n.ignored && n.role && n.role.value === "table").map((n) => {
    const ds = desc(n).filter((c) => !c.ignored && c.role);
    return {
      columns: ds.filter((c) => c.role.value === "columnheader").map((c) => c.name ? c.name.value : ""),
      rows: ds.filter((c) => c.role.value === "row").length,
      cells: ds.filter((c) => c.role.value === "cell").map((c) => c.name ? c.name.value : "")
    };
  }).filter((t) => t.columns.includes("Started (Lisbon)") || t.cells.length && t.columns.includes("#"));
  return { transitions, tables };
}

async function capture(page, shots, name) {
  // Make the viewport tall enough for the whole document, so the sticky toolbar
  // stays at the top of the page and does not cover either card.
  const W = await evalIn(page, "innerWidth");
  const H = await evalIn(page, "(() => { document.querySelector('#sabretooth-link-sessions').open = true; return Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)); })()");
  await page.S("Emulation.setDeviceMetricsOverride", { width: W, height: H + 200, deviceScaleFactor: 1, mobile: false });
  await evalIn(page, "(() => { window.scrollTo(0, 0); return true; })()");
  await sleep(150);
  const cuts = await evalIn(page, "(() => { const a = document.querySelector('#link-health-transitions').getBoundingClientRect(), c = document.querySelector('#sabretooth-link-sessions').getBoundingClientRect(); return { a: {l:a.left+scrollX,t:a.top+scrollY,r:a.right+scrollX,b:a.bottom+scrollY}, c: {l:c.left+scrollX,t:c.top+scrollY,r:c.right+scrollX,b:c.bottom+scrollY} }; })()");
  const rects = [cuts.a, cuts.c];
  const l = Math.floor(Math.min(...rects.map((q) => q.l)) - 12), t = Math.floor(Math.min(...rects.map((q) => q.t)) - 12);
  const r = Math.ceil(Math.max(...rects.map((q) => q.r)) + 12), b = Math.ceil(Math.max(...rects.map((q) => q.b)) + 12);
  // When the cards are in different grid rows and the bounding box includes other
  // columns, capture each whole card and place the two images side by side.
  fs.mkdirSync(shots, { recursive: true });
  const cardsArea = rects.reduce((n, q) => n + (q.r - q.l) * (q.b - q.t), 0);
  if ((r - l) * (b - t) > cardsArea * 1.6) {
    const parts = [];
    for (let i = 0; i < rects.length; i++) {
      const q = rects[i];
      const clip = { x: Math.floor(q.l - 12), y: Math.floor(q.t - 12), width: Math.ceil(q.r - q.l + 24), height: Math.ceil(q.b - q.t + 24), scale: 2 };
      const img = await page.S("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: true });
      parts.push(img.data);
    }
    fs.writeFileSync(path.join(shots, name + ".parts.json"), JSON.stringify({ parts }));
  } else {
    const img = await page.S("Page.captureScreenshot", { format: "png", clip: { x: l, y: t, width: r - l, height: b - t, scale: 2 }, captureBeyondViewport: true });
    fs.writeFileSync(path.join(shots, name + ".png"), Buffer.from(img.data, "base64"));
  }
  await page.S("Emulation.setDeviceMetricsOverride", { width: W, height: 1400, deviceScaleFactor: 1, mobile: false });
}

async function setFixture(page, fx) {
  if (page.scriptId) await page.S("Page.removeScriptToEvaluateOnNewDocument", { identifier: page.scriptId });
  const { identifier } = await page.S("Page.addScriptToEvaluateOnNewDocument", { source: stubSource(fx) });
  page.scriptId = identifier;
}
async function waitReady(page) {
  for (let i = 0; i < 60; i++) {
    try {
      const ok = await evalIn(page, "(() => { const s=document.querySelector('#sabretooth-link-sessions .ls-body'); return document.readyState === 'complete' && !!document.querySelector('#link-health-transitions .lht-row') && !!s && !!s.querySelector('.ls-dl,.ls-muted'); })()");
      if (ok) { await sleep(100); return; }
    } catch {}
    await sleep(100);
  }
}
async function openPage(b, url, fx, W) {
  const { targetId } = await b.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await b.send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => b.send(m, p, sessionId);
  const page = { S, targetId, url, scriptId: null };
  await S("Page.enable"); await S("Runtime.enable");
  await setFixture(page, fx);
  await S("Emulation.setDeviceMetricsOverride", { width: W, height: 1400, deviceScaleFactor: 1, mobile: false });
  await S("Page.navigate", { url });
  await waitReady(page);
  return page;
}
async function reloadFixture(page, fx) {
  await setFixture(page, fx);
  await evalIn(page, "(() => { window.__oldDocument = true; return true; })()");
  await page.S("Page.navigate", { url: page.url + "?n=" + (++navCount) });
  for (let i = 0; i < 50; i++) {
    try { if (!(await evalIn(page, "!!window.__oldDocument"))) break; } catch {}
    await sleep(50);
  }
  await waitReady(page);
}
let navCount = 0;

async function evalIn(page, expr) {
  const r = await page.S("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}

async function runCheck(root, shots, label) {
  const chrome = findChrome();
  if (!chrome) throw new Error("no Chrome/Chromium found (set CHROME)");
  const fx = deriveFixtures(root);
  const srv = await serve(path.join(root, "src"));
  const url = "http://127.0.0.1:" + srv.address().port + "/index.html";
  const b = await launchChrome(chrome);
  const results = [];
  try {
    for (const W of WIDTHS) {
      const page = await openPage(b, url, fx.normal, W);
      const m = await evalIn(page, MEASURE);
      m.W = W;
      m.inspect = await evalIn(page, INSPECT(false));
      m.wide = await evalIn(page, INSPECT(true));
      m.copy = await evalIn(page, COPY);
      m.ax = await axInfo(page);
      if (shots) await capture(page, shots, (label || "shot") + "-" + W);
      await reloadFixture(page, fx.long);
      m.long = await evalIn(page, INSPECT(false));
      m.longWide = await evalIn(page, INSPECT(true));
      await reloadFixture(page, fx.empty);
      m.empty = await evalIn(page, INSPECT(false));
      m.emptyWide = await evalIn(page, INSPECT(true));
      if (shots) await capture(page, shots, (label || "shot") + "-empty-" + W);
      results.push(m);
      await b.send("Target.closeTarget", { targetId: page.targetId });
    }
  } finally {
    await b.stop();
    srv.close();
  }
  return { results, browser: b.version, chromePid: b.pid };
}

function judge(results) {
  const rows = Object.fromEntries(Object.keys(NAMES0).map((k) => [k, []]));
  for (const r of results) {
    const tag = "vw " + r.W;
    if (r.error || !r.rows || r.rows.length === 0) { rows.DDL1.push(tag + ": transitions rows not rendered" + (r.error ? " (" + r.error + ")" : "")); continue; }
    if (!r.sessions || r.sessions.leaves === 0) { rows.DDL1.push(tag + ": sessions body not rendered"); continue; }
    r.rows.forEach((row, i) => {
      const want = row.fields.join(SEP);
      if (row.fields.length < 6) rows.DDL1.push(tag + ": row has " + row.fields.length + " fields");
      if (row.textContent !== want) rows.DDL2.push(tag + ": textContent " + JSON.stringify(row.textContent) + " lacks \" · \" separators");
      if (row.innerText !== want) rows.DDL3.push(tag + ": innerText " + JSON.stringify(row.innerText) + " lacks \" · \" separators");
      if (!r.copy || !r.copy[i] || r.copy[i].selected !== want) rows.DDL14.push(tag + ": selected text " + JSON.stringify(r.copy && r.copy[i] && r.copy[i].selected) + " lacks \" · \" separators");
      const same = row.gaps;
      if (same.length && Math.min(...same) < MIN_GAP) rows.DDL4.push(tag + ": column gap " + Math.min(...same) + " px < " + MIN_GAP + " in " + JSON.stringify(row.textContent));
      if (row.overflow) rows.DDL5.push(tag + ": transitions field overflows the card content box");
    });
    for (const [name, x] of [["normal", r.inspect], ["empty", r.empty]]) {
      if (!x) { rows.DDL12.push(tag + " " + name + ": not measured"); continue; }
      if (!(x.left >= MIN_PAD_X)) rows.DDL6.push(tag + " " + name + ": sessions body text left inset " + x.left + " px < " + MIN_PAD_X);
      if (!(Math.abs(x.left - x.summaryLeft) <= 1)) rows.DDL6.push(tag + " " + name + ": body left inset " + x.left + " px not aligned with summary " + x.summaryLeft + " px");
      if (!(x.right >= MIN_PAD_X)) rows.DDL7.push(tag + " " + name + ": sessions body text right inset " + x.right + " px < " + MIN_PAD_X);
      if (!(x.bottom >= MIN_PAD_BOTTOM)) rows.DDL8.push(tag + " " + name + ": sessions body text bottom inset " + x.bottom + " px < " + MIN_PAD_BOTTOM);
      if (x.styled) rows.DDL9.push(tag + " " + name + ": " + x.styled + " style attribute(s) on the sessions card");
    }
    if (r.sessions.scrollW > r.sessions.clientW) rows.DDL7.push(tag + ": sessions card scrollWidth " + r.sessions.scrollW + " > clientWidth " + r.sessions.clientW + " (horizontal overflow)");
    if (r.cellSpill > 0) rows.DDL10.push(tag + ": " + r.cellSpill + " table cell text rect(s) spill past their cell");
    if (r.styledHosts > 0) rows.DDL9.push(tag + ": " + r.styledHosts + " style attribute(s) on the transitions card, the sessions card or their contents");

    if (!r.inspect.hasTable) rows.DDL11.push(tag + ": normal fixture has no sessions table");
    for (const p of r.inspect.problems) rows.DDL11.push(tag + ": " + p);

    const e = r.empty;
    if (!e) rows.DDL12.push(tag + ": empty state not measured");
    else {
      if (e.hasTable) rows.DDL12.push(tag + ": empty state renders a table");
      if (!e.bodyText.includes("no completed sessions in this window")) rows.DDL12.push(tag + ": empty note missing: " + JSON.stringify(e.bodyText));
      if (!e.bodyText.includes("Completed0")) rows.DDL12.push(tag + ": completed count is not 0");
      for (const p of [...e.bodyProblems, ...(r.emptyWide ? r.emptyWide.bodyProblems : [])]) rows.DDL12.push(tag + " empty: " + p);
    }

    for (const [name, x] of [["normal, text +8%", r.wide], ["long", r.long], ["long, text +8%", r.longWide]]) {
      if (!x || !x.hasTable) { rows.DDL13.push(tag + " " + name + ": sessions table not rendered"); continue; }
      if (name.startsWith("long")) {
        const flat = x.tableRows.flat();
        for (const v of ["100", "99", "23 h 59 min"]) if (!flat.includes(v)) rows.DDL13.push(tag + " " + name + ": fixture value " + v + " not rendered");
      }
      for (const p of [...x.problems, ...x.bodyProblems]) rows.DDL13.push(tag + " " + name + ": " + p);
    }

    const ax = r.ax || { transitions: [], tables: [] };
    if (ax.transitions.length !== r.rows.length) rows.DDL15.push(tag + ": accessibility tree has " + ax.transitions.length + " transition rows, want " + r.rows.length);
    ax.transitions.forEach((a, i) => {
      const want = r.rows[i] ? r.rows[i].fields.flatMap((v, j) => j ? [SEP.trim(), v] : [v]) : [];
      const got = a.texts.map((v) => v.trim());
      if (JSON.stringify(got) !== JSON.stringify(want)) rows.DDL15.push(tag + ": accessibility text " + JSON.stringify(got) + " lacks separator nodes");
    });
    const wantCells = r.inspect.tableRows.flat();
    const axTable = ax.tables.find((t) => JSON.stringify(t.columns) === JSON.stringify(["#", "Started (Lisbon)", "Ended (Lisbon)", "Duration", "Age"]));
    if (!axTable) rows.DDL16.push(tag + ": sessions table, rows or column headers missing from accessibility tree");
    else if (axTable.rows !== r.inspect.tableRows.length + 1 || JSON.stringify(axTable.cells) !== JSON.stringify(wantCells)) rows.DDL16.push(tag + ": accessibility table cells differ: " + JSON.stringify({ rows: axTable.rows, cells: axTable.cells }));
  }
  return rows;
}

const NAMES0 = {
  DDL1: "real page renders transitions rows and the sessions body from fixtures",
  DDL2: "transitions row textContent separates every field with \" · \"",
  DDL3: "transitions row innerText separates every field with \" · \"",
  DDL4: "neighbouring transitions fields on one line are >= " + MIN_GAP + " px apart",
  DDL5: "transitions fields stay inside the card content box",
  DDL6: "sessions body text is >= " + MIN_PAD_X + " px from the left inner border and aligned with the summary",
  DDL7: "sessions body text is >= " + MIN_PAD_X + " px from the right inner border, no horizontal overflow",
  DDL8: "sessions body text is >= " + MIN_PAD_BOTTOM + " px from the bottom inner border",
  DDL9: "no inline style attribute on the transitions card or the Link Sessions card",
  DDL10: "sessions table cell text stays inside its own cell (no collision with the next column)",
  DDL11: "every sessions table header and cell is fully visible inside the padded area; no horizontal table scrolling",
  DDL12: "zero completed sessions: no table, empty note shown, body padded",
  DDL13: "long values and 8% wider text: all table and body content remains fully visible",
  DDL14: "selected transitions text separates every field with \" · \"",
  DDL15: "accessibility tree of each transitions row contains separator text nodes",
  DDL16: "accessibility tree retains the sessions table, column headers, rows and cells"
};
const NAMES = NAMES0;

function printRows(rows, results) {
  let pass = 0;
  for (const k of Object.keys(NAMES)) {
    const fails = rows[k];
    if (fails.length === 0) { pass++; console.log(k + " PASS " + NAMES[k]); }
    else { console.log(k + " FAIL " + NAMES[k]); for (const f of [...new Set(fails)].slice(0, 4)) console.log("    " + f); }
  }
  for (const r of results) if (r.sessions) {
    const g = r.rows.flatMap((x) => x.gaps);
    console.log("  vw " + r.W + ": cols " + r.cols + ", card " + r.inspect.card + " px, sessions insets L/R/B " + r.inspect.left + "/" + r.inspect.right + "/" + r.inspect.bottom + ", summary " + r.inspect.summaryLeft + ", min same-line gap " + Math.min(...g));
    console.log("    margin px: normal " + r.inspect.margin + ", normal +8% " + r.wide.margin + ", long " + r.long.margin + ", long +8% " + r.longWide.margin + "; layout " + (r.inspect.stacked ? "stacked" : "table") + "; empty insets L/R/B " + r.empty.left + "/" + r.empty.right + "/" + r.empty.bottom);
  }
  return pass;
}

const P = "#sabretooth-link-sessions";
const PAD = "padding: 0 0.9rem 1.1rem;";
const BODY_OLD = P + " .ls-body { margin: 0.35rem 0 0; " + PAD + " }";
const TABLE = P + " .ls-table { border-collapse: collapse; width: 100%;";
const CQ_START = "      @container (max-width: 22rem) {";
function removeBlock(s) {
  const a = s.indexOf(CQ_START);
  if (a < 0) return s;
  const end = s.indexOf("\n      }\n", a);
  if (end < 0) return s;
  return s.slice(0, a) + s.slice(end + "\n      }\n".length);
}
function previousScroll(s) {
  return removeBlock(s)
    .replace(PAD, "padding: 0 1.25rem 1.1rem;")
    .replace(TABLE, TABLE + " display: block; overflow-x: auto;")
    .replace("      #power-continuity-gaps { position: relative;", "      @container (max-width: 22rem) { #sabretooth-link-sessions .ls-dl { grid-template-columns: minmax(0, 1fr); } }\n      #power-continuity-gaps { position: relative;");
}
const IDX = "src/index.html", JS = "src/link-health-transitions.js";
const MUTANTS = [
  ["M1", JS, "drop the separator between seq and stamp", (s) => s.replace('      appendRowField("lht-seq", "#" + r.seq);\n      appendRowField("lht-stamp", r.stamp);', '      appendRowField("lht-seq", "#" + r.seq);\n      row.appendChild(el(doc, "span", "lht-stamp", r.stamp)); wrote = true;'), ["DDL2", "DDL3", "DDL4"]],
  ["M2", JS, "drop the separator before api_down", (s) => s.replace('      if (r.apiDown) appendRowField("lht-apidown", "api_down");', '      if (r.apiDown) row.appendChild(el(doc, "span", "lht-apidown", "api_down"));'), ["DDL2", "DDL3", "DDL4"]],
  ["M3", JS, "separators are empty strings", (s) => s.replaceAll('el(doc, "span", "lht-sep", SEP)', 'el(doc, "span", "lht-sep", "")'), ["DDL2", "DDL3", "DDL4"]],
  ["M4", JS, "separator is U+200B zero-width space (invisible)", (s) => s.replaceAll('el(doc, "span", "lht-sep", SEP)', 'el(doc, "span", "lht-sep", "\\u200b")'), ["DDL2", "DDL3", "DDL4"]],
  ["M5", IDX, "sessions body loses its padding", (s) => s.replace(BODY_OLD, P + " .ls-body { margin: 0.35rem 0 0; }"), ["DDL6", "DDL7", "DDL8"]],
  ["M6", IDX, "sessions body loses right padding only", (s) => s.replace(PAD, "padding: 0 0 1.1rem 0.9rem;"), ["DDL7"]],
  ["M7", IDX, "sessions body loses bottom padding only", (s) => s.replace(PAD, "padding: 0 0.9rem 0;"), ["DDL8"]],
  ["M8", IDX, "previous fix: 1.25rem padding and a horizontally scrolling table", previousScroll, ["DDL11"]],
  ["M9", IDX, "sessions body loses left padding only", (s) => s.replace(PAD, "padding: 0 0.9rem 1.1rem 0;"), ["DDL6"]],
  ["M10", IDX, "narrow-card stacking of the sessions dl removed", (s) => s.replace("        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); }\n", ""), ["DDL7"]],
  ["M11", IDX, "padding moved to an inline style attribute on the details", (s) => s.replace(BODY_OLD, P + " .ls-body { margin: 0.35rem 0 0; }").replace('<details id="sabretooth-link-sessions" data-link-health-sessions="1">', '<details id="sabretooth-link-sessions" data-link-health-sessions="1" style="padding:0 14.4px 17.6px">'), ["DDL9"]],
  ["M12", { [JS]: (s) => s.replace('        if (wrote) row.appendChild(el(doc, "span", "lht-sep", SEP));\n', ""), [IDX]: (s) => s.replace("#link-health-transitions .lht-row { color: #e5e7eb;", "#link-health-transitions .lht-row > span + span { margin-left: 0.75rem; }\n      #link-health-transitions .lht-row { color: #e5e7eb;") }, "separator only as CSS margin on spans (visual gap, no text separator)", null, ["DDL2", "DDL3", "DDL14", "DDL15"], ["DDL4"]],
  ["M13", IDX, "sessions table uses fixed layout with spilled text at every width", (s) => removeBlock(s).replace(TABLE, TABLE + " table-layout: fixed;"), ["DDL10"]],
  ["M14", IDX, "padding only: 0.9rem body padding, no stacking", (s) => removeBlock(s), ["DDL11", "DDL13"]],
  ["M15", IDX, "stacked sessions table hides its header row", (s) => s.replace(P + " .ls-table, " + P + " .ls-table thead, " + P + " .ls-table tbody { display: block; }", P + " .ls-table, " + P + " .ls-table tbody { display: block; } " + P + " .ls-table thead { display: none; }"), ["DDL11", "DDL16"]],
  ["M16", IDX, "empty state note is pulled to the left border", (s) => s.replace("      " + P + " .ls-table th { color: #6b7280; }", "      " + P + " .ls-muted { margin-left: -0.9rem; } " + P + " .ls-table th { color: #6b7280; }"), ["DDL12"]],
  ["M17", IDX, "stacking applies only below 17rem, so medium cards keep the five-column table", (s) => s.replace(CQ_START, "      @container (max-width: 17.4rem) {"), ["DDL13"], ["DDL11"]],
  ["M18", IDX, "sessions table removed from the accessibility tree on narrow cards", (s) => s.replace("        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); }", "        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); } " + P + " .ls-table { visibility: hidden; }"), ["DDL16"]],
  ["M19", JS, "restore unconditional separators around empty fields", (s) => s.replace(
    `      var wrote = false;
      function appendRowField(cls, text) {
        var t = text == null ? "" : String(text);
        if (!t) return;
        if (wrote) row.appendChild(el(doc, "span", "lht-sep", SEP));
        row.appendChild(el(doc, "span", cls, t));
        wrote = true;
      }
      appendRowField("lht-seq", "#" + r.seq);
      appendRowField("lht-stamp", r.stamp);
      appendRowField("lht-age", r.age ? r.age + " ago" : "");
      appendRowField("lht-kind", r.kind);
      appendRowField("lht-counted", r.counted ? "counted" : "uncounted");
      appendRowField("lht-trans", (r.from_state || r.to_state) ? (r.from_state + " " + ARROW + " " + r.to_state) : "");
      if (r.apiDown) appendRowField("lht-apidown", "api_down");`,
    `      row.appendChild(el(doc, "span", "lht-seq", "#" + r.seq));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-stamp", r.stamp));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-age", r.age + " ago"));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-kind", r.kind));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-counted", r.counted ? "counted" : "uncounted"));
      row.appendChild(el(doc, "span", "lht-sep", SEP));
      row.appendChild(el(doc, "span", "lht-trans", r.from_state + " " + ARROW + " " + r.to_state));
      if (r.apiDown) {
        row.appendChild(el(doc, "span", "lht-sep", SEP));
        row.appendChild(el(doc, "span", "lht-apidown", "api_down"));
      }`
  ), ["N3"]],
  ["M20", "scripts/check-display-layout.mjs", "explicit missing --chrome falls back to CHROME or system Chrome", (s) => s.replace(
    `  const explicit = opt("chrome");
  if (explicit) {
    if (!fs.existsSync(explicit)) {
      const err = new Error("chrome path does not exist: " + explicit);
      err.code = "CHROME_MISSING";
      throw err;
    }
    return explicit;
  }
  const c = [process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);`,
    `  const c = [opt("chrome"), process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);`
  ), ["N1"]],
];

function copyTree(src, dst) {
  fs.cpSync(src, dst, { recursive: true, filter: (p) => !/\/(node_modules|\.git|target)(\/|$)/.test(p) && !p.startsWith(path.join(src, "docs")) });
}

function fakeEl(tag) {
  const node = {
    tag, children: [], attrs: {}, className: "", textContent: "",
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    replaceChildren(...nodes) { this.children = nodes.slice(); this.textContent = ""; },
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        if (n !== node) {
          if (sel === "[role='group']" && n.attrs.role === "group") out.push(n);
          else if (sel.startsWith(".") && (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ")) out.push(n);
          else if (sel === n.tag) out.push(n);
        }
        for (const c of n.children || []) walk(c);
      };
      walk(node);
      return out;
    },
  };
  return node;
}
function walkRowText(n, acc) {
  if (n.className && String(n.className).split(/\s+/).includes("lht-row")) acc.push(n);
  for (const c of n.children || []) walkRowText(c, acc);
  return acc;
}
function concatRow(row) {
  let s = "";
  const walk = (n) => {
    if (n.textContent) s += n.textContent;
    for (const c of n.children || []) walk(c);
  };
  walk(row);
  return s;
}
function loadTransitions(root) {
  const src = fs.readFileSync(path.join(root, JS), "utf8");
  const c = { console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, Promise, Map, setTimeout, clearTimeout, performance: { now: () => 0 } };
  c.globalThis = c; c.window = c;
  c.document = { hidden: false, readyState: "complete", createElement: (tag) => { const n = fakeEl(tag); n.ownerDocument = c.document; return n; }, addEventListener() {}, removeEventListener() {} };
  vm.createContext(c);
  vm.runInContext(src, c, { filename: "link-health-transitions.js" });
  if (!c.LinkHealthTransitions) throw new Error("window.LinkHealthTransitions absent");
  return c.LinkHealthTransitions;
}
function renderDirect(mod, row) {
  const host = fakeEl("section");
  host.ownerDocument = { createElement: (tag) => { const n = fakeEl(tag); n.ownerDocument = host.ownerDocument; return n; } };
  const body = fakeEl("div"); body.className = "lht-body"; body.setAttribute("role", "group"); host.appendChild(body);
  const card = {
    stateKey: "online", aria: "x", windows: [], limits: [], badges: [], summary: "", rows: [row],
  };
  mod.renderTransitionsCard(host, card);
  const rows = walkRowText(host, []);
  return rows[0] ? concatRow(rows[0]) : "";
}
function separatorProblems(text) {
  const problems = [];
  if (text.startsWith(SEP) || text.startsWith("·") || text.startsWith(" ·")) problems.push("leading separator in " + JSON.stringify(text));
  if (text.endsWith(SEP) || text.endsWith("·") || text.endsWith("· ")) problems.push("trailing separator in " + JSON.stringify(text));
  if (text.includes(SEP + SEP) || text.includes(" ·  · ") || /(?: · ){2,}/.test(text) || /·\s*·/.test(text)) problems.push("adjacent separators in " + JSON.stringify(text));
  return problems;
}
function checkEmptySeparators(root) {
  const fails = [];
  const mod = loadTransitions(root);
  const empty = renderDirect(mod, { seq: 1, stamp: "", age: "", kind: "", counted: false, from_state: "", to_state: "", apiDown: false, aria: "empty" });
  for (const p of separatorProblems(empty)) fails.push("empty fields: " + p);
  if (empty.includes(SEP + SEP)) fails.push("empty fields: adjacent separators in " + JSON.stringify(empty));
  const normal = renderDirect(mod, { seq: 5, stamp: "23/12/2026, 23:59:55 (Lisbon)", age: "5 s", kind: "baseline_offline", counted: false, from_state: "unknown", to_state: "offline", apiDown: false, aria: "n" });
  const want = "#5" + SEP + "23/12/2026, 23:59:55 (Lisbon)" + SEP + "5 s ago" + SEP + "baseline_offline" + SEP + "uncounted" + SEP + "unknown → offline";
  if (normal !== want) fails.push("normal row: got " + JSON.stringify(normal) + " want " + JSON.stringify(want));
  const down = renderDirect(mod, { seq: 4, stamp: "23/12/2026, 23:59:50 (Lisbon)", age: "10 s", kind: "api_up", counted: false, from_state: "unknown", to_state: "unknown", apiDown: true, aria: "d" });
  const wantDown = "#4" + SEP + "23/12/2026, 23:59:50 (Lisbon)" + SEP + "10 s ago" + SEP + "api_up" + SEP + "uncounted" + SEP + "unknown → unknown" + SEP + "api_down";
  if (down !== wantDown) fails.push("api_down row: got " + JSON.stringify(down) + " want " + JSON.stringify(wantDown));
  return { empty, normal, down, fails };
}
function runSelf(script, extra) {
  return spawnSync(process.execPath, [script, ...extra], { encoding: "utf8", env: { ...process.env } });
}
function checkMissingChrome(script) {
  const missing = path.join(os.tmpdir(), "ddl-missing-chrome-" + process.pid);
  try { fs.unlinkSync(missing); } catch {}
  const r = runSelf(script, ["--chrome=" + missing, "--probe-chrome"]);
  const out = (r.stdout || "") + (r.stderr || "");
  const fails = [];
  if (r.status === 0) fails.push("missing --chrome exited 0");
  if (!/chrome path does not exist/.test(out)) fails.push("missing --chrome message absent: " + JSON.stringify(out.slice(0, 240)));
  if (/Chrome\/|Chromium\//.test(out) && r.status === 0) fails.push("missing --chrome fell back to a real browser");
  return { fails, out, status: r.status };
}
async function checkLaunchCleanup(script) {
  const before = new Set(listProfiles());
  const r = runSelf(script, ["--chrome=/bin/false", "--probe-launch"]);
  const after = listProfiles().filter((p) => !before.has(p));
  const fails = [];
  if (r.status === 0) fails.push("--chrome=/bin/false exited 0");
  if (after.length) fails.push("profile dir left after failed launch: " + after.join(", "));
  return { fails, status: r.status, leftover: after, out: (r.stdout || "") + (r.stderr || "") };
}
async function runNits(script, root) {
  const n1 = checkMissingChrome(script);
  const n2 = await checkLaunchCleanup(script);
  const n3 = checkEmptySeparators(root);
  const report = [];
  if (n1.fails.length) report.push("N1 FAIL " + n1.fails.join("; "));
  else report.push("N1 PASS explicit missing --chrome fails without fallback");
  if (n2.fails.length) report.push("N2 FAIL " + n2.fails.join("; "));
  else report.push("N2 PASS launchChrome removes its profile when Chrome fails to start");
  if (n3.fails.length) report.push("N3 FAIL " + n3.fails.join("; "));
  else report.push("N3 PASS empty fields emit no adjacent, leading or trailing separators; normal row stays separated");
  for (const line of report) console.log(line);
  if (!n3.fails.length) console.log("    empty render " + JSON.stringify(n3.empty) + "; normal " + JSON.stringify(n3.normal));
  return n1.fails.length + n2.fails.length + n3.fails.length;
}

async function mutants() {
  let killed = 0;
  const only = opt("only");
  const list = only ? MUTANTS.filter((m) => only.split(",").includes(m[0])) : MUTANTS;
  for (const [id, file, desc, fn, want, mustPass = []] of list) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ddl-mut-"));
    try {
      copyTree(ROOT, dir);
      const edits = typeof file === "string" ? { [file]: fn } : file;
      let applied = true;
      for (const [rel, edit] of Object.entries(edits)) {
        const p = path.join(dir, rel);
        const before = fs.readFileSync(p, "utf8");
        const after = edit(before);
        if (after === before) { applied = false; break; }
        fs.writeFileSync(p, after);
      }
      if (!applied) { console.log(id + " NOT APPLIED " + desc); continue; }
      if (want.includes("N1") || want.includes("N3")) {
        const failed = [];
        if (want.includes("N1")) {
          const n1 = checkMissingChrome(path.join(dir, "scripts/check-display-layout.mjs"));
          if (n1.fails.length) failed.push("N1");
        }
        if (want.includes("N3")) {
          const n3 = checkEmptySeparators(dir);
          if (n3.fails.length) failed.push("N3");
        }
        const intended = want.every((k) => failed.includes(k));
        const ok = failed.length > 0 && intended;
        if (ok) killed++;
        console.log(id + (ok ? " KILLED" : " SURVIVED") + " " + desc + " | failed: " + (failed.join(",") || "none") + " | intended: " + want.join(","));
        continue;
      }
      const { results } = await runCheck(dir);
      const rows = judge(results);
      const failed = Object.keys(NAMES).filter((k) => rows[k].length);
      const intended = want.every((k) => failed.includes(k));
      const preserved = mustPass.every((k) => !failed.includes(k));
      const ok = failed.length > 0 && intended && preserved;
      if (ok) killed++;
      console.log(id + (ok ? " KILLED" : " SURVIVED") + " " + desc + " | failed: " + (failed.join(",") || "none") + " | intended: " + want.join(",") + (mustPass.length ? " | must pass: " + mustPass.map((k) => k + "=" + (rows[k].length ? "FAIL" : "PASS")).join(",") : ""));
      for (const k of failed) console.log("    " + k + ": " + rows[k][0]);
      if (id === "M12") console.log("    minimum same-line gaps by width: " + results.map((r) => r.W + "=" + Math.min(...r.rows.flatMap((x) => x.gaps))).join(", "));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  console.log("check-display-layout --mutants: " + killed + "/" + list.length + " killed");
  return killed === list.length ? 0 : 1;
}

const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === SELF;
if (IS_MAIN) try {
  if (args.includes("--probe-chrome")) {
    const chrome = findChrome();
    if (!chrome) throw new Error("no Chrome/Chromium found (set CHROME)");
    console.log("chrome " + chrome);
    process.exit(0);
  }
  if (args.includes("--probe-launch")) {
    const chrome = findChrome();
    if (!chrome) throw new Error("no Chrome/Chromium found (set CHROME)");
    const b = await launchChrome(chrome);
    await b.stop();
    process.exit(0);
  }
  if (args.includes("--mutants")) process.exit(await mutants());
  const nitFails = opt("root") ? 0 : await runNits(SELF, ROOT);
  const { results, browser } = await runCheck(ROOT, opt("shots"), opt("label"));
  console.log("check-display-layout: root " + ROOT + ", browser " + browser + ", widths " + WIDTHS.join(","));
  const rows = judge(results);
  const pass = printRows(rows, results);
  if (opt("json")) fs.writeFileSync(opt("json"), JSON.stringify(results, null, 1));
  const total = Object.keys(NAMES).length;
  console.log("check-display-layout: " + pass + "/" + total + " PASS");
  process.exit(pass === total && nitFails === 0 ? 0 : 1);
} catch (e) {
  console.log("check-display-layout: ERROR " + (e && e.stack || e));
  process.exit(2);
}
