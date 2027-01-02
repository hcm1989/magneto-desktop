#!/usr/bin/env node
/**
 * CI (0.32.0): every Tauri invoke argument key in src/ must match the camelCase
 * form of the matching Rust command parameter. Default #[tauri::command] uses
 * heck::ToLowerCamelCase, as tauri-macros 2.7.1 does in command/wrapper.rs.
 * Built-ins only. --root=<dir> reads another tree. --mutants kills M1..M12.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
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
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const MUTANTS = ARGV.includes("--mutants");

const INJECTED = new Set([
  "State", "AppHandle", "Window", "WebviewWindow", "Webview", "App",
  "Runtime", "Request", "Channel", "CommandScope", "GlobalScope",
]);

const CLASS_ORDER = [
  "tauri-call",
  "optional-omitted",
  "controller-callback",
  "method-definition",
  "property-definition",
  "destructure",
];

function toLowerCamelCase(name) {
  const parts = String(name).split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return "";
  return parts[0].toLowerCase() + parts.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join("");
}

function toSnakeCase(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function lineOf(src, index) {
  let n = 1;
  for (let i = 0; i < index && i < src.length; i++) if (src.charCodeAt(i) === 10) n += 1;
  return n;
}

function skipWs(src, i) {
  while (i < src.length && /\s/.test(src[i])) i += 1;
  return i;
}

function parseRustCommands(lib) {
  const attrRe = /#\[tauri::command\b/g;
  const attrs = [];
  let m;
  while ((m = attrRe.exec(lib))) attrs.push(m.index);
  const commands = [];
  const errors = [];
  for (const at of attrs) {
    const line = lineOf(lib, at);
    let i = at + "#[tauri::command".length;
    i = skipWs(lib, i);
    let renameAll = "camelCase";
    if (lib[i] === "(") {
      const close = lib.indexOf(")", i);
      if (close < 0) {
        errors.push("src-tauri/src/lib.rs:" + line + " unclosed tauri::command attribute");
        continue;
      }
      const opts = lib.slice(i + 1, close).trim();
      i = close + 1;
      if (opts) {
        const rename = /^rename_all\s*=\s*"([^"]+)"$/.exec(opts);
        if (!rename) {
          errors.push("src-tauri/src/lib.rs:" + line + " unhandled tauri::command options: " + opts);
          continue;
        }
        if (rename[1] !== "camelCase" && rename[1] !== "snake_case") {
          errors.push("src-tauri/src/lib.rs:" + line + " unknown rename_all " + rename[1]);
          continue;
        }
        renameAll = rename[1];
      }
    } else if (lib[i] !== "]") {
      errors.push("src-tauri/src/lib.rs:" + line + " unparsed tauri::command attribute");
      continue;
    }
    const rest = lib.slice(i);
    const fn = /(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(rest);
    if (!fn) {
      errors.push("src-tauri/src/lib.rs:" + line + " tauri::command has no following fn");
      continue;
    }
    const name = fn[1];
    const open = i + fn.index + fn[0].length - 1;
    let depth = 0;
    let end = -1;
    for (let k = open; k < lib.length; k++) {
      const c = lib[k];
      if (c === "(") depth += 1;
      else if (c === ")") {
        depth -= 1;
        if (depth === 0) { end = k; break; }
      }
    }
    if (end < 0) {
      errors.push("src-tauri/src/lib.rs:" + line + " unclosed parameter list for " + name);
      continue;
    }
    const raw = lib.slice(open + 1, end).trim();
    const params = [];
    if (raw) {
      const parts = [];
      let buf = "";
      let d = 0;
      for (const ch of raw) {
        if (ch === "<" || ch === "(" || ch === "[") d += 1;
        else if (ch === ">" || ch === ")" || ch === "]") d -= 1;
        if (ch === "," && d === 0) { parts.push(buf.trim()); buf = ""; }
        else buf += ch;
      }
      if (buf.trim()) parts.push(buf.trim());
      for (const part of parts) {
        const pm = /^(?:mut\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/.exec(part);
        if (!pm) {
          errors.push("src-tauri/src/lib.rs:" + line + " unparsed parameter " + part + " on " + name);
          continue;
        }
        const ty = pm[2].trim();
        const tyName = ty.replace(/^&(?:mut\s+)?/, "").split("<")[0].split("::").pop();
        if (INJECTED.has(tyName)) continue;
        const key = renameAll === "snake_case" ? toSnakeCase(pm[1]) : toLowerCamelCase(pm[1]);
        params.push({ rust: pm[1], key, optional: /^Option\s*</.test(ty) });
      }
    }
    commands.push({ name, line, params, renameAll });
  }
  return { attrCount: attrs.length, commands, errors };
}

function parseHandler(lib) {
  const at = lib.indexOf("generate_handler!");
  if (at < 0) return { names: [], error: "generate_handler! missing" };
  const open = lib.indexOf("[", at);
  const close = lib.indexOf("]", open);
  if (open < 0 || close < 0) return { names: [], error: "generate_handler! unparsed" };
  const names = [...lib.slice(open, close).matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)].map((mm) => mm[1]);
  return { names, error: null };
}

function lexJs(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;
  const push = (type, start, end, value) => tokens.push({ type, start, end, value, line: lineOf(src, start) });
  while (i < n) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < n && src[i] !== "\n") i += 1;
      push("comment", start, i, src.slice(start, i));
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i += 1;
      i = Math.min(n, i + 2);
      push("comment", start, i, src.slice(start, i));
      continue;
    }
    if (c === "'" || c === '"' || c === "`") {
      const q = c;
      const start = i;
      i += 1;
      while (i < n) {
        if (src[i] === "\\") { i += 2; continue; }
        if (q === "`" && src[i] === "$" && src[i + 1] === "{") {
          i += 2;
          let depth = 1;
          while (i < n && depth) {
            if (src[i] === "{") depth += 1;
            else if (src[i] === "}") depth -= 1;
            i += 1;
          }
          continue;
        }
        if (src[i] === q) { i += 1; break; }
        i += 1;
      }
      push("string", start, i, src.slice(start, i));
      continue;
    }
    if (c === "/") {
      const prev = tokens.length ? tokens[tokens.length - 1] : null;
      const regexOk = !prev || prev.type === "punct" || prev.type === "keyword" || (prev.type === "ident" && /^(return|case|throw|else|do|typeof|void|delete|new|in|of|instanceof)$/.test(prev.value));
      if (regexOk) {
        const start = i;
        i += 1;
        let cls = false;
        while (i < n) {
          if (src[i] === "\\") { i += 2; continue; }
          if (src[i] === "[") cls = true;
          else if (src[i] === "]") cls = false;
          else if (src[i] === "/" && !cls) { i += 1; break; }
          else if (src[i] === "\n") break;
          i += 1;
        }
        while (i < n && /[a-z]/i.test(src[i])) i += 1;
        push("regex", start, i, src.slice(start, i));
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      const start = i;
      i += 1;
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) i += 1;
      const value = src.slice(start, i);
      const kw = /^(return|case|throw|else|do|typeof|void|delete|new|in|of|instanceof|function|async|const|let|var|await)$/.test(value);
      push(kw ? "keyword" : "ident", start, i, value);
      continue;
    }
    if (/[0-9]/.test(c)) {
      const start = i;
      i += 1;
      while (i < n && /[0-9A-Fa-fxXoObBeE._]/.test(src[i])) i += 1;
      push("number", start, i, src.slice(start, i));
      continue;
    }
    if (/\s/.test(c)) { i += 1; continue; }
    push("punct", i, i + 1, c);
    i += 1;
  }
  return tokens;
}

function matching(tokens, openIdx, open, close) {
  let d = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i].type === "punct" && tokens[i].value === open) d += 1;
    else if (tokens[i].type === "punct" && tokens[i].value === close) {
      d -= 1;
      if (d === 0) return i;
    }
  }
  return -1;
}

function prevCode(tokens, i) {
  for (let k = i - 1; k >= 0; k--) if (tokens[k].type !== "comment") return tokens[k];
  return null;
}
function nextCode(tokens, i) {
  for (let k = i + 1; k < tokens.length; k++) if (tokens[k].type !== "comment") return tokens[k];
  return null;
}

function parseObjectKeys(tokens, openIdx) {
  const close = matching(tokens, openIdx, "{", "}");
  if (close < 0) return { error: "unclosed object literal" };
  const keys = [];
  let i = openIdx + 1;
  while (i < close) {
    while (i < close && tokens[i].type === "comment") i += 1;
    if (i >= close) break;
    if (tokens[i].type === "punct" && tokens[i].value === ",") { i += 1; continue; }
    let key = null;
    if (tokens[i].type === "ident" || tokens[i].type === "keyword") key = tokens[i].value;
    else if (tokens[i].type === "string") {
      const raw = tokens[i].value;
      key = raw.slice(1, -1);
    } else return { error: "unparsed object key" };
    i += 1;
    while (i < close && tokens[i].type === "comment") i += 1;
    if (i < close && tokens[i].type === "punct" && tokens[i].value === ":") {
      i += 1;
      let d = 0;
      while (i < close) {
        const t = tokens[i];
        if (t.type === "punct" && (t.value === "{" || t.value === "(" || t.value === "[")) d += 1;
        else if (t.type === "punct" && (t.value === "}" || t.value === ")" || t.value === "]")) d -= 1;
        else if (t.type === "punct" && t.value === "," && d === 0) break;
        i += 1;
      }
    } else if (!(i >= close || (tokens[i].type === "punct" && tokens[i].value === ","))) {
      return { error: "unparsed object entry" };
    }
    keys.push(key);
  }
  return { keys, close };
}

function functionRanges(tokens) {
  const ranges = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === "keyword" && t.value === "function") {
      let j = i + 1;
      while (j < tokens.length && tokens[j].type === "comment") j += 1;
      if (j < tokens.length && (tokens[j].type === "ident" || tokens[j].type === "keyword")) j += 1;
      while (j < tokens.length && tokens[j].type === "comment") j += 1;
      if (j < tokens.length && tokens[j].value === "(") {
        const close = matching(tokens, j, "(", ")");
        if (close < 0) continue;
        let k = close + 1;
        while (k < tokens.length && tokens[k].type === "comment") k += 1;
        if (k < tokens.length && tokens[k].value === "{") {
          const end = matching(tokens, k, "{", "}");
          if (end > 0) ranges.push({ start: t.start, bodyStart: tokens[k].end, bodyEnd: tokens[end].start, endTok: end });
        }
      }
    }
    if (t.type === "punct" && t.value === "=") {
      const n = nextCode(tokens, i);
      if (n && n.value === ">") {
        // handled below via =>
      }
    }
    if (t.type === "punct" && t.value === ">") {
      const p = prevCode(tokens, i);
      if (p && p.value === "=") {
        let k = i + 1;
        while (k < tokens.length && tokens[k].type === "comment") k += 1;
        if (k < tokens.length && tokens[k].value === "{") {
          const end = matching(tokens, k, "{", "}");
          if (end > 0) ranges.push({ start: t.start, bodyStart: tokens[k].end, bodyEnd: tokens[end].start, endTok: end });
        }
      }
    }
    if ((t.type === "ident" || t.type === "keyword") && t.value !== "function") {
      const n = nextCode(tokens, i);
      if (n && n.value === "(") {
        const p = prevCode(tokens, i);
        const methodish = !p || p.value === "{" || p.value === "," || p.value === ";" || p.value === "}";
        if (methodish) {
          const idx = tokens.indexOf(n);
          const close = matching(tokens, idx, "(", ")");
          if (close < 0) continue;
          let k = close + 1;
          while (k < tokens.length && tokens[k].type === "comment") k += 1;
          if (k < tokens.length && tokens[k].value === "{") {
            const end = matching(tokens, k, "{", "}");
            if (end > 0) ranges.push({ start: t.start, bodyStart: tokens[k].end, bodyEnd: tokens[end].start, endTok: end });
          }
        }
      }
    }
  }
  return ranges;
}

function enclosing(ranges, pos) {
  let best = null;
  for (const r of ranges) {
    if (pos >= r.bodyStart && pos <= r.bodyEnd) {
      if (!best || (r.bodyEnd - r.bodyStart) < (best.bodyEnd - best.bodyStart)) best = r;
    }
  }
  return best;
}

function resolveVarKeys(tokens, range, ident, callStart) {
  if (!range) return { error: "unresolved: no enclosing function for " + ident };
  const keys = [];
  let sawInit = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.start < range.bodyStart || t.start >= callStart) continue;
    if (t.type !== "ident" || t.value !== ident) continue;
    const n = nextCode(tokens, i);
    const p = prevCode(tokens, i);
    const isDecl = n && n.value === "=" && p && (p.value === "const" || p.value === "let" || p.value === "var");
    if (isDecl) {
      if (sawInit) return { error: "unresolved reassignment of " + ident };
      const afterEq = nextCode(tokens, tokens.indexOf(n));
      if (!(afterEq && afterEq.value === "{")) return { error: "unresolved initializer for " + ident };
      const parsed = parseObjectKeys(tokens, tokens.indexOf(afterEq));
      if (parsed.error) return { error: "unresolved " + parsed.error };
      sawInit = true;
      for (const k of parsed.keys) if (!keys.includes(k)) keys.push(k);
      continue;
    }
    if (n && n.value === "[") {
      if (!sawInit) return { error: "unresolved write before initializer of " + ident };
      const idx = tokens.indexOf(n);
      const close = matching(tokens, idx, "[", "]");
      if (close < 0) return { error: "unresolved unclosed index on " + ident };
      const inner = tokens.slice(idx + 1, close).filter((x) => x.type !== "comment");
      if (inner.length !== 1 || inner[0].type !== "string") return { error: "unresolved non-literal key on " + ident };
      const after = nextCode(tokens, close);
      if (!after || after.value !== "=") return { error: "unresolved mention of " + ident };
      const key = inner[0].value.slice(1, -1);
      if (!keys.includes(key)) keys.push(key);
      continue;
    }
    return { error: "unresolved mention of " + ident };
  }
  if (!sawInit) return { error: "unresolved: could not resolve keys for " + ident };
  return { keys };
}

function classifyFile(rel, src) {
  const tokens = lexJs(src);
  const ranges = functionRanges(tokens);
  const sites = [];
  const failures = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== "ident" || t.value !== "invoke") continue;
    const p = prevCode(tokens, i);
    const n = nextCode(tokens, i);
    const loc = rel + ":" + t.line;

    if (p && p.value === "{") {
      const n2 = n;
      if (n2 && n2.value === "}") {
        const eq = nextCode(tokens, tokens.indexOf(n2));
        if (eq && eq.value === "=") {
          sites.push({ loc, kind: "destructure", line: t.line, rel });
          const rhs = nextCode(tokens, tokens.indexOf(eq));
          if (!(rel === "src/main.js" && t.line === 1 && rhs && rhs.value === "window")) {
            failures.push(loc + " unexpected invoke destructure");
          }
          continue;
        }
      }
    }

    if (n && n.value === "(") {
      const openIdx = tokens.indexOf(n);
      if (p && p.value === ".") {
        const recv = prevCode(tokens, tokens.indexOf(p));
        if (recv && recv.value === "opts") {
          sites.push({ loc, kind: "controller-callback", line: t.line, rel });
          continue;
        }
        failures.push(loc + " indirect invoke call");
        sites.push({ loc, kind: "unrecognized", line: t.line, rel });
        continue;
      }
      if (p && (p.value === "function" || p.value === "async")) {
        failures.push(loc + " unrecognized invoke function");
        sites.push({ loc, kind: "unrecognized", line: t.line, rel });
        continue;
      }
      const close = matching(tokens, openIdx, "(", ")");
      const after = close >= 0 ? nextCode(tokens, close) : null;
      if (after && after.value === "{") {
        sites.push({ loc, kind: "method-definition", line: t.line, rel });
        continue;
      }
      const args = [];
      let k = openIdx + 1;
      while (k < close) {
        while (k < close && tokens[k].type === "comment") k += 1;
        if (k >= close) break;
        if (tokens[k].type === "punct" && tokens[k].value === ",") { k += 1; continue; }
        const start = k;
        let d = 0;
        while (k < close) {
          const tk = tokens[k];
          if (tk.type === "punct" && (tk.value === "(" || tk.value === "{" || tk.value === "[")) d += 1;
          else if (tk.type === "punct" && (tk.value === ")" || tk.value === "}" || tk.value === "]")) d -= 1;
          else if (tk.type === "punct" && tk.value === "," && d === 0) break;
          k += 1;
        }
        args.push(tokens.slice(start, k).filter((x) => x.type !== "comment"));
      }
      if (!args.length || args[0].length !== 1 || args[0][0].type !== "string") {
        failures.push(loc + " non-literal command name");
        sites.push({ loc, kind: "unrecognized", line: t.line, rel });
        continue;
      }
      const cmd = args[0][0].value.slice(1, -1);
      let keys = [];
      let omitted = args.length === 1;
      if (args.length > 2) {
        failures.push(loc + " unexpected invoke arity");
        sites.push({ loc, kind: "unrecognized", line: t.line, rel, cmd });
        continue;
      }
      if (args.length === 2) {
        const a = args[1];
        if (a.length && a[0].value === "{") {
          const parsed = parseObjectKeys(a.concat([{ type: "punct", value: "}" }]), 0);
          // parseObjectKeys expects tokens with matching braces; rebuild
          const objTokens = a;
          if (objTokens[0].value !== "{" || objTokens[objTokens.length - 1].value !== "}") {
            failures.push(loc + " unparsed argument object");
            sites.push({ loc, kind: "unrecognized", line: t.line, rel, cmd });
            continue;
          }
          const parsedObj = parseObjectKeys(objTokens, 0);
          if (parsedObj.error) {
            failures.push(loc + " " + parsedObj.error);
            sites.push({ loc, kind: "unrecognized", line: t.line, rel, cmd });
            continue;
          }
          keys = parsedObj.keys;
        } else if (a.length === 1 && a[0].type === "ident") {
          const range = enclosing(ranges, t.start);
          const resolved = resolveVarKeys(tokens, range, a[0].value, t.start);
          if (resolved.error) {
            failures.push(loc + " " + resolved.error);
            sites.push({ loc, kind: "unrecognized", line: t.line, rel, cmd });
            continue;
          }
          keys = resolved.keys;
        } else {
          failures.push(loc + " unparsed invoke arguments");
          sites.push({ loc, kind: "unrecognized", line: t.line, rel, cmd });
          continue;
        }
      }
      sites.push({ loc, kind: omitted ? "tauri-call" : "tauri-call", line: t.line, rel, cmd, keys, omitted, call: true });
      continue;
    }

    if (n && n.value === ":") {
      const after = nextCode(tokens, tokens.indexOf(n));
      if (after && after.value === "function") {
        sites.push({ loc, kind: "property-definition", line: t.line, rel });
        continue;
      }
    }

    if ((p && p.value === "=") || (n && n.value === "=") || (n && n.value === ".")) {
      failures.push(loc + " invoke alias or indirect use");
      sites.push({ loc, kind: "unrecognized", line: t.line, rel });
      continue;
    }

    failures.push(loc + " unrecognized invoke form");
    sites.push({ loc, kind: "unrecognized", line: t.line, rel });
  }

  if (src.includes("__TAURI__")) {
    const allowed = rel === "src/main.js" && /^const \{ invoke \} = window\.__TAURI__\.core;/.test(src);
    const count = (src.match(/__TAURI__/g) || []).length;
    if (!allowed || count !== 1) failures.push(rel + " unexpected __TAURI__ use");
  }
  return { sites, failures };
}

const SCRIPT_EXTS = new Set([".js", ".mjs", ".cjs", ".ts"]);
const HTML_EXTS = new Set([".html", ".htm"]);
const UNSCANNED_SCRIPT_EXTS = new Set([".jsx", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".coffee"]);

function walkSrc(root) {
  const scriptFiles = [];
  const htmlFiles = [];
  const failures = [];
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix + e.name;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, rel + "/");
        continue;
      }
      const ext = path.extname(e.name).toLowerCase();
      if (SCRIPT_EXTS.has(ext)) scriptFiles.push(rel);
      else if (HTML_EXTS.has(ext)) htmlFiles.push(rel);
      else if (UNSCANNED_SCRIPT_EXTS.has(ext)) failures.push(rel + " unscanned script file");
    }
  };
  walk(path.join(root, "src"), "src/");
  scriptFiles.sort();
  htmlFiles.sort();
  return { scriptFiles, htmlFiles, failures };
}

function mentionsInvoke(text) {
  return /\binvoke\b/.test(text) || text.includes("__TAURI__");
}

function checkHtml(rel, src) {
  const failures = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(src))) {
    const attrs = m[1] || "";
    const body = m[2] || "";
    const hasSrc = /\bsrc\s*=/.test(attrs);
    if (!hasSrc && body.trim() && mentionsInvoke(body)) {
      failures.push(rel + ":" + lineOf(src, m.index) + " inline script mentions invoke or __TAURI__");
    }
  }
  const onRe = /\son[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  while ((m = onRe.exec(src))) {
    const val = m[1] || m[2] || m[3] || "";
    if (mentionsInvoke(val)) {
      failures.push(rel + ":" + lineOf(src, m.index) + " inline handler mentions invoke or __TAURI__");
    }
  }
  const jsRe = /javascript\s*:[^"'>\s]*/gi;
  while ((m = jsRe.exec(src))) {
    if (mentionsInvoke(m[0])) {
      failures.push(rel + ":" + lineOf(src, m.index) + " javascript URL mentions invoke or __TAURI__");
    }
  }
  return failures;
}

