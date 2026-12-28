import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationDestination } from '../src/lib/notification-presentation.js';
import {
  assignmentNeedsSubmission,
  matchesGradebookFilter,
  submissionNeedsReview,
} from '../src/lib/work-queues.js';

void test('outstanding status requires complete authorized submission history', () => {
  assert.equal(assignmentNeedsSubmission('a', [], false), undefined);
  assert.equal(assignmentNeedsSubmission('a', [], true), true);
  assert.equal(
    assignmentNeedsSubmission(
      'a',
      [{ assignmentId: 'b', state: 'submitted' }],
      true,
    ),
    true,
  );
  assert.equal(
    assignmentNeedsSubmission(
      'a',
      [{ assignmentId: 'a', state: 'submitted' }],
      false,
    ),
    false,
  );
  assert.equal(
    assignmentNeedsSubmission(
      'a',
      [{ assignmentId: 'a', state: 'withdrawn' }],
      true,
    ),
    true,
  );
  assert.equal(
    assignmentNeedsSubmission(
      'a',
      [{ assignmentId: 'a', state: 'reviewed' }],
      true,
    ),
    false,
  );
});

void test('returned work needs another submission until one is sent', () => {
  const returned = {
    assignmentId: 'a',
    state: 'returned',
    submittedAt: '2026-01-02T00:00:00.000Z',
  };
  const earlier = {
    assignmentId: 'a',
    state: 'submitted',
    submittedAt: '2026-01-01T00:00:00.000Z',
  };
  const again = { ...earlier, submittedAt: '2026-01-03T00:00:00.000Z' };
  assert.equal(assignmentNeedsSubmission('a', [earlier, returned], true), true);
  assert.equal(
    assignmentNeedsSubmission('a', [earlier, returned, again], true),
    false,
  );
});

void test('work sent after it was returned or graded is new work to grade', () => {
  const again = {
    state: 'submitted',
    expectedHead: 1,
    releasableGradeRevisionId: null,
    evaluationId: 'e',
    submittedAt: '2026-01-03T00:00:00.000Z',
    releasedAt: null,
  };
  const returned = {
    ...again,
    state: 'returned',
    submittedAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(submissionNeedsReview(again, [again, returned]), 'grade');
  assert.equal(submissionNeedsReview(again, [again]), undefined);
  assert.equal(
    submissionNeedsReview({ ...again, releasedAt: '2026-01-02T00:00:00.000Z' }),
    'grade',
  );
  assert.equal(
    submissionNeedsReview({ ...again, releasedAt: '2026-01-04T00:00:00.000Z' }),
    undefined,
  );
});

void test('grading queue distinguishes new work, exact unreleased revisions and historical grades', () => {
  assert.equal(
    submissionNeedsReview({
      state: 'submitted',
      expectedHead: 0,
      releasableGradeRevisionId: null,
    }),
    'grade',
  );
  assert.equal(
    submissionNeedsReview({
      state: 'draft',
      expectedHead: 0,
      releasableGradeRevisionId: null,
    }),
    undefined,
  );
  assert.equal(
    submissionNeedsReview({
      state: 'submitted',
      expectedHead: 1,
      releasableGradeRevisionId: 'exact',
    }),
    'release',
  );
  assert.equal(
    submissionNeedsReview({
      state: 'submitted',
      expectedHead: 1,
      releasableGradeRevisionId: null,
    }),
    undefined,
  );
});

void test('gradebook filter respects learner, title, case and release state', () => {
  const item = {
    givenName: 'Avery',
    familyName: 'Example',
    title: 'Algebra one',
    releasedAt: null,
  };
  assert.equal(matchesGradebookFilter(item, 'example algebra', 'all'), true);
  assert.equal(matchesGradebookFilter(item, 'avery', 'unreleased'), true);
  assert.equal(matchesGradebookFilter(item, 'avery', 'released'), false);
  assert.equal(matchesGradebookFilter(item, 'other', 'all'), false);
  assert.equal(
    matchesGradebookFilter(
      { ...item, releasedAt: '2026-12-17T00:00:00Z' },
      '',
      'released',
    ),
    true,
  );
});

void test('class grade notifications preserve family routes and link learners to the exact class', () => {
  const subject = {
    type: 'grade',
    event: 'released',
    classId: 'class',
    evaluationId: 'eval',
    hasFeedback: true,
    family: false,
  } as const;
  assert.equal(
    notificationDestination(subject, { family: false }),
    '/learning/classes/class?view=grades',
  );
  assert.equal(
    notificationDestination({ ...subject, family: true }, { family: true }),
    '/family/classes/class/grades',
  );
});
