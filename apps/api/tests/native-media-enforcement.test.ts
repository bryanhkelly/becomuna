import assert from 'node:assert/strict';
import test from 'node:test';
import { jwtVerify } from 'jose';
import { startMediaWorkLoop } from '../src/modules/resources/media-work-loop.js';
import { createLiveKitRoomService } from '../src/foundation/livekit-room-service.js';
import {
  runNativeMediaEnforcementPass,
  startNativeMediaEnforcement,
  type NativeMediaEnforcement,
  type NativeMediaEnforcementRepository,
} from '../src/modules/resources/native-media-enforcement.js';

const configuration = {
  serverUrl: 'wss://media.example.test',
  apiKey: 'fixture-project-key',
  apiSecret: 'fixture-project-signing-secret-123456789',
};
const room = 'bc-room-' + 'a'.repeat(64);
const identity = 'bc-participant-' + 'b'.repeat(64);

function recordingFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(
      new Response(status === 200 ? '{}' : '{"code":"x"}', { status }),
    );
  }) as typeof fetch;
  return { calls, fetchImpl };
}

void test('room service deletes a room with a room-scoped admin token', async () => {
  const { calls, fetchImpl } = recordingFetch();
  await createLiveKitRoomService(configuration, fetchImpl).deleteRoom(room);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(
    call?.url,
    'https://media.example.test/twirp/livekit.RoomService/DeleteRoom',
  );
  assert.equal(call?.init.method, 'POST');
  assert.equal(call?.init.redirect, 'error');
  assert.deepEqual(JSON.parse(call?.init.body as string), { room });
  const headers = call?.init.headers as Record<string, string>;
  const token = headers['authorization']?.replace(/^Bearer /, '') ?? '';
  const { payload } = await jwtVerify(
    token,
    Buffer.from(configuration.apiSecret, 'utf8'),
    { issuer: configuration.apiKey, algorithms: ['HS256'] },
  );
  assert.deepEqual(payload['video'], { room, roomAdmin: true });
  assert.ok((payload.exp ?? 0) - (payload.iat ?? 0) <= 60);
});

void test('room service removes a participant and treats a missing one as done', async () => {
  const { calls, fetchImpl } = recordingFetch(404);
  await createLiveKitRoomService(configuration, fetchImpl).removeParticipant(
    room,
    identity,
  );
  assert.equal(
    calls[0]?.url,
    'https://media.example.test/twirp/livekit.RoomService/RemoveParticipant',
  );
  assert.deepEqual(JSON.parse(calls[0]?.init.body as string), {
    room,
    identity,
  });
});

void test('room service fails on provider errors and refuses foreign names', async () => {
  const failing = createLiveKitRoomService(
    configuration,
    recordingFetch(503).fetchImpl,
  );
  await assert.rejects(failing.deleteRoom(room), /503/);
  const { calls, fetchImpl } = recordingFetch();
  const service = createLiveKitRoomService(configuration, fetchImpl);
  await assert.rejects(service.deleteRoom('someone-elses-room'));
  await assert.rejects(service.removeParticipant(room, 'guest'));
  assert.equal(calls.length, 0);
});

function fakeRepository(work: NativeMediaEnforcement[]) {
  const completed: string[] = [];
  const repository: NativeMediaEnforcementRepository = {
    claim: () => Promise.resolve(work.splice(0)),
    complete: (id) => {
      completed.push(id);
      return Promise.resolve();
    },
  };
  return { repository, completed };
}

