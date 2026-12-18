import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountCalendarOmission,
  accountCalendarSummary,
  workspaceCalendarOmission,
  workspaceCalendarSourceLabel,
  workspaceCalendarSummary,
} from '../src/lib/calendar-projections.js';

void test('workspace and account calendars name different facts', () => {
  assert.match(workspaceCalendarSummary, /this workspace/);
  assert.doesNotMatch(workspaceCalendarSummary, /personal appointment/i);
  assert.doesNotMatch(workspaceCalendarSummary, /community event/i);
  assert.doesNotMatch(workspaceCalendarSummary, /room/i);
  assert.match(accountCalendarSummary, /your account/);
  assert.match(accountCalendarSummary, /personal appointments/);
  // My Calendar now carries the person's own conferences, teaching and
  // supervision duties; facilitation stays on the workspace calendar.
  assert.match(accountCalendarSummary, /conferences/i);
  assert.match(accountCalendarSummary, /supervision/i);
  assert.doesNotMatch(accountCalendarSummary, /facilitation/i);
  assert.match(accountCalendarOmission, /Facilitation/);
  assert.match(workspaceCalendarOmission, /My Calendar/);
  assert.match(accountCalendarOmission, /workspace calendar/);
  assert.equal(workspaceCalendarSourceLabel('learning'), 'Class session');
  assert.equal(workspaceCalendarSourceLabel('teaching'), 'Teaching');
  assert.equal(workspaceCalendarSourceLabel('conference'), 'Conference');
  assert.equal(workspaceCalendarSourceLabel('supervision'), 'Supervision');
  assert.equal(workspaceCalendarSourceLabel('facilitation'), 'Facilitation');
});
