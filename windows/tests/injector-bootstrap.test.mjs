import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { earlyPayloadFor } from "../scripts/injector.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const injectorPath = path.resolve(here, "../scripts/injector.mjs");
const source = await fs.readFile(injectorPath, "utf8");
const iceSeaManifest = JSON.parse(await fs.readFile(
  path.resolve(here, "../presets/preset-ice-sea-starlight/theme.json"), "utf8"));
assert.deepEqual(iceSeaManifest.colors, {
  accent: "#20CFC3", secondary: "#49AEE8", darkSurface: "#071A35",
  lightSurface: "#EAF8FA", highlight: "#9EF27A", spark: "#F06EB8",
});

async function checkThemePayload(art = {}, mutate = null, themeExtras = {}) {
  const themeDir = await fs.mkdtemp(path.join(os.tmpdir(), "dream-skin-assets-"));
  const imageSource = path.resolve(here, "../assets/dream-reference.jpg");
  const assets = {
    background: "background.jpg",
    homeLight: art.homeLight,
    homeDark: art.homeDark,
    taskAmbient: art.taskAmbient,
  };
  await Promise.all(Object.values(assets).filter(Boolean).map((name) => fs.copyFile(imageSource, path.join(themeDir, name))));
  await fs.writeFile(path.join(themeDir, "theme.json"), JSON.stringify({
    id: "asset-map-fixture",
    image: assets.background,
    art,
    ...themeExtras,
  }), "utf8");
  try {
    const check = () => {
      const result = spawnSync(process.execPath, [injectorPath, "--check-payload", "--theme-dir", themeDir], {
        encoding: "utf8",
      });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    };
    const before = check();
    if (!mutate) return before;
    await mutate(themeDir);
    return [before, check()];
  } finally {
    await fs.rm(themeDir, { recursive: true, force: true });
  }
}

const legacyPayload = await checkThemePayload();
assert.deepEqual(legacyPayload.assetKeys, ["background"], "Legacy themes expose only their background asset.");

const adaptivePayload = await checkThemePayload({
  taskAmbient: "task.jpg",
  homeLight: "light.jpg",
  homeDark: "dark.jpg",
});
assert.deepEqual(adaptivePayload.assetKeys, ["background", "homeDark", "homeLight", "taskAmbient"],
  "Adaptive theme asset keys must be complete and deterministic.");
assert.equal(legacyPayload.artPayloadKind, "string");
assert.equal(adaptivePayload.artPayloadKind, "map");

const colorContract = {
  accent: "#20CFC3",
  secondary: "#49AEE8",
  darkSurface: "#071A35",
  lightSurface: "#EAF8FA",
  highlight: "#9EF27A",
  spark: "#F06EB8",
};
const coloredPayload = await checkThemePayload({}, null, {
  colors: { ...colorContract, unknown: "#ffffff" },
  palette: { accent: "#ffffff" },
});
assert.deepEqual(coloredPayload.colors, colorContract);
assert.equal(coloredPayload.payloadHasNormalizedColors, true,
  "Normalized colors must be embedded in the renderer payload with colors.accent precedence.");

await assert.rejects(() => checkThemePayload({}, null, {
  colors: { secondary: "red; background:url(https://unsafe.invalid)" },
}), /colors\.secondary is not a supported CSS color/);

const [beforeOptionalChange, afterOptionalChange] = await checkThemePayload({ homeDark: "dark.jpg" },
  async (themeDir) => {
    const optionalPath = path.join(themeDir, "dark.jpg");
    const bytes = await fs.readFile(optionalPath);
    bytes[bytes.length - 1] ^= 1;
    await fs.writeFile(optionalPath, bytes);
  });
assert.notEqual(afterOptionalChange.fingerprint, beforeOptionalChange.fingerprint,
  "Changing only an optional asset must change the content fingerprint.");
assert.notEqual(afterOptionalChange.sourceStamp, beforeOptionalChange.sourceStamp,
  "Changing only an optional asset must change the cached source stamp.");
assert.equal(beforeOptionalChange.currentSourceStamp, beforeOptionalChange.sourceStamp);
assert.equal(afterOptionalChange.currentSourceStamp, afterOptionalChange.sourceStamp,
  "The live source-stamp reader must include optional assets.");

