import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classEnrollment,
  classLocation,
  percent,
  programAttention,
  programReadiness,
  type ProgramClass,
  type ProgramDetail,
} from '../src/lib/program-detail.js';

const DAY = 86_400_000;
const now = Date.parse('2026-12-21T12:00:00Z');

const cls = (overrides: Partial<ProgramClass> = {}): ProgramClass => ({
  classId: 'c1',
  title: 'Spring evenings',
  state: 'planned',
  deliveryMode: 'onsite',
  capacity: 16,
  startsAt: new Date(now + 10 * DAY).toISOString(),
  endsAt: null,
  siteNames: [],
  enrolled: 3,
  ...overrides,
});

const program = (overrides: Partial<ProgramDetail> = {}): ProgramDetail => ({
  status: 'active',
  latestVersion: { description: 'Six sessions.' },
  offerings: [{ offeringId: 'o1' }],
  classes: [cls()],
  measures: {
    seats: null,
    weeklyEnrollments: [],
    completion: null,
    attendance: null,
  },
  ...overrides,
});

void test('a scheduled Class starting within four weeks and under half full needs attention', () => {
  assert.deepEqual(
    programAttention(program(), now).map((item) => item.title),
    ['Spring evenings is 3 of 16 full'],
  );
  // Half full, too far out, already started, without capacity or not planned: no attention.
  for (const item of [
    cls({ enrolled: 8 }),
    cls({ startsAt: new Date(now + 40 * DAY).toISOString() }),
    cls({ startsAt: new Date(now - DAY).toISOString() }),
    cls({ capacity: null }),
    cls({ state: 'active' }),
  ]) {
    assert.deepEqual(programAttention(program({ classes: [item] }), now), []);
  }
});

void test('an active program without Classes needs a Class; a draft does not', () => {
  assert.deepEqual(
    programAttention(program({ classes: [] }), now).map((item) => item.id),
    ['no-classes'],
  );
  assert.deepEqual(
    programAttention(program({ status: 'draft', classes: [] }), now),
    [],
  );
});

void test('only a draft program has readiness, observed per requirement', () => {
  assert.equal(programReadiness(program()), undefined);
  const readiness = programReadiness(
    program({ status: 'draft', offerings: [], classes: [] }),
  );
  assert.deepEqual(
    readiness?.items.map((item) => [item.id, item.state]),
    [
      ['description', 'ready'],
      ['offering', 'blocked'],
      ['class', 'pending'],
    ],
  );
});

void test('Class facts and percentages never invent a basis', () => {
  assert.equal(classEnrollment(cls()), '3 of 16');
  assert.equal(classEnrollment(cls({ capacity: null })), '3 enrolled');
  assert.equal(
    classLocation(cls({ siteNames: ['Room 2', 'Lab'] })),
    'Room 2, Lab',
  );
  assert.equal(
    classLocation(cls({ deliveryMode: 'self_paced' })),
    'Self-paced',
  );
  assert.equal(percent(14, 16), 88);
  assert.equal(percent(0, 0), null);
});
