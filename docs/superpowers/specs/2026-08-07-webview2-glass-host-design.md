# Codex Dashboard WebView2 Glass Host

## Goal

Replace the current Edge `--app` launcher with a native Windows host that embeds
WebView2. The Dashboard must look and behave like a standalone glass desktop
application: no browser URL bar, no Edge title bar, no opaque black area, and no
dependency on the user's Edge browser windows.

## User-visible behavior

- `Codex Dashboard.exe` opens a borderless, rounded, resizable window at roughly
  1280x780.
- The existing Dashboard UI remains the source of truth for balances, usage
  charts, model rows, themes, and read-only data access.
- The native host exposes a compact glass titlebar with drag, minimize, and close
  actions. Theme switching remains in the Dashboard titlebar.
- The HTML surface fills the entire client area at every window size. There is
  no browser chrome and no black strip below the Dashboard.
- Closing the host stops the local Dashboard server and removes only its own
  temporary runtime files.
- If WebView2 Runtime is unavailable, the executable shows an actionable
  installation message and exits cleanly. It never falls back to Edge.

## Architecture

### Native host

A small .NET WinForms host uses `Microsoft.Web.WebView2`:

1. Create a borderless, rounded, resizable native window.
2. Start the packaged Node SEA dashboard service on an ephemeral loopback port.
3. Create a WebView2 environment with a per-run user-data directory.
4. Set the controller background to transparent and navigate to the local URL.
5. Receive titlebar commands from the page through `window.chrome.webview`.
6. Close the service and remove the per-run profile when the window closes.

The Node dashboard server remains read-only and retains its current API and
theme-switching behavior. The native host replaces only the browser-launch
responsibility.

### Page sizing and glass layers

The page will use a full-height layout contract:

- `html`, `body`, and the root shell use `width: 100%`, `height: 100%`, and
  `overflow: hidden`.
- The preview shell and window use `box-sizing: border-box` and `height: 100%`.
- The existing two-column dashboard remains responsive, but never relies on a
  fixed `720px` height.
- Glass layers use transparent/semitransparent backgrounds, blur and saturation,
  a thin edge highlight, and an inner top highlight. Opaque black fallbacks are
  removed from the normal WebView2 path.

### Packaging

The release directory contains the main host, a packaged dashboard service
payload, the existing assets/presets/scripts, and a ZIP distribution. Build
scripts bootstrap a local .NET SDK only when building; the end-user package does
not include the SDK. WebView2 Runtime is treated as an external prerequisite.

## Message contract

The page sends small JSON messages to the host:

- `{ type: "window.drag" }`
- `{ type: "window.minimize" }`
- `{ type: "window.close" }`

Unknown messages are ignored. The host never accepts file paths, commands, or
configuration writes from page messages.

## Error handling and safety

- Bind the Dashboard server to `127.0.0.1` only.
- Generate a unique per-run WebView2 profile beneath the user temp directory.
- Validate the server URL before navigation; do not navigate to external URLs.
- Surface missing-runtime and server-start errors in a native message box.
- Keep all Codex/auth/CC-Switch reads read-only; the host must not modify their
  configuration files.
- On shutdown, close the server and clean only the validated per-run directory.

## Verification plan

1. Add a failing UI contract test for full-height surfaces and removal of the
   fixed viewport-height rule.
2. Add a failing host contract test for WebView2 setup, transparent background,
   message handling, runtime detection, and no Edge process launch.
3. Build the native host and packaged service.
4. Run the existing Windows regression suite.
5. Launch the packaged exe on Windows and verify:
   - no `msedge.exe --app=...` process is created;
   - the host window has no URL/title bar;
   - the page returns 200 through the loopback service;
   - resizing leaves no black strip and keeps the glass layers visible;
   - closing the window stops the service and cleans its temporary profile.

