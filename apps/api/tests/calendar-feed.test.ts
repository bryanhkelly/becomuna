import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calendarFeedDigest,
  calendarFeedDocument,
  calendarFeedTokenPattern,
  newCalendarFeedToken,
} from '../src/modules/workspaces/calendar-feed.js';

void test('feed tokens are 256-bit, URL safe and stored only as a digest', () => {
  const first = newCalendarFeedToken();
  const second = newCalendarFeedToken();
  const pattern = new RegExp(calendarFeedTokenPattern);
  assert.match(first.token, pattern);
  assert.match(`${first.token}.ics`, pattern);
  assert.notEqual(first.token, second.token);
  assert.match(first.sha256, /^[0-9a-f]{64}$/);
  assert.equal(calendarFeedDigest(first.token), first.sha256);
  assert.doesNotMatch(first.sha256, new RegExp(first.token));
});

void test('feed document is RFC 5545 with escaped, folded text', () => {
  const document = calendarFeedDocument(
    [
      {
        id: 'AAAAAAAA-1111-4111-8111-111111111111',
        title: 'Parents; teachers, and\nfriends',
        sourceKind: 'conference',
        state: 'scheduled',
        organizationName: 'Harbor Academy',
        startsAt: new Date('2026-12-20T15:00:00Z'),
        endsAt: new Date('2026-12-20T15:15:00Z'),
      },
      {
        id: 'bbbbbbbb-1111-4111-8111-111111111111',
        title: 'x'.repeat(200),
        sourceKind: 'supervision',
        state: 'cancelled',
        organizationName: 'Harbor Academy',
        startsAt: new Date('2026-12-21T12:00:00Z'),
        endsAt: new Date('2026-12-21T13:00:00Z'),
      },
      {
        id: 'cccccccc-1111-4111-8111-111111111111',
        title: 'Zero length',
        sourceKind: 'personal',
        state: 'scheduled',
        organizationName: 'Harbor Academy',
        startsAt: new Date('2026-12-22T12:00:00Z'),
        endsAt: new Date('2026-12-22T12:00:00Z'),
      },
      {
        id: 'dddddddd-1111-4111-8111-111111111111',
        title: 'My own appointment',
        sourceKind: 'personal',
        state: 'scheduled',
        organizationName: null,
        startsAt: new Date('2026-12-23T12:00:00Z'),
        endsAt: new Date('2026-12-23T13:00:00Z'),
      },
    ],
    new Date('2026-12-17T00:00:00Z'),
  );
  assert.match(document, /SUMMARY:My own appointment/);
  assert.equal(document.match(/DESCRIPTION:/g)?.length, 2);
  assert.ok(document.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(document.endsWith('END:VCALENDAR\r\n'));
  assert.match(document, /REFRESH-INTERVAL;VALUE=DURATION:PT1H/);
  assert.match(document, /UID:aaaaaaaa-1111-4111-8111-111111111111@becomuna/);
  assert.match(document, /SUMMARY:Parents\\; teachers\\, and friends/);
  assert.match(document, /CATEGORIES:Conference/);
  assert.match(document, /DTSTART:20261220T150000Z/);
  assert.match(document, /STATUS:CANCELLED/);
  assert.doesNotMatch(document, /Zero length/);
  for (const line of document.split('\r\n')) {
    assert.ok(Buffer.byteLength(line) <= 75, line);
  }
});
