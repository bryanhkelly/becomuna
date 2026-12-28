import assert from 'node:assert/strict';
import test from 'node:test';
import { safetyReportingNotice } from '../src/lib/safety-reporting.js';

const reviewed = {
  reviewerName: 'Dr Lee',
  reviewerRole: 'Counsel',
  reviewedOn: '2026-12-01',
};
const none = { reviewerName: null, reviewerRole: null, reviewedOn: null };
const text = (enabled: boolean, teamSize: number, review = none) =>
  safetyReportingNotice({ enabled, teamSize, ...review }, (value) => value);

void test('a program without two safeguarding people says what it needs', () => {
  assert.equal(
    text(false, 0).text,
    'Safety reporting is off. No people are on the safeguarding team, and it needs two who can sign in.',
  );
  assert.match(text(false, 1).text, /1 person is on/);
});

void test('reporting that is on without a team is not shown as working', () => {
  const notice = text(true, 1);
  assert.equal(notice.tone, 'attention');
  assert.match(notice.text, /nobody can send a report/);
});

void test('reporting that works names its review when there is one', () => {
  assert.deepEqual(
    safetyReportingNotice(
      { enabled: true, teamSize: 2, ...reviewed },
      (value) => value,
    ),
    {
      tone: 'success',
      text: 'Safety reporting is on. 2 people are on the safeguarding team. Reviewed by Dr Lee, Counsel, on 2026-12-01.',
    },
  );
  assert.doesNotMatch(text(true, 2).text, /Reviewed/);
});

void test('a ready program asks for a review first', () => {
  assert.match(text(false, 2).text, /have someone qualified review/);
});
