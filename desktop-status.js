(() => {
  const batteryLabel = document.getElementById("systemBattery");

  function showBatteryUnavailable() {
    if (!batteryLabel) return;
    batteryLabel.hidden = false;
    batteryLabel.textContent = "Battery unavailable";
    batteryLabel.title = "This browser or device does not provide battery status.";
  }

  async function setupBatteryStatus() {
    if (!batteryLabel) return;
    if (typeof navigator.getBattery !== "function") {
      showBatteryUnavailable();
      return;
    }
    try {
      const battery = await navigator.getBattery();
      const render = () => {
        batteryLabel.hidden = false;
        batteryLabel.textContent = Math.round(battery.level * 100) + "%" + (battery.charging ? " ⚡" : "");
        batteryLabel.title = battery.charging ? "Laptop battery charging" : "Laptop battery level";
      };
      render();
      battery.addEventListener("levelchange", render);
      battery.addEventListener("chargingchange", render);
    } catch {
      showBatteryUnavailable();
    }
  }

  setupBatteryStatus();
})();

