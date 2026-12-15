const $ = (id) => document.getElementById(id);
let currentId = new URLSearchParams(location.search).get("id");
let saveTimer;
let loadingDocument = false;
const ALLOWED_TAGS = new Set(["P", "BR", "H1", "H2", "H3", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI", "A", "BLOCKQUOTE"]);
const BLOCK_TAGS = new Set(["P", "DIV", "H1", "H2", "H3", "LI", "BLOCKQUOTE"]);

function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").style.color = error ? "#b3261e" : "";
}

function applyTheme(theme) {
  const selected = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selected;
  const button = $("themeToggle");
  button.textContent = selected === "dark" ? "Light mode" : "Dark mode";
  button.setAttribute("aria-label", "Switch to " + (selected === "dark" ? "light" : "dark") + " mode");
  try { localStorage.setItem("hanWriteTheme", selected); } catch {}
}

let preferredTheme = "dark";
try { preferredTheme = localStorage.getItem("hanWriteTheme") || "dark"; } catch {}
applyTheme(preferredTheme);

function safeFileName(value) {
  return (value || "untitled").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "untitled";
}

function sanitizeHtml(value) {
  const template = document.createElement("template");
  template.innerHTML = String(value || "");
  template.content.querySelectorAll("script,style,iframe,object,embed,svg,math,form,template").forEach((node) => node.remove());
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_ELEMENT);
  const elements = [];
  while (walker.nextNode()) elements.push(walker.currentNode);
  for (const node of elements) {
    if (!ALLOWED_TAGS.has(node.tagName)) {
      node.replaceWith(...node.childNodes);
      continue;
    }
    for (const attribute of [...node.attributes]) {
      if (node.tagName !== "A" || attribute.name !== "href") node.removeAttribute(attribute.name);
    }
    if (node.tagName === "A") {
      try {
        const link = new URL(node.getAttribute("href") || "", location.href);
        if (!["http:", "https:", "mailto:"].includes(link.protocol)) node.removeAttribute("href");
        else node.setAttribute("rel", "noopener noreferrer");
      } catch { node.removeAttribute("href"); }
    }
  }
  return template.innerHTML;
}

function legacyTextToHtml(value) {
  return String(value || "").split(/\r?\n/).map((line) => "<p>" + line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</p>").join("");
}

function updateWordCount() {
  const text = $("editor").innerText || "";
  const count = text.trim() ? text.trim().split(/\s+/).length : 0;
  $("wordCount").textContent = count + " " + (count === 1 ? "word" : "words");
}

async function refreshDocuments() {
  const items = (await HanStorage.listDocuments()).filter((item) => item.kind === "write");
  const select = $("documents");
  select.replaceChildren();
  for (const savedDocument of items) {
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
  loadingDocument = true;
  currentId = item.id;
  $("title").value = item.title;
  $("editor").innerHTML = item.format === "html" ? sanitizeHtml(item.content) : legacyTextToHtml(item.content);
  updateWordCount();
  await refreshDocuments();
  loadingDocument = false;
  return true;
}

async function saveDocument() {
  if (loadingDocument) return;
  try {
    const content = sanitizeHtml($("editor").innerHTML);
    if (content !== $("editor").innerHTML) $("editor").innerHTML = content;
    const saved = await HanStorage.saveDocument({ id: currentId, kind: "write", format: "html", title: $("title").value, content });
    currentId = saved.id;
    await refreshDocuments();
    setStatus("Saved on this device.");
    return saved;
  } catch (error) {
    setStatus(error.message || "Could not save this document.", true);
    return null;
  }
}

async function startNewDocument() {
  const item = await HanStorage.saveDocument({ kind: "write", format: "html", title: "Untitled document", content: "" });
  await loadDocument(item.id);
  $("title").focus();
  setStatus("New document ready.");
}

function scheduleSave() {
  updateWordCount();
  if (loadingDocument) return;
  setStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDocument, 350);
}

function downloadDocument() {
  const title = $("title").value.trim() || "Untitled document";
  const body = sanitizeHtml($("editor").innerHTML);
  const html = "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") + "</title></head><body>" + body + "</body></html>";
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(title) + ".html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function runCommand(command, value = null) {
  $("editor").focus();
  document.execCommand(command, false, value);
  scheduleSave();
}