void test('an enforcement pass completes what the provider accepted', async () => {
  const { repository, completed } = fakeRepository([
    {
      enforcementId: 'close',
      action: 'close_room',
      roomName: room,
      participantIdentity: null,
      attempts: 1,
    },
    {
      enforcementId: 'remove',
      action: 'remove_participant',
      roomName: room,
      participantIdentity: identity,
      attempts: 1,
    },
    {
      enforcementId: 'broken',
      action: 'remove_participant',
      roomName: room,
      participantIdentity: null,
      attempts: 1,
    },
  ]);
  const calls: string[] = [];
  const report = await runNativeMediaEnforcementPass(repository, {
    deleteRoom: (name) => {
      calls.push(`delete ${name}`);
      return Promise.resolve();
    },
    removeParticipant: (name, who) => {
      calls.push(`remove ${name} ${who}`);
      return Promise.resolve();
    },
  });
  assert.deepEqual(report, { claimed: 3, completed: 2, failed: 1 });
  assert.deepEqual(completed, ['close', 'remove']);
  assert.deepEqual(calls, [`delete ${room}`, `remove ${room} ${identity}`]);
});

void test('a provider failure leaves the work for a later attempt', async () => {
  const { repository, completed } = fakeRepository([
    {
      enforcementId: 'close',
      action: 'close_room',
      roomName: room,
      participantIdentity: null,
      attempts: 1,
    },
  ]);
  const report = await runNativeMediaEnforcementPass(repository, {
    deleteRoom: () => Promise.reject(new Error('unavailable')),
    removeParticipant: () => Promise.resolve(),
  });
  assert.deepEqual(report, { claimed: 1, completed: 0, failed: 1 });
  assert.deepEqual(completed, []);
});

void test('the enforcement loop runs promptly and stops cleanly', async () => {
  let claims = 0;
  const repository: NativeMediaEnforcementRepository = {
    claim: () => {
      claims += 1;
      return Promise.resolve([]);
    },
    complete: () => Promise.resolve(),
  };
  const loop = startNativeMediaEnforcement(
    repository,
    {
      deleteRoom: () => Promise.resolve(),
      removeParticipant: () => Promise.resolve(),
    },
    { intervalMs: 60_000, gapMs: 0 },
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(claims, 1);
  loop.nudge();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(claims, 2);
  await loop.stop();
  loop.nudge();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(claims, 2);
});

void test('with nothing to do the loop rests, and work keeps it going', async () => {
  let claimed = 0;
  let passes = 0;
  const failures: unknown[] = [];
  const loop = startMediaWorkLoop(
    () => {
      passes++;
      return claimed < 0
        ? Promise.reject(new Error('database unavailable'))
        : Promise.resolve({ claimed });
    },
    {
      intervalMs: 5,
      idleMs: 60_000,
      gapMs: 0,
      onError: (error) => failures.push(error),
    },
  );
  const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
  await wait();
  assert.equal(passes, 1);
  claimed = 1;
  loop.nudge();
  await wait();
  assert.ok(passes > 3);
  claimed = -1;
  await wait();
  await loop.stop();
  assert.equal(failures.length, 1);
});

void test('room service mutes only unmuted microphone tracks', async () => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = ((url: URL | string, init?: RequestInit) => {
    const body: unknown = JSON.parse(init?.body as string);
    calls.push({ url: String(url), body });
    const participant = {
      identity,
      tracks: [
        { sid: 'TR_mic', type: 'AUDIO', source: 'MICROPHONE', muted: false },
        { sid: 'TR_cam', type: 'VIDEO', source: 'CAMERA', muted: false },
        { sid: 'TR_old', type: 'AUDIO', muted: true },
      ],
    };
    return Promise.resolve(
      new Response(
        JSON.stringify(
          String(url).endsWith('GetParticipant') ? participant : {},
        ),
        { status: 200 },
      ),
    );
  }) as typeof fetch;
  const muted = await createLiveKitRoomService(
    configuration,
    fetchImpl,
  ).muteParticipant(room, identity);
  assert.equal(muted, 1);
  assert.deepEqual(
    calls.map((c) => c.url.split('/').pop()),
    ['GetParticipant', 'MutePublishedTrack'],
  );
  assert.deepEqual(calls[1]?.body, {
    room,
    identity,
    track_sid: 'TR_mic',
    muted: true,
  });
});
