# Clearwind Flower Song Theme Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Package the three user-approved “晴风花语” wallpapers as a third independent adaptive Windows Dream Skin preset and verify safe seeding and payload construction.

**Architecture:** Add one self-contained preset directory that follows the existing `homeLight`/`homeDark`/`taskAmbient` contract. Extend the theme-store initializer to seed the package only when absent, and extend the Windows regression test to assert manifest fields, colors, image mappings, and idempotence.

**Tech Stack:** Windows PowerShell 5.1, JSON, PNG assets, Node.js payload validator, existing Dream Skin theme-store functions.

## Global Constraints

- Preset ID: `clearwind-flower-song`; display name: `晴风花语`; appearance: `auto`.
- Copy only the three user-approved generated PNGs; do not regenerate or overwrite existing presets.
- Colors: `#36B9D4`, `#8D7BE8`, `#101A38`, `#F3FAFC`, `#F2C94C`, `#F4A7D3` in the design-specified field order.
- Seed into saved themes without changing the current active theme.
- Preserve the UTF-8 BOM and CRLF requirements of Windows PowerShell test files.
- Do not install or activate the new theme in this plan.

---

### Task 1: Add and Validate the Preset Package

**Files:**
- Create: `windows/presets/preset-clearwind-flower-song/home-light.png`
- Create: `windows/presets/preset-clearwind-flower-song/home-dark.png`
- Create: `windows/presets/preset-clearwind-flower-song/task-ambient.png`
- Create: `windows/presets/preset-clearwind-flower-song/theme.json`
- Modify: `windows/tests/run-tests.ps1`

**Interfaces:**
- Consumes: the approved generated files `exec-3a85eb50-58d1-46b0-92ea-dd5d1b1858d2.png`, `exec-cf90daaa-af1f-44df-b55d-4e0be7e15a24.png`, and `exec-cc178ee5-3265-4dd5-aa68-f2b5edfa4211.png`.
- Produces: a package readable by `Read-DreamSkinTheme` with background, homeLight, homeDark, and taskAmbient image mappings.

- [ ] **Step 1: Add a failing preset contract assertion**

Extend the initial theme-store assertions in `windows/tests/run-tests.ps1` to require one saved theme with ID `clearwind-flower-song`, name `晴风花语`, and a total initial saved-theme count of four.

- [ ] **Step 2: Run the Windows test and confirm the new assertion fails**

Run: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\windows\tests\run-tests.ps1`

Expected: failure because the new preset has not been seeded yet. If the existing exact quoted-config restoration assertion fails first, record it and continue with the isolated preset checks used by this repository.

- [ ] **Step 3: Create the preset package**

Copy the approved files to `home-light.png`, `home-dark.png`, and `task-ambient.png`, then create this manifest:

```json
{
  "schemaVersion": 1,
  "id": "clearwind-flower-song",
  "name": "晴风花语",
  "image": "task-ambient.png",
  "appearance": "auto",
  "art": {
    "homeLight": "home-light.png",
    "homeDark": "home-dark.png",
    "taskAmbient": "task-ambient.png",
    "focusX": 0.78,
    "focusY": 0.36,
    "safeArea": "left",
    "taskMode": "ambient"
  },
  "colors": {
    "accent": "#36B9D4",
    "secondary": "#8D7BE8",
    "darkSurface": "#101A38",
    "lightSurface": "#F3FAFC",
    "highlight": "#F2C94C",
    "spark": "#F4A7D3"
  }
}
```

- [ ] **Step 4: Validate package metadata**

Load `common-windows.ps1` and `theme-windows.ps1`, call `Read-DreamSkinTheme` on the package, and assert all four image mappings resolve inside the preset directory.

Expected: ID `clearwind-flower-song`, name `晴风花语`, and three adaptive PNGs at 1672 × 941.

### Task 2: Seed the Preset Idempotently

**Files:**
- Modify: `windows/scripts/theme-windows.ps1`
- Modify: `windows/tests/run-tests.ps1`

**Interfaces:**
- Consumes: `windows/presets/preset-clearwind-flower-song`.
- Produces: one saved package at `%LOCALAPPDATA%\CodexDreamSkin\themes\clearwind-flower-song` without replacing an existing user copy.

- [ ] **Step 1: Add the initializer block**

In `Initialize-DreamSkinThemeStore`, validate the bundled source with `Read-DreamSkinTheme`, validate destination paths against reparses, and call `Copy-DreamSkinThemePackage` only when the destination `theme.json` does not exist.

- [ ] **Step 2: Add exact manifest and mapping assertions**

Assert appearance, image fields, focus coordinates, safe area, task mode, all six colors, and all resolved image paths. Update later saved-theme counts from four to five where one custom theme exists, and from five to six after saving another theme.

- [ ] **Step 3: Preserve PowerShell encoding**

Confirm `windows/tests/run-tests.ps1` begins with `EF BB BF` and uses CRLF. If the patch operation removed either, rewrite the same text using `UTF8Encoding($true)` and normalized CRLF without changing content.

- [ ] **Step 4: Run targeted validation**

Initialize a fresh state root under `.superpowers`, enumerate saved themes, and confirm exactly these bundled IDs appear once: `preset-romantic-rose`, `ice-sea-starlight`, `twilight-floral-traces`, and `clearwind-flower-song`.

Run the injector payload check against the new preset. Expected: `pass: true`, `themeId: clearwind-flower-song`, `artPayloadKind: map`, and `payloadHasNormalizedColors: true`.

- [ ] **Step 5: Run regression checks and commit**

Run `git diff --check` and the Windows suite. Record the known quoted-config restoration assertion if it remains the only suite blocker. Commit only the preset, initializer, tests, and this plan with message:

```text
feat(windows): add Clearwind Flower Song theme
```
