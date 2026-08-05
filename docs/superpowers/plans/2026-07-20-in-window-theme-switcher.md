# In-Window Theme Switcher Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a mouse-only, responsive theme-switcher capsule beside the Codex Help menu that lists every managed theme in a two-column thumbnail grid and switches themes live without restarting Codex.

**Architecture:** Keep filesystem authority outside the renderer. A focused Node theme-catalog module enumerates managed themes, obtains cached thumbnails, validates binding messages, and invokes the existing PowerShell atomic theme publisher; the verified CDP watcher registers one restricted Runtime binding and pushes catalog/result state into the existing renderer injection state. The renderer owns only the capsule, popover, mouse interactions, and presentation state.

**Tech Stack:** Windows PowerShell 5.1, Node.js 22 ESM, Chromium DevTools Protocol, vanilla DOM/CSS, `System.Drawing` thumbnail generation, existing Dream Skin theme-store and image metadata validators.

## Global Constraints

- Windows only; never modify `WindowsApps`, `app.asar`, the official executable, package identity, or signature.
- Do not open an HTTP server or any additional listening port.
- Renderer messages contain only a fixed action, request ID, and managed theme ID; never accept a path or command.
- Theme IDs match `^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$`; reject dots, separators, drive syntax, control characters, and unknown IDs.
- Use the existing PowerShell `Use-DreamSkinSavedTheme` path for revalidation and atomic publication.
- Use only mouse interactions; do not register `keydown`, global shortcuts, or keyboard interception.
- Capsule placement: Help-menu right side; normal layout shows sparkle icon, current name, and chevron; narrow layout shows only the sparkle icon.
- Popover: approximately 300px, two columns, internal scrolling, all managed themes, appearance-aware thumbnails, unavailable cards disabled.
- Cache thumbnails at 320×180 under the managed state root and invalidate by source fingerprint and thumbnail schema version.
- A successful switch shows the new selection for 500ms before closing; failures keep the popover open.
- Preserve PowerShell UTF-8 BOM/CRLF requirements and all existing restore, CDP identity, reparse-point, image-size, and atomic-write protections.

---

### Task 1: Add Managed Thumbnail and Switch Helpers

**Files:**
- Create: `windows/scripts/theme-thumbnail-windows.ps1`
- Create: `windows/scripts/theme-switch-windows.ps1`
- Modify: `windows/tests/run-tests.ps1`

**Interfaces:**
- Consumes: `-InputPath`, `-OutputPath`, `-Width 320`, `-Height 180` for thumbnails; `-ThemeId`, `-StateRoot`, `-SkillRoot` for switching.
- Produces: a validated JPEG thumbnail written atomically; JSON `{ ok, themeId, name }` for a successful switch.

- [ ] **Step 1: Write failing PowerShell helper tests**

Add tests that invoke the missing helpers and assert:

```powershell
$thumbnail = Join-Path $temporaryRoot 'thumbs\sample.jpg'
& (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') `
  -InputPath (Join-Path $Root 'presets\preset-clearwind-flower-song\home-light.png') `
  -OutputPath $thumbnail -Width 320 -Height 180
$metadata = Get-DreamSkinValidatedImageMetadata -Path $thumbnail
if ($metadata.width -ne 320 -or $metadata.height -ne 180) {
  throw 'Theme thumbnail helper did not produce an exact 320x180 image.'
}

$switchResult = & (Join-Path $Root 'scripts\theme-switch-windows.ps1') `
  -ThemeId 'clearwind-flower-song' -StateRoot $themeStateRoot -SkillRoot $Root | ConvertFrom-Json
if (-not $switchResult.ok -or $switchResult.themeId -cne 'clearwind-flower-song') {
  throw 'Managed theme switch helper did not publish the selected theme.'
}
foreach ($invalidId in @('../escape', 'C:\escape', 'theme.name', "bad`nname", 'unknown-theme')) {
  $accepted = $true
  try { & (Join-Path $Root 'scripts\theme-switch-windows.ps1') -ThemeId $invalidId -StateRoot $themeStateRoot -SkillRoot $Root *> $null } catch { $accepted = $false }
  if ($accepted) { throw "Unsafe or unknown theme ID was accepted: $invalidId" }
}
```

- [ ] **Step 2: Run the suite and verify RED**

Run: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\tests\run-tests.ps1`

