const $ = (id) => document.getElementById(id);
let currentId = new URLSearchParams(location.search).get("id");
let sources = [];
let saveTimer;

function setStatus(message, error = false) {
  $("status").textContent = message;
  $("status").style.color = error ? "#ffb2ae" : "";
}

function safeFileName(value) {
  return (value || "research-notes").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "research-notes";
}

function renderSources() {
  const list = $("sources");
  list.replaceChildren();
  sources.forEach((url, index) => {
    const row = document.createElement("div");
    row.className = "source-item";
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = url;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove source");
    remove.addEventListener("click", () => { sources.splice(index, 1); renderSources(); scheduleSave(); });
    row.append(link, remove);
    list.append(row);
  });
}

async function refreshProjects() {
  const projects = (await HanStorage.listDocuments()).filter((item) => item.kind === "research");
  const select = $("projects");
  select.replaceChildren();
  for (const project of projects) {
    const option = document.createElement("option");
    option.value = project.id;
    option.textContent = project.title;
    option.selected = project.id === currentId;
    select.append(option);
  }
}

async function loadProject(id) {
  const project = await HanStorage.getDocument(id);
  if (!project) return false;
  currentId = project.id;
  $("title").value = project.title;
  try {
    const content = JSON.parse(project.content);
    $("question").value = content.question || "";
    $("notes").value = content.notes || "";
    sources = Array.isArray(content.sources) ? content.sources.filter((url) => typeof url === "string") : [];
  } catch {
    $("question").value = "";
    $("notes").value = project.content || "";
    sources = [];
  }
  renderSources();
  await refreshProjects();
  return true;
}

async function saveProject() {
  try {
    const content = JSON.stringify({ question: $("question").value, notes: $("notes").value, sources });
    const project = await HanStorage.saveDocument({ id: currentId, kind: "research", title: $("title").value, content });
    currentId = project.id;
    await refreshProjects();
    setStatus("Research project saved in this browser.");
  } catch (error) {
    setStatus(error.message || "Could not save this project.", true);
  }
}

function scheduleSave() {
  setStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveProject, 300);
}

async function startNewProject() {
  const project = await HanStorage.saveDocument({ kind: "research", title: "New research project", content: JSON.stringify({ question: "", notes: "", sources: [] }) });
  await loadProject(project.id);
  $("title").focus();
  setStatus("New research project ready.");
}

["title", "question", "notes"].forEach((id) => $(id).addEventListener("input", scheduleSave));
$("projects").addEventListener("change", () => loadProject($("projects").value));
$("newProject").addEventListener("click", () => startNewProject().catch((error) => setStatus(error.message, true)));
$("sourceForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = $("sourceUrl").value.trim();
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    if (!sources.includes(url.href)) sources.push(url.href);
    $("sourceUrl").value = "";
    renderSources();
    scheduleSave();
  } catch {
    setStatus("Enter a complete web address starting with https://.", true);
  }
});
$("download").addEventListener("click", () => {
  const content = JSON.stringify({ title: $("title").value, question: $("question").value, sources, notes: $("notes").value }, null, 2);
  const url = URL.createObjectURL(new Blob([content], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName($("title").value) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
HanStorage.subscribe(() => refreshProjects().catch(() => {}));

(async () => {
  try {
    const exists = currentId && await loadProject(currentId);
    if (!exists) await startNewProject();
  } catch (error) {
    setStatus(error.message || "Local storage could not start.", true);
  }
})();

