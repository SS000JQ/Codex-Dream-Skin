# Ice Sea Starlight Adaptive Theme Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the reviewable Windows `冰海星辉` theme package and automatically select its light-home, dark-home, and task artwork without breaking existing single-image themes.

**Architecture:** Keep the existing mandatory top-level `image` field as the fallback and add optional `art.homeLight`, `art.homeDark`, and `art.taskAmbient` relative paths. The PowerShell store validates and copies every referenced asset, the Node injector embeds a named data-URL map, and the renderer selects one URL from route plus native appearance while reusing the existing idempotent observer lifecycle.

**Tech Stack:** PowerShell 5.1, Node.js ESM, JavaScript renderer payload, CSS custom properties, JSON theme manifests, Node `assert`/`vm` regression tests.

---

## File Structure

- Create `windows/presets/preset-ice-sea-starlight/theme.json`: the adaptive theme manifest.
- Create `windows/presets/preset-ice-sea-starlight/home-light.png`: light-home artwork.
- Create `windows/presets/preset-ice-sea-starlight/home-dark.png`: dark-home artwork.
- Create `windows/presets/preset-ice-sea-starlight/task-ambient.png`: task and compatibility fallback artwork.
- Modify `windows/scripts/theme-windows.ps1`: validate, copy, save, seed, and activate every image referenced by a theme.
- Modify `windows/scripts/injector.mjs`: normalize optional scene paths, validate each asset, fingerprint all assets, and construct the renderer asset map.
- Modify `windows/assets/renderer-inject.js`: select and switch the active artwork by route and appearance.
- Modify `windows/assets/dream-skin.css`: add scene-specific surface strengths without changing native control stacking.
- Modify `windows/tests/run-tests.ps1`: cover PowerShell multi-asset validation/copy/seeding and safety failures.
- Modify `windows/tests/renderer-inject.test.mjs`: cover scene selection, live appearance changes, fallback, reuse, and cleanup.
- Modify `windows/CHANGELOG.md`: record the Windows adaptive-scene theme capability.
- Modify `windows/references/qa-inventory.md`: add the four-state visual verification checklist.

### Task 1: PowerShell multi-asset theme contract

**Files:**
- Modify: `windows/scripts/theme-windows.ps1:136-170`
- Test: `windows/tests/run-tests.ps1:337-388`

- [ ] **Step 1: Add a failing test for valid scene assets**

Create a temporary theme directory in `windows/tests/run-tests.ps1`, copy the existing test-safe image into three names, and assert that all resolved paths are returned:

