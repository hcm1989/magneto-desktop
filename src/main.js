const { invoke } = window.__TAURI__.core;

// v0.51: the Rust side returns "<leaf> stale: ..." or "<leaf> stale (HTTP 504)" only for the
// magneto-api v0.50 504 on the 6 periodic routes; those get the amber "stale" class, all else stays "err".
const STALE_RE = /^(power_w|voltage_v|current_a|frequency_hz|energy_wh|dht) stale[: ]/;
// v0.66: FastAPI 503 "no <leaf> yet" → grey waiting (lib.rs strings; includes "no status yet")
const WAITING_RE = /^no .+ yet \(FastAPI 503\)$/;
function isWaiting(e) {
  return WAITING_RE.test(String(e));
}

// v1.34: no raw-HTML sinks. Value + unit spans are built with createElement / textContent (same DOM as the
// v1.33 markup strings, so an API value is always literal text, never parsed as markup).
function valueSpans(el, parts) {
  el.replaceChildren(...parts.map(([text, cls]) => {
    const span = document.createElement("span");
    if (cls) span.className = cls;
    span.textContent = text;
    return span;
  }));
}
// v1.34: sparkline SVG nodes via createElementNS / setAttribute (same elements and attributes as the v1.33 markup).
const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of attrs) node.setAttribute(k, v);
  return node;
}


/** v0.70: Events timeline (display-only; not in cardOk/groupSum/strip/ticker). */
const EVENT_KEY_LABEL = {
  mqtt: "mqtt",
  power_w: "Mystique power",
  voltage_v: "Mystique voltage",
  current_a: "Mystique current",
  frequency_hz: "Mystique frequency",
  energy_wh: "Mystique energy",
  dht: "DHT",
  sabretooth: "Sabretooth",
  apocalypse: "Apocalypse",
};

function formatLisbonTime(epochSec, nowMs) {
  nowMs = nowMs || Date.now();
  const d = new Date(epochSec * 1000);
  const tz = "Europe/Lisbon";
  const hm = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  const dayFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    day: "2-digit",
    month: "short",
  });
  const today = dayFmt.format(new Date(nowMs));
  const that = dayFmt.format(d);
  return today === that ? hm : that + " " + hm;
}

function formatDur(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return "<1 min";
  const mins = Math.floor(s / 60);
  if (mins < 60) return mins + " min";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? h + " h " + m + " min" : h + " h";
}

function pairEventLines(events, nowMs) {
  nowMs = nowMs || Date.now();
  const bad = { down: 1, stale: 1, offline: 1 };
  const goodFor = { down: "up", stale: "fresh", offline: "online" };
  const used = {};
  const lines = [];
  for (let i = 0; i < events.length && lines.length < 20; i++) {
    const e = events[i];
    if (!bad[e.state]) continue;
    const label = EVENT_KEY_LABEL[e.key] || e.key;
    const t0 = formatLisbonTime(e.t, nowMs);
    const want = goodFor[e.state];
    let pairIdx = -1;
    for (let j = 0; j < i; j++) {
      if (used[j]) continue;
      const p = events[j];
      if (p.key === e.key && p.state === want) {
        pairIdx = j;
        break;
      }
    }
    if (pairIdx >= 0) {
      used[i] = 1;
      used[pairIdx] = 1;
      const p = events[pairIdx];
      const t1 = formatLisbonTime(p.t, nowMs);
      const dur =
        typeof p.dur_s === "number" ? formatDur(p.dur_s) : formatDur(p.t - e.t);
      const endWord =
        e.state === "down" ? "up" : e.state === "stale" ? "fresh" : "online";
      lines.push(t0 + " " + label + " " + e.state + " · " + t1 + " " + endWord + " (" + dur + ")");
    } else {
      used[i] = 1;
      const ongoing = formatDur(nowMs / 1000 - e.t);
      lines.push(t0 + " " + label + " " + e.state + " · ongoing " + ongoing);
    }
  }
  return lines;
}

function renderEventsPanel(result) {
  const list = document.getElementById("events-list");
  const empty = document.getElementById("events-empty");
  if (!list) return;
  const nowMs = Date.now();
  if (!result || result.error) {
    const err = result && result.error ? String(result.error) : "no events yet";
    const is503 = /no events yet/i.test(err);
    if (!is503 && ErrText.keep(list, err, "err")) { // v1.48 keep-last-good (Q8): the list stays, the header says why
      setGroupOpen("Events", true, err, "grey");
      return;
    }
    list.replaceChildren();
    if (empty) {
      empty.style.display = "";
      empty.className = "err";
      empty.textContent = is503 ? "no events yet" : err;
    }
    setGroupOpen("Events", true, is503 ? "no events yet" : err, "grey");
    return;
  }
  ErrText.ok(list);
  const lines = pairEventLines(result.events || [], nowMs);
  const faultStates = { down: 1, stale: 1, offline: 1 };
  const recent = (result.events || []).filter(
    (e) => faultStates[e.state] && nowMs / 1000 - e.t <= 3600,
  );
  list.replaceChildren();
  for (const line of lines) {
    const li = document.createElement("li");
    li.style.marginBottom = "0.35rem";
    li.textContent = line;
    list.appendChild(li);
  }
  if (empty) {
    if (lines.length) {
      empty.style.display = "none";
    } else {
      empty.style.display = "";
      empty.className = "err";
      empty.textContent = "quiet · since " + formatLisbonTime(result.boot_t, nowMs);
    }
  }
  if (recent.length === 0) {
    setGroupOpen(
      "Events",
      true,
      "quiet · since " + formatLisbonTime(result.boot_t, nowMs),
      "grey",
    );
  } else {
    setGroupOpen(
      "Events",
      false,
      recent.length + " fault" + (recent.length === 1 ? "" : "s") + " · 1h",
      "plain",
    );
  }
}

/** v0.69: power sparkline (display-only; not in cardOk/groupSum/strip/ticker). */
function renderPowerTrend(samples, muted, now_w) {
  const svgHost = document.getElementById("power-trend-svg");
  const lbl = document.getElementById("power-trend-lbl");
  if (!svgHost || !lbl) return;
  if (!samples || !samples.length) {
    svgHost.replaceChildren();
    return;
  }
  const GAP = 30;
  const W = 280;
  const H = 32;
  const pad = 2;
  const ts = samples.map((s) => s[0]);
  const ws = samples.map((s) => s[1]);
  const t0 = Math.min.apply(null, ts);
  const t1 = Math.max.apply(null, ts);
  const ymin = Math.min.apply(null, ws);
  const ymax = Math.max.apply(null, ws);
  const dx = t1 - t0 || 1;
  const dy = ymax - ymin || 1;
  const xOf = (t) => pad + ((t - t0) / dx) * (W - 2 * pad);
  const yOf = (w) => H - pad - ((w - ymin) / dy) * (H - 2 * pad);
  const segs = [];
  let cur = [samples[0]];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i][0] - samples[i - 1][0] > GAP) {
      segs.push(cur);
      cur = [samples[i]];
    } else cur.push(samples[i]);
  }
  segs.push(cur);
  const stroke = muted ? "#6b7280" : "#6ee7a8";
  const parts = segs.map((s) => {
    if (s.length === 1) {
      return svgEl("circle", [["cx", xOf(s[0][0]).toFixed(1)], ["cy", yOf(s[0][1]).toFixed(1)], ["r", "1.5"], ["fill", stroke]]);
    }
    const d = s
      .map((pt, i) => (i === 0 ? "M" : "L") + xOf(pt[0]).toFixed(1) + "," + yOf(pt[1]).toFixed(1))
      .join(" ");
    return svgEl("path", [["d", d], ["fill", "none"], ["stroke", stroke], ["stroke-width", "1"]]);
  });
  const svg = svgEl("svg", [["xmlns", SVG_NS], ["viewBox", "0 0 " + W + " " + H], ["width", "100%"], ["height", String(H)], ["aria-hidden", "true"]]);
  for (const part of parts) svg.appendChild(part);
  svgHost.replaceChildren(svg);
  svgHost.classList.toggle("is-muted", !!muted);
  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  // v0.72.1: API now_w may be null → em dash
  const nowTxt = now_w === null || now_w === undefined ? "—" : fmt(now_w);
  lbl.className = "power-trend-lbl";
  lbl.textContent =
    "min " +
    fmt(ymin) +
    " W · max " +
    fmt(ymax) +
    " W · now " +
    nowTxt +
    " W";
}

function errClass(e) {
  // precedence: stale (amber) > waiting (grey) > err (red)
  if (STALE_RE.test(String(e))) return "stale";
  if (isWaiting(e)) return "waiting";
  return "err";
}

/** v0.68: group header summary text + tone. err/stale > waiting > ok. */
function groupSum(cardIds, opts) {
  opts = opts || {};
  if (opts.mode === "health") {
    const hOk = opts.healthOk;
    if (!hOk) return { text: "err", tone: "red" };
    const mqtt = opts.mqtt || "n/a";
    const text = "ok · mqtt " + mqtt;
    if (mqtt === "down" || String(mqtt).startsWith("down")) return { text, tone: "red" };
    if (mqtt !== "up") return { text, tone: "grey" };
    return { text, tone: "plain" };
  }

  function classify(id) {
    const el = document.getElementById(id);
    if (!el) return "err";
    if (el.classList.contains("stale")) return "stale";
    if (el.classList.contains("waiting")) return "waiting";
    if (el.classList.contains("err")) return "err";
    // ok / watts / off / online-ish — treat as ok if cardOk
    if (cardOk(id)) return "ok";
    return "err";
  }

  if (opts.mode === "single") {
    const c = classify(cardIds[0]);
    if (c === "ok") return { text: opts.allOkText || "ok", tone: "plain" };
    if (c === "waiting") return { text: "waiting", tone: "grey" };
    return { text: "err", tone: "red" };
  }

  let okN = 0, staleN = 0, waitN = 0, errN = 0;
  for (const id of cardIds) {
    const c = classify(id);
    if (c === "ok") okN++;
    else if (c === "stale") staleN++;
    else if (c === "waiting") waitN++;
    else errN++;
  }
  const hardN = errN + staleN;
  const n = cardIds.length;

  if (hardN > 0) {
    if (opts.mystique && staleN === hardN && errN === 0) {
      return { text: okN + " ok · " + staleN + " stale", tone: "amber" };
    }
    if (opts.mode === "sentinel") {
      if (okN === 0 && hardN === n) return { text: "0 ok", tone: "red" };
      return { text: okN + " ok · " + hardN + " err", tone: "amber" };
    }
    return { text: okN + " ok · " + hardN + " err", tone: "red" };
  }
  if (waitN > 0) {
    return { text: okN + " ok · " + waitN + " waiting", tone: "grey" };
  }
  return { text: opts.allOkText || okN + " ok", tone: "plain" };
}

// v0.56 mission strip (no extra GETs; v0.62 Sentinel; v0.64 order MQTT·Mystique·Sabretooth·Sentinel·Apocalypse)
const C_GREEN = "#6ee7a8";
const C_AMBER = "#f0d78c";
const C_RED = "#f0a8a8";
const C_GREY = "#6b7280";

// v0.58/v0.62: track strip colors; silent-cockpit when all five are pure green
const stripColor = {
  "ms-mqtt": null,
  "ms-myst": null,
  "ms-sabre": null,
  "ms-sent": null,
  "ms-apo": null,
};

function updateSilentCockpit() {
  // v0.64: still all five by id (order irrelevant)
  const silent =
    stripColor["ms-mqtt"] === C_GREEN &&
    stripColor["ms-myst"] === C_GREEN &&
    stripColor["ms-sabre"] === C_GREEN &&
    stripColor["ms-sent"] === C_GREEN &&
    stripColor["ms-apo"] === C_GREEN;
  const main = document.querySelector("main");
  if (main) main.classList.toggle("silent-cockpit", silent);
}

// v0.61: optional title = native tooltip (hover / long-press); omit → keep prior title
function setMissionLight(id, color, value, title) {
  const root = document.getElementById(id);
  if (!root) return;
  const dot = root.querySelector(".dot");
  const val = root.querySelector(".mval");
  if (dot) {
    dot.style.background = color;
    dot.style.boxShadow = "0 0 8px " + color;
    // v0.59: pulse only amber/red (not green/grey loading/n/a)
    dot.classList.toggle("breath", color === C_AMBER || color === C_RED);
  }
  if (val) {
    val.style.color = color;
    val.textContent = value;
  }
  if (title !== undefined) {
    root.title = title;
  }
  if (id in stripColor) {
    stripColor[id] = color;
    updateSilentCockpit();
    updateFaultTicker(); // v0.65
  }
}

