import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const previewPath = path.join(root, "preview", "liquid-glass.html");
const source = await fs.readFile(previewPath, "utf8");

for (const token of [
  "--glass-fill",
  "--glass-blur-control",
  "--glass-edge-strong",
  "--glass-text",
  ".liquid-glass--control",
  ".liquid-glass--panel",
  ".liquid-glass--strong",
  ".codex-floating-widget[data-theme=\"dark\"]",
  ".codex-floating-widget[data-theme=\"light\"]",
  "-webkit-backdrop-filter",
  "mask-composite",
  "pointer-events: none",
  "@supports not",
  "prefers-reduced-motion",
  "balance-card",
  "usage-chart",
  "theme-menu",
  ".widget-positioning-root { position: relative; overflow: visible; }",
  ".floating-layer { position: absolute; inset: 0; z-index: 20; overflow: visible",
  "data-state=\"collapsed\"",
  "data-state=\"expanded\"",
]) {
  assert.ok(source.includes(token), `Liquid Glass preview is missing: ${token}`);
}

assert.doesNotMatch(source, /background\s*:\s*(?:#111|rgba\(0,\s*0,\s*0,\s*0\.8\d*\)|rgba\(10,\s*10,\s*14,\s*0\.9\d*\))/i);
assert.doesNotMatch(source, /transition\s*:\s*all\b/i);
assert.doesNotMatch(source, /blur\(50px\)/i);
assert.doesNotMatch(source, /border\s*:\s*\d+px\s+solid\s+(?:#fff|white)\b/i);

console.log("PASS: Liquid Glass preview contract is present and avoids opaque fallback styling.");
