const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const config = fs.readFileSync(path.join(root, "onedrive-config.js"), "utf8");
const storage = fs.readFileSync(path.join(root, "onedrive-storage.js"), "utf8");
const redirect = fs.readFileSync(path.join(root, "onedrive-redirect.html"), "utf8");
const filesPage = fs.readFileSync(path.join(root, "files.html"), "utf8");
const filesScript = fs.readFileSync(path.join(root, "files.js"), "utf8");

test("OneDrive backup uses a delegated token limited to Han's app folder", () => {
  assert.match(storage, /Files\.ReadWrite\.AppFolder/);
  assert.match(storage, /login\.microsoftonline\.com\/consumers/);
  assert.match(storage, /BrowserCacheLocation\.SessionStorage/);
  assert.match(storage, /special\/approot/);
  assert.doesNotMatch(storage, /Files\.ReadWrite\.All|clientSecret|client_secret/);
  assert.match(config, /client ID is public/);
});

test("OneDrive popup flow has a dedicated MSAL redirect bridge", () => {
  assert.match(redirect, /@azure\/msal-browser@5\.31\.1\/redirect-bridge/);
  assert.match(redirect, /broadcastResponseToMainFrame/);
  assert.match(storage, /onedrive-redirect\.html/);
});

test("Han Files makes OneDrive transfers explicit and keeps local files", () => {
  assert.match(filesPage, /Connect OneDrive/);
  assert.match(filesPage, /Back up to OneDrive/);
  assert.match(filesPage, /Restore from OneDrive/);
  assert.match(filesScript, /window\.confirm\("Upload a single backup copy/);
  assert.match(filesScript, /browser copies are unchanged/);
  assert.match(filesScript, /HanStorage\.restoreBackup\(backup\)/);
});

