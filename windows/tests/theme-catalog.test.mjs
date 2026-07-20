import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createThemeCatalogService,
  THEME_ID_PATTERN,
  validateManagedThemeId,
  validateThemeSwitchMessage,
} from "../scripts/theme-catalog.mjs";

const root = await fs.mkdtemp(path.join(os.tmpdir(), "dream-skin-theme-catalog-"));
const stateRoot = path.join(root, "state");
const skillRoot = path.join(root, "skill");
const themesRoot = path.join(stateRoot, "themes");
const activeRoot = path.join(stateRoot, "active-theme");
const thumbnailJpeg = Buffer.from([
  0xff, 0xd8,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0xb4, 0x01, 0x40, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xd9,
]);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, decline) => {
    resolve = accept;
    reject = decline;
  });
  return { promise, resolve, reject };
}

async function writeThemeFixture(id, manifest, images) {
  const themeDirectory = path.join(themesRoot, id);
  await fs.mkdir(themeDirectory, { recursive: true });
  await fs.writeFile(path.join(themeDirectory, "theme.json"), JSON.stringify(manifest), "utf8");
  await Promise.all(Object.entries(images).map(([name, bytes]) =>
    fs.writeFile(path.join(themeDirectory, name), bytes)));
  return themeDirectory;
}

assert.equal(String(THEME_ID_PATTERN), String(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/));
assert.deepEqual(validateThemeSwitchMessage(JSON.stringify({
  action: "switchTheme", requestId: "req-1", themeId: "clearwind-flower-song",
})), { action: "switchTheme", requestId: "req-1", themeId: "clearwind-flower-song" });
assert.equal(validateManagedThemeId(
  "clearwind-flower-song", new Set(["clearwind-flower-song"])), "clearwind-flower-song");
for (const themeId of ["../escape", "C:\\escape", "theme.name", "bad\nname", "unknown"]) {
  assert.throws(() => validateManagedThemeId(themeId, new Set(["clearwind-flower-song"])));
}
for (const message of [
  "null",
  "[]",
  "not-json",
  JSON.stringify({ action: "other", requestId: "req-1", themeId: "valid" }),
  JSON.stringify({ action: "switchTheme", requestId: "bad request", themeId: "valid" }),
  JSON.stringify({ action: "switchTheme", requestId: "req-1", themeId: "../escape" }),
  JSON.stringify({ action: "switchTheme", requestId: "req-1", themeId: "valid", extra: true }),
]) {
  assert.throws(() => validateThemeSwitchMessage(message));
}

await fs.mkdir(activeRoot, { recursive: true });
const validDirectory = await writeThemeFixture("valid", {
  id: "valid",
  name: "Valid Theme",
  image: "background.jpg",
  art: { homeLight: "light.jpg", homeDark: "dark.jpg" },
  colors: { accent: "#20CFC3" },
}, {
  "background.jpg": Buffer.from("valid-background"),
  "light.jpg": Buffer.from("valid-light"),
  "dark.jpg": Buffer.from("valid-dark"),
});
await writeThemeFixture("single", {
  id: "single",
  name: "Single Theme",
  image: "background.jpg",
  palette: { accent: "#abcdef" },
}, { "background.jpg": Buffer.from("single-background") });
await writeThemeFixture("broken", { id: "broken", image: "missing.jpg" }, {});
await fs.mkdir(path.join(validDirectory, "nested-theme"), { recursive: true });

let activeThemeId = "single";
let readCount = 0;
const readTheme = async (themeDirectory) => {
  readCount += 1;
  if (path.basename(themeDirectory) === "active-theme") {
    return { theme: { id: activeThemeId, name: activeThemeId } };
  }
  const themeText = await fs.readFile(path.join(themeDirectory, "theme.json"), "utf8");
  const theme = JSON.parse(themeText);
  if (theme.id === "broken") {
    throw new Error(`private validation detail: ${path.join(themeDirectory, "missing.jpg")}`);
  }
  const requests = {
    background: theme.image,
    homeLight: theme.art?.homeLight,
    homeDark: theme.art?.homeDark,
  };
  const assets = {};
  for (const [key, name] of Object.entries(requests)) {
    if (!name) continue;
    const imagePath = path.join(themeDirectory, name);
    assets[key] = { imagePath, imageStat: await fs.stat(imagePath) };
  }
  return { theme, assets };
};

const calls = [];
let switchGate = null;
let switchStarted = null;
const runPowerShell = async (scriptPath, args) => {
  calls.push({ scriptPath, args: [...args] });
  if (path.basename(scriptPath) === "theme-thumbnail-windows.ps1") {
    const outputPath = args[args.indexOf("-OutputPath") + 1];
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, thumbnailJpeg);
    return "";
  }
  assert.equal(path.basename(scriptPath), "theme-switch-windows.ps1");
  assert.deepEqual(args, [
    "-ThemeId", "valid", "-StateRoot", stateRoot, "-SkillRoot", skillRoot,
  ]);
  switchStarted?.resolve();
  if (switchGate) await switchGate.promise;
  activeThemeId = "valid";
  return JSON.stringify({ ok: true, themeId: "valid", name: "Valid Theme" });
};

