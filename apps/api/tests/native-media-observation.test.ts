import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { SignJWT } from 'jose';
import { liveKitJoinClaims } from '../src/foundation/livekit.js';
import {
  readNativeMediaObservation,
  type NativeMediaWebhookAccount,
  type NativeMediaObservation,
} from '../src/modules/resources/native-media-observation.js';

import { reconcileNativeMediaReceipt } from '../src/modules/resources/native-media-receipts.js';

const id = (suffix: string) =>
  '00000000-0000-4000-8000-' + suffix.padStart(12, '0');
const account: NativeMediaWebhookAccount = {
  signingKey: {
    apiKey: 'fixture-project-key',
    apiSecret: 'fixture-project-signing-secret-123456789',
  },
};
const claims = liveKitJoinClaims({
  ownerOrganizationId: id('1'),
  roomInstanceId: id('3'),
  actorPersonId: id('4'),
  connectionId: id('5'),
  participation: 'participant',
});
const event = {
  id: 'EV_join',
  event: 'participant_joined',
  createdAt: '1797350400',
  room: { name: claims.video.room, sid: 'RM_fixture' },
  participant: {
    identity: claims.identity,
    sid: 'PA_fixture',
    name: 'Private display name',
    metadata: 'Private metadata',
  },
};

async function signed(value: object) {
  const bytes = Buffer.from(JSON.stringify(value));
  const token = await new SignJWT({
    sha256: createHash('sha256').update(bytes).digest('base64'),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(account.signingKey.apiKey)
    .setIssuedAt()
    .setExpirationTime('1m')
    .sign(Buffer.from(account.signingKey.apiSecret));
  return { bytes, token };
}

async function read(value: object, scope: NativeMediaWebhookAccount = account) {
  const { bytes, token } = await signed(value);
  return readNativeMediaObservation(bytes, token, scope);
}

void test('native media observations preserve only canonical correlation', async () => {
  const result = await read(event);
  assert.ok(result);
  assert.equal(result.eventId, event.id);
  assert.equal(result.eventKind, event.event);
  assert.equal(result.roomName, claims.video.room);
  assert.equal(result.roomSid, 'RM_fixture');
  assert.equal(result.participantIdentity, claims.identity);
  assert.equal(result.participantSid, 'PA_fixture');
  assert.equal(
    result.occurredAt,
    new Date(Number(event.createdAt) * 1000).toISOString(),
  );
  assert.match(result.signalHash, /^[a-f0-9]{64}$/);
  assert.match(result.payloadDigest, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(result).includes('Private'), false);
});

void test('normalized replay detects changes to scope or observed media', async () => {
  const original = await read(event);
  const retry = await read({
    ...event,
    createdAt: Number(event.createdAt),
    numDropped: 1,
  });
  const changed = await read({
    ...event,
    participant: { ...event.participant, sid: 'PA_other' },
  });
  const otherRoom = await read({
    ...event,
    room: {
      ...event.room,
      name: liveKitJoinClaims({
        ownerOrganizationId: id('6'),
        roomInstanceId: id('3'),
        actorPersonId: id('4'),
        connectionId: id('5'),
        participation: 'participant',
      }).video.room,
    },
  });
  assert.ok(original && retry && changed && otherRoom);
  assert.equal(original.signalHash, retry.signalHash);
  assert.notEqual(original.payloadDigest, retry.payloadDigest);
  assert.notEqual(original.signalHash, changed.signalHash);
  assert.notEqual(original.signalHash, otherRoom.signalHash);
});

void test('an organization named in the payload is not read', async () => {
  const result = await read({
    ...event,
    ownerOrganizationId: id('9'),
    room: { ...event.room, metadata: JSON.stringify({ owner: id('9') }) },
  });
  assert.ok(result);
  assert.equal(JSON.stringify(result).includes(id('9')), false);
  assert.equal('ownerOrganizationId' in result, false);
});

void test('native observation authenticates before interpreting event fields', async () => {
  const { bytes, token } = await signed(event);
  await assert.rejects(
    readNativeMediaObservation(bytes, token, {
      ...account,
      signingKey: { ...account.signingKey, apiKey: 'other-project' },
    }),
    /LiveKit webhook verification failed: signed with another API key/,
  );
  await assert.rejects(
    readNativeMediaObservation(bytes, token, {
      ...account,
      signingKey: { ...account.signingKey, apiSecret: 'x'.repeat(40) },
    }),
    /: signature does not match the API secret$/,
  );
  await assert.rejects(
    readNativeMediaObservation(bytes, token, {
      ...account,
      signingKey: { apiKey: 'other-project', apiSecret: 'x'.repeat(40) },
    }),
    /: signed with another API key$/,
  );
  await assert.rejects(read({ ...event, createdAt: 'impossible' }));
  await assert.rejects(
    read({ ...event, participant: { ...event.participant, identity: 'fake' } }),
  );
  assert.equal(
    await read({ ...event, room: { ...event.room, name: 'foreign' } }),
    undefined,
  );
  assert.equal(await read({ ...event, event: 'track_published' }), undefined);
  // LiveKit's test event need not name a room.
  assert.equal(await read({ ...event, room: undefined }), undefined);
  const finished = await read({ ...event, event: 'room_finished' });
  assert.ok(finished);
  assert.equal(finished.participantIdentity, null);
  assert.equal(finished.participantSid, null);
});

void test('receipt reconciler waits for the durable worker receipt', async () => {
  const { bytes, token } = await signed(event);
  let recorded = 0;
  const expected = { receiptId: id('7'), replayed: false };
  const repository = {
    record(observation: NativeMediaObservation) {
      recorded++;
      assert.equal(observation.eventId, event.id);
      return Promise.resolve(expected);
    },
  };
  assert.deepEqual(
    await reconcileNativeMediaReceipt(repository, bytes, token, account),
    expected,
  );
  await assert.rejects(
    reconcileNativeMediaReceipt(repository, bytes, undefined, account),
    { statusCode: 401 },
  );
  assert.equal(recorded, 1);
  await assert.rejects(
    reconcileNativeMediaReceipt(
      { record: () => Promise.reject(new Error('database unavailable')) },
      bytes,
      token,
      account,
    ),
    /database unavailable/,
  );
});
