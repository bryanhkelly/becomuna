import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalJson,
  semanticDigest,
  sha256,
} from '../src/foundation/semantic-identity.js';
import {
  extractPlainText,
  resolveLocator,
} from '../src/modules/content-intelligence/extraction.js';

const source =
  '# Water\nDo not drink untreated water.\n## Exception\nBoiling may help with biological contaminants only.\n';
const bytes = new TextEncoder().encode(source);

void test('KG-01: immutable source bytes and hierarchical locator resolve to raw passage', () => {
  const extraction = extractPlainText(bytes);
  assert.equal(extraction.sourceDigest, sha256(bytes));
  assert.equal(extraction.raw, source);
  assert.deepEqual(
    extraction.sections.map((section) => section.path),
    ['Water', 'Water / Exception'],
  );
  const section = extraction.sections[1]!;
  const locator = {
    sourceDigest: extraction.sourceDigest,
    extractionDigest: extraction.digest,
    ...section,
  };
  assert.equal(
    resolveLocator(extraction, locator),
    source.slice(section.start, section.end),
  );
  assert.throws(() => resolveLocator(extraction, { ...locator, start: -1 }));
  assert.throws(() =>
    resolveLocator(extraction, { ...locator, extractionDigest: 'other' }),
  );
  assert.throws(() => extractPlainText(new Uint8Array([255])));
  assert.throws(() => extractPlainText(new Uint8Array()));
  assert.throws(() =>
    extractPlainText(new TextEncoder().encode('### Missing parent')),
  );
});

void test('KG-06: canonical identity preserves semantic changes and array ordering', () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
  const digest = semanticDigest('v1', ['parent'], { a: 1, b: [2, 3] });
  assert.equal(digest, semanticDigest('v1', ['parent'], { b: [2, 3], a: 1 }));
  assert.notEqual(
    digest,
    semanticDigest('v1', ['parent'], { a: 1, b: [3, 2] }),
  );
  assert.notEqual(
    digest,
    semanticDigest('v2', ['parent'], { a: 1, b: [2, 3] }),
  );
  assert.notEqual(digest, semanticDigest('v1', ['other'], { a: 1, b: [2, 3] }));
  assert.notEqual(
    digest,
    semanticDigest('v1', ['parent'], { a: 2, b: [2, 3] }),
  );
  assert.throws(() => canonicalJson(Number.NaN));
});
