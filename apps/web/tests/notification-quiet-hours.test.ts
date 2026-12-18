import assert from 'node:assert/strict';
import test from 'node:test';
import {
  quietHoursChanged,
  quietHoursDraft,
  quietHoursProblem,
  quietHoursSummary,
  quietHoursTimeZoneOptions,
} from '../src/lib/notification-quiet-hours.js';

void test('an unsaved setting starts off with defaults in the viewer zone', () => {
  const draft = quietHoursDraft(null, 'Europe/London');
  assert.deepEqual(draft, {
    on: false,
    startsAt: '21:00',
    endsAt: '07:00',
    timeZone: 'Europe/London',
  });
  assert.equal(quietHoursChanged(draft, null), false);
  assert.equal(quietHoursProblem(draft), undefined);
  assert.match(quietHoursSummary(null), /off/);
});

void test('a saved setting is edited, validated and compared', () => {
  const saved = {
    startsAt: '22:00',
    endsAt: '06:30',
    timeZone: 'America/New_York',
  };
  const draft = quietHoursDraft(saved, 'UTC');
  assert.equal(draft.on, true);
  assert.equal(quietHoursChanged(draft, saved), false);
  assert.equal(quietHoursChanged({ ...draft, endsAt: '07:00' }, saved), true);
  assert.equal(quietHoursChanged({ ...draft, on: false }, saved), true);
  assert.match(
    quietHoursProblem({ ...draft, endsAt: '22:00' }) ?? '',
    /different/,
  );
  assert.match(quietHoursProblem({ ...draft, startsAt: '' }) ?? '', /time/);
  assert.equal(
    quietHoursSummary(saved),
    'Notification email waits from 22:00 to 06:30 (America/New York).',
  );
});

void test('time zone options include the saved and viewer zones once', () => {
  const options = quietHoursTimeZoneOptions('Asia/Kolkata', 'UTC', [
    'UTC',
    'America/Los_Angeles',
  ]);
  assert.deepEqual(
    options.map((option) => option.id),
    ['America/Los_Angeles', 'Asia/Kolkata', 'UTC'],
  );
  assert.equal(options[0]?.label, 'America/Los Angeles');
});
