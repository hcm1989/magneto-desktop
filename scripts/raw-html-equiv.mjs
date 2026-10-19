/**
 * v1.34 helper for check-no-raw-html.mjs (E): renders the dht card, the power card and the power sparkline with the
 * REAL src/*.js in the fake-DOM harness and returns each host as markup: the innerHTML strings it was given (v1.33)
 * followed by its built children serialized (v1.34). Same markup ⇒ same DOM. No deps.
 */
import { loadRealMain, makeEl } from "./main-harness.mjs";

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escA = (t) => esc(t).replace(/"/g, "&quot;");
const VOID_SVG = new Set(["path", "circle"]);
export function ser(node) {
  if (!node || !node.tagName) return esc(node && node.textContent != null ? node.textContent : "");
  const tag = node.tagName.toLowerCase();
  const cls = node.className ? ` class="${escA(node.className)}"` : "";
  const at = Object.entries(node.attrs || {}).map(([k, v]) => ` ${k}="${escA(v)}"`).join("");
  if (VOID_SVG.has(tag) && !node.children.length) return `<${tag}${cls}${at}/>`;
  const inner = node.children.length ? node.children.map(ser).join("") : esc(node.textContent || "");
  return `<${tag}${cls}${at}>${inner}</${tag}>`;
}
function host(tag) {
  const log = [];
  const el = makeEl(tag, log);
  el.className = "";
  el._log = log;
  el.classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
  return el;
}
const markup = (el) => el._log.join("") + el.children.map(ser).join("");

/** @param {string} root @param {{temperature_c?: unknown, humidity_pct?: unknown, power_w?: unknown}} [v] */
export async function renderHosts(root, v = {}) {
  const t0 = 1792400000;
  const samples = [[t0, 2400], [t0 + 2, 2410.5], [t0 + 4, 2405], [t0 + 60, 2398]]; // a 56 s gap → path + lone circle
  const h = await loadRealMain(root, {
    invoke: (cmd) => {
      if (cmd === "fetch_sabretooth_dht") return Promise.resolve({ temperature_c: v.temperature_c ?? 21.4, humidity_pct: v.humidity_pct ?? 48 });
      if (cmd === "fetch_mystique_snapshot") return Promise.resolve({ power: { ok: { power_w: v.power_w ?? 2410.5 } } });
      if (cmd === "fetch_mystique_power_history") return Promise.resolve({ now_w: 2398, samples });
      return Promise.reject(`${cmd} not stubbed`);
    },
  });
  for (const [id, tag] of [["dht", "p"], ["power", "p"], ["power-trend-svg", "div"], ["power-trend-lbl", "p"]]) h.els[id] = host(tag);
  await h.boot();
  await h.advance(1000);
  return {
    dht: markup(h.els.dht),
    power: markup(h.els.power),
    spark: markup(h.els["power-trend-svg"]),
    sparkLabel: h.els["power-trend-lbl"].textContent,
    els: h.els,
  };
}
