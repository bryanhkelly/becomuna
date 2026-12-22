import assert from 'node:assert/strict';
import test from 'node:test';
import { jwtVerify } from 'jose';
import {
  createLiveKitEgressService,
  LiveKitEgressError,
  readEgressInfo,
} from '../src/foundation/livekit-egress.js';
import {
  createRecordingStorage,
  loadRecordingStorageConfiguration,
} from '../src/foundation/recording-storage.js';
import {
  recordingOutcome,
  runNativeMeetingRecordingPass,
  type NativeMeetingRecordingOutcome,
  type NativeMeetingRecordingRepository,
  type NativeMeetingRecordingWork,
} from '../src/modules/resources/native-meeting-recording-worker.js';
import {
  createMeetingRecordingService,
  type RecordingScope,
} from '../src/modules/resources/meeting-recording.js';

const configuration = {
  serverUrl: 'wss://media.example.test',
  apiKey: 'fixture-project-key',
  apiSecret: 'fixture-project-signing-secret-123456789',
};
const storageConfiguration = {
  accountId: 'd53d1410015b135504262a14c6fd8c25',
  bucket: 'aepistle',
  accessKeyId: 'fixture-recording-key',
  secretAccessKey: 'fixture-recording-secret',
};
const room = 'bc-room-' + 'a'.repeat(64);
const key =
  'recordings/f3200000-0000-4000-8000-000000000002/f3200000-0000-4000-8000-000000000145.mp4';

function recordingFetch(status: number, body: unknown = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as typeof fetch;
  return { calls, fetchImpl };
}

void test('egress records the room to the recordings folder with a record grant', async () => {
  const { calls, fetchImpl } = recordingFetch(200, {
    egress_id: 'EG_abc123',
    status: 'EGRESS_STARTING',
  });
  const storage = createRecordingStorage(storageConfiguration);
  const egressId = await createLiveKitEgressService(
    configuration,
    fetchImpl,
  ).startRoomRecording(room, key, storage.egressUpload());
  assert.equal(egressId, 'EG_abc123');
  const [call] = calls;
  assert.equal(
    call?.url,
    'https://media.example.test/twirp/livekit.Egress/StartRoomCompositeEgress',
  );
  assert.equal(call?.init.redirect, 'error');
  assert.deepEqual(JSON.parse(call?.init.body as string), {
    room_name: room,
    layout: 'grid',
    file_outputs: [
      {
        file_type: 'MP4',
        filepath: key,
        s3: {
          access_key: 'fixture-recording-key',
          secret: 'fixture-recording-secret',
          region: 'auto',
          endpoint:
            'https://d53d1410015b135504262a14c6fd8c25.r2.cloudflarestorage.com',
          bucket: 'aepistle',
          force_path_style: true,
        },
      },
    ],
  });
  const headers = call?.init.headers as Record<string, string>;
  const { payload } = await jwtVerify(
    headers['authorization']?.replace(/^Bearer /, '') ?? '',
    Buffer.from(configuration.apiSecret, 'utf8'),
    { issuer: configuration.apiKey, algorithms: ['HS256'] },
  );
  assert.deepEqual(payload['video'], { roomRecord: true });
  assert.ok((payload.exp ?? 0) - (payload.iat ?? 0) <= 60);
});

void test('a host recording records only that participant', async () => {
  const ok = recordingFetch(200, { egress_id: 'EG_host1' });
  const upload = createRecordingStorage(storageConfiguration).egressUpload();
  const egressId = await createLiveKitEgressService(
    configuration,
    ok.fetchImpl,
  ).startParticipantRecording(room, 'person-abc_1', key, upload);
  assert.equal(egressId, 'EG_host1');
  const call = ok.calls[0];
  assert.match(
    String(call?.url),
    /\/twirp\/livekit\.Egress\/StartParticipantEgress$/,
  );
  assert.deepEqual(JSON.parse(call?.init.body as string), {
    room_name: room,
    identity: 'person-abc_1',
    screen_share: true,
    file_outputs: [{ file_type: 'MP4', filepath: key, s3: upload }],
  });
  await assert.rejects(
    createLiveKitEgressService(
      configuration,
      ok.fetchImpl,
    ).startParticipantRecording(room, 'bad identity!', key, upload),
  );
  assert.equal(ok.calls.length, 1);
});