function setMissionLoading() {
  setMissionLight("ms-mqtt", C_GREY, "…", "…");
  setMissionLight("ms-myst", C_GREY, "…", "…");
  setMissionLight("ms-sabre", C_GREY, "…", "…");
  setMissionLight("ms-sent", C_GREY, "…", "…");
  setMissionLight("ms-apo", C_GREY, "…", "…");
  setCockpitDim(false); // loading: do not dim until mqtt === "down"
}

// v0.62/v0.66: Sentinel rollup — err > waiting > ok (ON/OFF/OPEN/CLOSED are not faults)
function cardWaiting(id) {
  const el = document.getElementById(id);
  return !!(el && el.classList.contains("waiting"));
}
function setSentinelStrip(okN, waitN, errN) {
  let color, value;
  if (okN === 24) {
    color = C_GREEN;
    value = "24 ok";
  } else if (errN > 0) {
    if (errN === 24) {
      color = C_RED;
      value = "0 ok";
    } else {
      color = C_AMBER;
      value = okN + " ok · " + errN + " err";
    }
  } else {
    color = C_GREY;
    value = okN + " ok · " + waitN + " waiting";
  }
  // tip keeps full value; ticker shortens via updateFaultTicker
  setMissionLight("ms-sent", color, value, value);
}

// v0.65: muted ticker under strip from non-green lights (outside #cockpit-cards).
// Hide while any light is still loading (…). Sentinel partial → "N err"; all-fail → "0 ok".
// v0.67: ticker items as buttons; skip DOM rebuild when list unchanged; restore focus by data-group.
let faultTickerSig = "";
let faultTickerWired = false;

function wireFaultTickerClicks() {
  const ticker = document.getElementById("fault-ticker");
  if (!ticker || faultTickerWired) return;
  faultTickerWired = true;
  ticker.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest("button[data-group]") : null;
    if (!btn || !ticker.contains(btn)) return;
    forceOpenGroup(btn.getAttribute("data-group"));
  });
}

function updateFaultTicker() {
  const order = ["ms-mqtt", "ms-myst", "ms-sabre", "ms-sent", "ms-apo"];
  const items = []; // {label, group, tone}
  for (const id of order) {
    const el = document.getElementById(id);
    if (!el) continue;
    const val = stripVal(id);
    if (val === "…") {
      const ticker = document.getElementById("fault-ticker");
      if (ticker) {
        ticker.hidden = true;
        ticker.replaceChildren();
      }
      faultTickerSig = "";
      return;
    }
    if (stripColor[id] === C_GREEN) continue;
    let short = val;
    if (id === "ms-sent") {
      const errM = val.match(/(\d+)\s+err/);
      const waitM = val.match(/(\d+)\s+waiting/);
      if (errM) short = errM[1] + " err";
      else if (waitM) short = waitM[1] + " waiting";
    }
    const name = el.querySelector(".mlbl");
    const lightName = name ? name.textContent.trim() : id;
    const group = groupForLightId(id);
    items.push({
      label: lightName + " " + short,
      group: group || "",
      tone: stripColor[id] || "",
    });
  }
  const ticker = document.getElementById("fault-ticker");
  if (!ticker) return;
  wireFaultTickerClicks();
  if (items.length === 0) {
    ticker.hidden = true;
    ticker.replaceChildren();
    faultTickerSig = "";
    return;
  }
  const sig = items.map((it) => it.group + "\0" + it.label + "\0" + it.tone).join("\n");
  if (sig === faultTickerSig) return; // Q2: skip unchanged rebuild
  const active = document.activeElement;
  const keepGroup =
    active && ticker.contains(active) && active.getAttribute
      ? active.getAttribute("data-group")
      : null;
  faultTickerSig = sig;
  ticker.hidden = false;
  ticker.replaceChildren();
  items.forEach((it, i) => {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "fault-ticker-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = " · ";
      ticker.appendChild(sep);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fault-ticker-btn";
    btn.setAttribute("data-group", it.group);
    if (it.tone) btn.setAttribute("data-tone", it.tone);
    btn.textContent = it.label;
    ticker.appendChild(btn);
  });
  if (keepGroup) {
    const btn = ticker.querySelector('button[data-group="' + keepGroup + '"]');
    if (btn) btn.focus();
  }
}

// v0.57: dim #cockpit-cards only when health.mqtt === "down" (strip/toolbar stay outside)
function setCockpitDim(on) {
  const el = document.getElementById("cockpit-cards");
  if (!el) return;
  el.classList.toggle("dim", !!on);
}

// v0.60: collapse clear groups; open on strip amber/red or card err/stale
function cardOk(id) {
  const el = document.getElementById(id);
  if (!el) return false;
  // v0.66: waiting is not clear (group stays open)
  return (
    !el.classList.contains("err") &&
    !el.classList.contains("stale") &&
    !el.classList.contains("waiting")
  );
}

function stripVal(id) {
  const root = document.getElementById(id);
  const val = root && root.querySelector(".mval");
  return val ? val.textContent.trim() : "";
}

// v0.63: strip click can pin a group open until user closes summary
const pinnedOpen = new Set();
// v0.77: mirror React prop-diff — only write g.open when desired changes (edge-triggered)
const lastDesired = new Map();

function setGroupOpen(name, clear, summary, tone) {
  const g = document.querySelector('.mg-group[aria-label="' + name + '"]');
  if (!g) return;
  const desired = pinnedOpen.has(name) || !clear;
  if (lastDesired.get(name) !== desired) {
    g.open = desired;
    lastDesired.set(name, desired);
  }
  const sum = g.querySelector(".mg-sum");
  if (sum) {
    sum.textContent = summary;
    sum.className =
      "mg-sum" + (tone && tone !== "plain" ? " sum-" + tone : "");
  }
}

function groupForLightId(id) {
  if (id === "ms-mqtt") return "Health";
  if (id === "ms-sabre") return "Sabretooth";
  if (id === "ms-myst") return "Mystique";
  if (id === "ms-apo") return "Apocalypse";
  if (id === "ms-sent") return "Sentinel";
  return null;
}

function forceOpenGroup(name) {
  if (!name) return;
  pinnedOpen.add(name);
  const g = document.querySelector('.mg-group[aria-label="' + name + '"]');
  if (!g) return;
  g.open = true;
  lastDesired.set(name, true); // keep edge state in sync with strip/fault pin
  g.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

function wireStripClicks() {
  const ids = ["ms-mqtt", "ms-myst", "ms-sabre", "ms-sent", "ms-apo"]; // v0.64 visual order
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    const go = () => forceOpenGroup(groupForLightId(id));
    el.addEventListener("click", go);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        go();
      }
    });
  }
  for (const g of document.querySelectorAll("details.mg-group")) {
    g.addEventListener("toggle", () => {
      const name = g.getAttribute("aria-label");
      if (name && !g.open) pinnedOpen.delete(name);
    });
  }
}

function updateGroupCollapse() {
  const mqttColor = stripColor["ms-mqtt"];
  const sabreColor = stripColor["ms-sabre"];
  const mystColor = stripColor["ms-myst"];
  const apoColor = stripColor["ms-apo"];

  // Health: clear if health ok AND mqtt up|n/a (not down/err)
  const healthOk = cardOk("health");
  const healthClear = healthOk && mqttColor !== C_RED; // green up or grey n/a
  const mqttVal = stripVal("ms-mqtt");
  // map strip "down Ns" → tone red; sum text stays "ok · mqtt down" (no seconds) when health ok
  let mqttForSum = "n/a";
  if (mqttVal === "up") mqttForSum = "up";
  else if (mqttVal === "err") mqttForSum = "err";
  else if (mqttVal.startsWith("down")) mqttForSum = "down";
  else if (mqttVal && mqttVal !== "…") mqttForSum = mqttVal;
  const healthGS = groupSum([], {
    mode: "health",
    healthOk: healthOk,
    mqtt: healthOk ? mqttForSum : null,
  });
  // Preserve exact prior text: ok · mqtt <strip short> when ok (incl. down Ns from strip)
  const healthText = healthOk ? "ok · mqtt " + mqttVal : "err";
  setGroupOpen("Health", healthClear, healthText, healthGS.tone);

  const mystIds = ["power", "voltage", "current", "frequency", "energy"];
  const mystOkN = mystIds.filter(cardOk).length, contHost = document.getElementById("mystique-continuity"), contPresent = !!(contHost && contHost.id === "mystique-continuity"), contWaiting = !!(contPresent && contHost.classList.contains("waiting")), contFault = !!(contPresent && !cardOk("mystique-continuity") && !contWaiting);
  const mystClear = mystColor === C_GREEN && mystOkN === 5 && !contFault && !contWaiting;
  const mystGS = groupSum(mystIds, {
    mode: "multi",
    mystique: true,
    allOkText: "5 ok · fresh",
  });
  setGroupOpen("Mystique", mystClear, contFault ? "err" : mystGS.text, contFault ? "red" : continuityGroupTone(contHost, mystGS.tone));

  const sabreIds = ["status", "dht"];
  const sabreOkN = sabreIds.filter(cardOk).length;
  const sabreClear = sabreColor === C_GREEN && sabreOkN === 2;
  const sabreGS = groupSum(sabreIds, {
    mode: "multi",
    allOkText: "2 ok · online",
  });
  setGroupOpen("Sabretooth", sabreClear, sabreGS.text, sabreGS.tone);

  const sentIds = [
    "door", "manual", "auto", "cmd230v",
    "d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8", "d9", "kb",
    "k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k9", "id1",
  ];
  const sentOkN = sentIds.filter(cardOk).length;
  const sentWaitN = sentIds.filter(cardWaiting).length;
  const sentErrN = 24 - sentOkN - sentWaitN;
  setSentinelStrip(sentOkN, sentWaitN, sentErrN); // v0.62/v0.66
  const sentClear = sentOkN === 24; // == ms-sent green
  const sentGS = groupSum(sentIds, {
    mode: "sentinel",
    allOkText: "24 ok",
  });
  setGroupOpen("Sentinel", sentClear, sentGS.text, sentGS.tone);

  const apoOk = cardOk("apocalypse");
  const apoClear = apoColor === C_GREEN && apoOk;
  const apoGS = groupSum(["apocalypse"], {
    mode: "single",
    allOkText: "ok · online",
  });
  setGroupOpen("Apocalypse", apoClear, apoGS.text, apoGS.tone);
}

