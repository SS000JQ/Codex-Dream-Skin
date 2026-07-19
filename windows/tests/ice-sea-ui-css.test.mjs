import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const stylesheetPath = path.resolve(testDirectory, '../assets/dream-skin.css');
const stylesheet = await readFile(stylesheetPath, 'utf8');

test('defines Ice Sea light foreground tokens', () => {
  assert.match(stylesheet, /--dream-light-text: #10283a/);
  assert.match(stylesheet, /--dream-light-text-muted: #476273/);
});

test('uses the light foreground palette in adaptive light scenes', () => {
  assert.match(
    stylesheet,
    /:root\.codex-dream-skin\.dream-theme-light:is\([\s\S]*?\.dream-art-has-task-ambient\.dream-scene-task[\s\S]*?\)\s*\{[\s\S]*?--dream-text: var\(--dream-light-text\);[\s\S]*?--dream-text-muted: var\(--dream-light-text-muted\);[\s\S]*?--dream-accent-ink: #062d35;/,
  );
  assert.match(
    stylesheet,
    /:root\.codex-dream-skin\.dream-theme-light:is\([\s\S]*?\.dream-art-has-task-ambient\.dream-scene-task[\s\S]*?\)\s*\{[\s\S]*?--dream-text: var\(--dream-light-text\);/,
  );
  assert.match(
    stylesheet,
    /html\.codex-dream-skin\.dream-theme-light:is\([\s\S]*?\.dream-art-has-home-light\.dream-scene-home-light[\s\S]*?\)\s*:is\(\[class\*="text-token"\], article, \[data-message-author-role\], button, a\)\s*\{[\s\S]*?color: inherit;/,
  );
});

test('reserves the stronger adaptive task surface for the next repair', () => {
  assert.match(stylesheet, /--dream-task-surface-strength: 96%/);
  assert.match(
    stylesheet,
    /:root\.codex-dream-skin\.dream-art-has-task-ambient\.dream-scene-task\s*\{[\s\S]*?--dream-scene-surface-strength: var\(--dream-task-surface-strength\);/,
  );
});

test('removes the old composer splice geometry in the next repair', () => {
  assert.match(stylesheet, /\.dream-home-utility \{\n  margin-inline: 0 !important;/);
  assert.doesNotMatch(
    stylesheet,
    /\.dream-home:has\(\.dream-home-utility\) \.composer-surface-chrome\s*\{[\s\S]*?border-radius: 0 0/,
  );
});
