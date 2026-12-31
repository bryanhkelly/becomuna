import assert from 'node:assert/strict';
import test from 'node:test';
import {
  admissionStatus,
  applicantActions,
  applicantNextStep,
  applicationKey,
  canCancelReviewItem,
  conditionTransitions,
  futureInstant,
  offerEditable,
  offerResponse,
  reviewItemKind,
  staffReviewActions,
} from '../src/lib/admission-workflow.js';

void test('staff review commands follow the application state', () => {
  assert.deepEqual(staffReviewActions('submitted'), {
    startReview: true,
    requestInformation: false,
    recordNote: true,
    decide: true,
  });
  assert.equal(staffReviewActions('under_review').requestInformation, true);
  assert.equal(staffReviewActions('under_review').startReview, false);
  assert.deepEqual(staffReviewActions('draft'), {
    startReview: false,
    requestInformation: false,
    recordNote: false,
    decide: false,
  });
  assert.equal(staffReviewActions('withdrawn').decide, false);
});

void test('applicants submit drafts and withdraw only open applications', () => {
  assert.deepEqual(applicantActions('draft'), {
    submitDraft: true,
    withdraw: true,
  });
  assert.equal(applicantActions('under_review').withdraw, true);
  assert.equal(applicantActions('decided').withdraw, false);
  assert.equal(applicantActions('withdrawn').submitDraft, false);
});

void test('only open information requests can be cancelled', () => {
  assert.equal(
    canCancelReviewItem({ itemKind: 'information_request', state: 'open' }),
    true,
  );
  assert.equal(
    canCancelReviewItem({
      itemKind: 'information_request',
      state: 'satisfied',
    }),
    false,
  );
  assert.equal(
    canCancelReviewItem({ itemKind: 'review_note', state: 'recorded' }),
    false,
  );
});

void test('condition transitions need an open condition on a pending offer', () => {
  assert.deepEqual(conditionTransitions({ state: 'open' }, 'pending', true), [
    'satisfied',
    'waived',
    'expired',
    'cancelled',
  ]);
  assert.deepEqual(conditionTransitions({ state: 'open' }, 'pending', false), [
    'satisfied',
  ]);
  assert.deepEqual(
    conditionTransitions({ state: 'waived' }, 'pending', true),
    [],
  );
  assert.deepEqual(
    conditionTransitions({ state: 'open' }, 'accepted', true),
    [],
  );
  assert.equal(offerEditable('pending'), true);
  assert.equal(offerEditable('declined'), false);
});

void test('acceptance waits for every condition; expiry blocks any response', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  const base = {
    offerState: 'pending',
    expiresAt: '2026-12-21T12:00:00Z',
    now,
    conditionsComplete: true,
  };
  assert.deepEqual(offerResponse({ ...base, conditions: [] }), {
    canAccept: true,
    canDecline: true,
    reason: null,
  });
  const open = offerResponse({
    ...base,
    conditions: [{ state: 'open' }, { state: 'waived' }],
  });
  assert.equal(open.canAccept, false);
  assert.equal(open.canDecline, true);
  assert.match(open.reason ?? '', /1 offer condition is still open/);
  const expired = offerResponse({
    ...base,
    expiresAt: '2026-12-19T12:00:00Z',
    conditions: [],
  });
  assert.equal(expired.canDecline, false);
  assert.equal(
    offerResponse({ ...base, conditions: undefined }).canAccept,
    false,
  );
  assert.equal(
    offerResponse({ ...base, conditionsComplete: false, conditions: [] })
      .canAccept,
    false,
  );
  assert.equal(
    offerResponse({ ...base, offerState: 'accepted', conditions: [] })
      .canDecline,
    false,
  );
});

void test('a draft and its submission share one key; later applications do not', () => {
  const draft = applicationKey('d', 'p', []);
  assert.equal(draft, applicationKey('d', 'p', [{ state: 'draft' }]));
  assert.notEqual(draft, applicationKey('d', 'p', [{ state: 'withdrawn' }]));
  assert.match(draft, /^[A-Za-z0-9._:-]{8,128}$/);
  const real = applicationKey(
    '3f2b8c1e-0000-4000-8000-000000000001',
    '3f2b8c1e-0000-4000-8000-000000000002',
    [],
  );
  assert.match(real, /^[A-Za-z0-9._:-]{8,128}$/);
});

void test('future instants reject past and invalid input', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  assert.deepEqual(futureInstant('', now), {
    error: 'Choose a valid date and time.',
  });
  assert.deepEqual(futureInstant('2026-12-19T12:00:00Z', now), {
    error: 'Choose a future date and time.',
  });
  assert.deepEqual(futureInstant('2026-12-22T12:00:00Z', now), {
    instant: '2026-12-22T12:00:00.000Z',
  });
});

void test('labels share the product status vocabulary', () => {
  assert.deepEqual(admissionStatus('under_review'), {
    label: 'Being reviewed',
    tone: 'info',
  });
  assert.deepEqual(admissionStatus(null), {
    label: 'Not recorded',
    tone: 'neutral',
  });
  assert.equal(
    reviewItemKind({ itemKind: 'review_note', audience: 'registrar_internal' }),
    'Review note · Registrar only',
  );
  assert.equal(
    reviewItemKind({ itemKind: 'information_request', audience: 'applicant' }),
    'Information request',
  );
  assert.match(
    applicantNextStep({
      state: 'decided',
      decision: 'admit',
      offerState: 'pending',
    }),
    /offer is ready/,
  );
  assert.match(
    applicantNextStep({ state: 'draft', decision: null, offerState: null }),
    /draft/,
  );
});
