import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { documentBrowserState } from '../src/modules/files/document-browser.js';

void test('readiness repeats what the build proved about PDF files', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'becomuna-document-browser-'));
  const report = path.join(folder, 'document-browser.json');
  try {
    assert.equal(documentBrowserState(report), 'not_configured');
    for (const [written, state] of [
      ['{"ready":true}', 'configured'],
      ['{"ready":false}', 'unavailable'],
      ['not JSON', 'unavailable'],
    ] as const) {
      writeFileSync(report, written);
      assert.equal(documentBrowserState(report), state);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
