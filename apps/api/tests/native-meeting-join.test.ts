import assert from 'node:assert/strict';
import test from 'node:test';
import { jwtVerify } from 'jose';
import {
  liveKitJoinClaims,
  type AuthorizedMediaJoin,
  type LiveKitConfiguration,
} from '../src/foundation/livekit.js';
import { prepareNativeMeetingJoin } from '../src/modules/resources/native-meeting-join.js';
import { loadPlatformVideo } from '../src/modules/resources/native-livekit-account.js';
import type { NativeMeetingJoinRow } from '../src/modules/resources/repository.js';

const id = (suffix: string) =>
  '00000000-0000-4000-8000-' + suffix.padStart(12, '0');
const join: AuthorizedMediaJoin = {
  ownerOrganizationId: id('1'),
  roomInstanceId: id('2'),
  actorPersonId: id('3'),
  connectionId: id('4'),
  participation: 'participant',
};
const claims = liveKitJoinClaims(join);
const row: NativeMeetingJoinRow = {
  owner_organization_id: join.ownerOrganizationId,
  room_instance_id: join.roomInstanceId,
  actor_person_id: join.actorPersonId,
  connection_id: join.connectionId,
  provider_connection_id: id('5'),
  participation: join.participation,
  provider_room_name: claims.video.room,
  provider_identity: claims.identity,
};
const configuration: LiveKitConfiguration = {
  serverUrl: 'wss://fixture.livekit.cloud',
  apiKey: 'fixture-key',
  apiSecret: 'fixture-secret-not-a-real-cloud-key-12345',
};
const unavailable = {
  statusCode: 503,
  message: 'Meeting access is unavailable.',
};

const person = {
  actorPersonId: join.actorPersonId,
  givenName: 'Ada',
  familyName: 'Example',
};

void test('native join binds the authorized provider, room and actor', async () => {
  const receipt = await prepareNativeMeetingJoin(row, person, configuration);
  assert.equal(receipt.connectionId, join.connectionId);
  assert.equal(receipt.participation, 'participant');
  assert.equal(receipt.serverUrl, configuration.serverUrl);
  const { payload } = await jwtVerify(
    receipt.participantToken,
    Buffer.from(configuration.apiSecret),
    { issuer: configuration.apiKey, algorithms: ['HS256'] },
  );
  assert.equal(payload['name'], 'Ada Example');
  assert.equal(payload.sub, claims.identity);
  assert.deepEqual(payload['video'], claims.video);
  assert.equal(
    JSON.stringify(receipt).includes(configuration.apiSecret),
    false,
  );
});

void test('the room screen only watches, and only whoever teaches opens it', async () => {
  await assert.rejects(
    prepareNativeMeetingJoin(row, person, configuration, true),
    { statusCode: 403 },
  );
  const receipt = await prepareNativeMeetingJoin(
    { ...row, participation: 'presenter' },
    person,
    configuration,
    true,
  );
  assert.equal(receipt.participation, 'viewer');
  const { payload } = await jwtVerify(
    receipt.participantToken,
    Buffer.from(configuration.apiSecret),
  );
  assert.equal(payload['name'], 'Room screen');
  const video = payload['video'] as Record<string, unknown>;
  assert.equal(video['canPublish'], false);
  assert.equal(video['canSubscribe'], true);
});

void test('an invalid authorization never yields a credential', async () => {
  for (const invalid of [
    { ...row, actor_person_id: id('6') },
    { ...row, provider_room_name: 'untrusted-room' },
    { ...row, provider_identity: 'untrusted-participant' },
    // The same room under another organization has another name.
    { ...row, owner_organization_id: id('6') },
  ]) {
    await assert.rejects(
      prepareNativeMeetingJoin(invalid, person, configuration),
      unavailable,
    );
  }
});

void test('joining answers 503 while the platform has no video settings', async () => {
  await assert.rejects(
    prepareNativeMeetingJoin(row, person, undefined),
    unavailable,
  );
});

void test('three platform settings turn video on; old per-organization ones are ignored', () => {
  assert.equal(loadPlatformVideo({}), undefined);
  const environment = {
    LIVEKIT_URL: configuration.serverUrl,
    LIVEKIT_API_KEY: configuration.apiKey,
    LIVEKIT_API_SECRET: configuration.apiSecret,
  };
  assert.deepEqual(loadPlatformVideo(environment), { configuration });
  assert.deepEqual(
    loadPlatformVideo({
      ...environment,
      LIVEKIT_OWNER_ORGANIZATION_ID: 'placeholder',
      LIVEKIT_PROVIDER_CONNECTION_ID: '',
    }),
    { configuration },
  );
  assert.throws(
    () => loadPlatformVideo({ ...environment, LIVEKIT_API_SECRET: ' ' }),
    /incomplete: set LIVEKIT_API_SECRET,/,
  );
});
