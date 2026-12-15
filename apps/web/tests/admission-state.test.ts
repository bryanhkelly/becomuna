import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSubmitInitialApplication,
  selectableAdmissionApplications,
} from '../src/lib/admission-state.js';

const available = {
  submissionOpen: true,
  authorized: true,
  loading: false,
  failed: false,
  complete: true,
  applicationCount: 0,
  accepted: false,
  pending: false,
};

void test('PAP applicant submission requires a complete authorized empty history', () => {
  assert.equal(canSubmitInitialApplication(available), true);
  for (const blocked of [
    { submissionOpen: false },
    { authorized: false },
    { loading: true },
    { failed: true },
    { complete: false },
    { applicationCount: 1 },
    { accepted: true },
    { pending: true },
  ]) {
    assert.equal(
      canSubmitInitialApplication({ ...available, ...blocked }),
      false,
      JSON.stringify(blocked),
    );
  }
});

void test('PAP review selects only current submitted, reviewed or decided applications', () => {
  const rows = [
    { applicationId: 'a', state: 'submitted' },
    { applicationId: 'b', state: 'under_review' },
    { applicationId: 'c', state: 'decided' },
    { applicationId: 'd', state: 'withdrawn' },
    { applicationId: 'e', state: 'draft' },
    { applicationId: 'f', state: 'unknown' },
  ];
  assert.deepEqual(
    selectableAdmissionApplications(rows, false, false),
    rows.slice(0, 3),
  );
  assert.deepEqual(selectableAdmissionApplications(rows, true, false), []);
  assert.deepEqual(selectableAdmissionApplications(rows, false, true), []);
});