```powershell
$adaptiveTheme = Join-Path $temporaryRoot 'adaptive-theme'
New-Item -ItemType Directory -Path $adaptiveTheme | Out-Null
foreach ($name in @('home-light.jpg', 'home-dark.jpg', 'task-ambient.jpg')) {
  Copy-Item -LiteralPath (Join-Path $Root 'assets\dream-reference.jpg') `
    -Destination (Join-Path $adaptiveTheme $name)
}
Write-DreamSkinUtf8FileAtomically -Path (Join-Path $adaptiveTheme 'theme.json') -Content @'
{"id":"adaptive","name":"自适应测试","image":"task-ambient.jpg","appearance":"auto","art":{"homeLight":"home-light.jpg","homeDark":"home-dark.jpg","taskAmbient":"task-ambient.jpg"}}
'@
$adaptiveLoaded = Read-DreamSkinTheme -ThemeDirectory $adaptiveTheme
if ($adaptiveLoaded.ImagePaths.homeLight -notlike '*home-light.jpg' -or
  $adaptiveLoaded.ImagePaths.homeDark -notlike '*home-dark.jpg' -or
  $adaptiveLoaded.ImagePaths.taskAmbient -notlike '*task-ambient.jpg' -or
  $adaptiveLoaded.ImagePath -notlike '*task-ambient.jpg') {
  throw 'Adaptive theme assets were not resolved into the validated image map.'
}
```

- [ ] **Step 2: Run the Windows suite and verify the new assertion fails**

Run:

```powershell
powershell -NoProfile -File windows\tests\run-tests.ps1
```

Expected: FAIL because `Read-DreamSkinTheme` does not return `ImagePaths`.

- [ ] **Step 3: Implement one path validator and return a named map**

Add this helper before `Read-DreamSkinTheme` and use it for the mandatory `image` plus each optional art field:

```powershell
function Resolve-DreamSkinThemeImage {
  param(
    [Parameter(Mandatory = $true)][string]$ThemeDirectory,
    [Parameter(Mandatory = $true)][string]$RelativePath,
    [switch]$SkipImageMetadata
  )
  if ([System.IO.Path]::IsPathRooted($RelativePath)) { throw 'Theme image path must be relative.' }
  $resolved = [System.IO.Path]::GetFullPath((Join-Path $ThemeDirectory $RelativePath))
  if (-not (Test-DreamSkinThemePathWithin -Path $resolved -Root $ThemeDirectory) -or
    -not (Test-Path -LiteralPath $resolved -PathType Leaf)) {
    throw 'Theme image must remain inside its theme directory and exist.'
  }
  Assert-DreamSkinNoReparseComponents -Path $resolved
  Assert-DreamSkinImageFile -Path $resolved -SkipImageMetadata:$SkipImageMetadata
  return $resolved
}
```

Build the map inside `Read-DreamSkinTheme`:

```powershell
$imagePath = Resolve-DreamSkinThemeImage -ThemeDirectory $directory `
  -RelativePath "$($theme.image)" -SkipImageMetadata:$SkipImageMetadata
$imagePaths = [ordered]@{ background = $imagePath }
foreach ($field in @('homeLight', 'homeDark', 'taskAmbient')) {
  if ($theme.art -and $theme.art.$field) {
    $imagePaths[$field] = Resolve-DreamSkinThemeImage -ThemeDirectory $directory `
      -RelativePath "$($theme.art.$field)" -SkipImageMetadata:$SkipImageMetadata
  }
}
```

Return `ImagePaths = [pscustomobject]$imagePaths` alongside the existing `ImagePath`.

- [ ] **Step 4: Add failing safety cases for optional paths**

For each value below, write it into `art.homeLight`, call `Read-DreamSkinTheme`, and require rejection:

```powershell
$unsafeAdaptivePaths = @(
  '..\outside.jpg',
  (Join-Path $temporaryRoot 'outside.jpg'),
  'missing.png'
)
foreach ($unsafePath in $unsafeAdaptivePaths) {
  $themeObject.art.homeLight = $unsafePath
  Write-DreamSkinTheme -ThemeDirectory $adaptiveTheme -Theme $themeObject
  $rejected = $false
  try { $null = Read-DreamSkinTheme -ThemeDirectory $adaptiveTheme } catch { $rejected = $true }
  if (-not $rejected) { throw "Unsafe adaptive asset was accepted: $unsafePath" }
}
```

- [ ] **Step 5: Run the Windows suite and verify validation passes**

Run: `powershell -NoProfile -File windows\tests\run-tests.ps1`

Expected: PASS through the new adaptive validation assertions and continue to the existing injector tests.

- [ ] **Step 6: Commit the contract change**

```powershell
git add windows/scripts/theme-windows.ps1 windows/tests/run-tests.ps1
git commit -m "feat(windows): validate adaptive theme artwork"
```

### Task 2: Preserve all assets across save and activation

**Files:**
- Modify: `windows/scripts/theme-windows.ps1:236-375`
- Test: `windows/tests/run-tests.ps1:337-388`

- [ ] **Step 1: Add a failing save-and-activate round-trip test**

Make the adaptive theme active, save it, switch away, switch back, then verify every image remains present and referenced inside the active directory:

```powershell
$null = Copy-DreamSkinThemeToActive -SourceDirectory $adaptiveTheme -StateRoot $themeStateRoot
$adaptiveSaved = Save-DreamSkinCurrentTheme -Name '冰海星辉测试' -StateRoot $themeStateRoot
$null = Set-DreamSkinActiveTheme -ImagePath (Join-Path $Root 'assets\dream-reference.jpg') `
  -Theme $null -Name '临时单图' -StateRoot $themeStateRoot
$adaptiveActive = Use-DreamSkinSavedTheme -ThemeDirectory $adaptiveSaved.Directory -StateRoot $themeStateRoot
foreach ($field in @('background', 'homeLight', 'homeDark', 'taskAmbient')) {
  $path = $adaptiveActive.ImagePaths.$field
  if (-not $path -or -not (Test-DreamSkinThemePathWithin -Path $path -Root $themePaths.Active)) {
    throw "Adaptive asset did not survive save/activate: $field"
  }
}
```

