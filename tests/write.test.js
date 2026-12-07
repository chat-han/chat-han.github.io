const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "write.js"), "utf8");

function element() {
  const handlers = {};
  return {
    value: "", textContent: "", style: {}, children: [],
    addEventListener(name, callback) { handlers[name] = callback; },
    dispatch(name, event = {}) { return handlers[name]?.(event); },
    replaceChildren(...children) { this.children = children; },
    append(child) { this.children.push(child); },
    focus() {}, click() {}
  };
}

test("Han Write loads saved documents without shadowing the browser document", async () => {
  const elements = Object.fromEntries(["documents", "title", "body", "status", "newDocument", "download"].map((id) => [id, element()]));
  const created = [];
  const document = {
    getElementById: (id) => elements[id],
    createElement: (tag) => { const node = element(); node.tagName = tag; created.push(node); return node; }
  };
  const storage = {
    listDocuments: async () => [{ id: "doc-1", kind: "write", title: "Saved draft", content: "Hello" }],
    getDocument: async (id) => id === "doc-1" ? { id, kind: "write", title: "Saved draft", content: "Hello" } : null,
    saveDocument: async (value) => ({ id: value.id || "new-doc", ...value }),
    subscribe() { return () => {}; }
  };
  const context = vm.createContext({
    document, HanStorage: storage, URLSearchParams, location: { search: "?id=doc-1" },
    Blob, URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} }, setTimeout
  });
  vm.runInContext(source, context, { filename: "write.js" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements.documents.children.length, 1);
  assert.equal(elements.documents.children[0].textContent, "Saved draft");
  assert.equal(elements.title.value, "Saved draft");
  assert.equal(elements.body.value, "Hello");
  assert.equal(created[0].tagName, "option");
});

