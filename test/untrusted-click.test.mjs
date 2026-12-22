import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const contentSource = fs.readFileSync(path.join(root, "content/content.js"), "utf8");

function loadContentScript({ setup } = {}) {
  const article = "<p>" + "FocusRead should only analyse this page when the reader asks for it. ".repeat(20) + "</p>";
  const dom = new JSDOM(`<!doctype html><html><body><main>${article}</main></body></html>`, { runScripts: "outside-only" });
  const { window } = dom;
  Object.defineProperty(window.HTMLElement.prototype, "innerText", {
    get() { return this.textContent; }
  });

  // Capture the closed shadow root the way only the extension itself could.
  let shadowRoot = null;
  const attach = window.Element.prototype.attachShadow;
  window.Element.prototype.attachShadow = function (init) {
    shadowRoot = attach.call(this, init);
    return shadowRoot;
  };

  const sent = [];
  let triggerListener = null;
  window.chrome = {
    runtime: {
      sendMessage: async (message) => { sent.push(message); return { ok: false, error: "stub" }; },
      onMessage: { addListener: (fn) => { triggerListener = fn; } },
      openOptionsPage: async () => { sent.push({ type: "OPEN_OPTIONS" }); }
    },
    storage: { onChanged: { addListener: () => {} } }
  };
  setup?.(window);
  window.eval(contentSource);
  return { window, sent, shadowRoot: () => shadowRoot, trigger: () => triggerListener({ type: "FOCUSREAD_TRIGGER" }) };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

test("page scripts cannot reach the panel through host.shadowRoot", () => {
  const { window } = loadContentScript();
  const host = window.document.getElementById("focusread-ui-host");
  assert.ok(host, "panel should be injected on long pages");
  assert.equal(host.shadowRoot, null);
});

test("synthetic clicks on panel buttons do nothing", async () => {
  const { window, sent, shadowRoot } = loadContentScript();
  for (const selector of ["[data-main]", "[data-settings]", "[data-dismiss]"]) {
    shadowRoot().querySelector(selector).click();
    shadowRoot().querySelector(selector).dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  }
  await tick();
  assert.deepEqual(sent, []);
  assert.ok(window.document.getElementById("focusread-ui-host"), "dismiss must not run on a synthetic click");
});

test("the keyboard command still starts the cycle", async () => {
  const { sent, trigger } = loadContentScript();
  trigger();
  await tick();
  assert.ok(sent.length > 0, "FOCUSREAD_TRIGGER should run handleCycle");
});

test("the Summarise button is watched for being covered (clickjacking guard)", () => {
  const observed = [];
  loadContentScript({
    setup(window) {
      window.IntersectionObserverEntry = class { get isVisible() { return true; } };
      window.IntersectionObserver = class {
        constructor(callback, options) { this.options = options; }
        observe(target) { observed.push({ target, options: this.options }); }
      };
    }
  });
  assert.equal(observed.length, 1);
  assert.equal(observed[0].options.trackVisibility, true);
  assert.ok(observed[0].options.delay >= 100, "trackVisibility requires delay >= 100");
  assert.ok(observed[0].target.hasAttribute("data-main"), "the observer must watch the Summarise button");
});