Expected: FAIL because `theme-thumbnail-windows.ps1` and `theme-switch-windows.ps1` do not exist.

- [ ] **Step 3: Implement the thumbnail helper**

Implement `theme-thumbnail-windows.ps1` with these rules:

```powershell
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$InputPath,
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [ValidateRange(1, 2048)][int]$Width = 320,
  [ValidateRange(1, 2048)][int]$Height = 180
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
```

After the exact parameter block above, resolve both paths, reject a missing or reparse-point input, create only the exact output parent, and render through `System.Drawing.Bitmap`. The centered cover crop computes `scale = Max(Width/sourceWidth, Height/sourceHeight)`, `drawWidth = Ceiling(sourceWidth * scale)`, `drawHeight = Ceiling(sourceHeight * scale)`, `drawX = Floor((Width - drawWidth) / 2)`, and `drawY = Floor((Height - drawHeight) / 2)`. Draw with `HighQualityBicubic`, save using the JPEG encoder with quality 82 to `<OutputPath>.<guid>.tmp`, dispose the image, bitmap, graphics, encoder parameters, and stream in `finally`, then publish with `File.Replace` when the destination exists or `File.Move` otherwise. Remove the exact GUID temporary file in the failure path.

- [ ] **Step 4: Implement the switch helper**

Implement `theme-switch-windows.ps1`:

```powershell
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ThemeId,
  [Parameter(Mandatory = $true)][string]$StateRoot,
  [Parameter(Mandatory = $true)][string]$SkillRoot
)
$ErrorActionPreference = 'Stop'
if ($ThemeId -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$') { throw 'Theme ID is invalid.' }
. (Join-Path $SkillRoot 'scripts\common-windows.ps1')
. (Join-Path $SkillRoot 'scripts\theme-windows.ps1')
$lock = Enter-DreamSkinOperationLock
try {
  $paths = Initialize-DreamSkinThemeStore -SkillRoot $SkillRoot -StateRoot $StateRoot
  $theme = @(Get-DreamSkinSavedThemes -StateRoot $StateRoot | Where-Object { $_.Id -ceq $ThemeId })
  if ($theme.Count -ne 1) { throw 'Theme ID is unknown or ambiguous.' }
  $active = Use-DreamSkinSavedTheme -ThemeDirectory $theme[0].Path -StateRoot $StateRoot
  [ordered]@{ ok = $true; themeId = $active.Theme.id; name = $active.Theme.name } | ConvertTo-Json -Compress
} finally { Exit-DreamSkinOperationLock -Mutex $lock }
```

- [ ] **Step 5: Verify GREEN and commit**

Run the focused helper assertions and then the full Windows suite. Expected: PASS and no temporary thumbnail/publish directories.

Commit:

```text
feat(windows): add safe theme switch helpers
```

### Task 2: Add the Node Theme Catalog Service

**Files:**
- Create: `windows/scripts/theme-catalog.mjs`
- Create: `windows/tests/theme-catalog.test.mjs`
- Modify: `windows/scripts/injector.mjs`

**Interfaces:**
- `createThemeCatalogService({ stateRoot, skillRoot, runPowerShell, readTheme })`
- `service.list({ appearance }) -> Promise<{ activeThemeId, themes[] }>`
- `service.switchTheme(themeId) -> Promise<{ ok, themeId, name, catalog }>`
- `service.dispose() -> void`
- Theme item: `{ id, name, available, active, accent, thumbnailDataUrl, error? }`.

- [ ] **Step 1: Write failing Node catalog tests**

Create fixture directories for valid, single-image, and invalid themes. Assert:

