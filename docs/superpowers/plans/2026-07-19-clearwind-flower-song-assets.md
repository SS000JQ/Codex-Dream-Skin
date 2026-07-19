# Clearwind Flower Song Assets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate and validate three review-only adaptive wallpaper candidates for the “晴风花语” Windows Codex theme from the user-supplied illustration.

**Architecture:** Use the supplied illustration as the sole high-fidelity edit target and issue one built-in `imagegen` call for each scene. Keep every candidate in the default Codex generated-images directory until the user approves it; repository integration and installation are a later phase.

**Tech Stack:** Built-in `imagegen` skill and image generation tool, local `view_image`, Windows PowerShell image metadata inspection.

## Global Constraints

- Source image: `C:\Users\宋江齐\AppData\Local\Temp\codex-clipboard-0d9bc9d3-0c60-40ae-9a4a-d2308110832d.png`.
- Preserve the character’s face, purple hair, green eyes, golden halo, white wings, white dress, seated mood, and the blue bird on her fingertip.
- Preserve the blue-sky, white-cloud, wind-turbine, and yellow-flower world identity.
- Remove all dates, times, text, desktop widgets, logos, watermarks, borders, and fake UI. Add no new character.
- Produce clean 16:9 landscape wallpapers with the character in the right third and roughly 56–60% low-detail safe space on the left.
- Keep the lower center quiet for the Codex composer.
- Preview only: do not copy candidates into `windows/presets`, edit theme configuration, install, or activate before user selection.

---

### Task 1: Generate the Three Adaptive Candidates

**Files:**
- Read: `C:\Users\宋江齐\AppData\Local\Temp\codex-clipboard-0d9bc9d3-0c60-40ae-9a4a-d2308110832d.png`
- Generate: three PNG files under `C:\Users\宋江齐\.codex\generated_images\...`

**Interfaces:**
- Consumes: the source image as the sole edit target.
- Produces: absolute paths named conceptually `homeLightCandidate`, `homeDarkCandidate`, and `taskAmbientCandidate`.

- [ ] **Step 1: Inspect the edit target**

Run `view_image` at original detail. Confirm a wide illustration containing a purple-haired winged character, a golden halo, a blue bird, wind turbines, blue sky, white clouds, and yellow flowers.

- [ ] **Step 2: Generate the light-home candidate**

Use built-in `imagegen` with the source image and this prompt:

```text
Use case: identity-preserve
Asset type: 16:9 Codex light-home wallpaper for the theme “晴风花语”
Primary request: Create a polished high-fidelity edit of the supplied anime illustration for a bright Codex home screen.
Input image: the supplied image is the sole edit target and identity reference.
Subject: preserve the same character’s face, purple flowing hair, green eyes, golden halo, white feathered wings, white dress, seated mood, and the same small blue bird perched on her fingertip.
Scene/backdrop: vivid but controlled cyan-blue sky, flowing white clouds, distant clean wind turbines, warm sunlight, and yellow flowers.
Composition/framing: exact wide 16:9; move the character to the right third with her face near 78% width and 32% height; leave 56–60% low-detail sky and distant turbines on the left; keep the lower center quiet by reducing large legs, dense foreground flowers, and high-contrast turbine towers there.
Lighting/mood: clear, airy, hopeful summer daylight with controlled highlights.
Constraints: no text, date, time, widgets, UI, logo, border, or watermark; no new character; preserve the bird, halo, wings, dress, and character identity; no awkward crop; no overexposed white clouds or flowers.
```

Expected: one clean bright PNG with the character on the right and a readable left safe area.

- [ ] **Step 3: Generate the dark-home candidate**

Use built-in `imagegen` with the source image and this prompt:

```text
Use case: lighting-weather
Asset type: 16:9 Codex dark-home wallpaper for the theme “晴风花语”
Primary request: Transform the supplied anime illustration into a serene deep-blue starry-night variation while preserving the original character and wind-field identity.
Input image: the supplied image is the sole edit target and identity reference.
Subject: preserve the same face, purple hair, green eyes, golden halo, white wings, white dress, seated pose, and blue bird on her fingertip. Use soft moonlight rim lighting so every defining feature remains recognizable.
Scene/backdrop: deep navy and blue-violet starry sky, restrained moonlit clouds, distant wind turbines, and yellow flowers visible as soft moonlit gold silhouettes.
Composition/framing: exact wide 16:9; character in the right third; 56–60% low-detail deep sky on the left; sparse stars; quiet lower center for the composer.
Lighting/mood: peaceful moonlit wind field, controlled bloom, no crushed blacks or neon glare.
Constraints: no text, date, time, widgets, UI, logo, border, or watermark; no new character; preserve identity, bird, halo, wings, dress, and wind turbines; avoid busy stars and bright objects in the left safe area.
```

Expected: one deep-blue nighttime PNG with readable dark negative space and a clearly visible character.

- [ ] **Step 4: Generate the task-page candidate**

Use built-in `imagegen` with the source image and this prompt:

```text
Use case: identity-preserve
Asset type: 16:9 Codex task-page wallpaper for the theme “晴风花语”
Primary request: Create a calm, low-interference blue-hour variation of the supplied illustration for long reading and coding sessions.
Input image: the supplied image is the sole edit target and identity reference.
Subject: preserve the complete same character, face, purple hair, green eyes, golden halo, white wings, white dress, seated mood, and blue bird. Keep her visibly present, reducing local contrast only about 20% rather than turning her into a silhouette.
Scene/backdrop: soft cyan-to-indigo blue hour, simplified clouds, distant subdued wind turbines, and muted yellow flowers.
Composition/framing: exact wide 16:9; character on the right; central reading column and left 56–60% smoothly toned and low-detail; lower center especially quiet.
Lighting/mood: gentle blue hour, restrained bloom, calm and readable.
Constraints: no text, date, time, widgets, UI, logo, border, or watermark; no new character; preserve identity and all defining accessories; avoid dense flowers, sharp turbine structures, bright stars, and high-contrast cloud edges behind the central reading area.
```

Expected: one quieter PNG with the full character preserved and central content areas visibly calmer than both home variants.

- [ ] **Step 5: Inspect and validate all candidates**

Open each output with `view_image` at original detail and verify:

```text
Identity: same purple-haired, green-eyed winged character, golden halo, white dress, and blue bird.
Cleanliness: no date, time, text, UI, logo, border, or watermark.
Layout: character on the right; left and lower-center safe areas remain usable.
Consistency: all three belong to the same wind-field and yellow-flower world.
Distinction: light is clear daylight; dark is moonlit starry night; task is about 20% quieter without heavily fading the character.
```

For each output, use `System.Drawing.Image` and `Get-Item` to confirm a non-empty PNG, both sides at most 16384 px, no more than 50 MP, and a file size below 16 MB.

- [ ] **Step 6: Present candidates and stop at the selection gate**

Render all three outputs inline with labels `浅色主页`, `深色主页`, and `任务页`. Report absolute paths and a concise composition/readability assessment. Do not modify the repository or active theme.

Expected: the user can accept individual images or request a targeted regeneration before any project integration.
