# Dashboard Smoked Glass Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Windows Dashboard visibly translucent, typographically clear, and visually close to the supplied DeepSeek Monitor reference while preserving the existing tilted account cards and usage chart behavior.

**Architecture:** Keep the single-file Dashboard renderer and its existing CSS token system. Add a small usage-summary view model derived from the already normalized `usageData` object, then tune the existing window/panel/card layers and verify the rendered states in the local browser.

**Tech Stack:** Plain HTML/CSS/JavaScript, SVG chart layers, Node.js static contract tests, PowerShell test runner, Codex in-app browser.

## Global Constraints

- The window background must remain faintly visible through the glass; use a layered smoked-glass treatment instead of opaque black surfaces.
- Preserve the two-column layout, tilted layered balance cards, theme switching, 24h trend, and 7d model-colored bars.
- Keep all primary values, labels, controls, chart axes, and tooltips inside the available non-fullscreen window; model lists may scroll.
- Do not change authentication, CC-Switch configuration, API keys, provider switching, or real usage-data collection.
- Reuse the existing liquid-glass tokens and theme variables; do not introduce a second styling system.
- Use only the existing project files unless a focused QA report is required by the visual verification workflow.

---

### Task 1: Extend the Dashboard visual contracts

**Files:**
- Modify: `windows/tests/dashboard-ui.test.mjs`
- Test: `windows/tests/dashboard-ui.test.mjs`

**Interfaces:**
- Consumes: the current Dashboard source string loaded by `dashboard-ui.test.mjs`.
- Produces: static contracts for the smoked-glass layers, compact summary row, readable typography, and safe overflow behavior.

- [ ] **Step 1: Write the failing assertions**

Add these assertions after the existing Liquid Glass token checks:

```js
for (const token of [
  "--glass-fill-window",
  "--glass-fill-panel",
  "--glass-fill-card",
  "--glass-text-strong",
  ".usage-summary",
  ".summary-value",
  "renderUsageSummary"
]) {
  assert.ok(source.includes(token), `Smoked-glass dashboard contract is missing: ${token}`);
}
assert.match(source, /\.window\s*\{[^}]*background:\s*var\(--glass-fill-window\)/s);
assert.match(source, /\.usage-summary\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
assert.match(source, /\.value\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
assert.match(source, /\.accounts, \.usage\s*\{[^}]*min-width:\s*0/s);
assert.doesNotMatch(source, /background:\s*(?:#000|#000000|rgba\(0,\s*0,\s*0,\s*\.9\d*\))/i);
```

- [ ] **Step 2: Run the focused test and verify it fails**

Run:

```powershell
node windows/tests/dashboard-ui.test.mjs
```

Expected: FAIL with a missing smoked-glass token or summary-row contract because the implementation has not been added yet.

- [ ] **Step 3: Keep the contract narrow**

Do not assert exact pixel values or theme-specific colors in this test. The browser screenshot is the authority for visual tuning; this test only prevents regressions back to opaque panels, missing summary content, or unsafe layout rules.

- [ ] **Step 4: Re-run after later tasks**

Run the same command after Tasks 2-4. Expected: PASS.

- [ ] **Step 5: Commit the contract change**

```powershell
git add windows/tests/dashboard-ui.test.mjs
git commit -m "test: lock smoked glass dashboard contracts"
```

### Task 2: Tune the translucent shell and panel token hierarchy

**Files:**
- Modify: `windows/dashboard/index.html:3-59`
- Test: `windows/tests/dashboard-ui.test.mjs`

**Interfaces:**
- Consumes: existing `--glass-*` variables and `.liquid-glass` modifiers.
- Produces: `--glass-fill-window`, `--glass-fill-panel`, `--glass-fill-card`, `--glass-text-strong`, and the updated `.window`, `.preview-shell`, and panel backgrounds used by all later tasks.

- [ ] **Step 1: Add the smoked-glass tokens**

Add the following variables beside the existing glass tokens:

```css
--glass-fill-window: rgba(38, 50, 67, .72);
--glass-fill-panel: rgba(24, 34, 49, .78);
--glass-fill-card: rgba(13, 22, 35, .86);
--glass-text-strong: rgba(247, 250, 255, .96);
--glass-text-secondary: rgba(224, 232, 246, .72);
--glass-edge-strong: rgba(231, 242, 255, .42);
--glass-edge-soft: rgba(207, 226, 248, .18);
--glass-shadow: rgba(5, 11, 20, .24);
--glass-shadow-strong: rgba(3, 8, 16, .34);
```

Keep the existing blur and saturation tokens so the component modifiers remain compatible.

- [ ] **Step 2: Apply the hierarchy to the shell**

Update the existing selectors using these declarations:

