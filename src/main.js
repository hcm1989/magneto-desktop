const { invoke } = window.__TAURI__.core;

async function load() {
  const healthEl = document.getElementById("health");
  const powerEl = document.getElementById("power");
  const statusEl = document.getElementById("status");
  const dhtEl = document.getElementById("dht");
  const doorEl = document.getElementById("door");
  const manualEl = document.getElementById("manual");
  const autoEl = document.getElementById("auto");
  const cmd230vEl = document.getElementById("cmd230v");
  const apocalypseEl = document.getElementById("apocalypse");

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

  try {
    const door = await invoke("fetch_sabretooth_sentinel_door");
    doorEl.className = "ok";
    doorEl.textContent = door.door;
  } catch (e) {
    doorEl.className = "err";
    doorEl.textContent = String(e);
  }

  try {
    const manual = await invoke("fetch_sabretooth_sentinel_manual");
    manualEl.className = "ok";
    manualEl.textContent = manual.manual;
  } catch (e) {
    manualEl.className = "err";
    manualEl.textContent = String(e);
  }

  try {
    const auto = await invoke("fetch_sabretooth_sentinel_auto");
    autoEl.className = "ok";
    autoEl.textContent = auto.auto;
  } catch (e) {
    autoEl.className = "err";
    autoEl.textContent = String(e);
  }

  try {
    const cmd = await invoke("fetch_sabretooth_sentinel_cmd_230v");
    cmd230vEl.className = "ok";
    cmd230vEl.textContent = cmd.cmd_230v;
  } catch (e) {
    cmd230vEl.className = "err";
    cmd230vEl.textContent = String(e);
  }

  try {
    const ap = await invoke("fetch_apocalypse_status");
    apocalypseEl.className = ap.status === "online" ? "ok" : "off";
    apocalypseEl.textContent = ap.status;
  } catch (e) {
    apocalypseEl.className = "err";
    apocalypseEl.textContent = String(e);
  }
}

document.getElementById("refresh").addEventListener("click", load);
window.addEventListener("DOMContentLoaded", load);
