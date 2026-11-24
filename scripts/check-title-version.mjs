#!/usr/bin/env node
/**
 * CI (v1.76): the tab title, the h1, the subtitle tail and the Tauri window
 * title equal "Magneto \u2014 v" + package.json version, and tauri.conf.json,
 * Cargo.toml and Cargo.lock carry the same version. Built-ins only. Rows T1-T11.
 * Optional --root=<absolute directory>. --base is fail-on-main: it reads the
 * five files from the pinned base commit with git show and expects the four
 * title rows (T2-T5) to fail there. TITLE_VER_BASE and TITLE_VER_NO_FETCH are
 * read only inside --base.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const selfPath = path.resolve(process.argv[1]);
const here = path.dirname(selfPath);
const MARK = "Magneto \u2014 v";
const SUB_HEAD = "Tauri \u2192 FastAPI only (desktop v";
const FILES = ["package.json", "src/index.html", "src-tauri/tauri.conf.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock"];
const BASE_BLOBS = {
  "package.json": "20d4c981c2385bedff69344ab770bea83951bf26f994fee277cd2c3f972f98ce",
  "src/index.html": "a496c9c730217efbe55c8d7c87c954314b0fa4ad1d1271e1f4fab514013f27cc",
  "src-tauri/tauri.conf.json": "622864919dba74179bb4ea42a618896023ad24855dd9afa20456a04c286fb8c8",
  "src-tauri/Cargo.toml": "fe065e7c29e6c150683392af18b2265afddf08aec03f42e85ebfc9e4124bd965",
  "src-tauri/Cargo.lock": "7bc73f2954bcc6e3beed40c63b252cdf70db052e5fd00b0086e25c02e6de1a80",
};
const NAMES = [
  ["T1", "semver"], ["T2", "html-title"], ["T3", "h1"], ["T4", "subtitle"], ["T5", "window-title"],
  ["T6", "tauri-version"], ["T7", "cargo-version"], ["T8", "lock-version"], ["T9", "no-stale-title"],
  ["T10", "self-test"], ["T11", "ci"],
];

function sha(buf) { return crypto.createHash("sha256").update(buf).digest("hex"); }

function countOf(src, needle) {
  let count = 0;
  let from = 0;
  while (from <= src.length) {
    const at = src.indexOf(needle, from);
    if (at < 0) return count;
    count += 1;
    from = at + needle.length;
  }
  return count;
}

function inner(src, re) { return [...src.matchAll(re)].map((m) => m[1].trim()); }

function predTitle(html, v) {
  const t = inner(html, /<title\b[^>]*>([\s\S]*?)<\/title>/g);
  return countOf(html, "<title") === 1 && t.length === 1 && t[0] === MARK + v;
}

function predH1(html, v) {
  const t = inner(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/g);
  return countOf(html, "<h1") === 1 && t.length === 1 && t[0] === MARK + v;
}

function predSub(html, v) {
  const t = inner(html, /<p class="sub">([\s\S]*?)<\/p>/g);
  return countOf(html, 'class="sub"') === 1 && t.length === 1 && t[0] === SUB_HEAD + v + ")";
}

function predWindow(conf, v) {
  const w = conf && conf.app && Array.isArray(conf.app.windows) ? conf.app.windows : null;
  return !!w && w.length === 1 && w[0].title === MARK + v;
}

function cargoVersion(toml) {
  const m = /(?:^|\n)\[package\]\n(?:[^\[\n][^\n]*\n)*?version = "([^"]*)"\n/.exec(toml || "");
  return m ? m[1] : null;
}

function lockVersion(lock) {
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock || "");
  return m ? m[1] : null;
}

function versionToken(after, v) {
  if (!after.startsWith(v)) return false;
  const next = after.charAt(v.length);
  return next === "" || !/[0-9.]/.test(next);
}

function predStale(html, confRaw, v) {
  for (const src of [html, confRaw]) {
    let from = 0;
    while (from <= src.length) {
      const at = src.indexOf(MARK, from);
      if (at < 0) break;
      if (!versionToken(src.slice(at + MARK.length), v)) return false;
      from = at + MARK.length;
    }
  }
  return !/desktop v1\.[0-9]/.test(html);
}

function predSelf(v) {
  const good = "<title>" + MARK + v + "</title>\n<h1>" + MARK + v + "</h1>\n<p class=\"sub\">" + SUB_HEAD + v + ")</p>";
  const conf = { app: { windows: [{ title: MARK + v }] } };
  if (!predTitle(good, v) || !predH1(good, v) || !predSub(good, v) || !predWindow(conf, v) || !predStale(good, "", v)) return false;
  if (predTitle(good.replace("<title>" + MARK + v, "<title>" + MARK + "1.73"), v)) return false;
  if (predH1(good.replace("<h1>" + MARK + v, "<h1>" + MARK + "1.73"), v)) return false;
  if (predSub(good.replace(SUB_HEAD + v, SUB_HEAD + "1.73"), v)) return false;
  if (predWindow({ app: { windows: [{ title: MARK + "1.73" }] } }, v)) return false;
  if (predStale(good + "\nweb v1.51 \u00b7 desktop v1.73)", "", v)) return false;
  if (cargoVersion('[package]\nname = "x"\nversion = "' + v + '"\n') !== v) return false;
  if (lockVersion('x\n[[package]]\nname = "magneto-desktop"\nversion = "' + v + '"\n') !== v) return false;
  return true;
}

function rows(f, ci) {
  let pkg = null, conf = null;
  try { pkg = JSON.parse(f["package.json"]); } catch { pkg = null; }
  try { conf = JSON.parse(f["src-tauri/tauri.conf.json"]); } catch { conf = null; }
  const v = pkg && typeof pkg.version === "string" ? pkg.version : null;
  const sem = v !== null && /^\d+\.\d+\.\d+$/.test(v);
  const html = f["src/index.html"];
  const confRaw = f["src-tauri/tauri.conf.json"];
  return [
    sem,
    sem && html !== null && predTitle(html, v),
    sem && html !== null && predH1(html, v),
    sem && html !== null && predSub(html, v),
    sem && conf !== null && predWindow(conf, v),
    sem && conf !== null && conf.version === v,
    sem && cargoVersion(f["src-tauri/Cargo.toml"]) === v,
    sem && lockVersion(f["src-tauri/Cargo.lock"]) === v,
    sem && html !== null && confRaw !== null && predStale(html, confRaw, v),
    sem && predSelf(v),
    ci === null ? null : ci !== "" && countOf(ci, "node scripts/check-title-version.mjs\n") === 1 && countOf(ci, "node scripts/check-title-version.mjs --base\n") === 1,
  ];
}

function readRoot(root, rel) {
  try { return fs.readFileSync(path.join(root, rel), "utf8"); } catch { return null; }
}

function runDefault() {
  let root = path.resolve(here, "..");
  for (const arg of process.argv.slice(2)) {
    if (!arg.startsWith("--root=")) continue;
    const value = arg.slice("--root=".length);
    if (!path.isAbsolute(value)) { root = null; break; }
    root = value;
  }
  const f = {};
  for (const rel of FILES) f[rel] = root === null ? null : readRoot(root, rel);
  const ci = root === null ? "" : (readRoot(root, ".github/workflows/ci.yml") || "");
  const r = rows(f, ci);
  let passed = 0;
  r.forEach((ok, i) => { console.log(NAMES[i][0] + " " + NAMES[i][1] + " " + (ok ? "PASS" : "FAIL")); if (ok) passed++; });
  console.log("check-title-version: " + passed + "/11 PASS");
  process.exit(passed === 11 ? 0 : 1);
}

function git(args) {
  return spawnSync("git", ["-c", "core.autocrlf=false", "-c", "core.eol=lf", "-c", "core.fsmonitor=false", "--no-optional-locks", "-C", path.resolve(here, ".."), ...args], { shell: false, encoding: "buffer" });
}

function baseStop(msg) {
  console.log("BASE-LOAD STOP " + msg);
  process.exit(1);
}

function runBase() {
  const base = process.env.TITLE_VER_BASE;
  const noFetch = process.env.TITLE_VER_NO_FETCH;
  if (!/^[0-9a-f]{40}$/.test(String(base || ""))) baseStop("TITLE_VER_BASE is not 40 lowercase hex");
  const base8 = base.slice(0, 8);
  let cat = git(["cat-file", "-e", base + "^{commit}"]);
  if (!cat || cat.status !== 0) {
    if (noFetch === "1") baseStop("base " + base8 + " absent and TITLE_VER_NO_FETCH=1 (no fetch)");
    const fetched = git(["fetch", "--depth=1", "--no-tags", "origin", base]);
    const code = fetched && fetched.status != null ? fetched.status : 127;
    if (!fetched || fetched.status !== 0) baseStop("git fetch " + base8 + " exit " + code);
    cat = git(["cat-file", "-e", base + "^{commit}"]);
    if (!cat || cat.status !== 0) baseStop("base " + base8 + " absent after fetch");
  }
  const f = {};
  for (const rel of FILES) {
    const shown = git(["show", base + ":" + rel]);
    const code = shown && shown.status != null ? shown.status : 127;
    if (!shown || shown.status !== 0) baseStop("git show " + base8 + ":" + rel + " exit " + code);
    const buf = shown.stdout || Buffer.alloc(0);
    if (sha(buf) !== BASE_BLOBS[rel]) baseStop(rel + " sha256 " + sha(buf).slice(0, 8) + " != pinned " + BASE_BLOBS[rel].slice(0, 8));
    f[rel] = buf.toString("utf8");
  }
  console.log("BASE-PIN OK 5 files at " + base8 + " (index.html " + BASE_BLOBS["src/index.html"].slice(0, 8) + ", tauri.conf.json " + BASE_BLOBS["src-tauri/tauri.conf.json"].slice(0, 8) + ")");
  const r = rows(f, null);
  if (!(r[0] && r[5] && r[6] && r[7] && r[9])) baseStop("S0 base sanity failed (T1 T6 T7 T8 T10 must pass on the base)");
  console.log("BASE-SANITY PASS T1 T6 T7 T8 T10 (one version 0.16.0 in package.json, tauri.conf.json, Cargo.toml, Cargo.lock)");
  let k = 0;
  for (let i = 1; i <= 4; i++) {
    if (r[i]) console.log(NAMES[i][0] + " PASS");
    else { console.log(NAMES[i][0] + " FAIL stale " + NAMES[i][1]); k++; }
  }
  if (k === 4) {
    console.log("BASE-FAIL OK 4/4 title rows fail on " + base8 + " (stale v1.73 labels)");
    process.exit(0);
  }
  baseStop("only " + k + "/4 title rows fail on " + base8 + " (vacuous or wrong base)");
}

if (process.argv.includes("--base")) runBase();
else runDefault();
