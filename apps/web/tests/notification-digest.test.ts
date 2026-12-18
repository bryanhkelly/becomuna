import assert from 'node:assert/strict';
import test from 'node:test';
import {
  digestBody,
  digestChanged,
  digestDraft,
  digestProblem,
  digestSummary,
} from '../src/lib/notification-digest.js';

void test('no schedule means one email per update, with defaults ready', () => {
  const draft = digestDraft(null, 'Europe/London');
  assert.deepEqual(draft, {
    mode: 'immediate',
    sendAt: '08:00',
    weekday: 1,
    timeZone: 'Europe/London',
  });
  assert.equal(digestBody(draft), null);
  assert.equal(digestChanged(draft, null), false);
  assert.equal(digestProblem(draft), undefined);
  assert.equal(digestSummary(null), 'Update email is sent one at a time.');
});

void test('a weekly summary sends its weekday; a daily one does not', () => {
  const weekly = {
    ...digestDraft(null, 'UTC'),
    mode: 'weekly' as const,
    weekday: 5,
  };
  assert.deepEqual(digestBody(weekly), {
    cadence: 'weekly',
    sendAt: '08:00',
    weekday: 5,
    timeZone: 'UTC',
  });
  const daily = { ...weekly, mode: 'daily' as const };
  assert.deepEqual(digestBody(daily), {
    cadence: 'daily',
    sendAt: '08:00',
    timeZone: 'UTC',
  });
  assert.match(digestProblem({ ...daily, sendAt: '' }) ?? '', /time/);
});

void test('a saved schedule is compared and summarized', () => {
  const saved = {
    cadence: 'weekly' as const,
    sendAt: '17:30',
    weekday: 5,
    timeZone: 'America/New_York',
  };
  const draft = digestDraft(saved, 'UTC');
  assert.equal(draft.mode, 'weekly');
  assert.equal(digestChanged(draft, saved), false);
  assert.equal(digestChanged({ ...draft, weekday: 1 }, saved), true);
  assert.equal(digestChanged({ ...draft, mode: 'immediate' }, saved), true);
  assert.equal(
    digestSummary(saved),
    'Update email arrives as one summary every Friday at 17:30 (America/New York).',
  );
  const dailySaved = { ...saved, cadence: 'daily' as const, weekday: null };
  assert.equal(
    digestChanged(digestDraft(dailySaved, 'UTC'), dailySaved),
    false,
  );
  assert.match(digestSummary(dailySaved), /every day at 17:30/);
});
