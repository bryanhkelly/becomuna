import assert from 'node:assert/strict';
import test from 'node:test';
import { jwtVerify } from 'jose';
import {
  issueLiveKitJoinCredential,
  liveKitJoinClaims,
  loadLiveKitConfiguration,
  type AuthorizedMediaJoin,
} from '../src/foundation/livekit.js';

const id = (suffix: string) =>
  '00000000-0000-4000-8000-' + suffix.padStart(12, '0');
const join: AuthorizedMediaJoin = {
  ownerOrganizationId: id('1'),
  roomInstanceId: id('2'),
  actorPersonId: id('3'),
  connectionId: id('4'),
  participation: 'participant',
};
const environment = {
  LIVEKIT_URL: 'wss://fixture.livekit.cloud',
  LIVEKIT_API_KEY: 'fixture-key',
  LIVEKIT_API_SECRET: 'fixture-secret-not-a-real-cloud-key-12345',
};

void test('LiveKit configuration is disabled or fails closed', () => {
  assert.equal(loadLiveKitConfiguration({}), undefined);
  assert.throws(() =>
    loadLiveKitConfiguration({ LIVEKIT_URL: environment.LIVEKIT_URL }),
  );
  for (const url of [
    'ws://fixture.livekit.cloud',
    'wss://user:pass@fixture.livekit.cloud',
    'wss://fixture.livekit.cloud/path',
    'wss://fixture.livekit.cloud?secret=1',
  ]) {
    assert.throws(() =>
      loadLiveKitConfiguration({ ...environment, LIVEKIT_URL: url }),
    );
  }
});

void test('room identity is scoped to its canonical owner and occurrence', () => {
  const original = liveKitJoinClaims(join);
  const otherDevice = liveKitJoinClaims({ ...join, connectionId: id('5') });
  assert.equal(otherDevice.video.room, original.video.room);
  assert.notEqual(otherDevice.identity, original.identity);
  for (const field of ['ownerOrganizationId', 'roomInstanceId'] as const) {
    const other = liveKitJoinClaims({ ...join, [field]: id('6') });
    assert.notEqual(other.video.room, original.video.room);
    assert.notEqual(other.identity, original.identity);
  }
  assert.throws(() =>
    liveKitJoinClaims({ ...join, roomInstanceId: 'browser-room' }),
  );
});

void test('media grants do not delegate administration or data publication', () => {
  for (const participation of ['viewer', 'participant', 'presenter'] as const) {
    const { video } = liveKitJoinClaims({ ...join, participation });
    assert.equal(video.canSubscribe, true);
    assert.equal(video.canPublishData, false);
    assert.equal(video.roomAdmin, false);
    assert.equal(video.roomRecord, false);
    assert.equal(video.roomCreate, false);
    assert.equal(video.canPublish, participation !== 'viewer');
    assert.equal(
      video.canPublishSources.includes('screen_share'),
      participation === 'presenter',
    );
  }
});

void test('join credential is signed, short lived and restricted to one room', async () => {
  const configuration = loadLiveKitConfiguration(environment);
  assert.ok(configuration);
  const receipt = await issueLiveKitJoinCredential(
    configuration,
    join,
    'Ada Example',
  );
  const { payload } = await jwtVerify(
    receipt.participantToken,
    Buffer.from(configuration.apiSecret),
    { issuer: configuration.apiKey, algorithms: ['HS256'] },
  );
  assert.equal(payload['name'], 'Ada Example');
  assert.equal(payload.sub, liveKitJoinClaims(join).identity);
  assert.deepEqual(payload['video'], liveKitJoinClaims(join).video);
  assert.equal((payload.exp ?? 0) - (payload.iat ?? 0), 120);
  assert.equal(
    receipt.expiresAt,
    new Date((payload.exp ?? 0) * 1000).toISOString(),
  );
  assert.equal(receipt.serverUrl, environment.LIVEKIT_URL);
  assert.equal(
    JSON.stringify(receipt).includes(configuration.apiSecret),
    false,
  );
  await assert.rejects(
    jwtVerify(receipt.participantToken, Buffer.alloc(32, 1)),
  );
});
