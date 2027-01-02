import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarFileDocument } from '../src/foundation/calendar-file.js';
import { urlForLog } from '../src/app.js';
import {
  guestEmail,
  inquiryEmail,
  programInvitationEmail,
  referenceEmail,
  type GuestEmailContent,
} from '../src/modules/communications/guest-invitation-dispatch.js';

const content: GuestEmailContent = {
  eventId: 'F9700000-0000-4000-8000-000000000001',
  title: 'Open house',
  preparedAt: '2026-12-27T10:00:00Z',
  startsAt: '2027-01-15T23:00:00Z',
  endsAt: '2027-01-16T00:30:00Z',
  timezone: 'America/New_York',
  organizationName: 'Harbor School',
  organizerName: 'Sam Lee',
};
const token = '10000000-0000-4000-8000-000000000001';
const origin = 'https://app.example.test';

void test('an invitation names the organizer and gives the event time zone', () => {
  const email = guestEmail('invitation', content, 0, token, origin);
  assert.equal(email.subject, 'Invitation: Open house');
  assert.match(
    email.text,
    /^Sam Lee \(Harbor School\) invited you to Open house\./,
  );
  assert.match(email.text, /Friday, January 15, 2027 at 6:00\sPM/);
  assert.ok(email.text.includes(`${origin}/event-invitations/${token}`));
  assert.ok(email.text.includes(`${origin}/unsubscribe/invitations/${token}`));
});

void test('a title cannot add header or body lines', () => {
  const email = guestEmail(
    'update',
    { ...content, title: 'Tour\r\nBcc: x@example.test\u2028Next' },
    1,
    token,
    origin,
  );
  assert.equal(
    email.subject,
    'Updated invitation: Tour Bcc: x@example.test Next',
  );
  assert.ok(!email.text.includes('\nBcc:'));
  assert.ok(!email.attachments[0]?.content.includes('\r\nBcc:'));
});

void test('the calendar file keeps one identity and rises in sequence', () => {
  const file = (kind: 'invitation' | 'cancellation' | 'removal', n: number) =>
    guestEmail(kind, content, n, token, origin).attachments[0]?.content ?? '';
  const first = file('invitation', 0);
  const last = file('cancellation', 2);
  const uid = /UID:(.*)\r\n/;
  assert.equal(uid.exec(first)?.[1], uid.exec(last)?.[1]);
  assert.match(first, /SEQUENCE:0\r\n/);
  assert.match(last, /SEQUENCE:2\r\n/);
  assert.match(first, /STATUS:CONFIRMED/);
  assert.match(last, /STATUS:CANCELLED/);
  assert.match(file('removal', 1), /STATUS:CANCELLED/);
  assert.ok(!last.includes('event-invitations'));
  assert.ok(!first.includes(token));
  assert.equal(first, file('invitation', 0));
});

void test('calendar lines stay within 75 octets', () => {
  const file = calendarFileDocument({
    id: content.eventId,
    title: 'é'.repeat(120),
    startsAt: new Date(content.startsAt),
    endsAt: new Date(content.endsAt),
    preparedAt: new Date(content.preparedAt),
    sequence: 0,
    cancelled: false,
  });
  for (const line of file.split('\r\n'))
    assert.ok(Buffer.byteLength(line) <= 75, line);
});

void test('a reference email names the applicant and cannot be given extra lines', () => {
  const email = referenceEmail(
    'reference_request',
    {
      applicantName: 'Ada\r\nBcc: x@example.test',
      programName: 'Theology',
      organizationName: 'Harbor College',
      refereeName: 'Pastor Lee',
    },
    token,
    origin,
  );
  assert.equal(email.subject, 'Reference for Ada Bcc: x@example.test');
  assert.ok(!email.text.includes('\nBcc:'));
  assert.ok(email.text.includes(`${origin}/application-references/${token}`));
  assert.ok(email.text.includes(`${origin}/unsubscribe/invitations/${token}`));
});

void test('a program invitation carries the note, its last day and no extra lines', () => {
  const invite = (message: string | null) =>
    programInvitationEmail(
      'program_invitation',
      {
        programName: 'Leadership\r\nBcc: x@example.test',
        organizationName: 'Harbor College',
        inviteeName: 'Ana Rivera',
        message,
        timezone: 'America/New_York',
        expiresAt: '2027-01-16T05:00:00Z',
      },
      token,
      origin,
    );
  const email = invite('Come and see.');
  assert.equal(
    email.subject,
    'You are invited to Leadership Bcc: x@example.test',
  );
  assert.ok(!email.text.includes('\nBcc:'));
  assert.match(email.text, /^Hello Ana Rivera,\n/);
  assert.ok(email.text.includes('\n\nCome and see.\n\n'));
  assert.match(email.text, /open through Friday, January 15, 2027\./);
  assert.ok(email.text.includes(`${origin}/program-invitations/${token}`));
  assert.ok(email.text.includes(`${origin}/unsubscribe/invitations/${token}`));
  assert.doesNotMatch(invite(null).text, /null/);
});

void test('the log never keeps an invitation token', () => {
  for (const path of [
    'event-invitations',
    'event-invitation-email-stops',
    'application-references',
    'program-invitations',
  ])
    assert.ok(!urlForLog(`/api/v1/public/${path}/${token}`).includes(token));
  assert.equal(
    urlForLog(`/api/v1/public/event-invitations/${token}/response`),
    '/api/v1/public/event-invitations/[redacted]/response',
  );
});

void test('someone who signed up themselves is not told they were invited', () => {
  const email = guestEmail(
    'invitation',
    { ...content, registered: true },
    0,
    token,
    origin,
  );
  assert.equal(email.subject, 'You signed up: Open house');
  assert.match(email.text, /^You signed up for Open house, by Harbor School\./);
  assert.doesNotMatch(email.text, /invited you/);
});

void test('news about a program says when places close in the time zone of the school, and how to stop', () => {
  const program = {
    programId: 'F9700000-0000-4000-8000-000000000002',
    programTitle: 'Community Health',
    organizationName: 'Harbor School',
    timezone: 'America/New_York',
    closesAt: '2027-01-16T00:30:00Z',
    startsAt: '2027-01-18T15:00:00Z',
    keepInformed: true,
  };
  const closing = inquiryEmail('program_closing', program, token, origin);
  assert.equal(closing.subject, 'Places close soon: Community Health');
  assert.match(closing.text, /closes on Friday, January 15, 2027 at 7:30\sPM/);
  assert.ok(closing.text.includes(`${origin}/unsubscribe/programs/${token}`));
  assert.ok(
    closing.text.includes(`${origin}/public/programs/${program.programId}`),
  );
  const opened = inquiryEmail(
    'program_opened',
    { ...program, closesAt: null },
    token,
    origin,
  );
  assert.doesNotMatch(opened.text, /closes/);
});
