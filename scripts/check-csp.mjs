/**
 * CI: v1.33 desktop Content Security Policy (src-tauri/tauri.conf.json app.security.csp). No deps.
 *  C  the policy itself: parsed into directive → sources, every directive asserted exactly
 *  T  Tauri knobs that can loosen it: devCsp, dangerousDisableAssetCspModification, assetProtocol, headers
 *  M  markup (src/index.html): local external scripts only, no inline script, no on* handlers, pinned style attrs
 *  J  sources (src/*.js): no eval / Function / string timers, no direct network (fetch / XHR / WebSocket ...)
 *  K  capabilities pinned (src-tauri/capabilities/default.json): unchanged in this slice
 *  S  titles v1.33, package 0.15.0
 * Tauri 2.12.1 appends 'nonce-…' for each <style> to style-src at runtime (crates/tauri/src/manager/mod.rs
 * replace_csp_nonce) and hashes inline <script> into script-src at build time; a nonce makes browsers ignore
 * 'unsafe-inline' in style-src, so the 19 markup style attributes are allowed by style-src-attr only.
 * Usage: node scripts/check-csp.mjs [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const rd = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return ""; } };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL " + m); } };
const J = (x) => JSON.stringify(x);
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

/** CSP (string or Tauri directive map, values string or string[]) → { directive: [sources] } or null. */
export function parseCsp(csp) {
  if (csp == null) return null;
  const out = {};
  const add = (k, v) => {
    const key = String(k).trim().toLowerCase();
    if (!key) return;
    const list = (Array.isArray(v) ? v.join(" ") : String(v ?? "")).split(/\s+/).filter(Boolean);
    out[key] = (out[key] || []).concat(list);
  };
  if (typeof csp === "string") {
    for (const part of csp.split(";")) { const t = part.trim().split(/\s+/); if (t[0]) add(t[0], t.slice(1)); }
  } else if (typeof csp === "object") {
    for (const [k, v] of Object.entries(csp)) add(k, v);
  } else return null;
  return out;
}

const confRaw = rd("src-tauri/tauri.conf.json");
let conf = {};
try { conf = JSON.parse(confRaw); } catch { ok(false, "C0 tauri.conf.json parses"); }
const sec = (conf.app && conf.app.security) || {};
const P = parseCsp(sec.csp);
const set = (d) => (P && P[d] ? [...P[d]].sort() : null);
const exactly = (d, want) => ok(J(set(d)) === J([...want].sort()), `C ${d} is exactly ${want.join(" ")}, got ${J(set(d))}`);