function runCheck(root) {
  const failures = [];
  const libPath = path.join(root, "src-tauri/src/lib.rs");
  if (!fs.existsSync(libPath)) {
    console.log("FAIL src-tauri/src/lib.rs absent");
    return 1;
  }
  const lib = fs.readFileSync(libPath, "utf8");
  const parsed = parseRustCommands(lib);
  failures.push(...parsed.errors);
  if (parsed.commands.length !== parsed.attrCount) {
    failures.push("parsed command count " + parsed.commands.length + " != #[tauri::command] count " + parsed.attrCount);
  }
  const handler = parseHandler(lib);
  if (handler.error) failures.push(handler.error);
  const registered = new Set(handler.names);
  const byName = new Map(parsed.commands.map((c) => [c.name, c]));
  for (const cmd of parsed.commands) {
    if (!registered.has(cmd.name)) failures.push(cmd.name + " parsed but not registered in generate_handler!");
  }

  const walked = walkSrc(root);
  failures.push(...walked.failures);
  const files = walked.scriptFiles;
  const allSites = [];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    const { sites, failures: f } = classifyFile(rel, src);
    failures.push(...f);
    allSites.push(...sites);
  }
  for (const rel of walked.htmlFiles) {
    failures.push(...checkHtml(rel, fs.readFileSync(path.join(root, rel), "utf8")));
  }

  for (const s of allSites) {
    if (!s.call) continue;
    const cmd = byName.get(s.cmd);
    if (!cmd) {
      failures.push(s.loc + " unknown command " + s.cmd);
      continue;
    }
    if (!registered.has(s.cmd)) failures.push(s.loc + " " + s.cmd + " not registered in generate_handler!");
    const want = cmd.params.map((p) => p.key);
    const got = s.keys || [];
    const missing = [];
    const extra = got.filter((k) => !want.includes(k));
    const omittedOptional = [];
    for (const p of cmd.params) {
      if (got.includes(p.key)) continue;
      if (p.optional) omittedOptional.push(p.key);
      else missing.push(p.key);
    }
    if (s.omitted && omittedOptional.length && !missing.length && !extra.length) {
      s.kind = "optional-omitted";
    }
    if (missing.length || extra.length) {
      failures.push(
        s.loc + " " + s.cmd +
        (extra.length ? " extra key " + extra.join(",") : "") +
        (missing.length ? " missing key " + missing.join(",") : "")
      );
    }
  }

  const counts = Object.fromEntries(CLASS_ORDER.map((k) => [k, 0]));
  counts.unrecognized = 0;
  for (const s of allSites) counts[s.kind] = (counts[s.kind] || 0) + 1;

  console.log("invoke sites: " + allSites.length);
  for (const s of allSites) {
    let extra = "";
    if (s.cmd) extra += " " + s.cmd;
    if (s.keys) extra += " keys=" + JSON.stringify(s.keys);
    if (s.kind === "optional-omitted") extra += " optional omitted";
    console.log("  " + s.kind + " " + s.loc + extra);
  }
  console.log("classification:");
  for (const k of CLASS_ORDER) console.log("  " + k + ": " + (counts[k] || 0));
  if (counts.unrecognized) console.log("  unrecognized: " + counts.unrecognized);
  console.log("rust commands: parsed " + parsed.commands.length + " attributes " + parsed.attrCount + " registered " + handler.names.length);

  const uniq = [];
  for (const f of failures) if (!uniq.includes(f)) uniq.push(f);
  if (uniq.length) {
    for (const f of uniq) console.log("FAIL " + f);
    console.log("check-invoke-args: " + uniq.length + " FAIL");
    return 1;
  }
  console.log("check-invoke-args: PASS");
  return 0;
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "target" || e.name === ".git") continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyTree(a, b);
    else fs.copyFileSync(a, b);
  }
}