```js
assert.deepEqual(validateThemeSwitchMessage(JSON.stringify({
  action: "switchTheme", requestId: "req-1", themeId: "clearwind-flower-song",
})), { action: "switchTheme", requestId: "req-1", themeId: "clearwind-flower-song" });
for (const themeId of ["../escape", "C:\\escape", "theme.name", "bad\nname", "unknown"]) {
  assert.throws(() => validateManagedThemeId(themeId, new Set(["clearwind-flower-song"])));
}
const catalog = await service.list({ appearance: "dark" });
assert.equal(catalog.themes.find((item) => item.id === "valid").thumbnailSourceKey, "homeDark");
assert.equal(catalog.themes.find((item) => item.id === "single").thumbnailSourceKey, "background");
assert.equal(catalog.themes.find((item) => item.id === "broken").available, false);
```

Also assert cache reuse with the same source stamp, cache regeneration after source `mtimeMs/size` changes, one in-flight switch at a time, and catalog refresh after a successful switch.

- [ ] **Step 2: Run Node tests and verify RED**

Run: `node .\windows\tests\theme-catalog.test.mjs`

Expected: FAIL with module-not-found for `theme-catalog.mjs`.

- [ ] **Step 3: Export reusable theme validation**

From `injector.mjs`, export `loadTheme` and `readImageMetadata` without changing their behavior. Keep the CLI entry-point guard intact so importing the module does not execute the watcher.

- [ ] **Step 4: Implement catalog enumeration and invalid-theme representation**

In `theme-catalog.mjs`, export `THEME_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/`, `validateManagedThemeId(value, knownIds)`, `validateThemeSwitchMessage(raw)`, and `createThemeCatalogService(options)`. The first validator requires a string matching the pattern and exact membership in `knownIds`. The message validator parses one plain JSON object, requires exactly `action`, `requestId`, and `themeId`, requires action `switchTheme`, requires request IDs matching `^[A-Za-z0-9_-]{1,80}$`, and applies the theme-ID syntax check before membership is checked by the service.

Enumerate direct child directories only. For valid packages, call the injected `readTheme`, choose `homeLight`/`homeDark` by appearance with `background` fallback, and expose normalized accent. For invalid packages, expose only a sanitized directory-derived ID/name, `available: false`, `thumbnailDataUrl: null`, and a fixed user-facing error `不可用`; never expose exception text or paths.

- [ ] **Step 5: Implement fingerprinted thumbnail caching**

Use cache root `<stateRoot>\theme-thumbnails\v1`. Cache filename is SHA-256 of `themeId + appearance + source size + source mtimeMs + version`, plus `.jpg`. Generate missing cache entries by invoking `theme-thumbnail-windows.ps1`, then validate the output with `readImageMetadata` and require exactly 320×180 before encoding `data:image/jpeg;base64,...`.

Serialize cache work per fingerprint and prune stale files for the same theme only after a valid replacement exists.

- [ ] **Step 6: Implement serialized switching**

`switchTheme(themeId)` must reject while another switch is in flight, validate against the most recent available catalog, invoke `theme-switch-windows.ps1` with argument-array spawning (never a shell-built command), parse its single JSON result, refresh both appearances, and return the refreshed catalog.

- [ ] **Step 7: Verify GREEN and commit**

Run:

```text
node windows/tests/theme-catalog.test.mjs
node windows/scripts/injector.mjs --check-payload --theme-dir windows/presets/preset-clearwind-flower-song
```

Expected: both PASS.

Commit:

```text
feat(windows): add managed theme catalog service
```

### Task 3: Add the Restricted CDP Binding

**Files:**
- Modify: `windows/scripts/injector.mjs`
- Create: `windows/tests/theme-binding.test.mjs`
- Modify: `windows/tests/injector-bootstrap.test.mjs`

**Interfaces:**
- Binding name: `__codexDreamSkinThemeSwitch`.
- Renderer request: `{ action, requestId, themeId }` JSON.
- Renderer callbacks: `window.__CODEX_DREAM_SKIN_STATE__.setThemeCatalog(catalog)` and `.resolveThemeSwitch(result)`.