async function load() {
  setMissionLoading();
  // v1.11: ONE snapshot invoke per render feeds the 25 Sabretooth cards (same Ok / Err per card as the
  // single-route commands; no timer, no extra listener). textContent only, as before.
  const snap = invoke("fetch_sentinel_snapshot");
  const pick = (k) => snap.then((s) => {
    const r = s && s[k];
    if (!r || "err" in r) throw r ? r.err : `invalid ${k} payload`;
    return r.ok;
  });
  // v1.14: ONE Mystique snapshot invoke per render feeds the five Mystique cards (same Ok / Err per card as the
  // single-route commands; no timer, no extra listener). 9 invokes per render instead of 13.
  const msnap = invoke("fetch_mystique_snapshot");
  const mpick = (k) => msnap.then((s) => {
    const r = s && s[k];
    if (!r || "err" in r) throw r ? r.err : `invalid ${k} payload`;
    return r.ok;
  });
  // v1.20: ONE energy snapshot invoke per render (GET /telemetry/mystique/energy/snapshot?days=1) feeds Energy today and
  // the hours strip (same Ok / Err as the kept single commands; no timer, no extra listener). 8 invokes per render instead of 9.
  const esnap = invoke("fetch_mystique_energy_snapshot");
  const epick = (k) => esnap.then((s) => {
    const r = s && s[k];
    if (!r || "err" in r) throw r ? r.err : `invalid ${k} payload`;
    return r.ok;
  });
  const healthEl = document.getElementById("health");
  const powerEl = document.getElementById("power");
  const statusEl = document.getElementById("status");
  const dhtEl = document.getElementById("dht");
  const doorEl = document.getElementById("door");
  const manualEl = document.getElementById("manual");
  const autoEl = document.getElementById("auto");
  const cmd230vEl = document.getElementById("cmd230v");
  const apocalypseEl = document.getElementById("apocalypse");
  const voltageEl = document.getElementById("voltage");
  const currentEl = document.getElementById("current");
  const frequencyEl = document.getElementById("frequency");
  const energyEl = document.getElementById("energy");
  const energyTodayEl = document.getElementById("energy-today");
  const d1El = document.getElementById("d1");
  const d2El = document.getElementById("d2");
  const d3El = document.getElementById("d3");
  const d4El = document.getElementById("d4");
  const d5El = document.getElementById("d5");
  const d6El = document.getElementById("d6");
  const d7El = document.getElementById("d7");
  const d8El = document.getElementById("d8");
  const d9El = document.getElementById("d9");
  const kbEl = document.getElementById("kb");
  const k1El = document.getElementById("k1");
  const k2El = document.getElementById("k2");
  const k3El = document.getElementById("k3");
  const k4El = document.getElementById("k4");
  const k5El = document.getElementById("k5");
  const k6El = document.getElementById("k6");
  const k7El = document.getElementById("k7");
  const k8El = document.getElementById("k8");
  const k9El = document.getElementById("k9");
  const id1El = document.getElementById("id1");

  // v0.47: start all 33 cards at once; each block catches its own error, so one slow card never blocks the others.
  const tasks = [];
  // v0.92: near-limit inputs come from this load's own fetches (no extra invoke)
  const near = { power_ok: false, now_w: null, samples: [], v_ok: false, voltage_v: null, i_ok: false, current_a: null };

  tasks.push((async () => {
  try {
    const health = await invoke("fetch_health");
    ErrText.ok(healthEl);
    healthEl.className = "ok";
    healthEl.textContent = health.status;
    if (health.mqtt === "up") {
      setMissionLight("ms-mqtt", C_GREEN, "up", "up");
      setCockpitDim(false);
    } else if (health.mqtt === "down") {
      const n = health.mqtt_down_for_s;
      const tip =
        typeof n === "number" ? "down " + Math.round(n) + "s" : "down";
      setMissionLight("ms-mqtt", C_RED, tip, tip);
      setCockpitDim(true);
    } else {
      // grace <= 0: no mqtt field → grey n/a (do not fake green); do not dim
      setMissionLight("ms-mqtt", C_GREY, "n/a", "n/a");
      setCockpitDim(false);
    }
  } catch (e) {
    ErrText.fail(healthEl, e, errClass(e));
    setMissionLight("ms-mqtt", C_RED, "err", ErrText.safe(e, "health"));
    setCockpitDim(false); // health err: do not dim
  }
  })());

  tasks.push((async () => {
  let powerMuted = false;
  try {
    const power = await mpick("power");
    near.power_ok = true; // 200 only — a 504 (link / 12 s TTL) lands in catch: never warn on stale
    ErrText.ok(powerEl);
    powerEl.className = "watts";
    valueSpans(powerEl, [[`${power.power_w}`], ["W", "unit"]]);
    // v0.74: €/h via createElement/textContent (never extend W innerHTML)
    const eurh = formatPowerEurPerHour(power.power_w);
    if (eurh != null) {
      const line = document.createElement("span");
      line.className = "unit";
      line.style.display = "block";
      line.style.margin = "0.2rem 0 0";
      line.style.fontSize = "0.95rem";
      line.textContent = eurh;
      line.title = powerEurPerHourTooltip();
      powerEl.appendChild(line);
    }
    setMissionLight("ms-myst", C_GREEN, "fresh", "fresh");
  } catch (e) {
    ErrText.fail(powerEl, e, errClass(e));
    powerMuted = true;
    const cls = errClass(e);
    if (cls === "stale") {
      setMissionLight("ms-myst", C_AMBER, "stale", ErrText.safe(e, "power"));
    } else if (cls === "waiting") {
      setMissionLight("ms-myst", C_GREY, "waiting", "waiting");
    } else {
      setMissionLight("ms-myst", C_RED, "err", ErrText.safe(e, "power"));
    }
  }
  // v0.91: peak line follows the power card's muted state (re-render only, no fetch)
  peakMuted = powerMuted;
  renderPowerPeak();
  // v0.69: sparkline after power so muted matches the power card (display-only)
  const trendLbl = document.getElementById("power-trend-lbl");
  try {
    const hist = await invoke("fetch_mystique_power_history");
    ErrText.ok(trendLbl);
    near.now_w = hist.now_w;
    near.samples = Array.isArray(hist.samples) ? hist.samples : [];
    renderPowerTrend(hist.samples, powerMuted, hist.now_w);
  } catch (e) {
    const svgHost = document.getElementById("power-trend-svg");
    if (svgHost) {
      svgHost.replaceChildren();
      svgHost.classList.remove("is-muted");
    }
    if (trendLbl) {
      ErrText.fail(trendLbl, e, errClass(e));
    }
  }
  })());

  tasks.push((async () => {
  try {
    const st = await pick("status");
    ErrText.ok(statusEl);
    statusEl.className = st.status === "online" ? "ok" : "off";
    statusEl.textContent = st.status;
    if (st.status === "online") {
      setMissionLight("ms-sabre", C_GREEN, "online", "online");
    } else {
      setMissionLight("ms-sabre", C_AMBER, "offline", "offline");
    }
  } catch (e) {
    ErrText.fail(statusEl, e, errClass(e));
    if (isWaiting(e)) {
      setMissionLight("ms-sabre", C_GREY, "waiting", "waiting");
    } else {
      setMissionLight("ms-sabre", C_RED, "err", ErrText.safe(e, "status"));
    }
  }
  })());

  tasks.push((async () => {
  try {
    const dht = await invoke("fetch_sabretooth_dht");
    ErrText.ok(dhtEl);
    dhtEl.className = "dht";
    valueSpans(dhtEl, [[`${dht.temperature_c}`], ["°C", "unit"], ["·", "sep"], [`${dht.humidity_pct}`], ["%", "unit"]]);
  } catch (e) {
    ErrText.fail(dhtEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const door = await pick("door");
    ErrText.ok(doorEl);
    doorEl.className = door.door === "CLOSED" ? "ok" : "warn";
    doorEl.textContent = door.door;
  } catch (e) {
    ErrText.fail(doorEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const manual = await pick("manual");
    ErrText.ok(manualEl);
    manualEl.className = manual.manual === "ON" ? "ok" : "off";
    manualEl.textContent = manual.manual;
  } catch (e) {
    ErrText.fail(manualEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const auto = await pick("auto");
    ErrText.ok(autoEl);
    autoEl.className = auto.auto === "ON" ? "ok" : "off";
    autoEl.textContent = auto.auto;
  } catch (e) {
    ErrText.fail(autoEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const cmd = await pick("cmd-230v");
    ErrText.ok(cmd230vEl);
    cmd230vEl.className = cmd.cmd_230v === "ON" ? "ok" : "off";
    cmd230vEl.textContent = cmd.cmd_230v;
  } catch (e) {
    ErrText.fail(cmd230vEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const ap = await invoke("fetch_apocalypse_status");
    ErrText.ok(apocalypseEl);
    apocalypseEl.className = ap.status === "online" ? "ok" : "off";
    apocalypseEl.textContent = ap.status;
    if (ap.status === "online") {
      setMissionLight("ms-apo", C_GREEN, "online", "online");
    } else {
      setMissionLight("ms-apo", C_AMBER, "offline", "offline");
    }
  } catch (e) {
    ErrText.fail(apocalypseEl, e, errClass(e));
    if (isWaiting(e)) {
      setMissionLight("ms-apo", C_GREY, "waiting", "waiting");
    } else {
      setMissionLight("ms-apo", C_RED, "err", ErrText.safe(e, "apocalypse status"));
    }
  }
  })());

  tasks.push((async () => {
  try {
    const v = await mpick("voltage");
    ErrText.ok(voltageEl);
    near.v_ok = true;
    near.voltage_v = v.voltage_v;
    voltageEl.className = "watts";
    valueSpans(voltageEl, [[`${v.voltage_v.toFixed(2)}`], ["V", "unit"]]);
  } catch (e) {
    ErrText.fail(voltageEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const v = await mpick("current");
    ErrText.ok(currentEl);
    near.i_ok = true;
    near.current_a = v.current_a;
    currentEl.className = "watts";
    valueSpans(currentEl, [[`${v.current_a.toFixed(3)}`], ["A", "unit"]]);
  } catch (e) {
    ErrText.fail(currentEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const v = await mpick("frequency");
    ErrText.ok(frequencyEl);
    frequencyEl.className = "watts";
    valueSpans(frequencyEl, [[`${v.frequency_hz.toFixed(2)}`], ["Hz", "unit"]]);
  } catch (e) {
    ErrText.fail(frequencyEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const v = await mpick("energy");
    ErrText.ok(energyEl);
    energyEl.className = "watts";
    valueSpans(energyEl, [[`${v.energy_kwh.toFixed(3)}`], ["kWh", "unit"]]);
  } catch (e) {
    ErrText.fail(energyEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const v = await epick("today");
    ErrText.ok(energyTodayEl);
    energyTodayEl.className = "watts";
    energyTodayEl.replaceChildren();
    // v0.95: each value is a nowrap token; a plain space text node between tokens is the only wrap point
    const main = document.createElement("span");
    main.setAttribute("data-today-token", "today");
    main.style.whiteSpace = "nowrap";
    main.textContent = "Today " + Number(v.today_kwh).toFixed(1) + " kWh";
    energyTodayEl.appendChild(main);
    if (v.yesterday_kwh != null) {
      const y = document.createElement("span");
      y.className = "unit";
      y.setAttribute("data-today-token", "yesterday");
      y.style.whiteSpace = "nowrap";
      let yt = "· yesterday " + Number(v.yesterday_kwh).toFixed(1) + " kWh";
      if (v.yesterday_partial) yt += " (partial)";
      y.textContent = yt;
      energyTodayEl.appendChild(document.createTextNode(" "));
      energyTodayEl.appendChild(y);
    }
    if (v.partial && v.since) {
      const s = document.createElement("span");
      s.className = "unit";
      s.setAttribute("data-today-token", "since");
      s.style.whiteSpace = "nowrap";
      s.textContent = "· counting since " + String(v.since);
      energyTodayEl.appendChild(document.createTextNode(" "));
      energyTodayEl.appendChild(s);
    }
  } catch (e) {
    ErrText.fail(energyTodayEl, e, errClass(e));
  }
  // v0.81 hours strip — never breaks Energy today card
  const hoursHost = document.getElementById("energy-hours");
  try {
    const h = await epick("hours");
    if (window.HoursBars && hoursHost) {
      window.HoursBars.renderStrip(hoursHost, window.HoursBars.buildBarModel(h));
    }
  } catch (he) {
    if (window.HoursBars && hoursHost) {
      window.HoursBars.renderStrip(
        hoursHost,
        window.HoursBars.buildBarModel(null, { message: "hours unavailable" }),
      );
    }
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d1");
    ErrText.ok(d1El);
    d1El.className = d.d1 === "ON" ? "ok" : "off";
    d1El.textContent = d.d1;
  } catch (e) {
    ErrText.fail(d1El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d2");
    ErrText.ok(d2El);
    d2El.className = d.d2 === "ON" ? "ok" : "off";
    d2El.textContent = d.d2;
  } catch (e) {
    ErrText.fail(d2El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d3");
    ErrText.ok(d3El);
    d3El.className = d.d3 === "ON" ? "ok" : "off";
    d3El.textContent = d.d3;
  } catch (e) {
    ErrText.fail(d3El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d4");
    ErrText.ok(d4El);
    d4El.className = d.d4 === "ON" ? "ok" : "off";
    d4El.textContent = d.d4;
  } catch (e) {
    ErrText.fail(d4El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d5");
    ErrText.ok(d5El);
    d5El.className = d.d5 === "ON" ? "ok" : "off";
    d5El.textContent = d.d5;
  } catch (e) {
    ErrText.fail(d5El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d6");
    ErrText.ok(d6El);
    d6El.className = d.d6 === "ON" ? "ok" : "off";
    d6El.textContent = d.d6;
  } catch (e) {
    ErrText.fail(d6El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d7");
    ErrText.ok(d7El);
    d7El.className = d.d7 === "ON" ? "ok" : "off";
    d7El.textContent = d.d7;
  } catch (e) {
    ErrText.fail(d7El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d8");
    ErrText.ok(d8El);
    d8El.className = d.d8 === "ON" ? "ok" : "off";
    d8El.textContent = d.d8;
  } catch (e) {
    ErrText.fail(d8El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("d9");
    ErrText.ok(d9El);
    d9El.className = d.d9 === "ON" ? "ok" : "off";
    d9El.textContent = d.d9;
  } catch (e) {
    ErrText.fail(d9El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("kb");
    ErrText.ok(kbEl);
    kbEl.className = d.kb === "ON" ? "ok" : "off";
    kbEl.textContent = d.kb;
  } catch (e) {
    ErrText.fail(kbEl, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k1");
    ErrText.ok(k1El);
    k1El.className = d.k1 === "ON" ? "ok" : "off";
    k1El.textContent = d.k1;
  } catch (e) {
    ErrText.fail(k1El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k2");
    ErrText.ok(k2El);
    k2El.className = d.k2 === "ON" ? "ok" : "off";
    k2El.textContent = d.k2;
  } catch (e) {
    ErrText.fail(k2El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k3");
    ErrText.ok(k3El);
    k3El.className = d.k3 === "ON" ? "ok" : "off";
    k3El.textContent = d.k3;
  } catch (e) {
    ErrText.fail(k3El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k4");
    ErrText.ok(k4El);
    k4El.className = d.k4 === "ON" ? "ok" : "off";
    k4El.textContent = d.k4;
  } catch (e) {
    ErrText.fail(k4El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k5");
    ErrText.ok(k5El);
    k5El.className = d.k5 === "ON" ? "ok" : "off";
    k5El.textContent = d.k5;
  } catch (e) {
    ErrText.fail(k5El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k6");
    ErrText.ok(k6El);
    k6El.className = d.k6 === "ON" ? "ok" : "off";
    k6El.textContent = d.k6;
  } catch (e) {
    ErrText.fail(k6El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k7");
    ErrText.ok(k7El);
    k7El.className = d.k7 === "ON" ? "ok" : "off";
    k7El.textContent = d.k7;
  } catch (e) {
    ErrText.fail(k7El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k8");
    ErrText.ok(k8El);
    k8El.className = d.k8 === "ON" ? "ok" : "off";
    k8El.textContent = d.k8;
  } catch (e) {
    ErrText.fail(k8El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("k9");
    ErrText.ok(k9El);
    k9El.className = d.k9 === "ON" ? "ok" : "off";
    k9El.textContent = d.k9;
  } catch (e) {
    ErrText.fail(k9El, e, errClass(e));
  }
  })());

  tasks.push((async () => {
  try {
    const d = await pick("id1");
    ErrText.ok(id1El);
    id1El.className = d.id1 === "ON" ? "ok" : "off";
    id1El.textContent = d.id1;
  } catch (e) {
    ErrText.fail(id1El, e, errClass(e));
  }
  })());


  // v0.70: Events (display-only)
  tasks.push((async () => {
    try {
      const ev = await invoke("fetch_events");
      renderEventsPanel(ev);
    } catch (e) {
      renderEventsPanel({ error: ErrText.safe(e, "events") });
    }
  })());

  await Promise.allSettled(tasks);
  applyNearLimit(near);
  updateGroupCollapse();
}


// v0.76: bill-check card — textContent/createElement only; 5 min poll (hidden pauses).
const billCheckEl = document.getElementById("bill-check");
let billLoading = false;
let billTimer;

function billP(text, color, className) {
  const p = document.createElement("p");
  p.textContent = text;
  if (className) p.className = className;
  if (color) p.style.color = color;
  p.style.margin = "0.15rem 0 0";
  p.style.fontSize = "0.95rem";
  p.style.fontVariantNumeric = "tabular-nums";
  return p;
}

function setBillAlert(warn) {
  const sec = billCheckEl && billCheckEl.closest("section");
  if (!sec) return;
  if (warn) sec.setAttribute("data-bill-alert", "1");
  else sec.removeAttribute("data-bill-alert");
}

function renderBillCheckError(err) {
  const BC = window.BillCard;
  // Tauri invoke rejects with the Rust String; browsers may wrap as Error.
  const raw =
    err && typeof err.message === "string" && err.message
      ? err.message
      : err;
  const msg = ErrText.safe(raw, "bill-check");
  const tone = BC.toneForBillCheck({ ok: false, error: msg });
  const color = BC.colorForTone(tone);
  const cls = tone === "grey" ? "waiting" : tone === "amber" ? "stale" : "err";
  setBillAlert(tone === "amber" || tone === "red");
  if (ErrText.keep(billCheckEl, msg, cls)) return; // v1.48 keep-last-good (Q8)
  billCheckEl.replaceChildren();
  billCheckEl.className = cls;
  billCheckEl.appendChild(billP(msg, color, cls));
}

function renderBillCheckOk(body) {
  const BC = window.BillCard;
  ErrText.ok(billCheckEl);
  billCheckEl.replaceChildren();
  billCheckEl.className = "watts";
  const bills = BC.selectBills(body.bills || []);
  if (!bills.length) {
    setBillAlert(false);
    billCheckEl.className = "waiting";
    billCheckEl.appendChild(billP("no bills in file", BC.C_GREY, "waiting"));
    return;
  }
  var warn = bills.some(function (b) {
    return BC.toneForVerdict(b.verdict) === "amber";
  });
  setBillAlert(warn);
  bills.forEach(function (b, i) {
    const wrap = document.createElement("div");
    if (i > 0) {
      wrap.style.marginTop = "0.85rem";
      wrap.style.paddingTop = "0.65rem";
      wrap.style.borderTop = "1px solid rgba(255,255,255,0.06)";
    }
    const start = typeof b.start === "string" ? b.start : "?";
    const end = typeof b.end === "string" ? b.end : "?";
    let period = start + " → " + end;
    if (typeof b.label === "string") period += " · " + b.label;
    if (typeof b.days === "number") period += " · " + b.days + " d";
    wrap.appendChild(billP(period, null, null));
    wrap.appendChild(billP(BC.statusCopy(b), null, null));
    if (typeof b.verdict === "string" && b.verdict) {
      const vt = BC.toneForVerdict(b.verdict);
      wrap.appendChild(billP(b.verdict, BC.colorForTone(vt), null));
    }
    if (typeof b.our_kwh === "number" && typeof b.billed_kwh === "number") {
      wrap.appendChild(
        billP(
          "ours " + BC.formatKwh(b.our_kwh) + " kWh · billed " + BC.formatKwh(b.billed_kwh) + " kWh",
          null,
          null,
        ),
      );
    } else if (typeof b.billed_kwh === "number") {
      wrap.appendChild(billP("billed " + BC.formatKwh(b.billed_kwh) + " kWh", null, null));
    }
    if (typeof b.our_eur === "number" && typeof b.billed_eur === "number") {
      wrap.appendChild(
        billP("ours " + BC.formatEur(b.our_eur) + " · billed " + BC.formatEur(b.billed_eur), null, null),
      );
    } else if (typeof b.billed_eur === "number") {
      wrap.appendChild(billP("billed " + BC.formatEur(b.billed_eur), null, null));
    }
    if (typeof b.delta_kwh === "number") {
      wrap.appendChild(
        billP("Δ " + BC.formatSignedKwh(b.delta_kwh) + " kWh (ours \u2212 billed)", null, null),
      );
    }
    if (typeof b.delta_eur === "number") {
      wrap.appendChild(
        billP("Δ " + BC.formatSignedEur(b.delta_eur) + " (ours \u2212 billed)", null, null),
      );
    }
    if (typeof b.amount_due_eur === "number") {
      let due = "due " + BC.formatEur(b.amount_due_eur);
      if (typeof b.other_charges_eur === "number") {
        due += " · other " + BC.formatEur(b.other_charges_eur);
      }
      wrap.appendChild(billP(due, null, null));
    }
    if (typeof b.other_charges_label === "string") {
      const lab = billP(b.other_charges_label, null, null);
      lab.style.opacity = "0.55";
      lab.style.fontSize = "0.85rem";
      wrap.appendChild(lab);
    }
    billCheckEl.appendChild(wrap);
  });
  if (body.prices) {
    const foot = billP(
      String(body.prices.energy_eur_per_kwh) +
        " €/kWh · " +
        String(body.prices.power_eur_per_day) +
        " €/day",
      null,
      null,
    );
    foot.style.opacity = "0.5";
    foot.style.fontSize = "0.8rem";
    foot.style.marginTop = "0.65rem";
    billCheckEl.appendChild(foot);
  }
}

async function loadBillCheck() {
  if (!billCheckEl || billLoading) return;
  billLoading = true;
  try {
    const v = await invoke("fetch_mystique_bill_check");
    renderBillCheckOk(v);
  } catch (e) {
    renderBillCheckError(e);
  } finally {
    billLoading = false;
  }
}

function scheduleBillCheck() {
  clearTimeout(billTimer);
  if (document.hidden) return;
  billTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadBillCheck();
      scheduleBillCheck();
    }
  }, window.BillCard.BILL_CHECK_MS);
}


let ingestApplyGate = null;
async function loadIngestHealth() {
  const host = document.getElementById("ingest-health");
  if (!host || !window.IngestHealth) return;
  if (!ingestApplyGate) ingestApplyGate = window.IngestHealth.createApplyGate();
  const id = ingestApplyGate.start();
  try {
    const body = await invoke("fetch_mystique_ingest");
    if (!ingestApplyGate.isCurrent(id)) return;
    window.IngestHealth.renderIngestLine(
      host,
      window.IngestHealth.buildIngestLine(body),
    );
  } catch (e) {
    if (!ingestApplyGate.isCurrent(id)) return;
    window.IngestHealth.renderIngestLine(
      host,
      window.IngestHealth.buildIngestLine(null, { unavailable: true }),
    );
  }
}

let ingestTimer;
function scheduleIngestHealth() {
  clearTimeout(ingestTimer);
  if (document.hidden) return;
  ingestTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadIngestHealth();
      scheduleIngestHealth();
    }
  }, window.IngestHealth ? window.IngestHealth.INGEST_POLL_MS : 30000);
}


// v0.91: today's peak power — own 60 s chain (never the 12 s cockpit tick); Refresh fetches it.
let peakTimer;
let peakApplyGate = null;
let peakLast = null;
let peakMuted = true;

function renderPowerPeak() {
  const host = document.getElementById("power-peak");
  if (!host || !window.PowerPeak) return;
  window.PowerPeak.renderPeak(host, window.PowerPeak.buildPeakLine(peakLast, { muted: peakMuted }));
}

async function loadPowerPeak() {
  if (!window.PowerPeak) return;
  if (!peakApplyGate) peakApplyGate = window.IngestHealth
    ? window.IngestHealth.createApplyGate()
    : { _n: 0, start() { this._n += 1; return this._n; }, isCurrent(id) { return id === this._n; } };
  const id = peakApplyGate.start();
  try {
    const d = await invoke("fetch_mystique_power_peak");
    if (!peakApplyGate.isCurrent(id)) return;
    peakLast = { ok: true, data: d };
  } catch (e) {
    if (!peakApplyGate.isCurrent(id)) return;
    peakLast = { ok: false, error: ErrText.safe(e, "power peak") };
  }
  renderPowerPeak();
}

function schedulePowerPeak() {
  clearTimeout(peakTimer);
  if (document.hidden) return;
  const ms = window.PowerPeak ? window.PowerPeak.PEAK_POLL_MS : 60000;
  peakTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadPowerPeak();
      schedulePowerPeak();
    }
  }, ms);
}

// v0.86: 7-day energy bars — own 5 min chain (not 12 s cockpit tick)
let daysTimer;
let daysApplyGate = null;
// v1.40: 7 d / 30 d pick (webview localStorage, only "31" stored); read once at boot.
let daysRange = 7;

function daysStorage() {
  try {
    return window.localStorage || null;
  } catch (e) {
    return null;
  }
}

function onDaysToggle(next) {
  daysRange = next === 31 ? 31 : 7;
  window.DaysBars.writeStoredRange(daysStorage(), daysRange);
  window.DaysBars.setPending(document.getElementById("energy-days"), daysRange);
  clearTimeout(daysTimer);
  loadEnergyDays().then(scheduleEnergyDays);
}

// v1.40: one click handler on the host (the strip is re-rendered; the host is not). Keyboard
// Enter / Space on the button arrive here as a click too.
function wireDaysToggle() {
  const host = document.getElementById("energy-days");
  if (!host || typeof host.addEventListener !== "function") return;
  host.addEventListener("click", (e) => {
    const t = e && e.target;
    if (!t || typeof t.getAttribute !== "function") return;
    const btn = t.getAttribute("data-days-toggle") != null ? t : t.closest ? t.closest("button") : null;
    if (!btn || btn.getAttribute("data-days-toggle") == null || !window.DaysBars) return;
    onDaysToggle(btn.getAttribute("data-days-toggle") === "31" ? 7 : 31);
  });
}

async function loadEnergyDays() {
  const host = document.getElementById("energy-days");
  if (!host || !window.DaysBars) return;
  if (!daysApplyGate) daysApplyGate = window.IngestHealth
    ? window.IngestHealth.createApplyGate()
    : { _n: 0, start() { this._n += 1; return this._n; }, isCurrent(id) { return id === this._n; } };
  const id = daysApplyGate.start();
  const range = daysRange === 31 ? 31 : 7;
  const opts = { range };
  try {
    // v1.40: 7 d keeps the no-arg call; 30 d is the only other value (Rust allowlists 7 | 31).
    const d = range === 31
      ? await invoke("fetch_mystique_energy_days", { days: 31 })
      : await invoke("fetch_mystique_energy_days");
    if (!daysApplyGate.isCurrent(id)) return;
    window.DaysBars.renderStrip(
      host,
      range === 31 ? window.DaysBars.buildDayBarModel(d, null, { range: 31 }) : window.DaysBars.buildDayBarModel(d),
      opts,
    );
  } catch (e) {
    if (!daysApplyGate.isCurrent(id)) return;
    window.DaysBars.renderStrip(
      host,
      window.DaysBars.buildDayBarModel(null, { message: "days unavailable" }),
      opts,
    );
  }
}

function scheduleEnergyDays() {
  clearTimeout(daysTimer);
  if (document.hidden) return;
  const ms = window.DaysBars ? window.DaysBars.DAYS_POLL_MS : 300000;
  daysTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadEnergyDays();
      scheduleEnergyDays();
    }
  }, ms);
}


// v0.87: calm offline banner — its own 30 s chain (never the 12 s tick), like v0.86 days.
let offlineTimer;
let offlineApplyGate = null;
let offlineState = null;
async function loadOffline() {
  const host = document.getElementById("offline-banner");
  if (!host || !window.OfflineBanner) return;
  const OB = window.OfflineBanner;
  if (!offlineState) offlineState = OB.createOfflineState();
  if (!offlineApplyGate) offlineApplyGate = window.IngestHealth
    ? window.IngestHealth.createApplyGate()
    : { start: () => 0, isCurrent: () => true };
  const id = offlineApplyGate.start();
  let input;
  try {
    const r = await invoke("fetch_offline_status");
    input = { ok: true, live_age_s: r.live_age_s, sabretooth_status: r.sabretooth_status };
  } catch (e) {
    input = { ok: false }; // any error / 401 → "status unavailable", state frozen
  }
  if (!offlineApplyGate.isCurrent(id)) return;
  offlineState = OB.stepOffline(offlineState, input);
  lastOfflineLine = OB.buildOfflineLine(offlineState);
  renderStatusBanner();
}

// v0.92: calm near-limit warning on the same banner line ("Device status"). Inputs come from
// load()'s existing fetches (12 s chain, no extra invoke); the banner re-renders with both parts.
let nearState = null;
let lastOfflineLine = null;
function applyNearLimit(input) {
  if (!window.NearLimit) return;
  nearState = window.NearLimit.stepNear(nearState, input);
  renderStatusBanner();
}

function renderStatusBanner() {
  const host = document.getElementById("offline-banner");
  if (!host || !window.OfflineBanner) return;
  const base = lastOfflineLine || { tokens: [], visible: false, text: "" };
  const mOff = !!(offlineState && offlineState.mystique && offlineState.mystique.offline);
  const line = window.NearLimit ? window.NearLimit.withNearLimit(base, nearState, mOff) : base;
  window.OfflineBanner.renderOfflineLine(host, line);
  renderPowerNear(mOff);
}

// v1.25: the same near-limit tokens on the Mystique power card (#power-near, sibling of #power so the
// 12 s tick never rewrites it). Hidden when power is stale (peakMuted), Mystique is offline or nothing
// is raised. textContent spans only; not a live region (the banner announces); the ▲ is aria-hidden.
function renderPowerNear(mOff) {
  const host = document.getElementById("power-near");
  if (!host || !window.NearLimit) return;
  const toks = peakMuted || mOff ? [] : window.NearLimit.buildNearTokens(nearState);
  host.replaceChildren();
  host.hidden = toks.length === 0;
  if (!toks.length) return;
  const glyph = document.createElement("span");
  glyph.setAttribute("aria-hidden", "true");
  glyph.style.color = "#f0d78c";
  glyph.style.marginRight = "6px";
  glyph.textContent = "▲";
  host.appendChild(glyph);
  for (const t of toks) {
    const sp = document.createElement("span");
    sp.style.color = t.amber ? "#f0d78c" : "#9ca3af";
    sp.textContent = t.text;
    host.appendChild(sp);
  }
}

function scheduleOffline() {
  clearTimeout(offlineTimer);
  if (document.hidden) return;
  const ms = window.OfflineBanner ? window.OfflineBanner.OFFLINE_POLL_MS : 30000;
  offlineTimer = setTimeout(async () => {
    if (document.hidden) return;
    await loadOffline();
    scheduleOffline();
  }, ms);
}

// v0.93: read-only Sentinel inputs — own 5 s chain (never the 12 s tick). The controller pauses
// while hidden and fetches once on visible; Refresh fetches now. GET only, never a write.
let inputsCtrl = null;
function startSentinelInputs() {
  const host = document.getElementById("sentinel-inputs");
  if (!host || !window.SentinelInputs || inputsCtrl) return;
  const SI = window.SentinelInputs;
  inputsCtrl = SI.createInputsController({
    fetchFn: async () => {
      try {
        const r = await invoke("fetch_sentinel_inputs");
        return Object.assign({ ok: true }, r);
      } catch (e) {
        return { ok: false }; // 401 / network → "inputs unavailable"
      }
    },
    onLine: (line) => SI.renderInputsLine(host, line),
    doc: document,
  });
  void inputsCtrl.start();
}

// v0.99: read-only load-shed DRY-RUN line — own 5 s chain (never the 12 s tick, never the
// Refresh button). GET /loadshed/dryrun via the Rust command; display only, textContent renderer.
let loadshedCtrl = null;
function startSentinelLoadshed() {
  const host = document.getElementById("sentinel-loadshed");
  if (!host || !window.SentinelLoadshed || loadshedCtrl) return;
  const SL = window.SentinelLoadshed;
  loadshedCtrl = SL.createLoadshedController({
    fetchFn: async () => {
      try {
        return await invoke("fetch_loadshed_dryrun");
      } catch (e) {
        return { ok: false, kind: "offline" };
      }
    },
    onLine: (line) => SL.renderLoadshedLine(host, line),
    doc: document,
  });
  void loadshedCtrl.start();
}

// v0.94: Mystique bus health verdict — own 30 s chain (never the 12 s cockpit tick); reuses the
// existing fetch_mystique_ingest command (no Rust / API change). Refresh fetches it once.
let busCtrl = null;
function startBusHealth() {
  const host = document.getElementById("bus-health");
  if (!host || !window.MystiqueBus || busCtrl) return;
  const MB = window.MystiqueBus;
  busCtrl = MB.createBusController({
    fetchFn: async () => {
      try {
        return { ok: true, data: await invoke("fetch_mystique_ingest") };
      } catch (e) {
        const msg = String(e);
        // 401 / HTTP n / invalid body → unavailable; network / timeout → unreachable (last known)
        const unavailable = /unauthorized|HTTP \d+|invalid ingest|bad payload/.test(msg);
        return { ok: false, status: unavailable ? 400 : 0 };
      }
    },
    onLine: (line) => MB.renderBusLine(host, line),
    doc: document,
  });
  void busCtrl.start();
}

// v0.52: auto-refresh. One load at a time: a Refresh click or a timer tick during a load is
// ignored (that load is already fetching fresh data). The next automatic load starts
// AUTO_REFRESH_MS after the previous one finished (setTimeout chain, never overlapping).
const AUTO_REFRESH_MS = 12000;
let loading = false;
let timer;

async function refresh() {
  if (loading) return;
  clearTimeout(timer);
  loading = true;
  try {
    await load();
  } finally {
    loading = false;
    if (!document.hidden) timer = setTimeout(refresh, AUTO_REFRESH_MS);
  }
}

// v1.56: Mystique energy-cost card — own 5 min chain (not the 12 s tick, not the days strip).
let energyCostTimer;
let energyCostDays = 7;
let energyCostApplyGate = null;

function energyCostStorage() {
  try {
    return window.localStorage || null;
  } catch (e) {
    return null;
  }
}

function energyCostHost() {
  const host = document.getElementById("energy-cost");
  if (!host || host.id !== "energy-cost") return null;
  return host;
}

function onEnergyCostToggle() {
  const EC = window.EnergyCost;
  if (!EC) return;
  energyCostDays = energyCostDays === 31 ? 7 : 31;
  EC.writeStoredEnergyCostDays(energyCostStorage(), energyCostDays);
  clearTimeout(energyCostTimer);
  loadEnergyCost().then(scheduleEnergyCost);
}

function wireEnergyCostToggle() {
  const host = energyCostHost();
  if (!host || typeof host.addEventListener !== "function") return;
  host.addEventListener("click", (e) => {
    const t = e && e.target;
    if (!t || typeof t.getAttribute !== "function") return;
    const btn = t.getAttribute("data-energy-cost-toggle") != null ? t : t.closest ? t.closest("button") : null;
    if (!btn || btn.getAttribute("data-energy-cost-toggle") == null) return;
    onEnergyCostToggle();
  });
}

async function loadEnergyCost() {
  const host = energyCostHost();
  const EC = window.EnergyCost;
  if (!host || !EC) return;
  if (!energyCostApplyGate) energyCostApplyGate = window.IngestHealth
    ? window.IngestHealth.createApplyGate()
    : { _n: 0, start() { this._n += 1; return this._n; }, isCurrent(id) { return id === this._n; } };
  const id = energyCostApplyGate.start();
  const days = energyCostDays === 31 ? 31 : 7;
  try {
    const body = days === 31
      ? await invoke("fetch_mystique_energy_cost", { days: 31 })
      : await invoke("fetch_mystique_energy_cost");
    if (!energyCostApplyGate.isCurrent(id)) return;
    const view = EC.renderEnergyCost(EC.normalizeEnergyCost(body));
    if (window.ErrText) window.ErrText.ok(host);
    host.className = "watts";
    EC.paintEnergyCost(host, view, days);
  } catch (e) {
    if (!energyCostApplyGate.isCurrent(id)) return;
    const msg = EC.catchEnergyCost(e);
    const color = EC.errorColor(msg);
    const cls = color === "#6b7280" ? "waiting" : "err";
    if (window.ErrText && window.ErrText.keep(host, msg, cls)) return;
    host.className = cls;
    EC.paintEnergyCost(host, { ok: false, error: msg, color: color }, days);
  }
}

function scheduleEnergyCost() {
  clearTimeout(energyCostTimer);
  if (document.hidden) return;
  const ms = window.EnergyCost ? window.EnergyCost.ENERGY_COST_POLL_MS : 300000;
  energyCostTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadEnergyCost();
      scheduleEnergyCost();
    }
  }, ms);
}

// v1.60: Mystique receive-continuity card — own 30 s chain (not the 12 s tick).
// Waiting is not a fault: the group stays open with a grey summary, not a red one.
function continuityGroupTone(host, baseTone) {
  const present = !!(host && host.id === "mystique-continuity");
  const waiting = !!(present && host.classList && host.classList.contains("waiting"));
  const fault = !!(present && !waiting && host.classList && (host.classList.contains("err") || host.classList.contains("stale")));
  if (fault) return "red";
  if (waiting && baseTone !== "red") return "grey";
  return baseTone;
}

let continuityTimer;
let continuityApplyGate = null;

function continuityHost() {
  const host = document.getElementById("mystique-continuity");
  if (!host || host.id !== "mystique-continuity") return null;
  return host;
}

function applyContinuityCatch(host, msg) {
  const C = window.Continuity;
  if (!host || !C) return;
  if (msg === C.E_SCHEMA) {
    if (window.ErrText) window.ErrText.keep(host, msg, "err-schema");
    host.className = "err";
    C.paintContinuity(host, { ok: false, error: msg, color: C.C_RED });
    return;
  }
  // errtext.js keep() only skips cls "err" when the text ends in " HTTP 504".
  // http_text emits "(HTTP 504)", so clear a 504 the same way: non-err class, then red err.
  if (/ \(HTTP 504\)$/.test(msg)) {
    if (window.ErrText) window.ErrText.keep(host, msg, "err-504");
    host.className = "err";
    C.paintContinuity(host, { ok: false, error: msg, color: C.C_RED });
    return;
  }
  const waiting = isWaiting(msg);
  const cls = waiting ? "waiting" : "err";
  if (window.ErrText && window.ErrText.keep(host, msg, cls)) return;
  host.className = cls;
  C.paintContinuity(host, { ok: false, error: msg, color: waiting ? C.C_GREY : C.C_RED });
}

function applyContinuityOk(host, view) {
  const C = window.Continuity;
  if (!host || !C) return;
  if (window.ErrText) window.ErrText.ok(host);
  host.className = "watts";
  C.paintContinuity(host, view);
}

async function loadContinuity() {
  const host = continuityHost();
  const C = window.Continuity;
  if (!host || !C) return;
  if (!continuityApplyGate) continuityApplyGate = window.IngestHealth
    ? window.IngestHealth.createApplyGate()
    : { _n: 0, start() { this._n += 1; return this._n; }, isCurrent(id) { return id === this._n; } };
  const id = continuityApplyGate.start();
  try {
    const body = await invoke("fetch_mystique_power_continuity");
    if (!continuityApplyGate.isCurrent(id)) return;
    const model = C.normalizeContinuity(body);
    if (!model.ok) {
      applyContinuityCatch(host, model.error);
      return;
    }
    applyContinuityOk(host, model);
  } catch (e) {
    if (!continuityApplyGate.isCurrent(id)) return;
    applyContinuityCatch(host, C.catchContinuity(e));
  }
}

function scheduleContinuity() {
  clearTimeout(continuityTimer);
  if (document.hidden) return;
  const ms = window.Continuity ? window.Continuity.CONTINUITY_POLL_MS : 30000;
  continuityTimer = setTimeout(async () => {
    if (!document.hidden) {
      await loadContinuity();
      scheduleContinuity();
    }
  }, ms);
}

// v1.63 power-stats wiring begin
// Own scheduler. Boot waits for DOMContentLoaded inside the scheduler.
const powerStats = window.PowerStats.createPowerStatsScheduler({
  invoke(windowS) {
    return invoke("fetch_mystique_power_stats", { windowS: windowS });
  },
});
window.powerStats = powerStats;
// v1.63 power-stats wiring end

// Paused while the window is hidden or minimised; back in view: refresh now, then the chain resumes.
document.addEventListener("visibilitychange", () => {
  clearTimeout(timer);
  clearTimeout(billTimer);
  clearTimeout(ingestTimer);
  clearTimeout(daysTimer);
  clearTimeout(offlineTimer);
  clearTimeout(peakTimer);
  clearTimeout(energyCostTimer);
  clearTimeout(continuityTimer);
  if (!document.hidden) {
    refresh();
    loadBillCheck().then(scheduleBillCheck);
    loadIngestHealth().then(scheduleIngestHealth);
    loadEnergyDays().then(scheduleEnergyDays);
    loadOffline().then(scheduleOffline);
    loadPowerPeak().then(schedulePowerPeak);
    loadEnergyCost().then(scheduleEnergyCost);
    loadContinuity().then(scheduleContinuity);
  }
});
document.getElementById("refresh").addEventListener("click", () => {
  refresh();
  // v0.76: re-fetch bill card; reset the single 5-min chain (no second timer)
  clearTimeout(billTimer);
  loadBillCheck().then(scheduleBillCheck);
  // v0.83 Benje: Refresh also fetches ingest
  clearTimeout(ingestTimer);
  loadIngestHealth().then(scheduleIngestHealth);
  // v0.86: Refresh also fetches days
  clearTimeout(daysTimer);
  loadEnergyDays().then(scheduleEnergyDays);
  // v1.56: Refresh also fetches energy cost and resets its 5 min chain
  clearTimeout(energyCostTimer);
  loadEnergyCost().then(scheduleEnergyCost);
  // v1.60: Refresh also fetches continuity and resets its single 30 s chain
  clearTimeout(continuityTimer);
  loadContinuity().then(scheduleContinuity);
  powerStats.refresh();
  // v0.87: Refresh also fetches the offline banner and resets its chain
  clearTimeout(offlineTimer);
  loadOffline().then(scheduleOffline);
  // v0.91: Refresh also fetches today's peak and resets its 60 s chain
  clearTimeout(peakTimer);
  loadPowerPeak().then(schedulePowerPeak);  // v0.93: Refresh also fetches the inputs line now (its chain resets)
  if (inputsCtrl) void inputsCtrl.refresh();
  if (busCtrl) void busCtrl.refresh(); // v0.94: Refresh also fetches the bus line now (its chain resets)
  if (window.energyMonths) window.energyMonths.refresh();
});
window.addEventListener("DOMContentLoaded", () => {
  wireStripClicks(); // v0.63: strip → force-open group + scroll
  refresh();
  loadBillCheck().then(scheduleBillCheck);
  loadIngestHealth().then(scheduleIngestHealth);
  if (window.DaysBars) daysRange = window.DaysBars.readStoredRange(daysStorage()); // v1.40: once, before the first load
  // v1.42 L (Q1): toggle + "…" right away, before the first days response lands
  if (window.DaysBars) window.DaysBars.renderStrip(document.getElementById("energy-days"), null, { range: daysRange, loading: true });
  wireDaysToggle();
  loadEnergyDays().then(scheduleEnergyDays);
  if (window.EnergyCost) energyCostDays = window.EnergyCost.readStoredEnergyCostDays(energyCostStorage());
  wireEnergyCostToggle();
  loadEnergyCost().then(scheduleEnergyCost);
  loadContinuity().then(scheduleContinuity);
  loadOffline().then(scheduleOffline);
  loadPowerPeak().then(schedulePowerPeak);
  startSentinelInputs();
  startSentinelLoadshed();
  startSentinelLoadshedSummary();
  startBusHealth();
  startRelayState();
  startLinkHealth();
  startIntegrityCard();
  startLeavesAge();
  startDhtStats();
  startStatePersist();
  startMidnights();
  startMonthsCost();
  startEnergyWindow();
});

// v1.29 (R1-desktop): read-only Relays card — own 10 s chain (never the 12 s tick, never the Refresh
// button), paused while hidden. GET /telemetry/sabretooth/relays via the Rust command; textContent renderer.
let relayCtrl = null;
function startRelayState() {
  const host = document.getElementById("relay-state");
  if (!host || !window.RelayState || relayCtrl) return;
  const RS = window.RelayState;
  relayCtrl = RS.createRelaysController({
    fetchFn: async () => {
      try {
        return RS.fromInvoke(await invoke("fetch_sabretooth_relays"));
      } catch (e) {
        return RS.fromInvoke(null);
      }
    },
    onCard: (card, state) => {
      RS.renderRelayCard(host, card);
      // v1.32: panel selector strip from the same body (0 extra requests)
      RS.renderBoxLine(host.querySelector(".box-line"), RS.buildBoxLine(state));
    },
    doc: document,
  });
  void relayCtrl.start();
}

// v1.46: read-only Sabretooth link-health card — own 30 s chain (never the 12 s tick, never the Refresh
// button), paused while hidden (the model's own visibilitychange listener). GET
// /telemetry/sabretooth/link-health via the Rust command; createElement / textContent renderer.
let linkHealthCtrl = null;
function startLinkHealth() {
  const host = document.getElementById("sabretooth-link");
  if (!host || !window.LinkHealth || linkHealthCtrl) return;
  const LH = window.LinkHealth;
  LH.renderLinkHealthCard(host, LH.buildLinkHealthCard(LH.createLinkHealthState()));
  linkHealthCtrl = LH.createLinkHealthController({
    fetchFn: async () => {
      try {
        return LH.fromInvoke(await invoke("fetch_sabretooth_link_health"));
      } catch (e) {
        return LH.fromInvoke(null);
      }
    },
    onCard: (card) => LH.renderLinkHealthCard(host, card),
    doc: document,
  });
  void linkHealthCtrl.start();
}

// v1.73: read-only Mystique energy integrity card — own 30 s chain (never the 12 s tick, never the
// Refresh button), paused while hidden. GET /telemetry/mystique/ingest via fetch_mystique_integrity.
let integrityCtrl = null;
function startIntegrityCard() {
  const host = document.getElementById("mystique-integrity");
  if (!host || !window.IntegrityCard || integrityCtrl) return;
  const IC = window.IntegrityCard;
  IC.renderIntegrityCard(host, IC.buildIntegrityCard(IC.createIntegrityState()));
  integrityCtrl = IC.createIntegrityController({
    fetchFn: async () => {
      try {
        return await invoke("fetch_mystique_integrity");
      } catch (e) {
        return null;
      }
    },
    onCard: (card) => IC.renderIntegrityCard(host, card),
    doc: document,
  });
  void integrityCtrl.start();
}

// v1.52: read-only leaf-age card (Health group) — own 30 s chain (never the 12 s tick, never the Refresh
// button), paused while hidden (the model's own visibilitychange listener). GET /telemetry/leaves/age via the
// Rust command; createElement / textContent renderer. Display only: it does not feed the Health summary (Q10).
let leavesAgeCtrl = null;
function startLeavesAge() {
  const host = document.getElementById("leaves-age");
  if (!host || !window.LeavesAge || leavesAgeCtrl) return;
  const LA = window.LeavesAge;
  LA.renderLeavesAgeCard(host, LA.buildLeavesAgeCard(LA.createLeavesAgeState()));
  leavesAgeCtrl = LA.createLeavesAgeController({
    fetchFn: async () => {
      try {
        return LA.fromInvoke(await invoke("fetch_leaves_age"));
      } catch (e) {
        return LA.fromInvoke(null);
      }
    },
    onCard: (card) => LA.renderLeavesAgeCard(host, card),
    doc: document,
  });
  void leavesAgeCtrl.start();
}

// v1.52: read-only Sabretooth DHT 1 h / 24 h card — own 30 s chain (never the 12 s tick, never the Refresh
// button), paused while hidden. GET /telemetry/sabretooth/dht/stats via the Rust command; createElement /
// textContent renderer. C1: a 503 is `waiting` with no values. The #dht card and its 12 s read are unchanged.
let dhtStatsCtrl = null;
function startDhtStats() {
  const host = document.getElementById("dht-stats");
  if (!host || !window.DhtStats || dhtStatsCtrl) return;
  const DS = window.DhtStats;
  DS.renderDhtStatsCard(host, DS.buildDhtStatsCard(DS.createDhtStatsState()));
  dhtStatsCtrl = DS.createDhtStatsController({
    fetchFn: async () => {
      try {
        return DS.fromInvoke(await invoke("fetch_sabretooth_dht_stats"));
      } catch (e) {
        return DS.fromInvoke(null);
      }
    },
    onCard: (card) => DS.renderDhtStatsCard(host, card),
    doc: document,
  });
  void dhtStatsCtrl.start();
}

// v1.82: read-only state-saving card (Health group) — own 30 s chain (never the 12 s tick, never the
// Refresh button), paused while hidden. GET /state/persist via fetch_state_persist. Display only:
// it does not feed the Health summary (Q10).
let statePersistCtrl = null;
function startStatePersist() {
  const host = document.getElementById("state-persist");
  if (!host || !window.StatePersist || statePersistCtrl) return;
  const SP = window.StatePersist;
  SP.renderStatePersistCard(host, SP.buildStatePersistCard(SP.createStatePersistState()));
  statePersistCtrl = SP.createStatePersistController({
    fetchFn: async () => {
      try {
        return SP.fromInvoke(await invoke("fetch_state_persist"));
      } catch (e) {
        return SP.fromInvoke(null);
      }
    },
    onCard: (card) => SP.renderStatePersistCard(host, card),
    doc: document,
  });
  void statePersistCtrl.start();
}

// v1.85: read-only midnight meter readings (Mystique group, after the monthly card) — own 300 s chain (never the
// 12 s tick, never the Refresh button), paused while hidden. GET /telemetry/mystique/energy/midnights?days=31 via
// fetch_midnights. Display only: it does not feed the Mystique summary.
let midnightsCtrl = null;
function startMidnights() {
  const host = document.getElementById("midnights");
  if (!host || !window.Midnights || midnightsCtrl) return;
  const MD = window.Midnights;
  MD.renderMidnightsCard(host, MD.buildMidnightsCard(MD.createMidnightsState()));
  midnightsCtrl = MD.createMidnightsController({
    fetchFn: async () => {
      try {
        return MD.fromInvoke(await invoke("fetch_midnights"));
      } catch (e) {
        return MD.fromInvoke(null);
      }
    },
    onCard: (card) => MD.renderMidnightsCard(host, card),
    doc: document,
  });
  void midnightsCtrl.start();
}

// v1.88: read-only energy cost by month (Mystique group, after the monthly kWh card, before midnights) — own 300 s
// chain (never the 12 s tick, never the Refresh button), paused while hidden. GET
// /telemetry/mystique/energy/months/cost?months=12 via fetch_months_cost. Display only: it does not feed the Mystique summary.
let monthsCostCtrl = null;
function startMonthsCost() {
  const host = document.getElementById("months-cost");
  if (!host || !window.MonthsCost || monthsCostCtrl) return;
  const MC = window.MonthsCost;
  MC.renderMonthsCostCard(host, MC.buildMonthsCostCard(MC.createMonthsCostState()));
  monthsCostCtrl = MC.createMonthsCostController({
    fetchFn: async () => {
      try {
        return MC.fromInvoke(await invoke("fetch_months_cost"));
      } catch (e) {
        return MC.fromInvoke(null);
      }
    },
    onCard: (card) => MC.renderMonthsCostCard(host, card),
    doc: document,
  });
  void monthsCostCtrl.start();
}

// v1.91: read-only energy in a date range (Mystique group, after midnight meter readings). No poll, not on the
// 12 s tick, not on Refresh. fetch_energy_window(start, end, seq). seq is the controller's wire sequence.
let energyWindowCtrl = null;
function startEnergyWindow() {
  const host = document.getElementById("energy-window");
  if (!host || !window.EnergyWindow || energyWindowCtrl) return;
  const EW = window.EnergyWindow;
  if (typeof host.querySelector !== "function") return;
  const from = host.querySelector("#ew-from");
  const to = host.querySelector("#ew-to");
  const applyBtn = host.querySelector("[data-apply]");
  const againBtn = host.querySelector("[data-again]");
  if (!from || !to || !applyBtn || !againBtn) return;
  EW.renderEnergyWindowCard(host, EW.buildEnergyWindowCard(EW.createEnergyWindowState()));
  energyWindowCtrl = EW.createEnergyWindowController({
    fetchFn: async (s, e, seq) => {
      try {
        return EW.fromInvoke(await invoke("fetch_energy_window", { start: s, end: e, seq: seq }), s, e);
      } catch (e2) {
        return EW.fromInvoke(null);
      }
    },
    onCard: (card) => EW.renderEnergyWindowCard(host, card),
    doc: document,
  });
  host.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { void energyWindowCtrl.select(btn.getAttribute("data-preset")); });
  });
  const pushCustom = () => energyWindowCtrl.setCustom(from.value, to.value);
  from.addEventListener("input", pushCustom);
  to.addEventListener("input", pushCustom);
  applyBtn.addEventListener("click", () => { void energyWindowCtrl.apply(); });
  againBtn.addEventListener("click", () => { void energyWindowCtrl.again(); });
  void energyWindowCtrl.start();
}

// v1.01: read-only load-shed dry-run SUMMARY line — own 60 s chain (never the 12 s tick, never the
// Refresh button, never the 5 s dry-run chain). GET /loadshed/dryrun/summary via the Rust command;
// display only, textContent renderer.
let summaryCtrl = null;
function startSentinelLoadshedSummary() {
  const host = document.getElementById("sentinel-loadshed-summary");
  if (!host || !window.SentinelLoadshedSummary || summaryCtrl) return;
  const SS = window.SentinelLoadshedSummary;
  summaryCtrl = SS.createSummaryController({
    fetchFn: async () => {
      try {
        return await invoke("fetch_loadshed_summary");
      } catch (e) {
        return { ok: false, kind: "offline" };
      }
    },
    onLine: (line) => SS.renderSummaryLine(host, line),
    doc: document,
  });
  void summaryCtrl.start();
}

// v1.66 energy-months wiring begin
// Own scheduler. Boot waits for DOMContentLoaded inside the scheduler.
const energyMonths = window.EnergyMonths.createEnergyMonthsScheduler({
  invoke: function () {
    return invoke("fetch_mystique_energy_months");
  },
});
window.energyMonths = energyMonths;
// v1.66 energy-months wiring end

// v1.97 energy-weeks wiring begin
// Own 300 s scheduler. Not on the 12 s tick and not in the Mystique summary.
const energyWeeks = window.EnergyWeeks.createEnergyWeeksScheduler({
  invoke: function (weeks, seq) {
    return invoke("fetch_energy_weeks", { weeks: weeks, seq: seq });
  },
});
window.energyWeeks = energyWeeks;
const energyWeeksHost = document.getElementById("energy-weeks");
if (energyWeeksHost) {
  energyWeeksHost.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var raw = t.getAttribute("data-weeks");
    if (raw == null && t.closest) {
      var b = t.closest("[data-weeks]");
      raw = b ? b.getAttribute("data-weeks") : null;
    }
    if (raw == null) return;
    energyWeeks.setWeeks(Number(raw));
  });
}
// v1.97 energy-weeks wiring end

// v1.100 weeks-cost wiring begin
// Own 300 s scheduler. Not on the 12 s tick and not in the Mystique summary.
const weeksCost = window.WeeksCost.createWeeksCostScheduler({
  invoke: function (weeks, seq) {
    return invoke("fetch_energy_weeks_cost", { weeks: weeks, seq: seq });
  },
});
window.weeksCost = weeksCost;
const weeksCostHost = document.getElementById("weeks-cost");
if (weeksCostHost) {
  weeksCostHost.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    var raw = t.getAttribute("data-weeks");
    if (raw == null && t.closest) {
      var b = t.closest("[data-weeks]");
      raw = b ? b.getAttribute("data-weeks") : null;
    }
    if (raw == null) return;
    weeksCost.setWeeks(Number(raw));
  });
}
// v1.100 weeks-cost wiring end

// v1.103 window-cost wiring begin
// On-demand only. Not on the 12 s tick and not on Refresh. fetch_energy_window_cost(start, end, seq).
let windowCostCtrl = null;
function startWindowCost() {
  const host = document.getElementById("window-cost");
  if (!host || !window.WindowCost || windowCostCtrl) return;
  const WC = window.WindowCost;
  if (typeof host.querySelector !== "function") return;
  const from = host.querySelector("#wnc-from");
  const to = host.querySelector("#wnc-to");
  const applyBtn = host.querySelector("[data-apply]");
  const againBtn = host.querySelector("[data-again]");
  if (!from || !to || !applyBtn || !againBtn) return;
  WC.renderWindowCostCard(host, WC.buildWindowCostCard(WC.createWindowCostState()));
  windowCostCtrl = WC.createWindowCostController({
    fetchFn: async (s, e, seq) => {
      try {
        return WC.fromInvoke(await invoke("fetch_energy_window_cost", { start: s, end: e, seq: seq }));
      } catch (e2) {
        return WC.fromInvoke(null);
      }
    },
    onCard: (card) => WC.renderWindowCostCard(host, card),
    doc: document,
  });
  host.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { void windowCostCtrl.select(btn.getAttribute("data-preset")); });
  });
  const pushCustom = () => windowCostCtrl.setCustom(from.value, to.value);
  from.addEventListener("input", pushCustom);
  to.addEventListener("input", pushCustom);
  applyBtn.addEventListener("click", () => { void windowCostCtrl.apply(); });
  againBtn.addEventListener("click", () => { void windowCostCtrl.again(); });
  void windowCostCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startWindowCost);
else startWindowCost();
// v1.103 window-cost wiring end

// v1.106 energy-daily wiring begin
// On-demand only. Not on the 12 s tick and not on Refresh. fetch_energy_daily(days, seq).
let energyDailyCtrl = null;
function startEnergyDaily() {
  const host = document.getElementById("energy-daily");
  if (!host || !window.EnergyDaily || energyDailyCtrl) return;
  const ED = window.EnergyDaily;
  if (typeof host.querySelector !== "function") return;
  const daysIn = host.querySelector("#edl-days");
  const applyBtn = host.querySelector("[data-apply]");
  const againBtn = host.querySelector("[data-again]");
  if (!daysIn || !applyBtn || !againBtn) return;
  ED.renderEnergyDailyCard(host, ED.buildEnergyDailyCard(ED.createEnergyDailyState()));
  energyDailyCtrl = ED.createEnergyDailyController({
    fetchFn: async (days, seq) => {
      try {
        const args = {};
        args["days"] = days;
        args["seq"] = seq;
        return ED.fromInvoke(await invoke("fetch_energy_daily", args));
      } catch (e2) {
        return ED.fromInvoke(null);
      }
    },
    onCard: (card) => ED.renderEnergyDailyCard(host, card),
  });
  host.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { void energyDailyCtrl.select(Number(btn.getAttribute("data-preset"))); });
  });
  daysIn.addEventListener("input", () => energyDailyCtrl.setCustom(daysIn.value));
  applyBtn.addEventListener("click", () => { void energyDailyCtrl.apply(); });
  againBtn.addEventListener("click", () => { void energyDailyCtrl.again(); });
  void energyDailyCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startEnergyDaily);
