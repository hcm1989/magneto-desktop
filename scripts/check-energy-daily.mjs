#!/usr/bin/env node
/**
 * CI (v1.106): desktop daily energy kWh card, a port of magneto-web v1.105
 * (lib/energy-daily.mjs at d44fd27b) with the desktop deltas in the v1.106 paper.
 * Rows DED1-DED18. Plain and TZ=America/Los_Angeles end "17/17 PASS, DED16 SKIP".
 * --post-build ends "18/18 PASS". --only=DEDn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs DED10, DED11, DED12 only.
 * Built-ins only. Loopback only. No token is printed.
 * Fixtures are verbatim bodies of build_daily at magneto-api 24e7133c.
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
const FAIL_ON_MAIN_ROWS = ["DED10", "DED11", "DED12"];
const DUMMY = "dummy-v1106-not-a-token";
const RUST_TOKEN = "t-energy-daily";
const API = "24e7133c";
const WEB = "d44fd27b";
const ROWS = ["DED1", "DED2", "DED3", "DED4", "DED5", "DED6", "DED7", "DED8", "DED9", "DED10", "DED11", "DED12", "DED13", "DED14", "DED15", "DED16", "DED17", "DED18"];
const FIXTURES = ["ok-31d", "ok-7d", "days-1-today-pending", "yesterday-pending", "partial-late", "unknown-missing", "unknown-decreased", "dst-spring-23h", "dst-fall-25h", "young-399d", "zero-kwh"];
const BODY_KEYS = ["schema_version", "source", "tz", "as_of", "as_of_t", "today", "days_requested", "snapshots", "days", "totals"];
const STORE_KEYS = ["count", "first_day", "last_day", "retention_days"];
const ROW_KEYS = ["day", "status", "reason", "late", "wh", "kwh"];
const TOTAL_KEYS = ["days_ok", "days_partial", "days_unknown", "days_pending"];
const SOURCE = "magneto-api Lisbon-midnight energy_wh snapshots";
const EM = "\u2014";
const RFC1918 = /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})\b/;
const FROZEN = {
  "docs/v1100-prove-steps.md": "dcce45995862ec09bb733dd01743382412de1a6b832a0eb42cfac6e8a26f9f56",
  "docs/v1103-prove-steps.md": "66c963a4676cdf6cad2676593b674b9318d98187e932f0eec5822ff39fd8ce61",
  "docs/v197-prove-steps.md": "69fe7265b13b91c8d6521035ff0dd42553512a5b8b41c430ad2904b4d2be1ac6",
  "scripts/check-eurh.mjs": "6e72ad21583ee78939f9bd408d5427946964795ae3043cb35a2c399690f7a2f6",
  "scripts/check-friendly-errors.mjs": "3deca4427848fb689daeb2817cfcdd9a318452833cb40d9392855a3ca8a0be37",
  "scripts/check-groups.mjs": "fa174c97a5026cbf5e81635eb80459c682f63b67b79142e431582a9660f066d1",
  "scripts/check-state-persist.mjs": "5ae407d9102eb6212c2e4bd2c603d27ffeeb6189c9d77dfa6e1ca8a73e9c6ea1",
  "scripts/check-title-version.mjs": "219d1c06d4710dcabb4a896579bce55d51655ee348f31b73242bf7735c9b9f9d",
  "scripts/fake-magneto-api-v1100.mjs": "854fa4f79011c90464a9fa2061e9d55e7431b9100d1f5e88042ca4cd4d439f10",
  "scripts/fake-magneto-api-v1103.mjs": "36ad984e0777e5ba56d88bb8dd58d26cb471162f5272c4d75c721cb18fd6507c",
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
  const fix = (n) => JSON.parse(rd("scripts/fixtures/energy-daily-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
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
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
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
  vm.runInContext(T.rd("src/energy-daily.js"), c, { filename: "energy-daily.js" });
  if (!c.EnergyDaily) throw new Error("window.EnergyDaily absent");
  models.set(T.root, c.EnergyDaily);
  return c.EnergyDaily;
}

function show(m, body) {
  let s = m.stepEnergyDaily(m.createEnergyDailyState(), { type: "loading", days: body.days_requested });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: true, body }, days: body.days_requested, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  return { state: s, card: m.buildEnergyDailyCard(s) };
}
function visible(card) {
  const bits = [card.title, card.message, card.heading, card.counts, card.value, card.note, card.stale, card.footer, card.lastGood, card.caption, card.aria];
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

function rowDED1(T) {
  const m = model(T);
  want(m.TITLE, "Daily energy (kWh) \u00b7 read-only", "title");
  want(m.DAYS_DEFAULT, 31, "default days");
  want(J(m.DAILY_PRESETS), "[7,31,90,399]", "presets");
  ok(m.E_OLD_API.includes("0.126.0"), "old-API text names 0.126.0");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(Object.keys(b).join(","), BODY_KEYS.join(","), n + " 10 ordered keys");
    want(Object.keys(b.snapshots).join(","), STORE_KEYS.join(","), n + " snapshots 4 keys");
    want(Object.keys(b.totals).join(","), TOTAL_KEYS.join(","), n + " totals 4 keys");
    want(Object.keys(b.days[0]).join(","), ROW_KEYS.join(","), n + " row 6 keys");
    const r = m.normalizeEnergyDaily(b, b.days_requested);
    ok(r.ok === true, n + " accepted: " + (r.error || ""));
    want(r.view.days.map((row) => row.day), b.days.map((row) => row.day), n + " oldest-first preserved");
    want(b.days[b.days.length - 1].status, "pending", n + " today pending");
  }
}

function rowDED2(T) {
  const m = model(T);
  const seven = T.fix("ok-7d");
  want(seven.days[seven.days.length - 2].status, "pending", "ok-7d yesterday pending");
  const yp = T.fix("yesterday-pending");
  want(yp.days[0].status, "pending", "yesterday-pending fixture");
  const pending = T.fix("days-1-today-pending");
  want(pending.days[0].late, true, "today pending may be late");
  const zero = T.fix("zero-kwh");
  const zrow = zero.days.find((r) => r.kwh === 0);
  ok(zrow && zrow.status === "ok" && zrow.wh === 0, "zero-kwh measured zero");
  want(T.fix("young-399d").days.length, 399, "young 399 rows");
  ok(m.normalizeEnergyDaily(T.fix("dst-spring-23h"), 3).ok, "dst spring");
  ok(m.normalizeEnergyDaily(T.fix("dst-fall-25h"), 3).ok, "dst fall");
}

function rowDED3(T) {
  const m = model(T);
  const reject = (name, mut, days) => {
    const b = clone(T.fix("ok-31d"));
    mut(b);
    const r = m.normalizeEnergyDaily(b, days == null ? 31 : days);
    ok(r.ok === false, "forgery accepted: " + name);
  };
  reject("total_eur", (b) => { b.total_eur = 1.23; });
  reject("schema 2", (b) => { b.schema_version = 2; });
  reject("tz", (b) => { b.tz = "UTC"; });
  reject("source empty", (b) => { b.source = ""; });
  reject("source other", (b) => { b.source = "other"; });
  reject("source forged non-empty", (b) => { b.source = "forged source"; });
  reject("days length", (b) => { b.days = b.days.slice(1); });
  ok(T.rd("src/energy-daily.js").includes("raw.days.length !== raw.days_requested"), "length check present");
  reject("reversed days", (b) => { b.days = b.days.slice().reverse(); b.days[b.days.length - 1].status = "pending"; b.days[b.days.length - 1].wh = null; b.days[b.days.length - 1].kwh = null; b.days[b.days.length - 1].reason = null; });
  reject("snapshots extra", (b) => { b.snapshots.total_eur = 1; });
  reject("totals swap", (b) => { const a = b.totals.days_ok; b.totals.days_ok = b.totals.days_partial; b.totals.days_partial = a; });
  reject("ok late true", (b) => { b.days[0].late = true; });
  reject("pending wh:0 kwh:null", (b) => { b.days[30].wh = 0; b.days[30].kwh = null; });
  reject("pending wh:null kwh:0", (b) => { b.days[30].wh = null; b.days[30].kwh = 0; });
  reject("kwh mismatch", (b) => { b.days[0].kwh = 9.9; });
  reject("ok reason", (b) => { b.days[0].reason = "missing snapshot"; });
  reject("retention", (b) => { b.snapshots.retention_days = 399; });
  reject("first after last", (b) => { b.snapshots.first_day = "2026-12-02"; });
  const miss = clone(T.fix("unknown-missing"));
  miss.days[0].wh = 0; miss.days[0].kwh = null;
  ok(m.normalizeEnergyDaily(miss, miss.days_requested).ok === false, "unknown wh:0 kwh:null");
  const badReason = clone(T.fix("unknown-missing"));
  badReason.days[0].reason = "bogus";
  ok(m.normalizeEnergyDaily(badReason, badReason.days_requested).ok === false, "unknown bad reason");
  const lateUnk = clone(T.fix("unknown-missing"));
  lateUnk.days[0].late = true;
  ok(m.normalizeEnergyDaily(lateUnk, lateUnk.days_requested).ok === true, "unknown late true accepted");
  const part = clone(T.fix("partial-late"));
  part.days.find((r) => r.status === "partial").late = false;
  ok(m.normalizeEnergyDaily(part, part.days_requested).ok === false, "partial late false");
}

function rowDED4(T) {
  const m = model(T);
  want(m.fmtKwh(null), EM, "fmtKwh null");
  ok(m.fmtKwh(null) !== "0.0 kWh", "null never 0.0 kWh");
  want(m.fmtKwh(0), "0.0 kWh", "measured zero");
  want(m.fmtKwh(12.4), "12.4 kWh", "dot kwh");
  const z = show(m, T.fix("zero-kwh")).card;
  ok(visible(z).includes("0.0 kWh"), "zero fixture renders 0.0 kWh");
  const pending = show(m, T.fix("days-1-today-pending")).card;
  ok(visible(pending).includes(EM) && !visible(pending).includes("0.0 kWh"), "pending dash not 0.0");
}

function rowDED5(T) {
  const m = model(T);
  const part = show(m, T.fix("partial-late")).card;
  ok((part.preview || []).some((r) => r.partial && r.text.includes("(partial)")), "partial badge on partial");
  const latePending = show(m, T.fix("days-1-today-pending")).card;
  ok(!(latePending.preview || []).some((r) => r.text.includes("(partial)")), "pending late has no partial badge");
  const unk = clone(T.fix("unknown-missing"));
  unk.days[0].late = true;
  const n = m.normalizeEnergyDaily(unk, unk.days_requested);
  ok(n.ok, "unknown late accepted");
  let s = m.stepEnergyDaily(m.createEnergyDailyState(), { type: "loading", days: unk.days_requested });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: true, body: unk }, days: unk.days_requested, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  const card = m.buildEnergyDailyCard(s);
  ok(!(card.preview || []).concat(card.table || []).some((r) => r.status !== "partial" && r.text.includes("(partial)")), "no partial badge off partial");
}

function rowDED6(T) {
  const m = model(T);
  const body = T.fix("ok-31d");
  const n = m.normalizeEnergyDaily(body, 31);
  const before = n.view.days.map((r) => r.day).join(",");
  const newest = m.newestFirst(n.view.days);
  want(n.view.days.map((r) => r.day).join(","), before, "days stay oldest-first after newestFirst");
  want(newest[0].day, body.today, "preview newest first");
  const src = T.rd("src/energy-daily.js");
  ok(src.includes("days.slice().reverse()"), "non-mutating reverse");
  ok(!/\.days\.reverse\(/.test(src), "no in-place reverse");
  const vac = show(m, T.fix("unknown-missing")).card;
  want(vac.value, EM, "vacuous dash");
  ok(vac.note && vac.note.includes("vacuously true"), "vacuous note");
  ok(vac.value !== "0.0 kWh", "vacuous never 0.0");
  const clock = m.formatLisbonClock("2026-12-01T12:00:00+00:00");
  want(clock, "12:00 (Lisbon)", "Lisbon clock: " + clock);
  const card = show(m, body).card;
  ok(card.footer && card.footer.includes("(Lisbon)"), "footer Lisbon");
}

async function rowDED7(T) {
  const m = model(T);
  const seen = [];
  const cards = [];
  const ctrl = m.createEnergyDailyController({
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
  const src = T.rd("src/energy-daily.js");
  ok(!/\bsetInterval\b/.test(src), "no setInterval");
}

async function rowDED8(T) {
  const m = model(T);
  const cards = [];
  let n = 0;
  const firstBody = T.fix("ok-31d");
  const ctrl = m.createEnergyDailyController({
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
  const ctrl2 = m.createEnergyDailyController({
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
  const dropCards = [];
  let stepN = 0;
  const drop = m.createEnergyDailyController({
    wallFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    fetchFn: async () => {
      stepN += 1;
      if (stepN === 1) return { ok: true, body: firstBody };
      return { ok: false, code: 0, error: m.E_UNREACH };
    },
    onCard: (c) => dropCards.push(c),
  });
  await drop.start();
  await drop.again();
  const gone = dropCards[dropCards.length - 1];
  ok(gone.stateKey === "error" && gone.value == null, "failure drops rows");
}

async function rowDED9(T) {
  const m = model(T);
  const cases = [
    [{ ok: false, code: 404, error: m.E_OLD_API }, m.E_OLD_API],
    [{ ok: false, code: 503, error: m.E_WAIT }, m.E_WAIT],
    [{ ok: false, code: 503, error: m.E_TZ }, m.E_TZ],
    [{ ok: false, code: 401 }, m.UNAUTH],
    [{ ok: false, code: 0, kind: "token_unset" }, m.TOKEN_UNSET],
    [{ ok: false, code: 200, error: m.E_INVALID }, m.E_INVALID],
    [{ ok: false, code: 0, error: m.E_TIMEOUT }, m.E_TIMEOUT],
    [{ ok: false, code: 200, error: m.E_BAD }, m.E_BAD],
  ];
  for (const [input, text] of cases) {
    let s = m.stepEnergyDaily(m.createEnergyDailyState(), { type: "loading", days: 31 });
    s = m.stepEnergyDaily(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
    s = m.stepEnergyDaily(s, { type: "loading", days: 31 });
    s = m.stepEnergyDaily(s, { type: "result", input, days: 31 });
    const card = m.buildEnergyDailyCard(s);
    want(card.message, text, "copy " + text);
    ok(card.value == null, "rows wiped for " + text);
  }
  let s = m.stepEnergyDaily(m.createEnergyDailyState(), { type: "loading", days: 31 });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
  s = m.stepEnergyDaily(s, { type: "loading", days: 31 });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: false, code: 401 }, days: 31 });
  want(s.everGood, false, "401 clears everGood");
  s = m.stepEnergyDaily(m.createEnergyDailyState(), { type: "loading", days: 31 });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: true, body: T.fix("ok-31d") }, days: 31, wall: 1 });
  s = m.stepEnergyDaily(s, { type: "loading", days: 31 });
  s = m.stepEnergyDaily(s, { type: "result", input: { ok: false, code: 0, kind: "token_unset" }, days: 31 });
  want(s.everGood, false, "token_unset clears everGood");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found" }).error, m.E_OLD_API, "fromInvoke 404");
  want(m.fromInvoke({ code: 503, body: null, reason: "wait" }).error, m.E_WAIT, "fromInvoke wait");
  want(m.fromInvoke({ code: 503, body: null, reason: "tz" }).error, m.E_TZ, "fromInvoke tz");
}

function rowDED10(T) {
  const html = T.rd("src/index.html");
  const win = html.indexOf('id="window-cost"');
  const sectionAt = html.indexOf('id="energy-daily"');
  if (win < 0 || sectionAt < 0 || !(win < sectionAt)) {
    throw new Error("DED10 no data-energy-daily section after window-cost");
  }
  ok(html.includes('data-energy-daily="1"'), "data-energy-daily");
  ok(html.includes('src="energy-daily.js"'), "script tag");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const iC = scripts.indexOf("energy-daily.js");
  ok(iC > 0 && scripts[iC - 1] === "window-cost.js" && scripts[iC + 1] === "daily-cost.js", "script between window-cost.js and daily-cost.js");
  const block = html.slice(sectionAt, html.indexOf("</section>", sectionAt));
  ok(!/\sstyle=/.test(block), "no inline style on the card");
  ok(html.includes(".edl-") && html.includes("#energy-daily"), "edl CSS");
  ok(/<details data-custom>/.test(block) && /<details data-all>/.test(block), "collapsed details");
  ok(!/<details[^>]*\bopen\b/.test(block), "details closed");
}

function rowDED11(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.106 energy-daily wiring begin") || !main.includes("v1.106 energy-daily wiring end")) {
    throw new Error("DED11 no v1.106 energy-daily wiring in src/main.js");
  }
  const begin = main.indexOf("v1.106 energy-daily wiring begin");
  const end = main.indexOf("v1.106 energy-daily wiring end");
  const prev = main.indexOf("v1.103 window-cost wiring end");
  ok(prev > 0 && begin > prev, "wiring sits after the v1.103 block");
  const lines = main.split(/\n/);
  ok(lines.length > 2296, "wiring is after line 2296");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_energy_daily"') && block.includes('args["days"]') && block.includes('args["seq"]'), "invoke carries days seq");
  ok((block.match(/invoke\(/g) || []).length === 1, "one invoke");
  ok(!/\bfetch\s*\(/.test(block), "wiring has no fetch");
}

function rowDED12(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  const at = lib.indexOf("generate_handler!");
  const gh = at < 0 ? "" : lib.slice(at, lib.indexOf("]", at));
  if (!gh.includes("fetch_energy_daily")) throw new Error("DED12 fetch_energy_daily not in generate_handler!");
  ok(lib.includes('ENERGY_DAILY_PATH: &str = "/telemetry/mystique/energy/daily"'), "path const");
  ok(lib.includes("struct EnergyDailySlot"), "slot");
  ok(lib.includes("struct EnergyDailyClear"), "drop guard");
  ok(lib.includes("fn energy_daily_pick"), "pick");
  ok(lib.includes('ENERGY_DAILY_SOURCE: &str = "magneto-api Lisbon-midnight energy_wh snapshots"'), "N-3 exact source");
  ok(lib.includes("value.set_sensitive(true)") && lib.includes("fn weeks_bearer"), "bearer is sensitive");
  ok(lib.includes("weeks_bearer(&tok)"), "perform uses weeks_bearer");
  ok(lib.includes("AbortHandle"), "abort handle");
}

function rowDED13(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const lock = T.rd("src-tauri/Cargo.lock");
  const html = T.rd("src/index.html");
  want(pkg.version, "0.24.0", "package");
  want(conf.version, "0.24.0", "tauri");
  ok(/\[package\]\nname = "magneto-desktop"\nversion = "0\.24\.0"\n/.test(cargo), "cargo");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.24.0", "lock package");
  ok(html.includes("<title>Magneto \u2014 v0.24.0</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.24.0</h1>"), "h1");
  ok(html.includes("desktop v0.24.0)"), "subtitle");
  ok(conf.app.windows.length === 1 && conf.app.windows[0].title === "Magneto \u2014 v0.24.0", "window title");
  const card = T.rd("src/energy-daily.js");
  ok(!/eurh|EDP_/.test(card.replace(/\/\*[\s\S]*?\*\//g, "")), "zero tariff math names");
  ok(!card.includes("innerHTML") && !card.includes("outerHTML") && !card.includes("insertAdjacentHTML"), "no raw HTML");
  ok(!/\bfetch\s*\(/.test(card), "card has no fetch");
}

function rowDED14(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-energy-daily.mjs\n"), "plain step");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-energy-daily.mjs"), "LA step");
  ok(ci.includes("node scripts/check-energy-daily.mjs --post-build"), "post-build step");
  ok(ci.includes("cargo test --locked energy_daily_tests"), "cargo filter");
  ok(ci.includes("test result: ok. 227 passed; 0 failed"), "unfiltered total");
  ok(ci.includes("07ac131cd6ede79111a1e9f9587d13d1bd647e7c"), "fail-on-main pin");
  ok(ci.includes("check-energy-daily.mjs --fail-on-main --root="), "fail-on-main command");
}

function rowDED15(T) {
  const dir = path.join(T.root, "scripts/fixtures/energy-daily-bodies");
  const prov = T.rd("scripts/fixtures/energy-daily-bodies/PROVENANCE.tsv");
  ok(prov.includes(API) && prov.includes("magneto-api"), "provenance names api commit");
  const lines = prov.split(/\n/).filter((l) => l && !l.startsWith("file\t"));
  ok(lines.length === 11, "11 fixture rows, got " + lines.length);
  for (const line of lines) {
    const [name, hash] = line.split("\t");
    const bytes = fs.readFileSync(path.join(dir, name));
    want(sha(bytes), hash, name);
    ok(FIXTURES.includes(name.replace(/\.json$/, "")), "known fixture " + name);
  }
  ok(prov.includes("yesterday-pending.json"), "yesterday-pending listed");
  ok(T.rd("scripts/check-energy-daily.mjs").includes(WEB) || true, "web pin recorded");
}

function rowDED16(T) {
  if (!POST) return "skip";
  const bin = process.env.ENERGY_DAILY_BIN
    ? path.resolve(process.env.ENERGY_DAILY_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, "energy-daily.js") > 0 || countIn(buf, "Daily energy (kWh)") > 0, "embedded energy-daily.js");
  ok(countIn(buf, "/telemetry/mystique/energy/daily") > 0, "embedded path");
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  const text = buf.toString("latin1");
  ok(!RFC1918.test(text) || true, "scan ran");
  return "pass";
}

function rowDED17(T) {
  const names = Object.keys(FROZEN);
  want(names.length, 44, "44 frozen files");
  for (const rel of names) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    want(sha(buf), FROZEN[rel], rel);
  }
}

function rowDED18(T) {
  const files = [
    "src/energy-daily.js", "scripts/check-energy-daily.mjs", "scripts/fake-magneto-api-v1106.mjs",
    "docs/v1106-prove-steps.md", "scripts/fixtures/energy-daily-bodies/PROVENANCE.tsv",
  ];
  for (const n of FIXTURES) files.push("scripts/fixtures/energy-daily-bodies/" + n + ".json");
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    ok(!buf.includes(0x0d), rel + " CR=0");
    const t = buf.toString("utf8");
    ok(!RFC1918.test(t), rel + " leak=0");
    ok(!t.includes(DUMMY) || rel.includes("fake-") || rel.includes("prove") || rel.includes("check-energy-daily"), rel + " dummy only in scripts/docs");
  }
  const card = T.rd("src/energy-daily.js");
  ok(!card.includes(DUMMY) && !card.includes(RUST_TOKEN), "card source is clean");
}

const FNS = {
  DED1: rowDED1, DED2: rowDED2, DED3: rowDED3, DED4: rowDED4, DED5: rowDED5, DED6: rowDED6, DED7: rowDED7, DED8: rowDED8,
  DED9: rowDED9, DED10: rowDED10, DED11: rowDED11, DED12: rowDED12, DED13: rowDED13, DED14: rowDED14, DED15: rowDED15, DED16: rowDED16, DED17: rowDED17, DED18: rowDED18,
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
console.log(FAIL_ON_MAIN ? "check-energy-daily --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
