# WebView2 Glass Host Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or executing-plans) to implement this plan task-by-task.

**Goal:** Replace the Edge app window with a borderless WebView2 desktop host that fills the viewport with the existing translucent Dashboard UI.

**Architecture:** A .NET WinForms host is the user-facing executable. A separate Node SEA service executable owns the loopback Dashboard server and emits its URL on stdout. The host starts the service, embeds the URL in WebView2, routes safe window-control messages, and terminates the service on close.

**Tech Stack:** .NET 9 WinForms, Microsoft.Web.WebView2, Node 22 SEA, PowerShell, existing HTML/CSS/JavaScript Dashboard.

---

## File map

- Create windows/host/CodexDashboardHost.csproj, Program.cs, DashboardHostForm.cs, and NativeMethods.cs.
- Create windows/dashboard/service-launcher.cjs.
- Modify windows/dashboard/index.html, windows/scripts/build-dashboard-exe.ps1, windows/tests/dashboard-ui.test.mjs, windows/tests/dashboard-exe.test.mjs, and windows/tests/run-tests.ps1.
- Create windows/tests/dashboard-host.test.mjs.
- Regenerate release/Codex Dashboard/ and release/Codex-Dashboard-windows-x64.zip.

### Task 1: Add the failing UI contract

**Files:** Modify windows/tests/dashboard-ui.test.mjs.

- [ ] Step 1: Replace the fixed-height assertion with:

~~~js
assert.match(source, /html, body\s*\{[^}]*height:\s*100%/s);
assert.match(source, /\.preview-shell\s*\{[^}]*height:\s*100%/s);
assert.match(source, /\.window\s*\{[^}]*height:\s*100%/s);
assert.doesNotMatch(source, /height:\s*min\(720px,\s*calc\(100vh\s*-\s*16px\)\)/);
assert.match(source, /window\.chrome\?\.webview\?\.postMessage/);
~~~

- [ ] Step 2: Run (Get-Command node.exe).Source windows/tests/dashboard-ui.test.mjs and confirm it fails because the current page still has the min(720px, ...) rule and no host bridge.

### Task 2: Add the server-only SEA entry point

**Files:** Create windows/dashboard/service-launcher.cjs.

- [ ] Step 1: Load the embedded server-bundle.cjs, extract embedded index.html to a unique temp directory, call listenDashboardServer with port 0/staticRoot/skillRoot, and print exactly one JSON URL line.
- [ ] Step 2: Handle SIGINT and SIGTERM by closing the server and deleting only its temp directory.
- [ ] Step 3: Add a static contract assertion that the launcher contains listenDashboardServer, url, and SIGTERM, but no findEdge, msedge.exe, or --app=.

### Task 3: Implement the native WebView2 host

**Files:** Create windows/host/CodexDashboardHost.csproj, Program.cs, DashboardHostForm.cs, NativeMethods.cs.

- [ ] Step 1: Target net9.0-windows, enable WinForms, reference Microsoft.Web.WebView2, and configure Release win-x64 publishing.
- [ ] Step 2: In Program.Main, enable visual styles and show an actionable WebView2 Runtime message box on startup/runtime failure. Never launch Edge or a fallback URL.
- [ ] Step 3: In DashboardHostForm, use a borderless rounded resizable window (initial 1280x780, minimum 920x600), locate Codex Dashboard Server.exe beside the host, redirect stdout/stderr, parse one loopback URL JSON line, and create a unique %TEMP%\\codex-dashboard-webview2-* profile.
- [ ] Step 4: Create CoreWebView2 with that profile, set the controller background transparent, disable external navigation, and navigate only to the parsed loopback URL.
- [ ] Step 5: Accept only JSON message types window.drag, window.minimize, and window.close; ignore all others. Use ReleaseCapture/HTCAPTION for dragging and stop the service child during disposal.
- [ ] Step 6: Implement the eight resize hit-test values for an 8px border in NativeMethods.
- [ ] Step 7: Run dotnet build windows/host/CodexDashboardHost.csproj -c Release -r win-x64; expected exit 0 after Task 5 restores the SDK.

### Task 4: Make the page fill the transparent host

**Files:** Modify windows/dashboard/index.html.

- [ ] Step 1: Set height: 100%, min-height: 0, and box-sizing: border-box on html, body, .preview-shell, .window, .body, .accounts, and .usage; keep scrolling inside model-list/chart only.
- [ ] Step 2: Keep the document transparent and retain semitransparent glass gradients, blur, saturation, edge masks, and inner highlights; remove any opaque black document fallback.
- [ ] Step 3: Add this bridge, which must remain a no-op in the browser preview:

~~~js
function postHostMessage(type) {
  if (window.chrome?.webview?.postMessage) window.chrome.webview.postMessage({ type });
}
document.querySelector('[aria-label="minimize"]')?.addEventListener('click', () => postHostMessage('window.minimize'));
document.querySelector('[aria-label="close"]')?.addEventListener('click', () => postHostMessage('window.close'));
~~~

- [ ] Step 4: Re-run the focused UI test and confirm PASS.

### Task 5: Build and stage both executables

**Files:** Modify windows/scripts/build-dashboard-exe.ps1 and windows/tests/dashboard-exe.test.mjs.

- [ ] Step 1: Build a Node SEA from service-launcher.cjs, embedding index.html and server-bundle.cjs, and name the output Codex Dashboard Server.exe.
- [ ] Step 2: Resolve .tools/dotnet/dotnet.exe; if absent, download a pinned .NET 9 SDK with dotnet-install.ps1 into .tools/dotnet, then restore/publish the host. Do not ship the SDK.
- [ ] Step 3: Stage Codex Dashboard.exe, Codex Dashboard Server.exe, dashboard/, scripts/, assets/, presets/, and an updated README stating that WebView2 Runtime is required and Edge browser is not opened. Recreate the ZIP.
- [ ] Step 4: Extend the packaging contract to require service-launcher.cjs, Microsoft.Web.WebView2, the host project, and no Edge launch tokens.

### Task 6: Add host tests and run regression suite

**Files:** Create windows/tests/dashboard-host.test.mjs; modify windows/tests/run-tests.ps1.

- [ ] Step 1: Assert loopback-only URL validation, CoreWebView2Environment.CreateAsync, transparent controller background, unique profile creation, all three message types, service shutdown, and no msedge.exe/--app=.
- [ ] Step 2: Add the test to run-tests.ps1 and run powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows/tests/run-tests.ps1. Expected: every existing test and the new host test print PASS and exit 0.

### Task 7: Smoke test and commit

**Files:** Generated release/Codex Dashboard/ and release/Codex-Dashboard-windows-x64.zip.

- [ ] Step 1: Run powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows/scripts/build-dashboard-exe.ps1; expect both executables and the ZIP.
- [ ] Step 2: Launch the packaged host and confirm no msedge.exe --app= process, no URL/title bar, HTTP 200 from the loopback URL, and no black strip while resizing.
- [ ] Step 3: Close the window and confirm the service exits and the temporary WebView2 profile is removed.
- [ ] Step 4: Commit only implementation files:

~~~powershell
git add windows/host windows/dashboard windows/tests windows/scripts/build-dashboard-exe.ps1
git commit -m "feat: host dashboard in borderless WebView2 window"
~~~