else startEnergyDaily();
// v1.106 energy-daily wiring end

// v1.109 daily-cost wiring begin
// On-demand only. Not on the 12 s tick and not on Refresh. fetch_energy_daily_cost(days, seq).
// Appended after src/main.js line 2334 on 8d147442 so MAIN_PREFIX_SHA 1..1866 stays frozen.
let dailyCostCtrl = null;
function startDailyCost() {
  const host = document.getElementById("daily-cost");
  if (!host || !window.DailyCost || dailyCostCtrl) return;
  const DC = window.DailyCost;
  if (typeof host.querySelector !== "function") return;
  const daysIn = host.querySelector("#dlc-days");
  const applyBtn = host.querySelector("[data-apply]");
  const againBtn = host.querySelector("[data-again]");
  if (!daysIn || !applyBtn || !againBtn) return;
  DC.renderDailyCostCard(host, DC.buildDailyCostCard(DC.createDailyCostState()));
  dailyCostCtrl = DC.createDailyCostController({
    fetchFn: async (days, seq) => {
      try {
        const args = {};
        args["days"] = days;
        args["seq"] = seq;
        return DC.fromInvoke(await invoke("fetch_energy_daily_cost", args));
      } catch (e2) {
        return DC.fromInvoke(null);
      }
    },
    onCard: (card) => DC.renderDailyCostCard(host, card),
  });
  host.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { void dailyCostCtrl.select(Number(btn.getAttribute("data-preset"))); });
  });
  daysIn.addEventListener("input", () => dailyCostCtrl.setCustom(daysIn.value));
  applyBtn.addEventListener("click", () => { void dailyCostCtrl.apply(); });
  againBtn.addEventListener("click", () => { void dailyCostCtrl.again(); });
  void dailyCostCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startDailyCost);
