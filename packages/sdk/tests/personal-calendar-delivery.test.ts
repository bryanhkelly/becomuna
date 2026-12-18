import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPersonalCalendar } from '../src/index.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const operationId = '44444444-4444-4444-8444-444444444444';
const classId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const bookingId = '55555555-5555-4555-8555-555555555555';
const range = {
  startsAt: '2026-12-01T00:00:00.000Z',
  endsAt: '2027-03-01T00:00:00.000Z',
};

void test('workspace calendar reads one server range and keeps Class delivery', async () => {
  const urls: URL[] = [];
  const result = await loadPersonalCalendar(
    {
      baseUrl: 'https://api.example.org',
      accessToken: () => 'synthetic-session',
      fetch: (input, init) => {
        const request = new Request(input, init);
        urls.push(new URL(request.url));
        return Promise.resolve(
          Response.json({
            items: [
              {
                id: '66666666-6666-4666-8666-666666666666',
                recordId: bookingId,
                eventId: '77777777-7777-4777-8777-777777777777',
                source: 'conference',
                classId: null,
                deliveryMode: null,
                title: 'Family conference',
                state: 'booked',
                startsAt: '2026-12-06T12:00:00.000Z',
                endsAt: '2026-12-06T12:15:00.000Z',
              },
              {
                id: '88888888-8888-4888-8888-888888888888',
                recordId: sessionId,
                eventId: '99999999-9999-4999-8999-999999999999',
                source: 'learning',
                classId,
                deliveryMode: 'facilitated',
                title: 'Learning workshop',
                state: 'scheduled',
                startsAt: '2026-12-05T12:00:00.000Z',
                endsAt: '2026-12-05T13:00:00.000Z',
              },
            ],
            nextCursor: null,
          }),
        );
      },
    },
    { organizationId, operationId },
    ['learning'],
    range,
  );
  assert.equal(result.complete, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.id, sessionId);
  assert.equal(result.items[0]?.classId, classId);
  assert.equal(result.items[0]?.deliveryMode, 'facilitated');
  assert.equal(urls.length, 1);
  assert.equal(urls[0]?.pathname, '/api/v1/workspaces/calendar');
  assert.equal(urls[0]?.searchParams.get('operationId'), operationId);
  assert.equal(urls[0]?.searchParams.get('startsAt'), range.startsAt);
});