function createFixture() {
  const observers = [];
  const timers = new Map();
  let nextTimer = 1;
  const markers = { shell: false, sidebar: false };
  const context = {
    window: { installs: [] },
    document: {
      documentElement: {},
      body: {},
      querySelector(selector) {
        if (selector === "main.main-surface") return markers.shell ? {} : null;
        if (selector === "aside.app-shell-left-panel") return markers.sidebar ? {} : null;
        return null;
      },
    },
    MutationObserver: class {
      constructor(callback) {
        this.callback = callback;
        this.connected = true;
        observers.push(this);
      }
      observe() {}
      disconnect() { this.connected = false; }
    },
    setTimeout(callback) {
      const id = nextTimer++;
      timers.set(id, callback);
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };
  return { context, markers, observers };
}

const guarded = createFixture();
vm.runInNewContext(earlyPayloadFor('window.installs.push("guarded")', "guarded"), guarded.context);
assert.deepEqual(guarded.context.window.installs, [], "Auxiliary app targets must remain untouched.");
guarded.markers.shell = true;
guarded.observers[0].callback([]);
assert.deepEqual(guarded.context.window.installs, [], "A main surface without the Codex sidebar is not sufficient.");
guarded.markers.sidebar = true;
guarded.observers[0].callback([]);
assert.deepEqual(guarded.context.window.installs, ["guarded"], "The guarded payload should install once the shell is complete.");

const generations = createFixture();
vm.runInNewContext(earlyPayloadFor('window.installs.push("old")', "old"), generations.context);
vm.runInNewContext(earlyPayloadFor('window.installs.push("new")', "new"), generations.context);
generations.markers.shell = true;
generations.markers.sidebar = true;
for (const observer of generations.observers) observer.callback([]);
assert.deepEqual(
  generations.context.window.installs,
  ["new"],
  "A stale early script must yield to the newest watcher generation.",
);
assert.equal(generations.context.window.__CODEX_DREAM_SKIN_EARLY_APPLIED__, "new");

const registrationStart = source.indexOf("earlyScriptId = await registerEarlyPayload");
const evaluateStart = source.indexOf("await session.evaluate(earlyPayloadFor", registrationStart);
const probeStart = source.indexOf("const probe = await waitForCodexProbe", registrationStart);
assert.ok(registrationStart >= 0 && evaluateStart > registrationStart && probeStart > evaluateStart,
  "New targets must register and run the early payload before full shell probing.");
assert.match(source, /if \(earlyInjectionFallback\) attachLoadFallback\(/,
  "Load-event reinjection must be attached only when early injection falls back.");
assert.match(source, /if \(!fallbackTargets\.get\(id\)\) return;/,
  "Fallback listeners must stay inert after a successful early registration.");
assert.match(source, /Page\.removeScriptToEvaluateOnNewDocument/,
  "Watcher shutdown and theme refresh must unregister persistent Page scripts.");
assert.match(source, /Page\.getFrameTree/,
  "The CDP session must identify the target's main frame before authorizing binding calls.");
assert.match(source, /context\.auxData\?\.frameId === this\.mainFrameId/,
  "Child-frame default worlds must never replace the authorized main-frame execution context.");

const watchStart = source.indexOf("async function runWatch(options)");
const watchEnd = source.indexOf("if (path.resolve(process.argv[1]", watchStart);
const watchSource = source.slice(watchStart, watchEnd);
const bindingVerifier = watchSource.indexOf("const verifyThemeSession = async");
const verifierProbe = watchSource.indexOf("await probeSession(session)", bindingVerifier);
const bindingAttach = watchSource.indexOf("createBinding: ({ id, session, service }) => attachThemeSwitchBinding");
const verifiedProbe = watchSource.indexOf("if (!probe?.codex)");
const sessionExposure = watchSource.indexOf("sessions.set(target.id, session)", verifiedProbe);
const verifiedReconcile = watchSource.indexOf(
  "reconcileThemeBinding(target.id, session, { force: true })", sessionExposure);
assert.ok(watchStart >= 0 && bindingVerifier >= 0 && verifierProbe > bindingVerifier &&
  bindingAttach > verifierProbe && verifiedProbe >= 0 && sessionExposure > verifiedProbe &&
  verifiedReconcile > sessionExposure,
"The theme binding lifecycle must attach only after initial and current Codex shell verification.");
assert.match(source,
  /function managedThemeCatalogContext\(themeDir\)[\s\S]*path\.basename\([^)]*\)[\s\S]*active-theme/,
  "Watch mode must restrict the catalog service to the managed active-theme directory.");
assert.match(watchSource, /managedThemeCatalogContext\(options\.themeDir\)/,
  "Only watch mode may derive managed theme catalog authority.");
assert.match(watchSource, /createThemeCatalogService/,
  "Watch mode must create the managed theme catalog service.");
assert.match(watchSource, /themeBindingLifecycle\?\.dispose\(\)/,
  "Pause, target removal, and shutdown must dispose restricted binding state.");
const oneShotStart = source.indexOf("async function runOneShot(options)");
const oneShotSource = source.slice(oneShotStart, watchStart);
assert.doesNotMatch(oneShotSource, /attachThemeSwitchBinding|Runtime\.addBinding/,
  "One-shot, verify, and remove modes must never register the theme binding.");

console.log("PASS: Windows early injection is shell-guarded, generation-safe, ordered before probing, and fallback-scoped.");
