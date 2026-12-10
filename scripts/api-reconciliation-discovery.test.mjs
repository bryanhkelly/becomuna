// Stage 0 consumer evidence; no server, database, provider, or live credentials.
import assert from 'node:assert/strict';
import test from 'node:test';
import { discoverWorkspace } from '../packages/sdk/src/discovery.ts';

const organizationId = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const siteId = '33333333-3333-4333-8333-333333333333';
const input = { organizationId, operationId, siteId, query: 'North', kinds: ['site'] };
const expectedHeaders = {
  'x-becomuna-organization': organizationId,
  'x-becomuna-operation': operationId,
  'x-becomuna-site': siteId,
};
const page = (items, nextCursor = null) => ({ data: { items, nextCursor }, response: { status: 200 } });
const denied = (status) => ({ response: { status } });
const site = (id, name = 'North Hall') => ({ id, name });
const ids = (result) => result.items.map((item) => item.id);

test('all pages retain original scope; duplicate records and kinds collapse', async () => {
  const cursors = [];
  const mutable = { ...input, kinds: ['site', 'site'] };
  const result = await discoverWorkspace({ GET: async (path, { params }) => {
    assert.equal(path, '/api/v1/organizations/{organizationId}/sites');
    assert.deepEqual(params.header, expectedHeaders);
    assert.deepEqual(params.path, { organizationId });
    cursors.push(params.query.cursor ?? null);
    if (cursors.length === 1) {
      mutable.siteId = 'changed';
      mutable.kinds.push('program');
      return page([site('one')], 'next');
    }
    return page([site('one'), site('two', 'North'), site('excluded', 'South')]);
  } }, mutable);
  assert.deepEqual(cursors, [null, 'next']);
  assert.deepEqual(ids(result), ['two', 'one']);
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'complete' }]);
});

test('a later denied page discards previously returned hits from that source', async () => {
  for (const status of [401, 403, 404]) {
    let calls = 0;
    const result = await discoverWorkspace({ GET: async () => ++calls === 1 ? page([site('private')], 'next') : denied(status) }, input);
    assert.equal(calls, 2);
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.sources, [{ kind: 'site', state: 'restricted' }]);
  }
});

test('a later unavailable page discards previous hits and reports unavailability', async () => {
  let calls = 0;
  const result = await discoverWorkspace({ GET: async () => {
    if (++calls === 1) return page([site('partial')], 'next');
    throw new Error('synthetic transport failure');
  } }, input);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'unavailable' }]);
});

test('a repeated continuation terminates as truncated rather than complete', async () => {
  let calls = 0;
  const result = await discoverWorkspace({ GET: async () => page([site(String(++calls))], 'repeat') }, { ...input, maxPagesPerKind: 10 });
  assert.equal(calls, 2);
  assert.deepEqual(ids(result), ['1', '2']);
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'truncated' }]);
});

test('abort during the final page prevents returning prior or final hits', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(discoverWorkspace({ GET: async (_path, options) => {
    assert.equal(options.signal, controller.signal);
    if (++calls === 1) return page([site('first')], 'next');
    controller.abort();
    return page([site('last')]);
  } }, { ...input, signal: controller.signal }), /Discovery cancelled/);
  assert.equal(calls, 2);
});

test('pre-aborted request performs no reads', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(discoverWorkspace({ GET: async () => { calls += 1; return page([]); } }, { ...input, signal: controller.signal }), /Discovery cancelled/);
  assert.equal(calls, 0);
});

test('mutable principal transport must not mix actors in one result', { todo: 'AR-06: helper currently requires caller-owned principal binding/cancellation; review before activation' }, async () => {
  let principal = 'first';
  const result = await discoverWorkspace({ GET: async () => {
    if (principal === 'first') {
      principal = 'second';
      return page([site('first-actor')], 'next');
    }
    return page([site('second-actor')]);
  } }, input);
  assert.ok(!(ids(result).includes('first-actor') && ids(result).includes('second-actor')), 'mixed synthetic principal results');
});
