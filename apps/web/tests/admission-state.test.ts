import assert from 'node:assert/strict';
import test from 'node:test';
import { canSubmitInitialApplication } from '../src/lib/admission-state.js';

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