void test('egress refuses foreign rooms, failed starts and bad egress ids', async () => {
  const ok = recordingFetch(200, { egress_id: 'EG_abc123' });
  await assert.rejects(
    createLiveKitEgressService(configuration, ok.fetchImpl).startRoomRecording(
      'someone-elses-room',
      key,
      createRecordingStorage(storageConfiguration).egressUpload(),
    ),
  );
  assert.equal(ok.calls.length, 0);
  const refused = recordingFetch(500);
  await assert.rejects(
    createLiveKitEgressService(
      configuration,
      refused.fetchImpl,
    ).startRoomRecording(
      room,
      key,
      createRecordingStorage(storageConfiguration).egressUpload(),
    ),
    LiveKitEgressError,
  );
  const missing = recordingFetch(200, {});
  await assert.rejects(
    createLiveKitEgressService(
      configuration,
      missing.fetchImpl,
    ).startRoomRecording(
      room,
      key,
      createRecordingStorage(storageConfiguration).egressUpload(),
    ),
    LiveKitEgressError,
  );
  await assert.rejects(
    createLiveKitEgressService(configuration, ok.fetchImpl).stopEgress(
      'not-an-egress',
    ),
  );
});

void test('stopping a finished egress counts as stopped', async () => {
  const { calls, fetchImpl } = recordingFetch(412, {
    code: 'failed_precondition',
  });
  await createLiveKitEgressService(configuration, fetchImpl).stopEgress(
    'EG_abc123',
  );
  assert.equal(
    calls[0]?.url,
    'https://media.example.test/twirp/livekit.Egress/StopEgress',
  );
  assert.deepEqual(JSON.parse(calls[0]?.init.body as string), {
    egress_id: 'EG_abc123',
  });
});

void test('egress reports read in either JSON spelling and unit', async () => {
  const startedNs = Date.parse('2026-12-22T08:00:00Z') * 1e6;
  const { fetchImpl } = recordingFetch(200, {
    items: [
      {
        egressId: 'EG_abc123',
        status: 'EGRESS_COMPLETE',
        startedAt: String(startedNs),
        endedAt: String(startedNs + 600e9),
        fileResults: [{ size: '1048576', duration: String(600e9) }],
      },
    ],
  });
  const state = await createLiveKitEgressService(
    configuration,
    fetchImpl,
  ).getEgress('EG_abc123');
  assert.equal(state?.status, 'complete');
  assert.equal(state?.startedAt?.toISOString(), '2026-12-22T08:00:00.000Z');
  assert.equal(state?.endedAt?.toISOString(), '2026-12-22T08:10:00.000Z');
  assert.equal(state?.sizeBytes, 1048576);
  assert.equal(state?.durationMs, 600_000);
  assert.equal(
    readEgressInfo({ status: 4, error: 'upload denied' })?.status,
    'failed',
  );
  assert.equal(readEgressInfo({ status: 'unknown' }), undefined);
  const none = recordingFetch(200, { items: [] });
  assert.equal(
    await createLiveKitEgressService(configuration, none.fetchImpl).getEgress(
      'EG_abc123',
    ),
    undefined,
  );
});

void test('recording storage signs short-lived downloads and deletes only recordings', async () => {
  const storage = createRecordingStorage(
    storageConfiguration,
    fetch,
    () => new Date('2026-12-22T08:00:00Z'),
  );
  const url = new URL(storage.downloadUrl(key, 'Meeting "recording"', 300));
  assert.equal(
    url.origin + url.pathname,
    `https://d53d1410015b135504262a14c6fd8c25.r2.cloudflarestorage.com/aepistle/${key}`,
  );
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  assert.equal(
    url.searchParams.get('response-content-disposition'),
    'attachment; filename="Meeting recording.mp4"',
  );
  assert.match(url.searchParams.get('X-Amz-Signature') ?? '', /^[a-f0-9]{64}$/);
  assert.throws(() => storage.downloadUrl('assets/other/file', 'x'));
  assert.throws(() => storage.downloadUrl(key, 'x', 3600));

  const gone = recordingFetch(404);
  await createRecordingStorage(
    storageConfiguration,
    gone.fetchImpl,
  ).deleteObject(key);
  assert.equal(gone.calls[0]?.init.method, 'DELETE');
  const refused = recordingFetch(403);
  await assert.rejects(
    createRecordingStorage(
      storageConfiguration,
      refused.fetchImpl,
    ).deleteObject(key),
  );
});

void test('recording storage needs all four settings or none', () => {
  assert.equal(loadRecordingStorageConfiguration({}), undefined);
  assert.deepEqual(
    loadRecordingStorageConfiguration({
      RECORDING_R2_ACCOUNT_ID: storageConfiguration.accountId,
      RECORDING_R2_BUCKET: 'aepistle',
      RECORDING_R2_ACCESS_KEY_ID: 'k',
      RECORDING_R2_SECRET_ACCESS_KEY: 's',
    }),
    {
      accountId: storageConfiguration.accountId,
      bucket: 'aepistle',
      accessKeyId: 'k',
      secretAccessKey: 's',
    },
  );
  assert.throws(() =>
    loadRecordingStorageConfiguration({ RECORDING_R2_BUCKET: 'aepistle' }),
  );
  assert.throws(() =>
    loadRecordingStorageConfiguration({
      RECORDING_R2_ACCOUNT_ID: 'not-an-account',
      RECORDING_R2_BUCKET: 'aepistle',
      RECORDING_R2_ACCESS_KEY_ID: 'k',
      RECORDING_R2_SECRET_ACCESS_KEY: 's',
    }),
  );
});