- [ ] **Step 2: Run the test and verify it fails for the missing copy API**

Run: `powershell -NoProfile -File windows\tests\run-tests.ps1`

Expected: FAIL because `Copy-DreamSkinThemeToActive` is not defined and current save/activate copies one image.

- [ ] **Step 3: Implement a directory-safe theme copy primitive**

Add `Copy-DreamSkinThemePackage` that reads the source with `Read-DreamSkinTheme`, copies each unique referenced file through a `.dream-tmp-*` path, rewrites the manifest paths to the copied basenames, and writes `theme.json` last. Its public active wrapper is:

```powershell
function Copy-DreamSkinThemeToActive {
  param(
    [Parameter(Mandatory = $true)][string]$SourceDirectory,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Active -Root $paths.Root
  Copy-DreamSkinThemePackage -SourceDirectory $SourceDirectory -DestinationDirectory $paths.Active
  return Read-DreamSkinTheme -ThemeDirectory $paths.Active
}
```

Within the copy primitive, deduplicate identical source paths so `image` and `art.taskAmbient` may safely point to one file. Validate every temporary copy with `Assert-DreamSkinImageFile` before moving it into place.

- [ ] **Step 4: Route save and saved-theme activation through the package copy**

Replace the single `active.ImagePath` copy in `Save-DreamSkinCurrentTheme` with `Copy-DreamSkinThemePackage`, then set only the copied manifest's `id` and `name`. Replace `Use-DreamSkinSavedTheme`'s call to `Set-DreamSkinActiveTheme` with `Copy-DreamSkinThemeToActive`.

Keep `Set-DreamSkinActiveTheme` unchanged for the tray's one-image import workflow; it should continue producing a legacy-compatible single-image manifest.

- [ ] **Step 5: Run the suite and verify both adaptive and single-image flows pass**

Run: `powershell -NoProfile -File windows\tests\run-tests.ps1`

Expected: PASS, including the existing custom image, saved theme, junction, size, and UTF-8 tests.

- [ ] **Step 6: Commit the package copy behavior**

```powershell
git add windows/scripts/theme-windows.ps1 windows/tests/run-tests.ps1
git commit -m "feat(windows): preserve multi-art theme packages"
```

### Task 3: Injector asset map and refresh fingerprint

**Files:**
- Modify: `windows/scripts/injector.mjs:307-425`
- Test: `windows/tests/injector-bootstrap.test.mjs`
- Test: `windows/tests/run-tests.ps1:515-524`

- [ ] **Step 1: Add a failing payload inspection assertion**

Extend `--check-payload` output in the test expectation to require all four logical asset keys:

```js
assert.deepEqual(result.assetKeys.sort(), ["background", "homeDark", "homeLight", "taskAmbient"]);
```

For the legacy default theme, assert only `background` is present.

- [ ] **Step 2: Run the focused Node test and verify it fails**

Run: `node windows/tests/injector-bootstrap.test.mjs`

Expected: FAIL because the injector currently builds one `artDataUrl` and exposes no `assetKeys`.

- [ ] **Step 3: Extract strict asset-path loading**

Add an async helper used by `loadTheme`:

