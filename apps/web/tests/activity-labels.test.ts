import assert from 'node:assert/strict';
import test from 'node:test';
import { recordedActivityLabel } from '../src/lib/activity-labels.js';

void test('labels governed pages and actions in plain language', () => {
  assert.equal(recordedActivityLabel('me.settings', null), 'Opened Settings');
  assert.equal(
    recordedActivityLabel('me.activity', 'me.activity.next'),
    'Viewed the next page of class history',
  );
  assert.equal(recordedActivityLabel('me.unknown', undefined), 'Opened a page');
});