// ---- C: the policy ----
ok(P !== null && Object.keys(P).length > 0, "C1 app.security.csp is set (not null) and parses — main ships \"csp\": null");
exactly("default-src", ["'self'"]);
exactly("script-src", ["'self'"]);
exactly("style-src", ["'self'"]);
exactly("style-src-attr", ["'unsafe-inline'"]);
exactly("img-src", ["'self'"]);
exactly("font-src", ["'self'"]);
exactly("connect-src", ["ipc:", "http://ipc.localhost"]);
exactly("object-src", ["'none'"]);
exactly("base-uri", ["'none'"]);
exactly("form-action", ["'none'"]);
exactly("frame-ancestors", ["'none'"]);
exactly("frame-src", ["'none'"]);
exactly("worker-src", ["'none'"]);
const KNOWN = ["default-src", "script-src", "style-src", "style-src-attr", "img-src", "font-src", "connect-src", "object-src", "base-uri", "form-action", "frame-ancestors", "frame-src", "worker-src"];
ok(!!P && Object.keys(P).every((d) => KNOWN.includes(d)), "C2 no extra directives (script-src-elem/-attr, style-src-elem, child-src, report-* …), got " + J(P && Object.keys(P)));
const all = P ? Object.entries(P).flatMap(([d, v]) => v.map((s) => [d, s])) : [];
ok(!all.some(([, s]) => /^'(unsafe-eval|wasm-unsafe-eval|unsafe-hashes|strict-dynamic)'$/i.test(s)), "C3 no 'unsafe-eval' / 'wasm-unsafe-eval' / 'unsafe-hashes' / 'strict-dynamic' anywhere");
ok(all.filter(([, s]) => /^'unsafe-inline'$/i.test(s)).every(([d]) => d === "style-src-attr"), "C4 'unsafe-inline' only in style-src-attr (never script-*, never style-src)");
ok(!all.some(([, s]) => s === "*" || /\*/.test(s) || /^(https?|wss?|data|blob|filesystem|asset):?$/i.test(s)), "C5 no wildcard and no bare scheme source (http: https: ws: data: blob: asset:)");
ok(all.filter(([, s]) => /^[a-z][a-z0-9+.-]*:\/\//i.test(s)).every(([d, s]) => d === "connect-src" && s === "http://ipc.localhost"), "C6 the only URL source is connect-src http://ipc.localhost (no API host, no CDN)");
ok(!all.some(([, s]) => /^'(nonce|sha(256|384|512))-/i.test(s)), "C7 no hand-written nonce / hash (Tauri injects its own)");

// ---- T: Tauri knobs ----
ok(sec.devCsp === undefined || J(parseCsp(sec.devCsp)) === J(P), "T1 devCsp absent or identical to csp (dev not looser)");
const dd = sec.dangerousDisableAssetCspModification;
ok(dd === undefined || dd === false || (Array.isArray(dd) && dd.length === 0), "T2 dangerousDisableAssetCspModification unset / false (Tauri keeps its nonces + hashes)");
ok(!sec.assetProtocol || sec.assetProtocol.enable !== true, "T3 asset protocol not enabled");
ok(sec.headers === undefined, "T4 no extra security headers block");
ok(!sec.pattern || sec.pattern.use === "brownfield", "T5 pattern brownfield (unchanged)");
ok(conf.build && conf.build.frontendDist === "../src" && !conf.build.devUrl, "T6 bundled assets only (frontendDist ../src, no devUrl)");
ok((conf.app.windows || []).every((w) => !w.url || !/^[a-z]+:/i.test(w.url)), "T7 window loads the app URL, not a remote one");

// ---- M: markup ----
const html = rd("src/index.html");
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
ok(scripts.length === 14, "M1 14 <script> tags, got " + scripts.length);
ok(scripts.every((m) => /\bsrc="[a-z-]+\.js"/.test(m[1]) && m[2].trim() === "" && fs.existsSync(path.join(ROOT, "src", m[1].match(/src="([^"]+)"/)[1]))), "M2 every script is a local src/*.js file with an empty body (no inline script — Tauri would hash-allow it)");
ok(!/\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, "")), "M3 no on* event-handler attributes in index.html");
ok(!/javascript:/i.test(html) && !/<(iframe|object|embed|base|form|link|img|svg|meta\s+http-equiv)\b/i.test(html), "M4 no javascript: URL, iframe, object, embed, base, form, link, img, svg or meta http-equiv");
ok((html.match(/<style\b/gi) || []).length === 1 && /<style>/.test(html), "M5 exactly one <style> element (gets Tauri's nonce)");
const styleAttrs = (html.match(/\sstyle="/g) || []).length;
ok(styleAttrs === 19, "M6 markup style attributes pinned at 19 (style-src-attr exception must not grow), got " + styleAttrs);

// ---- J: sources ----
const jsFiles = fs.readdirSync(path.join(ROOT, "src")).filter((f) => f.endsWith(".js"));
const js = Object.fromEntries(jsFiles.map((f) => [f, stripComments(rd("src/" + f))]));
const bad = (re) => Object.entries(js).filter(([, s]) => re.test(s)).map(([f]) => f);
ok(jsFiles.length === 14, "J0 14 src/*.js files, got " + jsFiles.length);
let b;
ok((b = bad(/\beval\s*\(|\bnew\s+Function\b|(^|[^.\w])Function\s*\(|set(Timeout|Interval)\s*\(\s*["'`]/)).length === 0, "J1 no eval / Function / string timers: " + b);
ok((b = bad(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimport\s*\(|new\s+Worker|importScripts|navigator\.serviceWorker/)).length === 0, "J2 no direct network or workers in the webview (data only via invoke): " + b);
ok((b = bad(/setAttribute\(\s*["'](style|on[a-z]+|src|href)["']|\.on[a-z]+\s*=\s*(function|\()|insertAdjacentHTML|outerHTML|document\.write|cssText/)).length === 0, "J3 no style / handler attributes, insertAdjacentHTML, outerHTML, document.write or cssText: " + b);
const ih = Object.entries(js).flatMap(([f, s]) => [...s.matchAll(/\.innerHTML\s*=([^;]*);/g)].map((m) => [f, m[1]]));
ok(ih.length === 11 && ih.every(([f, v]) => f === "main.js" && !/<script|\son[a-z]+=|style=|javascript:|href=|src=/i.test(v)), "J4 innerHTML pinned: 11 main.js writes (clears, class-only value spans, attribute-free SVG sparkline), got " + ih.length + " in " + J([...new Set(ih.map(([f]) => f))]));
ok(/^const \{ invoke \} = window\.__TAURI__\.core;/.test(rd("src/main.js")) && (rd("src/main.js").match(/__TAURI__/g) || []).length === 1, "J5 webview uses only window.__TAURI__.core.invoke");

// ---- K: capabilities (unchanged here) ----
const capDir = path.join(ROOT, "src-tauri/capabilities");
const caps = fs.existsSync(capDir) ? fs.readdirSync(capDir) : [];
let cap = {};
try { cap = JSON.parse(rd("src-tauri/capabilities/default.json")); } catch {}
ok(J(caps) === J(["default.json"]) && J(cap.windows) === J(["main"]) && J(cap.permissions) === J(["core:default"]) && !cap.remote, "K1 one capability: window main, core:default only, no remote URLs");

// ---- S ----
ok(html.includes("<title>Magneto — v1.33</title>") && html.includes("<h1>Magneto — v1.33</h1>") && html.includes("desktop v1.33)") && confRaw.includes('"title": "Magneto — v1.33"'), "S1 titles v1.33");
let pkg = {}; try { pkg = JSON.parse(rd("package.json")); } catch {}
ok(pkg.version === "0.15.0" && conf.version === "0.15.0" && J(Object.keys(pkg.dependencies || {})) === "[]" && J(Object.keys(pkg.devDependencies || {})) === J(["@tauri-apps/cli"]), "S2 package 0.15.0, no new deps");

console.log(`check-csp: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
