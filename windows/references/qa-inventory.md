# QA inventory

## User-visible claims

1. The home screen paints one UI-free wallpaper continuously across sidebar and main content, with a live native heading, the real project utility/composer surface, and any suggestion cards rendered by the current Codex host.
2. Sidebar, main area, header, and composer use coordinated readability layers; home remains expressive while normal task routes use a stronger quiet veil.
3. All real Codex controls remain interactive; the skin is not a screenshot overlay.
4. The skin survives route changes and renderer reloads while the injector daemon runs.
5. The official Store package and `app.asar` remain unchanged.
6. Restore removes the injected DOM/CSS and install/restore can be repeated.
7. Restore closes the saved CDP listener before reopening Codex normally.

## Functional checks

- Home feature card: click one card and confirm the real composer is populated or the normal action occurs.
- Project selector: click the real project chip under the "选择项目" label and confirm the native project menu opens.
- Sidebar: open a real task, then return to New Task.
- Composer: type text, verify caret/readability, then clear it without sending.
- Reload: use CDP `Page.reload`, wait, and confirm the injection marker returns.
- Pet overlay: open a desktop pet and confirm its auxiliary window stays transparent with no skin background or decoration layer behind it.
- Restore/reapply cycle: remove live skin, verify marker absent, apply again, verify marker present.
- Update resilience: resolve the current `OpenAI.Codex` Appx location dynamically for launch. A versioned path saved for cleanup must be revalidated against the registered package full/family identity before any process is stopped.
- Restart consent: an existing normal Codex window is never force-closed without explicit CLI authorization or shortcut confirmation.
- Config safety: Chinese project names, LF/CRLF choice, quoted target keys, table-header comments, and unrelated TOML sections survive install/selective restore; ambiguous target shapes fail unchanged, exact recovery keeps a copy of the replaced current file, and install refuses both registered and state-recorded old Codex processes.
- Theme safety: empty/over-16 MB images, over-16384px/50MP dimensions, path escapes, symlinks/junctions, malformed JSON, and unsupported formats are rejected before payload construction.
- Tray lifecycle: pause/resume reflects the clicked state, bundled Arina Hashimoto theme is present on first install, and complete restore terminates any separately launched tray before it can reapply the skin.
- Theme-switcher layout: at a wide width, confirm the capsule sits beside the Help region and shows the sparkle icon, current theme name, and chevron. At a narrow width, confirm it compacts to the sparkle icon without overlapping menus or window controls.
- Theme catalog: open the capsule with the mouse and confirm the popover stays within the viewport, scrolls internally, and uses a two-column grid. Valid cards show previews and can be clicked; a deliberately damaged managed theme remains visible as a disabled card marked “不可用”.
- Appearance previews: in both light and dark Codex appearances, reopen the catalog and confirm adaptive themes use the matching light/dark homepage thumbnail while a single-image theme uses its safe fallback preview.
- Mouse-only switching: hover cards without changing the active theme, then rapidly click cards and confirm only one request is accepted until it finishes. Clicking outside closes the menu; Codex keyboard input and shortcuts remain untouched, with no switcher `keydown` listener.
- Managed-theme pass: switch without restarting through `桥本有菜`, `冰海星辉`, `暮光花迹`, and `晴风花语`, then repeat for any additional managed theme. Confirm the selected card updates promptly and the menu closes after the success delay.
- Switcher cleanup: pause Dream Skin and confirm the capsule and menu are unavailable or removed. Resume and confirm one instance returns. Run live remove/restore and confirm the capsule, popover, document mouse handler, Runtime binding, timers, and renderer callbacks no longer remain.

## Visual checks

- Exercise all four appearance/route states: light home, dark home, light task, and dark task. Confirm each state selects the intended artwork and keeps native content readable.
- Cycle Home -> Task -> Home repeatedly while also cycling light -> dark -> auto appearance; confirm scene artwork and surface strength follow every transition without stale classes or flashes of the previous scene.
- Repeat the four-state pass at 16:9, 16:10, and a narrow responsive width. Confirm focus/cropping remains intentional, no horizontal scrolling appears, and native controls are not covered.
- In every state, exercise the project selector, suggestion cards, sidebar routes, composer, menus, dialogs, and scrolling to confirm the scene treatment never intercepts pointer or keyboard interaction.
- Finish with Restore and confirm all artwork, scene classes, and injected styling disappear; reopen Codex normally and confirm native appearance and interactions remain intact.

- 1280x820 initial home: the declared focus stays in frame, the text-safe side remains readable, the real project utility row and composer form one coherent surface, and no horizontal scrolling appears.
- Narrower window: accept Codex's native responsive card reduction or omission; no essential control is covered and wallpaper cropping preserves the focus/safe-area contract.
- Theme switcher at 1280px and narrow widths: confirm the wide capsule and compact icon-only state respectively, then open the two-column popover and verify it never covers the window controls, native Help menu, composer, or scrollbar.
- Normal task: the wallpaper is visibly quieter than home, messages keep high contrast, and composer does not overlap content.
- Inspect the sidebar, header, wallpaper edges, native card labels when present, project utility row, composer controls, scrollbar, dialogs, and menus.
- Reject black/transparent sidebar artifacts, clipped controls, duplicated/disconnected project labels, rasterized native controls, fake UI inside the wallpaper, weak contrast, or decorations intercepting clicks.

## Exploratory checks

- Start when the debug port is occupied: fail with a clear message or use a caller-selected port.
- Start after Codex updates: package discovery and injection still work without patching installed files.
- Tamper `state.json` with a reused PID: if the PID is still live but its identity differs, confirm cleanup fails closed and preserves `state.json`; if the PID is gone, confirm the stale record is replaced only after confirming no process is running, without stopping an unrelated process.
- Serve a fake `app://` CDP target or remote/mismatched WebSocket URL and confirm both launcher and injector reject it. Reuse the port with a new Browser ID and confirm the existing watcher exits without reconnecting.
- Force verification failure and confirm the injector, state file, and newly launched debug session are rolled back.
- Start two operations concurrently and confirm the second fails clearly without changing config, state, or processes.
- Close Codex without restore and confirm the Browser identity anchor closes and the watcher exits without reconnecting or rapidly growing logs.

## Automated checks

- `tests/run-tests.ps1`: strict UTF-8/no-BOM writes, UTF-16 rejection, LF/CRLF preservation, concurrent-write detection, exact backup/recovery, `[desktop]`-scoped restore, ambiguous TOML rejection, non-ASCII paths, Appx/state identity, argument quoting, theme seeding/import/save/switch/pause, byte/dimension limits, junction rejection, payload construction, Browser ID, loopback URL rejection, renderer isolation for transparent auxiliary windows, theme-switcher source contracts, cache/helper wiring, and explicit rejection of a switcher `keydown` listener.
- `scripts/verify-dream-skin.ps1`: each verified main renderer reports `themeSwitcherPresent`, `themeSwitcherCompact`, `themeCardCount`, `activeThemeId`, and `themeSwitcherBindingReady`; missing capsule, binding, catalog cards, or active theme fails verification.
- Mocked verifier orchestration covers structured exit `0` and exit `2`, fail-closed malformed/`null`/empty/duplicate exit `0`, nonzero passthrough, exact requested-target selection, and navigation between discovery and the second atomic Codex-shell probe.
- `node --check` for the injector and renderer payload.
- Live Windows signoff remains required for Store process ownership, restart consent, screenshot, and CDP closure.
