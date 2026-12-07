(() => {
  const time = document.getElementById("dateTime");
  const timezone = document.getElementById("systemTimezone");
  const batteryLabel = document.getElementById("systemBattery");

  function updateClock() {
    const now = new Date();
    if (time) {
      time.textContent = new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      }).format(now);
      time.title = "Uses this device's local date and time.";
    }
    if (timezone) {
      timezone.textContent = Intl.DateTimeFormat().resolvedOptions().timeZone || "Local time";
      timezone.title = "Time zone from this device's regional settings.";
    }
  }

  updateClock();
  window.setInterval(updateClock, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) updateClock();
  });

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
