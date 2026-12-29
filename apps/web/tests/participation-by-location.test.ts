import assert from 'node:assert/strict';
import test from 'node:test';
import { locationCounts } from '../src/lib/participation-by-location.js';

void test('a location shows both counts, and unrecorded programs show no members', () => {
  const counts = { joined: 12, completed: 5, waiting: 3, home: 9 };
  assert.equal(
    locationCounts({ siteId: 'a', ...counts }),
    'Joined through this location: 12 · Completed: 5 · Waiting now: 3 · Members taking part anywhere: 9',
  );
  assert.doesNotMatch(locationCounts({ siteId: null, ...counts }), /Members/);
});
