import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPersonalCalendar } from '../src/index.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const classId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';

void test('personal calendar carries the Class delivery mode without meeting secrets', async () => {
  const paths: string[] = [];
  const result = await loadPersonalCalendar(
    {
      baseUrl: 'https://api.example.org',
      accessToken: () => 'synthetic-session',
      fetch: (input, init) => {
        const request = new Request(input, init);
        const path = new URL(request.url).pathname;
        paths.push(path);
        if (path === '/api/v1/learning-classes') {
          return Promise.resolve(
            Response.json({
              items: [{ id: classId }],
              nextCursor: null,
            }),
          );
        }
        if (path === `/api/v1/classes/${classId}/schedule`) {
          return Promise.resolve(
            Response.json({
              items: [
              {
                id: sessionId,
                title: 'Learning workshop',
                state: 'scheduled',
                deliveryMode: 'facilitated',
                startsAt: '2026-12-05T12:00:00.000Z',
                endsAt: '2026-12-05T13:00:00.000Z',
              },
            ],
              nextCursor: null,
            }),
          );
        }
        return Promise.resolve(
          Response.json(
            { code: 'not_found', message: 'Not found' },
            { status: 404 },
          ),
        );
      },
    },
    { organizationId },
    ['learning'],
  );
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.id, sessionId);
  assert.equal(result.items[0]?.classId, classId);
  assert.equal(result.items[0]?.deliveryMode, 'facilitated');
  assert.deepEqual(paths, [
    '/api/v1/learning-classes',
    `/api/v1/classes/${classId}/schedule`,
  ]);
  assert.ok(!JSON.stringify(result).includes('pwd='));
});