else startDailyCost();
// v1.109 daily-cost wiring end

// v1.112 dht-history wiring begin
// On-demand only. Not on the 12 s tick and not on Refresh. fetch_sabretooth_dht_history(window_s, seq).
// Appended after src/main.js line 2373 on dd968631 so MAIN_PREFIX_SHA 1..1866 stays frozen.
let dhtHistoryCtrl = null;
function startDhtHistory() {
  const host = document.getElementById("dht-history");
  if (!host || !window.DhtHistory || dhtHistoryCtrl) return;
  const DH = window.DhtHistory;
  if (typeof host.querySelector !== "function") return;
  const winIn = host.querySelector("#dhh-window");
  const applyBtn = host.querySelector("[data-apply]");
  const refreshBtn = host.querySelector("[data-refresh]");
  if (!winIn || !applyBtn || !refreshBtn) return;
  DH.renderDhtHistoryCard(host, DH.buildDhtHistoryCard(DH.createDhtHistoryState()));
  dhtHistoryCtrl = DH.createDhtHistoryController({
    fetchFn: async (windowS, seq) => {
      try {
        const args = {};
        args["windowS"] = windowS;
        args["seq"] = seq;
        return DH.fromInvoke(await invoke("fetch_sabretooth_dht_history", args));
      } catch (e2) {
        return DH.fromInvoke(null);
      }
    },
    onCard: (card) => DH.renderDhtHistoryCard(host, card),
  });
  host.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => { void dhtHistoryCtrl.select(Number(btn.getAttribute("data-preset"))); });
  });
  winIn.addEventListener("input", () => dhtHistoryCtrl.setCustom(winIn.value));
  applyBtn.addEventListener("click", () => { void dhtHistoryCtrl.apply(); });
  refreshBtn.addEventListener("click", () => { void dhtHistoryCtrl.refresh(); });
  host.addEventListener("click", (ev) => {
    const t = ev.target;
    if (t && t.getAttribute && t.getAttribute("data-again") === "1") void dhtHistoryCtrl.again();
  });
  void dhtHistoryCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startDhtHistory);