```js
async function loadThemeImage(realThemeDir, relativePath, fieldName) {
  const image = normalizedText(relativePath, fieldName, null, 240);
  if (!image || path.isAbsolute(image)) throw new Error(`${fieldName} must be a relative path`);
  const imagePath = path.resolve(realThemeDir, image);
  const relative = path.relative(realThemeDir, imagePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${fieldName} must remain inside the selected theme directory`);
  }
  const extension = path.extname(imagePath).toLowerCase();
  if (![".png", ".jpg", ".jpeg", ".webp"].includes(extension)) {
    throw new Error(`Unsupported ${fieldName} format: ${extension || "missing"}`);
  }
  const realPath = await fs.realpath(imagePath);
  const realRelative = path.relative(realThemeDir, realPath);
  if (!realRelative || realRelative.startsWith("..") || path.isAbsolute(realRelative)) {
    throw new Error(`${fieldName} cannot escape through a link or junction`);
  }
  const bytes = await fs.readFile(realPath);
  if (bytes.length < 1 || bytes.length > MAX_ART_BYTES || !readImageMetadata(bytes, extension)) {
    throw new Error(`${fieldName} failed image safety validation`);
  }
  return { relativePath: image, realPath, extension, bytes };
}
```

- [ ] **Step 4: Normalize optional art fields and build the data-URL map**

Load the mandatory `raw.image` as `background`. Load each non-empty optional field from `art`. Store only relative paths in the normalized theme:

```js
const assetSources = {
  background: await loadThemeImage(realThemeDir, raw.image, "image"),
};
for (const key of ["homeLight", "homeDark", "taskAmbient"]) {
  if (art[key] !== undefined && art[key] !== null && art[key] !== "") {
    assetSources[key] = await loadThemeImage(realThemeDir, art[key], `art.${key}`);
    theme.art[key] = assetSources[key].relativePath;
  }
}
const artDataUrls = Object.fromEntries(Object.entries(assetSources).map(([key, asset]) => [
  key,
  `data:${mimeForExtension(asset.extension)};base64,${asset.bytes.toString("base64")}`,
]));
```

Replace `__DREAM_ART_JSON__` with `JSON.stringify(artDataUrls)`.

- [ ] **Step 5: Fingerprint every referenced asset**

Build `sourceStamp` and the SHA-256 fingerprint from `themeText` plus each sorted asset key, real path metadata, and bytes. Update `readThemeSourceStamp` to stat the same set so changing only `homeDark.png` triggers a live refresh.

- [ ] **Step 6: Run injector checks**

Run:

```powershell
node windows/tests/injector-bootstrap.test.mjs
node windows/scripts/injector.mjs --check-payload --theme-dir windows\assets
```

Expected: both PASS; the default legacy theme reports `background`, and the adaptive fixture reports four keys.

- [ ] **Step 7: Commit injector support**

```powershell
git add windows/scripts/injector.mjs windows/tests/injector-bootstrap.test.mjs windows/tests/run-tests.ps1
git commit -m "feat(windows): embed adaptive theme asset maps"
```

### Task 4: Renderer scene selection and lifecycle

**Files:**
- Modify: `windows/assets/renderer-inject.js:1-420`
- Modify: `windows/tests/renderer-inject.test.mjs:1-364`

- [ ] **Step 1: Update the fixture for named asset URLs**

Change the payload builder to replace `__DREAM_ART_JSON__` with a map:

```js
const buildPayload = (config = {}, assets = { background: "data:image/png;base64,AA==" }) => template
  .replace("__DREAM_CSS_JSON__", JSON.stringify(css))
  .replace("__DREAM_ART_JSON__", JSON.stringify(assets))
  .replace("__DREAM_THEME_JSON__", JSON.stringify(config));
```

Make the mock `URL.createObjectURL` return a distinct URL per Blob and keep the created/revoked arrays observable.

- [ ] **Step 2: Add failing scene-selection tests**

Add one adaptive asset fixture and assert the active URL after each state:

```js
const adaptiveAssets = {
  background: "data:image/png;base64,AA==",
  homeLight: "data:image/png;base64,AQ==",
  homeDark: "data:image/png;base64,Ag==",
  taskAmbient: "data:image/png;base64,Aw==",
};
const adaptiveConfig = {
  appearance: "auto",
  art: { homeLight: "home-light.png", homeDark: "home-dark.png", taskAmbient: "task-ambient.png" },
};
const scene = createFixture({ shellPresent: true, homePresent: true, shellAppearance: "light" });
vm.runInNewContext(buildPayload(adaptiveConfig, adaptiveAssets), scene.context);
assert.equal(scene.rootClasses.has("dream-scene-home-light"), true);
assert.equal(scene.rootStyles.get("--dream-art"), 'url("blob:fixture-2")');
scene.setShellAppearance("dark");
scene.context.window.__CODEX_DREAM_SKIN_STATE__.ensure();
assert.equal(scene.rootClasses.has("dream-scene-home-dark"), true);
scene.setHomePresent(false);
scene.context.window.__CODEX_DREAM_SKIN_STATE__.ensure();
assert.equal(scene.rootClasses.has("dream-scene-task"), true);
```

Also assert a missing optional key falls back to the background URL.

- [ ] **Step 3: Run the renderer test and verify failure**

Run: `node windows/tests/renderer-inject.test.mjs`

Expected: FAIL because the renderer expects one string and has no scene classes.

- [ ] **Step 4: Decode each asset once and select without rebuilding DOM**

Change the renderer signature to `((cssText, rawArtDataUrls, rawConfig) => { ... })`. Normalize to a backward-compatible map:

```js
const artDataUrls = typeof rawArtDataUrls === "string"
  ? { background: rawArtDataUrls }
  : rawArtDataUrls;
