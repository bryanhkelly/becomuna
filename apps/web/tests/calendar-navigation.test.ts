import assert from 'node:assert/strict';
import test from 'node:test';
import type { PersonalCalendarEvent } from '@becomuna/sdk';
import {
  calendarEntryKey,
  calendarEntryPath,
  findCalendarEntry,
  workspaceCalendarEntry,
  calendarEventDestination,
  calendarRelatedLinks,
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

void test('entry deep links resolve only within the returned scoped entries', () => {
  const entry = { id: 'learning:' + event.id, date: '2026-12-05' };
  assert.equal(calendarEntryPath(entry.id), '/calendar/learning/' + event.id);
  const key = calendarEntryKey('learning', event.id);
  assert.equal(findCalendarEntry([entry], key, entry.date), entry);
  assert.equal(
    findCalendarEntry([entry], calendarEntryKey('conference', event.id), ''),
    undefined,
  );
  assert.equal(findCalendarEntry([], key, entry.date), undefined);
  assert.equal(calendarEntryKey('learning', 'invalid'), undefined);
  const days = [
    { id: 'observance:' + event.id + '@2026-12-21', date: '2026-12-21' },
    { id: 'observance:' + event.id + '@2026-12-22', date: '2026-12-22' },
  ];
  assert.equal(
    calendarEntryPath(days[1]!.id),
    '/calendar/observance/' + event.id,
  );
  assert.equal(
    findCalendarEntry(days, 'observance:' + event.id, '2026-12-22'),
    days[1],
  );
});

void test('event links use authorized record identity rather than inferred context', () => {
  assert.equal(
    calendarEventDestination(event)?.href,
    '/classes/' + event.classId,
  );
  assert.equal(
    calendarEventDestination({ ...event, source: 'facilitation' })?.href,
    '/sessions/' + event.id,
  );
  assert.equal(
    calendarEventDestination({ ...event, source: 'conference' })?.href,
    '/conferences?conference=' + event.id,
  );
  assert.equal(
    calendarEventDestination({ ...event, source: 'due' })?.href,
    `/learning/classes/${event.classId}?view=assignments&assignment=${event.id}`,
  );
});

void test('timed workspace occurrences sit on the hour grid; due dates do not', () => {
  const start = new Date(2026, 11, 5, 9, 15);
  const end = new Date(2026, 11, 5, 10, 45);
  const timed = workspaceCalendarEntry(
    { ...event, startsAt: start.toISOString(), endsAt: end.toISOString() },
    'Class session',
  );
  assert.equal(timed.startMinute, 9 * 60 + 15);
  assert.equal(timed.endMinute, 10 * 60 + 45);
  const due = workspaceCalendarEntry(
    {
      ...event,
      source: 'due',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
    },
    'Due date',
  );
  assert.equal('startMinute' in due, false);
});

void test('a class session leads to the rest of its work', () => {
  const view = (as: string, tab: string) =>
    `/${as}/classes/${event.classId}?view=${tab}`;
  assert.deepEqual(
    calendarRelatedLinks(event).map((link) => link.href),
    [
      view('learning', 'curriculum'),
      view('learning', 'assignments'),
      `/messages?classId=${event.classId}`,
      '/learning/attendance',
    ],
  );
  const teaching = { ...event, source: 'teaching' as const };
  assert.deepEqual(
    calendarRelatedLinks(teaching).map((link) => link.label),
    ['Learners', 'Class materials', 'Assignments', 'Class messages'],
  );
  assert.equal(
    calendarRelatedLinks(teaching, { administers: true }).at(-1)?.href,
    `/classes/${event.classId}`,
  );
  assert.deepEqual(calendarRelatedLinks({ ...event, source: 'due' }), []);
});