else startDhtHistory();
// v1.112 dht-history wiring end

// v1.118 led-mode wiring begin
let ledModeCtrl = null;
function startLedMode() {
  const host = document.getElementById("led-mode");
  if (!host || !window.LedMode || ledModeCtrl) return;
  const LM = window.LedMode;
  LM.renderLedModeCard(host, LM.buildLedModeCard(LM.createLedModeState()));
  ledModeCtrl = LM.createLedModeController({
    fetchFn: async () => {
      try {
        return LM.fromInvoke(await invoke("fetch_sabretooth_led_mode"));
      } catch (e) {
        return LM.fromInvoke(null);
      }
    },
    onCard: (card) => LM.renderLedModeCard(host, card),
    doc: document,
  });
  void ledModeCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startLedMode);
else startLedMode();
// v1.118 led-mode wiring end

// v1.121 link-health-transitions wiring begin
let linkTransitionsCtrl = null;
function startLinkHealthTransitions() {
  const host = document.getElementById("link-health-transitions");
  if (!host || !window.LinkHealthTransitions || linkTransitionsCtrl) return;
  const LT = window.LinkHealthTransitions;
  LT.renderTransitionsCard(host, LT.buildTransitionsCard(LT.createTransitionsState()));
  linkTransitionsCtrl = LT.createTransitionsPoller({
    fetchFn: async (windowS, limit) => {
      try {
        const args = {};
        args["windowS"] = windowS;
        args["limit"] = limit;
        return LT.fromInvoke(await invoke("fetch_sabretooth_link_health_transitions", args), windowS, limit);
      } catch (e) {
        return LT.fromInvoke(null);
      }
    },
    onCard: (card) => LT.renderTransitionsCard(host, card),
    doc: document,
  });
  linkTransitionsCtrl.start();
  host.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-window-preset")) void linkTransitionsCtrl.selectWindow(Number(t.getAttribute("data-window-preset")));
    if (t.getAttribute("data-limit-preset")) void linkTransitionsCtrl.selectLimit(Number(t.getAttribute("data-limit-preset")));
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startLinkHealthTransitions);
else startLinkHealthTransitions();
// v1.121 link-health-transitions wiring end

