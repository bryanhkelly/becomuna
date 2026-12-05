import assert from 'node:assert/strict';
import test from 'node:test';
import { requirePersonalParticipation } from '../src/modules/workspaces/service.js';

void test('personal participation permits only the authenticated self', () => {
  const actorPersonId = 'person-a';
  assert.doesNotThrow(() =>
    requirePersonalParticipation({
      actorPersonId,
      representedPersonId: actorPersonId,
      grantKind: 'self',
    }),
  );
  for (const grantKind of ['guardian', 'staff', 'self']) {
    assert.throws(() =>
      requirePersonalParticipation({
        actorPersonId,
        representedPersonId: 'person-b',
        grantKind,
      }),
    );
  }
  assert.throws(() =>
    requirePersonalParticipation({
      actorPersonId,
      representedPersonId: actorPersonId,
      grantKind: 'guardian',
    }),
  );
});
