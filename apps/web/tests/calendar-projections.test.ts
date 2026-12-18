import assert from 'node:assert/strict';
import test from 'node:test';
import { workspaceCalendarSourceLabel } from '../src/lib/calendar-projections.js';

void test('workspace calendar sources are named for people', () => {
  assert.equal(workspaceCalendarSourceLabel('learning'), 'Class session');
  assert.equal(workspaceCalendarSourceLabel('teaching'), 'Teaching');
  assert.equal(workspaceCalendarSourceLabel('conference'), 'Conference');
  assert.equal(workspaceCalendarSourceLabel('supervision'), 'Supervision');
  assert.equal(workspaceCalendarSourceLabel('facilitation'), 'Facilitation');
  assert.equal(workspaceCalendarSourceLabel('closure'), 'No classes');
});
