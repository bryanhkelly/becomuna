import assert from 'node:assert/strict';
import test from 'node:test';
import { createBecomunaClient } from '../src/index.js';
import {
  attachExternalMeetingToEvent,
  ExternalMeetingAttachmentError,
} from '../src/external-meetings.js';

const organizationId = '11111111-1111-4111-8111-111111111111';
const eventId = '22222222-2222-4222-8222-222222222222';
const resourceId = '33333333-3333-4333-8333-333333333333';
const versionId = '44444444-4444-4444-8444-444444444444';
const meetingId = '55555555-5555-4555-8555-555555555555';
const associationId = '66666666-6666-4666-8666-666666666666';
const url = 'https://zoom.us/j/12345678901?pwd=synthetic-only';

function fixture(options: { failAssociation?: boolean } = {}) {
  const calls: {
    path: string;
    body: Record<string, unknown>;
    authorization: string | null;
  }[] = [];
  let fail = options.failAssociation ?? false;
  const client = createBecomunaClient({
    baseUrl: 'https://api.example.org',
    accessToken: () => 'fake-session-credential',
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const body: Record<string, unknown> = (await request.json()) as Record<
        string,
        unknown
      >;
      calls.push({
        path,
        body,
        authorization: request.headers.get('authorization'),
      });
      if (
        path.endsWith('/virtual-meetings') &&
        path.includes('/calendar-events/') &&
        fail
      ) {
        fail = false;
        return Response.json(
          {
            code: 'conflict',
            message: 'Conflicting resource',
            correlationId: 'c-test',
          },
          { status: 409 },
        );
      }
      if (path.endsWith('/external-resources')) {
        return Response.json({ resourceId, versionId });
      }
      if (
        path.includes('/external-resources/') &&
        path.endsWith('/virtual-meetings')
      ) {
        return Response.json({ resourceId, meetingId });
      }
      return Response.json({ associationId, eventId, meetingId });
    },
  });
  return { client, calls };
}

void test('uses existing canonical resource, meeting, and association APIs', async () => {
  const { client, calls } = fixture();
  const input = {
    organizationId,
    eventId,
    url,
    idempotencyKey: 'stable-meeting-request',
  };
  const receipt = await attachExternalMeetingToEvent(client, input);
  assert.deepEqual(receipt, {
    eventId,
    resourceId,
    versionId,
    meetingId,
    associationId,
  });
  assert.equal(calls.length, 3);
  assert.ok(calls[0]?.path.endsWith('/external-resources'));
  assert.ok(calls[1]?.path.endsWith('/virtual-meetings'));
  assert.ok(calls[2]?.path.includes('/calendar-events/'));
  assert.equal(calls[0]?.body['url'], url);
  assert.equal(
    calls[1]?.body['idempotencyKey'],
    input.idempotencyKey + ':meeting',
  );
  assert.equal(calls[2]?.body['grantId'], null);
  assert.ok(
    calls.every(
      (call) => call.authorization === 'Bearer fake-session-credential',
    ),
  );
  assert.ok(!JSON.stringify(receipt).includes('synthetic-only'));
});

void test('association failure preserves replay keys for an unchanged retry', async () => {
  const { client, calls } = fixture({ failAssociation: true });
  const input = {
    organizationId,
    eventId,
    url,
    idempotencyKey: 'stable-meeting-request',
  };
  await assert.rejects(
    () => attachExternalMeetingToEvent(client, input),
    (error: unknown) =>
      error instanceof ExternalMeetingAttachmentError &&
      error.stage === 'association' &&
      error.correlationId === 'c-test' &&
      !error.message.includes(url),
  );
  await attachExternalMeetingToEvent(client, input);
  assert.deepEqual(
    calls.slice(0, 3).map((call) => call.body['idempotencyKey']),
    calls.slice(3).map((call) => call.body['idempotencyKey']),
  );
});

void test('rejects invalid request identifiers before any registration', async () => {
  const { client, calls } = fixture();
  await assert.rejects(() =>
    attachExternalMeetingToEvent(client, {
      organizationId,
      eventId,
      url,
      idempotencyKey: 'bad!',
    }),
  );
  assert.equal(calls.length, 0);
});