- [ ] **Step 1: Write failing binding tests**

Using a fake `CdpSession`, assert one call to `Runtime.addBinding`, one `Runtime.bindingCalled` listener, no registration before Codex shell verification, rejection of wrong binding names/execution contexts/message shapes, serialized service calls, and renderer result delivery by value-safe JSON serialization.

- [ ] **Step 2: Run tests and verify RED**

Run: `node windows/tests/theme-binding.test.mjs`

Expected: FAIL because the binding helpers are not exported.

- [ ] **Step 3: Implement binding helpers**

Export constant `THEME_SWITCH_BINDING = "__codexDreamSkinThemeSwitch"` and functions `attachThemeSwitchBinding({ session, service, getAppearance, isActive })`, `pushThemeCatalog(session, catalog)`, and `pushThemeSwitchResult(session, result)`. `attachThemeSwitchBinding` calls `Runtime.addBinding` once, subscribes once to `Runtime.bindingCalled`, validates the payload, awaits `service.switchTheme`, and pushes either the refreshed catalog and success result or a fixed safe error result. The two push helpers call `session.evaluate` with a JSON literal produced only by `JSON.stringify` and optional-chained access to the named renderer state method.

The listener must ignore events unless the binding name matches, the session remains active and verified, and the message passes validation. Errors sent to the renderer are fixed codes/messages (`invalid-request`, `busy`, `unavailable`, `switch-failed`) without stack traces or paths.

- [ ] **Step 4: Integrate with the watch lifecycle**

Create the service only in watch mode when `themeDir` resolves to the managed `active-theme` under the state root. After `waitForCodexProbe` succeeds and before exposing switch state, attach the binding and push the catalog. On payload/theme changes, appearance changes, successful switches, target removal, pause, and shutdown, refresh or dispose state as appropriate.

Do not register the binding in `--once`, `--verify`, `--remove`, `--check-payload`, unverified targets, or auxiliary windows.

- [ ] **Step 5: Verify GREEN and commit**

Run binding, bootstrap, one-shot, and injector self-tests. Expected: PASS, with no extra listening socket.

Commit:

```text
feat(windows): bridge theme switching through verified CDP
```

### Task 4: Build the Mouse-Only Renderer UI

**Files:**
- Modify: `windows/assets/renderer-inject.js`
- Modify: `windows/assets/dream-skin.css`
- Modify: `windows/tests/renderer-inject.test.mjs`

**Interfaces:**
- DOM IDs: `codex-dream-theme-switcher`, `codex-dream-theme-menu`.
- State methods: `setThemeCatalog(catalog)`, `resolveThemeSwitch(result)`, `openThemeMenu()`, `closeThemeMenu()`.
- Calls only `window.__codexDreamSkinThemeSwitch(JSON.stringify(request))`.

- [ ] **Step 1: Extend the DOM fixture and write failing interaction tests**

Add event listeners, `closest`, bounding rectangles, viewport width, buttons, images, and click dispatch to the renderer fixture. Assert:

- one capsule is inserted beside the Help-menu region only when the verified shell exists;
- wide mode shows sparkle SVG, current theme name, and chevron;
- narrow mode adds `dream-theme-switcher-compact` and hides name/chevron;
- capsule click toggles a two-column menu;
- outside mouse click closes it;
- hover adds presentation classes only and never calls the binding;
- valid card click calls the binding exactly once and disables cards;
- unavailable card never calls the binding;
- success updates selection and closes after 500ms; failure remains open;
- repeated injection creates one instance;
- cleanup removes the capsule, menu, document mouse listener, timers, and state callbacks;
- no `keydown` listener is registered and no keyboard event is prevented.

- [ ] **Step 2: Run renderer tests and verify RED**

Run: `node windows/tests/renderer-inject.test.mjs`

Expected: FAIL because the switcher DOM and state methods do not exist.

- [ ] **Step 3: Implement renderer state and mouse interactions**

