import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hostRoot = path.join(root, "host");
const host = await Promise.all(["Program.cs", "DashboardHostForm.cs", "NativeMethods.cs"].map(name => fs.readFile(path.join(hostRoot, name), "utf8")));
const hostSource = host.join("\n");
const project = await fs.readFile(path.join(hostRoot, "CodexDashboardHost.csproj"), "utf8");
const service = await fs.readFile(path.join(root, "dashboard", "service-launcher.cjs"), "utf8");
const build = await fs.readFile(path.join(root, "scripts", "build-dashboard-exe.ps1"), "utf8");

for (const token of [
  "CoreWebView2Environment.CreateAsync",
  "DefaultBackgroundColor = Color.Transparent",
  "CoreWebView2WebMessageReceivedEventArgs",
  "window.drag",
  "window.minimize",
  "window.close",
  "IPAddress.IsLoopback",
  "codex-dashboard-webview2-",
  "Codex Dashboard Server.exe",
  "Kill(entireProcessTree: true)",
]) assert.ok(hostSource.includes(token), `WebView2 host contract is missing: ${token}`);

for (const token of ["Microsoft.Web.WebView2", "net9.0-windows", "WinExe", "win-x64"]) {
  assert.ok(project.includes(token), `WebView2 project contract is missing: ${token}`);
}
for (const token of ["listenDashboardServer", "SIGTERM", "server-bundle.cjs", "index.html", "127.0.0.1"]) {
  assert.ok(service.includes(token), `Dashboard service contract is missing: ${token}`);
}
assert.doesNotMatch(service, /msedge\.exe|--app=/);
for (const token of ["service-launcher.cjs", "Codex Dashboard Server.exe", "CodexDashboardHost.csproj", "$dotnetPath publish"]) {
  assert.ok(build.includes(token), `Dashboard host build contract is missing: ${token}`);
}
assert.doesNotMatch(build, /findEdge|--app=\$\{url\}/);

console.log("PASS: WebView2 host, server-only launcher, and no-Edge packaging contracts are present.");
