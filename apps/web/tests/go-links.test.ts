import assert from 'node:assert/strict';
import test from 'node:test';
import { goLinkActions, goLinkCodeError } from '../src/lib/go-links.js';

void test('a Go Link offers only the transitions its state allows', () => {
  assert.deepEqual(goLinkActions('active'), ['pause', 'revoke']);
  assert.deepEqual(goLinkActions('paused'), ['resume', 'revoke']);
  assert.deepEqual(goLinkActions('disabled'), []);
});

void test('a Go Link code follows the database rule', () => {
  assert.equal(goLinkCodeError('spring-open_2027'), undefined);
  for (const code of ['short', 'has space', 'a/b-slash', 'x'.repeat(81)]) {
    assert.ok(goLinkCodeError(code), code);
  }
});
