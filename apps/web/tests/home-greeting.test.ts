import assert from 'node:assert/strict';
import test from 'node:test';
import { homeGreeting } from '../src/lib/home-greeting.js';

const now = new Date('2026-12-30T01:30:00Z');

void test('the greeting and date follow the chosen time zone', () => {
  assert.deepEqual(
    homeGreeting(
      'Ada',
      { locale: 'en-US', timeZone: 'America/Los_Angeles' },
      now,
    ),
    { greeting: 'Good afternoon, Ada.', date: 'Tuesday, December 29' },
  );
  assert.deepEqual(
    homeGreeting('Ada', { locale: 'en-US', timeZone: 'Europe/London' }, now),
    { greeting: 'Good morning, Ada.', date: 'Wednesday, December 30' },
  );
});

void test('a missing name leaves a plain greeting', () => {
  assert.equal(
    homeGreeting(undefined, { timeZone: 'Asia/Tokyo' }, now).greeting,
    'Good morning.',
  );
});
