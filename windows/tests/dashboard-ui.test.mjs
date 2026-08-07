import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = await fs.readFile(path.join(root, "dashboard", "index.html"), "utf8");

// Keep the dashboard visually translucent: opaque child panels make the
// backdrop and theme glows disappear even when the parent uses blur.
assert.match(source, /\.window\s*\{[^}]*backdrop-filter:\s*blur\(var\(--glass-blur-panel\)\)/s);
assert.match(source, /\.accounts, \.usage\s*\{[^}]*backdrop-filter:\s*blur\(var\(--glass-blur-control\)\)/s);
assert.match(source, /\.model-row\s*\{[^}]*background:\s*var\(--glass-fill(?:-card)?\)/s);
assert.doesNotMatch(source, /rgba\(29,38,55,\.95\)|rgba\(15,20,30,\.88\)|rgba\(24,28,39,\.98\)/);

// Dashboard surfaces share a named Liquid Glass system instead of scattered
// opaque fills, while preserving the horizontal account/chart layout.
for (const token of [
  "--glass-fill",
  "--glass-blur-panel",
  "--glass-edge-strong",
  ".liquid-glass",
  ".liquid-glass--control",
  ".liquid-glass--panel",
  ".liquid-glass--strong",
  ".window::before",
  "mask-composite",
  "-webkit-mask-composite",
  "@supports not",
  "prefers-reduced-motion",
]) {
  assert.ok(source.includes(token), `Dashboard Liquid Glass contract is missing: ${token}`);
}
for (const token of [
  "--glass-fill-window",
  "--glass-fill-panel",
  "--glass-fill-card",
  "--glass-text-strong",
  ".usage-summary",
  ".summary-value",
  "renderUsageSummary",
]) {
  assert.ok(source.includes(token), "Smoked-glass dashboard contract is missing: " + token);
}
assert.match(source, /\.window\s*\{[^}]*background:\s*var\(--glass-fill-window\)/s);
assert.match(source, /\.usage-summary\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s);
assert.match(source, /\.value\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
assert.match(source, /html, body\s*\{[^}]*margin:\s*0[^}]*background:\s*transparent/s);
assert.match(source, /rawBalance\s*==\s*null\s*\|\|\s*rawBalance\s*===\s*''/);
assert.match(source, /ccTooltip\.querySelector\('\.cc-t-total'\)\.hidden\s*=\s*bars/);
assert.match(source, /\.cc-tooltip div\[hidden\]\s*\{\s*display:\s*none/);
assert.match(source, /\.accounts\s*\{[^}]*display:\s*grid[^}]*grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)\s+auto/s);
assert.match(source, /\.model-section\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/s);
assert.match(source, /\.model-list\s*\{[^}]*flex:\s*1[^}]*max-height:\s*none/s);
assert.match(source, /\.accounts, \.usage\s*\{[^}]*min-width:\s*0/s);
assert.doesNotMatch(source, /background:\s*(?:#000|#000000|rgba\(0,\s*0,\s*0,\s*\.9\d*\))/i);
assert.match(source, /\.body\s*\{[^}]*grid-template-columns:\s*minmax\(320px,\s*\.84fr\)\s+minmax\(0,\s*1\.16fr\)/s);
assert.match(source, /html, body\s*\{[^}]*height:\s*100%/s);
assert.match(source, /\.preview-shell\s*\{[^}]*height:\s*100%/s);
assert.match(source, /\.window\s*\{[^}]*height:\s*100%/s);
assert.doesNotMatch(source, /height:\s*min\(720px,\s*calc\(100vh\s*-\s*16px\)\)/);
assert.match(source, /window\.chrome\?\.webview\?\.postMessage/);
assert.match(source, /\.plot\s*\{[^}]*height:\s*350px/s);
assert.doesNotMatch(source, /\.plot\s*>\s*:not\(\.cc-tooltip\)\s*\{[^}]*position:\s*relative/s);
assert.match(source, /\.balance-card\.back\s*\{[^}]*transform:\s*rotate\(-6deg\)/s);
assert.match(source, /\.balance-card\.front\s*\{[^}]*transform:\s*rotate\(5deg\)/s);
assert.match(source, /\.stack\s*\{[^}]*min-height:\s*250px[^}]*perspective:/s);
assert.match(source, /\.balance-card\s*\{[^}]*cursor:\s*pointer[^}]*transition:[^}]*transform/s);
assert.match(source, /\.card-name\s*\{[^}]*font-size:\s*18px/s);
assert.match(source, /\.value\s*\{[^}]*font-size:\s*36px/s);
assert.match(source, /const setBalanceCardFront = account =>/);
assert.match(source, /card\.addEventListener\('click', \(\) => setBalanceCardFront\(card\.dataset\.account\)\)/);
assert.match(source, /event\.key !== 'Enter' && event\.key !== ' '/);
assert.match(source, /card\.setAttribute\('aria-pressed', String\(isFront\)\)/);
assert.doesNotMatch(source, /background:\s*(?:#111|rgba\(0,0,0,\.8\d*\)|rgba\(10,10,14,\.9\d*\))/i);
assert.doesNotMatch(source, /transition:\s*all\b/i);
assert.doesNotMatch(source, /blur\(50px\)/i);

// The chart must retain the CC-Switch-inspired trend layers and dual ranges.
for (const token of ["area-layer", "line-layer", "bar-layer", "right-axis", "预估费用", "创建缓存", "data-range=\"7d\""]) {
  assert.ok(source.includes(token), `Dashboard chart contract is missing: ${token}`);
}
assert.match(source, /if \(!days\.length\) \{[\s\S]*?axis\.replaceChildren\(\);/);

console.log("PASS: Dashboard preserves translucent layers and trend chart structure.");
