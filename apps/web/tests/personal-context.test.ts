import assert from 'node:assert/strict';
import test from 'node:test';
import { isPersonalContext } from '../src/lib/personal-context.js';

void test('only the actor self context opens the personal history', () => {
  const actor = { personId: 'person-a' };
  assert.equal(
    isPersonalContext({
      actor,
      context: { grantKind: 'self', representedPersonId: 'person-a' },
    }),
    true,
  );
  assert.equal(
    isPersonalContext({
      actor,
      context: { grantKind: 'guardian', representedPersonId: 'person-b' },
    }),
    false,
  );
  assert.equal(
    isPersonalContext({
      actor,
      context: { grantKind: 'self', representedPersonId: 'person-b' },
    }),
    false,
  );
  assert.equal(isPersonalContext(undefined), false);
});