const artUrls = Object.fromEntries(Object.entries(artDataUrls).map(([key, dataUrl]) => [
  key,
  createArtUrl(dataUrl),
]));
```

Add pure selection logic:

```js
const selectScene = (home, appearance) => {
  if (!home) return { key: "taskAmbient", className: "dream-scene-task" };
  if (appearance === "light") return { key: "homeLight", className: "dream-scene-home-light" };
  return { key: "homeDark", className: "dream-scene-home-dark" };
};
```

During `ensure()`, choose `artUrls[scene.key] || artUrls.background`, update `--dream-art` only when the URL changes, and toggle exactly one of the three scene classes.

- [ ] **Step 5: Make cleanup revoke every unique URL**

Store `artUrls` in state. Cleanup removes the three scene classes and revokes `new Set(Object.values(artUrls))`. Reinjection revokes all URLs owned by the previous install token and leaves stale cleanup idempotent.

- [ ] **Step 6: Run renderer and syntax checks**

Run:

```powershell
node windows/tests/renderer-inject.test.mjs
node --check windows\assets\renderer-inject.js
```

Expected: PASS with no duplicate nodes, correct transitions, fallback behavior, and all URLs revoked once.

- [ ] **Step 7: Commit renderer switching**

```powershell
git add windows/assets/renderer-inject.js windows/tests/renderer-inject.test.mjs
git commit -m "feat(windows): switch artwork by route and appearance"
```

### Task 5: Package and seed Ice Sea Starlight

**Files:**
- Create: `windows/presets/preset-ice-sea-starlight/theme.json`
- Create: `windows/presets/preset-ice-sea-starlight/home-light.png`
- Create: `windows/presets/preset-ice-sea-starlight/home-dark.png`
- Create: `windows/presets/preset-ice-sea-starlight/task-ambient.png`
- Modify: `windows/scripts/theme-windows.ps1:186-233`
- Test: `windows/tests/run-tests.ps1:337-375`

- [ ] **Step 1: Add a failing preset-seeding assertion**

After initialization, require the saved theme list to contain both the existing preset and the new preset:

```powershell
$preseededThemes = @(Get-DreamSkinSavedThemes -StateRoot $themeStateRoot)
$icePreset = @($preseededThemes | Where-Object Id -CEQ 'ice-sea-starlight')
if ($icePreset.Count -ne 1 -or $icePreset[0].Name -cne '冰海星辉') {
  throw 'Ice Sea Starlight was not seeded exactly once.'
}
```

- [ ] **Step 2: Run the suite and verify the preset assertion fails**

Run: `powershell -NoProfile -File windows\tests\run-tests.ps1`

Expected: FAIL because the new preset does not exist or seed.

- [ ] **Step 3: Copy the approved generated assets non-destructively**

Copy these source files into the new preset directory:

```powershell
$sourceRoot = 'C:\Users\宋江齐\.codex\generated_images\019f6d73-3c6e-7d21-b635-270da5ca03db'
$presetRoot = 'windows\presets\preset-ice-sea-starlight'
New-Item -ItemType Directory -Force -Path $presetRoot | Out-Null
Copy-Item -LiteralPath (Join-Path $sourceRoot 'exec-856b114d-2b3c-4d82-8673-9b4ae300f07d.png') -Destination (Join-Path $presetRoot 'home-light.png')
Copy-Item -LiteralPath (Join-Path $sourceRoot 'exec-9eeac92d-f16f-4e4e-80cd-fe8aee0a8408.png') -Destination (Join-Path $presetRoot 'home-dark.png')
Copy-Item -LiteralPath (Join-Path $sourceRoot 'exec-aa1595b0-a209-4824-a2ad-ab713173a2dc.png') -Destination (Join-Path $presetRoot 'task-ambient.png')
```

- [ ] **Step 4: Create the exact manifest**

```json
{
  "id": "ice-sea-starlight",
  "name": "冰海星辉",
  "image": "task-ambient.png",
  "appearance": "auto",
  "art": {
    "homeLight": "home-light.png",
    "homeDark": "home-dark.png",
    "taskAmbient": "task-ambient.png",
    "focusX": 0.76,
    "focusY": 0.44,
    "safeArea": "left",
    "taskMode": "ambient"
  },
  "palette": {
    "accent": "#20CFC3"
  }
}
```

- [ ] **Step 5: Seed the preset without replacing the active default**

In `Initialize-DreamSkinThemeStore`, read `windows/presets/preset-ice-sea-starlight`, validate it, and call `Copy-DreamSkinThemePackage` only when `%LOCALAPPDATA%\CodexDreamSkin\themes\ice-sea-starlight\theme.json` is absent. Do not change the existing active theme and do not overwrite a user-modified saved preset.

- [ ] **Step 6: Run image and Windows tests**

Run:

```powershell
node windows\tests\image-metadata.test.mjs
powershell -NoProfile -File windows\tests\run-tests.ps1
```

Expected: PASS; saved themes contain both presets and repeated initialization does not duplicate or overwrite them.

- [ ] **Step 7: Commit the preset**

```powershell
git add windows/presets/preset-ice-sea-starlight windows/scripts/theme-windows.ps1 windows/tests/run-tests.ps1
git commit -m "feat(windows): add Ice Sea Starlight preset"
```

### Task 6: Scene surfaces, documentation, and final verification

**Files:**
- Modify: `windows/assets/dream-skin.css`
- Modify: `windows/CHANGELOG.md`
- Modify: `windows/references/qa-inventory.md`

- [ ] **Step 1: Add a failing static CSS contract assertion**

In `windows/tests/run-tests.ps1`, require these selectors and variables:

```powershell
foreach ($requiredSceneCss in @(
  '.dream-scene-home-light',
  '.dream-scene-home-dark',
  '.dream-scene-task',
  '--dream-scene-surface-strength'
)) {
  if (-not $cssSource.Contains($requiredSceneCss)) {
    throw "Adaptive scene CSS is missing: $requiredSceneCss"
  }
}
```

- [ ] **Step 2: Run the suite and verify the CSS assertion fails**

Run: `powershell -NoProfile -File windows\tests\run-tests.ps1`

Expected: FAIL because scene CSS has not been added.

- [ ] **Step 3: Add minimal scene-specific surface strengths**

Define one variable per scene and apply it only to existing native surface rules:

```css
:root.codex-dream-skin.dream-scene-home-light {
  --dream-scene-surface-strength: 72%;
}

