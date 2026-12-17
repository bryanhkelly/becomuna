import assert from 'node:assert/strict';
import test from 'node:test';
import { jwtVerify } from 'jose';
import {
  liveKitJoinClaims,
  type AuthorizedMediaJoin,
  type LiveKitConfiguration,
} from '../src/foundation/livekit.js';
import {
  prepareNativeMeetingJoin,
  type NativeLiveKitAccountResolver,
} from '../src/modules/resources/native-meeting-join.js';
import { loadNativeLiveKitAccountResolver } from '../src/modules/resources/native-livekit-account.js';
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

void test('native join binds the authorized provider, room and actor', async () => {
  const resolver: NativeLiveKitAccountResolver = (scope) => {
    assert.deepEqual(scope, {
      ownerOrganizationId: row.owner_organization_id,
      providerConnectionId: row.provider_connection_id,
    });
    return Promise.resolve({ ...scope, configuration });
  };
  const receipt = await prepareNativeMeetingJoin(
    row,
    join.actorPersonId,
    resolver,
  );
  assert.equal(receipt.connectionId, join.connectionId);
  assert.equal(receipt.participation, 'participant');
  assert.equal(receipt.serverUrl, configuration.serverUrl);
  const { payload } = await jwtVerify(
    receipt.participantToken,
    Buffer.from(configuration.apiSecret),
    { issuer: configuration.apiKey, algorithms: ['HS256'] },
  );
  assert.equal(payload.sub, claims.identity);
  assert.deepEqual(payload['video'], claims.video);
  assert.equal(
    JSON.stringify(receipt).includes(configuration.apiSecret),
    false,
  );
});

void test('invalid receipt fails before provider access', async () => {
  let calls = 0;
  const resolver: NativeLiveKitAccountResolver = (scope) => {
    calls++;
    return Promise.resolve({ ...scope, configuration });
  };
  for (const invalid of [
    { ...row, actor_person_id: id('6') },
    { ...row, provider_room_name: 'untrusted-room' },
    { ...row, provider_identity: 'untrusted-participant' },
  ]) {
    await assert.rejects(
      prepareNativeMeetingJoin(invalid, join.actorPersonId, resolver),
      unavailable,
    );
  }
  assert.equal(calls, 0);
});

void test('native join refuses missing or mismatched account without fallback', async () => {
  const resolvers: NativeLiveKitAccountResolver[] = [
    () => Promise.resolve(undefined),
    (scope) =>
      Promise.resolve({
        ...scope,
        ownerOrganizationId: id('6'),
        configuration,
      }),
    (scope) =>
      Promise.resolve({
        ...scope,
        providerConnectionId: id('6'),
        configuration,
      }),
    () => Promise.reject(new Error(configuration.apiSecret)),
  ];
  for (const resolve of resolvers) {
    await assert.rejects(
      prepareNativeMeetingJoin(row, join.actorPersonId, resolve),
      unavailable,
    );
  }
});

void test('hosted account is disabled until explicitly and completely bound', async () => {
  assert.equal(loadNativeLiveKitAccountResolver({}), undefined);
  const environment = {
    LIVEKIT_URL: configuration.serverUrl,
    LIVEKIT_API_KEY: configuration.apiKey,
    LIVEKIT_API_SECRET: configuration.apiSecret,
    LIVEKIT_OWNER_ORGANIZATION_ID: row.owner_organization_id,
    LIVEKIT_PROVIDER_CONNECTION_ID: row.provider_connection_id,
  };
  assert.throws(() =>
    loadNativeLiveKitAccountResolver({
      ...environment,
      LIVEKIT_PROVIDER_CONNECTION_ID: 'invalid',
    }),
  );
  const resolve = loadNativeLiveKitAccountResolver(environment);
  assert.ok(resolve);
  const scope = {
    ownerOrganizationId: row.owner_organization_id,
    providerConnectionId: row.provider_connection_id,
  };
  assert.deepEqual(await resolve(scope), { ...scope, configuration });
  assert.equal(
    await resolve({ ...scope, ownerOrganizationId: id('6') }),
    undefined,
  );
  assert.equal(
    await resolve({ ...scope, providerConnectionId: id('6') }),
    undefined,
  );
});