void test('provider reports become recording outcomes', () => {
  const base = {
    startedAt: null,
    endedAt: null,
    sizeBytes: 10,
    durationMs: 20,
    error: null,
  };
  assert.equal(
    recordingOutcome({ ...base, status: 'active' }).outcome,
    'active',
  );
  assert.equal(
    recordingOutcome({ ...base, status: 'limit_reached' }).outcome,
    'complete',
  );
  assert.deepEqual(
    recordingOutcome({ ...base, status: 'aborted', error: 'no one joined' }),
    { outcome: 'failed', endedAt: null, failure: 'no one joined' },
  );
  assert.equal(recordingOutcome(undefined).outcome, 'failed');
});

void test('a pass checks, stops and deletes, keeping failures for later', async () => {
  const work: NativeMeetingRecordingWork[] = [
    {
      recordingId: 'r-check',
      action: 'check',
      egressId: 'EG_one',
      objectKey: key,
    },
    {
      recordingId: 'r-stop',
      action: 'stop',
      egressId: 'EG_two',
      objectKey: key,
    },
    {
      recordingId: 'r-delete',
      action: 'delete',
      egressId: 'EG_three',
      objectKey: key,
    },
    {
      recordingId: 'r-broken',
      action: 'check',
      egressId: 'EG_broken',
      objectKey: key,
    },
  ];
  const completed: [string, NativeMeetingRecordingOutcome][] = [];
  const repository: NativeMeetingRecordingRepository = {
    claim: () => Promise.resolve(work),
    complete: (id, result) => {
      completed.push([id, result]);
      return Promise.resolve();
    },
  };
  const stopped: string[] = [];
  const deleted: string[] = [];
  const report = await runNativeMeetingRecordingPass(
    repository,
    {
      getEgress: (id) =>
        id === 'EG_broken'
          ? Promise.reject(new LiveKitEgressError(503))
          : Promise.resolve({
              status: 'complete',
              startedAt: null,
              endedAt: new Date('2026-12-22T09:00:00Z'),
              sizeBytes: 5,
              durationMs: 6,
              error: null,
            }),
      stopEgress: (id) => {
        stopped.push(id);
        return Promise.resolve();
      },
    },
    {
      deleteObject: (objectKey) => {
        deleted.push(objectKey);
        return Promise.resolve();
      },
    },
  );
  assert.deepEqual(report, { claimed: 4, completed: 3, failed: 1 });
  assert.deepEqual(stopped, ['EG_two']);
  assert.deepEqual(deleted, [key]);
  assert.deepEqual(
    completed.map(([id, result]) => [id, result.outcome]),
    [
      ['r-check', 'complete'],
      ['r-stop', 'stopping'],
      ['r-delete', 'deleted'],
    ],
  );
});

void test('a start whose record fails stops the egress it began', async () => {
  const connection = 'f3200000-0000-4000-8000-0000000000c1';
  const statements: string[] = [];
  const sql = {
    query: (text: string) => {
      statements.push(text);
      if (text.includes('begin_meeting_recording')) {
        return Promise.resolve({
          rows: [
            {
              recording_id: 'f3200000-0000-4000-8000-000000000145',
              state: 'starting',
              provider_room_name: room,
              object_key: key,
              provider_connection_id: connection,
              mode: 'room',
              provider_identity: null,
            },
          ],
        });
      }
      return Promise.reject(new Error('confirm failed'));
    },
  };
  const scope = ((_credential, subjectId, work) =>
    work(
      sql as never,
      { sessionId: 'f3200000-0000-4000-8000-0000000000c2', digest: 'd' },
      'f3200000-0000-4000-8000-000000000004',
      {
        kind: 'event',
        subjectId,
        organizationId: null,
        operationId: null,
        siteId: null,
      },
    )) as RecordingScope;
  const stopped: string[] = [];
  const service = createMeetingRecordingService(
    scope,
    {
      ownerOrganizationId: 'f3200000-0000-4000-8000-000000000002',
      providerConnectionId: connection,
      configuration,
      recording: storageConfiguration,
    },
    {
      startRoomRecording: () => Promise.resolve('EG_started'),
      startParticipantRecording: () => Promise.resolve('EG_host'),
      stopEgress: (id: string) => {
        stopped.push(id);
        return Promise.resolve();
      },
    } as never,
    createRecordingStorage(storageConfiguration),
  );
  await assert.rejects(
    service.start(
      'credential',
      'f3200000-0000-4000-8000-000000000140',
      'key',
      'room',
    ),
    /confirm failed/,
  );
  assert.deepEqual(stopped, ['EG_started']);
  assert.ok(
    statements.some((text) => text.includes('confirm_meeting_recording')),
  );
});
