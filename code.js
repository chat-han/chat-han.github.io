const language = document.getElementById("language");
const source = document.getElementById("source");
const output = document.getElementById("output");
const status = document.getElementById("status");
const fileName = document.getElementById("fileName");
const editorHint = document.getElementById("editorHint");
const previewHint = document.getElementById("previewHint");
const RUNNABLE = new Set(["javascript", "html", "css"]);
const EXTENSIONS = { javascript: "js", html: "html", css: "css", python: "py", java: "java", cpp: "cpp", go: "go" };
const EXAMPLES = {
  javascript: `const greeting = "Hello from Han Code!";\ndocument.body.innerHTML = "<main><h1>" + greeting + "</h1><p>Edit the code and run it again.</p></main>";`,
  html: `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>My page</title><style>body{font:16px system-ui;padding:2rem;background:#f4f4f5;color:#18181b}</style></head>\n<body><h1>Hello from Han Code!</h1><p>Edit this HTML and run the preview.</p></body>\n</html>`,
  css: `body {\n  font: 16px system-ui, sans-serif;\n  padding: 2rem;\n  color: #18181b;\n  background: linear-gradient(135deg, #dbeafe, #fce7f3);\n}\nh1 { color: #1d4ed8; }`,
  python: `def greet(name):\n    return f"Hello, {name}!"\n\nprint(greet("Han Code"))`,
  java: `public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Han Code!");\n    }\n}`,
  cpp: `#include <iostream>\n\nint main() {\n    std::cout << "Hello from Han Code!\\n";\n    return 0;\n}`,
  go: `package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("Hello from Han Code!")\n}`
};
const storageKey = "hanCodeSources";

function readSources() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
const sources = readSources();
function saveSource(announce = true) {
  sources[language.value] = source.value;
  try {
    localStorage.setItem(storageKey, JSON.stringify(sources));
    if (announce) status.textContent = "Saved in this browser.";
  } catch {
    if (announce) status.textContent = "Browser storage is full. Download your code to keep a copy.";
  }
}
function updateLanguage() {
  const selected = language.value;
  source.value = typeof sources[selected] === "string" ? sources[selected] : EXAMPLES[selected];
  fileName.textContent = "main." + EXTENSIONS[selected];
  editorHint.textContent = selected === "javascript" ? "Browser JavaScript" : selected.toUpperCase();
  const runnable = RUNNABLE.has(selected);
  document.getElementById("run").disabled = !runnable;
  previewHint.textContent = runnable ? "Runs in a restricted iframe" : "Editing and download available";
  if (!runnable) output.srcdoc = "";
  saveSource(false);
  status.textContent = runnable ? "Code is saved in this browser." : selected.toUpperCase() + " needs an installed runtime or a code execution API to run.";
}
function escapeScriptEnd(value) {
  return value.replace(/<\/script/gi, "<\\/script");
}
function buildPreview() {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'">';
  const selected = language.value;
  if (selected === "javascript") {
    return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\"></head><body><main id=\"app\"></main><script>" + escapeScriptEnd(source.value) + "<\/script></body></html>";
  }
  if (selected === "css") {
    return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\"><style>" + source.value + "</style></head><body><main><h1>CSS preview</h1><p>Change the styles and run the preview again.</p><button>Example button</button></main></body></html>";
  }
  const parsed = new DOMParser().parseFromString(source.value, "text/html");
  const inlineStyles = [...parsed.head.querySelectorAll("style")].map((style) => style.textContent).join("\n");
  const inlineScripts = [...parsed.querySelectorAll("script:not([src])")].map((script) => "<script>" + escapeScriptEnd(script.textContent) + "<\/script>").join("\n");
  return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\"><style>" + inlineStyles + "</style></head><body>" + parsed.body.innerHTML.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "") + inlineScripts + "</body></html>";
}

language.addEventListener("change", updateLanguage);
source.addEventListener("input", saveSource);
document.getElementById("run").addEventListener("click", () => {
  if (!RUNNABLE.has(language.value)) return;
  output.srcdoc = buildPreview();
  status.textContent = "Preview updated in a sandbox. External network requests are blocked.";
});
document.getElementById("download").addEventListener("click", () => {
  const blob = new Blob([source.value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName.textContent;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.getElementById("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(source.value);
    status.textContent = "Code copied to the clipboard.";
  } catch {
    source.focus();
    source.select();
    status.textContent = "Select and copy the code with Ctrl+C.";
  }
});

updateLanguage();
