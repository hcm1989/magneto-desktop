/**
 * EDP Simples 3.45 kVA: 0.1671 €/kWh pre-discount → 0.1638 after 2%
 * (Helder; FT2026 K3426/340032072964). Display-only; not from API.
 */
var EDP_ENERGY_EUR_PER_KWH = 0.1638;

function powerEurPerHourTooltip() {
  return "energy only, 0.1638 €/kWh, no VAT/fixed";
}

/**
 * Live energy-only €/h from Mystique power_w.
 * Returns null → hide the line. Half-up milli-euros: Math.round(power_w * 1638 / 10000).
 */
function formatPowerEurPerHour(power_w) {
  if (typeof power_w !== "number" || !Number.isFinite(power_w) || power_w < 0) {
    return null;
  }
  var milli = Math.round((power_w * 1638) / 10000);
  return "≈ €" + (milli / 1000).toFixed(3) + "/h";
}