let service = createThemeCatalogService({ stateRoot, skillRoot, runPowerShell, readTheme });
try {
  const [catalog, concurrentCatalog] = await Promise.all([
    service.list({ appearance: "dark" }),
    service.list({ appearance: "dark" }),
  ]);
  assert.deepEqual(concurrentCatalog, catalog,
    "Concurrent requests for the same fingerprints share one cache result.");
  assert.equal(catalog.activeThemeId, "single");
  assert.deepEqual(catalog.themes.map((item) => item.id), ["broken", "single", "valid"]);
  const valid = catalog.themes.find((item) => item.id === "valid");
  const single = catalog.themes.find((item) => item.id === "single");
  const broken = catalog.themes.find((item) => item.id === "broken");
  assert.equal(valid.thumbnailSourceKey, "homeDark");
  assert.equal(valid.accent, "#20CFC3");
  assert.equal(valid.active, false);
  assert.match(valid.thumbnailDataUrl, /^data:image\/jpeg;base64,/);
  assert.equal(single.thumbnailSourceKey, "background");
  assert.equal(single.accent, "#abcdef");
  assert.equal(single.active, true);
  assert.deepEqual(broken, {
    id: "broken",
    name: "broken",
    available: false,
    thumbnailDataUrl: null,
    error: "不可用",
  });
  assert.doesNotMatch(JSON.stringify(broken), /private validation detail|missing\.jpg|dream-skin-theme-catalog/);
  assert.equal(catalog.themes.some((item) => item.id === "nested-theme"), false,
    "Only direct children of the managed themes directory are enumerated.");

  const thumbnailCallsAfterFirstList = calls.filter((call) =>
    path.basename(call.scriptPath) === "theme-thumbnail-windows.ps1");
  assert.equal(thumbnailCallsAfterFirstList.length, 2);
  const validFirstThumbnail = thumbnailCallsAfterFirstList.find((call) =>
    call.args[call.args.indexOf("-InputPath") + 1] === path.join(validDirectory, "dark.jpg"));
  const singleFirstThumbnail = thumbnailCallsAfterFirstList.find((call) =>
    call.args[call.args.indexOf("-InputPath") + 1].endsWith(path.join("single", "background.jpg")));
  assert.ok(validFirstThumbnail);
  assert.ok(singleFirstThumbnail);
  const firstValidCachePath = validFirstThumbnail.args[validFirstThumbnail.args.indexOf("-OutputPath") + 1];
  const firstSingleCachePath = singleFirstThumbnail.args[singleFirstThumbnail.args.indexOf("-OutputPath") + 1];
  const firstValidCacheRelative = path.relative(
    path.join(stateRoot, "theme-thumbnails", "v1"), firstValidCachePath).split(path.sep);
  assert.equal(firstValidCacheRelative.length, 3);
  assert.match(firstValidCacheRelative[0], /^[a-f0-9]{64}$/);
  assert.equal(firstValidCacheRelative[1], "dark");
  assert.match(path.basename(firstValidCachePath), /^[a-f0-9]{64}\.jpg$/);
  const validOwnedRoot = path.dirname(firstValidCachePath);
  const unmanagedSidecar = path.join(validOwnedRoot, "keep.txt");
  const cacheLikeDirectory = path.join(validOwnedRoot, `${"f".repeat(64)}.jpg`);
  await fs.writeFile(unmanagedSidecar, "keep", "utf8");
  await fs.mkdir(cacheLikeDirectory);

  await service.list({ appearance: "dark" });
  assert.equal(calls.filter((call) =>
    path.basename(call.scriptPath) === "theme-thumbnail-windows.ps1").length, 2,
  "A matching source fingerprint must reuse its cached thumbnail.");

  const darkPath = path.join(validDirectory, "dark.jpg");
  await fs.appendFile(darkPath, Buffer.from("-changed"));
  service.dispose();
  service = createThemeCatalogService({ stateRoot, skillRoot, runPowerShell, readTheme });
  const changedCatalog = await service.list({ appearance: "dark" });
  assert.match(changedCatalog.themes.find((item) => item.id === "valid").thumbnailDataUrl,
    /^data:image\/jpeg;base64,/);
  const thumbnailCallsAfterChange = calls.filter((call) =>
    path.basename(call.scriptPath) === "theme-thumbnail-windows.ps1");
  assert.equal(thumbnailCallsAfterChange.length, 3,
    "A source size/mtime change must regenerate its thumbnail.");
  const replacementPath = thumbnailCallsAfterChange.at(-1).args[
    thumbnailCallsAfterChange.at(-1).args.indexOf("-OutputPath") + 1];
  assert.notEqual(replacementPath, firstValidCachePath);
  await assert.rejects(() => fs.stat(firstValidCachePath), { code: "ENOENT" });
  assert.equal((await fs.stat(replacementPath)).isFile(), true,
    "The valid replacement must exist before the stale cache entry is pruned.");
  assert.equal((await fs.stat(firstSingleCachePath)).isFile(), true,
    "Restart pruning must not remove a different theme's cache entry.");
  assert.equal((await fs.readFile(unmanagedSidecar, "utf8")), "keep",
    "Restart pruning must leave unknown files untouched.");
  assert.equal((await fs.stat(cacheLikeDirectory)).isDirectory(), true,
    "Restart pruning must never remove directories, even when their names resemble cache files.");

  switchGate = deferred();
  switchStarted = deferred();
  const readsBeforeSwitch = readCount;
  const firstSwitch = service.switchTheme("valid");
  await switchStarted.promise;
  await assert.rejects(() => service.switchTheme("valid"), /progress|busy/i,
    "Only one switch may be in flight.");
  switchGate.resolve();
  const switchResult = await firstSwitch;
  assert.equal(switchResult.ok, true);
  assert.equal(switchResult.themeId, "valid");
  assert.equal(switchResult.name, "Valid Theme");
  assert.equal(switchResult.catalog.activeThemeId, "valid");
  assert.equal(switchResult.catalog.themes.find((item) => item.id === "valid").active, true);
  assert.ok(readCount > readsBeforeSwitch,
    "A successful switch must refresh the catalog instead of returning stale state.");
  assert.ok(calls.some((call) => path.basename(call.scriptPath) === "theme-thumbnail-windows.ps1" &&
    call.args[call.args.indexOf("-InputPath") + 1] === path.join(validDirectory, "light.jpg")),
  "A successful switch refreshes both light and dark appearance catalogs.");

  await assert.rejects(() => service.switchTheme("unknown"));
} finally {
  service.dispose();
  await fs.rm(root, { recursive: true, force: true });
}

