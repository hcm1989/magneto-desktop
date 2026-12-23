#!/usr/bin/env node
/**
 * CI (v1.109): desktop daily energy cost EUR card, a port of magneto-web v1.108
 * (lib/daily-cost.mjs at 35df328c) with the desktop deltas in the v1.109 paper.
 * Rows DDC1-DDC18. Plain and TZ=America/Los_Angeles end "17/17 PASS, DDC16 SKIP".
 * --post-build ends "18/18 PASS". --only=DDCn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs DDC10, DDC11, DDC12 only.
 * Built-ins only. Loopback only. No token is printed.
 * Fixtures are verbatim bodies of build_daily + build_daily_cost at magneto-api b580e6e8.
 * N-1 verified lines on 8d147442: src/index.html is 945 lines; #energy-daily closes
 * with </section> at :697; <script src="energy-daily.js"> / leaves-age.js at :933 / :934;
 * src/main.js is 2334 lines; WindowCostSlot is lib.rs:3252; api energy_daily_cost.py is 115 lines.
 * N-2: DDC6 pins fmtRateDot (Q4) so M6 is unambiguous.
 * N-3: daily_cost_pick mirrors energy_daily_pick (lib.rs:3381-3412): seal keys and source,
 * pass schema_version through so JS normalizeDailyCost emits E_SCHEMA.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const FAIL_ON_MAIN = ARGV.includes("--fail-on-main");
const FAIL_ON_MAIN_ROWS = ["DDC10", "DDC11", "DDC12"];
const DUMMY = "dummy-v1109-not-a-token";
const RUST_TOKEN = "t-daily-cost";
const API = "b580e6e8";
const WEB = "35df328c";
const ROWS = ["DDC1", "DDC2", "DDC3", "DDC4", "DDC5", "DDC6", "DDC7", "DDC8", "DDC9", "DDC10", "DDC11", "DDC12", "DDC13", "DDC14", "DDC15", "DDC16", "DDC17", "DDC18"];
const FIXTURES = ["ok-31d", "ok-7d", "days-1-today-pending", "partial-late", "unknown-missing", "unknown-decreased", "dst-spring-23h", "dst-fall-25h", "young-399d", "zero-kwh"];
const BODY_KEYS = ["schema_version", "source", "tz", "as_of", "as_of_t", "today", "days_requested", "prices", "snapshots", "days", "totals"];
const PRICE_KEYS = ["energy_eur_per_kwh", "power_eur_per_day", "source", "vat_included", "rounding"];
const STORE_KEYS = ["count", "first_day", "last_day", "retention_days"];
const ROW_KEYS = ["day", "status", "reason", "late", "wh", "kwh", "energy_eur", "power_eur", "total_eur"];
const TOTAL_KEYS = ["days_ok", "days_partial", "days_pending", "days_unknown", "days_priced", "days_unpriced", "kwh", "energy_eur", "power_eur", "total_eur"];
const SOURCE = "magneto-api Lisbon-midnight energy_wh snapshots";
const EM = "\u2014";
const NBSP = "\u00a0";
const EUR0 = "0,00" + NBSP + "\u20ac";
const RFC1918 = /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})\b/;
const FROZEN = {
  ".env.example": "54ed5c6c970a066cb8a8364291bac6544454291e956c7d6f153657b2e4e02c65",
  ".gitignore": "73db85c0a07cc4a61b542b1020c4a99941c3443d93ed2da79e632a4b93d4e546",
  "docs/v1100-prove-steps.md": "dcce45995862ec09bb733dd01743382412de1a6b832a0eb42cfac6e8a26f9f56",
  "docs/v1103-prove-steps.md": "66c963a4676cdf6cad2676593b674b9318d98187e932f0eec5822ff39fd8ce61",
  "docs/v1106-prove-steps.md": "9b232233c78d0474d6a1eac745ef0bd3194617343ad338e8dab451d67153206b",
  "docs/v197-prove-steps.md": "69fe7265b13b91c8d6521035ff0dd42553512a5b8b41c430ad2904b4d2be1ac6",
  "rust-toolchain.toml": "9cbde07377abdce69bc9580adb0315d52e2a09d6494a2005550a7e6733d9688b",
  "scripts/check-eurh.mjs": "6e72ad21583ee78939f9bd408d5427946964795ae3043cb35a2c399690f7a2f6",
  "scripts/check-friendly-errors.mjs": "3deca4427848fb689daeb2817cfcdd9a318452833cb40d9392855a3ca8a0be37",
  "scripts/check-groups.mjs": "fa174c97a5026cbf5e81635eb80459c682f63b67b79142e431582a9660f066d1",
  "scripts/check-state-persist.mjs": "5ae407d9102eb6212c2e4bd2c603d27ffeeb6189c9d77dfa6e1ca8a73e9c6ea1",
  "scripts/check-title-version.mjs": "219d1c06d4710dcabb4a896579bce55d51655ee348f31b73242bf7735c9b9f9d",
  "scripts/fake-magneto-api-v1100.mjs": "854fa4f79011c90464a9fa2061e9d55e7431b9100d1f5e88042ca4cd4d439f10",
  "scripts/fake-magneto-api-v1103.mjs": "36ad984e0777e5ba56d88bb8dd58d26cb471162f5272c4d75c721cb18fd6507c",
  "scripts/fake-magneto-api-v1106.mjs": "31175f3d3f95ab06c09fdc7fc8d0457ac074af8e1a671b1b1e9955b61fe632d8",
  "scripts/main-harness.mjs": "1ba0e32ba569c254a41c67a4b05343d6dee3a57ddc7b89c991a6a40874753ff1",
  "scripts/raw-html-equiv.mjs": "1d1e6219d593f293540b871d49add7c2cb9506c473523c4270570fa369561dca",
  "src-tauri/build.rs": "487059eaf8a947b80f20a9aacac038a5047b2ad69d2401b827376c67d6fe847f",
  "src-tauri/capabilities/default.json": "c1ba4ac93812a93ff9880baa2eadb805b15d42d284a46b6435b8c62d55028141",
  "src-tauri/src/main.rs": "c656d0e567650470f34e099a9fe9b1a2d176d65fc5979b3f026af2dcf821ad2e",
  "src/billcard.js": "c980aa769953392dd116e748b258ec95dd28fcd45f631b9cb312ab83dbf2181d",
  "src/bus.js": "3dcf3f892745e506769efd93c352b27ed857e21d5023099ee2ea1c6146e618c2",
  "src/continuity.js": "5a057be5a72bae1be95a7b72f92f55d740f01a0ee93eeb5156ba7d51217a7e5f",
  "src/days.js": "abe7b77d94ce9a0bcdd9b44f60cfb8ad200d54d8ef0bdeae08df52a0990d5e02",
  "src/dht-stats.js": "9f2a8f0377853b97744f46ef89d8093d343fcb621ecbfd38b3d615cd36c91394",
  "src/energy-cost.js": "56b75801f72c960f666efb9a66bd2ad203c6ee7c469b875fc28d04e7f2e3e796",
  "src/energy-daily.js": "1e6acb4b589dc38be9a730125d2f85852d9c9d8b02981f1c14497222a1ad0e06",
  "src/energy-months.js": "6bba47a180163bad184e0eb70b52ce887a5faf7471c22cc45eaf499143c4a9e7",
  "src/energy-weeks.js": "554e11073148ba71349a0340b8179672073fbaf87e6bdc83ef21e83a6bb1c46a",
  "src/energy-window.js": "e4aaa83db838e51630037d3ae5fee0bf9f71696f0158bbccdb9bcf9a8ab0138c",
  "src/errtext.js": "6118f15b93f767c36bab89a6928eb3aa06d2aebbcadb6e957d05df02a32c7d62",
  "src/eurh.js": "8635f5c6b8dcb90ef93667bf75f4b8503bb42ddafb83cf665e435c12b42eaa65",
  "src/hours.js": "2c9baa2be974fca049bb3d591fc4e69ae2dc76d867cebbd7606df2dce5ef17a9",
  "src/ingest.js": "c9e207c21e3ff83e47ffceed98a94b6cc5ec0f749ea996a68e0fc4611e9fdb02",
  "src/inputs.js": "441d486501f2d4aaa44e6fa3fa7b2cb16a2cfce1ebab1aea03dcd7b2071b0bc9",
  "src/integrity-card.js": "eece2353962592c5c178fefc0b24858b8b0385b5ee45c714e854bfabc6aaad85",
  "src/leaves-age.js": "c0f2e5ea4046bca856fdea40c5e69ca86b11e38fc542c8d0e2ce2d08194d6a4a",
  "src/link-health.js": "820b8cb5ad42c57b4334e5de6c578be5ec3ec4029fb437e0cc69eafdf8c647e7",
  "src/loadshed-summary.js": "847353d72d85605967d2eee181e8a55de41e285bf7c272f3647ca1d3287d4034",
  "src/loadshed.js": "c21e2817777f19d78733144bc60b37e9a73d197b491eb49b5c6abbf2d9da58bb",
  "src/midnights.js": "b7367abc776073f5830e8cd609a4d5241f9229e3a5c9649aa106f2e5794900d9",
  "src/months-cost.js": "feba188dd66f8dd43001335a7ab4ab26a66b4b6a6f41d462a74c3cb8b9527224",
  "src/nearlimit.js": "f699c6240a6a33bb07d1b5b867fd29842e0621a9e7ee5f3eb942df8b66e71f29",
  "src/offline.js": "bd5699082805041e9e84c36c07516db3addd0d81903e71491db9a60b9dc3bfe6",
  "src/peak.js": "d464499ca088f4c35c856a2e35bee1c943d54fbc710e1be6731fa9926e124c4b",
  "src/power-stats.js": "32d3b0e2b5daed36389f23384dd3a94adab46e2e190059e0e848bcf8a707ea57",
  "src/relays.js": "6d3c8862d047b8e22fc600fa8791828c7470224b76d2c3acb7bcdcb463d968e9",
  "src/state-persist.js": "e98284ff864f4cdcf6cfbcea1aa4d399b8ffe626ddfba170b552be00d6b1ff28",
  "src/weeks-cost.js": "55d1c5d752f55f066b5d4860944994d5e219f10edd71a143f346a9921f59923e",
  "src/window-cost.js": "930e79e9aac9e094510ecc5545bd691341203ef8410496c91ea7a021220d7412",
};
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const J = (v) => JSON.stringify(v);
const clone = (v) => JSON.parse(J(v));
const want = (got, exp, what) => { if (J(got) !== J(exp)) throw new Error(what + ": got " + J(got) + " want " + J(exp)); };
const ok = (c, what) => { if (!c) throw new Error(what || "assertion"); };

function tree(root) {
  const rd = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " absent");
    return fs.readFileSync(p, "utf8");
  };
  const fix = (n) => JSON.parse(rd("scripts/fixtures/daily-cost-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
  return { root, rd, fix };
}

function match(n, sel) {
  if (sel.startsWith("#")) return n.attrs && n.attrs.id === sel.slice(1) || n.id === sel.slice(1);
  if (sel.startsWith(".")) return (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ");
  if (sel.startsWith("[")) {
    const key = sel.slice(1, -1);
    return n.getAttribute(key) != null;
  }
  return n.tag === sel;
}
function el(tag) {
  const node = {
    tag, id: "", children: [], attrs: {}, style: {}, className: "", textContent: "", parent: null, hidden: false, open: false,
    ownerDocument: null, value: "", disabled: false,
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    replaceChildren(...nodes) {
      this.children = nodes;
      for (const c of nodes) c.parent = this;
    },
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        if (n !== node && match(n, sel)) out.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(node);
      return out;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(node, "innerHTML", { set() { throw new Error("innerHTML"); }, get() { return ""; } });
  return node;
}

const models = new Map();
function modelFromSrc(src, filename) {
  const c = {
    console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, TypeError, RangeError, Promise, Map,
    setTimeout, clearTimeout, performance: { now: () => 0 }, globalThis: null,
  };
  c.globalThis = c;
  c.window = c;
  c.document = {
    hidden: false, readyState: "complete", activeElement: null,
    createElement: (tag) => { const n = el(tag); n.ownerDocument = c.document; return n; },
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  c.navigator = { onLine: true };
  c.addEventListener = () => {};
  c.removeEventListener = () => {};
  vm.createContext(c);
  vm.runInContext(src, c, { filename: filename || "daily-cost.js" });
  if (!c.DailyCost) throw new Error("window.DailyCost absent");
  return c.DailyCost;
}
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const loaded = modelFromSrc(T.rd("src/daily-cost.js"), "daily-cost.js");
  models.set(T.root, loaded);
  return loaded;
}

function alphaKeys(v) {
  if (Array.isArray(v)) return v.map(alphaKeys);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = alphaKeys(v[k]);
    return out;
  }
  return v;
}

function ipcRoundtrip(m, T) {
  for (const n of FIXTURES) {
    const raw = T.fix(n);
    const ipc = alphaKeys(clone(raw));
    ok(Object.keys(ipc.totals).join(",") !== TOTAL_KEYS.join(","), n + " IPC alpha reorders totals keys");
    ok(Object.keys(ipc).join(",") !== BODY_KEYS.join(","), n + " IPC alpha reorders body keys");
    const rawN = m.normalizeDailyCost(raw, raw.days_requested);
    const ipcN = m.normalizeDailyCost(ipc, ipc.days_requested);
    ok(rawN.ok === true, n + " raw accepted: " + (rawN.error || ""));
    ok(ipcN.ok === true, n + " IPC alpha accepted: " + (ipcN.error || ""));
    want(ipcN, rawN, n + " normalize identical after IPC alpha keys");
    const rawShow = show(m, raw);
    const ipcShow = show(m, ipc);
    want(ipcShow.state, rawShow.state, n + " state identical after IPC alpha keys");
    want(ipcShow.card, rawShow.card, n + " card identical after IPC alpha keys");
    want(visible(ipcShow.card), visible(rawShow.card), n + " render identical after IPC alpha keys");
  }
}

function restoreKeysInOrder(src) {
  const helper = [
    "  function keysInOrder(v, keys) {",
    "    if (!exactKeys(v, keys)) return false;",
    "    var got = Object.keys(v);",
    "    for (var i = 0; i < keys.length; i++) if (got[i] !== keys[i]) return false;",
    "    return true;",
    "  }",
    "",
  ].join("\n");
  let mut = src;
  if (!mut.includes("function keysInOrder")) {
    mut = mut.replace("  function exactKeys(v, keys) {", helper + "  function exactKeys(v, keys) {");
  }
  mut = mut.replace(
    "if (!exactKeys(tot, TOTAL_KEYS)) return bad();",
    "if (!keysInOrder(tot, TOTAL_KEYS)) return bad();",
  );
  return mut;
}

function show(m, body) {
  let s = m.stepDailyCost(m.createDailyCostState(), { type: "loading", days: body.days_requested });
  s = m.stepDailyCost(s, { type: "result", input: { ok: true, body }, days: body.days_requested, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  return { state: s, card: m.buildDailyCostCard(s) };
}
function visible(card) {
  const bits = [card.title, card.message, card.heading, card.counts, card.value, card.split, card.rates, card.note, card.stale, card.footer, card.lastGood, card.caption, card.aria];
  for (const p of card.presets || []) bits.push(p.text);
  for (const row of card.preview || []) bits.push(row.text);
  for (const row of card.table || []) bits.push(row.text);
  for (const line of card.audit || []) bits.push(line);
  return bits.filter((x) => typeof x === "string").join("\n");
}
function countIn(buf, needle) {
  let n = 0;
  for (const enc of ["latin1", "utf16le"]) {
    const nb = Buffer.from(needle, enc);
    let i = 0;
    while ((i = buf.indexOf(nb, i)) >= 0) { n += 1; i += nb.length; }
  }
  return n;
}

function rowDDC1(T) {
  const m = model(T);
  want(m.TITLE, "Daily energy cost (EUR) \u00b7 read-only", "title");
  want(m.DAYS_DEFAULT, 31, "default days");
  want(J(m.DAILY_PRESETS), "[7,31,90,399]", "presets");
  ok(m.E_OLD_API.includes("0.127.0"), "old-API text names 0.127.0");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(Object.keys(b).join(","), BODY_KEYS.join(","), n + " 11 ordered keys");
    want(Object.keys(b.prices).join(","), PRICE_KEYS.join(","), n + " prices 5 keys");
    want(Object.keys(b.snapshots).join(","), STORE_KEYS.join(","), n + " snapshots 4 keys");
    want(Object.keys(b.totals).join(","), TOTAL_KEYS.join(","), n + " totals 10 keys");
    want(Object.keys(b.days[0]).join(","), ROW_KEYS.join(","), n + " row 9 keys");
    const r = m.normalizeDailyCost(b, b.days_requested);
    ok(r.ok === true, n + " accepted: " + (r.error || ""));
    want(r.view.days.map((row) => row.day), b.days.map((row) => row.day), n + " oldest-first preserved");
    want(b.days[b.days.length - 1].status, "pending", n + " today pending");
  }
  ipcRoundtrip(m, T);
  const src = T.rd("src/daily-cost.js");
  ok(src.includes("if (!exactKeys(tot, TOTAL_KEYS)) return bad();"), "totals uses exactKeys");
  ok(!src.includes("keysInOrder"), "keysInOrder absent");
  const mutantSrc = restoreKeysInOrder(src);
  ok(mutantSrc.includes("if (!keysInOrder(tot, TOTAL_KEYS)) return bad();"), "mutant restored keysInOrder on totals");
  const mutant = modelFromSrc(mutantSrc, "daily-cost-keysInOrder-mutant.js");
  ok(mutant.normalizeDailyCost(T.fix("ok-31d"), 31).ok === true, "mutant still accepts ordered fixture");
  let killed = false;
  try {
    ipcRoundtrip(mutant, T);
  } catch (e) {
    killed = true;
  }
  ok(killed, "keysInOrder mutant killed by recursive alphabetical-key roundtrip");
}

function rowDDC2(T) {
  const m = model(T);
  const seven = T.fix("ok-7d");
  want(seven.days[seven.days.length - 2].status, "pending", "ok-7d yesterday pending");
  const pending = T.fix("days-1-today-pending");
  want(pending.days[0].late, true, "today pending may be late");
  want(pending.totals.days_priced, 0, "days-1 priced 0");
  const zero = T.fix("zero-kwh");
  const zrow = zero.days.find((r) => r.wh === 0);
  ok(zrow && zrow.status === "ok" && zrow.energy_eur === 0 && zrow.power_eur > 0, "zero-kwh measured zero priced");
  want(T.fix("young-399d").days.length, 399, "young 399 rows");
  ok(m.normalizeDailyCost(T.fix("dst-spring-23h"), 3).ok, "dst spring");
  ok(m.normalizeDailyCost(T.fix("dst-fall-25h"), 3).ok, "dst fall");
  ok(typeof T.fix("ok-31d").totals.kwh === "number", "ok-31d totals.kwh number");
  ok(Number.isInteger(T.fix("ok-31d").totals.kwh) || typeof T.fix("ok-31d").totals.kwh === "number", "int or float kwh");
}

function rowDDC3(T) {
  const m = model(T);
  const reject = (name, mut, days) => {
    const b = clone(T.fix("ok-31d"));
    mut(b);
    const r = m.normalizeDailyCost(b, days == null ? 31 : days);
    ok(r.ok === false, "forgery accepted: " + name);
    return r;
  };
  const schema = reject("schema 2", (b) => { b.schema_version = 2; });
  want(schema.error, m.E_SCHEMA, "schema 2 is E_SCHEMA not E_BAD");
  ok(schema.error !== m.E_BAD, "schema 2 not mapped to E_BAD");
  reject("vat true", (b) => { b.prices.vat_included = true; });
  reject("tz", (b) => { b.tz = "UTC"; });
  reject("source empty", (b) => { b.source = ""; });
  reject("source other", (b) => { b.source = "other"; });
  reject("days length", (b) => { b.days = b.days.slice(1); });
  ok(T.rd("src/daily-cost.js").includes("raw.days.length !== raw.days_requested"), "length check present");
  reject("reversed days", (b) => { b.days = b.days.slice().reverse(); b.days[b.days.length - 1].status = "pending"; b.days[b.days.length - 1].wh = null; b.days[b.days.length - 1].kwh = null; b.days[b.days.length - 1].energy_eur = null; b.days[b.days.length - 1].power_eur = null; b.days[b.days.length - 1].total_eur = null; b.days[b.days.length - 1].reason = null; });
  reject("ok late true", (b) => { b.days[0].late = true; });
  reject("pending eur", (b) => { b.days[30].energy_eur = 0; });
  reject("ok null eur", (b) => { b.days[0].energy_eur = null; });
  reject("row additivity", (b) => {
    const row = b.days[0];
    row.total_eur = Math.round((row.energy_eur + row.power_eur + 0.01) * 100) / 100;
    b.totals.total_eur = Math.round((b.totals.total_eur + 0.01) * 100) / 100;
  });
  reject("totals additivity", (b) => { b.totals.total_eur = 1.23; });
  ok(T.rd("src/daily-cost.js").includes("if (energyC + powerC !== totalC) return null;"), "dedicated row cent-additivity");
  ok(T.rd("src/daily-cost.js").includes("if (energyC !== sumEnergyC || powerC !== sumPowerC || totalC !== sumTotalC) return bad();"), "dedicated totals cent-additivity");
  ok(T.rd("src/daily-cost.js").includes("if (totalC !== energyC + powerC) return bad();"), "dedicated totals energy+power additivity");
  reject("kwh tenth mismatch", (b) => { b.totals.kwh = 1; });
  const missTot = reject("totals missing key", (b) => { delete b.totals.days_ok; });
  want(missTot.error, m.E_BAD, "totals missing key is E_BAD");
  const extraTot = reject("totals extra key", (b) => { b.totals.extra = 1; });
  want(extraTot.error, m.E_BAD, "totals extra key is E_BAD");
  const reordered = clone(T.fix("ok-31d"));
  reordered.totals = alphaKeys(reordered.totals);
  ok(Object.keys(reordered.totals).join(",") !== TOTAL_KEYS.join(","), "reordered totals keys");
  ok(m.normalizeDailyCost(reordered, 31).ok === true, "reordered totals keys accepted");
  const intK = clone(T.fix("ok-31d"));
  ok(Number.isInteger(intK.totals.kwh), "fixture totals.kwh is integer");
  ok(m.normalizeDailyCost(intK, 31).ok, "integer totals.kwh accepted");
  const miss = clone(T.fix("unknown-missing"));
  miss.days[0].energy_eur = 0;
  ok(m.normalizeDailyCost(miss, miss.days_requested).ok === false, "unknown non-null EUR");
  const part = clone(T.fix("partial-late"));
  part.days.find((r) => r.status === "partial").late = false;
  ok(m.normalizeDailyCost(part, part.days_requested).ok === false, "partial late false");
}

function rowDDC4(T) {
  const m = model(T);
  want(m.fmtEur(null), EM, "fmtEur null");
  ok(m.fmtEur(null) !== EUR0, "null never 0,00 euro");
  want(m.fmtEur(0), EUR0, "measured zero euro");
  want(m.fmtEurCents(3842), "38,42" + NBSP + "\u20ac", "pt-PT 38,42");
  want(m.fmtEur(0.28), "0,28" + NBSP + "\u20ac", "pt-PT 0,28");
  ok(!m.fmtEur(38.42).includes("."), "no dot decimal");
  ok(m.fmtEur(38.42).includes(NBSP + "\u20ac"), "NBSP before euro");
  const z = show(m, T.fix("zero-kwh")).card;
  const zrow = (z.table || []).find((r) => r.text.includes("0.0 kWh"));
  ok(zrow && zrow.text.includes(EUR0), "zero-kwh row renders 0,00 euro energy");
  ok(zrow && zrow.text.includes("0,28" + NBSP + "\u20ac"), "zero-kwh row renders daily power");
  ok(visible(z).includes(EUR0), "zero fixture renders 0,00 euro energy");
  ok(visible(z).includes("0,28" + NBSP + "\u20ac"), "zero fixture renders daily power");
  const pending = show(m, T.fix("days-1-today-pending")).card;
  ok(visible(pending).includes(EM) && pending.value === EM, "pending dash not 0,00");
  const part = show(m, T.fix("partial-late")).card;
  ok((part.preview || []).some((r) => r.partial && r.text.includes("(partial)")), "partial badge on partial");
  const latePending = show(m, T.fix("days-1-today-pending")).card;
  ok(!(latePending.preview || []).some((r) => r.text.includes("(partial)")), "pending late has no partial badge");
}

function rowDDC5(T) {
  const m = model(T);
  const vac = show(m, T.fix("days-1-today-pending")).card;
  want(vac.value, EM, "vacuous dash");
  ok(vac.note && vac.note.includes("vacuously"), "vacuous note");
  ok(vac.value !== EUR0, "vacuous never 0,00");
  const unk = show(m, T.fix("unknown-missing")).card;
  want(unk.value, EM, "unknown-missing vacuous dash");
  ok(unk.note && unk.note.includes("vacuously"), "unknown-missing vacuous note");
}

function rowDDC6(T) {
  const m = model(T);
  const src = T.rd("src/daily-cost.js");
  ok(src.includes("function fmtRateDot"), "N-2 fmtRateDot defined");
  ok(src.includes("fmtRateDot(prices.kwh)") && src.includes("fmtRateDot(prices.day)"), "N-2 tariff caption uses fmtRateDot");
  ok(!/\bfmtRate\s*\(/.test(src.replace(/fmtRateDot/g, "")), "N-2 no pt-PT fmtRate");
  const body = T.fix("ok-31d");
  const n = m.normalizeDailyCost(body, 31);
  const before = n.view.days.map((r) => r.day).join(",");
  const newest = m.newestFirst(n.view.days);
  want(n.view.days.map((r) => r.day).join(","), before, "days stay oldest-first after newestFirst");
  want(newest[0].day, body.today, "preview newest first");
  ok(src.includes("days.slice().reverse()"), "non-mutating reverse");
  ok(!/\.days\.reverse\(/.test(src), "no in-place reverse");
  const card = show(m, body).card;
  ok(card.rates && card.rates.includes("no VAT"), "no VAT in caption");
  ok(card.rates.includes(m.fmtRateDot(body.prices.energy_eur_per_kwh)), "verbatim kwh rate via fmtRateDot");
  ok(card.rates.includes(m.fmtRateDot(body.prices.power_eur_per_day)), "verbatim day rate via fmtRateDot");
  ok(card.rates.startsWith("EDP tariff (ex-VAT): "), "Q4 caption prefix");
  ok((card.preview || []).length <= 7, "preview at most 7");
  ok((card.table || []).length === body.days_requested, "full table in data-all");
  const clock = m.formatLisbonClock("2026-12-01T12:00:00+00:00");
  want(clock, "12:00 (Lisbon)", "Lisbon clock: " + clock);
  ok(card.footer && card.footer.includes("(Lisbon)"), "footer Lisbon");
}

async function rowDDC7(T) {
  const m = model(T);
  const seen = [];
  const cards = [];
  const ctrl = m.createDailyCostController({
    wallFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    fetchFn: async (days, seq) => {
      seen.push({ days, seq });
      return { ok: true, body: T.fix(days === 7 ? "ok-7d" : days === 1 ? "days-1-today-pending" : days === 399 ? "young-399d" : "ok-31d") };
    },
    onCard: (c) => cards.push(c),
  });
  await ctrl.start();
  want(seen.length, 1, "mount loads once");
  want(seen[0].days, 31, "mount 31d");
  await ctrl.select(7);
  await ctrl.select(90);
  await ctrl.select(399);
  ctrl.setCustom("14");
  await ctrl.apply();
  ctrl.setCustom("0");
  const before = seen.length;
  await ctrl.apply();
  want(seen.length, before, "custom 0 rejected");
  ok(cards[0].message === m.LOADING || cards.some((c) => c.busy), "loading state");
  const src = T.rd("src/daily-cost.js");
  ok(!/\bsetInterval\b/.test(src), "no setInterval");
}

async function rowDDC8(T) {
  const m = model(T);
  const cases = [
    [{ ok: false, code: 404, error: m.E_OLD_API }, m.E_OLD_API],
    [{ ok: false, code: 503, error: m.E_WAIT }, m.E_WAIT],
    [{ ok: false, code: 503, error: m.E_TZ }, m.E_TZ],
    [{ ok: false, code: 401 }, m.UNAUTH],
    [{ ok: false, code: 0, kind: "token_unset" }, m.TOKEN_UNSET],
    [{ ok: false, code: 200, error: m.E_INVALID }, m.E_INVALID],
    [{ ok: false, code: 0, error: m.E_TIMEOUT }, m.E_TIMEOUT],
    [{ ok: false, code: 0, error: m.E_UNREACH }, m.E_UNREACH],
    [{ ok: false, code: 200, error: m.E_BAD }, m.E_BAD],
    [{ ok: false, code: 200, error: m.E_SCHEMA }, m.E_SCHEMA],
  ];
  const texts = new Set();
  for (const [input, text] of cases) {
    let s = m.stepDailyCost(m.createDailyCostState(), { type: "loading", days: 31 });
    s = m.stepDailyCost(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
    s = m.stepDailyCost(s, { type: "loading", days: 31 });
    s = m.stepDailyCost(s, { type: "result", input, days: 31 });
    const card = m.buildDailyCostCard(s);
    want(card.message, text, "copy " + text);
    ok(card.value == null, "rows wiped for " + text);
    texts.add(text);
  }
  ok(texts.has(m.E_OLD_API) && texts.has(m.E_WAIT) && texts.has(m.E_TZ), "404 wait tz distinct");
  ok(m.E_OLD_API !== m.E_WAIT && m.E_WAIT !== m.E_TZ && m.E_OLD_API !== m.E_TZ, "distinct error strings");
  let s = m.stepDailyCost(m.createDailyCostState(), { type: "loading", days: 31 });
  s = m.stepDailyCost(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
  s = m.stepDailyCost(s, { type: "loading", days: 31 });
  s = m.stepDailyCost(s, { type: "result", input: { ok: false, code: 401 }, days: 31 });
  want(s.everGood, false, "401 clears everGood");
  s = m.stepDailyCost(m.createDailyCostState(), { type: "loading", days: 31 });
  s = m.stepDailyCost(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
  s = m.stepDailyCost(s, { type: "loading", days: 31 });
  s = m.stepDailyCost(s, { type: "result", input: { ok: false, code: 0, kind: "token_unset" }, days: 31 });
  want(s.everGood, false, "token_unset clears everGood");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found" }).error, m.E_OLD_API, "fromInvoke 404");
  want(m.fromInvoke({ code: 503, body: null, reason: "wait" }).error, m.E_WAIT, "fromInvoke wait");
  want(m.fromInvoke({ code: 503, body: null, reason: "tz" }).error, m.E_TZ, "fromInvoke tz");
}

async function rowDDC9(T) {
  const m = model(T);
  const cards = [];
  let n = 0;
  const firstBody = T.fix("ok-31d");
  const ctrl = m.createDailyCostController({
    wallFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    fetchFn: (days) => new Promise((resolve) => {
      n += 1;
      const mine = n;
      setTimeout(() => {
        if (mine === 1) resolve({ ok: true, body: firstBody });
        else resolve({ ok: false, code: 0, error: m.E_UNREACH });
      }, mine === 1 ? 20 : 60);
    }),
    onCard: (c) => cards.push(c),
  });
  const first = ctrl.select(31);
  await ctrl.select(31);
  await first;
  ok(ctrl.gen >= 2, "same-range re-click bumps gen");
  ok(!cards.some((c) => c.stateKey === "ok"), "stale first success never painted");
  const lastSame = cards[cards.length - 1];
  ok(lastSame.stateKey === "error" && lastSame.days === 31, "same-range supersede keeps the newer result");
  const cards2 = [];
  let n2 = 0;
  const ctrl2 = m.createDailyCostController({
    wallFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    fetchFn: (days) => new Promise((resolve) => {
      n2 += 1;
      const mine = n2;
      setTimeout(() => {
        if (mine === 1) resolve({ ok: true, body: firstBody });
        else resolve({ ok: true, body: T.fix("ok-7d") });
      }, mine === 1 ? 40 : 5);
    }),
    onCard: (c) => cards2.push(c),
  });
  const first2 = ctrl2.select(31);
  await ctrl2.select(7);
  await first2;
  const last = cards2[cards2.length - 1];
  ok(last.stateKey === "ok" && last.days === 7, "newer selection wins");
}

function rowDDC10(T) {
  const html = T.rd("src/index.html");
  const daily = html.indexOf('id="energy-daily"');
  const sectionAt = html.indexOf('id="daily-cost"');
  if (daily < 0 || sectionAt < 0 || !(daily < sectionAt)) {
    throw new Error("DDC10 no data-daily-cost section after energy-daily");
  }
  const mystique = html.indexOf('aria-label="Mystique"');
  const sabre = html.indexOf('aria-label="Sabretooth"');
  ok(mystique >= 0 && sabre > sectionAt && sectionAt > mystique, "card inside Mystique");
  ok(html.includes('data-daily-cost="1"'), "data-daily-cost");
  ok(html.includes('src="daily-cost.js"'), "script tag");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const iC = scripts.indexOf("daily-cost.js");
  if (!(iC > 0 && scripts[iC - 1] === "energy-daily.js" && scripts[iC + 1] === "leaves-age.js")) {
    throw new Error("DDC10 daily-cost.js not between energy-daily.js and leaves-age.js");
  }
  const block = html.slice(sectionAt, html.indexOf("</section>", sectionAt));
  ok(!/\sstyle=/.test(block), "no inline style on the card");
  ok(html.includes(".dlc-") && html.includes("#daily-cost"), "dlc CSS");
  ok(/<details data-custom>/.test(block) && /<details data-all>/.test(block), "collapsed details");
  ok(!/<details[^>]*\bopen\b/.test(block), "details closed");
}

function rowDDC11(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.109 daily-cost wiring begin") || !main.includes("v1.109 daily-cost wiring end")) {
    throw new Error("DDC11 no v1.109 daily-cost wiring in src/main.js");
  }
  const begin = main.indexOf("v1.109 daily-cost wiring begin");
  const end = main.indexOf("v1.109 daily-cost wiring end");
  const prev = main.indexOf("v1.106 energy-daily wiring end");
  ok(prev > 0 && begin > prev, "wiring sits after the v1.106 block");
  const lines = main.split(/\n/);
  ok(lines.length > 2334, "wiring is after the 8d147442 tail at line 2334");
  const prefix = lines.slice(0, 1866).join("\n");
  const shaPrefix = sha(Buffer.from(prefix));
  want(shaPrefix, "1131296c578ff7ff2a4ff75377eff135ffbc92de31b0944e1e00b941b299af01", "MAIN_PREFIX_SHA 1-1866");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_energy_daily_cost"') && block.includes('args["days"]') && block.includes('args["seq"]'), "invoke carries days seq");
  ok((block.match(/invoke\(/g) || []).length === 1, "one invoke");
  ok(!/\bfetch\s*\(/.test(block), "wiring has no fetch");
  const tick = main.slice(0, main.indexOf("window.addEventListener(\"DOMContentLoaded\""));
  ok(!tick.includes("dailyCostCtrl") && !tick.includes("fetch_energy_daily_cost") && !tick.includes("startDailyCost"), "not on the 12 s tick");
}

function rowDDC12(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  const at = lib.indexOf("generate_handler!");
  const gh = at < 0 ? "" : lib.slice(at, lib.indexOf("]", at));
  if (!gh.includes("fetch_energy_daily_cost")) throw new Error("DDC12 fetch_energy_daily_cost not in generate_handler!");
  ok(lib.includes('DAILY_COST_PATH: &str = "/telemetry/mystique/energy/daily/cost"'), "path const");
  ok(lib.includes("struct DailyCostSlot"), "slot");
  ok(lib.includes("struct DailyCostClear"), "drop guard");
  ok(lib.includes("fn daily_cost_pick"), "pick");
  ok(lib.includes('DAILY_COST_SOURCE: &str = "magneto-api Lisbon-midnight energy_wh snapshots"'), "exact source");
  const pickAt = lib.indexOf("fn daily_cost_pick");
  const pickEnd = lib.indexOf("fn daily_cost_days_ok", pickAt);
  const pick = pickAt >= 0 && pickEnd > pickAt ? lib.slice(pickAt, pickEnd) : "";
  const topAt = lib.indexOf("DAILY_COST_TOP_KEYS");
  const top = topAt < 0 ? "" : lib.slice(topAt, lib.indexOf("];", topAt) + 2);
  ok(top.includes("schema_version"), "N-3 pick copies schema_version");
  ok(pick.includes("weeks_copy(obj, &DAILY_COST_TOP_KEYS)"), "N-3 pick seals top keys including schema_version");
  ok(!/schema_version[^\n]*!=\s*1/.test(pick) && !/schema_version[^\n]*!==/.test(pick), "N-3 pick does not reject schema_version != 1");
  ok(lib.includes("value.set_sensitive(true)") && lib.includes("fn weeks_bearer"), "bearer is sensitive");
  ok(lib.includes("weeks_bearer(&tok)"), "perform uses weeks_bearer");
  ok(lib.includes("AbortHandle"), "abort handle");
  const dailyAt = gh.indexOf("fetch_energy_daily");
  const costAt = gh.indexOf("fetch_energy_daily_cost");
  ok(dailyAt >= 0 && costAt > dailyAt, "registered after fetch_energy_daily");
}

function rowDDC13(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const lock = T.rd("src-tauri/Cargo.lock");
  const html = T.rd("src/index.html");
  want(pkg.version, "0.21.0", "package");
  want(conf.version, "0.21.0", "tauri");
  ok(/\[package\]\nname = "magneto-desktop"\nversion = "0\.21\.0"\n/.test(cargo), "cargo");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.21.0", "lock package");
  const muda = /\n\[\[package\]\]\nname = "muda"\nversion = "([^"]*)"\n/.exec(lock);
  want(muda && muda[1], "0.20.0", "muda stays 0.20.0");
  ok(html.includes("<title>Magneto \u2014 v0.21.0</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.21.0</h1>"), "h1");
  ok(html.includes("desktop v0.21.0)"), "subtitle");
  ok(conf.app.windows.length === 1 && conf.app.windows[0].title === "Magneto \u2014 v0.21.0", "window title");
  const card = T.rd("src/daily-cost.js");
  const stripped = card.replace(/\/\*[\s\S]*?\*\//g, "");
  ok(!/eurh|EDP_/.test(stripped), "zero tariff math names");
  ok(!stripped.includes("0.1638") && !stripped.includes("0.2833"), "zero tariff rate literals");
  ok(!card.includes("innerHTML") && !card.includes("outerHTML") && !card.includes("insertAdjacentHTML"), "no raw HTML");
  ok(!/\bfetch\s*\(/.test(card), "card has no fetch");
  const rust = T.rd("src-tauri/src/lib.rs");
  const rustNew = rust.slice(rust.indexOf("DAILY_COST_PATH"));
  ok(!rustNew.includes("0.1638") && !rustNew.includes("0.2833") && !/\beurh\b/.test(rustNew) && !rustNew.includes("EDP_"), "zero tariff literals in daily-cost Rust");
}

function rowDDC14(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-daily-cost.mjs\n"), "plain step");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-daily-cost.mjs"), "LA step");
  ok(ci.includes("node scripts/check-daily-cost.mjs --post-build"), "post-build step");
  ok(ci.includes("cargo test --locked daily_cost_tests"), "cargo filter");
  ok(ci.includes("test result: ok. 201 passed; 0 failed"), "unfiltered total");
  ok(ci.includes("8d147442c302ba5686519eaf498834755233f9bd"), "fail-on-main pin");
  ok(ci.includes("check-daily-cost.mjs --fail-on-main --root="), "fail-on-main command");
}

function rowDDC15(T) {
  const dir = path.join(T.root, "scripts/fixtures/daily-cost-bodies");
  const prov = T.rd("scripts/fixtures/daily-cost-bodies/PROVENANCE.tsv");
  ok(prov.includes(API) && prov.includes("magneto-api"), "provenance names api commit");
  const lines = prov.split(/\n/).filter((l) => l && !l.startsWith("file\t"));
  ok(lines.length === 10, "10 fixture rows, got " + lines.length);
  for (const line of lines) {
    const [name, hash] = line.split("\t");
    const bytes = fs.readFileSync(path.join(dir, name));
    want(sha(bytes), hash, name);
    ok(FIXTURES.includes(name.replace(/\.json$/, "")), "known fixture " + name);
  }
  ok(T.rd("scripts/check-daily-cost.mjs").includes(WEB), "web pin recorded");
}

function rowDDC16(T) {
  if (!POST) return "skip";
  const bin = process.env.DAILY_COST_BIN
    ? path.resolve(process.env.DAILY_COST_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, "daily-cost.js") > 0 || countIn(buf, "Daily energy cost (EUR)") > 0, "embedded daily-cost.js");
  ok(countIn(buf, "/telemetry/mystique/energy/daily/cost") > 0, "embedded path");
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

function rowDDC17(T) {
  const names = Object.keys(FROZEN);
  want(names.length, 50, "50 frozen files");
  for (const rel of names) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    want(sha(buf), FROZEN[rel], rel);
  }
}

function rowDDC18(T) {
  const files = [
    "src/daily-cost.js", "scripts/check-daily-cost.mjs", "scripts/fake-magneto-api-v1109.mjs",
    "docs/v1109-prove-steps.md", "scripts/fixtures/daily-cost-bodies/PROVENANCE.tsv",
  ];
  for (const n of FIXTURES) files.push("scripts/fixtures/daily-cost-bodies/" + n + ".json");
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    ok(!buf.includes(0x0d), rel + " CR=0");
    const t = buf.toString("utf8");
    ok(!RFC1918.test(t), rel + " leak=0");
    ok(!t.includes(DUMMY) || rel.includes("fake-") || rel.includes("prove") || rel.includes("check-daily-cost"), rel + " dummy only in scripts/docs");
  }
  const card = T.rd("src/daily-cost.js");
  ok(!card.includes(DUMMY) && !card.includes(RUST_TOKEN), "card source is clean");
}

const FNS = {
  DDC1: rowDDC1, DDC2: rowDDC2, DDC3: rowDDC3, DDC4: rowDDC4, DDC5: rowDDC5, DDC6: rowDDC6, DDC7: rowDDC7, DDC8: rowDDC8,
  DDC9: rowDDC9, DDC10: rowDDC10, DDC11: rowDDC11, DDC12: rowDDC12, DDC13: rowDDC13, DDC14: rowDDC14, DDC15: rowDDC15, DDC16: rowDDC16, DDC17: rowDDC17, DDC18: rowDDC18,
};

function tally(items) {
  let pass = 0; let fail = 0; let skip = 0;
  const skipped = [];
  for (const it of items) {
    if (it.status === "skip") { skip += 1; skipped.push(it.id); }
    else if (it.status === "pass") pass += 1;
    else fail += 1;
  }
  const denom = pass + fail;
  let line = pass + "/" + denom + " PASS";
  if (skip) line += ", " + skipped.join(",") + " SKIP";
  return { pass, fail, skip, line };
}

if (FAIL_ON_MAIN && !ROOT_ARG) { console.log("FAIL-ON-MAIN STOP --fail-on-main requires --root=<absolute pre-slice tree>"); process.exit(1); }
if (ROOT_ARG && (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json")))) { console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json"); process.exit(1); }
const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
const ids = FAIL_ON_MAIN ? FAIL_ON_MAIN_ROWS : ONLY.length ? ONLY : ROWS;
console.log("node=" + process.version);
const items = [];
for (const id of ids) {
  try {
    const status = await FNS[id](tree(root));
    if (status === "skip") { console.log(id + " SKIP"); items.push({ id, status: "skip" }); }
    else { console.log(id + " PASS"); items.push({ id, status: "pass" }); }
  } catch (e) {
    const msg = ((e && e.message) ? e.message.split("\n")[0] : String(e)).split(DUMMY).join("[dummy]");
    console.log(id + " FAIL " + msg);
    items.push({ id, status: "fail" });
  }
}
const sum = tally(items);
console.log(FAIL_ON_MAIN ? "check-daily-cost --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
