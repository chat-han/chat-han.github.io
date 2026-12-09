const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const settingsSource = fs.readFileSync(path.join(__dirname, "..", "settings.js"), "utf8");

function makeHarness({ initialRow = null, insertRace = false, rejectUpsert = false, deferSession = false } = {}) {
  const allInputs = [];
  const groups = {};
  const swatches = ["default", "midnight", "ocean", "sunset", "slate"].map((key) => makeElement({ dataset: { bg: key } }));
  for (const group of ["startupChecks", "pinnedChecks"]) {
    const options = group === "startupChecks"
      ? ["welcome", "ai", "code", "write", "research", "files", "link", "settings", "account", "store", "admin"]
      : ["ai", "write", "code", "research", "files", "link", "settings", "account", "store", "admin"];
    const elements = options.map((value) => {
      const element = makeElement({ value, type: "checkbox", checked: false });
      allInputs.push(element);
      return element;
    });
    groups[group] = elements;
  }
  const elements = {
    saveStatus: makeElement(),
    loginPrompt: makeElement({ hidden: true }),
    wallpaperPreview: makeElement({ hidden: true }),
    backgroundStatus: makeElement(),
    wallpaperFile: makeElement({ type: "file" }),
    resetPositions: makeElement(),
    startupChecks: makeElement(),
    pinnedChecks: makeElement()
  };
  elements.startupChecks.querySelectorAll = () => groups.startupChecks;
  elements.pinnedChecks.querySelectorAll = () => groups.pinnedChecks;
  let row = initialRow && structuredClone(initialRow);
  let writes = [];
  let selectCount = 0;
  let releaseSession;
  const client = {
    auth: { getSession: () => deferSession ? new Promise((resolve) => { releaseSession = resolve; }) : Promise.resolve({ data: { session: { user: { id: "user-1" } } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            selectCount++;
            if (insertRace && selectCount === 1) return { data: null, error: null };
            return { data: row && structuredClone(row), error: null };
          }
        })
      }),
      insert: async (value) => {
        if (insertRace) return { error: { code: "23505", message: "already exists" } };
        row = { ...structuredClone(value), ...structuredClone(defaultRow()) };
        return { error: null };
      },
      upsert: async (value) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        writes.push(structuredClone(value));
        if (rejectUpsert) return { error: { message: "network unavailable" } };
        row = { ...row, ...structuredClone(value) };
        return { error: null };
      }
    }),
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "https://assets.example/image.webp" } }), remove: async () => ({ error: null }) }) }
  };
  const document = {
    body: { classList: { add() {} } },
    getElementById: (id) => elements[id],
    querySelectorAll: (selector) => selector === ".swatch" ? swatches : selector === "input, button" ? [...allInputs, elements.wallpaperFile, elements.resetPositions, ...swatches] : []
  };
  const windowEvents = {};
  const context = vm.createContext({
    document,
    window: { rangersSupabase: client, addEventListener: (name, handler) => { windowEvents[name] = handler; } },
    location: { search: "" },
    URLSearchParams,
    structuredClone,
    setTimeout,
    Date,
    parent: { postMessage() {} },
    console
  });
  vm.runInContext(settingsSource, context, { filename: "settings.js" });
  return { elements, groups, swatches, windowEvents, resolveSession: (value) => releaseSession(value), get row() { return row; }, get writes() { return writes; } };
}

function makeElement(properties = {}) {
  const handlers = {};
  const classes = new Set();
  return {
    ...properties,
    hidden: properties.hidden ?? false,
    checked: properties.checked ?? false,
    disabled: false,
    dataset: properties.dataset || {},
    style: {},
    classList: {
      add: (value) => classes.add(value),
      toggle: (value, enabled) => enabled ? classes.add(value) : classes.delete(value),
      contains: (value) => classes.has(value)
    },
    addEventListener: (name, handler) => { handlers[name] = handler; },
    dispatch: async (name, event = {}) => handlers[name]?.(event),
    querySelectorAll: () => []
  };
}

function defaultRow() {
  return {
    user_id: "user-1",
    background_key: "default",
    background_path: null,
    startup_apps: ["welcome"],
    pinned_apps: ["ai", "code"],
    desktop_positions: {}
  };
}

async function waitForWrites(harness, count) {
  for (let attempt = 0; attempt < 100 && harness.writes.length < count; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("settings recovers the current row after an insert race", async () => {
  const saved = { ...defaultRow(), startup_apps: ["code"], pinned_apps: ["admin"] };
  const harness = makeHarness({ initialRow: saved, insertRace: true });
  await harness.windowEvents.load();
  assert.equal(harness.groups.startupChecks.find((input) => input.value === "code").checked, true);
  assert.equal(harness.groups.pinnedChecks.find((input) => input.value === "admin").checked, true);
  assert.equal(harness.elements.saveStatus.textContent, "Synced with your Han account.");
});

test("preference controls stay disabled until account settings have loaded", async () => {
  const harness = makeHarness({ initialRow: defaultRow(), deferSession: true });
  const loading = harness.windowEvents.load();
  await Promise.resolve();
  assert.equal(harness.groups.startupChecks.find((input) => input.value === "code").disabled, true);
  harness.resolveSession({ data: { session: { user: { id: "user-1" } } } });
  await loading;
  assert.equal(harness.groups.startupChecks.find((input) => input.value === "code").disabled, false);
});

test("overlapping changes persist in order without losing the earlier choice", async () => {
  const harness = makeHarness({ initialRow: defaultRow() });
  await harness.windowEvents.load();
  const codeStartup = harness.groups.startupChecks.find((input) => input.value === "code");
  codeStartup.checked = true;
  const firstSave = harness.elements.startupChecks.dispatch("change");
  const adminPin = harness.groups.pinnedChecks.find((input) => input.value === "admin");
  adminPin.checked = true;
  const secondSave = harness.elements.pinnedChecks.dispatch("change");
  await Promise.all([firstSave, secondSave]);
  await waitForWrites(harness, 2);
  assert.equal(harness.row.startup_apps.includes("code"), true);
  assert.equal(harness.row.pinned_apps.includes("admin"), true, JSON.stringify({ row: harness.row, writes: harness.writes }));
  assert.deepEqual(harness.writes.map((write) => write.startup_apps.includes("code")), [true, true]);
  assert.equal(harness.elements.saveStatus.textContent, "Saved and synced to your account.");
});

test("a failed latest save restores the last confirmed preferences", async () => {
  const harness = makeHarness({ initialRow: defaultRow(), rejectUpsert: true });
  await harness.windowEvents.load();
  const adminPin = harness.groups.pinnedChecks.find((input) => input.value === "admin");
  adminPin.checked = true;
  await harness.elements.pinnedChecks.dispatch("change");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(adminPin.checked, false);
  assert.match(harness.elements.saveStatus.textContent, /network unavailable/);
});

