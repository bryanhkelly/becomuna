// Stage 0: execute actual service logic with synthetic boundary dependencies.
// No database, HTTP, or persisted authorization acceptance is implied.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const source = readFileSync(new URL('../apps/api/src/modules/communications/internal-messaging-service.ts', import.meta.url), 'utf8');
const start = source.indexOf('export type Page =');
assert.ok(start >= 0);
const service = stripTypeScriptTypes(source.slice(start)).replace('export function createInternalMessagingService', 'function createInternalMessagingService');
const build = new Function('withActor', 'ApiError', 'requireMutationReceipt', 'deterministicId', 'repository', 'instant', 'pageInput', 'pageOf', service + '\nreturn createInternalMessagingService;');
class ApiError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}
function fixture(mode = 'exact') {
  const calls = [];
  const actor = { actorPersonId: 'actor-a', sessionId: 'session-a', digest: 'synthetic-digest' };
  const sql = {};
  const db = {};
  const result = (id) => ({ rows: mode === 'missing' ? [] : [{ id: mode === 'wrong' ? 'foreign' : id }] });
  const repository = {
    postMessage: async (...args) => { calls.push(['post', ...args]); return result(args[2]); },
    markRead: async (...args) => { calls.push(['read', ...args]); return result(args[2]); },
    hideMessage: async (...args) => { calls.push(['hide', ...args]); return result(args[2]); },
  };
  const create = build(async (database, credential, readOnly, work) => {
    assert.equal(database, db);
    assert.equal(credential, 'credential');
    assert.equal(readOnly, false);
    return work(sql, actor);
  }, ApiError, (actual, expected, options) => {
    assert.equal(options.exact, true);
    if (actual !== expected) throw options.failure;
    return expected;
  }, (parts) => JSON.stringify(parts), repository);
  return { service: create(db), calls, actor, sql };
}
const post = { body: 'Synthetic message', replyToId: 'parent', idempotencyKey: 'retry-key' };

test('posting derives actor and thread scoped identity and forwards reply target', async () => {
  const f = fixture();
  const first = await f.service.post('credential', 'thread-a', post);
  const second = await f.service.post('credential', 'thread-a', post);
  assert.deepEqual(first, second);
  const expected = JSON.stringify(['internal-message', 'actor-a', 'thread-a', 'retry-key']);
  assert.equal(first.messageId, expected);
  assert.deepEqual(f.calls[0], ['post', f.sql, ['session-a', 'synthetic-digest', 'thread-a'], expected, JSON.stringify(['internal-message-sent', expected]), post.body, 'parent']);
  f.actor.actorPersonId = 'actor-b';
  assert.notEqual((await f.service.post('credential', 'thread-a', post)).messageId, expected);
  assert.notEqual((await f.service.post('credential', 'thread-b', post)).messageId, expected);
});

test('posting without a reply target passes null to the repository', async () => {
  const f = fixture();
  await f.service.post('credential', 'thread-a', { body: 'Text', idempotencyKey: 'key' });
  assert.equal(f.calls[0].at(-1), null);
});

test('read receipt is tied to the exact requested message and thread', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.read('credential', 'thread-a', 'message-a'), { messageId: 'message-a' });
  assert.deepEqual(f.calls[0], ['read', f.sql, ['session-a', 'synthetic-digest', 'thread-a'], 'message-a']);
});

test('moderation carries actor, thread, message, reason and idempotency identity', async () => {
  const f = fixture();
  assert.deepEqual(await f.service.hide('credential', 'thread-a', 'message-a', { reason: 'Synthetic moderation', idempotencyKey: 'key' }), { messageId: 'message-a' });
  assert.deepEqual(f.calls[0], ['hide', f.sql, ['session-a', 'synthetic-digest', 'thread-a'], 'message-a', JSON.stringify(['internal-message-moderation', 'actor-a', 'thread-a', 'key']), 'Synthetic moderation']);
});

test('all mutation paths reject missing or mismatched repository receipts', async () => {
  for (const mode of ['missing', 'wrong']) {
    const f = fixture(mode);
    const invalid = { statusCode: 503, code: 'unavailable' };
    await assert.rejects(f.service.post('credential', 'thread-a', post), invalid);
    await assert.rejects(f.service.read('credential', 'thread-a', 'message-a'), invalid);
    await assert.rejects(f.service.hide('credential', 'thread-a', 'message-a', { reason: 'Synthetic moderation', idempotencyKey: 'key' }), invalid);
  }
});
