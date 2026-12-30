import assert from 'node:assert/strict';
import test from 'node:test';
import {
  shareChoices,
  shareEnd,
  shareEndProblem,
  type ShareSources,
} from '../src/lib/record-sharing.js';

const now = Date.parse('2026-12-30T12:00:00.000Z');
const person = (personId: string, relationship: string, more = {}) => ({
  personId,
  givenName: personId,
  familyName: 'Staff',
  preferredName: null,
  relationship,
  context: null,
  messageClassId: null,
  shared: null,
  ...more,
});
const own: ShareSources = {
  learnerId: 'ada',
  self: true,
  people: {
    truncated: false,
    circles: [
      {
        kind: 'class',
        id: 'math',
        label: 'Math',
        people: [
          person('Tia', 'teacher'),
          person('Gus', 'grader'),
          person('Fay', 'facilitator'),
          person('Mate', 'classmate'),
        ],
      },
      {
        kind: 'class',
        id: 'art',
        label: 'Art',
        people: [person('Tia', 'teacher')],
      },
    ],
  },
  placements: [
    {
      enrollmentId: 'e1',
      classEnrollmentId: 'ce-math',
      classId: 'math',
      state: 'active',
    },
    {
      enrollmentId: 'e1',
      classEnrollmentId: 'ce-art',
      classId: 'art',
      state: 'withdrawn',
    },
    {
      enrollmentId: 'e2',
      classEnrollmentId: 'ce-child',
      classId: 'math',
      state: 'active',
    },
  ],
  enrollments: [
    { enrollmentId: 'e1', personId: 'ada' },
    { enrollmentId: 'e2', personId: 'theo' },
  ],
  shares: [],
};
const share = (state: 'active' | 'expired' | 'revoked') => ({
  grantId: 'g',
  classId: 'math',
  classTitle: 'Math',
  granteeId: 'Tia',
  granteeName: 'Tia Staff',
  validFrom: '2026-12-01T00:00:00.000Z',
  validTo: '2027-01-01T00:00:00.000Z',
  revokedAt: null,
  state,
});

void test('a learner is offered the teachers of their own current classes', () => {
  assert.deepEqual(
    shareChoices(own).map((item) => [item.value, item.label]),
    [
      ['ce-math:Gus', 'Gus Staff, Math'],
      ['ce-math:Tia', 'Tia Staff, Math'],
    ],
  );
});

void test('a teacher with a share in force is not offered again until it ends', () => {
  const offered = (state: 'active' | 'expired' | 'revoked') =>
    shareChoices({ ...own, shares: [share(state)] }).some(
      (item) => item.granteeId === 'Tia',
    );
  assert.equal(offered('active'), false);
  assert.equal(offered('expired'), true);
  assert.equal(offered('revoked'), true);
});

void test("a guardian is offered the child's teachers, by the class each is in", () => {
  const choices = shareChoices({
    ...own,
    learnerId: 'theo',
    self: false,
    people: {
      truncated: false,
      circles: [
        {
          kind: 'dependent',
          id: 'theo',
          label: 'Theo',
          people: [
            person('Tia', 'teacher', { messageClassId: 'math' }),
            person('Ira', 'instructor', { context: 'Math' }),
            person('Una', 'teacher', { context: 'Math, Art' }),
            person('Ruth', 'guardian'),
          ],
        },
        {
          kind: 'dependent',
          id: 'other-child',
          label: 'Other',
          people: [person('Zed', 'teacher', { messageClassId: 'math' })],
        },
      ],
    },
    classes: [{ classId: 'math', title: 'Math', current: true }],
  });
  assert.deepEqual(
    choices.map((item) => item.value),
    ['ce-child:Ira', 'ce-child:Tia'],
  );
});

void test('a share ends in the future and within a year', () => {
  assert.equal(
    shareEnd('2027-01-30T12:00:00.000Z', now),
    '2027-01-30T12:00:00.000Z',
  );
  assert.throws(() => shareEnd('2026-12-29T12:00', now), /still to come/);
  assert.throws(() => shareEnd('2028-01-30T12:00', now), /next year/);
  assert.match(shareEndProblem('') ?? '', /valid date/);
});
