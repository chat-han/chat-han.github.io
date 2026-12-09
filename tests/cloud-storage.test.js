const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const baseMigration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261207100000_han_cloud_documents_and_drive_reward.sql"), "utf8");
const rewardMigration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261208100000_han_cloud_backup_reward.sql"), "utf8");
const hanAI = fs.readFileSync(path.join(root, "supabase", "functions", "han-ai", "index.ts"), "utf8");
const filesPage = fs.readFileSync(path.join(root, "files.html"), "utf8");
const filesScript = fs.readFileSync(path.join(root, "files.js"), "utf8");

test("Han Cloud is private and enforces per-file and per-account quotas", () => {
  assert.match(baseMigration, /alter table public\.han_user_documents enable row level security/i);
  assert.match(baseMigration, /auth\.uid\(\) = user_id/i);
  assert.match(baseMigration, /new\.bytes_used > 10485760/);
  assert.match(baseMigration, /between 0 and 52428800/);
  assert.match(baseMigration, /HAN_CLOUD_ACCOUNT_LIMIT/);
  assert.match(baseMigration, /han_my_cloud_storage_usage/);
  assert.match(filesScript, /50 \* 1024 \* 1024/);
});

test("Han Cloud uploads are optional and preserve local copies at quota", () => {
  assert.match(filesPage, /Back up to Han Cloud/);
  assert.match(filesPage, /50 MB per account/);
  assert.match(filesScript, /window\.confirm\("Save copies of all Han files/);
  assert.match(filesScript, /browser copies are safe/);
  assert.match(filesScript, /han_user_documents/);
  assert.match(filesPage, /Download backup/);
});

test("the first saved Han Cloud document awards the free account backup bonus once", () => {
  assert.match(rewardMigration, /create table if not exists public\.han_cloud_backup_rewards/);
  assert.match(rewardMigration, /after insert on public\.han_user_documents/);
  assert.match(rewardMigration, /on conflict \(user_id\) do nothing/);
  assert.match(rewardMigration, /drop table if exists public\.han_drive_backup_rewards/);
  assert.match(hanAI, /han_cloud_backup_rewards/);
  assert.match(hanAI, /cloudBackupBonus \? 40 : 30/);
  assert.doesNotMatch(hanAI, /googleapis\.com\/drive/);
});

test("Han Files has no Google Drive OAuth or Drive upload code", () => {
  assert.doesNotMatch(filesPage, /accounts\.google\.com|driveClientId|Connect Google Drive/i);
  assert.doesNotMatch(filesScript, /googleapis\.com|hanDriveClientId|claim-drive-backup/i);
});

