import assert from 'node:assert/strict';
import test from 'node:test';
import {
  approvedCollectors,
  enrolledLearners,
  listedChoices,
  presentChildren,
  websiteVersionChoices,
} from '../src/lib/listed-choices.js';

const ready = { loading: false, error: undefined };

void test('a list that is loading, failed or empty says so and offers nothing', () => {
  const offer = (data: string[]) =>
    data.map((label) => ({ value: label, label }));
  for (const query of [
    { loading: true, error: undefined, data: undefined },
    // A failed refresh does not keep offering what was read before.
    { loading: false, error: new Error('Offline'), data: ['Old record'] },
    { ...ready, data: [] },
  ]) {
    const [line, ...rest] = listedChoices(query, offer, 'None yet.');
    assert.equal(line?.disabled, true);
    assert.notEqual(line?.label, 'Old record');
    assert.equal(rest.length, 0);
  }
  assert.deepEqual(listedChoices({ ...ready, data: ['Ada'] }, offer), [
    { value: 'Ada', label: 'Ada' },
  ]);
  assert.deepEqual(listedChoices({ ...ready, data: [] }, offer), []);
});

void test('pickup lists only children signed in who need an adult to leave', () => {
  const learner = {
    presenceId: 'p1',
    givenName: 'Ada',
    familyName: 'Obi',
    onSite: true,
    arrivedAt: '2026-12-30T14:00:00.000Z',
    departure: 'release_required' as const,
  };
  const listed = presentChildren([
    {
      spaceName: 'Room 2',
      learners: [
        learner,
        { ...learner, presenceId: 'p2', onSite: false },
        { ...learner, presenceId: null },
        { ...learner, presenceId: 'p4', departure: 'self' },
      ],
    },
  ]);
  assert.deepEqual(
    listed.map(({ value, label }) => [value, label]),
    [['p1', 'Ada Obi']],
  );
  assert.match(listed[0]?.description ?? '', /^Room 2 · arrived /);
});

void test('an adult approved twice is offered once, with their relationship', () => {
  const adult = {
    authorizationId: 'a1',
    collectorId: 'c1',
    givenName: 'Ngozi',
    familyName: 'Obi',
    relationship: 'Aunt',
  };
  assert.deepEqual(
    approvedCollectors([adult, { ...adult, authorizationId: 'a2' }]),
    [{ value: 'c1', label: 'Ngozi Obi', description: 'Aunt' }],
  );
});

void test('website versions a command refuses are shown but not offered', () => {
  const versions = websiteVersionChoices(
    [
      { id: 'r2', revision: 2, state: 'draft', createdAt: '2026-12-30' },
      { id: 'r1', revision: 1, state: 'approved', createdAt: '2026-12-29' },
    ],
    ['approved'],
  );
  assert.deepEqual(
    versions.map(({ value, label, disabled }) => [value, label, !!disabled]),
    [
      ['r2', 'Version 2', true],
      ['r1', 'Version 1', false],
    ],
  );
});

void test('a service request offers the learners of the chosen program', () => {
  const rows = [
    { label: 'Ada Obi', detail: 'Reading', relatedId: 'l1', reference: 'd1' },
    { label: 'Ada Obi', detail: 'Math', relatedId: 'l1', reference: 'd2' },
    { label: 'Ben Roy', detail: 'Math', relatedId: 'l2', reference: 'd2' },
    { label: 'No record', detail: null, relatedId: null, reference: 'd2' },
  ];
  const ids = (deployment: string) =>
    enrolledLearners(rows, deployment).map((learner) => learner.value);
  assert.deepEqual(ids(''), ['l1', 'l2']);
  assert.deepEqual(ids('d1'), ['l1']);
  assert.deepEqual(ids('d2'), ['l1', 'l2']);
});