```css
.preview-shell {
  background: linear-gradient(135deg, #172b40 0%, #2c4960 52%, #3b3653 100%);
}
.window {
  background: var(--glass-fill-window);
  border: 1px solid rgba(226, 241, 255, .22);
}
.accounts, .usage {
  background: var(--glass-fill-panel);
  border: 1px solid rgba(224, 239, 255, .16);
}
.balance-card, .model-row {
  background: var(--glass-fill-card);
  border: 1px solid rgba(220, 236, 255, .12);
}
```

Retain the existing `backdrop-filter` declarations and the window/theme glow pseudo-elements, but reduce their opacity if the screenshot shows the blue wash overpowering the panel surfaces.

- [ ] **Step 3: Make typography hierarchy explicit**

Update the root font stack and key values without changing the copy:

```css
.preview-shell {
  font-family: "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif;
}
.brand, .usage-head h1, .value, .summary-value {
  font-variant-numeric: tabular-nums;
}
.value { color: var(--glass-text-strong); font-weight: 650; letter-spacing: -.035em; }
.card-kind, .meta, .usage-head p, .model-subline { color: var(--glass-text-secondary); }
```

- [ ] **Step 4: Run the focused contract test**

Run:

```powershell
node windows/tests/dashboard-ui.test.mjs
```

Expected: still FAIL only for the not-yet-created `.usage-summary` and `renderUsageSummary` contracts.

- [ ] **Step 5: Commit the token hierarchy**

```powershell
git add windows/dashboard/index.html
git commit -m "feat: tune dashboard smoked glass layers"
```

### Task 3: Add compact usage KPIs and preserve data-driven rendering

**Files:**
- Modify: `windows/dashboard/index.html:112-118,267-570`
- Test: `windows/tests/dashboard-ui.test.mjs`

**Interfaces:**
- Consumes: `usageData.models`, `usageData.hourly`, and `usageData.meta.eventsCounted` from the existing usage server response.
- Produces: a `renderUsageSummary()` function that updates `[data-summary="requests"]`, `[data-summary="tokens"]`, and `[data-summary="cost"]` without changing the server contract.

- [ ] **Step 1: Add the summary markup**

Insert this block immediately after `.usage-head` and before `.trend-top`:

```html
<div class="usage-summary" aria-label="Usage summary">
  <article class="summary-card liquid-glass liquid-glass--control" data-summary="requests">
    <span class="summary-label">Requests</span>
    <strong class="summary-value">--</strong>
    <small class="summary-note">local events</small>
  </article>
  <article class="summary-card liquid-glass liquid-glass--control" data-summary="tokens">
    <span class="summary-label">Tokens</span>
    <strong class="summary-value">--</strong>
    <small class="summary-note">all models</small>
  </article>
</div>
```

- [ ] **Step 2: Add compact KPI styles**

Add these rules near `.usage-head`:

```css
.usage-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 18px 0 4px; }
.summary-card { min-width: 0; min-height: 78px; padding: 12px 14px; border-radius: 16px; background: var(--glass-fill-card); }
.summary-label { display: block; color: var(--glass-text-secondary); font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
.summary-value { display: block; margin-top: 8px; color: var(--glass-text-strong); font-size: 24px; line-height: 1; font-weight: 650; }
.summary-note { display: block; margin-top: 7px; color: rgba(198, 211, 230, .56); font-size: 9px; }
```

- [ ] **Step 3: Add the render function before `renderModels`**

Use the existing formatters and normalized data:

```js
const renderUsageSummary = () => {
  const totalTokens = (Array.isArray(usageData.models) ? usageData.models : [])
    .reduce((sum, model) => sum + safeNumber(model.totalTokens ?? model.tokens), 0);
  const requests = safeNumber(usageData.meta?.eventsCounted);
  const tokensCard = document.querySelector('[data-summary="tokens"] .summary-value');
  const requestsCard = document.querySelector('[data-summary="requests"] .summary-value');
  if (tokensCard) tokensCard.textContent = totalTokens ? formatTokens(totalTokens) : '--';
  if (requestsCard) requestsCard.textContent = requests ? requests.toLocaleString() : '--';
};
```

- [ ] **Step 4: Call it for initial and refreshed data**

Call `renderUsageSummary()` alongside `renderModels()` in the initial render block and inside `refreshUsage()` immediately after `usageData = data`.

- [ ] **Step 5: Run the focused test and full usage regression**

Run:

```powershell
node windows/tests/dashboard-ui.test.mjs
node windows/tests/usage-core.test.mjs
```

Expected: PASS. The usage-core output must remain unchanged because the summary consumes existing fields only.

- [ ] **Step 6: Commit the KPI layer**

```powershell
git add windows/dashboard/index.html windows/tests/dashboard-ui.test.mjs
git commit -m "feat: add compact usage summary cards"
```

### Task 4: Tune account/card spacing, chart surface, and responsive safety

**Files:**
- Modify: `windows/dashboard/index.html:79-172,199`
- Test: `windows/tests/dashboard-ui.test.mjs`

