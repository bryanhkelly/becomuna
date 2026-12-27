import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guestStatus, typedEmail } from '../src/lib/event-guest-text.js';

void test('only a complete address counts as an email address', () => {
  assert.equal(typedEmail(' Ana@Example.Test '), 'ana@example.test');
  for (const value of ['Ana', 'ana@', 'ana@example', 'a b@example.test', ''])
    assert.equal(typedEmail(value), undefined, value);
});

void test('an unanswered guest shows what happened to the email', () => {
  const guest = {
    id: '1',
    email: 'ana@example.test',
    responseState: 'invited',
    respondedAt: null,
    emailState: 'waiting',
  } as const;
  assert.equal(guestStatus(guest), 'Emailed when published');
  assert.equal(
    guestStatus({ ...guest, emailState: 'not_delivered' }),
    'Email not delivered',
  );
  assert.equal(
    guestStatus({ ...guest, responseState: 'accepted' }),
    'Accepted',
  );
});
