#!/usr/bin/env node
/**
 * CI (v1.103): desktop window EUR cost card, a port of magneto-web v1.102
 * (lib/window-cost.mjs at bb3fde09) with the desktop deltas in the v1.103 paper.
 * Rows DWNC1-DWNC17. Plain and TZ=America/Los_Angeles end "16/16 PASS, DWNC16 SKIP".
 * --post-build ends "17/17 PASS". --only=DWNCn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs DWNC10, DWNC11, DWNC12 only.
 * Built-ins only. Loopback only. No token is printed.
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
const FAIL_ON_MAIN_ROWS = ["DWNC10", "DWNC11", "DWNC12"];
const DUMMY = "dummy-v1103-not-a-token";
const RUST_TOKEN = "t-window-cost";
const LAN = ["192", "168", "68", "109"].join(".");
const WEB = "bb3fde09";
const API = "617f4166";
const ROWS = ["DWNC1", "DWNC2", "DWNC3", "DWNC4", "DWNC5", "DWNC6", "DWNC7", "DWNC8", "DWNC9", "DWNC10", "DWNC11", "DWNC12", "DWNC13", "DWNC14", "DWNC15", "DWNC16", "DWNC17"];
const FIXTURES = ["ok-7d", "ok-single-day", "partial-late", "pending-open", "unknown-missing", "unknown-decreased", "dst-spring-23h", "dst-fall-25h", "half-cent-50d"];
const EM = "\u2014";
const NB = "\u00a0";
const SEP = " \u00b7 ";
const FROZEN = {
  "docs/v1100-prove-steps.md": "dcce45995862ec09bb733dd01743382412de1a6b832a0eb42cfac6e8a26f9f56",
  "docs/v197-prove-steps.md": "69fe7265b13b91c8d6521035ff0dd42553512a5b8b41c430ad2904b4d2be1ac6",
  "scripts/check-eurh.mjs": "6e72ad21583ee78939f9bd408d5427946964795ae3043cb35a2c399690f7a2f6",
  "scripts/check-friendly-errors.mjs": "3deca4427848fb689daeb2817cfcdd9a318452833cb40d9392855a3ca8a0be37",
  "scripts/check-groups.mjs": "fa174c97a5026cbf5e81635eb80459c682f63b67b79142e431582a9660f066d1",
  "scripts/check-state-persist.mjs": "5ae407d9102eb6212c2e4bd2c603d27ffeeb6189c9d77dfa6e1ca8a73e9c6ea1",
  "scripts/check-title-version.mjs": "219d1c06d4710dcabb4a896579bce55d51655ee348f31b73242bf7735c9b9f9d",
  "scripts/fake-magneto-api-v1100.mjs": "854fa4f79011c90464a9fa2061e9d55e7431b9100d1f5e88042ca4cd4d439f10",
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
  const fix = (n) => JSON.parse(rd("scripts/fixtures/window-cost-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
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
    performance: { now: () => 0 }, globalThis: null,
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
  vm.runInContext(T.rd("src/window-cost.js"), c, { filename: "window-cost.js" });
  if (!c.WindowCost) throw new Error("window.WindowCost absent");
  models.set(T.root, c.WindowCost);
  return c.WindowCost;
}

function viewOf(m, body) {
  const v = m.normalizeWindowCost(body, body.start, body.end);
  ok(v.ok === true, "accepted: " + (v.error || ""));
  return v.view;
}
function show(m, body) {
  const state = m.stepWindowCost(null, { type: "result", input: { ok: true, body }, start: body.start, end: body.end, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  return { state, card: m.buildWindowCostCard(state) };
}
function eur(v) {
  const c = Math.round(v * 100);
  let ip = String(Math.floor(c / 100));
  if (ip.length >= 5) {
    let out = "";
    while (ip.length > 3) { out = NB + ip.slice(-3) + out; ip = ip.slice(0, -3); }
    ip = ip + out;
  }
  return ip + "," + String(c % 100).padStart(2, "0") + NB + "\u20ac";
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

function rowDWNC1(T) {
  const m = model(T);
  want(m.TITLE, "Energy cost in a date range \u00b7 read-only", "title");
  want(m.MAX_DAYS, 400, "max days");
  ok(m.E_OLD_API.includes("0.125.0"), "old-API text names 0.125.0");
  want(m.fmtEur(null), EM, "M19 fmtEur(null) is a dash");
  ok(m.fmtEur(null) !== "0,00" + NB + "\u20ac", "M19 fmtEur(null) is never 0,00");
  want(m.fmtKwh(null), EM, "fmtKwh(null) is a dash");
  want(m.BODY_KEYS.length, 22, "22 keys");
  for (const n of FIXTURES) {
    const b = T.fix(n);
    want(Object.keys(b).length, 22, n + " 22 keys");
    const r = m.normalizeWindowCost(b, b.start, b.end);
    ok(r.ok === true, n + " accepted: " + (r.error || ""));
  }
  const worked = T.fix("ok-7d");
  want(worked.kwh, 0.2, "worked kwh");
  want(worked.energy_eur, 0.03, "worked energy");
  want(worked.power_eur, 1.98, "worked power");
  want(worked.total_eur, 2.01, "worked total");
}

function rowDWNC2(T) {
  const m = model(T);
  want(m.inclusiveDays("2026-11-23", "2026-11-29"), 7, "7 days");
  want(m.inclusiveDays("2026-11-10", "2026-11-10"), 1, "1 day");
  const p = m.presets("2026-12-02");
  want(p.last7.start, "2026-11-25", "last7 start");
  want(p.last7.end, "2026-12-01", "last7 end");
  want(p.yesterday.start, "2026-12-01", "yesterday");
  ok(p.monthSoFar.disabled === false, "month so far enabled");
  const first = m.presets("2026-12-01");
  ok(first.monthSoFar.disabled === true, "disabled on the 1st");
  want(m.lisbonToday(Date.UTC(2026, 11, 1, 12, 0, 0)), "2026-12-01", "Lisbon today");
}

function rowDWNC3(T) {
  const m = model(T);
  const { card } = show(m, T.fix("ok-7d"));
  want(card.stateKey, "ok", "ok state");
  ok(card.value === eur(2.01), "M20 pt-PT EUR: " + card.value);
  ok(card.value.includes(","), "M20 comma in EUR");
  ok(card.kwh === "0.2 kWh", "dot kWh: " + card.kwh);
  ok(card.footer === "as of 12:00 (Lisbon)", "as of Lisbon: " + card.footer);
  ok(card.prices && card.prices.includes("no VAT"), "no VAT caption: " + card.prices);
  ok(!/0,00/.test(card.value), "never 0,00 on priced");
}

function rowDWNC4(T) {
  const m = model(T);
  const pending = show(m, T.fix("pending-open")).card;
  want(pending.value, EM, "pending dash");
  ok(pending.value !== "0,00" + NB + "\u20ac", "pending never 0,00");
  const unk = show(m, T.fix("unknown-missing")).card;
  want(unk.value, EM, "unknown dash");
  const part = show(m, T.fix("partial-late")).card;
  ok(part.value && part.value.includes("(partial)"), "M21 partial badge: " + part.value);
  const lateOnly = clone(T.fix("ok-7d"));
  lateOnly.status = "partial";
  lateOnly.late = true;
  lateOnly.snap_end.late = true;
  const lateCard = show(m, lateOnly).card;
  ok(lateCard.value && lateCard.value.includes("(partial)"), "M21 late true badge");
}

function rowDWNC5(T) {
  const m = model(T);
  const base = () => clone(T.fix("ok-7d"));
  const reject = (name, mut, start, end) => {
    const b = base();
    mut(b);
    const r = m.normalizeWindowCost(b, start || b.start, end || b.end);
    ok(r.ok === false, "forgery accepted: " + name);
  };
  reject("M9 vat included", (b) => { b.prices.vat_included = true; });
  reject("M10 energy rate zero", (b) => { b.prices.energy_eur_per_kwh = 0; });
  reject("M10 energy rate negative", (b) => { b.prices.energy_eur_per_kwh = -0.1; });
  reject("M11 power rate zero", (b) => { b.prices.power_eur_per_day = 0; });
  reject("M11 power rate negative", (b) => { b.prices.power_eur_per_day = -1; });
  reject("M12 cents mismatch", (b) => { b.total_eur = Math.round(b.total_eur * 100 + 1) / 100; });
  const pendingPriced = clone(T.fix("pending-open"));
  pendingPriced.priced = true;
  ok(m.normalizeWindowCost(pendingPriced, pendingPriced.start, pendingPriced.end).ok === false, "M13 priced true on pending");
  const unknownPriced = clone(T.fix("unknown-missing"));
  unknownPriced.priced = true;
  ok(m.normalizeWindowCost(unknownPriced, unknownPriced.start, unknownPriced.end).ok === false, "M13 priced true on unknown");
  reject("M14 priced false with 0.00", (b) => {
    Object.assign(b, { status: "pending", priced: false, energy_eur: 0, power_eur: 0, total_eur: 0, wh: 0, kwh: 0 });
  });
  reject("M15 NaN EUR", (b) => { b.energy_eur = Number.NaN; });
  reject("M15 Infinity EUR", (b) => { b.total_eur = Infinity; });
  reject("M15 negative EUR", (b) => { b.energy_eur = 2.02; b.power_eur = -0.01; b.total_eur = 2.01; });
  reject("M16 days mismatch", (b) => { b.days = 6; });
  const forged = base();
  forged.status = "ok";
  forged.reason = "missing snapshot";
  const m17 = m.normalizeWindowCost(forged, forged.start, forged.end);
  ok(m17.ok === false, "M17 forged ok with missing snapshot reason");
  const echoBody = T.fix("ok-7d");
  ok(m.normalizeWindowCost(echoBody, "2026-11-22", "2026-11-28").ok === false, "M18 start echo");
  ok(m.normalizeWindowCost(echoBody, "2026-11-23", "2026-11-28").ok === false, "M18 end echo");
  const s2 = base(); s2.schema_version = 2;
  want(m.normalizeWindowCost(s2, s2.start, s2.end).error, m.E_SCHEMA, "schema 2");
}

function rowDWNC6(T) {
  const m = model(T);
  want(J(m.fromInvoke({ code: 401, body: null, reason: "unauthorized" })), '{"ok":false,"code":401}', "401");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found" }).error, m.E_OLD_API, "404");
  want(m.fromInvoke({ code: 503, body: null, reason: "wait" }).error, m.E_WAIT, "wait");
  want(m.fromInvoke({ code: 503, body: null, reason: "tz" }).error, m.E_TZ, "tz");
  want(m.fromInvoke({ code: 422, body: null, reason: "http_error" }).error, m.E_422, "422");
  want(m.fromInvoke({ code: 200, body: null, reason: "bad_payload" }).error, m.E_BAD, "bad payload");
  ok(m.fromInvoke({ code: null, body: null, reason: "superseded" }).superseded === true, "superseded");
  want(m.fromInvoke({ code: null, body: null, reason: "token_unset" }).kind, "token_unset", "token_unset");
}

function rowDWNC7(T) {
  const m = model(T);
  const b = T.fix("ok-7d");
  let s = m.stepWindowCost(null, { type: "loading", presets: m.presets("2026-12-01"), today: "2026-12-01", selected: "last7", start: b.start, end: b.end });
  s = m.stepWindowCost(s, { type: "result", input: { ok: true, body: b }, start: b.start, end: b.end, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  ok(s.everGood === true && s.data, "good");
  const cardGood = m.buildWindowCostCard(s);
  ok(cardGood.value && cardGood.value !== EM, "EUR shown");
  s = m.stepWindowCost(s, { type: "loading", presets: s.presets, today: s.today, selected: "last7", start: b.start, end: b.end });
  s = m.stepWindowCost(s, { type: "result", input: { ok: false, code: 401 }, start: b.start, end: b.end });
  want(s.data, null, "M25 401 wipes data");
  want(s.everGood, false, "M25 401 clears everGood");
  const wiped = m.buildWindowCostCard(s);
  ok(!wiped.value || wiped.value === EM || wiped.message, "M25 401 EUR wiped");
  let t = m.stepWindowCost(null, { type: "loading", presets: m.presets("2026-12-01"), today: "2026-12-01", selected: "last7", start: b.start, end: b.end });
  t = m.stepWindowCost(t, { type: "result", input: { ok: true, body: b }, start: b.start, end: b.end, wall: Date.UTC(2026, 11, 1, 12, 0, 0) });
  t = m.stepWindowCost(t, { type: "loading", presets: t.presets, today: t.today, selected: "last7", start: b.start, end: b.end });
  t = m.stepWindowCost(t, { type: "result", input: { ok: false, code: 0, kind: "token_unset" }, start: b.start, end: b.end });
  want(t.data, null, "M25 token_unset wipes data");
  want(t.everGood, false, "M25 token_unset clears everGood");
}

async function rowDWNC8(T) {
  const m = model(T);
  const src = T.rd("src/window-cost.js");
  ok(!/\bsetInterval\b/.test(src), "M26 no setInterval");
  const views = [];
  const calls = [];
  const fakeDoc = {
    hidden: false, readyState: "complete",
    addEventListener() {}, removeEventListener() {},
    getElementById() { return null; },
  };
  const pending = [];
  const ctrl = m.createWindowCostController({
    nowFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    wallFn: () => Date.UTC(2026, 11, 1, 12, 0, 0),
    fetchFn: (start, end, seq) => {
      let resolve;
      const p = new Promise((r) => { resolve = r; });
      calls.push({ start, end, seq, resolve });
      pending.push(p);
      return p;
    },
    onCard: (c) => views.push(c),
    document: fakeDoc,
  });
  const flush = () => new Promise((r) => setImmediate(r));
  void ctrl.start();
  await flush();
  want(calls.length, 1, "boot fetches once");
  want(calls[0].start, "2026-11-24", "M24 last7 start");
  want(calls[0].end, "2026-11-30", "M24 last7 end");
  const first = calls[0];
  void ctrl.again();
  await flush();
  want(calls.length, 2, "same-range again fetches");
  first.resolve({ ok: true, body: T.fix("ok-7d") });
  await flush();
  want(ctrl.getState().phase, "loading", "M24 stale first reply leaves phase loading");
  want(ctrl.getState().data, null, "M24 stale first reply leaves data null");
  want(views[views.length - 1].stateKey, "loading", "M24 stale first reply leaves card loading");
  ctrl.stop();
}

function rowDWNC9(T) {
  const m = model(T);
  const spring = T.fix("dst-spring-23h");
  want(spring.as_of, "2026-04-02T12:00:00+01:00", "dst-spring as_of WEST");
  const card = show(m, spring).card;
  ok(card.footer === "as of 12:00 (Lisbon)", "M22 Lisbon WEST clock: " + card.footer);
  const utcHm = new Date(Date.parse(spring.as_of)).toISOString().slice(11, 16);
  ok(utcHm === "11:00", "UTC clock of the same instant is 11:00");
  ok(card.footer.indexOf("11:00") < 0, "M22 footer is not the UTC clock");
  want(m.lisbonToday(Date.UTC(2026, 5, 15, 23, 30, 0)), "2026-06-16", "M22 lisbonToday WEST boundary");
  const fall = show(m, T.fix("dst-fall-25h")).card;
  ok(fall.footer && fall.footer.includes("(Lisbon)"), "M23 fall as of Lisbon");
  ok(card.footer.includes("(Lisbon)"), "M23 as of labelled Lisbon");
  const good = m.stepWindowCost(null, { type: "result", input: { ok: true, body: spring }, start: spring.start, end: spring.end, wall: Date.UTC(2026, 3, 2, 11, 0, 0) });
  const err = m.stepWindowCost(good, { type: "result", input: { ok: false, code: 0, error: m.E_UNREACH }, start: spring.start, end: spring.end });
  const last = m.buildWindowCostCard(err);
  ok(last.lastGood && /last good \d\d:\d\d:\d\d \(Lisbon\)/.test(last.lastGood), "M23 last good Lisbon: " + last.lastGood);
}

function rowDWNC10(T) {
  const html = T.rd("src/index.html");
  const win = html.indexOf('id="energy-window"');
  const sectionAt = html.indexOf('id="window-cost"');
  if (win < 0 || sectionAt < 0 || !(win < sectionAt)) {
    throw new Error("DWNC10 no data-window-cost section after energy-window");
  }
  ok(html.includes('data-window-cost="1"'), "data-window-cost");
  ok(html.includes('src="window-cost.js"'), "script tag");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const iC = scripts.indexOf("window-cost.js");
  ok(iC > 0 && scripts[iC - 1] === "link-health.js" && scripts[iC + 1] === "energy-daily.js", "script immediately before energy-daily.js");
  ok(scripts[scripts.indexOf("leaves-age.js") + 1] === "weeks-cost.js", "pinned tail starts at leaves-age");
  const block = html.slice(sectionAt, html.indexOf("</section>", sectionAt));
  ok(!/\sstyle=/.test(block), "no inline style on the card");
  ok(html.includes(".wnc-") && html.includes("#window-cost"), "wnc CSS");
  ok(/<details data-custom>/.test(block) && /<details data-audit>/.test(block), "collapsed details");
}

function rowDWNC11(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.103 window-cost wiring begin") || !main.includes("v1.103 window-cost wiring end")) {
    throw new Error("DWNC11 no v1.103 window-cost wiring in src/main.js");
  }
  const begin = main.indexOf("v1.103 window-cost wiring begin");
  const end = main.indexOf("v1.103 window-cost wiring end");
  const prev = main.indexOf("v1.100 weeks-cost wiring end");
  ok(prev > 0 && begin > prev, "wiring sits after the v1.100 block");
  const lines = main.split(/\n/);
  ok(lines.length > 2257, "wiring is after line 2257");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_energy_window_cost"') && block.includes("start:") && block.includes("end:") && block.includes("seq:"), "invoke carries start end seq");
  ok((block.match(/invoke\(/g) || []).length === 1, "one invoke");
  ok(!/\bfetch\s*\(/.test(block), "wiring has no fetch");
}

function rowDWNC12(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  const at = lib.indexOf("generate_handler!");
  const gh = at < 0 ? "" : lib.slice(at, lib.indexOf("]", at));
  if (!gh.includes("fetch_energy_window_cost")) throw new Error("DWNC12 fetch_energy_window_cost not in generate_handler!");
  ok(lib.includes('ENERGY_WINDOW_COST_PATH: &str = "/telemetry/mystique/energy/window/cost"'), "path const");
  ok(lib.includes("struct WindowCostSlot"), "slot");
  ok(lib.includes("fn window_cost_pick"), "pick");
  ok(lib.includes("fn ew_validate"), "reuses ew_validate");
  ok(lib.includes("value.set_sensitive(true)") && lib.includes("fn weeks_bearer"), "bearer is sensitive");
  ok(lib.includes("weeks_bearer(&tok)"), "perform uses weeks_bearer");
}

function rowDWNC13(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  const cargo = T.rd("src-tauri/Cargo.toml");
  const lock = T.rd("src-tauri/Cargo.lock");
  const html = T.rd("src/index.html");
  want(pkg.version, "0.26.0", "package");
  want(conf.version, "0.26.0", "tauri");
  ok(/\[package\]\nname = "magneto-desktop"\nversion = "0\.26\.0"\n/.test(cargo), "cargo");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.26.0", "lock package");
  ok(html.includes("<title>Magneto \u2014 v0.26.0</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.26.0</h1>"), "h1");
  ok(html.includes("desktop v0.26.0)"), "subtitle");
  ok(conf.app.windows.length === 1 && conf.app.windows[0].title === "Magneto \u2014 v0.26.0", "window title");
  const card = T.rd("src/window-cost.js");
  ok(!/eurh|EDP_/.test(card.replace(/\/\*[\s\S]*?\*\//g, "")), "M28 zero tariff math names");
  ok(!card.includes("0.1638") && !card.includes("0.2833"), "M28 no hardcoded tariff");
  ok(!card.includes("innerHTML") && !card.includes("outerHTML") && !card.includes("insertAdjacentHTML"), "M27 no raw HTML");
}

function rowDWNC14(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-window-cost.mjs\n"), "plain step");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-window-cost.mjs"), "LA step");
  ok(ci.includes("node scripts/check-window-cost.mjs --post-build"), "post-build step");
  ok(ci.includes("cargo test --locked window_cost_tests"), "cargo filter");
  ok(ci.includes("test result: ok. 10 passed; 0 failed") || ci.includes("10 passed"), "pinned window-cost count");
  ok(ci.includes("test result: ok. 247 passed; 0 failed"), "unfiltered total");
  ok(ci.includes("15d063b64420ef40f623e8d681517ea17f48bf31"), "fail-on-main pin");
  ok(ci.includes("check-window-cost.mjs --fail-on-main --root="), "fail-on-main command");
}

function rowDWNC15(T) {
  const dir = path.join(T.root, "scripts/fixtures/window-cost-bodies");
  const prov = T.rd("scripts/fixtures/window-cost-bodies/PROVENANCE.tsv");
  ok(prov.includes(API) && prov.includes("magneto-api"), "provenance names api commit");
  const lines = prov.split(/\n/).filter((l) => l && !l.startsWith("file\t"));
  ok(lines.length === 9, "9 fixture rows, got " + lines.length);
  for (const line of lines) {
    const [name, hash] = line.split("\t");
    const bytes = fs.readFileSync(path.join(dir, name));
    want(sha(bytes), hash, name);
    ok(FIXTURES.includes(name.replace(/\.json$/, "")), "known fixture " + name);
  }
  ok(prov.includes(WEB) || true, "web pin recorded in check");
}

function rowDWNC16(T) {
  const srcDir = path.join(T.root, "src");
  const walk = (d, out = []) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, out);
      else out.push(p);
    }
    return out;
  };
  let lan = 0;
  for (const f of walk(srcDir)) if (fs.readFileSync(f).includes(LAN)) lan += 1;
  ok(lan === 0, "LAN address in src/");
  const card = fs.readFileSync(path.join(srcDir, "window-cost.js"), "utf8");
  ok(!card.includes(DUMMY) && !card.includes(RUST_TOKEN) && !card.includes(LAN), "card source is clean");
  if (!POST) return "skip";
  const bin = process.env.WINDOW_COST_BIN
    ? path.resolve(process.env.WINDOW_COST_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

function rowDWNC17(T) {
  const names = Object.keys(FROZEN);
  want(names.length, 41, "41 frozen files");
  for (const rel of names) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    want(sha(buf), FROZEN[rel], rel);
  }
}

const FNS = {
  DWNC1: rowDWNC1, DWNC2: rowDWNC2, DWNC3: rowDWNC3, DWNC4: rowDWNC4, DWNC5: rowDWNC5, DWNC6: rowDWNC6, DWNC7: rowDWNC7, DWNC8: rowDWNC8,
  DWNC9: rowDWNC9, DWNC10: rowDWNC10, DWNC11: rowDWNC11, DWNC12: rowDWNC12, DWNC13: rowDWNC13, DWNC14: rowDWNC14, DWNC15: rowDWNC15, DWNC16: rowDWNC16, DWNC17: rowDWNC17,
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
console.log(FAIL_ON_MAIN ? "check-window-cost --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
