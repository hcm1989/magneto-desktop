#!/usr/bin/env node
/**
 * CI: v1.34 no raw-HTML sinks in the shipped webview (frontendDist ../src: every src/*.js, src/index.html). No deps.
 * Why a tokenizer and not a regex or an AST:
 *   - a regex over the source would hit the many "never innerHTML" comments (and could miss el["inner" + "HTML"]-free
 *     but string-named forms), so comments must be skipped and strings told apart from identifiers;
 *   - an AST (acorn / esprima) would be a new dependency, which this repo does not take.
 *   So the check lexes each file itself: line and block comments, '…' and "…" strings (with escapes), template literals
 *   with nested ${…}, and regex literals (decided from the previous significant token, as JS parsers do). It then
 *   looks at identifier tokens and at string tokens, never at comment text. The lexer is self-tested (L*) and must end
 *   every shipped file in a clean state (no unterminated string / template / comment).
 * Sinks (any reference, read or write, dot or bracket / string-named form):
 *   innerHTML, outerHTML, insertAdjacentHTML, document.write / writeln, DOMParser / parseFromString,
 *   createContextualFragment, setHTML / setHTMLUnsafe / parseHTMLUnsafe, srcdoc, execCommand("insertHTML").
 *   index.html: no inline <script> body, no srcdoc= / <iframe>.
 * E (equivalence, REAL src/*.js in the fake-DOM harness): the dht card, the power card and the power sparkline render to
 *   the same markup that v1.33 (main b37cf77) wrote with innerHTML (frozen below), with 0 innerHTML writes; and a hostile
 *   value ('<img src=x onerror=alert(1)>') in power_w / temperature_c / humidity_pct stays literal text (no element).
 * Usage: node scripts/check-no-raw-html.mjs [repo-root]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderHosts } from "./raw-html-equiv.mjs";

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let n = 0;
const fails = [];
const ok = (c, msg) => { n++; if (!c) fails.push(msg); };

const SINK_IDS = ["innerHTML", "outerHTML", "insertAdjacentHTML", "DOMParser", "parseFromString", "createContextualFragment",
  "setHTML", "setHTMLUnsafe", "parseHTMLUnsafe", "srcdoc"];
const SINK_STR = new Set([...SINK_IDS, "write", "writeln", "insertHTML"]);
const KW_BEFORE_REGEX = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

/** Lex JS into tokens {t: "id"|"str"|"tpl"|"num"|"punc"|"re", v, line}. Returns {tokens, error}. */
export function lex(src) {
  const toks = [];
  let i = 0, line = 1;
  const stack = []; // template nesting: brace depth per open ${
  let depth = 0;
  const prevSig = () => toks[toks.length - 1];
  const regexAllowed = () => {
    const p = prevSig();
    if (!p) return true;
    if (p.t === "id") return KW_BEFORE_REGEX.has(p.v);
    if (p.t === "num" || p.t === "str" || p.t === "tpl" || p.t === "re") return false;
    return !(p.v === ")" || p.v === "]" || p.v === "}");
  };
  const readTemplate = (startLine) => { // i is just after ` or after the } closing a ${
    let s = "";
    while (i < src.length) {
      const c = src[i];
      if (c === "\\") { s += src[i + 1]; i += 2; continue; }
      if (c === "`") { i++; toks.push({ t: "tpl", v: s, line: startLine }); return true; }
      if (c === "$" && src[i + 1] === "{") { i += 2; toks.push({ t: "tpl", v: s, line: startLine, open: true }); stack.push(depth); depth = 0; return true; }
      if (c === "\n") line++;
      s += c; i++;
    }
    return false;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") {
      const j = src.indexOf("*/", i + 2);
      if (j < 0) return { tokens: toks, error: `unterminated block comment at line ${line}` };
      line += (src.slice(i, j).match(/\n/g) || []).length; i = j + 2; continue;
    }
    if (c === "'" || c === '"') {
      const L = line; let s = ""; i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === "\n") return { tokens: toks, error: `unterminated string at line ${L}` };
        if (src[i] === "\\") { s += src[i + 1]; i += 2; continue; }
        s += src[i++];
      }
      if (i >= src.length) return { tokens: toks, error: `unterminated string at line ${L}` };
      i++; toks.push({ t: "str", v: s, line: L }); continue;
    }
    if (c === "`") { const L = line; i++; if (!readTemplate(L)) return { tokens: toks, error: `unterminated template at line ${L}` }; continue; }
    if (c === "}" && stack.length && depth === 0) { depth = stack.pop(); const L = line; i++; if (!readTemplate(L)) return { tokens: toks, error: `unterminated template at line ${L}` }; continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i; while (j < src.length && /[\w$]/.test(src[j])) j++; toks.push({ t: "id", v: src.slice(i, j), line }); i = j; continue; }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1]))) { let j = i + 1; while (j < src.length && /[\w.]/.test(src[j])) j++; toks.push({ t: "num", v: src.slice(i, j), line }); i = j; continue; }
    if (c === "/" && regexAllowed()) {
      const L = line; let j = i + 1, cls = false;
      while (j < src.length) {
        const d = src[j];
        if (d === "\n") return { tokens: toks, error: `unterminated regex at line ${L}` };
        if (d === "\\") { j += 2; continue; }
        if (d === "[") cls = true; else if (d === "]") cls = false; else if (d === "/" && !cls) break;
        j++;
      }
      j++; while (j < src.length && /[a-z]/.test(src[j])) j++;
      toks.push({ t: "re", v: src.slice(i, j), line: L }); i = j; continue;
    }
    if (c === "{") depth++;
    if (c === "}") depth--;
    toks.push({ t: "punc", v: c, line }); i++;
  }
  if (stack.length) return { tokens: toks, error: "unterminated template ${ at EOF" };
  return { tokens: toks, error: null };
}

