import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  badgeDocument,
  certificateContent,
} from '../src/modules/files/private-award-artifact.js';

const award = {
  issuance_id: '00000000-0000-4000-8000-000000000001',
  award_kind: 'digital_badge' as const,
  title: 'Learning <script> & achievement',
  issuer_name: 'Issuer & Co.',
  class_title: 'Synthetic workshop',
  recipient_name: 'Synthetic <Learner>',
  issued_at: new Date('2026-12-01T12:00:00Z'),
  award_source: 'class_completion' as const,
  verified_minutes: null,
};

void test('private badge escapes untrusted award labels and has a stable digest', () => {
  const result = badgeDocument(award);
  const markup = Buffer.from(result.bytes).toString('utf8');
  assert.equal(result.contentType, 'image/svg+xml');
  assert.ok(markup.includes('&lt;script&gt;'));
  assert.ok(markup.includes('&amp;'));
  assert.ok(!markup.includes('<script>'));
  assert.equal(
    result.sha256,
    createHash('sha256').update(result.bytes).digest('hex'),
  );
  assert.equal(badgeDocument(award).sha256, result.sha256);
});

void test('verified activity certificates identify participation and minutes', () => {
  const result = certificateContent({
    ...award,
    award_kind: 'completion_certificate',
    award_source: 'verified_activity_time',
    verified_minutes: '120',
  });
  assert.equal(result.title, 'Certificate of participation');
  assert.ok(
    result.sections[0]?.paragraphs.includes('Verified learning minutes: 120'),
  );
});

void test('program and class completion certificates use completion language', () => {
  for (const source of ['program_completion', 'class_completion'] as const) {
    const result = certificateContent({
      ...award,
      award_kind: 'completion_certificate',
      award_source: source,
    });
    assert.equal(result.title, 'Certificate of completion');
  }
});
