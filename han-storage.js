(() => {
  const DATABASE = "han-workspace";
  const VERSION = 1;
  const STORE = "documents";
  const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
  let databasePromise;
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("han-workspace") : null;

  function notifyChanged() {
    channel?.postMessage({ type: "changed" });
    try { localStorage.setItem("hanWorkspaceUpdated", String(Date.now())); } catch {}
  }

  function subscribe(callback) {
    const onMessage = (event) => { if (event.data?.type === "changed") callback(); };
    channel?.addEventListener("message", onMessage);
    const onStorage = (event) => { if (event.key === "hanWorkspaceUpdated") callback(); };
    window.addEventListener("storage", onStorage);
    return () => {
      channel?.removeEventListener("message", onMessage);
      window.removeEventListener("storage", onStorage);
    };
  }

  function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("This browser does not support local file storage."));
        return;
      }
      const request = window.indexedDB.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open local file storage."));
      request.onblocked = () => reject(new Error("Close other Han tabs and reload to update local storage."));
    }).catch((error) => {
      databasePromise = null;
      throw error;
    });
    return databasePromise;
  }

  function runRequest(mode, makeRequest) {
    return openDatabase().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = makeRequest(transaction.objectStore(STORE));
      let result;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error("Could not access a local file."));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error("Local file storage failed."));
      transaction.onabort = () => reject(transaction.error || new Error("Local file storage was interrupted."));
    }));
  }

  async function getDocument(id) {
    return runRequest("readonly", (store) => store.get(id));
  }

  async function listDocuments() {
    const documents = await runRequest("readonly", (store) => store.getAll());
    return (documents || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async function saveDocument(input) {
    const content = String(input.content ?? "");
    if (new TextEncoder().encode(content).byteLength > MAX_DOCUMENT_BYTES) {
      throw new Error("A Han document can be up to 10 MB. Split larger files into smaller documents.");
    }
    const id = input.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "han-" + Date.now() + "-" + Math.random().toString(36).slice(2));
    const existing = input.id ? await getDocument(id) : null;
    const now = Date.now();
    const document = {
      id,
      kind: ["write", "research", "file"].includes(input.kind) ? input.kind : "file",
      title: String(input.title || "Untitled").trim().slice(0, 160) || "Untitled",
      content,
      format: input.format === "html" || existing?.format === "html" ? "html" : "text",
      createdAt: existing?.createdAt || input.createdAt || now,
      updatedAt: now
    };
    await runRequest("readwrite", (store) => store.put(document));
    notifyChanged();
    return document;
  }

  async function deleteDocument(id) {
    const result = await runRequest("readwrite", (store) => store.delete(id));
    notifyChanged();
    return result;
  }

  function makeBackup(documents) {
    return JSON.stringify({ app: "Han", version: 1, exportedAt: new Date().toISOString(), documents }, null, 2);
  }

  async function restoreBackup(value) {
    const backup = typeof value === "string" ? JSON.parse(value) : value;
    if (!backup || backup.app !== "Han" || backup.version !== 1 || !Array.isArray(backup.documents)) {
      throw new Error("This is not a supported Han Files backup.");
    }
    if (backup.documents.length > 1000) throw new Error("This backup contains too many files.");
    let restored = 0;
    for (const incoming of backup.documents) {
      if (!incoming || typeof incoming.id !== "string" || typeof incoming.content !== "string") continue;
      const current = await getDocument(incoming.id);
      if (current && Number(current.updatedAt || 0) > Number(incoming.updatedAt || 0)) continue;
      const content = incoming.content;
      if (new TextEncoder().encode(content).byteLength > MAX_DOCUMENT_BYTES) continue;
      await runRequest("readwrite", (store) => store.put({
        id: incoming.id,
        kind: ["write", "research", "file"].includes(incoming.kind) ? incoming.kind : "file",
        title: String(incoming.title || "Untitled").trim().slice(0, 160) || "Untitled",
        content,
        format: incoming.format === "html" ? "html" : "text",
        createdAt: incoming.createdAt || Date.now(),
        updatedAt: Number(incoming.updatedAt || Date.now())
      }));
      restored++;
    }
    if (restored) notifyChanged();
    return restored;
  }

  async function getStorageEstimate() {
    try {
      if (!navigator.storage?.estimate) return null;
      return await navigator.storage.estimate();
    } catch {
      return null;
    }
  }

  function formatBytes(value) {
    const bytes = Math.max(0, Number(value) || 0);
    if (bytes < 1024) return bytes + " B";
    const units = ["KB", "MB", "GB", "TB"];
    const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)) - 1);
    return (bytes / Math.pow(1024, index + 1)).toFixed(index === 0 ? 0 : 1) + " " + units[index];
  }

  window.HanStorage = { listDocuments, getDocument, saveDocument, deleteDocument, makeBackup, restoreBackup, getStorageEstimate, formatBytes, subscribe };
})();

