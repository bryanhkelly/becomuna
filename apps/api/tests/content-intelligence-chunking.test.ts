import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkExtraction } from '../src/modules/content-intelligence/chunking.js';
import {
  extractPlainText,
  resolveLocator,
} from '../src/modules/content-intelligence/extraction.js';

void test('KG-01: bounded chunks preserve exact passages and cover each section', () => {
  const extraction = extractPlainText(
    new TextEncoder().encode(
      '# Parent\nFirst sentence.\n## Child\nRepeated 😀 content.\nMore content.',
    ),
  );
  const chunks = chunkExtraction(extraction, 12, 3);
  for (const chunk of chunks) {
    assert.ok(chunk.text.length <= 12);
    assert.equal(chunk.text, resolveLocator(extraction, chunk.locator));
    assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(chunk.text));
  }
  for (const section of extraction.sections) {
    for (let offset = section.start; offset < section.end; offset++) {
      assert.ok(
        chunks.some(
          ({ locator }) =>
            locator.path === section.path &&
            locator.start <= offset &&
            locator.end > offset,
        ),
      );
    }
  }
  assert.throws(() => chunkExtraction(extraction, 12, 11));
});
