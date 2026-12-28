import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alreadyCollects,
  holdState,
  lastDay,
} from '../src/lib/child-release.js';
import { presentNotification } from '../src/lib/notification-presentation.js';

const collector = {
  authorizationId: 'a',
  givenName: 'Rosa',
  familyName: 'Lopez Diaz',
  relationship: 'Grandmother',
  isSelf: false,
  validFrom: '2026-01-01T00:00:00Z',
  validTo: null,
};

void test('the last pickup day covers that whole day and is never past', () => {
  const now = new Date('2026-03-10T15:00:00');
  assert.deepEqual(lastDay('', now), {});
  assert.equal(
    lastDay('2026-03-10', now).validTo,
    new Date('2026-03-10T23:59:59').toISOString(),
  );
  assert.ok(lastDay('2026-03-09', now).error);
  assert.ok(lastDay('soon', now).error);
});

void test('the same adult is recognised however the name is typed', () => {
  assert.equal(alreadyCollects([collector], ' rosa', 'LOPEZ  Diaz '), true);
  assert.equal(alreadyCollects([collector], 'Rosa', 'Lopez'), false);
  assert.equal(
    alreadyCollects([{ ...collector, isSelf: true }], 'Rosa', 'Lopez Diaz'),
    false,
  );
});

void test('a hold says whether it is on, still to start or asked to be lifted', () => {
  const now = new Date('2026-03-10T15:00:00Z');
  const hold = { validFrom: '2026-01-01T00:00:00Z', release: null };
  assert.equal(holdState(hold, now).label, 'In effect');
  assert.equal(
    holdState({ ...hold, validFrom: '2026-04-01T00:00:00Z' }, now).label,
    'Not started',
  );
  assert.equal(
    holdState(
      {
        ...hold,
        release: {
          releaseId: 'r',
          basis: 'court_order',
          evidence: 'Order seen',
          requestedByName: 'Theo',
          requestedAt: '2026-03-01T00:00:00Z',
          requestedByMe: false,
        },
      },
      now,
    ).label,
    'Lift requested',
  );
});

void test('an overdue report opens for the team and only names a problem to a manager', () => {
  const present = (stage?: string) =>
    JSON.stringify(
      presentNotification(
        {
          id: 'n',
          kind: 'safety',
          createdAt: '2026-03-10T15:00:00Z',
          state: 'unread',
          payload: {
            source: 'safeguarding_report',
            operationId: 'o',
            reportId: 'r',
            ...(stage ? { stage } : {}),
          },
        },
        { family: false },
      ),
    );
  assert.match(present(), /student-services\/safeguarding/);
  assert.match(present('overdue'), /Safety report still waiting/);
  assert.match(present('overdue'), /student-services\/safeguarding/);
  assert.match(present('unattended'), /Safety report not taken up/);
  assert.doesNotMatch(present('unattended'), /student-services/);
});