**Interfaces:**
- Consumes: the token hierarchy from Task 2 and summary row from Task 3.
- Produces: a reference-like two-column surface with intentional balance-card tilt, no text clipping, and a chart background that visually belongs to the surrounding glass.

- [ ] **Step 1: Adjust the desktop proportions**

Use these values as the baseline, then tune only when the browser screenshot shows overlap:

```css
.body { grid-template-columns: minmax(320px, .84fr) minmax(0, 1.16fr); gap: 14px; padding: 16px; }
.accounts { padding: 17px; }
.usage { padding: 20px 20px 16px; }
.stack { height: 252px; margin: 5px 0 13px; }
.balance-card { width: calc(100% - 12px); max-width: 286px; height: 124px; }
.balance-card.front { left: 28px; top: 108px; }
.model-list { max-height: 150px; }
```

Keep `rotate(-6deg)` and `rotate(5deg)` exactly; do not remove or flatten the layered treatment.

- [ ] **Step 2: Improve chart readability without changing chart data**

Update the plot surface and axes:

```css
.plot { background: rgba(9, 18, 30, .48); border: 1px solid rgba(220, 236, 255, .12); }
.plot-grid { background: repeating-linear-gradient(to bottom, rgba(190, 206, 226, .12) 0 1px, transparent 1px 66px); }
.axis, .axis-bottom { color: rgba(220, 231, 245, .68); }
.legend { color: rgba(225, 234, 248, .78); }
```

Do not add a second charting library or alter the SVG data paths.

- [ ] **Step 3: Add safe compact-window behavior**

Extend the existing media rule with a compact breakpoint that stacks columns only when the available width requires it:

```css
@media (max-width: 760px) {
  .body { grid-template-columns: 1fr; height: auto; }
  .accounts, .usage { min-height: 0; }
  .usage-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .plot { height: 330px; }
}
```

Ensure `.accounts`, `.usage`, `.model-main`, `.usage-head`, `.summary-card`, and `.plot` retain `min-width: 0` where needed so long provider/model names ellipsize instead of expanding the window.

- [ ] **Step 4: Run the focused contract and syntax checks**

Run:

```powershell
node windows/tests/dashboard-ui.test.mjs
git diff --check
```

Expected: PASS with no whitespace errors.

- [ ] **Step 5: Commit the layout and chart polish**

```powershell
git add windows/dashboard/index.html windows/tests/dashboard-ui.test.mjs
git commit -m "feat: refine dashboard layout and chart glass surface"
```

### Task 5: Browser visual QA and preview handoff

**Files:**
- Create: `design-qa.md`
- Modify: none unless QA finds a P0/P1/P2 visual defect
- Test: all existing Windows tests plus in-app browser interactions

**Interfaces:**
- Consumes: the local Dashboard server at `http://127.0.0.1:8766/index.html` and the supplied reference image.
- Produces: a passed QA report and a kept deliverable browser tab.

- [ ] **Step 1: Run the complete Windows test suite**

Run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File windows/tests/run-tests.ps1
```

Expected: the script ends with `PASS: config transactions, restore scoping, state safety, argument quoting, and loopback CDP validation.`

- [ ] **Step 2: Start or reuse the local Dashboard server**

Serve `windows/dashboard` on port `8766` and verify that `index.html` returns successfully. Do not use the old `8765` floating-plugin preview.

- [ ] **Step 3: Capture the default 24h state in the in-app browser**

Open `http://127.0.0.1:8766/index.html`, capture a screenshot at the normal Dashboard viewport, and compare it with the supplied reference. Check:

```text
- faint background visibility through the window and panels;
- clear title, KPI, balance, provider, and model hierarchy;
- tilted cards remain inside the left panel with no label/value overlap;
- chart surface is translucent and coordinated with the surrounding panels;
- empty-state placeholders do not resize cards.
```

- [ ] **Step 4: Exercise the 7d and theme states**

Click `7d`, verify the heading changes to `Recent 7 days`, and confirm the grouped model-colored bar layer and legend remain within the chart card. Open the theme menu and verify it remains readable over the smoked-glass surface without changing account configuration.

- [ ] **Step 5: Record the QA result**

Create `design-qa.md` with the exact structure:

```markdown
# Dashboard Smoked Glass QA

reference: a6e6ebaad7ee196d73808cb1bd0b28de.jpg
viewport: Codex in-app browser default Dashboard viewport
states: 24h empty, 7d empty, theme menu open

## Findings

- Background is faintly visible through the window and panels.
- Typography and primary values remain readable with no overlap.
- Tilted account cards stay inside the accounts panel.
- Chart and tooltip layers are not clipped.
- Existing data and theme controls remain functional.

final result: passed
```

- [ ] **Step 6: Keep the finished preview open**

Keep the actual Dashboard tab open as the deliverable preview and report the URL. Do not keep duplicate or obsolete preview tabs.

