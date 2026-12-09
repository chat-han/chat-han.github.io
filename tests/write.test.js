const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "write.js"), "utf8");
const page = fs.readFileSync(path.join(root, "write.html"), "utf8");

function element() {
  const handlers = {};
  return {
    value: "", textContent: "", innerHTML: "", innerText: "", style: {}, children: [], dataset: {},
    addEventListener(name, callback) { handlers[name] = callback; },
    setAttribute(name, value) { this[name] = value; },
    dispatch(name, event = {}) { return handlers[name]?.(event); },
    replaceChildren(...children) { this.children = children; },
    append(child) { this.children.push(child); },
    focus() {}, click() {}
  };
}

test("Han Write loads saved documents without shadowing the browser document", async () => {
  const elements = Object.fromEntries(["documents", "title", "editor", "status", "newDocument", "download", "saveCloud", "wordCount", "blockFormat", "link", "print", "themeToggle"].map((id) => [id, element()]));
  const themeValues = {};
  const created = [];
  const document = {
    documentElement: { dataset: {} },
    getElementById: (id) => elements[id],
    createElement: (tag) => {
      if (tag === "template") return { content: { querySelectorAll: () => ({ forEach() {} }) }, innerHTML: "", get innerHTML() { return this.content._html || ""; }, set innerHTML(value) { this.content._html = value; } };
      const node = element(); node.tagName = tag; created.push(node); return node;
    },
    createTreeWalker: () => ({ nextNode: () => false }),
    querySelectorAll: () => [],
    execCommand() {}
  };
  const storage = {
    listDocuments: async () => [{ id: "doc-1", kind: "write", format: "text", title: "Saved draft", content: "Hello" }],
    getDocument: async (id) => id === "doc-1" ? { id, kind: "write", format: "text", title: "Saved draft", content: "Hello" } : null,
    saveDocument: async (value) => ({ id: value.id || "new-doc", ...value }),
    subscribe() { return () => {}; }
  };
  const context = vm.createContext({
    document, NodeFilter: { SHOW_ELEMENT: 1 }, URLSearchParams, location: { search: "?id=doc-1", href: "https://chat-han.github.io/write.html" },
    HanStorage: storage, Blob, URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} }, setTimeout,
    window: { print() {}, prompt() { return ""; }, getSelection() { return { toString: () => "" }; } },
    localStorage: { getItem: (key) => themeValues[key] || null, setItem: (key, value) => { themeValues[key] = value; } }
  });
  vm.runInContext(source, context, { filename: "write.js" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements.documents.children.length, 1);
  assert.equal(elements.documents.children[0].textContent, "Saved draft");
  assert.equal(elements.title.value, "Saved draft");
  assert.equal(elements.editor.innerHTML, "<p>Hello</p>");
  assert.equal(created[0].tagName, "option");
  assert.equal(document.documentElement.dataset.theme, "dark");
  assert.equal(elements.themeToggle.textContent, "Light mode");
  elements.themeToggle.dispatch("click");
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(elements.themeToggle.textContent, "Dark mode");
  assert.equal(themeValues.hanWriteTheme, "light");
});

test("Han Write presents a Docs-like page editor and formatting actions", () => {
  assert.match(page, /contenteditable="true"/);
  assert.match(page, /Text style/);
  assert.match(page, /data-command="bold"/);
  assert.match(page, /insertUnorderedList/);
  assert.match(page, /wordCount/);
  assert.match(page, /Save to Han Cloud/);
  assert.match(page, /<html lang="en" data-theme="dark">/);
  assert.match(page, /:root\[data-theme="light"\]/);
  assert.doesNotMatch(page, /<textarea/);
});

test("Han Write sanitizes imported HTML and accepts only safe link protocols", () => {
  assert.match(source, /script,style,iframe,object,embed,svg,math,form,template/);
  assert.match(source, /\["http:", "https:", "mailto:"\]/);
  assert.match(source, /format: "html"/);
});

