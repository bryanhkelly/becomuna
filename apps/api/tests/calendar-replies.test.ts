import assert from 'node:assert/strict';
import test from 'node:test';
import {
  processCalendarReply,
  type AuthenticatedCalendarReply,
  type CalendarReplyCommand,
} from '../src/modules/communications/calendar-replies.js';

const eventId = 'f9700000-0000-4000-8000-000000000001';
const configured = {
  provider: 'test',
  accountId: 'account-one',
  organizerEmail: 'calendar@example.test',
};
const calendar = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'METHOD:REPLY',
  'BEGIN:VEVENT',
  `UID:${eventId}@becomuna`,
  'SEQUENCE:3',
  'DTSTAMP:20270102T120000Z',
  'ORGANIZER:mailto:calendar@example.test',
  'ATTENDEE;PARTSTAT=ACCEPTED:mailto:guest@example.test',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');
const envelope: AuthenticatedCalendarReply = {
  provider: configured.provider,
  accountId: configured.accountId,
  eventId: 'delivery-one',
  receivedAt: '2027-01-02T12:01:00Z',
  verifiedSender: 'GUEST@example.test',
  recipient: 'calendar@example.test',
  calendar,
};

void test('authenticated reply reaches the atomic repository with normalized identity', async () => {
  const commands: CalendarReplyCommand[] = [];
  const result = await processCalendarReply(envelope, configured, {
    apply(command) {
      commands.push(command);
      return Promise.resolve('applied');
    },
  });
  assert.equal(result, 'applied');
  assert.deepEqual(commands, [
    {
      eventId,
      revision: 3,
      repliedAt: '2027-01-02T12:00:00.000Z',
      organizerEmail: 'calendar@example.test',
      attendeeEmail: 'guest@example.test',
      response: 'accepted',
      provider: 'test',
      accountId: 'account-one',
      providerEventId: 'delivery-one',
      receivedAt: '2027-01-02T12:01:00.000Z',
    },
  ]);
});

void test('unverified sender, wrong envelope recipient, account, organizer and malformed replies never mutate', async () => {
  const invalid = [
    { verifiedSender: null },
    { verifiedSender: 'other@example.test' },
    { recipient: 'other@example.test' },
    { provider: 'other' },
    { accountId: 'account-two' },
    { eventId: '' },
    { receivedAt: 'invalid' },
    { receivedAt: '2027-01-02T11:00:00Z' },
    {
      calendar: calendar.replace(
        'ORGANIZER:mailto:calendar',
        'ORGANIZER:mailto:other',
      ),
    },
    { calendar: calendar.replace('METHOD:REPLY', 'METHOD:REQUEST') },
    { calendar: 'x'.repeat(65537) },
  ];
  for (const patch of invalid) {
    assert.equal(
      await processCalendarReply({ ...envelope, ...patch }, configured, {
        apply() {
          assert.fail('unauthorized reply reached mutation');
        },
      }),
      'ignored',
    );
  }
});

void test('durable duplicate and stale or closed results are propagated rather than retried', async () => {
  for (const result of ['duplicate', 'ignored'] as const) {
    assert.equal(
      await processCalendarReply(envelope, configured, {
        apply: () => Promise.resolve(result),
      }),
      result,
    );
  }
});
