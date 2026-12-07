const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "desktop-status.js"), "utf8");
const page = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function runStatus(getBattery) {
  const elements = {
    dateTime: { textContent: "Loading local time…", title: "" },
    systemTimezone: { textContent: "", title: "" },
    systemBattery: { hidden: true, textContent: "", title: "" }
  };
  const documentHandlers = {};
  const context = vm.createContext({
    Date,
    Intl,
    document: {
      hidden: false,
      getElementById: (id) => elements[id],
      addEventListener: (name, handler) => { documentHandlers[name] = handler; }
    },
    navigator: getBattery ? { getBattery } : {},
    window: { setInterval() {} }
  });
  vm.runInContext(source, context, { filename: "desktop-status.js" });
  return { elements, documentHandlers };
}

test("desktop clock immediately shows device-local date and time", () => {
  assert.match(page, /\.system-status\{position:fixed;right:28px;bottom:22px/);
  assert.match(page, /id="system-status|class="system-status" aria-label="Laptop status"/);
  const inline = page.match(/class="system-status"[\s\S]*?<\/div>\s*<script>([\s\S]*?)<\/script>/);
  assert.ok(inline, "expected the inline clock fallback after the desktop header");
  const elements = {
    dateTime: { textContent: "Loading local time…" },
    systemTimezone: { textContent: "" }
  };
  const context = vm.createContext({
    Date,
    Intl,
    document: {
      hidden: false,
      getElementById: (id) => elements[id],
      addEventListener() {}
    },
    window: { setInterval() {} }
  });
  vm.runInContext(inline[1], context, { filename: "desktop-clock-inline.js" });
  assert.notEqual(elements.dateTime.textContent, "Loading local time…");
  assert.ok(elements.dateTime.textContent.length > 0);
  assert.ok(elements.systemTimezone.textContent.length > 0);
});

test("desktop status explains when battery percentage is unavailable", () => {
  const { elements } = runStatus();
  assert.equal(elements.systemBattery.hidden, false);
  assert.equal(elements.systemBattery.textContent, "Battery unavailable");
});

test("desktop status shows and refreshes battery percentage", async () => {
  const handlers = {};
  const battery = {
    level: 0.42,
    charging: false,
    addEventListener: (name, handler) => { handlers[name] = handler; }
  };
  const { elements } = runStatus(async () => battery);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements.systemBattery.textContent, "42%");
  battery.level = 0.81;
  battery.charging = true;
  handlers.levelchange();
  assert.equal(elements.systemBattery.textContent, "81% ⚡");
});

