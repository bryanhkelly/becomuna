import assert from 'node:assert/strict';
import test from 'node:test';
import {
  credentialStore,
  loadMyLearning,
  type BecomunaClientOptions,
} from '../src/index.js';

const workspace = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  operationId: '22222222-2222-4222-8222-222222222222',
};
const classId = '33333333-3333-4333-8333-333333333333';
const activity = (
  activityId: string,
  unitId: string,
  lessonPosition: number,
  activityPosition: number,
  completedAt: string | null = null,
) => ({ activityId, unitId, lessonPosition, activityPosition, completedAt });
const page = (
  items: ReturnType<typeof activity>[],
  nextCursor: string | null = null,
) => Response.json({ items, nextCursor });

function fixture(
  activityPages: Response[],
  settings: {
    deniedProgress?: boolean;
    tokenChange?: 'classes' | 'progress' | 'activities';
    logout?: boolean;
    transportFailure?: boolean;
  } = {},
) {
  const credentials = credentialStore('actor-a');
  const requests: Request[] = [];
  let index = 0;
  const options: BecomunaClientOptions = {
    baseUrl: 'https://example.org',
    accessToken: credentials.accessToken,
    fetch: (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      assert.equal(request.headers.get('authorization'), 'Bearer actor-a');
      assert.equal(
        request.headers.get('x-becomuna-organization'),
        workspace.organizationId,
      );
      assert.equal(
        request.headers.get('x-becomuna-operation'),
        workspace.operationId,
      );
      const path = new URL(request.url).pathname;
      function changeCredential() {
        credentials.replace(settings.logout ? '' : 'actor-b');
        if (settings.transportFailure) {
          throw new Error('synthetic transport failure');
        }
      }
      if (path.endsWith('/learning-classes')) {
        if (settings.tokenChange === 'classes') changeCredential();
        return Promise.resolve(
          Response.json({ items: [{ id: classId }], nextCursor: null }),
        );
      }
      if (path.endsWith('/learning-progress')) {
        if (settings.tokenChange === 'progress') changeCredential();
        return Promise.resolve(
          settings.deniedProgress
            ? Response.json({}, { status: 403 })
            : Response.json({ completedActivityCount: 1 }),
        );
      }
      assert.ok(path.endsWith('/curriculum/activities'));
      if (settings.tokenChange === 'activities') changeCredential();
      const response =
        activityPages[Math.min(index++, activityPages.length - 1)];
      assert.ok(response);
      return Promise.resolve(response.clone());
    },
  };
  return { options, requests, credentials };
}

void test('learning resume follows lesson and activity order across pages', async () => {
  const { options, requests } = fixture([
    page(
      [
        activity('late', 'u1', 2, 1),
        activity('done', 'u1', 1, 1, '2026-12-01T00:00:00Z'),
      ],
      'next',
    ),
    page([activity('next', 'u1', 1, 2)]),
  ]);
  const result = await loadMyLearning(options, workspace);
  assert.equal(result.complete, true);
  assert.equal(result.items[0]?.resumeActivity?.activityId, 'next');
  assert.deepEqual(
    result.items[0]?.recentCompletions.map((item) => item.activityId),
    ['done'],
  );
  assert.deepEqual(
    requests
      .map((request) => new URL(request.url))
      .filter((url) => url.pathname.endsWith('/activities'))
      .map((url) => url.searchParams.get('cursor')),
    [null, 'next'],
  );
});

void test('learning withholds ambiguous multi-unit resume until ordering is available', async () => {
  const { options } = fixture([
    page([activity('first', 'u1', 1, 1), activity('second', 'u2', 1, 1)]),
  ]);
  const result = await loadMyLearning(options, workspace);
  assert.equal(result.complete, true);
  assert.equal(result.items[0]?.activitiesComplete, true);
  assert.equal(result.items[0]?.resumeActivity, null);
});

void test('repeated learning cursor stops immediately without recommending a resume activity', async () => {
  const { options, requests } = fixture([
    page([activity('first', 'u1', 1, 1)], 'repeat'),
  ]);
  const result = await loadMyLearning(options, workspace);
  assert.equal(result.complete, false);
  assert.equal(result.items[0]?.activitiesComplete, false);
  assert.equal(result.items[0]?.resumeActivity, null);
  assert.deepEqual(
    requests
      .map((request) => new URL(request.url))
      .filter((url) => url.pathname.endsWith('/activities'))
      .map((url) => url.searchParams.get('cursor')),
    [null, 'repeat'],
  );
});

void test('learning page limit never recommends a resume activity from an incomplete collection', async () => {
  const { options, requests } = fixture(
    Array.from({ length: 21 }, (_, i) =>
      page([activity(`activity-${i}`, 'u1', 1, i + 1)], `cursor-${i}`),
    ),
  );
  const result = await loadMyLearning(options, workspace);
  assert.equal(result.complete, false);
  assert.equal(result.items[0]?.activitiesComplete, false);
  assert.equal(result.items[0]?.resumeActivity, null);
  assert.equal(
    requests.filter((request) => request.url.includes('/activities')).length,
    20,
  );
});

void test('unavailable progress is not interpreted as zero or completion', async () => {
  const { options, requests } = fixture([], { deniedProgress: true });
  const result = await loadMyLearning(options, workspace);
  assert.equal(result.complete, false);
  assert.equal(result.items[0]?.progress, null);
  assert.equal(result.items[0]?.resumeActivity, null);
  assert.equal(requests.length, 2);
});

void test('activity denial rejects the entire learning collection', async () => {
  const { options } = fixture([
    page([activity('first', 'u1', 1, 1)], 'next'),
    Response.json({}, { status: 403 }),
  ]);
  await assert.rejects(
    loadMyLearning(options, workspace),
    /Learning activities unavailable/,
  );
});

void test('credential change rejects results and preserves the original request identity', async () => {
  const stages = ['classes', 'progress', 'activities'] as const;
  for (const [index, tokenChange] of stages.entries()) {
    const { options, requests } = fixture(
      [page([activity('first', 'u1', 1, 1)], 'next')],
      { tokenChange },
    );
    await assert.rejects(
      loadMyLearning(options, workspace),
      /Learning workspace changed/,
    );
    assert.equal(requests.length, index + 1);
  }
});

void test('missing learning credential performs no requests', async () => {
  const { options, credentials, requests } = fixture([]);
  credentials.replace('');
  await assert.rejects(
    loadMyLearning(options, workspace),
    /Learning workspace unavailable/,
  );
  assert.equal(requests.length, 0);
});

void test('learning logout rejects even when the last response fails', async () => {
  const { options, requests } = fixture([], {
    tokenChange: 'progress',
    logout: true,
    transportFailure: true,
  });
  await assert.rejects(
    loadMyLearning(options, workspace),
    /Learning workspace changed/,
  );
  assert.equal(requests.length, 2);
});
