/**
 * v1.48 — friendly error text for the cockpit cards (window.ErrText). Display only.
 * Rust (lib.rs friendly_net / http_text) is the source of truth; this is the second guard: any text that is not one
 * of the known fixed shapes becomes "<label> unreachable", so no reqwest / serde text or URL reaches a card.
 * Wording = the v1.46 link-health strings (link-health.js UNAUTH / E_TIMEOUT / E_UNREACH / E_BAD, label swapped).
 * Keep-last-good (v1.46 T7): a card that had a good value keeps it, dimmed, for up to KEEP_FAILS failed polls with a
 * muted "<error> · last update HH:MM" line; stale (504) and waiting (503) show at once.
 */
(function () {
  "use strict";
  const UNAUTH = "unauthorized (check MAGNETO_API_TOKEN)";
  const TOKEN_UNSET = "MAGNETO_API_TOKEN is not set";
  const CLIENT = "http client unavailable";
  const KEEP_FAILS = 3;
  const E_TIMEOUT = (label) => label + " timeout";
  const E_UNREACH = (label) => label + " unreachable";
  const E_BAD = (label) => label + " unavailable (bad payload)";
  const E_HTTP = (label, code) => label + " unavailable (HTTP " + code + ")";

  const RAW_RE = /error sending request|error decoding|expected value|reqwest|serde|https?:\/\/| fetch failed:| JSON:| connect timeout$/i;
  const PASS = [
    /^[a-z0-9 _-]{1,40} (unreachable|timeout|unavailable \((bad payload|HTTP \d{3})\))$/,
    /^unauthorized \(check MAGNETO_API_TOKEN\)$/,
    /^MAGNETO_API_TOKEN is not set$/,
    /^http client unavailable$/,
    /^[a-z0-9_]{1,30} stale(: .{1,160}| \(HTTP 504\))$/,
    /^[a-z0-9 -]{1,40} HTTP 504$/,
    /^.{1,160} \(FastAPI 503\)$/,
    /^no [a-z0-9 _-]{1,40} yet$/,
    /^invalid .{1,120}$/,
    /^peak unavailable \([a-z0-9 ()]{1,40}\)$/,
    /^[a-z0-9 -]{1,40} unavailable$/,
  ];

  /** The only text a card, tooltip or header may show for an error value. */
  function safe(e, fallbackLabel) {
    const s = String(e == null ? "" : e).trim();
    if (s && !RAW_RE.test(s) && PASS.some((r) => r.test(s))) return s;
    // legacy / unknown shape: keep the label only, never the rest
    const m = /^([a-z0-9 _-]{1,40}?) (fetch failed|JSON|connect timeout)\b/i.exec(s);
    const label = (m && m[1]) || String(fallbackLabel || "API");
    if (/timed? ?out/i.test(s)) return E_TIMEOUT(label);
    if (/ JSON:|error decoding|expected value|serde/i.test(s)) return E_BAD(label);
    return E_UNREACH(label);
  }

  const state = new WeakMap();
  const pad = (n) => (n < 10 ? "0" : "") + n;
  const hhmm = (d) => pad(d.getHours()) + ":" + pad(d.getMinutes());

  function lineOf(el) {
    const p = el && el.parentNode;
    if (!p || typeof p.insertBefore !== "function") return null;
    const next = el.nextSibling;
    return next && next.className === "err-line" ? next : null;
  }
  function dropLine(el) {
    const l = lineOf(el);
    if (l) el.parentNode.removeChild(l);
  }
  function showLine(el, text) {
    const p = el && el.parentNode;
    if (!p || typeof p.insertBefore !== "function") return;
    let l = lineOf(el);
    if (!l) {
      l = document.createElement("p");
      l.className = "err-line";
      p.insertBefore(l, el.nextSibling);
    }
    l.textContent = text;
  }
  function setCls(el, cls, on) {
    if (el.classList && typeof el.classList.toggle === "function") el.classList.toggle(cls, on);
  }

  /** Success: call right after the fetch resolved, before the card is drawn. */
  function ok(el) {
    if (!el) return;
    const s = state.get(el);
    if (s && s.fails > 0) {
      setCls(el, "kept", false);
      setCls(el, "err", false);
    }
    state.set(el, { at: hhmm(new Date()), fails: 0, good: true });
    dropLine(el);
  }

  /** Keep-last-good only: true (and the muted line shown) while the card had a good value and this is failed poll
   *  1..KEEP_FAILS of a transport-type error (cls "err", not a link-down "HTTP 504"); false = draw the error as before. */
  function keep(el, text, cls) {
    const s = el ? state.get(el) : null;
    if (s && s.good && cls === "err" && !/ HTTP 504$/.test(text) && s.fails < KEEP_FAILS) {
      s.fails++;
      setCls(el, "kept", true);
      setCls(el, "err", true); // group summary / strip say err from the first failed poll
      showLine(el, text + " · last update " + s.at);
      return true;
    }
    if (s) { s.good = false; s.fails = 0; }
    if (el) dropLine(el);
    return false;
  }

  /** Failure: draws the friendly text (or keeps the last good value). cls = main.js errClass(e). Returns the text. */
  function fail(el, e, cls) {
    const t = safe(e, el && el.id);
    if (!el || keep(el, t, cls)) return t;
    el.className = cls;
    el.textContent = t;
    return t;
  }

  window.ErrText = { UNAUTH, TOKEN_UNSET, CLIENT, KEEP_FAILS, E_TIMEOUT, E_UNREACH, E_BAD, E_HTTP, RAW_RE, safe, ok, keep, fail };
})();