:root.codex-dream-skin.dream-scene-home-dark {
  --dream-scene-surface-strength: 78%;
}

:root.codex-dream-skin.dream-scene-task {
  --dream-scene-surface-strength: 91%;
}
```

Use `color-mix(in oklab, var(--dream-surface) var(--dream-scene-surface-strength), transparent)` where the existing task/home content surfaces are defined. Do not add a new pointer-receiving overlay.

- [ ] **Step 4: Update user-facing documentation**

Add a Windows changelog entry describing multi-scene artwork and the new preset. Extend `qa-inventory.md` with light home, dark home, light task, dark task, route cycling, appearance cycling, 16:9/16:10/narrow resize, and Restore checks.

- [ ] **Step 5: Run all automated verification**

Run:

```powershell
powershell -NoProfile -File windows\tests\run-tests.ps1
node --check windows\scripts\injector.mjs
node --check windows\assets\renderer-inject.js
git diff --check
```

Expected: all commands exit `0` with no warnings from project checks and no whitespace errors.

- [ ] **Step 6: Perform local package-only visual verification**

Use an isolated `-ProfilePath` and the managed theme test state rather than installing into the user's normal Codex profile. Capture screenshots for:

- light home using `home-light.png`;
- dark home using `home-dark.png`;
- light task using `task-ambient.png`;
- dark task using `task-ambient.png`.

Verify native sidebar, project selector, suggestions, task content, and composer remain interactive. Resize to 16:9, 16:10, and a narrow window. Run Restore against the isolated session and confirm all injected classes and the recorded CDP process are gone.

- [ ] **Step 7: Commit CSS and documentation**

```powershell
git add windows/assets/dream-skin.css windows/tests/run-tests.ps1 windows/CHANGELOG.md windows/references/qa-inventory.md
git commit -m "feat(windows): style adaptive Ice Sea scenes"
```

- [ ] **Step 8: Present the verified package for user approval**

Report the four screenshots, exact test commands/results, and the local preset path. Do not run `install-dream-skin.ps1` or modify `%LOCALAPPDATA%\CodexDreamSkin` outside the isolated test state until the user explicitly approves installation.
