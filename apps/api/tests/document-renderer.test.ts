import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { htmlDocumentRenderer } from '../src/modules/files/document-renderer.js';

const content = {
  title: 'Certificate of Completion',
  issuer: 'Learning Center & Community',
  accentColor: '#123456',
  sections: [
    {
      heading: 'Learner',
      paragraphs: ['<script>alert(1)</script>', 'Learner completed the class.'],
    },
  ],
};

void test('document rendering escapes content and records exact bytes', () => {
  const first = htmlDocumentRenderer.render(content);
  const second = htmlDocumentRenderer.render(content);
  assert.deepEqual(first, second);
  const markup = Buffer.from(first.bytes).toString('utf8');
  assert.ok(markup.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!markup.includes('<script>'));
  assert.ok(markup.includes('Learning Center &amp; Community'));
  assert.equal(
    first.sha256,
    createHash('sha256').update(first.bytes).digest('hex'),
  );
});

void test('rejects uncontrolled style and excess data', () => {
  assert.throws(() =>
    htmlDocumentRenderer.render({ ...content, accentColor: 'red; color: red' }),
  );
  assert.throws(() =>
    htmlDocumentRenderer.render({ ...content, title: 'x'.repeat(100_001) }),
  );
});