async function insertLink() {
  const selection = window.getSelection()?.toString();
  const entered = window.prompt("Paste a web address (https://…) or email link (mailto:…):", "https://");
  if (!entered) return;
  let link;
  try { link = new URL(entered.trim()); } catch { return setStatus("Enter a complete link beginning with https:// or mailto:.", true); }
  if (!["http:", "https:", "mailto:"].includes(link.protocol)) return setStatus("Only web links and email links are allowed.", true);
  runCommand("createLink", link.href);
  if (!selection) setStatus("Link added. Type its label over the selected text to rename it.");
}

async function saveCurrentToCloud() {
  const client = window.hanSupabase;
  if (!client) return setStatus("Han account service is loading. Try again in a moment.", true);
  const { data, error } = await client.auth.getSession();
  if (error || !data?.session?.user) return setStatus("Sign in to your Han account before saving to Han Cloud.", true);
  const saved = await saveDocument();
  if (!saved) return;
  const local = await HanStorage.getDocument(currentId);
  if (!local) return setStatus("Save this document on your device before backing it up.", true);
  if (!window.confirm("Save a private copy of this document to your Han Cloud? Han Cloud has a 50 MB account limit and this copy will count toward it.")) return;
  if (!navigator.onLine) { try { window.HanCloudSync.queue(data.session.user.id, [local.id]); setStatus("Backup queued. It will upload after this device reconnects while you’re signed in."); } catch (error) { setStatus(error.message || "Could not queue this backup.", true); } return; }
  setStatus("Saving a copy to Han Cloud…");
  const { error: uploadError } = await client.from("han_user_documents").upsert({ user_id: data.session.user.id, document_id: local.id, document: local }, { onConflict: "user_id,document_id" });
  if (uploadError) {
    if (/HAN_CLOUD_ACCOUNT_LIMIT|HAN_CLOUD_FILE_LIMIT/i.test(uploadError.message || "")) return setStatus("Han Cloud is full. Your local copy is safe. Download a backup or remove older cloud copies in Han Files.", true);
    return setStatus(uploadError.message || "Could not save this document to Han Cloud.", true);
  }
  localStorage.setItem("hanAiCreditsUpdated", String(Date.now()));
  setStatus("Private Han Cloud backup saved. Your free Han AI limit is now 40 messages per 24 hours.");
}

$("documents").addEventListener("change", () => loadDocument($("documents").value).catch((error) => setStatus(error.message, true)));
$("themeToggle").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("newDocument").addEventListener("click", () => startNewDocument().catch((error) => setStatus(error.message, true)));
$("title").addEventListener("input", scheduleSave);
$("editor").addEventListener("input", scheduleSave);
$("editor").addEventListener("paste", (event) => {
  event.preventDefault();
  const text = event.clipboardData?.getData("text/plain") || "";
  document.execCommand("insertText", false, text);
});
document.querySelectorAll("[data-command]").forEach((button) => button.addEventListener("click", () => runCommand(button.dataset.command)));
$("blockFormat").addEventListener("change", () => runCommand("formatBlock", $("blockFormat").value));
$("link").addEventListener("click", insertLink);
$("print").addEventListener("click", () => window.print());
$("download").addEventListener("click", downloadDocument);
$("saveCloud").addEventListener("click", () => saveCurrentToCloud().catch((error) => setStatus(error.message || "Could not save to Han Cloud.", true)));
HanStorage.subscribe(() => refreshDocuments().catch(() => {}));

(async () => {
  try {
    const exists = currentId && await loadDocument(currentId);
    if (!exists) await startNewDocument();
  } catch (error) {
    loadingDocument = false;
    setStatus(error.message || "Local storage could not start.", true);
  }
})();

