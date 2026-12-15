const $ = (id) => document.getElementById(id);
const TEXT_EXTENSIONS = new Set(["txt", "md", "json", "html", "css", "js", "py", "java", "cpp", "go"]);
const CLOUD_QUOTA_BYTES = 50 * 1024 * 1024;
let documents = [];
let cloudUserId = null;

function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").style.color = error ? "#ffb2ae" : "";
}

function safeFileName(value) {
  return (value || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
}

function downloadText(name, contents, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadDocument(item) {
  const extension = item.kind === "research" ? "json" : item.kind === "write" && item.format === "html" ? "html" : "txt";
  downloadText(safeFileName(item.title) + "." + extension, item.content, extension === "html" ? "text/html;charset=utf-8" : "text/plain;charset=utf-8");
}

function renderFiles() {
  const query = $("search").value.trim().toLowerCase();
  const list = $("files");
  list.replaceChildren();
  const matches = documents.filter((item) => item.title.toLowerCase().includes(query) || item.kind.includes(query));
  if (!matches.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    const title = document.createElement("strong");
    title.textContent = query ? "No matching files" : "Your Han files will show up here";
    const detail = document.createElement("span");
    detail.textContent = query ? "Try a different name." : "Create a document, a research project, or import a text file.";
    empty.append(title, detail);
    list.append(empty);
    return;
  }
  for (const item of matches) {
    const row = document.createElement("article");
    row.className = "file-row";
    const icon = document.createElement("span");
    icon.className = "file-icon";
    icon.textContent = item.kind === "research" ? "RSH" : item.kind === "write" ? "DOC" : "FILE";
    const info = document.createElement("div");
    info.className = "file-info";
    const title = document.createElement("strong");
    title.textContent = item.title;
    const meta = document.createElement("small");
    meta.textContent = (item.kind === "research" ? "Research project" : item.kind === "write" ? "Han Write document" : "Text file") + " · " + new Date(item.updatedAt).toLocaleString();
    info.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "file-actions";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = item.kind === "research" ? "Open Research" : "Open Write";
    open.addEventListener("click", () => parent.postMessage({ type: "han-open-app", app: item.kind === "research" ? "research" : "write", id: item.id }, location.origin));
    const download = document.createElement("button");
    download.type = "button";
    download.textContent = "Download";
    download.addEventListener("click", () => downloadDocument(item));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Delete";
    remove.addEventListener("click", async () => {
      if (!window.confirm("Delete “" + item.title + "” from this browser?")) return;
      try {
        await HanStorage.deleteDocument(item.id);
        await refreshFiles();
        setStatus("File deleted from this browser.");
      } catch (error) { setStatus(error.message || "Could not delete this file.", true); }
    });
    actions.append(open, download, remove);
    row.append(icon, info, actions);
    list.append(row);
  }
}

async function updateUsage() {
  const estimate = await HanStorage.getStorageEstimate();
  if (!estimate?.quota) {
    $("usage").textContent = "The browser does not report a storage quota.";
    return;
  }
  const used = HanStorage.formatBytes(estimate.usage || 0);
  const quota = HanStorage.formatBytes(estimate.quota);
  const percent = Math.min(100, Math.round((estimate.usage || 0) / estimate.quota * 100));
  $("usage").textContent = used + " of " + quota + " used (" + percent + "%). The browser sets this limit.";
}

async function refreshFiles() {
  documents = await HanStorage.listDocuments();
  renderFiles();
  await updateUsage();
}

async function refreshCloudUsage() {
  const client = window.hanSupabase;
  if (!client) {
    $("cloudUsage").textContent = "Han account service is loading.";
    return;
  }
  const { data, error } = await client.auth.getSession();
  if (error) {
    cloudUserId = null;
    for (const id of ["saveCloud", "restoreCloud", "clearCloud"]) $(id).disabled = true;
    $("cloudUsage").textContent = "Could not check Han Cloud.";
    return;
  }
  cloudUserId = data?.session?.user?.id || null;
  for (const id of ["saveCloud", "restoreCloud", "clearCloud"]) $(id).disabled = !cloudUserId;
  if (!cloudUserId) {
    $("cloudUsage").textContent = "Sign in to use your private Han Cloud space.";
    return;
  }
  const { data: usedValue, error: quotaError } = await client.rpc("han_my_cloud_storage_usage");
  if (quotaError) {
    $("cloudUsage").textContent = "Run the Han Cloud migration to enable private cloud storage.";
    return;
  }
  const used = Number(usedValue || 0);
  $("cloudUsage").textContent = HanStorage.formatBytes(used) + " of 50 MB used · " + HanStorage.formatBytes(Math.max(0, CLOUD_QUOTA_BYTES - used)) + " available.";
}

async function importTextFile(file) {
  if (!file) return;
  const extension = file.name.split(".").pop().toLowerCase();
  if (!TEXT_EXTENSIONS.has(extension) || file.size > 10 * 1024 * 1024) {
    setStatus("Choose a supported text file under 10 MB.", true);
    return;
  }
  try {
    await HanStorage.saveDocument({ kind: "file", title: file.name, content: await file.text() });
    await refreshFiles();
    setStatus("File imported into this browser.");
  } catch (error) { setStatus(error.message || "Could not import this file.", true); }
  $("filePicker").value = "";
}

async function downloadBackup() {
  try {
    downloadText("han-files-backup.json", HanStorage.makeBackup(await HanStorage.listDocuments()), "application/json;charset=utf-8");
    setStatus("Backup downloaded to your device.");
  } catch (error) { setStatus(error.message || "Could not create a backup.", true); }
}

async function restoreBackupFile(file) {
  if (!file) return;
  try {
    const count = await HanStorage.restoreBackup(await file.text());
    await refreshFiles();
    setStatus("Restored " + count + " file" + (count === 1 ? "" : "s") + ". Newer local copies were kept.");
  } catch (error) { setStatus(error.message || "Could not restore that backup.", true); }
  $("backupFile").value = "";
}

async function syncToHanCloud() {
  const client = window.hanSupabase;
  if (!client || !cloudUserId) return setStatus("Sign in to Han before using Han Cloud.", true);
  const localDocuments = await HanStorage.listDocuments();
  if (!localDocuments.length) return setStatus("There are no local Han files to back up.");
  if (!window.confirm("Save copies of all Han files in this browser to your private Han Cloud? It has a 50 MB per-account limit. Your browser copies stay here if the cloud fills up.")) return;
  if (!navigator.onLine) { try { window.HanCloudSync.queue(cloudUserId, localDocuments.map((item) => item.id)); setStatus("Backup queued. It will upload after this device reconnects while you’re signed in."); } catch (error) { setStatus(error.message || "Could not queue this backup.", true); } return; }
  setStatus("Saving a copy to your private Han Cloud…");
  const rows = localDocuments.map((item) => ({ user_id: cloudUserId, document_id: item.id, document: item }));
  try {
    for (let offset = 0; offset < rows.length; offset += 100) {
      const { error } = await client.from("han_user_documents").upsert(rows.slice(offset, offset + 100), { onConflict: "user_id,document_id" });
      if (error) throw error;
    }
    localStorage.setItem("hanAiCreditsUpdated", String(Date.now()));
    setStatus("Han Cloud backup complete. If you use the free plan, your first cloud backup raises your limit to 40 messages per rolling 24 hours.");
    await refreshCloudUsage();
  } catch (error) {
    await refreshCloudUsage();
    if (/HAN_CLOUD_ACCOUNT_LIMIT|HAN_CLOUD_FILE_LIMIT/i.test(error.message || "")) {
      return setStatus("Han Cloud is full. Your browser copies are safe. Download a backup or remove older Han Cloud copies to make room.", true);
    }
    setStatus(error.message || "Could not back up to Han Cloud.", true);
  }
}

async function restoreFromHanCloud() {
  const client = window.hanSupabase;
  if (!client || !cloudUserId) return setStatus("Sign in to Han before restoring Han Cloud files.", true);
  try {
    const { data, error } = await client.from("han_user_documents").select("document").eq("user_id", cloudUserId);
    if (error) throw error;
    if (!data?.length) return setStatus("No Han Cloud files were found for this account.");
    const count = await HanStorage.restoreBackup({ app: "Han", version: 1, documents: data.map((row) => row.document) });
    await refreshFiles();
    setStatus("Restored " + count + " file" + (count === 1 ? "" : "s") + " from Han Cloud. Newer browser copies were kept.");
  } catch (error) { setStatus(error.message || "Could not restore Han Cloud files.", true); }
}

async function clearHanCloud() {
  const client = window.hanSupabase;
  if (!client || !cloudUserId) return setStatus("Sign in to Han before removing Han Cloud files.", true);
  if (!window.confirm("Remove all Han Cloud copies for this account? Files saved in this browser will stay here.")) return;
  const { error } = await client.from("han_user_documents").delete().eq("user_id", cloudUserId);
  if (error) return setStatus(error.message || "Could not remove Han Cloud files.", true);
  await refreshCloudUsage();
  setStatus("Han Cloud copies removed. Browser files were kept.");
}

function setOneDriveStatus(message, error = false) {
  $("oneDriveStatus").textContent = message;
  $("oneDriveStatus").style.color = error ? "#ffb2ae" : "";
}

function setOneDriveButtons(connected) {
  $("connectOneDrive").disabled = !window.HanOneDrive?.isConfigured() || connected;
  $("backupOneDrive").disabled = !connected;
  $("restoreOneDrive").disabled = !connected;
  $("disconnectOneDrive").hidden = !connected;
}

async function refreshOneDriveStatus() {
  if (!window.HanOneDrive?.isConfigured()) {
    setOneDriveButtons(false);
    setOneDriveStatus("Not configured yet. Han’s owner needs to register the Microsoft app and add its client ID.");
    return;
  }
  try {
    const account = await window.HanOneDrive.accountStatus();
    setOneDriveButtons(account.connected);
    setOneDriveStatus(account.connected ? "Connected as " + account.username + ". Han can use its app folder only." : "Not connected. Your OneDrive stays untouched until you connect and confirm a backup.");
  } catch {
    setOneDriveButtons(false);
    setOneDriveStatus("Could not load Microsoft sign-in. Check your connection and retry.", true);
  }
}

async function connectOneDrive() {
  if (!window.HanOneDrive?.isConfigured()) return refreshOneDriveStatus();
  $("connectOneDrive").disabled = true;
  setOneDriveStatus("Opening secure Microsoft sign-in…");
  try {
    const account = await window.HanOneDrive.connect();
    setOneDriveButtons(true);
    setOneDriveStatus("Connected as " + account.username + ". Han has access only to its own OneDrive app folder.");
  } catch (error) {
    await refreshOneDriveStatus();
    setOneDriveStatus(error.message || "Could not connect OneDrive.", true);
  }
}

async function backupToOneDrive() {
  const items = await HanStorage.listDocuments();
  if (!items.length) return setOneDriveStatus("There are no Han files in this browser to back up.");
  if (!window.confirm("Upload a single backup copy of these Han files to the Han app folder in your OneDrive? It will use your Microsoft account’s available storage.")) return;
  $("backupOneDrive").disabled = true;
  setOneDriveStatus("Uploading your Han backup to OneDrive…");
  try {
    const result = await window.HanOneDrive.backup(HanStorage.makeBackup(items));
    setOneDriveStatus("OneDrive backup saved (" + HanStorage.formatBytes(result.size) + "). Your browser copies are unchanged.");
  } catch (error) {
    setOneDriveStatus(error.message || "Could not back up to OneDrive.", true);
  } finally { setOneDriveButtons(true); }
}

async function restoreFromOneDrive() {
  if (!window.confirm("Restore Han files from your OneDrive backup? Newer browser copies with the same ID will be kept.")) return;
  $("restoreOneDrive").disabled = true;
  setOneDriveStatus("Reading your Han backup from OneDrive…");
  try {
    const backup = await window.HanOneDrive.restore();
    const count = await HanStorage.restoreBackup(backup);
    await refreshFiles();
    setOneDriveStatus("Restored " + count + " file" + (count === 1 ? "" : "s") + " from OneDrive. Newer browser copies were kept.");
  } catch (error) {
    setOneDriveStatus(error.message || "Could not restore from OneDrive.", true);
  } finally { setOneDriveButtons(true); }
}

async function disconnectOneDrive() {
  $("disconnectOneDrive").disabled = true;
  try {
    await window.HanOneDrive.disconnect();
    setOneDriveStatus("Disconnected. Han’s OneDrive app folder remains in your account until you delete it there.");
  } catch (error) {
    setOneDriveStatus(error.message || "Could not disconnect OneDrive.", true);
  } finally { await refreshOneDriveStatus(); }
}

$("search").addEventListener("input", renderFiles);
$("newFile").addEventListener("click", async () => {
  try {
    const item = await HanStorage.saveDocument({ kind: "file", title: "New file", content: "" });
    await refreshFiles();
    parent.postMessage({ type: "han-open-app", app: "write", id: item.id }, location.origin);
  } catch (error) { setStatus(error.message || "Could not create a file.", true); }
});
$("uploadFile").addEventListener("click", () => $("filePicker").click());
$("filePicker").addEventListener("change", () => importTextFile($("filePicker").files?.[0]));
$("downloadBackup").addEventListener("click", downloadBackup);
$("restoreBackup").addEventListener("click", () => $("backupFile").click());
$("backupFile").addEventListener("change", () => restoreBackupFile($("backupFile").files?.[0]));
$("saveCloud").addEventListener("click", syncToHanCloud);
$("restoreCloud").addEventListener("click", restoreFromHanCloud);
$("clearCloud").addEventListener("click", clearHanCloud);
$("connectOneDrive").addEventListener("click", connectOneDrive);
$("backupOneDrive").addEventListener("click", backupToOneDrive);
$("restoreOneDrive").addEventListener("click", restoreFromOneDrive);
$("disconnectOneDrive").addEventListener("click", disconnectOneDrive);
HanStorage.subscribe(() => refreshFiles().catch(() => {}));
window.addEventListener("han-auth-state", () => refreshCloudUsage().catch(() => {}));

refreshFiles().then(refreshCloudUsage).then(refreshOneDriveStatus).catch((error) => setStatus(error.message || "Could not load files.", true));

