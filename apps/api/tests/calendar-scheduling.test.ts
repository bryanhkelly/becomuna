import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calendarSchedulingDocument,
  parseCalendarReply,
  type CalendarSchedulingEvent,
} from '../src/foundation/calendar-scheduling.js';
import { calendarFileDocument } from '../src/foundation/calendar-file.js';

const event: CalendarSchedulingEvent = {
  id: 'F9700000-0000-4000-8000-000000000001',
  title: 'Open house',
  preparedAt: new Date('2027-01-02T12:00:00Z'),
  startsAt: new Date('2027-01-15T23:00:00Z'),
  endsAt: new Date('2027-01-16T00:30:00Z'),
  revision: 3,
  organizerEmail: 'calendar@example.test',
  attendeeEmail: 'guest@example.test',
  method: 'REQUEST',
  response: 'invited',
};

void test('a scheduling request and cancellation share the published UID', () => {
  const published = calendarFileDocument({
    ...event,
    sequence: 0,
    cancelled: false,
  });
  const request = calendarSchedulingDocument(event);
  const cancel = calendarSchedulingDocument({
    ...event,
    revision: 4,
    method: 'CANCEL',
  });
  const uid = /UID:(.*)\r\n/;
  assert.equal(uid.exec(published)?.[1], uid.exec(request.content)?.[1]);
  assert.equal(uid.exec(cancel.content)?.[1], uid.exec(request.content)?.[1]);
  assert.match(request.contentType, /method=REQUEST$/);
  assert.match(request.content, /METHOD:REQUEST\r\n/);
  assert.match(request.content, /SEQUENCE:3\r\n/);
  assert.match(request.content, /ORGANIZER:mailto:calendar@example.test/);
  const unfolded = request.content.replace(/\r\n[ \t]/g, '');
  assert.match(
    unfolded,
    /ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:guest@example.test/,
  );
  assert.match(cancel.contentType, /method=CANCEL$/);
  assert.match(cancel.content, /STATUS:CANCELLED\r\n/);
  assert.match(cancel.content, /SEQUENCE:4\r\n/);
  assert.doesNotMatch(cancel.content, /RSVP=TRUE/);
  assert.equal(request.content, calendarSchedulingDocument(event).content);
});

void test('a scheduling payload rejects injection and folds UTF-8 text', () => {
  assert.throws(() =>
    calendarSchedulingDocument({
      ...event,
      attendeeEmail: 'guest@example.test\r\nATTENDEE:mailto:bad@example.test',
    }),
  );
  assert.throws(() =>
    calendarSchedulingDocument({
      ...event,
      attendeeEmail: 'guest@example.test\n',
    }),
  );
  assert.throws(() => calendarSchedulingDocument({ ...event, revision: -1 }));
  const file = calendarSchedulingDocument({
    ...event,
    title: 'é'.repeat(130) + '\r\nATTENDEE:mailto:bad@example.test',
    description: 'One; two, three',
    location: 'Room A',
  });
  for (const line of file.content.split('\r\n')) {
    assert.ok(Buffer.byteLength(line) <= 75);
  }
  assert.equal(file.content.match(/\r\nATTENDEE:/g)?.length ?? 0, 0);
  assert.match(file.content, /DESCRIPTION:One\\; two\\, three/);
  assert.match(file.content, /LOCATION:Room A/);
});

function reply(status = 'ACCEPTED', extra = '') {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'METHOD:REPLY',
    'BEGIN:VEVENT',
    `UID:${event.id.toLowerCase()}@becomuna`,
    'SEQUENCE:3',
    'DTSTAMP:20270102T120000Z',
    'ORGANIZER;CN="Calendar: Office":mailto:calendar@example.test',
    `ATTENDEE;CN="Guest; Smith";PARTSTAT=${status}:mailto:guest@example.test`,
    extra,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

void test('native replies decode accepted, tentative and declined', () => {
  for (const [partstat, response] of [
    ['ACCEPTED', 'accepted'],
    ['TENTATIVE', 'tentative'],
    ['DECLINED', 'declined'],
  ] as const) {
    const parsed = parseCalendarReply(reply(partstat));
    assert.deepEqual(parsed, {
      eventId: event.id.toLowerCase(),
      revision: 3,
      repliedAt: '2027-01-02T12:00:00.000Z',
      organizerEmail: event.organizerEmail,
      attendeeEmail: event.attendeeEmail,
      response,
    });
  }
  assert.equal(
    parseCalendarReply(reply().replace('PARTSTAT=', '\r\n PARTSTAT=')).response,
    'accepted',
  );
});

void test('unsupported and ambiguous reply messages are rejected', () => {
  for (const content of [
    reply('DELEGATED'),
    reply('ACCEPTED', 'ATTENDEE;PARTSTAT=DECLINED:mailto:other@example.test'),
    reply('ACCEPTED', 'SEQUENCE:4'),
    reply('ACCEPTED', 'DTSTAMP:20270103T120000Z'),
    reply().replace('DTSTAMP:20270102T120000Z\r\n', ''),
    reply().replace('20270102T120000Z', '20270230T120000Z'),
    reply('ACCEPTED', 'RECURRENCE-ID:20270115T230000Z'),
    reply().replace('METHOD:REPLY', 'METHOD:REQUEST'),
    reply().replace('PARTSTAT=ACCEPTED', 'PARTSTAT=ACCEPTED;PARTSTAT=DECLINED'),
    reply().replace('SEQUENCE:3', 'SEQUENCE:-1'),
    reply().replace('@becomuna', '@other'),
    reply().replace('END:VCALENDAR', 'BEGIN:VEVENT\r\nEND:VCALENDAR'),
    'x'.repeat(65_537),
  ]) {
    assert.throws(() => parseCalendarReply(content));
  }
});
