# Ice Sea Starlight UI Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repair the Ice Sea Starlight composer alignment, light-mode contrast, and task-route visual noise without replacing artwork or changing legacy themes.

**Architecture:** Keep scene selection in `renderer-inject.js` unchanged and implement the repair as narrowly scoped CSS under the existing adaptive scene capability classes. Add static CSS contract tests that lock selector scope and required contrast variables, then retain the already isolated Windows PowerShell 5.1 compatibility regression test for installation safety.

**Tech Stack:** CSS custom properties and selectors, Node.js built-in test/assert modules, Windows PowerShell 5.1, existing CDP injector and verification scripts.

## Global Constraints

- Keep the current three Ice Sea Starlight artwork files, theme name, color contract, and automatic light-home/dark-home/task scene switching.
- Scope new visual rules to the Ice Sea adaptive capability classes; legacy single-image themes and other presets retain their current behavior.
- Main text contrast target is at least 4.5:1; muted text target is at least 3:1.
- Do not create either of the two future themes in this plan.
- Preserve Windows PowerShell 5.1 UTF-8 BOM and atomic replacement compatibility changes.

---

### Task 1: Lock the Ice Sea CSS Repair Contract

**Files:**
- Create: `windows/tests/ice-sea-ui-css.test.mjs`
- Read: `windows/assets/dream-skin.css`

**Interfaces:**
- Consumes: the stylesheet text at `windows/assets/dream-skin.css`.
- Produces: a static regression test that later CSS tasks must satisfy.

- [ ] **Step 1: Write the failing contract test**

```js
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = await fs.readFile(path.resolve(here, "../assets/dream-skin.css"), "utf8");

for (const token of [
  "--dream-light-text: #10283a",
  "--dream-light-text-muted: #476273",
  "--dream-task-surface-strength: 96%",
  ".dream-home-utility {\n  margin-inline: 0 !important;",
]) {
  assert.ok(css.includes(token), `Missing Ice Sea UI repair contract: ${token}`);
}

assert.match(css,
  /dream-theme-light\.dream-art-has-task-ambient\.dream-scene-task[\s\S]*?--dream-text: var\(--dream-light-text\)/,
  "Light task scenes must override the inherited foreground token.");
assert.match(css,
  /dream-art-has-task-ambient\.dream-scene-task[\s\S]*?--dream-scene-surface-strength: var\(--dream-task-surface-strength\)/,
  "Task scenes must use their dedicated readability strength.");
assert.doesNotMatch(css,
  /dream-home:has\(\.dream-home-utility\) \.composer-surface-chrome[\s\S]*?border-radius: 0 0/,
  "The composer must not be visually spliced to a differently sized utility bar.");

console.log("PASS: Ice Sea CSS keeps composer geometry and scene contrast scoped.");
```

- [ ] **Step 2: Run the test and verify RED**

Run: `node --test windows/tests/ice-sea-ui-css.test.mjs`

Expected: FAIL with `Missing Ice Sea UI repair contract: --dream-light-text: #10283a`.

- [ ] **Step 3: Commit the failing test**

```powershell
git add windows/tests/ice-sea-ui-css.test.mjs
git commit -m "test(windows): lock Ice Sea UI repair contract"
```

### Task 2: Repair Light-Mode Foreground Contrast

**Files:**
- Modify: `windows/assets/dream-skin.css:1-72`
- Test: `windows/tests/ice-sea-ui-css.test.mjs`

**Interfaces:**
- Consumes: `.dream-theme-light`, `.dream-art-has-home-light`, and `.dream-art-has-task-ambient` classes emitted by the renderer.
- Produces: `--dream-light-text`, `--dream-light-text-muted`, and scene-scoped `--dream-text`/`--dream-text-muted` values.

- [ ] **Step 1: Add explicit accessible light foreground tokens**

Insert in `:root.codex-dream-skin` after the existing text variables:

```css
  --dream-light-text: #10283a;
  --dream-light-text-muted: #476273;
```

Add after the light/dark scene surface selectors:

```css
:root.codex-dream-skin.dream-theme-light:is(
  .dream-art-has-home-light.dream-scene-home-light,
  .dream-art-has-task-ambient.dream-scene-task) {
  --dream-text: var(--dream-light-text);
  --dream-text-muted: var(--dream-light-text-muted);
  --dream-accent-ink: #062d35;
}

html.codex-dream-skin.dream-theme-light:is(
  .dream-art-has-home-light.dream-scene-home-light,
  .dream-art-has-task-ambient.dream-scene-task)
  :is([class*="text-token"], article, [data-message-author-role], button, a) {
  color: inherit;
}
```

- [ ] **Step 2: Run the focused test**

Run: `node --test windows/tests/ice-sea-ui-css.test.mjs`

Expected: still FAIL only for task strength and composer geometry assertions; light foreground assertions pass.

- [ ] **Step 3: Run renderer regression tests**

Run: `node --test windows/tests/renderer-inject.test.mjs`

Expected: PASS with `renderer applies adaptive theme metadata`.

- [ ] **Step 4: Commit**

```powershell
git add windows/assets/dream-skin.css
git commit -m "fix(windows): restore Ice Sea light contrast"
```

### Task 3: Repair Composer Geometry and Task Readability

**Files:**
- Modify: `windows/assets/dream-skin.css:30-42,530-561`
- Test: `windows/tests/ice-sea-ui-css.test.mjs`

