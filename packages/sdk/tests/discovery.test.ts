import assert from 'node:assert/strict';
import test from 'node:test';
import {
  credentialStore,
  discoverWorkspace,
  type BecomunaClientOptions,
  type DiscoveryQuery,
} from '../src/index.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const siteId = '33333333-3333-4333-8333-333333333333';
const input: DiscoveryQuery = {
  organizationId,
  operationId,
  siteId,
  query: 'North',
  kinds: ['site'],
};
const site = (id: string, name = 'North Hall') => ({ id, name });
const page = (
  items: ReturnType<typeof site>[],
  nextCursor: string | null = null,
) => Response.json({ items, nextCursor });

function setup(handler: (request: Request) => Response | Promise<Response>) {
  const credentials = credentialStore('first');
  const requests: Request[] = [];
  const options: BecomunaClientOptions = {
    baseUrl: 'https://example.org',
    accessToken: credentials.accessToken,
    fetch: async (input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      requests.push(request);
      return handler(request);
    },
  };
  return { credentials, requests, options };
}

void test('discovery snapshots scope and deduplicates bounded pages', async () => {
  const mutable: DiscoveryQuery = { ...input, kinds: ['site', 'site'] };
  let calls = 0;
  const { options, requests } = setup(() => {
    if (++calls === 1) {
      mutable.siteId = 'changed';
      mutable.kinds = ['program'];
      return page([site('one')], 'next');
    }
    return page([site('one'), site('two', 'North'), site('excluded', 'South')]);
  });
  const result = await discoverWorkspace(options, mutable);
  assert.deepEqual(
    result.items.map((hit) => hit.id),
    ['two', 'one'],
  );
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'complete' }]);
  assert.equal(requests.length, 2);
  assert.deepEqual(
    requests.map((request) => new URL(request.url).searchParams.get('cursor')),
    [null, 'next'],
  );
  for (const request of requests) {
    assert.equal(request.headers.get('authorization'), 'Bearer first');
    assert.equal(
      request.headers.get('x-becomuna-organization'),
      organizationId,
    );
    assert.equal(request.headers.get('x-becomuna-operation'), operationId);
    assert.equal(request.headers.get('x-becomuna-site'), siteId);
  }
});

void test('later denied pages discard earlier results from that source', async () => {
  for (const status of [401, 403, 404]) {
    let calls = 0;
    const { options } = setup(() =>
      ++calls === 1
        ? page([site('private')], 'next')
        : Response.json({}, { status }),
    );
    const result = await discoverWorkspace(options, input);
    assert.equal(calls, 2);
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.sources, [{ kind: 'site', state: 'restricted' }]);
  }
});

void test('later transport failure discards partial results', async () => {
  let calls = 0;
  const { options } = setup(() => {
    if (++calls === 1) return page([site('partial')], 'next');
    throw new Error('synthetic transport failure');
  });
  const result = await discoverWorkspace(options, input);
  assert.deepEqual(result.items, []);
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'unavailable' }]);
});

void test('repeated cursor is truncated rather than complete', async () => {
  let calls = 0;
  const { options } = setup(() => page([site(String(++calls))], 'repeat'));
  const result = await discoverWorkspace(options, {
    ...input,
    maxPagesPerKind: 10,
  });
  assert.equal(calls, 2);
  assert.deepEqual(
    result.items.map((hit) => hit.id),
    ['1', '2'],
  );
  assert.deepEqual(result.sources, [{ kind: 'site', state: 'truncated' }]);
});

void test('abort during final page rejects the entire search', async () => {
  const controller = new AbortController();
  let calls = 0;
  const { options, requests } = setup(() => {
    if (++calls === 1) return page([site('first')], 'next');
    controller.abort();
    return page([site('last')]);
  });
  await assert.rejects(
    discoverWorkspace(options, { ...input, signal: controller.signal }),
    /Discovery cancelled/,
  );
  assert.equal(requests.length, 2);
});

void test('pre-aborted search and missing credential perform no reads', async () => {
  const controller = new AbortController();
  controller.abort();
  const { options, requests, credentials } = setup(() => page([]));
  await assert.rejects(
    discoverWorkspace(options, { ...input, signal: controller.signal }),
    /Discovery cancelled/,
  );
  credentials.replace('');
  await assert.rejects(
    discoverWorkspace(options, input),
    /Discovery unavailable/,
  );
  assert.equal(requests.length, 0);
});

void test('credential change discards all results before next page or source', async () => {
  for (const cursor of ['next', null]) {
    const { options, requests, credentials } = setup(() => {
      credentials.replace('second');
      return page([site('first-actor')], cursor);
    });
    await assert.rejects(
      discoverWorkspace(options, { ...input, kinds: ['site', 'program'] }),
      /Discovery cancelled/,
    );
    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.headers.get('authorization'), 'Bearer first');
  }
});

void test('logout on the final page or transport failure rejects all results', async () => {
  for (const fail of [false, true]) {
    const { options, requests, credentials } = setup(() => {
      credentials.replace('');
      if (fail) throw new Error('synthetic transport failure');
      return page([site('private')]);
    });
    await assert.rejects(
      discoverWorkspace(options, input),
      /Discovery cancelled/,
    );
    assert.equal(requests.length, 1);
  }
});
