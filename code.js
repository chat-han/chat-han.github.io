const language = document.getElementById("language");
const source = document.getElementById("source");
const output = document.getElementById("output");
const status = document.getElementById("status");
const statusBar = document.getElementById("statusBar");
const fileName = document.getElementById("fileName");
const editorHint = document.getElementById("editorHint");
const previewHint = document.getElementById("previewHint");
const lineNumbers = document.getElementById("lineNumbers");
const previewEmpty = document.getElementById("previewEmpty");
const RUNNABLE = new Set(["javascript", "html", "css"]);
const EXTENSIONS = { javascript: "js", html: "html", css: "css", python: "py", java: "java", cpp: "cpp", go: "go" };
const EXAMPLES = {
  javascript: `const greeting = "Hello from Han Code!";\ndocument.querySelector("#app").innerHTML = "<h1>" + greeting + "</h1><p>Edit the code and run it again.</p>";`,
  html: `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>My page</title>\n  <style>body{font:16px system-ui;padding:2rem;background:#f4f4f5;color:#18181b}</style>\n</head>\n<body>\n  <h1>Hello from Han Code!</h1>\n  <p>Edit this HTML and run the preview.</p>\n</body>\n</html>`,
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

function setStatus(message, state = "saved") {
  status.textContent = message;
  statusBar.dataset.state = state;
}

function updateLineNumbers() {
  const count = Math.max(1, source.value.split("\n").length);
  lineNumbers.textContent = Array.from({ length: count }, (_, index) => index + 1).join("\n");
  lineNumbers.scrollTop = source.scrollTop;
}

function saveSource(announce = true) {
  sources[language.value] = source.value;
  try {
    localStorage.setItem(storageKey, JSON.stringify(sources));
    if (announce) setStatus("Draft saved in this browser.");
  } catch {
    if (announce) setStatus("Browser storage is full. Download your code to keep a copy.", "error");
  }
}

function updateLanguage() {
  const selected = language.value;
  source.value = typeof sources[selected] === "string" ? sources[selected] : EXAMPLES[selected];
  fileName.textContent = "main." + EXTENSIONS[selected];
  editorHint.textContent = selected === "javascript" ? "Browser JavaScript" : selected.toUpperCase();
  const runnable = RUNNABLE.has(selected);
  document.getElementById("run").disabled = !runnable;
  previewHint.textContent = runnable ? "Isolated preview" : "Runtime required";
  if (!runnable) {
    output.srcdoc = "";
    output.hidden = true;
    previewEmpty.hidden = false;
  }
  updateLineNumbers();
  saveSource(false);
  setStatus(runnable ? "Draft saved in this browser." : selected.toUpperCase() + " is ready to edit and download; running it needs a code execution service.");
}

function escapeScriptEnd(value) {
  return value.replace(/<\/script/gi, "<\\/script");
}

const SCRIPT_END = "</scr" + "ipt>";

function errorReporter() {
  return "<script>window.onerror=function(message,source,line){parent.postMessage({type:'han-code-error',message:String(message),line:line},'*')};" + SCRIPT_END;
}

function buildPreview() {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'">';
  const selected = language.value;
  if (selected === "javascript") {
    return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\">" + errorReporter() + "</head><body><main id=\"app\"></main><script>" + escapeScriptEnd(source.value) + SCRIPT_END + "</body></html>";
  }
  if (selected === "css") {
    return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\"><style>" + source.value + "</style></head><body><main><h1>CSS preview</h1><p>Change the styles and run the preview again.</p><button>Example button</button></main></body></html>";
  }
  const parsed = new DOMParser().parseFromString(source.value, "text/html");
  const inlineStyles = [...parsed.head.querySelectorAll("style")].map((style) => style.textContent).join("\n");
  const inlineScripts = [...parsed.querySelectorAll("script:not([src])")].map((script) => "<script>" + escapeScriptEnd(script.textContent) + SCRIPT_END).join("\n");
  const body = parsed.body.innerHTML.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  return "<!doctype html><html><head>" + csp + "<meta charset=\"utf-8\"><style>" + inlineStyles + "</style>" + errorReporter() + "</head><body>" + body + inlineScripts + "</body></html>";
}

language.addEventListener("change", updateLanguage);
source.addEventListener("input", () => { updateLineNumbers(); saveSource(); });
source.addEventListener("scroll", () => { lineNumbers.scrollTop = source.scrollTop; });
source.addEventListener("keydown", (event) => {
  if (event.key === "Tab") {
    event.preventDefault();
    source.setRangeText("    ", source.selectionStart, source.selectionEnd, "end");
    updateLineNumbers();
    saveSource();
  } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    document.getElementById("run").click();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    saveSource();
  }
});

document.getElementById("run").addEventListener("click", () => {
  if (!RUNNABLE.has(language.value)) return;
  output.srcdoc = buildPreview();
  output.hidden = false;
  previewEmpty.hidden = true;
  setStatus("Preview updated. Network requests are blocked.");
});
window.addEventListener("message", (event) => {
  if (event.source !== output.contentWindow || event.data?.type !== "han-code-error") return;
  setStatus("Preview error" + (event.data.line ? " on line " + event.data.line : "") + ": " + event.data.message, "error");
});

document.getElementById("reset").addEventListener("click", () => {
  if (!window.confirm("Replace this language's draft with the starter example?")) return;
  delete sources[language.value];
  source.value = EXAMPLES[language.value];
  updateLineNumbers();
  saveSource();
  setStatus("Starter example restored.");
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
    setStatus("Code copied to the clipboard.");
  } catch {
    source.focus();
    source.select();
    setStatus("Select the code and copy it with Ctrl+C.");
  }
});

window.addEventListener("message",(event)=>{if(event.source!==parent||event.origin!==location.origin||event.data?.type!=="han-code-load-snippet"||typeof event.data.code!=="string")return;const next=String(event.data.language||"javascript").toLowerCase();const selected=next==="js"?"javascript":next==="py"?"python":next;if(!Object.hasOwn(EXAMPLES,selected))return;if(sources[selected]&&sources[selected]!==EXAMPLES[selected]&&!window.confirm("Replace the saved "+selected.toUpperCase()+" draft with this Han AI snippet? Your current editor draft is saved in this browser."))return;language.value=selected;source.value=event.data.code.slice(0,200000);updateLanguage();setStatus("AI snippet loaded into "+selected.toUpperCase()+".");});
updateLanguage();

