import assert from 'node:assert/strict';
import test from 'node:test';
import {
  credentialStore,
  loadClassroomConnect,
  loadDependentGrades,
  loadGuardianWorkspace,
  loadLearnerClasswork,
  loadMyLearning,
  loadPersonalCalendar,
  loadTeacherReviewQueue,
  type BecomunaClientOptions,
} from '../src/index.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const classId = '22222222-2222-4222-8222-222222222222';
const learnerId = '33333333-3333-4333-8333-333333333333';
const workspace = { organizationId };
const input = { organizationId, classId };

const loaders: Record<
  string,
  (options: BecomunaClientOptions) => Promise<unknown>
> = {
  learning: (options) => loadMyLearning(options, workspace),
  calendar: (options) =>
    loadPersonalCalendar(
      options,
      { organizationId, operationId: classId },
      ['learning'],
      { startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z' },
    ),
  classwork: (options) => loadLearnerClasswork(options, input),
  review: (options) => loadTeacherReviewQueue(options, input),
  family: (options) => loadGuardianWorkspace(options, organizationId),
  dependent: (options) => loadDependentGrades(options, { ...input, learnerId }),
  classroom: (options) => loadClassroomConnect(options, organizationId),
};

for (const [name, load] of Object.entries(loaders)) {
  void test(`${name} stops reading after logout or credential replacement`, async () => {
    for (const next of ['', 'actor-b']) {
      const credentials = credentialStore('actor-a');
      const requests: Request[] = [];
      await assert.rejects(
        load({
          baseUrl: 'https://api.example.org',
          accessToken: credentials.accessToken,
          fetch: (input, init) => {
            requests.push(new Request(input, init));
            credentials.replace(next);
            return Promise.resolve(
              Response.json({ items: [], nextCursor: 'next-page' }),
            );
          },
        }),
        /workspace changed/,
      );
      assert.equal(requests.length, 1);
      assert.equal(requests[0]?.headers.get('authorization'), 'Bearer actor-a');
    }
  });

  void test(`${name} rejects a changed workspace with the same credential`, async () => {
    let scope = 'actor:grant:organization:operation:site';
    let requests = 0;
    await assert.rejects(
      load({
        baseUrl: 'https://api.example.org',
        accessToken: () => 'actor-a',
        scopeKey: () => scope,
        fetch: () => {
          requests += 1;
          scope = 'actor:other-grant:organization:operation:site';
          return Promise.resolve(
            Response.json({ items: [], nextCursor: 'next-page' }),
          );
        },
      }),
      /workspace changed/,
    );
    assert.equal(requests, 1);
  });

  void test(`${name} performs no reads without a starting credential`, async () => {
    let requests = 0;
    await assert.rejects(
      load({
        baseUrl: 'https://api.example.org',
        accessToken: () => undefined,
        fetch: () => {
          requests += 1;
          return Promise.resolve(
            Response.json({ items: [], nextCursor: null }),
          );
        },
      }),
      /unavailable/i,
    );
    assert.equal(requests, 0);
  });
}
