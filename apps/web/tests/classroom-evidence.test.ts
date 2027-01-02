import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classroomEvidencePeriod,
  classroomEvidenceSessions,
  classroomRunEvidence,
} from '../src/lib/classroom-evidence.js';
import type { ClassroomState } from '../src/lib/classroom-state.js';

const period = classroomEvidencePeriod('2026-12-01')!;
const session = {
  id: 'session-a',
  classId: 'class-a',
  runId: 'run-a',
  siteId: 'site-a',
  startsAt: period.startsAt,
};
const activity: ClassroomState['activities'][number] = {
  id: 'activity-a',
  title: 'Reflection',
  body: '',
  options: [],
  pollResults: [],
  releasedAt: period.startsAt,
  closedAt: null,
  resultsShown: false,
  responseId: null,
  responseCount: 2,
};
const state: ClassroomState = {
  runId: 'run-a',
  occurrenceId: 'session-a',
  classId: 'class-a',
  role: 'facilitator',
  state: 'ended',
  participantId: null,
  connectionId: null,
  handRaisedAt: null,
  raisedHands: [],
  planned: [],
  openConnectionCount: 0,
  pairingExpiresAt: null,
  media: [],
  playback: null,
  sites: [],
  connections: [],
  activities: [activity],
};

void test('four-week selection respects calendar boundaries and site scope', () => {
  assert.equal(classroomEvidencePeriod('2026-02-30'), null);
  assert.equal(classroomEvidencePeriod('invalid'), null);
  assert.equal(new Date(period.endsAt).getDate(), 29);
  const rows = [
    session,
    {
      ...session,
      id: 'session-b',
      runId: 'run-b',
      siteId: 'site-b',
    },
    {
      ...session,
      id: 'session-c',
      runId: 'run-c',
      startsAt: period.endsAt,
    },
  ];
  assert.deepEqual(
    classroomEvidenceSessions(rows, true, '2026-12-01', 'site-a'),
    [session],
  );
  assert.equal(
    classroomEvidenceSessions(rows, true, '2026-12-01', '')?.length,
    2,
  );
  assert.equal(classroomEvidenceSessions(rows, false, '2026-12-01', ''), null);
  assert.equal(
    classroomEvidenceSessions([session, session], true, '2026-12-01', ''),
    null,
  );
});

void test('historical run counts retain participant-activity units', () => {
  assert.deepEqual(
    classroomRunEvidence(session, {
      ...state,
      activities: [
        activity,
        {
          ...activity,
          id: 'activity-b',
          closedAt: period.endsAt,
          responseCount: 3,
        },
      ],
    }),
    { releases: 2, closed: 1, participantActivityResponses: 5 },
  );
  assert.equal(
    classroomRunEvidence(session, { ...state, role: 'learner' }),
    null,
  );
  assert.equal(
    classroomRunEvidence(session, { ...state, runId: 'wrong-run' }),
    null,
  );
  assert.equal(
    classroomRunEvidence(session, { ...state, occurrenceId: 'wrong-session' }),
    null,
  );
  assert.equal(
    classroomRunEvidence(session, { ...state, classId: 'wrong-class' }),
    null,
  );
});

void test('incomplete or inconsistent activity projections withhold counts', () => {
  assert.equal(
    classroomRunEvidence(session, {
      ...state,
      activities: Array.from({ length: 50 }, (_, index) => ({
        ...activity,
        id: String(index),
      })),
    }),
    null,
  );
  assert.equal(
    classroomRunEvidence(session, {
      ...state,
      activities: [activity, activity],
    }),
    null,
  );
  assert.equal(
    classroomRunEvidence(session, {
      ...state,
      activities: [{ ...activity, responseCount: null }],
    }),
    null,
  );
  assert.deepEqual(
    classroomRunEvidence(session, { ...state, activities: [] }),
    { releases: 0, closed: 0, participantActivityResponses: 0 },
  );
});
