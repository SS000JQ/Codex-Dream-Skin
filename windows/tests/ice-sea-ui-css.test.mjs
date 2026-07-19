import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const stylesheetPath = path.resolve(testDirectory, '../assets/dream-skin.css');
const stylesheet = await readFile(stylesheetPath, 'utf8');

function ruleBody(selector) {
  const match = stylesheet.match(new RegExp(selector.source + '\\s*\\{([^}]*)\\}'));
  assert.ok(match, 'expected stylesheet rule matching ' + selector);
  return match[1].replace(/\r/g, '').trim().split('\n').map((line) => line.trim()).join('\n');
}

const adaptiveHomeScene = 'html\\.codex-dream-skin:is\\(\\s*\\.dream-art-has-home-light\\.dream-scene-home-light,\\s*\\.dream-art-has-home-dark\\.dream-scene-home-dark\\s*\\)';

test('defines Ice Sea light foreground tokens', () => {
  const rootTheme = ruleBody(/:root\.codex-dream-skin/);
  assert.match(rootTheme, /--dream-light-text: #10283a;/);
  assert.match(rootTheme, /--dream-light-text-muted: #476273;/);
});

test('uses the light foreground palette in adaptive light scenes', () => {
  const adaptiveLightScene = ruleBody(
    /:root\.codex-dream-skin\.dream-theme-light:is\(\s*\.dream-art-has-home-light\.dream-scene-home-light,\s*\.dream-art-has-task-ambient\.dream-scene-task\s*\)/,
  );
  assert.match(adaptiveLightScene, /--dream-text: var\(--dream-light-text\);/);
  assert.match(adaptiveLightScene, /--dream-text-muted: var\(--dream-light-text-muted\);/);
  assert.match(adaptiveLightScene, /--dream-accent-ink: #062d35;/);

  const inheritedLightText = ruleBody(
    /html\.codex-dream-skin\.dream-theme-light:is\(\s*\.dream-art-has-home-light\.dream-scene-home-light,\s*\.dream-art-has-task-ambient\.dream-scene-task\s*\) :is\(\[class\*="text-token"\], article, \[data-message-author-role\], button, a\)/,
  );
  assert.match(inheritedLightText, /color: inherit;/);
});

test('reserves the stronger adaptive task surface for the next repair', () => {
  const rootTheme = ruleBody(/:root\.codex-dream-skin/);
  assert.match(rootTheme, /--dream-task-surface-strength: 96%;/);

  const adaptiveTaskScene = ruleBody(
    /:root\.codex-dream-skin\.dream-art-has-task-ambient\.dream-scene-task/,
  );
  assert.match(
    adaptiveTaskScene,
    /--dream-scene-surface-strength: var\(--dream-task-surface-strength\);/,
  );
});

test('removes the old composer splice geometry in the next repair', () => {
  const homeUtility = ruleBody(new RegExp(adaptiveHomeScene + '\\s+\\.dream-home-utility'));
  assert.equal(
    homeUtility,
    [
      'margin-inline: 0 !important;',
      'border: 0 !important;',
      'border-radius: 14px !important;',
      'background: color-mix(in oklab, var(--dream-immersive-composer) 88%, transparent) !important;',
      'box-shadow: none !important;',
    ].join('\n'),
  );

  const homeComposer = ruleBody(
    new RegExp(
      adaptiveHomeScene + '\\s+\\.dream-home:has\\(\\.dream-home-utility\\) \\.composer-surface-chrome',
    ),
  );
  assert.equal(
    homeComposer,
    [
      'border-radius: 18px !important;',
      'box-shadow: 0 10px 30px color-mix(in oklab, var(--dream-canvas) 20%, transparent),',
      'inset 0 0 0 1px var(--dream-immersive-line) !important;',
    ].join('\n'),
  );
  assert.doesNotMatch(stylesheet, /html\.codex-dream-skin \.dream-home-utility\s*\{/);
  assert.doesNotMatch(
    stylesheet,
    /html\.codex-dream-skin \.dream-home:has\(\.dream-home-utility\) \.composer-surface-chrome\s*\{/,
  );
  assert.doesNotMatch(stylesheet, /border-radius: 0 0 18px 18px/);
  assert.doesNotMatch(stylesheet, /inset [+-]1px 0 var\(--dream-immersive-line\)/);
});