// v1.124 power-continuity-gaps wiring begin
let powerContinuityGapsCtrl = null;
function startPowerContinuityGaps() {
  const host = document.getElementById("power-continuity-gaps");
  if (!host || !window.PowerContinuityGaps || powerContinuityGapsCtrl) return;
  const PG = window.PowerContinuityGaps;
  PG.renderGapsCard(host, PG.buildGapsCard(PG.createGapsState()));
  powerContinuityGapsCtrl = PG.createGapsPoller({
    fetchFn: async (windowS, limit) => {
      try {
        const args = {};
        args["windowS"] = windowS;
        args["limit"] = limit;
        return PG.fromInvoke(await invoke("fetch_mystique_power_continuity_gaps", args), windowS, limit);
      } catch (e) {
        return PG.fromInvoke(null);
      }
    },
    onCard: (card) => PG.renderGapsCard(host, card),
    doc: document,
  });
  powerContinuityGapsCtrl.start();
  host.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-window-preset")) void powerContinuityGapsCtrl.selectWindow(Number(t.getAttribute("data-window-preset")));
    if (t.getAttribute("data-limit-preset")) void powerContinuityGapsCtrl.selectLimit(Number(t.getAttribute("data-limit-preset")));
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startPowerContinuityGaps);
else startPowerContinuityGaps();
// v1.124 power-continuity-gaps wiring end

