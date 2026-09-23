const { invoke } = window.__TAURI__.core;

async function load() {
  const healthEl = document.getElementById("health");
  const powerEl = document.getElementById("power");
  const statusEl = document.getElementById("status");
  const dhtEl = document.getElementById("dht");

  try {
    const health = await invoke("fetch_health");
    healthEl.className = "ok";
    healthEl.textContent = health.status;
  } catch (e) {
    healthEl.className = "err";
    healthEl.textContent = String(e);
  }

  try {
    const power = await invoke("fetch_mystique_power");
    powerEl.className = "watts";
    powerEl.innerHTML =
      `<span>${power.power_w}</span><span class="unit">W</span>`;
  } catch (e) {
    powerEl.className = "err";
    powerEl.textContent = String(e);
  }

  try {
    const st = await invoke("fetch_sabretooth_status");
    statusEl.className = "ok";
    statusEl.textContent = st.status;
  } catch (e) {
    statusEl.className = "err";
    statusEl.textContent = String(e);
  }

  try {
    const dht = await invoke("fetch_sabretooth_dht");
    dhtEl.className = "dht";
    dhtEl.innerHTML =
      `<span>${dht.temperature_c}</span><span class="unit">°C</span>` +
      `<span class="sep">·</span>` +
      `<span>${dht.humidity_pct}</span><span class="unit">%</span>`;
  } catch (e) {
    dhtEl.className = "err";
    dhtEl.textContent = String(e);
  }
}

document.getElementById("refresh").addEventListener("click", load);
window.addEventListener("DOMContentLoaded", load);
