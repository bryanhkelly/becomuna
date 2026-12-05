import assert from 'node:assert/strict';
import test from 'node:test';
import type { PersonalCalendarEvent } from '@becomuna/sdk';
import {
  calendarEventPath,
  findCalendarEvent,
  calendarEventDestination,
} from '../src/lib/calendar-navigation.js';

const event: PersonalCalendarEvent = {
  id: 'd78f707d-61fd-4989-a871-c6ae4a3a1f98',
  classId: 'd78f707d-61fd-4989-a871-c6ae4a3a1f99',
  source: 'learning',
  state: 'scheduled',
  title: 'Workshop',
  startsAt: '2026-12-05T16:00:00Z',
  endsAt: '2026-12-05T17:00:00Z',
};

void test('event deep links resolve only within the returned scoped collection', () => {
  assert.equal(calendarEventPath(event), '/calendar/learning/' + event.id);
  assert.equal(findCalendarEvent([event], 'learning', event.id), event);
  assert.equal(findCalendarEvent([event], 'conference', event.id), undefined);
  assert.equal(findCalendarEvent([], 'learning', event.id), undefined);
  assert.equal(findCalendarEvent([event], 'learning', 'invalid'), undefined);
});

void test('event links use authorized record identity rather than inferred context', () => {
  assert.equal(
    calendarEventDestination(event).href,
    '/classes/' + event.classId,
  );
  assert.equal(
    calendarEventDestination({ ...event, source: 'facilitation' }).href,
    '/sessions/' + event.id,
  );
  assert.equal(
    calendarEventDestination({ ...event, source: 'conference' }).href,
    '/conferences',
  );
});
