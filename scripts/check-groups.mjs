#!/usr/bin/env node
/**
 * CI: group open/close matches web edge-triggered behaviour (v0.77).
 * Runs the REAL setGroupOpen / forceOpenGroup from src/main.js in a DOM mock.
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root =
  process.env.MAGNETO_DESKTOP_ROOT || path.join(__dirname, "..");
const srcPath = path.join(root, "src", "main.js");
if (!fs.existsSync(srcPath)) {
  console.error("FAIL: cannot find src/main.js");
  process.exit(1);
}
const src = fs.readFileSync(srcPath, "utf8");
let n = 0;
function assert(cond, msg) {
  n++;
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

// No paper / shot test hooks in committed src/
const hookNames = [
  "__paperMystClear",
  "__paperTitle",
  "__paperBadge",
  "PAPER ONLY",
  "PAPER F6",
  "PAPER F7",
];
for (const name of hookNames) {
  assert(!src.includes(name), `no test hook in src/main.js: ${name}`);
}
// Also scan other src files for the same names
for (const ent of fs.readdirSync(path.join(root, "src"))) {
  const fp = path.join(root, "src", ent);
  if (!fs.statSync(fp).isFile()) continue;
  if (fp === srcPath) continue;
  const body = fs.readFileSync(fp, "utf8");
  for (const name of hookNames) {
    assert(!body.includes(name), `no test hook in src/${ent}: ${name}`);
  }
}
// F6–F9 paper key hooks must not appear as dedicated handlers
assert(
  !/e\.key\s*===\s*["']F[6-9]["']/.test(src),
  "no F6–F9 paper key hooks in src/main.js",
);

const start = src.indexOf("// v0.63: strip click can pin");
const end = src.indexOf("function updateGroupCollapse()");
assert(start >= 0 && end > start, "helper block found");
const block = src.slice(start, end);

function makeDom(names) {
  const groups = new Map();
  for (const name of names) {
    const sum = { textContent: "", className: "" };
    const g = {
      open: false,
      querySelector(sel) {
        return sel === ".mg-sum" ? sum : null;
      },
      getAttribute(a) {
        return a === "aria-label" ? name : null;
      },
      scrollIntoView() {},
      addEventListener(type, fn) {
        if (type === "toggle") this._onToggle = fn;
      },
      _emitToggle() {
        if (this._onToggle) this._onToggle();
      },
    };
    groups.set(name, g);
  }
  return {
    groups,
    querySelector(sel) {
      const m = /aria-label="([^"]+)"/.exec(sel);
      return m ? groups.get(m[1]) || null : null;
    },
    querySelectorAll(sel) {
      return sel === "details.mg-group" ? [...groups.values()] : [];
    },
    getElementById() {
      return null;
    },
  };
}

const document = makeDom(["Mystique", "Health"]);
const ctx = { document, console, Set, Map, window: { addEventListener() {} } };
vm.createContext(ctx);
vm.runInContext(
  block +
    "\n;this._e = { setGroupOpen, forceOpenGroup, pinnedOpen, wireStripClicks, lastDesired };",
  ctx,
);
const { setGroupOpen, forceOpenGroup, pinnedOpen, wireStripClicks, lastDesired } =
  ctx._e;
wireStripClicks();
const myst = document.groups.get("Mystique");

const softFails = [];
function soft(cond, msg) {
  n++;
  if (!cond) softFails.push(msg);
}

// Seed clear → closed
setGroupOpen("Mystique", true, "5 ok · fresh", "plain");
assert(myst.open === false, "seed clear → closed");

// (a) clear: user opens; subsequent polls must leave it open (web: prop unchanged)
myst.open = true;
setGroupOpen("Mystique", true, "5 ok · fresh", "plain");
setGroupOpen("Mystique", true, "5 ok · fresh", "plain");
soft(myst.open === true, "(a) clear + user open survives polls");

// (d) clear→non-clear force-opens — start from clear/closed
myst.open = false;
if (lastDesired) lastDesired.set("Mystique", false);
pinnedOpen.delete("Mystique");
setGroupOpen("Mystique", true, "5 ok · fresh", "plain");
myst.open = false;
setGroupOpen("Mystique", false, "0 ok · 5 waiting", "grey");
soft(myst.open === true, "(d) clear→non-clear force-opens");

// (c) non-clear: user closes; polls must leave it closed (web: prop stays true, no DOM write)
myst.open = false;
myst._emitToggle();
pinnedOpen.delete("Mystique");
setGroupOpen("Mystique", false, "0 ok · 5 waiting", "grey");
setGroupOpen("Mystique", false, "0 ok · 5 waiting", "grey");
soft(myst.open === false, "(c) non-clear + user close survives polls");

// (e) strip / forceOpen still opens
forceOpenGroup("Mystique");
soft(
  myst.open === true && pinnedOpen.has("Mystique"),
  "(e) forceOpenGroup opens+pins",
);

if (softFails.length) {
  for (const m of softFails) console.error("FAIL:", m);
  process.exit(1);
}

// Structural: edge-trigger machinery (documents the React-diff mirror)
assert(src.includes("lastDesired"), "lastDesired map present");
assert(
  /lastDesired\.get\(name\)\s*!==\s*desired/.test(src),
  "writes g.open only when desired changes",
);
assert(
  /forceOpenGroup[\s\S]*?lastDesired\.set\(\s*name\s*,\s*true\s*\)/.test(src),
  "forceOpenGroup syncs lastDesired",
);

console.log(`check-groups: ok (${n} asserts) [root=${root}]`);
