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
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const a = args.find((x) => x.startsWith("--" + name + "=")); return a ? a.slice(name.length + 3) : null; };
const ROOT = path.resolve(opt("root") || path.join(HERE, ".."));
const WIDTHS = [480, 640, 1024, 1440, 1920, 2560];
const MIN_GAP = 6;          // px between neighbouring field spans on the same line
const MIN_PAD_X = 14;       // px from the card's inner border to body text, left and right
const MIN_PAD_BOTTOM = 12;  // px from body text to the card's inner bottom border
const SEP = " \u00b7 ";

function findChrome() {
  const c = [opt("chrome"), process.env.CHROME, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  if (process.platform === "win32") {
    for (const p of ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"]) if (fs.existsSync(p)) return p;
  }
  return null;
}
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
  const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  const started = Date.now();
  let version = null;
  while (Date.now() - started < 20000) {
    try { version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json(); break; } catch { await sleep(150); }
  }
  if (!version) { child.kill("SIGKILL"); throw new Error("chrome did not expose DevTools on port " + port); }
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
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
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
  ["M1", JS, "drop the separator between seq and stamp", (s) => s.replace('      row.appendChild(el(doc, "span", "lht-seq", "#" + r.seq));\n      row.appendChild(el(doc, "span", "lht-sep", SEP));\n', '      row.appendChild(el(doc, "span", "lht-seq", "#" + r.seq));\n'), ["DDL2", "DDL3", "DDL4"]],
  ["M2", JS, "drop the separator before api_down", (s) => s.replace('        row.appendChild(el(doc, "span", "lht-sep", SEP));\n        row.appendChild(el(doc, "span", "lht-apidown", "api_down"));', '        row.appendChild(el(doc, "span", "lht-apidown", "api_down"));'), ["DDL2", "DDL3", "DDL4"]],
  ["M3", JS, "separators are empty strings", (s) => s.replaceAll('el(doc, "span", "lht-sep", SEP)', 'el(doc, "span", "lht-sep", "")'), ["DDL2", "DDL3", "DDL4"]],
  ["M4", JS, "separator is U+200B zero-width space (invisible)", (s) => s.replaceAll('el(doc, "span", "lht-sep", SEP)', 'el(doc, "span", "lht-sep", "\\u200b")'), ["DDL2", "DDL3", "DDL4"]],
  ["M5", IDX, "sessions body loses its padding", (s) => s.replace(BODY_OLD, P + " .ls-body { margin: 0.35rem 0 0; }"), ["DDL6", "DDL7", "DDL8"]],
  ["M6", IDX, "sessions body loses right padding only", (s) => s.replace(PAD, "padding: 0 0 1.1rem 0.9rem;"), ["DDL7"]],
  ["M7", IDX, "sessions body loses bottom padding only", (s) => s.replace(PAD, "padding: 0 0.9rem 0;"), ["DDL8"]],
  ["M8", IDX, "previous fix: 1.25rem padding and a horizontally scrolling table", previousScroll, ["DDL11"]],
  ["M9", IDX, "sessions body loses left padding only", (s) => s.replace(PAD, "padding: 0 0.9rem 1.1rem 0;"), ["DDL6"]],
  ["M10", IDX, "narrow-card stacking of the sessions dl removed", (s) => s.replace("        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); }\n", ""), ["DDL7"]],
  ["M11", IDX, "padding moved to an inline style attribute on the details", (s) => s.replace(BODY_OLD, P + " .ls-body { margin: 0.35rem 0 0; }").replace('<details id="sabretooth-link-sessions" data-link-health-sessions="1">', '<details id="sabretooth-link-sessions" data-link-health-sessions="1" style="padding:0 14.4px 17.6px">'), ["DDL9"]],
  ["M12", { [JS]: (s) => s.replaceAll('row.appendChild(el(doc, "span", "lht-sep", SEP));', ""), [IDX]: (s) => s.replace("#link-health-transitions .lht-row { color: #e5e7eb;", "#link-health-transitions .lht-row > span + span { margin-left: 0.75rem; }\n      #link-health-transitions .lht-row { color: #e5e7eb;") }, "separator only as CSS margin on spans (visual gap, no text separator)", null, ["DDL2", "DDL3", "DDL14", "DDL15"], ["DDL4"]],
  ["M13", IDX, "sessions table uses fixed layout with spilled text at every width", (s) => removeBlock(s).replace(TABLE, TABLE + " table-layout: fixed;"), ["DDL10"]],
  ["M14", IDX, "padding only: 0.9rem body padding, no stacking", (s) => removeBlock(s), ["DDL11", "DDL13"]],
  ["M15", IDX, "stacked sessions table hides its header row", (s) => s.replace(P + " .ls-table, " + P + " .ls-table thead, " + P + " .ls-table tbody { display: block; }", P + " .ls-table, " + P + " .ls-table tbody { display: block; } " + P + " .ls-table thead { display: none; }"), ["DDL11", "DDL16"]],
  ["M16", IDX, "empty state note is pulled to the left border", (s) => s.replace("      " + P + " .ls-table th { color: #6b7280; }", "      " + P + " .ls-muted { margin-left: -0.9rem; } " + P + " .ls-table th { color: #6b7280; }"), ["DDL12"]],
  ["M17", IDX, "stacking applies only below 17rem, so medium cards keep the five-column table", (s) => s.replace(CQ_START, "      @container (max-width: 17.4rem) {"), ["DDL13"], ["DDL11"]],
  ["M18", IDX, "sessions table removed from the accessibility tree on narrow cards", (s) => s.replace("        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); }", "        " + P + " .ls-dl { grid-template-columns: minmax(0, 1fr); } " + P + " .ls-table { visibility: hidden; }"), ["DDL16"]],
];

function copyTree(src, dst) {
  fs.cpSync(src, dst, { recursive: true, filter: (p) => !/\/(node_modules|\.git|target)(\/|$)/.test(p) && !p.startsWith(path.join(src, "docs")) });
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

try {
  if (args.includes("--mutants")) process.exit(await mutants());
  const { results, browser } = await runCheck(ROOT, opt("shots"), opt("label"));
  console.log("check-display-layout: root " + ROOT + ", browser " + browser + ", widths " + WIDTHS.join(","));
  const rows = judge(results);
  const pass = printRows(rows, results);
  if (opt("json")) fs.writeFileSync(opt("json"), JSON.stringify(results, null, 1));
  const total = Object.keys(NAMES).length;
  console.log("check-display-layout: " + pass + "/" + total + " PASS");
  process.exit(pass === total ? 0 : 1);
} catch (e) {
  console.log("check-display-layout: ERROR " + (e && e.stack || e));
  process.exit(2);
}
