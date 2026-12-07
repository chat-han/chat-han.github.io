const $ = (id) => document.getElementById(id);
const TEXT_EXTENSIONS = new Set(["txt", "md", "json", "html", "css", "js", "py", "java", "cpp", "go"]);
let documents = [];
let accessToken = null;
let tokenClient = null;
let cloudUserId = null;
const CLOUD_QUOTA_BYTES = 50 * 1024 * 1024;
const HAN_AI_ENDPOINT = "https://hnhbavlgqbkxbvqdrlgh.supabase.co/functions/v1/han-ai";
const HAN_PUBLISHABLE_KEY = "sb_publishable_Lb2iv7AJ1bABxADToJ9g4Q_S6CczSYN";

function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").style.color = error ? "#ffb2ae" : "";
}

function escapeFileName(value) {
  return (value || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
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

function downloadDocument(item) {
  const extension = item.kind === "research" ? "json" : "txt";
  const blob = new Blob([item.content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = escapeFileName(item.title) + "." + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  $("usage").textContent = used + " of " + quota + " used (" + percent + "%). This limit is set by the browser.";
}

async function refreshFiles() {
  documents = await HanStorage.listDocuments();
  renderFiles();
  await updateUsage();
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
    const backup = HanStorage.makeBackup(await HanStorage.listDocuments());
    const url = URL.createObjectURL(new Blob([backup], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "han-files-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Backup downloaded. You can put that file in Google Drive yourself.");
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

function setDriveConnected(connected) {
  $("backupDrive").disabled = !connected;
  $("restoreDrive").disabled = !connected;
  $("connectDrive").textContent = connected ? "Reconnect Google Drive" : "Connect Google Drive";
  $("claimDriveBonus").disabled = !connected || !localStorage.getItem("hanPendingDriveBonusFile");
}

function initializeDrive() {
  const savedClientId = localStorage.getItem("hanDriveClientId") || "";
  $("driveClientId").value = savedClientId;
  const pending = localStorage.getItem("hanPendingDriveBonusFile");
  $("claimDriveBonus").hidden = !pending;
  $("claimDriveBonus").disabled = !pending || !accessToken;
  if (!savedClientId) setStatus("Local files are ready. Google Drive needs an OAuth client ID to connect.");
}

async function refreshCloudUsage() {
  const client = window.hanSupabase;
  if (!client) {
    $("cloudUsage").textContent = "Han account service is still loading.";
    return;
  }
  const { data, error } = await client.auth.getSession();
  if (error) {
    cloudUserId = null;
    for (const id of ["saveCloud", "restoreCloud", "clearCloud"]) $(id).disabled = true;
    $("cloudUsage").textContent = "Could not check Han Cloud storage.";
    return;
  }
  cloudUserId = data?.session?.user?.id || null;
  for (const id of ["saveCloud", "restoreCloud", "clearCloud"]) $(id).disabled = !cloudUserId;
  if (!cloudUserId) {
    $("cloudUsage").textContent = "Sign in to use your private 50 MB Han Cloud space.";
    return;
  }
  const result = await client.rpc("han_my_cloud_storage_usage");
  if (result.error) {
    $("cloudUsage").textContent = "Run the Han Cloud migration to enable private cloud storage.";
    return;
  }
  const used = Number(result.data || 0);
  const remaining = Math.max(0, CLOUD_QUOTA_BYTES - used);
  $("cloudUsage").textContent = HanStorage.formatBytes(used) + " of 50 MB used · " + HanStorage.formatBytes(remaining) + " available.";
  if (used >= CLOUD_QUOTA_BYTES) {
    const promptKey = "hanDriveQuotaPrompt:" + cloudUserId;
    const lastPrompt = Number(localStorage.getItem(promptKey) || 0);
    if (Date.now() - lastPrompt > 7 * 24 * 60 * 60 * 1000) {
      localStorage.setItem(promptKey, String(Date.now()));
      if (window.confirm("Han Cloud has reached its 50 MB limit. Would you like to back up a copy of your browser's Han files to Google Drive? This upload is optional.")) {
        if (accessToken) await backupToDrive();
        else setStatus("Connect Google Drive, then choose Back up to Drive to make a copy.");
      } else setStatus("Han Cloud is full. Your browser files are still available; remove cloud copies to make room.");
    }
  } else if (used >= CLOUD_QUOTA_BYTES * 0.9) setStatus("Han Cloud is almost full. You can back up a copy to Google Drive.");
}

async function syncToHanCloud() {
  const client = window.hanSupabase;
  if (!client || !cloudUserId) return setStatus("Sign in to Han before using Han Cloud.", true);
  const localDocuments = await HanStorage.listDocuments();
  if (!localDocuments.length) return setStatus("There are no local Han files to back up.");
  if (!window.confirm("Upload a copy of all Han files in this browser to your private Han Cloud? Your account has a 50 MB limit. Files stay on this device if cloud storage fills up.")) return;
  setStatus("Saving a copy to your private Han Cloud…");
  const rows = localDocuments.map((document) => ({ user_id: cloudUserId, document_id: document.id, document }));
  try {
    for (let offset = 0; offset < rows.length; offset += 100) {
      const { error } = await client.from("han_user_documents").upsert(rows.slice(offset, offset + 100), { onConflict: "user_id,document_id" });
      if (error) throw error;
    }
    setStatus("Han files backed up to your private Han Cloud.");
    await refreshCloudUsage();
  } catch (error) {
    await refreshCloudUsage();
    if (/HAN_CLOUD_ACCOUNT_LIMIT|HAN_CLOUD_FILE_LIMIT/i.test(error.message || "")) {
      setStatus("Han Cloud has reached its 50 MB limit. Your browser copies are still safe. Back up to Google Drive or remove old cloud copies to make room.", true);
      if (window.confirm("Han Cloud is full. Back up your local Han files to Google Drive now? You can also remove old Han Cloud copies later.")) {
        if (accessToken) await backupToDrive();
        else setStatus("Connect Google Drive first, then choose Back up to Drive.");
      }
      return;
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

async function claimDriveBackupBonus(fileId) {
  if (!accessToken) return setStatus("Connect Google Drive before checking the backup reward.", true);
  const client = window.hanSupabase;
  if (!client) return setStatus("Han account service is still loading. Try again shortly.", true);
  const { data } = await client.auth.getSession();
  if (!data?.session?.access_token) return setStatus("Sign in to Han to claim the Drive backup reward.", true);
  try {
    const response = await fetch(HAN_AI_ENDPOINT, {
      method: "POST",
      headers: { apikey: HAN_PUBLISHABLE_KEY, Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "claim-drive-backup", driveFileId: fileId, googleAccessToken: accessToken })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Han could not verify the Drive backup yet.");
    localStorage.removeItem("hanPendingDriveBonusFile");
    $("claimDriveBonus").hidden = true;
    $("claimDriveBonus").disabled = true;
    localStorage.setItem("hanAiCreditsUpdated", String(Date.now()));
    setStatus(result.claimed ? "Drive backup verified. Your free Han limit is now 40 messages per 24 hours, permanently." : "Your Drive backup reward was already claimed.");
  } catch (error) {
    localStorage.setItem("hanPendingDriveBonusFile", fileId);
    $("claimDriveBonus").hidden = false;
    $("claimDriveBonus").disabled = false;
    setStatus(error.message || "The backup was saved, but Han could not verify the reward. Retry the check when connected.", true);
  }
}

function connectDrive() {
  const clientId = $("driveClientId").value.trim();
  if (!clientId) {
    setStatus("Add the Google OAuth client ID for Han, then connect. Ask a parent or guardian to help set it up.", true);
    $("driveClientId").focus();
    return;
  }
  if (!window.google?.accounts?.oauth2) {
    setStatus("Google's sign-in helper is still loading. Try Connect again in a moment.", true);
    return;
  }
  tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: "https://www.googleapis.com/auth/drive.file",
    callback: (response) => {
      if (response.error || !response.access_token) {
        setDriveConnected(false);
        setStatus("Google Drive connection was not completed. " + (response.error_description || response.error || ""), true);
        return;
      }
      accessToken = response.access_token;
      setDriveConnected(true);
      setStatus("Google Drive connected. Choose a backup action when you want to transfer files.");
    }
  });
  tokenClient.requestAccessToken({ prompt: "consent" });
}

async function driveRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: "Bearer " + accessToken, ...(options.headers || {}) }
  });
  if (!response.ok) {
    if (response.status === 401) {
      accessToken = null;
      setDriveConnected(false);
      throw new Error("Google Drive access expired. Connect again and retry.");
    }
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error?.message || "Google Drive request failed (" + response.status + ").");
  }
  return response;
}

async function backupToDrive() {
  if (!accessToken) return setStatus("Connect Google Drive first.", true);
  if (!documents.length) await refreshFiles();
  if (!window.confirm("Upload a copy of all Han files in this browser to your Google Drive? Google Drive uses your own account space. After Han verifies this backup, your free Han limit will permanently increase from 30 to 40 messages per 24 hours. Han checks only the backup file's name and type, not its contents.")) return;
  try {
    const backup = HanStorage.makeBackup(await HanStorage.listDocuments());
    const boundary = "han-" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
    const metadata = { name: "han-files-backup-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json", mimeType: "application/json", appProperties: { hanBackup: "true" } };
    const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(metadata) + "\r\n--" + boundary + "\r\nContent-Type: application/json\r\n\r\n" + backup + "\r\n--" + boundary + "--";
    const result = await driveRequest("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", {
      method: "POST",
      headers: { "Content-Type": "multipart/related; boundary=" + boundary },
      body
    }).then((response) => response.json());
    localStorage.setItem("hanPendingDriveBonusFile", result.id);
    $("claimDriveBonus").hidden = false;
    await claimDriveBackupBonus(result.id);
  } catch (error) { setStatus(error.message || "Could not back up to Google Drive.", true); }
}

async function restoreFromDrive() {
  if (!accessToken) return setStatus("Connect Google Drive first.", true);
  if (!window.confirm("Import the newest Han backup from Google Drive? Newer local copies will be kept.")) return;
  try {
    const query = encodeURIComponent("name contains 'han-files-backup-' and trashed = false");
    const listing = await driveRequest("https://www.googleapis.com/drive/v3/files?q=" + query + "&orderBy=modifiedTime%20desc&pageSize=20&fields=files(id,name,modifiedTime)").then((response) => response.json());
    const latest = listing.files?.[0];
    if (!latest) {
      setStatus("No Han backup was found in this Google Drive connection.");
      return;
    }
    const backup = await driveRequest("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(latest.id) + "?alt=media").then((response) => response.json());
    const count = await HanStorage.restoreBackup(backup);
    await refreshFiles();
    setStatus("Restored " + count + " file" + (count === 1 ? "" : "s") + " from " + latest.name + ".");
  } catch (error) { setStatus(error.message || "Could not restore from Google Drive.", true); }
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
$("saveDriveClientId").addEventListener("click", () => {
  const id = $("driveClientId").value.trim();
  if (id) localStorage.setItem("hanDriveClientId", id);
  else localStorage.removeItem("hanDriveClientId");
  setStatus(id ? "Google OAuth client ID saved in this browser." : "Google OAuth client ID cleared.");
});
$("connectDrive").addEventListener("click", connectDrive);
$("backupDrive").addEventListener("click", backupToDrive);
$("restoreDrive").addEventListener("click", restoreFromDrive);
$("saveCloud").addEventListener("click", syncToHanCloud);
$("restoreCloud").addEventListener("click", restoreFromHanCloud);
$("clearCloud").addEventListener("click", clearHanCloud);
$("claimDriveBonus").addEventListener("click", () => {
  const fileId = localStorage.getItem("hanPendingDriveBonusFile");
  if (fileId) claimDriveBackupBonus(fileId);
});
HanStorage.subscribe(() => refreshFiles().catch(() => {}));
window.addEventListener("han-auth-state", () => refreshCloudUsage().catch(() => {}));

refreshFiles().then(() => { initializeDrive(); refreshCloudUsage(); }).catch((error) => setStatus(error.message || "Could not load files.", true));

