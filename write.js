const $ = (id) => document.getElementById(id);
let currentId = new URLSearchParams(location.search).get("id");
let saveTimer;

function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").style.color = error ? "#ffb2ae" : "";
}

function safeFileName(value) {
  return (value || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
}

async function refreshDocuments() {
  const documents = (await HanStorage.listDocuments()).filter((item) => item.kind === "write");
  const select = $("documents");
  select.replaceChildren();
  for (const savedDocument of documents) {
    const option = document.createElement("option");
    option.value = savedDocument.id;
    option.textContent = savedDocument.title;
    option.selected = savedDocument.id === currentId;
    select.append(option);
  }
}

async function loadDocument(id) {
  const item = await HanStorage.getDocument(id);
  if (!item) return false;
  currentId = item.id;
  $("title").value = item.title;
  $("body").value = item.content;
  await refreshDocuments();
  return true;
}

async function saveDocument() {
  try {
    const saved = await HanStorage.saveDocument({ id: currentId, kind: "write", title: $("title").value, content: $("body").value });
    currentId = saved.id;
    await refreshDocuments();
    setStatus("Saved in Han Files on this browser.");
  } catch (error) {
    setStatus(error.message || "Could not save this document.", true);
  }
}

async function startNewDocument() {
  const item = await HanStorage.saveDocument({ kind: "write", title: "Untitled", content: "" });
  await loadDocument(item.id);
  $("title").focus();
  setStatus("New document ready.");
}

function scheduleSave() {
  setStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDocument, 300);
}

$("documents").addEventListener("change", () => loadDocument($("documents").value));
$("newDocument").addEventListener("click", () => startNewDocument().catch((error) => setStatus(error.message, true)));
$("title").addEventListener("input", scheduleSave);
$("body").addEventListener("input", scheduleSave);
$("download").addEventListener("click", () => {
  const blob = new Blob([$("body").value], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName($("title").value) + ".md";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
HanStorage.subscribe(() => refreshDocuments().catch(() => {}));

(async () => {
  try {
    const exists = currentId && await loadDocument(currentId);
    if (!exists) await startNewDocument();
  } catch (error) {
    setStatus(error.message || "Local storage could not start.", true);
  }
})();

