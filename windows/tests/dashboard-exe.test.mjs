import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const launcher = await fs.readFile(path.join(root, "dashboard", "service-launcher.cjs"), "utf8");
const build = await fs.readFile(path.join(root, "scripts", "build-dashboard-exe.ps1"), "utf8");

for (const token of ["node:sea", "getAsset", "server-bundle.cjs", "listenDashboardServer", "SIGTERM"]) {
  assert.ok(launcher.includes(token), `Dashboard service launcher contract is missing: ${token}`);
}
assert.doesNotMatch(launcher, /findEdge|msedge\.exe|--app=/);
for (const token of ["--experimental-sea-config", "postject", "server-bundle.cjs", "theme-windows.ps1", "Compress-Archive", "Codex Dashboard.exe"]) {
  assert.ok(build.includes(token), `Dashboard build contract is missing: ${token}`);
}
assert.match(build, /OutputDirectory must remain inside the repository release directory/);
assert.match(build, /assets\s*=\s*\[ordered\]@\{/);

console.log("PASS: Dashboard standalone executable packaging contract is present.");