const adapterRoot = await fs.mkdtemp(path.join(os.tmpdir(), "dream-skin-theme-adapter-"));
try {
  const adapterStateRoot = path.join(adapterRoot, "state");
  const adapterSkillRoot = path.join(adapterRoot, "skill");
  const adapterScriptsRoot = path.join(adapterSkillRoot, "scripts");
  const adapterThemeRoot = path.join(adapterStateRoot, "themes", "unicode");
  const adapterActiveRoot = path.join(adapterStateRoot, "active-theme");
  await Promise.all([
    fs.mkdir(adapterScriptsRoot, { recursive: true }),
    fs.mkdir(adapterThemeRoot, { recursive: true }),
    fs.mkdir(adapterActiveRoot, { recursive: true }),
  ]);
  const adapterImagePath = path.join(adapterThemeRoot, "background.jpg");
  await fs.writeFile(adapterImagePath, Buffer.from("adapter-source"));
  await fs.writeFile(path.join(adapterScriptsRoot, "theme-thumbnail-windows.ps1"), `
param([string]$InputPath, [string]$OutputPath, [int]$Width, [int]$Height)
[System.IO.File]::WriteAllBytes($OutputPath, [byte[]]@(
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0xb4,
  0x01, 0x40, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9
))
`, "utf8");
  await fs.writeFile(path.join(adapterScriptsRoot, "theme-switch-windows.ps1"), `
param([string]$ThemeId, [string]$StateRoot, [string]$SkillRoot)
$name = -join @([char]0x6674, [char]0x98ce, [char]0x82b1, [char]0x8bed)
[ordered]@{ ok = $true; themeId = $ThemeId; name = $name } | ConvertTo-Json -Compress
`, "utf8");
  const adapterReadTheme = async (themeDirectory) => {
    if (themeDirectory === adapterActiveRoot) return { theme: { id: "unicode" } };
    const imageStat = await fs.stat(adapterImagePath);
    return {
      theme: { id: "unicode", name: "晴风花语", image: "background.jpg" },
      assets: { background: { imagePath: adapterImagePath, imageStat } },
    };
  };
  const adapterService = createThemeCatalogService({
    stateRoot: adapterStateRoot,
    skillRoot: adapterSkillRoot,
    readTheme: adapterReadTheme,
  });
  const originalCodePageResult = spawnSync("chcp.com", [], { encoding: "ascii" });
  assert.equal(originalCodePageResult.status, 0, originalCodePageResult.stderr);
  const originalCodePage = originalCodePageResult.stdout.match(/\d+/)?.[0];
  assert.ok(originalCodePage, "The Windows console code page must be discoverable for restoration.");
  try {
    const legacyCodePageResult = spawnSync("chcp.com", ["936"], { encoding: "ascii" });
    assert.equal(legacyCodePageResult.status, 0, legacyCodePageResult.stderr);
    await adapterService.list({ appearance: "dark" });
    const adapterResult = await adapterService.switchTheme("unicode");
    assert.equal(adapterResult.name, "晴风花语",
      "The real PowerShell adapter must transport non-ASCII JSON independently of the console code page.");
  } finally {
    spawnSync("chcp.com", [originalCodePage], { stdio: "ignore" });
    adapterService.dispose();
  }
} finally {
  await fs.rm(adapterRoot, { recursive: true, force: true });
}

console.log("PASS: managed theme catalog validation, caching, serialized switching, and UTF-8 transport.");