**Interfaces:**
- Consumes: `.dream-home-utility`, `.composer-surface-chrome`, and `.dream-art-has-task-ambient.dream-scene-task`.
- Produces: independent aligned composer/utility surfaces and a 96% task content veil.

- [ ] **Step 1: Introduce the task-only strength token**

Add to `:root.codex-dream-skin`:

```css
  --dream-task-surface-strength: 96%;
```

Replace the current task scene rule with:

```css
:root.codex-dream-skin.dream-art-has-task-ambient.dream-scene-task {
  --dream-scene-surface-strength: var(--dream-task-surface-strength);
}
```

- [ ] **Step 2: Stop splicing the utility bar to the composer**

Replace the utility/composer block with:

```css
html.codex-dream-skin .dream-home-utility {
  margin-inline: 0 !important;
  border: 0 !important;
  border-radius: 14px !important;
  background: color-mix(in oklab, var(--dream-immersive-composer) 88%, transparent) !important;
  box-shadow: none !important;
}

html.codex-dream-skin .dream-home:has(.dream-home-utility) .composer-surface-chrome {
  border-radius: 18px !important;
  box-shadow: 0 10px 30px color-mix(in oklab, var(--dream-canvas) 20%, transparent),
    inset 0 0 0 1px var(--dream-immersive-line) !important;
}
```

- [ ] **Step 3: Run focused and full Node tests**

Run: `node --test windows/tests/ice-sea-ui-css.test.mjs windows/tests/*.test.mjs`

Expected: all tests PASS, including `PASS: Ice Sea CSS keeps composer geometry and scene contrast scoped.`

- [ ] **Step 4: Commit**

```powershell
git add windows/assets/dream-skin.css
git commit -m "fix(windows): align composer and quiet task artwork"
```

### Task 4: Finalize Windows PowerShell 5.1 Compatibility Repair

**Files:**
- Modify: `windows/scripts/config-utf8.ps1:91-121`
- Modify: `windows/scripts/theme-windows.ps1` (encoding only: UTF-8 BOM)
- Modify: `windows/scripts/tray-dream-skin.ps1` (encoding only: UTF-8 BOM)
- Test: `windows/tests/config-atomic-replace.test.ps1`

**Interfaces:**
- Consumes: `Write-DreamSkinUtf8FileAtomically -Path <string> -Content <string> -ExpectedBytes <byte[]>`.
- Produces: atomic replacement compatible with Windows PowerShell 5.1 and parser-safe UTF-8 runtime scripts.

- [ ] **Step 1: Confirm the isolated regression test passes**

Run: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\tests\config-atomic-replace.test.ps1`

Expected: `PASS: atomic replacement works on Windows PowerShell 5.1.`

- [ ] **Step 2: Confirm all runtime scripts parse in Windows PowerShell 5.1**

```powershell
$failed = $false
Get-ChildItem windows\scripts -Filter *.ps1 -File | ForEach-Object {
  $tokens = $null
  $errors = $null
  [System.Management.Automation.Language.Parser]::ParseFile($_.FullName, [ref]$tokens, [ref]$errors) | Out-Null
  if ($errors.Count) { $failed = $true; Write-Error ($errors.Message -join '; ') }
}
if ($failed) { exit 1 }
```

Expected: exit code 0 with no parser errors.

- [ ] **Step 3: Commit the compatibility repair**

```powershell
git add windows/scripts/config-utf8.ps1 windows/scripts/theme-windows.ps1 windows/scripts/tray-dream-skin.ps1 windows/tests/config-atomic-replace.test.ps1
git commit -m "fix(windows): support PowerShell 5.1 theme installation"
```

### Task 5: Integrated Verification and Live Reapply

**Files:**
- Verify: `windows/assets/dream-skin.css`
- Verify: `windows/assets/renderer-inject.js`
- Verify: `windows/scripts/injector.mjs`
- Verify: `%LOCALAPPDATA%\CodexDreamSkin\active-theme`

**Interfaces:**
- Consumes: committed CSS and the active Ice Sea Starlight theme package.
- Produces: passing automated checks and three real screenshots for user acceptance.

- [ ] **Step 1: Run all automated checks**

```powershell
node --test windows/tests/*.test.mjs
node --check windows/scripts/injector.mjs
node --check windows/assets/renderer-inject.js
node windows/scripts/injector.mjs --check-payload --theme-dir windows/presets/preset-ice-sea-starlight
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\tests\config-atomic-replace.test.ps1
git diff --check
```

Expected: every command exits 0; Node suite reports zero failures; payload reports `themeId: ice-sea-starlight` and all four asset keys.

- [ ] **Step 2: Reapply the running skin**

Run: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\scripts\start-dream-skin.ps1 -RestartExisting`

Expected: `Codex Dream Skin is active on verified loopback port` followed by the selected port.

- [ ] **Step 3: Capture the task-route verification screenshot**

Run: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\scripts\verify-dream-skin.ps1 -ScreenshotPath "$env:LOCALAPPDATA\CodexDreamSkin\ice-sea-ui-repair-task.png"`

Expected: exit code 0 and a non-empty PNG at the requested path.

- [ ] **Step 4: Perform visual acceptance**

Inspect real screenshots for:

```text
Home: utility bar and composer have independently complete, horizontally aligned surfaces.
Dark task: white/near-white body text remains primary; character is atmospheric, not competing.
Light task: dark navy body text and controls are immediately readable; no inherited purple body text.
```

- [ ] **Step 5: Record final status**

Run: `git status --short`

Expected: no uncommitted implementation files. The external one-shot relay helper may remain outside the repository and is not part of this plan.
