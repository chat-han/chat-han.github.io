const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const migration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261207100000_han_cloud_documents_and_drive_reward.sql"), "utf8");
const driveReward = fs.readFileSync(path.join(root, "supabase", "functions", "han-ai", "index.ts"), "utf8");
const filesPage = fs.readFileSync(path.join(root, "files.html"), "utf8");
const filesScript = fs.readFileSync(path.join(root, "files.js"), "utf8");

test("Han Cloud is private and enforces per-file and per-account quotas", () => {
  assert.match(migration, /alter table public\.han_user_documents enable row level security/i);
  assert.match(migration, /auth\.uid\(\) = user_id/i);
  assert.match(migration, /new\.bytes_used > 10485760/);
  assert.match(migration, /between 0 and 52428800/);
  assert.match(migration, /HAN_CLOUD_ACCOUNT_LIMIT/);
  assert.match(migration, /han_my_cloud_storage_usage/);
  assert.match(filesScript, /50 \* 1024 \* 1024/);
});

test("Han Cloud uploads require a user click and preserve local copies at quota", () => {
  assert.match(filesPage, /Back up to Han Cloud/);
  assert.match(filesPage, /50 MB per-account limit/);
  assert.match(filesScript, /window\.confirm\("Upload a copy of all Han files/);
  assert.match(filesScript, /Files stay on this device/);
  assert.match(filesScript, /han_user_documents/);
});

test("the Drive bonus is verified on the server and granted once per account", () => {
  assert.match(filesScript, /action: "claim-drive-backup"/);
  assert.match(driveReward, /drive\/v3\/files/);
  assert.match(driveReward, /file\.appProperties\?\.hanBackup !== "true"/);
  assert.match(driveReward, /han_claim_drive_backup_bonus/);
  assert.match(migration, /user_id uuid primary key references auth\.users\(id\)/);
  assert.match(migration, /on conflict do nothing/);
  assert.match(driveReward, /driveBackupBonus \? 40 : 30/);
});

