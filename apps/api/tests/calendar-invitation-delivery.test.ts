import assert from 'node:assert/strict';
import test from 'node:test';
import {
  guestEmail,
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

void test('unbranded HTML provides the same facts and response without unsafe markup', () => {
  const email = guestEmail(
    'invitation',
    {
      ...content,
      title: '<img src=x onerror=alert(1)>',
      organizerName: 'A & B',
    },
    0,
    token,
    origin,
  );
  assert.ok(email.html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(email.html.includes('A &amp; B'));
  assert.ok(!email.html.includes('<img'));
  assert.ok(email.html.includes(`href="${origin}/event-invitations/${token}"`));
  assert.ok(email.html.includes('View details and respond'));
  assert.ok(email.text.includes('View details and respond'));
  assert.ok(email.html.includes('America/New_York'));
  assert.ok(!email.attachments[0]?.content.includes(token));
});

void test('cancelled and withdrawn messages never offer RSVP or promise native calendar removal', () => {
  for (const kind of ['cancellation', 'removal'] as const) {
    const email = guestEmail(kind, content, 1, token, origin);
    assert.ok(!email.html.includes('/event-invitations/'));
    assert.ok(!email.text.includes('/event-invitations/'));
    assert.match(email.text, /remove it from your calendar if necessary/);
    assert.ok(email.html.includes('Stop invitation email'));
  }
});

void test('native delivery uses the canonical revision for every attendee, with a web response fallback', () => {
  const snapshot = {
    revision: 7,
    organizerEmail: 'calendar@example.test',
    attendeeEmail: 'guest@example.test',
    response: 'invited' as const,
  };
  const request = guestEmail('update', content, 42, token, origin, snapshot);
  const cancel = guestEmail('removal', content, 99, token, origin, snapshot);
  assert.ok(request.attachments[0]);
  assert.ok(cancel.attachments[0]);
  assert.match(request.attachments[0].contentType, /method=REQUEST$/);
  assert.match(request.attachments[0].content, /METHOD:REQUEST/);
  assert.match(request.attachments[0].content, /SEQUENCE:7/);
  assert.match(cancel.attachments[0].contentType, /method=CANCEL$/);
  assert.match(cancel.attachments[0].content, /SEQUENCE:7/);
  assert.match(cancel.attachments[0].content, /STATUS:CANCELLED/);
  assert.ok(request.text.includes(`${origin}/event-invitations/${token}`));
  assert.ok(!request.attachments[0].content.includes(token));
  assert.match(
    request.text,
    /Respond in your calendar if it supports invitations/,
  );
  assert.doesNotMatch(cancel.text, /View details and respond/);
  assert.deepEqual(
    request,
    guestEmail('update', content, 42, token, origin, snapshot),
  );
});

void test('the default mode and self-registration do not ask for native scheduling replies', () => {
  const snapshot = {
    revision: 7,
    organizerEmail: 'calendar@example.test',
    attendeeEmail: 'guest@example.test',
    response: 'accepted' as const,
  };
  const fallback = guestEmail('invitation', content, 4, token, origin);
  const registration = guestEmail(
    'invitation',
    { ...content, registered: true },
    4,
    token,
    origin,
    snapshot,
  );
  for (const email of [fallback, registration]) {
    assert.ok(email.attachments[0]);
    assert.match(email.attachments[0].contentType, /method=PUBLISH$/);
    assert.doesNotMatch(email.attachments[0].content, /ATTENDEE|ORGANIZER/);
  }
  assert.match(registration.subject, /^You signed up/);
  assert.ok(registration.attachments[0]);
  assert.match(registration.attachments[0].content, /SEQUENCE:7/);
});
