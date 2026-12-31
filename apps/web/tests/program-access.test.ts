import assert from 'node:assert/strict';
import test from 'node:test';
import { invitationToken, programPath } from '../src/lib/account-start.js';
import { readInvitees } from '../src/lib/invitees.js';

void test('a list of people is read however it was copied', () => {
  assert.deepEqual(
    readInvitees(
      [
        'Maria Lopez, maria@example.org',
        '',
        'James Carter\tjames@example.org',
        '"Ruth Hill" <ruth.hill@example.org>',
        'noah@example.org; Noah Reed',
        'no address here',
        'only@example.org',
      ].join('\r\n'),
    ),
    {
      people: [
        { name: 'Maria Lopez', email: 'maria@example.org' },
        { name: 'James Carter', email: 'james@example.org' },
        { name: 'Ruth Hill', email: 'ruth.hill@example.org' },
        { name: 'Noah Reed', email: 'noah@example.org' },
      ],
      unread: [6, 7],
    },
  );
});

void test('a new account returns to the invitation it came from', () => {
  const token = '0b6f3c1e-1111-4222-8333-444455556666';
  const path = `/program-invitations/${token}`;
  assert.equal(programPath(path), path);
  assert.equal(invitationToken(path), token);
  assert.equal(invitationToken(`/discover/${token}`), undefined);
  assert.equal(programPath('/program-invitations/not-a-token'), undefined);
});
