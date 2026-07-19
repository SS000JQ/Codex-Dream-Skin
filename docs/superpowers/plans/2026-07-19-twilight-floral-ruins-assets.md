# Twilight Floral Ruins Asset Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate and visually validate three high-fidelity, UI-free adaptive wallpaper candidates from the user's supplied Twilight Floral Ruins source image, then stop for user selection.

**Architecture:** Treat the supplied image as an edit target and issue one built-in `imagegen` call per scene so each output has an explicit composition and exposure contract. Keep candidates in the default Codex generated-images directory for review; no candidate enters the repository or active theme until the user selects it.

**Tech Stack:** Built-in `imagegen` skill and image generation tool, local `view_image`, Windows filesystem metadata checks.

## Global Constraints

- Source image: `C:\Users\宋江齐\AppData\Local\Temp\codex-clipboard-b7eec896-8640-4b06-a734-8c1980e53657.png`.
- Preserve the character's face, silver-white hair, pink eyes, black-white-blue clothing, neck accessory, bow, flowers, seated mood, and Japanese illustration style.
- Remove the date, time, every desktop widget, text, UI, border, logo, and watermark. Preserve and reconstruct the pink-white segmented circular light track as a static decorative orbit around the character.
- Produce pure 16:9 landscape wallpapers with the character in the right third and approximately 58% low-detail safe space on the left.
- Keep the lower center free from bright meteors, dense petals, and high-contrast masonry.
- Do not copy candidates into the repository, create a preset, install, or activate anything before user selection.

---

### Task 1: Generate the Three Adaptive Scene Candidates

**Files:**
- Read: `C:\Users\宋江齐\AppData\Local\Temp\codex-clipboard-b7eec896-8640-4b06-a734-8c1980e53657.png`
- Generate: three preview PNGs under `C:\Users\宋江齐\.codex\generated_images\...`

**Interfaces:**
- Consumes: the source image as the sole edit target.
- Produces: `homeLightCandidate`, `homeDarkCandidate`, and `taskAmbientCandidate`, each represented by its absolute generated PNG path.

- [ ] **Step 1: Inspect the edit target**

Run `view_image` with original detail. Confirm the input is a wide image containing a silver-haired seated character, blue-pink sky, ruin wall, top-left date/time, and a pink circular spectrum.

- [ ] **Step 2: Generate the light-home candidate**

Use built-in `imagegen` with the source path and this prompt:

```text
Use case: precise-object-edit
Asset type: 16:9 Codex light-home wallpaper for the theme "暮光花迹"
Primary request: Create a high-fidelity clean wallpaper edit of the supplied illustration. Preserve the same silver-haired pink-eyed anime girl, facial identity, seated mood, black-white-blue outfit, neck accessory, bow, flower decorations, Japanese illustration rendering, blue-pink sunset, meteors, flowered ruins, and soft romantic atmosphere. Remove all baked desktop overlays.
Input images: Image 1 is the edit target and identity/composition reference.
Composition/framing: exact wide 16:9 landscape; place the character in the right third with her face near 78% width and 35% height; keep the left 58% as smooth low-detail blue-pink sky for dark interface text; keep lower center quiet for a composer; extend or reconstruct scenery naturally where overlays are removed.
Lighting/mood: luminous but controlled blue-pink twilight with a soft warm-gold horizon; avoid white clipping.
Constraints: remove the top-left date and time, all desktop widgets, all text, UI, logos, borders and watermarks. Preserve character identity, clothing, and the segmented pink-white circular light orbit. No new characters. No fake interface. No text.
```

Expected: one UI-free light-home PNG with the character clearly retained on the right.

- [ ] **Step 3: Generate the dark-home candidate**

Use built-in `imagegen` with the source path and this prompt:

```text
Use case: lighting-weather
Asset type: 16:9 Codex dark-home wallpaper for the theme "暮光花迹"
Primary request: Create a high-fidelity nightfall variation of the supplied illustration. Preserve the same silver-haired pink-eyed anime girl, facial identity, seated mood, costume, accessories, flowers, ruins, and Japanese illustration style. Remove all baked desktop overlays. Shift the sunset toward a deep blue-violet starry twilight while retaining a restrained pink horizon and a few elegant meteors.
Input images: Image 1 is the edit target and identity/composition reference.
Composition/framing: exact wide 16:9; character in the right third, face near 78% width and 35% height; left 58% is low-detail deep navy and violet sky suitable for near-white text; lower center quiet for composer controls.
Lighting/mood: serene blue-violet nightfall, character slightly more contrasted than the environment, no crushed blacks or neon bloom.
Constraints: remove date, time, widgets, text, UI, logos, borders and watermarks. Preserve identity, pose mood, clothing, and the segmented pink-white circular light orbit. No new characters. No fake interface. No text.
```

Expected: one UI-free dark-home PNG with readable dark safe space.

- [ ] **Step 4: Generate the task candidate**

Use built-in `imagegen` with the source path and this prompt:

```text
Use case: precise-object-edit
Asset type: 16:9 Codex task-page wallpaper for the theme "暮光花迹"
Primary request: Create a quieter high-fidelity variation of the supplied illustration for long reading and coding sessions. Preserve the same silver-haired pink-eyed anime girl, face, seated mood, costume, accessories, flowers, ruins and blue-pink twilight identity. Keep the person visible and recognizable; reduce local contrast and background detail by about 20%, not more.
Input images: Image 1 is the edit target and identity/composition reference.
Composition/framing: exact wide 16:9; character remains in the right third; left 58% and center are smooth low-detail sky; reduce meteors, petals, vines and masonry texture; lower center remains calm.
Lighting/mood: muted blue-lavender twilight, soft atmospheric depth, readable and calm without turning the character into a silhouette.
Constraints: remove date, time, widgets, text, UI, logos, borders and watermarks. Preserve identity, clothing, and the segmented circular light orbit at about 20–25% lower brightness and local contrast than the home variants. No new characters. No fake interface. No text.
```

Expected: one UI-free task PNG with character contrast only moderately reduced.

- [ ] **Step 5: Inspect and validate all three images**

Use `view_image` for each output and verify:

```text
Identity: same silver-haired, pink-eyed seated character and clothing language.
Cleanliness: no date, time, text, widget, logo, border or watermark; the decorative segmented circular light orbit remains visible.
Layout: character in right third; left safe area and lower-center composer area remain usable.
Consistency: all three belong to the same ruins-at-twilight world.
Scene distinction: light is luminous; dark is blue-violet; task is only about 20% quieter.
```

Also verify every file is a non-empty PNG, within the repository's 16 MB image limit, no side exceeds 16384 px, and total pixels do not exceed 50 MP.

- [ ] **Step 6: Present candidates and stop at the selection gate**

Render all three images inline with labels `浅色首页`, `深色首页`, and `任务页`. Report their absolute paths. Ask the user to accept individual images or request targeted regeneration. Do not copy files into the repository or modify the active theme.