function runMutants(root) {
  const mutants = [
    ["M1", "src/main.js", (s) => s.replace('{ windowS: 86400, limit: 200 }', '{ window_s: 86400, limit: 200 }')],
    ["M2", "src/main.js", (s) => s.replace('{ windowS: 86400, limit: 200 }', '{ windowS: 86400 }')],
    ["M3", "src/main.js", (s) => s.replace('{ windowS: 86400, limit: 200 }', '{ windowS: 86400, limit: 200, extra: 1 }')],
    ["M4", "src/main.js", (s) => s.replace('invoke("fetch_sabretooth_link_health_sessions"', 'invoke("fetch_sabretooth_link_health_sessionz"')],
    ["M5", "src/main.js", (s) => s.replace(
      'args["windowS"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);',
      'args["window_s"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);'
    )],
    ["M6", "src-tauri/src/lib.rs", (s) => s.replace(
      "async fn fetch_sabretooth_link_health_sessions(window_s: i64, limit: i64)",
      "async fn fetch_sabretooth_link_health_sessions(window_secs: i64, limit: i64)"
    )],
    ["M7", "src/main.js", (s) => s.replace(
      'return LS.fromInvoke(await invoke("fetch_sabretooth_link_health_sessions", { windowS: 86400, limit: 200 }), 86400, 200);',
      'const unresolved = pick();\n        return LS.fromInvoke(await invoke("fetch_sabretooth_link_health_sessions", unresolved), 86400, 200);'
    )],
    ["M8", "src/main.js", (s) => s.replace(
      "const { invoke } = window.__TAURI__.core;",
      "const { invoke } = window.__TAURI__.core;\nconst invokeAlias = invoke;"
    )],
    ["M9", "src/main.js", (s) => s.replace(
      'args["windowS"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);',
      'Object.assign(args, { window_s: 1 });\n        args["windowS"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);'
    ), "unresolved mention of args"],
    ["M10", "src/main.js", (s) => s.replace(
      'const args = {};\n        args["windowS"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);',
      'let args = {};\n        args = { window_s: 1, limit: 2 };\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);'
    ), "unresolved mention of args"],
    ["M11", "src/main.js", (s) => s.replace(
      'args["windowS"] = windowS;\n        args["limit"] = limit;\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);',
      'args["windowS"] = windowS;\n        args["limit"] = limit;\n        helper(args);\n        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);'
    ), "unresolved mention of args"],
    ["M12", "src/index.html", (s) => s.replace(
      '    <script src="main.js"></script>',
      '    <script>invoke("fetch_sabretooth_link_health_sessions", { window_s: 86400, limit: 200 })</script>\n    <script src="main.js"></script>'
    ), "inline script mentions invoke or __TAURI__"],
  ];
  let killed = 0;
  for (const [id, rel, mut, reason] of mutants) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "invoke-args-" + id + "-"));
    copyTree(root, dir);
    const src = fs.readFileSync(path.join(dir, rel), "utf8");
    const next = mut(src);
    if (next === src) {
      console.log(id + " SURVIVED mutation did not apply");
      fs.rmSync(dir, { recursive: true, force: true });
      continue;
    }
    fs.writeFileSync(path.join(dir, rel), next);
    const r = spawnSync(process.execPath, [path.join(HERE, "check-invoke-args.mjs"), "--root=" + dir], { encoding: "utf8" });
    const out = String(r.stdout || "") + String(r.stderr || "");
    const dead = r.status !== 0 && (!reason || out.includes(reason));
    console.log(out);
    console.log(id + (dead ? " KILLED" : " SURVIVED") + " exit=" + r.status);
    if (dead) killed += 1;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log("mutants: " + killed + "/" + mutants.length + " killed");
  return killed === mutants.length ? 0 : 1;
}

if (ROOT_ARG && (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json")))) {
  console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json");
  process.exit(1);
}
const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
stopIfAncestorEnv(root);
if (MUTANTS) process.exit(runMutants(root));
process.exit(runCheck(root));
