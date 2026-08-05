import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { loadPayload } from "../scripts/injector.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const windowsRoot = path.resolve(here, "..");
const template = await fs.readFile(path.join(windowsRoot, "assets", "renderer-inject.js"), "utf8");
const defaultArt = "data:image/png;base64,AA==";
const buildPayload = (config = {}, assets = defaultArt) => template
  .replace("__DREAM_CSS_JSON__", JSON.stringify(".fixture { color: blue; }"))
  .replace("__DREAM_ART_JSON__", JSON.stringify(assets))
  .replace("__DREAM_THEME_JSON__", JSON.stringify(config));
const payload = buildPayload();

function createFixture({
  shellPresent,
  staleSkin = false,
  homePresent = false,
  utilityPresent = false,
  helpPresent = true,
  helpDirectBody = false,
  nestedHelp = false,
  toolbarRect = null,
  helpRect = null,
  viewportWidth = 1280,
  shellAppearance = "dark",
  computedColorScheme = "",
  osAppearance = "light",
  analysisFixture = null,
}) {
  const nodes = new Map();
  const rootClasses = new Set(staleSkin ? ["codex-dream-skin"] : []);
  const rootStyles = new Map(staleSkin ? [["--dream-art", "url(\"blob:stale\")"]] : []);
  const revokedUrls = [];
  const createdBlobs = [];
  const observers = [];
  const listenerRegistrations = [];
  const documentListeners = new Map();
  const windowListeners = new Map();
  const timeouts = new Map();
  const clearedTimeouts = [];
  let objectUrlCount = 0;
  let timeoutId = 0;
  let hasShell = shellPresent;
  let currentViewportWidth = viewportWidth;
  let root;

  const queueRootClassMutation = () => {
    for (const observer of observers) {
      if (observer.target !== root || !observer.options?.attributes) continue;
      if (observer.options.attributeFilter && !observer.options.attributeFilter.includes("class")) continue;
      observer.records.push({ type: "attributes", attributeName: "class", target: root });
    }
  };
  const makeClassList = (classes = new Set(), onMutation = () => {}) => ({
    add(...values) {
      let changed = false;
      for (const value of values) {
        if (!classes.has(value)) { classes.add(value); changed = true; }
      }
      if (changed) onMutation();
    },
    remove(...values) {
      let changed = false;
      for (const value of values) changed = classes.delete(value) || changed;
      if (changed) onMutation();
    },
    toggle(value, enabled) {
      const changed = enabled ? !classes.has(value) : classes.has(value);
      if (enabled) classes.add(value);
      else classes.delete(value);
      if (changed) onMutation();
    },
    contains(value) { return classes.has(value); },
    toString() { return [...classes].join(" "); },
  });

  const registerTree = (node) => {
    if (node.id) nodes.set(node.id, node);
    for (const child of node.children ?? []) registerTree(child);
  };
  const unregisterTree = (node) => {
    if (node.id && nodes.get(node.id) === node) nodes.delete(node.id);
    for (const child of node.children ?? []) unregisterTree(child);
  };
  const selectorMatches = (node, selector) => {
    const part = selector.trim();
    if (!part) return false;
    if (part.startsWith("#")) return node.id === part.slice(1);
    const classMatch = /^\.([\w-]+)/.exec(part);
    const tagMatch = /^([a-z][\w-]*)/i.exec(part);
    if (classMatch && !node.classList.contains(classMatch[1]) &&
        !node._nativeClassName.split(/\s+/).includes(classMatch[1])) return false;
    if (tagMatch && node.tagName !== tagMatch[1].toUpperCase()) return false;
    const attributeMatch = /\[([\w-]+)(?:="([^"]*)")?\]/.exec(part);
    if (attributeMatch) {
      if (!node.hasAttribute(attributeMatch[1])) return false;
      if (attributeMatch[2] !== undefined && node.getAttribute(attributeMatch[1]) !== attributeMatch[2]) return false;
    }
    return Boolean(classMatch || tagMatch || attributeMatch);
  };
  const descendants = (node) => (node.children ?? []).flatMap((child) => [child, ...descendants(child)]);

  class FixtureElement {
    constructor(tagName = "div", classes = new Set(), onClassMutation = () => {}) {
      this.tagName = String(tagName).toUpperCase();
      this.id = "";
      this.dataset = {};
      this.style = {
        values: new Map(),
        setProperty: (key, value) => this.style.values.set(key, value),
        removeProperty: (key) => this.style.values.delete(key),
      };
      this.classList = makeClassList(classes, onClassMutation);
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this._textContent = "";
      this._nativeClassName = "";
      this._rect = { left: 0, top: 0, width: 0, height: 0 };
      this.disabled = false;
    }
    get className() { return [this._nativeClassName, this.classList.toString()].filter(Boolean).join(" "); }
    set className(value) { this._nativeClassName = String(value); }
    get textContent() { return this._textContent + this.children.map((child) => child.textContent).join(""); }
    set textContent(value) {
      for (const child of this.children) unregisterTree(child);
      this.children = [];
      this._textContent = String(value ?? "");
    }
    get innerHTML() { return this._textContent; }
    set innerHTML(value) { this.textContent = value; }
    appendChild(node) {
      node.parentElement?.removeChild?.(node);
      node.parentElement = this;
      this.children.push(node);
      registerTree(node);
      return node;
    }
    insertBefore(node, reference) {
      node.parentElement?.removeChild?.(node);
      const index = this.children.indexOf(reference);
      node.parentElement = this;
      this.children.splice(index < 0 ? this.children.length : index, 0, node);
      registerTree(node);
      return node;
    }
    removeChild(node) {
      const index = this.children.indexOf(node);
      if (index >= 0) this.children.splice(index, 1);
      node.parentElement = null;
      unregisterTree(node);
      return node;
    }
    remove() { this.parentElement?.removeChild?.(this); unregisterTree(this); }
    contains(candidate) {
      return candidate === this || this.children.some((child) => child.contains(candidate));
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name === "disabled") this.disabled = true;
    }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) {
      this.attributes.delete(name);
      if (name === "disabled") this.disabled = false;
    }
    addEventListener(type, listener) {
      listenerRegistrations.push({ target: this, type, listener });
      const listeners = this.listeners.get(type) ?? [];
      listeners.push(listener);
      this.listeners.set(type, listeners);
    }
    removeEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? [];
      this.listeners.set(type, listeners.filter((candidate) => candidate !== listener));
    }
    dispatchEvent(event) {
      if (!event.target) event.target = this;
      event.currentTarget = this;
      for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener.call(this, event);
      if (event.bubbles !== false && !event.cancelBubble && this.parentElement) {
        this.parentElement.dispatchEvent(event);
      }
      return !event.defaultPrevented;
    }
    closest(selector) {
      let candidate = this;
      while (candidate) {
        if (selectorMatches(candidate, selector)) return candidate;
        candidate = candidate.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const choices = selector.split(",");
      return descendants(this).filter((candidate) => choices.some((choice) => selectorMatches(candidate, choice)));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    getBoundingClientRect() {
      if (this.id === "codex-dream-theme-switcher" &&
          this.classList.contains("dream-theme-switcher-fallback")) {
        const width = this.classList.contains("dream-theme-switcher-compact")
          ? 34 : Math.min(240, currentViewportWidth * .28);
        const top = Number.parseFloat(this.style.top ?? "3") || 3;
        const explicitLeft = Number.parseFloat(this.style.left);
        const rightInset = Number.parseFloat(this.style.right);
        const left = Number.isFinite(explicitLeft)
          ? explicitLeft : currentViewportWidth - (Number.isFinite(rightInset) ? rightInset : 152) - width;
        return { left, top, width, height: 32, right: left + width, bottom: top + 32 };
      }
      return { ...this._rect, right: this._rect.left + this._rect.width, bottom: this._rect.top + this._rect.height };
    }
  }

  root = new FixtureElement("html", rootClasses, queueRootClassMutation);
  root.className = shellAppearance;
  root.style = {
    setProperty(key, value) { rootStyles.set(key, value); },
    removeProperty(key) { rootStyles.delete(key); },
  };
  const body = new FixtureElement("body");
  const shellMain = new FixtureElement("main");
  shellMain._rect = { left: 290, top: 36, width: 990, height: 784 };
  const topToolbar = new FixtureElement("nav");
  topToolbar.classList.add("fixture-help-toolbar");
  topToolbar._rect = toolbarRect ?? { left: 280, top: 0, width: 820, height: 36 };
  const helpButton = new FixtureElement("button");
  helpButton.textContent = "Help";
  helpButton._rect = helpRect ?? { left: 720, top: 2, width: 56, height: 32 };
  const helpWrapper = new FixtureElement("div");
  helpWrapper._rect = {
    left: helpButton._rect.left - 8,
    top: helpButton._rect.top - 1,
    width: helpButton._rect.width + 16,
    height: helpButton._rect.height + 2,
  };
  if (helpPresent && !helpDirectBody) {
    if (nestedHelp) {
      helpWrapper.appendChild(helpButton);
      topToolbar.appendChild(helpWrapper);
    } else {
      topToolbar.appendChild(helpButton);
    }
  }
  body.appendChild(topToolbar);
  if (helpPresent && helpDirectBody) body.appendChild(helpButton);
  const routeClasses = new Set();
  const utilityClasses = new Set();
  const utilityNode = new FixtureElement("div", utilityClasses);
  const routeMain = new FixtureElement("main", routeClasses);
  const routeQuerySelectorAll = routeMain.querySelectorAll.bind(routeMain);
  routeMain.querySelectorAll = (selector) => {
    if (selector === '[class*="_homeUtilityBar_"]' && utilityPresent) return [utilityNode];
    return routeQuerySelectorAll(selector);
  };
  const staleHome = { classList: makeClassList(new Set(["dream-home"])) };
  const staleShell = { classList: makeClassList(new Set(["dream-home-shell"])) };

  const createElement = (tagName) => {
    if (tagName === "canvas" && analysisFixture) {
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            drawImage() {},
            getImageData() { return { data: analysisFixture.pixels }; },
          };
        },
      };
    }
    return new FixtureElement(tagName);
  };
  if (staleSkin) {
    const style = createElement();
    style.id = "codex-dream-skin-style";
    nodes.set(style.id, style);
    const chrome = createElement();
    chrome.id = "codex-dream-skin-chrome";
    nodes.set(chrome.id, chrome);
  }

  const document = {
    documentElement: root,
    head: root,
    body,
    createElement,
    createElementNS(_namespace, tagName) { return createElement(tagName); },
    getElementById(id) { return nodes.get(id) ?? null; },
    querySelector(selector) {
      if (selector === "main.main-surface") return hasShell ? shellMain : null;
      if (selector === "aside.app-shell-left-panel") return hasShell ? {} : null;
      if (selector === '[role="main"]:has([data-testid="home-icon"])') {
        return hasShell && homePresent ? routeMain : null;
      }
      if (selector === '[data-tauri-drag-region]') return null;
      if (selector === "header") return null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[role="main"]') return hasShell ? [routeMain] : [];
      if (selector === ".dream-task") return routeClasses.has("dream-task") ? [routeMain] : [];
      if (selector === ".dream-home-utility") {
        return utilityClasses.has("dream-home-utility") ? [utilityNode] : [];
      }
      if (selector === 'button, [role="button"], [role="menuitem"]') {
        return helpPresent ? [helpButton] : [];
      }
      if (selector.startsWith("#") || selector.startsWith(".")) {
        return descendants(body).filter((candidate) => selectorMatches(candidate, selector));
      }
      if (!staleSkin) return [];
      if (selector === ".dream-home") return [staleHome];
      if (selector === ".dream-home-shell") return [staleShell];
      return [];
    },
    addEventListener(type, listener) {
      listenerRegistrations.push({ target: document, type, listener });
      const listeners = documentListeners.get(type) ?? [];
      listeners.push(listener);
      documentListeners.set(type, listeners);
    },
    removeEventListener(type, listener) {
      const listeners = documentListeners.get(type) ?? [];
      documentListeners.set(type, listeners.filter((candidate) => candidate !== listener));
    },
    dispatchEvent(event) {
      if (!event.target) event.target = document;
      event.currentTarget = document;
      for (const listener of [...(documentListeners.get(event.type) ?? [])]) listener.call(document, event);
      return !event.defaultPrevented;
    },
  };
  body.parentElement = document;
  document.contains = (candidate) => candidate === document || body.contains(candidate) || root.contains(candidate);
  document.dispatchEvent = document.dispatchEvent.bind(document);
  const fixtureWindow = {
    innerWidth: viewportWidth,
    innerHeight: 820,
    matchMedia() { return { matches: osAppearance === "dark" }; },
    addEventListener(type, listener) {
      listenerRegistrations.push({ target: fixtureWindow, type, listener });
      const listeners = windowListeners.get(type) ?? [];
      listeners.push(listener);
      windowListeners.set(type, listeners);
    },
    removeEventListener(type, listener) {
      const listeners = windowListeners.get(type) ?? [];
      windowListeners.set(type, listeners.filter((candidate) => candidate !== listener));
    },
    dispatchEvent(event) {
      event.target ??= fixtureWindow;
      event.currentTarget = fixtureWindow;
      for (const listener of [...(windowListeners.get(event.type) ?? [])]) listener.call(fixtureWindow, event);
      return !event.defaultPrevented;
    },
  };
  const context = {
    window: fixtureWindow,
    document,
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        this.records = [];
        this.target = null;
        this.options = null;
        observers.push(this);
      }
      observe(target, options = {}) {
        this.target = target;
        this.options = options;
      }
      disconnect() {
        this.target = null;
        this.records = [];
      }
      takeRecords() {
        const records = this.records;
        this.records = [];
        return records;
      }
    },
    URL: {
      createObjectURL(blob) {
        createdBlobs.push(blob);
        objectUrlCount += 1;
        return `blob:fixture-${objectUrlCount}`;
      },
      revokeObjectURL(value) { revokedUrls.push(value); },
    },
    Blob,
    Uint8Array,
    atob,
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout(callback, delay = 0) {
      timeoutId += 1;
      timeouts.set(timeoutId, { callback, delay });
      return timeoutId;
    },
    clearTimeout(id) {
      if (timeouts.delete(id)) clearedTimeouts.push(id);
    },
    getComputedStyle() { return { colorScheme: computedColorScheme }; },
  };
  if (analysisFixture) {
    context.Image = class {
      naturalWidth = analysisFixture.naturalWidth;
      naturalHeight = analysisFixture.naturalHeight;
      set src(_) { this.onload(); }
    };
  }

  return {
    context,
    nodes,
    observers,
    rootClasses,
    rootStyles,
    revokedUrls,
    createdBlobs,
    get objectUrlCount() { return objectUrlCount; },
    routeClasses,
    utilityClasses,
    helpButton,
    helpWrapper,
    topToolbar,
    listenerRegistrations,
    clearedTimeouts,
    documentListenerCount(type) { return (documentListeners.get(type) ?? []).length; },
    windowListenerCount(type) { return (windowListeners.get(type) ?? []).length; },
    setViewportWidth(value) { fixtureWindow.innerWidth = value; currentViewportWidth = value; },
    dispatchWindow(type) {
      return fixtureWindow.dispatchEvent({ type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
    },
    dispatch(target, type, options = {}) {
      const event = {
        type,
        target,
        bubbles: options.bubbles ?? true,
        cancelBubble: false,
        defaultPrevented: false,
        stopPropagation() { this.cancelBubble = true; },
        preventDefault() { this.defaultPrevented = true; },
      };
      target.dispatchEvent(event);
      if (event.bubbles && !event.cancelBubble && target !== document && !target.parentElement) {
        document.dispatchEvent(event);
      }
      return event;
    },
    runTimeouts(delay) {
      const pending = [...timeouts.entries()].filter(([, timer]) => timer.delay === delay);
      for (const [id, timer] of pending) {
        timeouts.delete(id);
        timer.callback();
      }
    },
    pendingTimeoutCount(delay) {
      return [...timeouts.values()].filter((timer) => delay === undefined || timer.delay === delay).length;
    },
    setShellPresent(value) { hasShell = value; },
    setHomePresent(value) { homePresent = value; },
    setShellAppearance(value) { root.className = value; },
  };
}

const main = createFixture({ shellPresent: true });
const mainResult = vm.runInNewContext(payload, main.context);
assert.equal(mainResult.installed, true);
assert.equal(main.rootClasses.has("codex-dream-skin"), true);
assert.equal(main.rootStyles.get("--dream-art"), 'url("blob:fixture-1")');
assert.equal(main.nodes.has("codex-dream-skin-style"), true);
assert.equal(main.nodes.has("codex-dream-skin-chrome"), true);
assert.equal(main.rootClasses.has("dream-theme-dark"), true);
assert.equal(main.rootClasses.has("dream-art-standard"), true);
assert.equal(main.rootClasses.has("dream-task-ambient"), true);
assert.equal(main.routeClasses.has("dream-task"), true);
assert.equal(main.context.window.__CODEX_DREAM_SKIN_STATE__.cleanup(), true);
assert.equal(main.rootClasses.has("codex-dream-skin"), false);
assert.equal(main.rootClasses.has("dream-theme-dark"), false);
assert.equal(main.nodes.has("codex-dream-skin-style"), false);
assert.equal(main.nodes.has("codex-dream-skin-chrome"), false);
assert.deepEqual(main.revokedUrls, ["blob:fixture-1"]);

const generatedLegacy = await loadPayload(path.join(windowsRoot, "assets"));
const generatedLegacyFixture = createFixture({ shellPresent: true });
const generatedLegacyResult = vm.runInNewContext(generatedLegacy.payload, generatedLegacyFixture.context);
assert.equal(generatedLegacyResult.installed, true,
  "The injector must keep generated single-image payloads executable by the current renderer.");
assert.equal(generatedLegacyFixture.rootStyles.get("--dream-art"), 'url("blob:fixture-1")');

const reinjected = createFixture({ shellPresent: true });
vm.runInNewContext(payload, reinjected.context);
const firstState = reinjected.context.window.__CODEX_DREAM_SKIN_STATE__;
vm.runInNewContext(payload, reinjected.context);
const secondState = reinjected.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.notEqual(secondState.installToken, firstState.installToken);
assert.equal(secondState.artUrl, "blob:fixture-2");
assert.equal(reinjected.rootStyles.get("--dream-art"), 'url("blob:fixture-2")');
assert.deepEqual(reinjected.revokedUrls, ["blob:fixture-1"]);
assert.equal(firstState.cleanup(), false);
assert.equal(secondState.cleanup(), true);

const adaptiveAssets = {
  background: "data:image/png;base64,AA==",
  homeLight: "data:image/webp;base64,AQ==",
  homeDark: "data:image/jpeg;base64,Ag==",
  taskAmbient: "data:image/png;base64,Aw==",
};
const adaptive = createFixture({ shellPresent: true, homePresent: true, shellAppearance: "light" });
const adaptivePayload = buildPayload({
  appearance: "auto",
  palette: { accent: "#ffffff" },
  colors: {
    accent: "#20CFC3", secondary: "#49AEE8", darkSurface: "#071A35",
    lightSurface: "#EAF8FA", highlight: "#9EF27A", spark: "#F06EB8",
  },
  art: {
    background: "background.png",
    homeLight: "home-light.webp",
    homeDark: "home-dark.jpg",
    taskAmbient: "task.png",
  },
}, adaptiveAssets);
vm.runInNewContext(adaptivePayload, adaptive.context);
const adaptiveState = adaptive.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.equal(adaptive.rootStyles.get("--dream-art"), 'url("blob:fixture-2")');
assert.equal(adaptive.rootClasses.has("dream-scene-home-light"), true);
assert.equal(adaptive.rootClasses.has("dream-art-has-home-light"), true);
assert.equal(adaptive.rootClasses.has("dream-art-has-home-dark"), true);
assert.equal(adaptive.rootClasses.has("dream-art-has-task-ambient"), true);
assert.equal(adaptive.rootStyles.get("--dream-accent"), "#20CFC3");
assert.equal(adaptive.rootStyles.get("--dream-secondary"), "#49AEE8");
assert.equal(adaptive.rootStyles.get("--dream-dark-surface"), "#071A35");
assert.equal(adaptive.rootStyles.get("--dream-light-surface"), "#EAF8FA");
assert.equal(adaptive.rootStyles.get("--dream-highlight"), "#9EF27A");
assert.equal(adaptive.rootStyles.get("--dream-spark"), "#F06EB8");
assert.equal(adaptive.objectUrlCount, 4);
assert.deepEqual(adaptive.createdBlobs.map((blob) => blob.type), [
  "image/png", "image/webp", "image/jpeg", "image/png",
]);

adaptive.setShellAppearance("dark");
adaptiveState.ensure();
assert.equal(adaptive.rootStyles.get("--dream-art"), 'url("blob:fixture-3")');
assert.equal(adaptive.rootClasses.has("dream-scene-home-dark"), true);
assert.equal(adaptive.rootClasses.has("dream-scene-home-light"), false);

adaptive.setHomePresent(false);
adaptiveState.ensure();
assert.equal(adaptive.rootStyles.get("--dream-art"), 'url("blob:fixture-4")');
assert.equal(adaptive.rootClasses.has("dream-scene-task"), true);
assert.equal(adaptive.objectUrlCount, 4, "Repeated ensure passes must reuse decoded artwork URLs.");
const adaptiveStyle = adaptive.nodes.get("codex-dream-skin-style");
const adaptiveChrome = adaptive.nodes.get("codex-dream-skin-chrome");
adaptiveState.ensure();
assert.equal(adaptive.nodes.get("codex-dream-skin-style"), adaptiveStyle);
assert.equal(adaptive.nodes.get("codex-dream-skin-chrome"), adaptiveChrome);
adaptive.setShellPresent(false);
adaptiveState.ensure();
assert.equal(adaptive.rootStyles.has("--dream-art"), false);
assert.equal(adaptive.rootClasses.has("dream-art-has-home-light"), false,
  "Auxiliary-shell cleanup must remove per-scene artwork capabilities.");
assert.equal(adaptive.rootStyles.has("--dream-secondary"), false);
adaptive.setShellPresent(true);
adaptiveState.ensure();
assert.equal(adaptive.rootStyles.get("--dream-art"), 'url("blob:fixture-4")',
  "Artwork must be restored after an auxiliary-shell transition clears the skin DOM.");

const fallback = createFixture({ shellPresent: true, homePresent: true, shellAppearance: "dark" });
vm.runInNewContext(buildPayload({ appearance: "auto" }, {
  background: adaptiveAssets.background,
  homeLight: adaptiveAssets.homeLight,
}), fallback.context);
assert.equal(fallback.rootStyles.get("--dream-art"), 'url("blob:fixture-1")');
assert.equal(fallback.rootClasses.has("dream-scene-home-dark"), true);
assert.equal(fallback.rootClasses.has("dream-art-has-home-light"), false,
  "An unconfigured partial asset map must retain legacy surface behavior.");
assert.equal(generatedLegacyFixture.rootStyles.has("--dream-secondary"), false,
  "Legacy themes must not receive optional Ice Sea color variables.");

const configuredPartial = createFixture({ shellPresent: true, homePresent: true, shellAppearance: "light" });
const configuredPartialPayload = buildPayload({
  appearance: "auto",
  art: { homeLight: "home-light.png" },
}, {
  background: adaptiveAssets.background,
  homeLight: adaptiveAssets.homeLight,
});
vm.runInNewContext(configuredPartialPayload, configuredPartial.context);
const configuredPartialState = configuredPartial.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.equal(configuredPartial.rootClasses.has("dream-art-has-home-light"), true);
assert.equal(configuredPartial.rootClasses.has("dream-art-has-home-dark"), false);
assert.equal(configuredPartial.rootClasses.has("dream-art-has-task-ambient"), false);
configuredPartial.setShellAppearance("dark");
configuredPartialState.ensure();
assert.equal(configuredPartial.rootClasses.has("dream-scene-home-dark"), true);
assert.equal(configuredPartial.rootStyles.get("--dream-art"), 'url("blob:fixture-1")');
configuredPartial.setHomePresent(false);
configuredPartialState.ensure();
assert.equal(configuredPartial.rootClasses.has("dream-scene-task"), true);
assert.equal(configuredPartial.rootStyles.get("--dream-art"), 'url("blob:fixture-1")');

const deduplicated = createFixture({ shellPresent: true });
vm.runInNewContext(buildPayload({}, {
  background: adaptiveAssets.background,
  taskAmbient: adaptiveAssets.background,
}), deduplicated.context);
assert.equal(deduplicated.objectUrlCount, 1,
  "Logical scene keys with identical data must share one decoded object URL.");
assert.equal(deduplicated.context.window.__CODEX_DREAM_SKIN_STATE__.cleanup(), true);
assert.deepEqual(deduplicated.revokedUrls, ["blob:fixture-1"]);

const invalidReinjection = createFixture({ shellPresent: true });
vm.runInNewContext(payload, invalidReinjection.context);
const validBeforeInvalid = invalidReinjection.context.window.__CODEX_DREAM_SKIN_STATE__;
vm.runInNewContext(buildPayload({}, {
  background: "not-a-data-url",
  taskAmbient: "data:image/png;base64,%%%",
}), invalidReinjection.context);
assert.deepEqual(invalidReinjection.revokedUrls, ["blob:fixture-1"]);
assert.equal(invalidReinjection.rootStyles.has("--dream-art"), false,
  "Invalid reinjection must not leave a revoked artwork URL active.");
assert.equal(invalidReinjection.context.window.__CODEX_DREAM_SKIN_STATE__.currentArtUrl, null);
assert.equal(validBeforeInvalid.cleanup(), false);

vm.runInNewContext(adaptivePayload, adaptive.context);
const replacementState = adaptive.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.deepEqual(adaptive.revokedUrls, [
  "blob:fixture-1", "blob:fixture-2", "blob:fixture-3", "blob:fixture-4",
]);
assert.equal(adaptiveState.cleanup(), false, "Stale cleanup must remain idempotent.");
assert.equal(replacementState.cleanup(), true);
assert.deepEqual(adaptive.revokedUrls, [
  "blob:fixture-1", "blob:fixture-2", "blob:fixture-3", "blob:fixture-4",
  "blob:fixture-5", "blob:fixture-6", "blob:fixture-7", "blob:fixture-8",
]);
assert.equal(replacementState.cleanup(), false);

const auxiliary = createFixture({ shellPresent: false, staleSkin: true });
const auxiliaryResult = vm.runInNewContext(payload, auxiliary.context);
assert.equal(auxiliaryResult.installed, true);
assert.equal(auxiliary.rootClasses.has("codex-dream-skin"), false);
assert.equal(auxiliary.rootStyles.has("--dream-art"), false);
assert.equal(auxiliary.nodes.has("codex-dream-skin-style"), false);
assert.equal(auxiliary.nodes.has("codex-dream-skin-chrome"), false);

auxiliary.setShellPresent(true);
auxiliary.context.window.__CODEX_DREAM_SKIN_STATE__.ensure();
assert.equal(auxiliary.rootClasses.has("codex-dream-skin"), true);
assert.equal(auxiliary.nodes.has("codex-dream-skin-style"), true);
assert.equal(auxiliary.nodes.has("codex-dream-skin-chrome"), true);

const configured = createFixture({
  shellPresent: true,
  homePresent: true,
  utilityPresent: true,
});
const configuredPayload = buildPayload({
  appearance: "light",
  palette: { accent: "#d45a70" },
  art: { focusX: .15, focusY: .8, safeArea: "right", taskMode: "off" },
});
const configuredResult = vm.runInNewContext(configuredPayload, configured.context);
assert.equal(configuredResult.adaptive, true);
assert.equal(configured.rootClasses.has("dream-theme-light"), true);
assert.equal(configured.rootClasses.has("dream-theme-dark"), false);
assert.equal(configured.rootClasses.has("dream-focus-left"), true);
assert.equal(configured.rootClasses.has("dream-safe-right"), true);
assert.equal(configured.rootClasses.has("dream-task-off"), true);
assert.equal(configured.rootStyles.get("--dream-art-position"), "15% 80%");
assert.equal(configured.rootStyles.get("--dream-accent"), "#d45a70");
assert.equal(configured.routeClasses.has("dream-home"), true);
assert.equal(configured.routeClasses.has("dream-task"), false);
assert.equal(configured.utilityClasses.has("dream-home-utility"), true);
assert.equal(configured.context.window.__CODEX_DREAM_SKIN_STATE__.cleanup(), true);
assert.equal(configured.utilityClasses.has("dream-home-utility"), false);

const analysisPixels = new Uint8ClampedArray(48 * 12 * 4);
for (let index = 0; index < 48 * 12; index += 1) {
  const offset = index * 4;
  const x = index % 48;
  const subject = x >= 34 && x <= 42;
  analysisPixels[offset] = subject ? 210 : 246;
  analysisPixels[offset + 1] = subject ? 84 : 239;
  analysisPixels[offset + 2] = subject ? 112 : 237;
  analysisPixels[offset + 3] = 255;
}
const analyzed = createFixture({
  shellPresent: true,
  analysisFixture: { naturalWidth: 1200, naturalHeight: 400, pixels: analysisPixels },
});
vm.runInNewContext(payload, analyzed.context);
await Promise.resolve();
assert.equal(analyzed.rootClasses.has("dream-theme-dark"), true);
assert.equal(analyzed.rootClasses.has("dream-theme-light"), false);
assert.equal(analyzed.rootClasses.has("dream-art-wide"), true);
assert.equal(analyzed.rootClasses.has("dream-task-banner"), true);
assert.equal(analyzed.rootClasses.has("dream-safe-left"), true);
assert.notEqual(analyzed.rootStyles.get("--dream-accent"), "rgb(216 104 119)");

const standardArt = createFixture({
  shellPresent: true,
  analysisFixture: { naturalWidth: 800, naturalHeight: 800, pixels: analysisPixels },
});
vm.runInNewContext(payload, standardArt.context);
await Promise.resolve();
assert.equal(standardArt.rootClasses.has("dream-art-standard"), true);
assert.equal(standardArt.rootClasses.has("dream-task-ambient"), true);
assert.equal(standardArt.rootClasses.has("dream-task-banner"), false);

const mediumWide = createFixture({
  shellPresent: true,
  analysisFixture: { naturalWidth: 2100, naturalHeight: 1000, pixels: analysisPixels },
});
vm.runInNewContext(payload, mediumWide.context);
await Promise.resolve();
assert.equal(mediumWide.rootClasses.has("dream-art-wide"), true);
assert.equal(mediumWide.rootClasses.has("dream-task-ambient"), true);
assert.equal(mediumWide.rootClasses.has("dream-task-banner"), false);

const nativeLight = createFixture({ shellPresent: true, shellAppearance: "light" });
vm.runInNewContext(payload, nativeLight.context);
assert.equal(nativeLight.rootClasses.has("dream-theme-light"), true);
assert.equal(nativeLight.rootClasses.has("dream-theme-dark"), false);

const nativeComputedDark = createFixture({
  shellPresent: true,
  shellAppearance: "",
  computedColorScheme: "dark",
  osAppearance: "light",
});
vm.runInNewContext(payload, nativeComputedDark.context);
assert.equal(nativeComputedDark.rootClasses.has("dream-theme-dark"), true);
assert.equal(nativeComputedDark.rootClasses.has("dream-theme-light"), false);
nativeComputedDark.context.window.__CODEX_DREAM_SKIN_STATE__.ensure();
assert.equal(nativeComputedDark.rootClasses.has("dream-theme-dark"), true);
const nativeObserver = nativeComputedDark.observers[0];
nativeObserver.takeRecords();
nativeComputedDark.context.window.__CODEX_DREAM_SKIN_STATE__.ensure();
assert.equal(nativeObserver.takeRecords().length, 0,
  "Sampling the native computed color-scheme must not queue a self-triggering root mutation pass.");

const metadataWide = createFixture({ shellPresent: true });
vm.runInNewContext(buildPayload({ artMetadata: { ratio: 16 / 9 } }), metadataWide.context);
assert.equal(metadataWide.rootClasses.has("dream-art-wide"), true);
assert.equal(metadataWide.rootClasses.has("dream-art-standard"), false);

const themeCatalog = {
  activeThemeId: "ice-sea-starlight",
  themes: [
    {
      id: "ice-sea-starlight",
      name: "Ice Sea Starlight",
      available: true,
      active: true,
      accent: "#20cfc3",
      thumbnailDataUrl: "data:image/jpeg;base64,AA==",
    },
    {
      id: "twilight-floral-traces",
      name: "Twilight Floral Traces",
      available: true,
      active: false,
      accent: "#846fdd",
      thumbnailDataUrl: "data:image/jpeg;base64,AQ==",
    },
    {
      id: "broken-theme",
      name: "Broken Theme",
      available: false,
      active: false,
      accent: null,
      thumbnailDataUrl: null,
      error: "不可用",
    },
  ],
};
const themeCard = (fixture, id) => fixture.nodes.get("codex-dream-theme-menu")
  ?.querySelectorAll(".dream-theme-card").find((card) => card.dataset.themeId === id);
const longThemeCatalog = {
  ...themeCatalog,
  themes: themeCatalog.themes.map((theme) => theme.id === themeCatalog.activeThemeId ? {
    ...theme,
    name: "Ice Sea Starlight With An Intentionally Very Long Managed Theme Name",
  } : theme),
};
const rectanglesDoNotOverlap = (first, second, gap = 0) =>
  first.right + gap <= second.left || second.right + gap <= first.left;

const switcher = createFixture({ shellPresent: true, viewportWidth: 1280 });
const switchRequests = [];
switcher.context.window.__codexDreamSkinThemeSwitch = (raw) => switchRequests.push(raw);
vm.runInNewContext(payload, switcher.context);
const switcherState = switcher.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.equal(typeof switcherState.setThemeCatalog, "function");
assert.equal(typeof switcherState.resolveThemeSwitch, "function");
assert.equal(typeof switcherState.openThemeMenu, "function");
assert.equal(typeof switcherState.closeThemeMenu, "function");
switcherState.setThemeCatalog(themeCatalog);

const capsule = switcher.nodes.get("codex-dream-theme-switcher");
assert.ok(capsule, "The verified shell must receive one theme-switcher capsule.");
assert.equal(capsule.parentElement, switcher.topToolbar,
  "The capsule must be inserted in the visible Help toolbar.");
assert.ok(switcher.topToolbar.children.indexOf(capsule) > switcher.topToolbar.children.indexOf(switcher.helpButton),
  "The capsule belongs beside the Help control.");
assert.equal(capsule.tagName, "BUTTON");
assert.equal(capsule.getAttribute("type"), "button");
assert.equal(capsule.getAttribute("aria-haspopup"), "dialog");
assert.equal(capsule.getAttribute("aria-expanded"), "false");
assert.ok(capsule.querySelector("svg"), "The capsule uses an inline sparkle SVG.");
assert.equal(capsule.querySelector("svg").getAttribute("aria-hidden"), "true");
assert.equal(capsule.querySelector(".dream-theme-switcher-label").textContent, "Ice Sea Starlight");
assert.ok(capsule.querySelector(".dream-theme-switcher-chevron"));
assert.equal(capsule.classList.contains("dream-theme-switcher-compact"), false);

switcher.dispatch(capsule, "click");
assert.equal(capsule.getAttribute("aria-expanded"), "true");
const themeMenu = switcher.nodes.get("codex-dream-theme-menu");
assert.ok(themeMenu, "Clicking the capsule opens the theme menu.");
assert.equal(themeMenu.getAttribute("role"), "dialog");
assert.equal(themeMenu.getAttribute("aria-modal"), "false");
assert.equal(themeMenu.querySelectorAll(".dream-theme-card").length, 3);
assert.equal(themeMenu.querySelector(".dream-theme-grid").getAttribute("role"), "list");
assert.equal(themeMenu.querySelectorAll(".dream-theme-grid-item").length, 3);
assert.equal(themeMenu.querySelectorAll(".dream-theme-grid-item")[0].getAttribute("role"), "listitem");
assert.equal(themeCard(switcher, "ice-sea-starlight").getAttribute("role"), null,
  "Cards retain native button semantics instead of claiming composite menu semantics.");
assert.equal(switcher.documentListenerCount("pointerdown"), 1,
  "The outside pointer listener exists only while the menu is open.");
assert.equal(themeCard(switcher, "ice-sea-starlight").getAttribute("aria-current"), "true");
assert.equal(themeCard(switcher, "broken-theme").disabled, true);
assert.equal(themeCard(switcher, "broken-theme").querySelector(".dream-theme-card-status").textContent, "不可用");

const availableCard = themeCard(switcher, "twilight-floral-traces");
switcher.dispatch(availableCard, "pointerenter", { bubbles: false });
assert.equal(availableCard.classList.contains("dream-theme-card-hover"), true);
assert.equal(switchRequests.length, 0, "Hover is presentation-only and must not call the binding.");
switcher.dispatch(availableCard, "pointerleave", { bubbles: false });
assert.equal(availableCard.classList.contains("dream-theme-card-hover"), false);
switcher.dispatch(themeCard(switcher, "broken-theme"), "click");
assert.equal(switchRequests.length, 0, "Unavailable theme cards never call the binding.");

switcher.dispatch(availableCard, "click");
assert.equal(switchRequests.length, 1, "A valid card click makes exactly one native call.");
const switchRequest = JSON.parse(switchRequests[0]);
assert.equal(switchRequest.action, "switchTheme");
assert.equal(switchRequest.themeId, "twilight-floral-traces");
assert.match(switchRequest.requestId, /^theme-\d+-\d+$/);
assert.deepEqual(Object.keys(switchRequest).sort(), ["action", "requestId", "themeId"]);
for (const card of switcher.nodes.get("codex-dream-theme-menu").querySelectorAll(".dream-theme-card")) {
  assert.equal(card.disabled, true);
}
switcher.dispatch(themeCard(switcher, "ice-sea-starlight"), "click");
assert.equal(switchRequests.length, 1, "Clicks are ignored while a switch is pending.");

switcherState.resolveThemeSwitch({
  ok: true,
  requestId: switchRequest.requestId,
  themeId: "twilight-floral-traces",
  name: "Twilight Floral Traces",
});
assert.equal(themeCard(switcher, "twilight-floral-traces").getAttribute("aria-current"), "true");
assert.equal(capsule.querySelector(".dream-theme-switcher-label").textContent, "Twilight Floral Traces");
assert.equal(switcher.pendingTimeoutCount(500), 1,
  "Success keeps the selected state visible for 500ms.");
switcher.runTimeouts(500);
assert.equal(switcher.nodes.has("codex-dream-theme-menu"), false);
assert.equal(switcher.documentListenerCount("pointerdown"), 0);

switcherState.openThemeMenu();
assert.ok(switcher.nodes.has("codex-dream-theme-menu"));
switcher.dispatch(switcher.context.document.body, "pointerdown");
assert.equal(switcher.nodes.has("codex-dream-theme-menu"), false,
  "An outside mouse action closes the menu.");
assert.equal(switcher.documentListenerCount("pointerdown"), 0,
  "Closing removes the outside listener immediately.");

const failedSwitch = createFixture({ shellPresent: true });
const failedRequests = [];
failedSwitch.context.window.__codexDreamSkinThemeSwitch = (raw) => failedRequests.push(JSON.parse(raw));
vm.runInNewContext(payload, failedSwitch.context);
const failedState = failedSwitch.context.window.__CODEX_DREAM_SKIN_STATE__;
failedState.setThemeCatalog(themeCatalog);
failedState.openThemeMenu();
failedSwitch.dispatch(themeCard(failedSwitch, "twilight-floral-traces"), "click");
failedState.resolveThemeSwitch({
  ok: false,
  requestId: failedRequests[0].requestId,
  code: "switch-failed",
  message: "Theme switch failed",
});
assert.ok(failedSwitch.nodes.has("codex-dream-theme-menu"), "Failure keeps the menu open.");
assert.equal(themeCard(failedSwitch, "twilight-floral-traces").disabled, false);
assert.equal(failedSwitch.nodes.get("codex-dream-theme-menu")
  .querySelector(".dream-theme-error").textContent, "Theme switch failed");
assert.equal(failedSwitch.pendingTimeoutCount(500), 0);

const narrowSwitcher = createFixture({ shellPresent: true, viewportWidth: 760 });
vm.runInNewContext(payload, narrowSwitcher.context);
narrowSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(themeCatalog);
const narrowCapsule = narrowSwitcher.nodes.get("codex-dream-theme-switcher");
assert.equal(narrowCapsule.classList.contains("dream-theme-switcher-compact"), true);
assert.ok(narrowCapsule.querySelector("svg"));
assert.ok(narrowCapsule.querySelector(".dream-theme-switcher-label"));
assert.ok(narrowCapsule.querySelector(".dream-theme-switcher-chevron"));

const responsiveSwitcher = createFixture({ shellPresent: true, viewportWidth: 1280 });
vm.runInNewContext(payload, responsiveSwitcher.context);
const responsiveState = responsiveSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__;
assert.equal(responsiveSwitcher.windowListenerCount("resize"), 1,
  "A single lifecycle-scoped resize listener keeps compact state current.");
responsiveSwitcher.setViewportWidth(760);
responsiveSwitcher.topToolbar._rect = { left: 20, top: 0, width: 580, height: 36 };
responsiveSwitcher.helpButton._rect = { left: 300, top: 2, width: 56, height: 32 };
responsiveSwitcher.dispatchWindow("resize");
assert.equal(responsiveSwitcher.nodes.get("codex-dream-theme-switcher")
  .classList.contains("dream-theme-switcher-compact"), true,
  "A live wide-to-narrow resize enables compact mode immediately.");
responsiveSwitcher.setViewportWidth(1180);
responsiveSwitcher.topToolbar._rect = { left: 280, top: 0, width: 748, height: 36 };
responsiveSwitcher.helpButton._rect = { left: 720, top: 2, width: 56, height: 32 };
responsiveSwitcher.dispatchWindow("resize");
assert.equal(responsiveSwitcher.nodes.get("codex-dream-theme-switcher")
  .classList.contains("dream-theme-switcher-compact"), false,
  "A live narrow-to-wide resize restores the full capsule immediately.");
assert.equal(responsiveState.cleanup(), true);
assert.equal(responsiveSwitcher.windowListenerCount("resize"), 0,
  "Cleanup removes the resize listener.");

const fallbackSwitcher = createFixture({ shellPresent: true, helpPresent: false });
vm.runInNewContext(payload, fallbackSwitcher.context);
const fallbackCapsule = fallbackSwitcher.nodes.get("codex-dream-theme-switcher");
assert.equal(fallbackCapsule.parentElement, fallbackSwitcher.context.document.body);
assert.equal(fallbackCapsule.classList.contains("dream-theme-switcher-fallback"), true);
assert.equal(fallbackCapsule.style.right, "152px",
  "The fallback keeps a conservative gap from Windows window controls.");

const uncontainedHelpSwitcher = createFixture({ shellPresent: true, helpDirectBody: true });
vm.runInNewContext(payload, uncontainedHelpSwitcher.context);
const uncontainedHelpCapsule = uncontainedHelpSwitcher.nodes.get("codex-dream-theme-switcher");
assert.equal(uncontainedHelpCapsule.classList.contains("dream-theme-switcher-fallback"), true,
  "A Help control without a conservative toolbar ancestor must use the safe fallback.");
assert.equal(uncontainedHelpCapsule.style.right, "152px");

const nestedHelpSwitcher = createFixture({ shellPresent: true, nestedHelp: true });
vm.runInNewContext(payload, nestedHelpSwitcher.context);
const nestedHelpCapsule = nestedHelpSwitcher.nodes.get("codex-dream-theme-switcher");
assert.equal(nestedHelpCapsule.parentElement, nestedHelpSwitcher.topToolbar,
  "A button-sized Help wrapper is skipped in favor of the credible top toolbar.");
assert.notEqual(nestedHelpCapsule.parentElement, nestedHelpSwitcher.helpWrapper);
const nestedToolbarRect = nestedHelpSwitcher.topToolbar.getBoundingClientRect();
const nestedHelpRect = nestedHelpSwitcher.helpButton.getBoundingClientRect();
assert.ok(Math.min(nestedToolbarRect.right, nestedHelpSwitcher.context.window.innerWidth - 152) -
  nestedHelpRect.right >= 250,
  "Accepted toolbar geometry leaves capsule space before native Windows controls.");

const unsafeToolbarSwitcher = createFixture({
  shellPresent: true,
  nestedHelp: true,
  toolbarRect: { left: 880, top: 0, width: 350, height: 36 },
  helpRect: { left: 1010, top: 2, width: 56, height: 32 },
});
vm.runInNewContext(payload, unsafeToolbarSwitcher.context);
const unsafeToolbarCapsule = unsafeToolbarSwitcher.nodes.get("codex-dream-theme-switcher");
unsafeToolbarSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(longThemeCatalog);
assert.equal(unsafeToolbarCapsule.parentElement, unsafeToolbarSwitcher.context.document.body,
  "A top row without proven free space must use the safe fallback.");
assert.equal(unsafeToolbarCapsule.classList.contains("dream-theme-switcher-fallback"), true);
assert.equal(unsafeToolbarCapsule.style.right, "152px");
const unsafeHelpRect = unsafeToolbarSwitcher.helpButton.getBoundingClientRect();
const unsafeCapsuleRect = unsafeToolbarCapsule.getBoundingClientRect();
assert.equal(unsafeToolbarCapsule.classList.contains("dream-theme-switcher-compact"), true,
  "A rejected toolbar with visible Help forces icon-only fallback sizing.");
assert.ok(unsafeCapsuleRect.right <= unsafeToolbarSwitcher.context.window.innerWidth - 152,
  "Fallback stays outside the Windows controls reserve.");
assert.ok(rectanglesDoNotOverlap(unsafeCapsuleRect, unsafeHelpRect, 8),
  "Long theme names cannot make the compact fallback overlap native Help.");

const blockedRightFallback = createFixture({
  shellPresent: true,
  nestedHelp: true,
  toolbarRect: { left: 880, top: 0, width: 350, height: 36 },
  helpRect: { left: 1070, top: 2, width: 56, height: 32 },
});
vm.runInNewContext(payload, blockedRightFallback.context);
blockedRightFallback.context.window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(longThemeCatalog);
const blockedRightCapsule = blockedRightFallback.nodes.get("codex-dream-theme-switcher");
const blockedRightHelpRect = blockedRightFallback.helpButton.getBoundingClientRect();
const blockedRightCapsuleRect = blockedRightCapsule.getBoundingClientRect();
assert.equal(blockedRightCapsule.classList.contains("dream-theme-switcher-compact"), true);
assert.ok(blockedRightCapsuleRect.right + 8 <= blockedRightHelpRect.left,
  "When the controls-side slot is blocked, compact fallback moves left of Help.");
assert.ok(blockedRightCapsuleRect.left >= 12);
assert.ok(blockedRightCapsuleRect.right <= blockedRightFallback.context.window.innerWidth - 152);

const tightToolbarSwitcher = createFixture({
  shellPresent: true,
  nestedHelp: true,
  toolbarRect: { left: 300, top: 0, width: 820, height: 36 },
  helpRect: { left: 819, top: 2, width: 56, height: 32 },
});
vm.runInNewContext(payload, tightToolbarSwitcher.context);
const tightToolbarCapsule = tightToolbarSwitcher.nodes.get("codex-dream-theme-switcher");
assert.equal(tightToolbarCapsule.classList.contains("dream-theme-switcher-fallback"), true,
  "Toolbar placement requires the full 240px capsule border box plus its safe gap.");

const leftEdgeMenu = createFixture({ shellPresent: true, helpPresent: false, viewportWidth: 1280 });
vm.runInNewContext(payload, leftEdgeMenu.context);
leftEdgeMenu.context.window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(themeCatalog);
leftEdgeMenu.nodes.get("codex-dream-theme-switcher")._rect = { left: 4, top: 3, width: 32, height: 32 };
leftEdgeMenu.context.window.__CODEX_DREAM_SKIN_STATE__.openThemeMenu();
const leftEdgePosition = Number.parseFloat(leftEdgeMenu.nodes.get("codex-dream-theme-menu").style.left);
const wideMenuWidth = 300;
assert.ok(leftEdgePosition >= 12, "A left-edge capsule cannot push the menu beyond the viewport.");
assert.ok(leftEdgePosition + wideMenuWidth <= leftEdgeMenu.context.window.innerWidth - 12);

const rightEdgeMenu = createFixture({ shellPresent: true, helpPresent: false, viewportWidth: 1280 });
vm.runInNewContext(payload, rightEdgeMenu.context);
rightEdgeMenu.context.window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(themeCatalog);
rightEdgeMenu.nodes.get("codex-dream-theme-switcher")._rect = { left: 1260, top: 3, width: 36, height: 32 };
rightEdgeMenu.context.window.__CODEX_DREAM_SKIN_STATE__.openThemeMenu();
const rightEdgePosition = Number.parseFloat(rightEdgeMenu.nodes.get("codex-dream-theme-menu").style.left);
assert.ok(rightEdgePosition >= 12);
assert.ok(rightEdgePosition + wideMenuWidth <= rightEdgeMenu.context.window.innerWidth - 12,
  "A right-edge capsule cannot push the menu beyond the viewport.");

const repeatedSwitcher = createFixture({ shellPresent: true });
vm.runInNewContext(payload, repeatedSwitcher.context);
const repeatedFirstState = repeatedSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__;
repeatedFirstState.setThemeCatalog(themeCatalog);
repeatedFirstState.openThemeMenu();
vm.runInNewContext(payload, repeatedSwitcher.context);
assert.equal(repeatedSwitcher.context.document.querySelectorAll("#codex-dream-theme-switcher").length, 1);
assert.equal(repeatedSwitcher.context.document.querySelectorAll("#codex-dream-theme-menu").length, 0);
assert.equal(repeatedSwitcher.documentListenerCount("pointerdown"), 0);
assert.equal(repeatedSwitcher.windowListenerCount("resize"), 1,
  "Reinjection replaces rather than duplicates the resize listener.");
assert.equal(repeatedFirstState.setThemeCatalog, undefined,
  "Reinjection removes stale renderer callbacks.");

const cleanupSwitcher = createFixture({ shellPresent: true });
vm.runInNewContext(payload, cleanupSwitcher.context);
const cleanupState = cleanupSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__;
cleanupState.setThemeCatalog(themeCatalog);
cleanupState.openThemeMenu();
cleanupSwitcher.context.window.__codexDreamSkinThemeSwitch = () => {};
cleanupSwitcher.dispatch(themeCard(cleanupSwitcher, "twilight-floral-traces"), "click");
cleanupState.resolveThemeSwitch({
  ok: true,
  requestId: cleanupState.pendingRequestId,
  themeId: "twilight-floral-traces",
  name: "Twilight Floral Traces",
});
assert.equal(cleanupSwitcher.pendingTimeoutCount(500), 1);
assert.equal(cleanupState.cleanup(), true);
assert.equal(cleanupSwitcher.nodes.has("codex-dream-theme-switcher"), false);
assert.equal(cleanupSwitcher.nodes.has("codex-dream-theme-menu"), false);
assert.equal(cleanupSwitcher.documentListenerCount("pointerdown"), 0);
assert.equal(cleanupSwitcher.windowListenerCount("resize"), 0);
assert.equal(cleanupSwitcher.pendingTimeoutCount(500), 0);
assert.equal(cleanupSwitcher.context.window.__CODEX_DREAM_SKIN_STATE__, undefined);
assert.equal(cleanupState.setThemeCatalog, undefined);

const auxiliarySwitcher = createFixture({ shellPresent: false });
vm.runInNewContext(payload, auxiliarySwitcher.context);
assert.equal(auxiliarySwitcher.nodes.has("codex-dream-theme-switcher"), false,
  "Auxiliary windows never receive the switcher.");

for (const fixture of [switcher, failedSwitch, narrowSwitcher, responsiveSwitcher, fallbackSwitcher,
  nestedHelpSwitcher, unsafeToolbarSwitcher, blockedRightFallback, leftEdgeMenu, rightEdgeMenu, repeatedSwitcher,
  cleanupSwitcher, auxiliarySwitcher]) {
  assert.equal(fixture.listenerRegistrations.some(({ type }) => type === "keydown"), false,
    "The renderer UI must not register a keyboard listener.");
  const keyboardEvent = fixture.dispatch(fixture.context.document, "keydown");
  assert.equal(keyboardEvent.defaultPrevented, false,
    "The renderer UI must not prevent native keyboard events.");
}

const switcherCss = await fs.readFile(path.join(windowsRoot, "assets", "dream-skin.css"), "utf8");
assert.match(switcherCss, /\.codex-dream-skin\s+#codex-dream-theme-switcher\s*\{/);
assert.match(switcherCss, /min-height:\s*32px/);
assert.match(switcherCss, /border-radius:\s*999px/);
assert.match(switcherCss, /#codex-dream-theme-switcher\s*\{[^}]*box-sizing:\s*border-box/s);
assert.match(switcherCss, /#codex-dream-theme-menu\s*\{[^}]*width:\s*min\(300px,\s*calc\(100vw\s*-\s*24px\)\)/s);
assert.match(switcherCss, /\.dream-theme-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s);
assert.match(switcherCss, /\.dream-theme-card\[disabled\]\s*\{[^}]*filter:\s*grayscale\(1\)[^}]*opacity:\s*\.52/s);
assert.match(switcherCss, /\.dream-theme-card\[aria-current="true"\]\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--dream-accent\)/s);

console.log("PASS: renderer applies adaptive theme metadata and preserves transparent auxiliary windows.");
