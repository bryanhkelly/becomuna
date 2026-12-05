import assert from 'node:assert/strict';
import test from 'node:test';
import {
  recordedInterval,
  reviewStage,
  sessionPeriod,
  submissionReviewCounts,
} from '../src/lib/instruction-reporting.js';

const submission = {
  id: 'a',
  evaluationId: 'evaluation',
  expectedHead: 1,
  releasedAt: null,
};

void test('classifies the current evaluation head without inferring past releases', () => {
  assert.equal(reviewStage(submission), 'Head not released');
  assert.equal(
    reviewStage({ ...submission, evaluationId: null }),
    'No evaluation',
  );
  assert.equal(
    reviewStage({ ...submission, expectedHead: 0 }),
    'No evaluation revision',
  );
  assert.equal(
    reviewStage({ ...submission, releasedAt: '2026-12-01T00:00:00Z' }),
    'Head released',
  );
  assert.equal(reviewStage({ ...submission, expectedHead: -1 }), 'Unavailable');
});

void test('submission classifications reconcile and reject incomplete reads', () => {
  const rows = [
    submission,
    { ...submission, id: 'b', expectedHead: 0 },
    { ...submission, id: 'c', releasedAt: '2026-12-01T00:00:00Z' },
  ];
  const summary = submissionReviewCounts(rows, true);
  assert.equal(summary?.total, 3);
  assert.deepEqual(
    summary?.points.map((point) => point.value),
    [0, 1, 1, 1, 0],
  );
  assert.equal(submissionReviewCounts(rows, false), null);
  assert.equal(submissionReviewCounts([...rows, submission], true), null);
  assert.equal(submissionReviewCounts([], true)?.total, 0);
});

const session = {
  id: 'a',
  startsAt: '2026-12-01T00:00:00Z',
  actualStart: '2026-12-01T00:00:00Z',
  actualEnd: '2026-12-01T01:00:00Z',
};

void test('distinguishes timestamp presence from invalid or missing intervals', () => {
  assert.equal(recordedInterval(session), 'Both actual timestamps');
  assert.equal(
    recordedInterval({ ...session, actualEnd: null }),
    'One actual timestamp',
  );
  assert.equal(
    recordedInterval({ ...session, actualStart: null, actualEnd: null }),
    'No actual timestamps',
  );
  assert.equal(
    recordedInterval({ ...session, actualEnd: '2026-11-30T23:00:00Z' }),
    'Invalid actual interval',
  );
});

void test('month membership uses scheduled start and an exclusive end', () => {
  const rows = [
    session,
    { ...session, id: 'b', startsAt: '2027-01-01T00:00:00Z' },
    { ...session, id: 'c', startsAt: '2026-11-30T23:59:59Z' },
  ];
  const start = '2026-12-01T00:00:00Z';
  const end = '2027-01-01T00:00:00Z';
  const summary = sessionPeriod(rows, true, start, end);
  assert.deepEqual(
    summary?.items.map((row) => row.id),
    ['a'],
  );
  assert.equal(summary?.total, 1);
  assert.equal(sessionPeriod(rows, false, start, end), null);
  assert.equal(sessionPeriod([...rows, session], true, start, end), null);
  assert.equal(
    sessionPeriod([{ ...session, startsAt: 'invalid' }], true, start, end),
    null,
  );
  assert.equal(sessionPeriod(rows, true, end, start), null);
});
