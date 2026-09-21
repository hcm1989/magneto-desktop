const { invoke } = window.__TAURI__.core;

async function load() {
  const healthEl = document.getElementById("health");
  const powerEl = document.getElementById("power");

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
}

document.getElementById("refresh").addEventListener("click", load);
window.addEventListener("DOMContentLoaded", load);
