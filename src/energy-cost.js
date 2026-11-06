/**
 * v1.56 — Mystique energy-cost card (window.EnergyCost). Read-only model + render/catch helpers.
 * Prices and kWh print at the API's own precision; euro totals go through BillCard.formatEur (cents).
 * Prices come only from the response. Never a raw exception. DOM writes are textContent / createElement only.
 * main.js owns the 300000 ms poll (paused while hidden) and the days toggle.
 */
(function (global) {
  "use strict";

  var ENERGY_COST_POLL_MS = 300000;
  var ENERGY_COST_DAYS_KEY = "magneto.desktop.energyCostDays";
  var CAPTION_7 = "7 days, incl. today so far";
  var CAPTION_31 = "30 days + today, incl. today so far";
  var VAT_NOTE = "ex-VAT, before taxes/fees";
  var E_SCHEMA = "energy cost: unsupported schema";
  var E_BAD = "energy cost unavailable (bad payload)";
  var E_DAYS = "days unavailable";
  var WAITING_RE = /^no .+ yet \(FastAPI 503\)$/;
  var C_GREY = "#6b7280";
  var C_RED = "#f0a8a8";

  function formatEur(v) {
    var bc = global.BillCard;
    if (!bc || typeof bc.formatEur !== "function") return null;
    return bc.formatEur(v);
  }

  /** API JSON number spelling (shortest round-trip). Null when the value is not a finite number. */
  function apiNum(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    var s = JSON.stringify(v);
    return typeof s === "string" ? s : null;
  }

  function normalizeEnergyCost(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: E_BAD };
    if (body.schema_version !== 1) return { ok: false, error: E_SCHEMA };
    var totals = body.totals;
    if (!totals || typeof totals !== "object" || Array.isArray(totals) || !Array.isArray(body.days)) {
      return { ok: false, error: E_BAD };
    }
    var kwh = totals.kwh;
    var energy = totals.energy_eur;
    var power = totals.power_eur;
    var total = totals.total_eur;
    if (
      typeof kwh !== "number" || !Number.isFinite(kwh) ||
      typeof energy !== "number" || !Number.isFinite(energy) ||
      typeof power !== "number" || !Number.isFinite(power) ||
      typeof total !== "number" || !Number.isFinite(total)
    ) {
      return { ok: false, error: E_BAD };
    }
    var prices = body.prices;
    if (!prices || typeof prices !== "object" || Array.isArray(prices)) prices = null;
    return {
      ok: true,
      daysRequested: body.days_requested === 31 ? 31 : 7,
      prices: prices,
      days: body.days,
      totals: { kwh: kwh, energy_eur: energy, power_eur: power, total_eur: total },
      vatIncluded: prices ? prices.vat_included : undefined,
    };
  }

  /** M = wh == null. P = partial && wh != null. Omit a zero side. Both zero → no note. */
  function lowerBoundNote(x) {
    var days = Array.isArray(x) ? x : x && Array.isArray(x.days) ? x.days : null;
    if (!days) return null;
    var m = 0;
    var p = 0;
    for (var i = 0; i < days.length; i++) {
      var d = days[i];
      if (!d || typeof d !== "object") continue;
      if (d.wh == null) m += 1;
      else if (d.partial === true) p += 1;
    }
    if (m === 0 && p === 0) return null;
    var parts = ["lower bound"];
    if (m !== 0) parts.push(m + " missing");
    if (p !== 0) parts.push(p + " partial");
    return parts.join(" · ");
  }

  function priceLine(model) {
    if (!model || model.ok !== true) return null;
    var pr = model.prices;
    if (!pr || typeof pr !== "object") return null;
    var e = apiNum(pr.energy_eur_per_kwh);
    var d = apiNum(pr.power_eur_per_day);
    if (e == null || d == null) return null;
    return e + " €/kWh · " + d + " €/day";
  }

  function totalsLine(model) {
    if (!model || model.ok !== true || !model.totals) return null;
    var t = model.totals;
    var k = apiNum(t.kwh);
    var e = formatEur(t.energy_eur);
    var pwr = formatEur(t.power_eur);
    var tot = formatEur(t.total_eur);
    if (k == null || e == null || pwr == null || tot == null) return null;
    return k + " kWh · energy " + e + " · power " + pwr + " · total " + tot;
  }

  function errorColor(text) {
    return WAITING_RE.test(String(text == null ? "" : text)) ? C_GREY : C_RED;
  }

  function renderEnergyCost(model) {
    if (!model || model.ok !== true) {
      var err = (model && model.error) || E_BAD;
      return { ok: false, error: err, color: errorColor(err), caption: null, prices: null, totals: null, lower: null, vat: null };
    }
    var vat = model.vatIncluded === false ? VAT_NOTE : null;
    return {
      ok: true,
      error: null,
      color: null,
      caption: model.daysRequested === 31 ? CAPTION_31 : CAPTION_7,
      prices: priceLine(model),
      totals: totalsLine(model),
      lower: lowerBoundNote(model),
      vat: vat,
    };
  }

  function rawText(e) {
    if (e && typeof e === "object" && typeof e.message === "string" && e.message) return e.message;
    if (e == null) return "";
    return String(e);
  }

  /** Fixed shapes pass through ErrText.safe. The schema string is not one of those shapes, so it is kept whole. */
  function catchEnergyCost(e) {
    var s = String(rawText(e)).trim();
    if (s === E_SCHEMA || s === E_DAYS) return s;
    var et = global.ErrText;
    if (et && typeof et.safe === "function") return et.safe(s, "energy cost");
    return "energy cost unreachable";
  }

  function readStoredEnergyCostDays(storage) {
    try {
      return storage && storage.getItem(ENERGY_COST_DAYS_KEY) === "31" ? 31 : 7;
    } catch (e) {
      return 7;
    }
  }

  function writeStoredEnergyCostDays(storage, days) {
    try {
      if (!storage) return;
      if (days === 31) storage.setItem(ENERGY_COST_DAYS_KEY, "31");
      else storage.removeItem(ENERGY_COST_DAYS_KEY);
    } catch (e2) {
      /* storage unavailable: the pick is not remembered */
    }
  }

  function addLine(host, text, className, color) {
    if (!text) return;
    var p = document.createElement("p");
    p.className = className;
    p.textContent = text;
    if (color) p.style.color = color;
    host.appendChild(p);
  }

  /** textContent / createElement only. `days` is the toggle selection (7 or 31), not the days strip. */
  function paintEnergyCost(host, view, days) {
    if (!host || typeof host.replaceChildren !== "function") return;
    host.replaceChildren();
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ec-toggle";
    btn.setAttribute("data-energy-cost-toggle", "1");
    btn.textContent = days === 31 ? CAPTION_31 : CAPTION_7;
    host.appendChild(btn);
    if (!view || view.ok !== true) {
      addLine(host, (view && view.error) || "loading…", "ec-line", view && view.color);
      return;
    }
    addLine(host, view.prices, "ec-muted", null);
    addLine(host, view.totals, "ec-line", null);
    addLine(host, view.lower, "ec-line", "#9ca3af");
    addLine(host, view.vat, "ec-muted", null);
  }

  global.EnergyCost = {
    ENERGY_COST_POLL_MS: ENERGY_COST_POLL_MS,
    ENERGY_COST_DAYS_KEY: ENERGY_COST_DAYS_KEY,
    CAPTION_7: CAPTION_7,
    CAPTION_31: CAPTION_31,
    VAT_NOTE: VAT_NOTE,
    normalizeEnergyCost: normalizeEnergyCost,
    lowerBoundNote: lowerBoundNote,
    priceLine: priceLine,
    totalsLine: totalsLine,
    renderEnergyCost: renderEnergyCost,
    catchEnergyCost: catchEnergyCost,
    errorColor: errorColor,
    readStoredEnergyCostDays: readStoredEnergyCostDays,
    writeStoredEnergyCostDays: writeStoredEnergyCostDays,
    paintEnergyCost: paintEnergyCost,
  };
})(typeof window !== "undefined" ? window : globalThis);
