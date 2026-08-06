import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = await fs.readFile(path.join(root, "dashboard", "index.html"), "utf8");

// Keep the dashboard visually translucent: opaque child panels make the
// backdrop and theme glows disappear even when the parent uses blur.
assert.match(source, /\.window\s*\{[^}]*backdrop-filter:\s*blur\(36px\)/s);
assert.match(source, /\.accounts, \.usage\s*\{[^}]*backdrop-filter:\s*blur\(24px\)/s);
assert.match(source, /\.model-row\s*\{[^}]*rgba\(54,81,116,\.42\)[^}]*rgba\(25,38,64,\.24\)/s);
assert.doesNotMatch(source, /rgba\(29,38,55,\.95\)|rgba\(15,20,30,\.88\)/);

// The chart must retain the CC-Switch-inspired trend layers and dual ranges.
for (const token of ["area-layer", "line-layer", "bar-layer", "right-axis", "Cost (est.)", "data-range=\"7d\""]) {
  assert.ok(source.includes(token), `Dashboard chart contract is missing: ${token}`);
}

console.log("PASS: Dashboard preserves translucent layers and trend chart structure.");
