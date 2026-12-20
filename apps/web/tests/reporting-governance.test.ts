import assert from 'node:assert/strict';
import test from 'node:test';
import {
  captureBody,
  identifierError,
  metricLabel,
  reportingAuthority,
  reportingMonths,
  reviewDecidable,
  reviewRevocable,
  reviewStateLabel,
} from '../src/lib/reporting-governance.js';

const id = '11111111-2222-4333-8444-555555555555';

void test('reporting authority follows the dedicated permission codes', () => {
  const authority = reportingAuthority([
    'reporting_review',
    'manage_organization',
  ]);
  assert.equal(authority.review, true);
  assert.equal(authority.prepare, false);
  assert.equal(authority.capture, false);
});

void test('reporting months are closed UTC months, newest first', () => {
  const [last, previous] = reportingMonths(2, new Date('2026-12-20T10:00:00Z'));
  assert.deepEqual(last, {
    value: '2026-11-01',
    start: '2026-11-01',
    end: '2026-12-01',
    label: '2026-11',
  });
  assert.equal(previous?.end, '2026-11-01');
});

void test('review states use scorecard wording and lifecycle rules', () => {
  assert.equal(
    reviewStateLabel('approved_internal_only'),
    'Approved for internal use',
  );
  assert.equal(reviewStateLabel('new_state'), 'new state');
  assert.equal(reviewDecidable('awaiting_review'), true);
  assert.equal(reviewDecidable('approved_internal_only'), false);
  assert.equal(reviewRevocable('revoked'), false);
  assert.equal(metricLabel('verified_minutes'), 'Verified learning minutes');
});

void test('a union capture derives its scope and a direct capture names one', () => {
  const month = reportingMonths(1)[0]?.value ?? '';
  const union = captureBody(
    { metricVersionId: id, month, source: 'grants', currency: 'usd' },
    [id],
  );
  assert.equal(union.scopeId, null);
  assert.deepEqual(union.grantIds, [id]);
  assert.equal(union.currency, 'USD');
  assert.throws(() =>
    captureBody({ metricVersionId: id, month, source: 'direct' }, [id]),
  );
  const direct = captureBody(
    { metricVersionId: id, month, source: 'direct', scopeId: id },
    [],
  );
  assert.equal(direct.scopeId, id);
  assert.deepEqual(direct.grantIds, []);
  assert.equal(identifierError('nope'), 'Enter a valid record identifier.');
  assert.equal(identifierError('', false), undefined);
});