/** Raw-HTML sink hits in one token stream: [{kind, line}] */
export function sinks(toks) {
  const hits = [];
  for (let k = 0; k < toks.length; k++) {
    const x = toks[k], prev = toks[k - 1], prev2 = toks[k - 2], next = toks[k + 1];
    if (x.t === "id" && SINK_IDS.includes(x.v)) hits.push({ kind: x.v, line: x.line });
    if (x.t === "id" && (x.v === "write" || x.v === "writeln") && prev && prev.v === "." && prev2 && prev2.v === "document") hits.push({ kind: "document." + x.v, line: x.line });
    if ((x.t === "str" || (x.t === "tpl" && !x.open && !(prev && prev.t === "tpl"))) && SINK_STR.has(x.v)) {
      const br = prev && prev.v === "[";
      if (x.v === "write" || x.v === "writeln") { if (br && prev2 && prev2.v === "document") hits.push({ kind: `document["${x.v}"]`, line: x.line }); }
      else if (x.v === "insertHTML") hits.push({ kind: 'execCommand("insertHTML")', line: x.line });
      else hits.push({ kind: (br ? `["${x.v}"]` : `"${x.v}" (string-named)`), line: x.line });
    }
    void next;
  }
  return hits;
}

// ---- L: lexer self-tests (comments / strings / regex / templates are not code) ----
const T = (src) => { const r = lex(src); return r.error ? ["ERR " + r.error] : sinks(r.tokens).map((h) => h.kind); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ok(same(T("// el.innerHTML = x\n/* outerHTML insertAdjacentHTML */ a = 1;"), []), "L1 comments are skipped");
ok(same(T('const s = "never innerHTML here"; const t = \'x.outerHTML\';'), []), "L2 sink words inside longer strings are text, not code");
ok(same(T("const re = /innerHTML|outerHTML/g; x = a / b / c;"), []), "L3 regex literal skipped; division is not a regex");
ok(same(T("const t = `a ${ {b: 1}.b } innerHTML ${`x${y}`}`;"), []), "L4 template text (with nested ${ { } } and templates) is not code");
ok(same(T("el.innerHTML = s;"), ["innerHTML"]), "L5 el.innerHTML found");
ok(same(T('el["innerHTML"] = s; el[`outerHTML`] = t;'), ['["innerHTML"]', '["outerHTML"]']), "L6 bracket form found (string and template key)");
ok(same(T('document.write(s); document["writeln"](s); w.write(s);'), ["document.write", 'document["writeln"]']), "L7 document.write / writeln found (other .write is not)");
ok(same(T("new DOMParser().parseFromString(s, 'text/html'); r.createContextualFragment(s); el.setHTML(s); f.srcdoc = s;"), ["DOMParser", "parseFromString", "createContextualFragment", "setHTML", "srcdoc"]), "L8 DOMParser / parseFromString / createContextualFragment / setHTML / srcdoc found");
ok(same(T('Reflect.set(el, "innerHTML", s); document.execCommand("insertHTML", false, s);'), ['"innerHTML" (string-named)', 'execCommand("insertHTML")']), "L9 string-named and execCommand insertHTML found");
ok(same(T("x = 'unterminated"), ["ERR unterminated string at line 1"]), "L10 lexer reports an unterminated string");
ok(same(T("return /innerHTML/.test(s);"), []) && same(T("if (a) /innerHTML/.test(s);"), ["innerHTML"]), "L11 regex after a keyword is skipped; the one lexer ambiguity (regex right after `)`) errs toward reporting, never hiding");

// ---- F: shipped files ----
const srcDir = path.join(ROOT, "src");
const all = fs.readdirSync(srcDir).sort();
const jsFiles = all.filter((f) => /\.m?js$/.test(f));
const html = fs.readFileSync(path.join(srcDir, "index.html"), "utf8");
const tagged = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g)].map((m) => m[1]);
ok(all.every((f) => /\.m?js$/.test(f) || f === "index.html"), "F0 src/ ships only index.html + JS, got " + all.filter((f) => !/\.m?js$|^index\.html$/.test(f)));
ok(jsFiles.length === 27 && tagged.every((f) => jsFiles.includes(f)) && jsFiles.every((f) => tagged.includes(f)), "F1 27 shipped src/*.js, all loaded by index.html, got " + jsFiles.length);
const found = {};
for (const f of jsFiles) {
  const r = lex(fs.readFileSync(path.join(srcDir, f), "utf8"));
  ok(!r.error, `F2 ${f} lexes cleanly (${r.error})`);
  for (const h of sinks(r.tokens)) (found[h.kind] ||= []).push(`${f}:${h.line}`);
}
// ---- R: zero sinks, one assert per kind ----
const KINDS = ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "document.writeln", "DOMParser", "parseFromString",
  "createContextualFragment", "setHTML", "setHTMLUnsafe", "parseHTMLUnsafe", "srcdoc", 'execCommand("insertHTML")'];
