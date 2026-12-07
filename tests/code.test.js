const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const page = fs.readFileSync(path.join(__dirname, "..", "code.html"), "utf8");
const sourceCode = fs.readFileSync(path.join(__dirname, "..", "code.js"), "utf8");

function makeElement(properties = {}) {
  const handlers = {};
  return {
    ...properties,
    value: properties.value || "",
    textContent: properties.textContent || "",
    disabled: false,
    addEventListener: (name, handler) => { handlers[name] = handler; },
    dispatch: async (name) => handlers[name]?.(),
    click: () => {},
    focus: () => {},
    select: () => {}
  };
}

function runCodePage() {
  const elements = {
    language: makeElement({ value: "javascript" }),
    source: makeElement(),
    output: makeElement(),
    status: makeElement(),
    fileName: makeElement(),
    editorHint: makeElement(),
    previewHint: makeElement(),
    run: makeElement(),
    copy: makeElement(),
    download: makeElement()
  };
  let downloadedName = null;
  const storage = new Map();
  const document = {
    getElementById: (id) => elements[id],
    createElement: () => {
      const link = makeElement();
      link.click = () => { downloadedName = link.download; };
      return link;
    }
  };
  class DOMParserMock {
    parseFromString(value) {
      const styles = [...value.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((match) => ({ textContent: match[1] }));
      const scripts = [...value.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((match) => ({ textContent: match[1] }));
      const bodyMatch = value.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
      return {
        head: { querySelectorAll: () => styles },
        body: { innerHTML: bodyMatch?.[1] || value },
        querySelectorAll: () => scripts
      };
    }
  }
  const context = vm.createContext({
    document,
    localStorage: {
      getItem: (key) => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, value)
    },
    DOMParser: DOMParserMock,
    Blob,
    URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    setTimeout
  });
  vm.runInContext(sourceCode, context, { filename: "code.js" });
  return { elements, get downloadedName() { return downloadedName; } };
}

test("Han Code lists seven languages and isolates the preview", () => {
  for (const language of ["javascript", "html", "css", "python", "java", "cpp", "go"]) {
    assert.match(page, new RegExp('value="' + language + '"'));
  }
  assert.match(page, /sandbox="allow-scripts"/);
});

test("desktop routes and startup settings open Han Code", () => {
  const desktop = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(desktop, /id="codeAppFrame"/);
  assert.match(desktop, /data-app-tab="code"/);
  assert.match(desktop, /code:'\.\/code\.html'/);
  assert.match(desktop, /app==='code'\)openStandaloneApp\(app\)/);
  const inlineScripts = [...desktop.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.ok(inlineScripts.length > 0, "expected the desktop controller script");
  inlineScripts.forEach((script) => new vm.Script(script));
});

test("desktop hides inactive app iframes after the shared iframe rule", () => {
  const desktop = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const sharedRule = desktop.indexOf(".ai-window-body iframe{display:block");
  const appRule = desktop.indexOf(".app-window .ai-window-body iframe{display:none", sharedRule);
  const activeRule = desktop.indexOf(".app-window .ai-window-body iframe.active{display:block}", appRule);
  assert.ok(sharedRule >= 0, "expected the shared iframe style");
  assert.ok(appRule > sharedRule, "app iframe visibility must override the shared style");
  assert.ok(activeRule > appRule, "the selected app frame must remain visible");
});

test("JavaScript preview adds a restrictive policy and renders in the sandbox", async () => {
  const app = runCodePage();
  app.elements.source.value = 'document.body.textContent = "Hello";';
  await app.elements.run.dispatch("click");
  assert.match(app.elements.output.srcdoc, /Content-Security-Policy/);
  assert.match(app.elements.output.srcdoc, /connect-src \'none\'/);
  assert.match(app.elements.output.srcdoc, /document.body.textContent = "Hello"/);
  assert.match(app.elements.status.textContent, /sandbox/);
});

test("Python remains editable, is not run in-browser, and downloads as a .py file", async () => {
  const app = runCodePage();
  app.elements.language.value = "python";
  await app.elements.language.dispatch("change");
  assert.equal(app.elements.run.disabled, true);
  assert.match(app.elements.status.textContent, /runtime or a code execution API/);
  await app.elements.download.dispatch("click");
  assert.equal(app.downloadedName, "main.py");
});

test("HTML preview keeps inline styles and removes remote scripts", async () => {
  const app = runCodePage();
  app.elements.language.value = "html";
  await app.elements.language.dispatch("change");
  app.elements.source.value = '<html><head><style>h1{color:red}</style><script src="https://bad.example/x.js"></script></head><body><h1>Hi</h1></body></html>';
  await app.elements.run.dispatch("click");
  assert.match(app.elements.output.srcdoc, /h1\{color:red\}/);
  assert.match(app.elements.output.srcdoc, /<h1>Hi<\/h1>/);
  assert.doesNotMatch(app.elements.output.srcdoc, /bad\.example/);
});
