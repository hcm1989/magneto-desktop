/**
 * v0.87 test harness: loads the REAL src/*.js (index.html script order, incl. main.js) in a vm
 * with fake timers, a stub Tauri invoke and a permissive fake DOM. No deps. Used by
 * check-offline.mjs and check-days.mjs (Benje v0.86 rider: cadence tests load main.js).
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

/** Permissive stand-in for any DOM node main.js touches but the test does not inspect. */
function anyNode() {
  const store = {};
  const fn = function () {};
  const p = new Proxy(fn, {
    get(_t, k) {
      if (k in store) return store[k];
      if (k === Symbol.iterator) return function* () {};
      if (k === Symbol.toPrimitive) return () => "";
      if (k === "then") return undefined;
      if (k === "length") return 0;
      if (k === "hidden" || k === "open" || k === "checked") return false;
      if (k === "dataset" || k === "style") return (store[k] = {});
      if (k === "querySelector" || k === "closest" || k === "getElementById") return () => null;
      if (k === "querySelectorAll" || k === "getElementsByClassName") return () => [];
      return anyNode();
    },
    set(_t, k, v) {
      store[k] = v;
      return true;
    },
    apply() {
      return anyNode();
    },
  });
  return p;
}

/** Inspectable element (textContent / children / attributes; innerHTML writes recorded). */
export function makeEl(tag, log) {
  const on = {}; // v1.40: listeners kept off the element's own keys (JSON / golden shapes unchanged)
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    style: {},
    attrs: {},
    hidden: false,
    textContent: "",
    parent: null,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    hasAttribute(k) { return k in this.attrs; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    replaceChildren(...nodes) { this.writes = (this.writes || 0) + 1; this.children = nodes.slice(); this.textContent = ""; },
    // v1.42 F: renderStrip removes the toggle's siblings one by one (the toggle node itself stays)
    removeChild(c) { const i = this.children.indexOf(c); if (i < 0) throw new Error("removeChild: not a child"); this.writes = (this.writes || 0) + 1; this.children.splice(i, 1); c.parent = null; return c; },
    closest(sel) {
      let p = this.parent;
      while (p) { if (p.tagName.toLowerCase() === sel) return p; p = p.parent; }
      return null;
    },
    addEventListener(t, f) { (on[t] ||= []).push(f); },
    async dispatch(t, ev = {}) { for (const f of on[t] || []) await f({ type: t, target: el, ...ev }); },
    insertAdjacentHTML(pos, html) { log.push(String(html)); },
    get text() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this.textContent; },
  };
  Object.defineProperty(el, "innerHTML", {
    get() { return ""; },
    set(v) { log.push(String(v)); },
  });
  return el;
}

/**
 * @param {string} root repo root
 * @param {{ invoke?: (cmd: string, args?: unknown) => Promise<unknown>, localStorage?: unknown }} [opts]
 *   v1.40: `localStorage` is exposed as window.localStorage when given (absent = no storage).
 */
export async function loadRealMain(root, opts = {}) {
  const html = fs.readFileSync(path.join(root, "src/index.html"), "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const htmlWrites = [];
  let now = 0;
  const timers = new Map();
  let tid = 0;
  const calls = [];
  const listeners = { window: {}, document: {} };
  const on = (bag) => (t, f) => { (bag[t] ||= []).push(f); };
  const els = {};
  // Hosts follow the REAL index.html: initial attributes/inline style are parsed from the tag, and
  // a host written before id="cockpit-cards" hangs off <main>, otherwise off the Mystique section.
  const mainEl = makeEl("main", htmlWrites);
  const section = makeEl("section", htmlWrites);
  const iCards = html.indexOf('id="cockpit-cards"');
  for (const id of ["offline-banner", "ingest-health", "energy-today", "energy-hours", "energy-days", "power-peak", "power-near", "sentinel-inputs", "bus-health"]) {
    const m = html.match(new RegExp('<(p|div) id="' + id + '"([^>]*)>'));
    const el = makeEl(m ? m[1] : "p", htmlWrites);
    if (m) {
      for (const a of m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        if (a[1] === "style") {
          for (const decl of (a[2] || "").split(";")) {
            const [k, v] = decl.split(":").map((x) => x && x.trim());
            if (k) el.style[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
          }
        } else if (a[1] === "hidden") el.hidden = true;
        else el.attrs[a[1]] = a[2] ?? "";
      }
    }
    els[id] = el;
    (m && html.indexOf(m[0]) < iCards ? mainEl : section).appendChild(el);
  }
  const mystiqueGroup = { open: false, querySelector: () => null, addEventListener() {}, scrollIntoView() {} };
  const refreshBtn = makeEl("button", htmlWrites);
  refreshBtn.addEventListener = (t, f) => { (refreshBtn._l ||= []).push(f); };
  els.refresh = refreshBtn;
  const document = {
    hidden: false,
    visibilityState: "visible",
    getElementById: (id) => els[id] || anyNode(),
    querySelector: (sel) => (sel === '.mg-group[aria-label="Mystique"]' ? mystiqueGroup : anyNode()),
    querySelectorAll: () => [],
    createElement: (tag) => makeEl(tag, htmlWrites),
    createElementNS: (_ns, tag) => makeEl(tag, htmlWrites),
    createTextNode: (t) => ({ textContent: String(t) }),
    createDocumentFragment: () => makeEl("fragment", htmlWrites),
    addEventListener: on(listeners.document),
    removeEventListener() {},
    body: anyNode(),
    documentElement: anyNode(),
  };
  const invoke = (cmd, args) => {
    calls.push({ cmd, at: now, args });
    if (opts.invoke) return opts.invoke(cmd, args);
    return Promise.reject(new Error(cmd + " not stubbed"));
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    document,
    navigator: { userAgent: "harness" },
    location: { href: "tauri://localhost" },
    __TAURI__: { core: { invoke } },
    setTimeout: (fn, ms) => { tid++; timers.set(tid, { fn, at: now + (ms || 0) }); return tid; },
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: (fn) => { tid++; timers.set(tid, { fn, at: now }); return tid; },
    cancelAnimationFrame() {},
    addEventListener: on(listeners.window),
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({}),
    performance: { now: () => now },
  };
  if ("localStorage" in opts) ctx.localStorage = opts.localStorage;
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  for (const s of scripts) {
    vm.runInContext(fs.readFileSync(path.join(root, "src", s), "utf8"), ctx, { filename: s });
  }
  const flush = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const fire = async (bag, type) => { for (const f of bag[type] || []) await f({ type }); await flush(); };
  async function advance(ms) {
    const target = now + ms;
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= target && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      timers.delete(next[0]);
      now = next[1].at;
      try { await next[1].fn(); } catch { /* cockpit renders against fake DOM */ }
      await flush();
    }
    now = target;
  }
  return {
    ctx,
    els,
    section,
    mainEl,
    mystiqueGroup,
    html,
    calls,
    htmlWrites,
    scripts,
    count: (cmd) => calls.filter((c) => c.cmd === cmd).length,
    callTimes: (cmd) => calls.filter((c) => c.cmd === cmd).map((c) => c.at),
    async boot() { await fire(listeners.window, "DOMContentLoaded"); },
    async setHidden(h) { document.hidden = h; document.visibilityState = h ? "hidden" : "visible"; await fire(listeners.document, "visibilitychange"); },
    timers: () => [...timers.values()].map((t) => t.at - now),
    async clickRefresh() { for (const f of refreshBtn._l || []) await f({ type: "click" }); await flush(); },
    advance,
    flush,
    now: () => now,
  };
}