// v1.127 dht-continuity wiring begin
let dhtContinuityCtrl = null;
function startDhtContinuity() {
  const host = document.getElementById("dht-continuity");
  if (!host || !window.DhtContinuity || dhtContinuityCtrl) return;
  const DC = window.DhtContinuity;
  DC.renderDhtContinuityCard(host, DC.buildDhtContinuityCard(DC.createDhtContinuityState()));
  dhtContinuityCtrl = DC.createDhtContinuityPoller({
    fetchFn: async (windowS, limit) => {
      try {
        const args = {};
        args["windowS"] = windowS;
        args["limit"] = limit;
        return DC.fromInvoke(await invoke("fetch_sabretooth_dht_continuity", args), windowS, limit);
      } catch (e) {
        return DC.fromInvoke(null);
      }
    },
    onCard: (card) => DC.renderDhtContinuityCard(host, card),
    doc: document,
  });
  dhtContinuityCtrl.start();
  host.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-window-preset")) void dhtContinuityCtrl.selectWindow(Number(t.getAttribute("data-window-preset")));
    if (t.getAttribute("data-limit-preset")) void dhtContinuityCtrl.selectLimit(Number(t.getAttribute("data-limit-preset")));
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startDhtContinuity);
else startDhtContinuity();
// v1.127 dht-continuity wiring end

// v1.130 hours-cost wiring begin
let hoursCostCtrl = null;
function startHoursCost() {
  const host = document.getElementById("hours-cost");
  if (!host || host.id !== "hours-cost" || !window.HoursCost || hoursCostCtrl) return;
  const HC = window.HoursCost;
  HC.renderHoursCostCard(host, HC.buildHoursCostCard(HC.createHoursCostState()));
  hoursCostCtrl = HC.createHoursCostController({
    fetchFn: async () => {
      try {
        return HC.fromInvoke(await invoke("fetch_mystique_energy_hours_cost"));
      } catch (e) {
        return HC.fromInvoke(null);
      }
    },
    onCard: (card) => HC.renderHoursCostCard(host, card),
    doc: document,
  });
  hoursCostCtrl.start();
  host.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute("data-hours-cost-toggle") === "yesterday") hoursCostCtrl.toggleYesterday();
  });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startHoursCost);
else startHoursCost();
// v1.130 hours-cost wiring end

// v1.133 loadshed-dryrun-table wiring begin
let loadshedTableCtrl = null;
function startSentinelLoadshedTable() {
  const host = document.getElementById("sentinel-loadshed-table");
  if (!host || host.id !== "sentinel-loadshed-table" || !window.SentinelLoadshedTable || loadshedTableCtrl) return;
  const LT = window.SentinelLoadshedTable;
  LT.renderLoadshedTable(host, LT.buildLoadshedTableView(LT.createLoadshedTableState()));
  loadshedTableCtrl = LT.createLoadshedTableController({
    fetchFn: async () => {
      try {
        return LT.fromInvoke(await invoke("fetch_loadshed_dryrun_table"));
      } catch (e) {
        return LT.fromInvoke(null);
      }
    },
    onView: (view) => LT.renderLoadshedTable(host, view),
    doc: document,
  });
  loadshedTableCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startSentinelLoadshedTable);
else startSentinelLoadshedTable();
// v1.133 loadshed-dryrun-table wiring end

// v1.136 mystique-energy-pending wiring begin
let mystiqueEnergyPendingCtrl = null;
function startMystiqueEnergyPending() {
  const host = document.getElementById("mystique-energy-pending");
  if (!host || host.id !== "mystique-energy-pending" || !window.MystiqueEnergyPending || mystiqueEnergyPendingCtrl) return;
  const MEP = window.MystiqueEnergyPending;
  MEP.renderMystiqueEnergyPending(host, MEP.buildMystiqueEnergyPendingView(MEP.createMystiqueEnergyPendingState()));
  mystiqueEnergyPendingCtrl = MEP.createMystiqueEnergyPendingController({
    fetchFn: async () => {
      try {
        return MEP.fromInvoke(await invoke("fetch_mystique_energy_pending"));
      } catch (e) {
        return MEP.fromInvoke(null);
      }
    },
    onView: (view) => MEP.renderMystiqueEnergyPending(host, view),
    doc: document,
  });
  mystiqueEnergyPendingCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startMystiqueEnergyPending);
else startMystiqueEnergyPending();
// v1.136 mystique-energy-pending wiring end

// v1.139 loadshed-dryrun-active wiring begin
let loadshedActiveCtrl = null;
function startSentinelLoadshedActive() {
  const host = document.getElementById("sentinel-loadshed-active");
  if (!host || host.id !== "sentinel-loadshed-active" || !window.LoadshedDryrunActive || loadshedActiveCtrl) return;
  const LA = window.LoadshedDryrunActive;
  LA.renderLoadshedDryrunActive(host, LA.buildLoadshedDryrunActiveView(LA.createLoadshedDryrunActiveState()));
  loadshedActiveCtrl = LA.createLoadshedDryrunActiveController({
    fetchFn: async () => {
      try {
        return LA.fromInvoke(await invoke("fetch_loadshed_dryrun_active"));
      } catch (e) {
        return LA.fromInvoke(null);
      }
    },
    onView: (view) => LA.renderLoadshedDryrunActive(host, view),
    doc: document,
  });
  loadshedActiveCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startSentinelLoadshedActive);
else startSentinelLoadshedActive();
// v1.139 loadshed-dryrun-active wiring end

// v1.146 loadshed-dryrun-trigger wiring begin
let loadshedTriggerCtrl = null;
function startSentinelLoadshedTrigger() {
  const host = document.getElementById("sentinel-loadshed-trigger");
  if (!host || host.id !== "sentinel-loadshed-trigger" || !window.LoadshedDryrunTrigger || loadshedTriggerCtrl) return;
  const LG = window.LoadshedDryrunTrigger;
  LG.renderLoadshedDryrunTrigger(host, LG.buildLoadshedDryrunTriggerView(LG.createLoadshedDryrunTriggerState()));
  loadshedTriggerCtrl = LG.createLoadshedDryrunTriggerController({
    fetchFn: async () => {
      try {
        return LG.fromInvoke(await invoke("fetch_loadshed_dryrun_trigger"));
      } catch (e) {
        return LG.fromInvoke(null);
      }
    },
    onView: (view) => LG.renderLoadshedDryrunTrigger(host, view),
    doc: document,
  });
  loadshedTriggerCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startSentinelLoadshedTrigger);
else startSentinelLoadshedTrigger();
// v1.146 loadshed-dryrun-trigger wiring end

// v1.142 link-health-sessions wiring begin
let linkHealthSessionsCtrl = null;
function startSabretoothLinkSessions() {
  const host = document.getElementById("sabretooth-link-sessions");
  if (!host || host.id !== "sabretooth-link-sessions" || !window.LinkHealthSessions || linkHealthSessionsCtrl) return;
  const LS = window.LinkHealthSessions;
  LS.renderLinkHealthSessions(host, LS.buildLinkHealthSessionsView(LS.createLinkHealthSessionsState()));
  linkHealthSessionsCtrl = LS.createLinkHealthSessionsPoller({
    fetchFn: async () => {
      try {
        return LS.fromInvoke(await invoke("fetch_sabretooth_link_health_sessions", { windowS: 86400, limit: 200 }), 86400, 200);
      } catch (e) {
        return LS.fromInvoke(null);
      }
    },
    onView: (view) => LS.renderLinkHealthSessions(host, view),
    doc: document,
  });
  linkHealthSessionsCtrl.start();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startSabretoothLinkSessions);
else startSabretoothLinkSessions();
// v1.142 link-health-sessions wiring end