for (const k of KINDS) ok(!found[k], `R ${k}: 0 in shipped JS, found ${(found[k] || []).length} at ${(found[k] || []).join(" ")}`);
const other = Object.keys(found).filter((k) => !KINDS.includes(k));
ok(other.length === 0, "R bracket / string-named sinks: 0, found " + other.map((k) => `${k} at ${found[k].join(" ")}`).join("; "));
// ---- H: index.html ----
const inline = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
ok(inline.length === 0, "H1 index.html: no inline <script> body");
ok(!/\bsrcdoc\s*=|<iframe\b/i.test(html), "H2 index.html: no srcdoc= / <iframe>");

// ---- E: same DOM as v1.33, hostile values stay text ----
const V133 = { // recorded on main b37cf77 (innerHTML strings) with scripts/raw-html-equiv.mjs; v1.34 must serialize identically
  dht: "<span>21.4</span><span class=\"unit\">°C</span><span class=\"sep\">·</span><span>48</span><span class=\"unit\">%</span>",
  power: "<span>2410.5</span><span class=\"unit\">W</span><span class=\"unit\">≈ €0.395/h</span>",
  spark: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 280 32\" width=\"100%\" height=\"32\" aria-hidden=\"true\"><path d=\"M2.0,25.5 L11.2,2.0 L20.4,14.3\" fill=\"none\" stroke=\"#6ee7a8\" stroke-width=\"1\"/><circle cx=\"278.0\" cy=\"30.0\" r=\"1.5\" fill=\"#6ee7a8\"/></svg>",
  sparkLabel: "min 2398 W · max 2410.5 W · now 2398 W",
};
let r = null;
try { r = await renderHosts(ROOT); } catch (e) { ok(false, "E0 harness render crashed: " + (e && e.message)); }
if (r) {
  for (const k of ["dht", "power", "spark", "sparkLabel"]) ok(r[k] === V133[k], `E1 ${k} === v1.33 markup: got ${JSON.stringify(r[k])}`);
  ok(["dht", "power", "power-trend-svg"].every((id) => r.els[id]._log.length === 0), "E2 0 innerHTML writes into the dht / power / sparkline hosts");
}
const HOSTILE = "<img src=x onerror=alert(1)>";
let x = null;
try { x = await renderHosts(ROOT, { temperature_c: HOSTILE, humidity_pct: HOSTILE, power_w: HOSTILE }); } catch (e) { ok(false, "E3 hostile render crashed: " + (e && e.message)); }
if (x) {
  const tags = (el) => [el.tagName, ...el.children.flatMap((c) => (c.tagName ? tags(c) : []))];
  const H = "&lt;img src=x onerror=alert(1)&gt;";
  ok(x.dht === `<span>${H}</span><span class="unit">°C</span><span class="sep">·</span><span>${H}</span><span class="unit">%</span>`, "E3 hostile dht values render as literal text: got " + JSON.stringify(x.dht));
  ok(x.power.startsWith(`<span>${H}</span><span class="unit">W</span>`), "E4 hostile power_w renders as literal text: got " + JSON.stringify(x.power));
  ok(!["dht", "power"].some((id) => tags(x.els[id]).includes("IMG")) && x.els.dht._log.length === 0 && x.els.power._log.length === 0, "E5 no <img> element and no markup string reached the DOM");
}
// ---- W: wired into CI ----
const ci = fs.existsSync(path.join(ROOT, ".github/workflows/ci.yml")) ? fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8") : "";
ok(/^\s*- run: node scripts\/check-no-raw-html\.mjs\s*$/m.test(ci), "W1 ci.yml runs node scripts/check-no-raw-html.mjs");

if (fails.length) { for (const f of fails) console.log("FAIL " + f); console.log(`check-no-raw-html: ${n - fails.length}/${n}`); process.exit(1); }
console.log(`check-no-raw-html: ${n}/${n}`);
