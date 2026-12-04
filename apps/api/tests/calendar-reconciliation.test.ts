import assert from 'node:assert/strict';
import test from 'node:test';
import {
  reconcileCalendarBinding,
  type CalendarBindingBaseline,
  type CanonicalCalendarRevision,
  type RemoteCalendarObservation,
} from '../src/foundation/calendar-reconciliation.js';

const baseline: CalendarBindingBaseline = {
  canonicalId: 'canonical-event',
  canonicalRevision: 2,
  remoteId: 'external-event',
  remoteVersion: 'opaque-version',
  remoteState: 'active',
};
const canonical: CanonicalCalendarRevision = {
  id: baseline.canonicalId,
  revision: 2,
  state: 'active',
};
const observed: RemoteCalendarObservation = {
  kind: 'observed',
  id: baseline.remoteId,
  version: baseline.remoteVersion,
  state: 'active',
};

const newer = { ...canonical, revision: 3 };
const older = { ...canonical, revision: 1 };

void test('calendar reconciliation never infers deletion from absence', () => {
  assert.equal(
    reconcileCalendarBinding(baseline, canonical, { kind: 'unknown' }),
    'unavailable',
  );
  const result = reconcileCalendarBinding(baseline, canonical, observed);
  assert.equal(result, 'unchanged');
  const update = reconcileCalendarBinding(baseline, newer, observed);
  assert.equal(update, 'propose_update');
  assert.equal(
    reconcileCalendarBinding(
      baseline,
      { ...canonical, revision: 3, state: 'cancelled' },
      observed,
    ),
    'propose_cancellation',
  );
});

void test('calendar reconciliation preserves conflicts and identity', () => {
  const tombstone: RemoteCalendarObservation = {
    ...observed,
    version: 'another-opaque-version',
    state: 'cancelled',
  };
  assert.equal(
    reconcileCalendarBinding(baseline, canonical, tombstone),
    'review_remote',
  );
  const conflict = reconcileCalendarBinding(baseline, newer, tombstone);
  assert.equal(conflict, 'conflict');
  assert.equal(
    reconcileCalendarBinding(baseline, canonical, {
      ...observed,
      id: 'different-event',
    }),
    'blocked',
  );
  assert.equal(reconcileCalendarBinding(baseline, older, observed), 'blocked');
  assert.equal(
    reconcileCalendarBinding(baseline, canonical, {
      ...observed,
      state: 'cancelled',
    }),
    'conflict',
  );
  assert.equal(
    reconcileCalendarBinding(
      { ...baseline, remoteState: 'cancelled' },
      { ...canonical, revision: 3 },
      { ...observed, state: 'cancelled' },
    ),
    'conflict',
  );
});
