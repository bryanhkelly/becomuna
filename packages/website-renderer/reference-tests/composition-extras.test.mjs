import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const ROOT = fileURLToPath(new URL('../bundle/', import.meta.url));

function compositionHasComponent(compositionId, component) {
  const path = join(ROOT, 'compositions', compositionId + '.json');
  const raw = readFileSync(path, 'utf8');
  return raw.includes(`"component": "${component}"`);
}

test('authoritative compositions retain declared layout extras', () => {
  assert.ok(compositionHasComponent('search-unified', 'filter-chips'));
  assert.ok(compositionHasComponent('schedule-calendar', 'filter-chips'));
  assert.ok(compositionHasComponent('comparison-matrix', 'page-intro'));
  assert.ok(compositionHasComponent('multimedia-player', 'media-band'));
  assert.ok(compositionHasComponent('editorial-multimedia', 'media-band'));
  assert.ok(compositionHasComponent('campaign-impact', 'fact-row'));
});
