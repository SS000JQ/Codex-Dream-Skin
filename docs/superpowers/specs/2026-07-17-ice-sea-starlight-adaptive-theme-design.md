# Ice Sea Starlight Adaptive Theme Design

## Summary

Add a Windows theme named `冰海星辉` (`ice-sea-starlight`) that uses separate artwork for the light home route, dark home route, and low-distraction task routes. The renderer selects artwork automatically from the current Codex appearance and route while preserving compatibility with existing single-background themes.

The first delivery is a reviewable theme package and implementation preview. It must not install into the user's active Codex environment until the user approves the verified package.

## Goals

- Present a bright ice-crystal background on the light home route.
- Present a midnight aurora background on the dark home route.
- Present a restrained mist-blue background on all task routes.
- Keep native Codex controls interactive and readable.
- Preserve existing themes and the current restore workflow.
- Fail closed when a theme manifest or artwork path is invalid.

## Non-goals

- Replacing Codex text, icons, project data, tasks, pets, plugins, or authentication state.
- Adding stickers, signatures, custom composer placeholders, or extra interactive controls.
- Modifying WindowsApps, `app.asar`, the official executable, API keys, or model-provider settings.
- Installing the theme before visual and automated verification is approved.

## Selected Artwork

The theme package contains three 16:9 PNG files derived from the user-supplied illustration:

- `home-light.png`: bright ice-glass artwork for the light home route.
- `home-dark.png`: dark cyber-aurora artwork for the dark home route.
- `task-ambient.png`: low-saturation mist-blue artwork for task routes.

The character remains on the right. The left half is the native-content safe area, and the lower center stays calm for the composer. The images contain no UI, readable text, logo, or watermark.

## Theme Manifest

The theme uses the following logical schema:

```json
{
  "id": "ice-sea-starlight",
  "name": "冰海星辉",
  "appearance": "auto",
  "art": {
    "background": "task-ambient.png",
    "homeLight": "home-light.png",
    "homeDark": "home-dark.png",
    "taskAmbient": "task-ambient.png",
    "focusX": 0.76,
    "focusY": 0.44,
    "safeArea": "left",
    "taskMode": "ambient"
  },
  "colors": {
    "accent": "#20CFC3",
    "secondary": "#49AEE8",
    "darkSurface": "#071A35",
    "lightSurface": "#EAF8FA",
    "highlight": "#9EF27A",
    "spark": "#F06EB8"
  }
}
```

`art.background` remains mandatory as the compatibility fallback. The three adaptive paths are optional. Existing manifests that only provide `background` retain their current behavior.

## Runtime Architecture

### Theme loading

The Windows theme loader validates the manifest before activating it. Artwork paths must be relative, remain inside the selected theme directory after resolution, exist, and use a supported raster format. A validation failure leaves the currently active theme unchanged and reports the error through the existing tray workflow.

The injector reads the selected manifest and required image assets once. It creates renderer-safe asset URLs and supplies them with the existing CSS and injection payload.

### Scene detection

The renderer derives two independent states:

1. `route`: `home` when the verified Codex home marker is present; otherwise `task`.
2. `appearance`: `light` or `dark` from the current Codex/root appearance state.

The selected artwork is:

| Route | Appearance | Artwork |
| --- | --- | --- |
| Home | Light | `homeLight`, then `background` |
| Home | Dark | `homeDark`, then `background` |
| Task | Light or dark | `taskAmbient`, then `background` |
| Unknown | Any | `taskAmbient`, then `background` |

### Renderer updates

The renderer creates its style and decorative root once. Mutation and appearance observers schedule an idempotent `ensure()` pass after navigation, reload, or appearance changes. The pass updates scene classes and CSS custom properties only; it does not duplicate DOM nodes or reload unchanged assets.

Decorative layers remain `pointer-events: none`. Native sidebar, home suggestions, project selector, task content, and composer stay above the decorative background.

## Visual Treatment

### Light home

Use `home-light.png` at the configured focal point. Apply pale aqua glass surfaces with restrained borders so the left-side title, suggestion cards, and composer remain readable without hiding the artwork.

### Dark home

Use `home-dark.png` with midnight-blue translucent surfaces and cyan/emerald borders. Preserve shadow detail instead of applying a uniform black wash.

### Task routes

Use `task-ambient.png` with a stronger content surface than either home state. The background is atmospheric rather than dominant. Light and dark task appearances may use different surface colors, but both use the same low-distraction artwork.

## Error Handling and Recovery

- Reject malformed JSON, unsupported formats, absolute paths, traversal paths, and assets outside the theme directory.
- If an optional adaptive asset is absent, use `art.background` for that scene.
- If renderer route detection becomes incompatible after a Codex update, treat the route as `task` and use the ambient/fallback background.
- If injection cannot verify the expected native shell markers, do not add the skin.
- Restore removes injected classes, custom properties, observers, object URLs, and decorative DOM, then closes the recorded CDP session under the existing identity checks.
- No failure path writes user task data or modifies the official application package.

## Testing and Acceptance

### Automated tests

- Manifest validation accepts the adaptive manifest and existing single-background manifests.
- Validation rejects traversal, absolute, missing mandatory fallback, unsupported, and out-of-directory artwork paths.
- Scene selection maps all home/task and light/dark combinations correctly.
- Missing optional artwork falls back to `background`.
- Repeated scene transitions reuse existing DOM and asset URLs.
- Cleanup removes scene state and remains idempotent.
- Existing Windows install, start, verify, restore, UTF-8, and payload regression tests continue to pass.

### Visual verification

- Inspect light home, dark home, light task, and dark task states.
- Navigate repeatedly between home and tasks and change appearance while running.
- Check 16:9, 16:10, and narrow windows for face preservation and composer clearance.
- Verify sidebar, suggestion cards, project selector, task content, and composer interaction.
- Verify no visible duplicate layer, stale background, or scene-switch flash.
- Run Restore and confirm the official appearance returns.

## Delivery Sequence

1. Add failing tests for manifest validation and scene selection.
2. Add the theme package and minimal compatible manifest/schema support.
3. Add renderer scene selection and appearance observation.
4. Add scene-specific CSS surfaces.
5. Run automated Windows tests and syntax checks.
6. Build a reviewable local package and capture the four required visual states.
7. Ask the user to approve the verified package before any installation into the active Codex environment.