Extend the existing single-instance state. Locate the menu row by finding the visible Help text node and selecting its containing toolbar; if unavailable, place the capsule in a conservative top-right fallback container that does not overlap window controls. Create the sparkle icon as inline SVG with `aria-hidden="true"`; do not use Emoji.

Use `pointerdown`/`click` only. The document-level outside handler must be installed only while the menu is open and removed immediately when closed. Generate request IDs from time plus a local counter; reject clicks while `pendingRequestId` is set.

- [ ] **Step 4: Implement CSS**

Add scoped styles under `.codex-dream-skin` for:

```css
#codex-dream-theme-switcher { min-height: 32px; border: 1px solid color-mix(in srgb, var(--dream-accent) 55%, transparent); border-radius: 999px; pointer-events: auto; }
#codex-dream-theme-switcher.dream-theme-switcher-compact .dream-theme-switcher-label,
#codex-dream-theme-switcher.dream-theme-switcher-compact .dream-theme-switcher-chevron { display: none; }
#codex-dream-theme-menu { width: min(300px, calc(100vw - 24px)); }
.dream-theme-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dream-theme-card[disabled] { filter: grayscale(1); opacity: .52; cursor: not-allowed; }
.dream-theme-card[aria-current="true"] { outline: 2px solid var(--dream-accent); outline-offset: 1px; }
```

Keep the popover inside viewport bounds, use internal scrolling, set `pointer-events: auto` only on switcher elements, and preserve Codex native menu/window controls above or outside its hit area.

- [ ] **Step 5: Verify GREEN and commit**

Run renderer tests and `node --check` for both renderer and injector. Expected: PASS.

Commit:

```text
feat(windows): add in-window theme switcher UI
```

### Task 5: Integrate Installation, Verification, and Documentation

**Files:**
- Modify: `windows/tests/run-tests.ps1`
- Modify: `windows/scripts/verify-dream-skin.ps1`
- Modify: `windows/references/qa-inventory.md`
- Modify: `windows/references/runtime-notes.md`
- Modify: `windows/SKILL.md`

**Interfaces:**
- Verification result adds `themeSwitcherPresent`, `themeSwitcherCompact`, `themeCardCount`, `activeThemeId`, and `themeSwitcherBindingReady`.

- [ ] **Step 1: Write failing verification assertions**

Require the source and runtime verification to prove the capsule, catalog callback, binding readiness, mouse-only behavior, cache location, and managed switch helper are present. Add a test that the source does not contain `addEventListener("keydown"` in the switcher implementation.

- [ ] **Step 2: Run full tests and verify RED**

Run the Windows suite. Expected: FAIL on the new verification fields until runtime verification is extended.

- [ ] **Step 3: Extend runtime verification and docs**

Update verification output and QA inventory to cover wide/narrow capsule layouts, two-column catalog, valid/unavailable cards, light/dark thumbnails, rapid clicks, live switching across all four bundled themes, pause/remove cleanup, and no keyboard shortcut interception.

Document cache location, invalidation, troubleshooting, and the fact that tray switching remains available as a fallback.

- [ ] **Step 4: Run the complete verification matrix**

Run:

```text
powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows/tests/run-tests.ps1
node windows/tests/theme-catalog.test.mjs
node windows/tests/theme-binding.test.mjs
node windows/tests/renderer-inject.test.mjs
node windows/tests/injector-bootstrap.test.mjs
node windows/tests/injector-one-shot.test.mjs
node windows/tests/image-metadata.test.mjs
node windows/scripts/injector.mjs --self-test
node --check windows/scripts/injector.mjs
node --check windows/assets/renderer-inject.js
git diff --check
```

Expected: every command exits 0 with no test failures.

- [ ] **Step 5: Install and perform live acceptance**

After tests pass, update the managed installation, restart Codex through the existing hidden relay, and capture wide and narrow screenshots. Switch through `桥本有菜`, `冰海星辉`, `暮光花迹`, and `晴风花语`; verify each change completes without restart and normally within one second.

- [ ] **Step 6: Commit**

Commit:

```text
docs(windows): document in-window theme switching
```
